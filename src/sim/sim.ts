import { GAME, MAP } from '../config/game'
import { REVIVE_FROM, REVIVE_HP, ROLES, damageMul, type Role, type Side } from '../config/units'
import { COLS, FlowField, ROWS, baseZ, cellOf, forward, lineBlocked } from './flow'
import { layoutFormation } from './formation'

export interface Unit {
  id: number; side: Side; role: Role; owner: string; elite: boolean
  x: number; z: number; px: number; pz: number; heading: number; pheading: number
  hp: number; maxHp: number; dmg: number; radius: number; scale: number
  /** staged：列阵等待；march：保持阵型推进 / 自由交战 */
  staged: boolean
  target: Unit | null
  think: number
  cool: number
  /** 距上次出手的时间，驱动攻击动画 */
  attackT: number
  attackBase: boolean
  /** 0~1 平滑后的移动强度，驱动步态动画 */
  move: number
  stride: number
  flash: number
  age: number
  dead: boolean
  deadT: number
  slotX: number; slotD: number
  batch: Batch | null
  skillCool: number
  /** 已用掉复苏机会 */
  revived: boolean
  /** 无敌剩余时间（复苏时） */
  guard: number
}

/** 一批同时出发的部队，整体推进保持阵型 */
interface Batch { side: Side; front: number; speed: number; alive: number }

interface PendingHit {
  t: number; dur: number; from: Unit; target: Unit | null; x: number; z: number; dmg: number; splash: number; side: Side; role: Role
}

export type SimEvent =
  | { type: 'spawn'; unit: Unit }
  | { type: 'shot'; from: Unit; x: number; y: number; z: number; dur: number }
  | { type: 'hit'; x: number; y: number; z: number; role: Role; side: Side; splash: number; heavy: boolean }
  | { type: 'death'; unit: Unit; killer: Unit | null }
  | { type: 'revive'; unit: Unit }
  | { type: 'nova'; unit: Unit; r: number }
  | { type: 'baseHit'; side: Side }
  | { type: 'baseShot'; side: Side; x: number; y: number; z: number }

export interface Reserve { role: Role; owner: string; elite: boolean; n: number }

const HASH = 4
const HC = MAP.halfW * 2 / HASH, HR = MAP.halfL * 2 / HASH
export const FLY_Y = 6.5
const PREP_FRONT = 19
const STAGE_FRONT = 38
const tmp = { x: 0, z: 0 }
const capFor = (role: Role) => role >= 5 ? Infinity : role >= 2 ? GAME.paidCap : GAME.unitCap

export class Sim {
  units: Unit[] = []
  events: SimEvent[] = []
  baseHp: [number, number] = [GAME.baseHp, GAME.baseHp]
  reserves: [Reserve[], Reserve[]] = [[], []]
  kills: [number, number] = [0, 0]
  alive: [number, number] = [0, 0]
  fighting = false
  frenzy = false
  time = 0
  /** 战线位置：正数靠近熔炉主堡 */
  front = 0

  private nextId = 1
  private pending: PendingHit[] = []
  private hash: Unit[][] = Array.from({ length: HC * HR }, () => [])
  private flows: [FlowField, FlowField] = [new FlowField(0), new FlowField(1)]
  private density = new Float32Array(COLS * ROWS)
  private flowTimer = 0
  private batchTimer = 0
  private towerCool: [number, number] = [0, 0]

  constructor(private rand: () => number = Math.random) {}

  /** 召唤 count 组部队；超过在场上限的进入预备队 */
  summon(side: Side, role: Role, owner: string, count = 1): Unit | null {
    const elites = Math.floor(count / GAME.eliteEvery), normal = count % GAME.eliteEvery
    let lead: Unit | null = null
    const add = (elite: boolean, n: number) => {
      for (let i = 0; i < n; i++) {
        if (this.alive[side] >= capFor(role)) { // 高价兵种不受上限约束，送了立刻出场
          this.reserve(side, role, owner, elite, n - i)
          return
        }
        const u = this.spawn(side, role, owner, elite)
        lead ??= u
      }
    }
    add(true, elites * ROLES[role].count)
    add(false, normal * ROLES[role].count)
    return lead
  }

  reserveCount(side: Side) { return this.reserves[side].reduce((s, r) => s + r.n, 0) }

  startBattle() {
    this.fighting = true
    this.relayout(0); this.relayout(1)
    this.release(0); this.release(1)
  }

  private reserve(side: Side, role: Role, owner: string, elite: boolean, n: number) {
    const q = this.reserves[side]
    const same = q.find(r => r.role === role && r.owner === owner && r.elite === elite)
    if (same) same.n += n; else q.push({ role, owner, elite, n })
    // 贵的先补
    q.sort((a, b) => b.role - a.role)
  }

  private spawn(side: Side, role: Role, owner: string, elite: boolean): Unit {
    const def = ROLES[role], p = elite ? GAME.elitePower : 1, scale = elite ? 1.4 : 1
    const h = forward(side) < 0 ? Math.PI : 0
    const u: Unit = {
      id: this.nextId++, side, role, owner, elite, x: 0, z: baseZ(side), px: 0, pz: 0, heading: h, pheading: h,
      // 精英 = 10 组合一：血 ×3.2、伤 ×3.2，总战力约等于 10 组
      hp: def.hp * p, maxHp: def.hp * p, dmg: def.dmg * p, radius: def.radius * scale, scale,
      staged: true, target: null, think: this.rand() * 0.4, cool: this.rand() * 0.4, attackT: 9, attackBase: false,
      move: 0, stride: this.rand() * 6, flash: 0, age: 0, dead: false, deadT: 0,
      slotX: 0, slotD: 0, batch: null, skillCool: 5, revived: false, guard: 0,
    }
    this.units.push(u)
    this.alive[side]++
    this.relayout(side)
    // 直接降临在自己的槽位上，老兵则走到重新分配的位置
    u.x = u.px = u.slotX
    u.z = u.pz = this.slotZ(u)
    this.events.push({ type: 'spawn', unit: u })
    return u
  }

  private stageFront() { return this.fighting ? STAGE_FRONT : PREP_FRONT }
  private slotZ(u: Unit) { return -forward(u.side) * (this.stageFront() + u.slotD) }

  private relayout(side: Side) {
    const staged = this.units.filter(u => u.staged && !u.dead && u.side === side)
    const slots = layoutFormation(staged, this.fighting ? 7 : 24)
    staged.forEach((u, i) => { u.slotX = slots[i].x; u.slotD = slots[i].d })
  }

  private release(side: Side) {
    const list = this.units.filter(u => u.staged && !u.dead && u.side === side)
    if (!list.length) return
    const speeds = list.map(u => ROLES[u.role].speed).sort((a, b) => a - b)
    const batch: Batch = { side, front: -this.stageFront(), speed: speeds[Math.floor(speeds.length * 0.25)], alive: list.length }
    for (const u of list) { u.staged = false; u.batch = batch }
  }

  step(dt: number) {
    this.time += dt
    this.rebuildHash()
    if (this.fighting) {
      if ((this.batchTimer -= dt) <= 0) { this.batchTimer = 4; this.release(0); this.release(1) }
      if ((this.flowTimer -= dt) <= 0) { this.flowTimer = 0.6; this.updateFlow() }
      this.refill()
      this.advanceBatches(dt)
    }
    for (const u of this.units) this.updateUnit(u, dt)
    this.separate()
    if (this.fighting) {
      this.resolveHits(dt)
      this.tower(0, dt); this.tower(1, dt)
      this.updateFront(dt)
    }
    this.units = this.units.filter(u => !u.dead || u.deadT < 1.3)
  }

  private refill() {
    for (const side of [0, 1] as Side[]) {
      const q = this.reserves[side]
      for (let k = 0; k < 4 && q.length && this.alive[side] < capFor(q[0].role); k++) {
        const r = q[0]
        this.spawn(side, r.role, r.owner, r.elite)
        if (--r.n <= 0) q.shift()
      }
    }
  }

  private flip = 0
  private updateFlow() {
    // 两方轮流重算，摊平单帧开销
    const side = (this.flip ^= 1) as Side
    this.density.fill(0)
    for (const u of this.units)
      if (!u.dead && u.side === side && !u.staged && !ROLES[u.role].fly) this.density[cellOf(u.x, u.z)] += u.radius * u.radius
    this.flows[side].compute(this.density)
  }

  private batches = new Set<Batch>()
  private advanceBatches(dt: number) {
    this.batches.clear()
    for (const u of this.units) if (u.batch && !u.dead) this.batches.add(u.batch)
    for (const b of this.batches) b.front += b.speed * dt
  }

  private rebuildHash() {
    for (const c of this.hash) c.length = 0
    for (const u of this.units) if (!u.dead) this.hash[this.hashOf(u.x, u.z)].push(u)
  }
  private hashOf(x: number, z: number) {
    const c = Math.min(HC - 1, Math.max(0, ((x + MAP.halfW) / HASH) | 0))
    const r = Math.min(HR - 1, Math.max(0, ((z + MAP.halfL) / HASH) | 0))
    return r * HC + c
  }
  private near(x: number, z: number, r: number, fn: (u: Unit) => void) {
    const c0 = Math.max(0, Math.floor((x - r + MAP.halfW) / HASH)), c1 = Math.min(HC - 1, Math.floor((x + r + MAP.halfW) / HASH))
    const r0 = Math.max(0, Math.floor((z - r + MAP.halfL) / HASH)), r1 = Math.min(HR - 1, Math.floor((z + r + MAP.halfL) / HASH))
    for (let i = r0; i <= r1; i++) for (let j = c0; j <= c1; j++) for (const u of this.hash[i * HC + j]) fn(u)
  }

  private canHit(u: Unit, t: Unit) { return !ROLES[t.role].fly || ROLES[u.role].antiAir }

  private findTarget(u: Unit) {
    const def = ROLES[u.role], view = def.placement === 'flank' ? 22 : Math.max(12, def.range + 5)
    let best: Unit | null = null, score = Infinity
    this.near(u.x, u.z, view, t => {
      if (t.side === u.side || t.dead || !this.canHit(u, t)) return
      const d = Math.hypot(t.x - u.x, t.z - u.z) - t.radius
      if (d > view) return
      const m = damageMul(u.role, t.role)
      // 优先打自己克制的目标，猎手尤其执着于大型单位
      const s = d - (m > 1 ? (u.role === 6 ? 14 : 5) : 0) + (m < 1 ? 2 : 0) + (t === u.target ? -1.5 : 0)
      if (s < score) { score = s; best = t }
    })
    u.target = best
  }

  private updateUnit(u: Unit, dt: number) {
    u.px = u.x; u.pz = u.z; u.pheading = u.heading
    u.age += dt; u.attackT += dt
    u.flash = Math.max(0, u.flash - dt * 6)
    u.guard = Math.max(0, u.guard - dt)
    if (u.dead) { u.deadT += dt; return }
    const def = ROLES[u.role], fwd = forward(u.side)
    let vx = 0, vz = 0, face = fwd < 0 ? Math.PI : 0

    if (u.staged) {
      const dx = u.slotX - u.x, dz = this.slotZ(u) - u.z, d = Math.hypot(dx, dz)
      if (d > 0.15) {
        const s = Math.min(def.speed * 1.3, d * 4)
        vx = dx / d * s; vz = dz / d * s
        if (d > 1.5) face = Math.atan2(dx, dz)
      }
    } else if (this.fighting) {
      u.cool -= dt
      if ((u.think -= dt) <= 0 || (u.target && u.target.dead)) { u.think = 0.35 + this.rand() * 0.15; this.findTarget(u) }
      const t = u.target, reach = def.range + u.radius
      const ez = baseZ((1 - u.side) as Side), baseD = Math.hypot(u.x, ez - u.z) - MAP.baseR
      u.attackBase = false
      if (t) {
        const dx = t.x - u.x, dz = t.z - u.z, d = Math.hypot(dx, dz)
        face = Math.atan2(dx, dz)
        if (d - t.radius <= reach) this.tryAttack(u, t, 0, 0)
        else if (!def.fly && lineBlocked(u.x, u.z, t.x, t.z)) {
          this.flows[u.side].sample(u.x, u.z, tmp); vx = tmp.x * def.speed; vz = tmp.z * def.speed
          face = Math.atan2(vx, vz)
        } else { vx = dx / d * def.speed; vz = dz / d * def.speed }
      } else if (baseD <= reach) {
        u.attackBase = true
        face = Math.atan2(-u.x, ez - u.z)
        this.tryAttack(u, null, u.x * 0.3, ez - fwd * MAP.baseR * 0.7)
      } else {
        if (def.fly) {
          const l = Math.hypot(u.x, ez - u.z); tmp.x = -u.x / l * 0.4; tmp.z = (ez - u.z) / l
        } else this.flows[u.side].sample(u.x, u.z, tmp)
        let s = def.speed
        const b = u.batch
        // 接近敌堡前保持槽位；突骑和飞行单位脱离方阵抢先包抄
        if (b && baseD > 14) {
          const ahead = u.z * fwd - (b.front - u.slotD)
          if (def.placement === 'block') s = ahead > 0.4 ? b.speed * 0.55 : ahead < -0.8 ? def.speed * 1.2 : b.speed
          const pull = Math.max(-0.55, Math.min(0.55, (u.slotX - u.x) * 0.12))
          tmp.x = tmp.x * 0.6 + pull
          const l = Math.hypot(tmp.x, tmp.z) || 1; tmp.x /= l; tmp.z /= l
        }
        vx = tmp.x * s; vz = tmp.z * s
        face = Math.atan2(vx, vz)
      }
      if (u.role === 8) this.skill(u, dt)
    }

    // 出手瞬间站定，动作更有重量感
    if (u.attackT < 0.3) { vx *= 0.2; vz *= 0.2 }
    u.x += vx * dt; u.z += vz * dt
    const sp = Math.hypot(vx, vz)
    u.move += (Math.min(1, sp / def.speed) - u.move) * Math.min(1, dt * 8)
    u.stride += sp * dt * 1.9 / Math.sqrt(def.radius * u.scale)
    let da = face - u.heading
    da = Math.atan2(Math.sin(da), Math.cos(da))
    u.heading += da * Math.min(1, dt * (u.role >= 7 ? 4 : 9))
  }

  private tryAttack(u: Unit, t: Unit | null, bx: number, bz: number) {
    if (u.cool > 0) return
    const def = ROLES[u.role]
    u.cool = def.cd * (0.92 + this.rand() * 0.16)
    u.attackT = 0
    const x = t ? t.x : bx, z = t ? t.z : bz, ranged = def.range > 5
    const d = Math.hypot(x - u.x, z - u.z)
    const dur = ranged ? 0.16 + d / (def.splash ? 24 : 48) : 0.22
    this.pending.push({ t: 0, dur, from: u, target: t, x, z, dmg: u.dmg, splash: def.splash * u.scale, side: u.side, role: u.role })
    if (ranged) this.events.push({ type: 'shot', from: u, x, y: t ? this.midY(t) : 4, z, dur })
  }

  /** 君王大招：周期性全屏冲击波 */
  private skill(u: Unit, dt: number) {
    if ((u.skillCool -= dt) > 0 || !u.target) return
    u.skillCool = 9
    u.attackT = 0
    const r = 13
    this.events.push({ type: 'nova', unit: u, r })
    this.near(u.x, u.z, r, t => { if (t.side !== u.side && !t.dead) this.damage(t, u.dmg * 0.75, u) })
  }

  midY(u: Unit) { return (ROLES[u.role].fly ? FLY_Y : 0) + ROLES[u.role].height * u.scale * 0.5 }

  private resolveHits(dt: number) {
    let w = 0
    for (const h of this.pending) {
      h.t += dt
      const alive = h.target && !h.target.dead
      if (alive) { h.x = h.target!.x; h.z = h.target!.z }
      if (h.t < h.dur) { this.pending[w++] = h; continue }
      const y = h.target ? this.midY(h.target) : 3.5
      this.events.push({ type: 'hit', x: h.x, y, z: h.z, role: h.role, side: h.side, splash: h.splash, heavy: h.role >= 6 })
      if (!h.target) { this.hitBase((1 - h.side) as Side, h.dmg); continue }
      if (alive) this.damage(h.target!, h.dmg * damageMul(h.role, h.target!.role), h.from)
      if (h.splash > 0) this.near(h.x, h.z, h.splash + 2, t => {
        if (t === h.target || t.side === h.side || t.dead || !this.canHit(h.from, t)) return
        if (Math.hypot(t.x - h.x, t.z - h.z) - t.radius < h.splash) this.damage(t, h.dmg * 0.6 * damageMul(h.role, t.role), h.from)
      })
    }
    this.pending.length = w
  }

  private damage(t: Unit, amount: number, from: Unit | null) {
    if (t.dead || t.guard > 0) return
    t.hp -= amount * (this.frenzy ? 2 : 1)
    // 按伤害占比闪白：巨型单位持续挨打时不会一直亮成白块
    t.flash = Math.max(t.flash, Math.min(1, 0.12 + amount / t.maxHp * 6))
    if (t.hp > 0) return
    if (t.role >= REVIVE_FROM && !t.revived) {
      t.revived = true; t.hp = t.maxHp * REVIVE_HP; t.guard = 1.6
      this.events.push({ type: 'revive', unit: t })
      return
    }
    t.dead = true; t.deadT = 0
    this.alive[t.side]--
    this.kills[1 - t.side]++
    this.events.push({ type: 'death', unit: t, killer: from })
  }

  private hitBase(side: Side, dmg: number) {
    if (this.baseHp[side] <= 0) return
    this.baseHp[side] = Math.max(0, this.baseHp[side] - dmg * (this.frenzy ? 2 : 1))
    this.events.push({ type: 'baseHit', side })
  }

  /** 主堡自卫火力：防止只会近战的一方拿飞行单位没办法 */
  private tower(side: Side, dt: number) {
    if ((this.towerCool[side] -= dt) > 0) return
    let best: Unit | null = null, bd = 19
    this.near(0, baseZ(side), 19, u => {
      if (u.side === side || u.dead) return
      const d = Math.hypot(u.x, u.z - baseZ(side))
      if (d < bd) { bd = d; best = u }
    })
    if (!best) return
    const t = best as Unit
    this.towerCool[side] = 0.7
    this.events.push({ type: 'baseShot', side, x: t.x, y: this.midY(t), z: t.z })
    this.damage(t, 70 + t.maxHp * 0.02, null)
  }

  private separate() {
    for (const u of this.units) {
      if (u.dead) continue
      const fly = ROLES[u.role].fly
      this.near(u.x, u.z, u.radius + 5, o => {
        if (o.id <= u.id || o.dead || ROLES[o.role].fly !== fly) return
        // 同侧列阵中的单位交给槽位管理，互相穿过时不推挤
        if (u.staged && o.staged) return
        const dx = o.x - u.x, dz = o.z - u.z, min = (u.radius + o.radius) * (u.side === o.side ? 0.95 : 1), d2 = dx * dx + dz * dz
        if (d2 >= min * min) return
        const d = Math.sqrt(d2) || 0.01
        const push = (min - d) * 0.45, mu = u.radius ** 2, mo = o.radius ** 2, k = mo / (mu + mo)
        const nx = d2 < 1e-4 ? 1 : dx / d, nz = d2 < 1e-4 ? 0 : dz / d
        u.x -= nx * push * k * 2; u.z -= nz * push * k * 2
        o.x += nx * push * (1 - k) * 2; o.z += nz * push * (1 - k) * 2
      })
      if (!fly) {
        for (const o of MAP.obstacles) this.pushOut(u, o.x, o.z, o.r)
        if (!u.staged) { this.pushOut(u, 0, MAP.baseZ, MAP.baseR - 1); this.pushOut(u, 0, -MAP.baseZ, MAP.baseR - 1) }
      }
      u.x = Math.max(-MAP.halfW + u.radius, Math.min(MAP.halfW - u.radius, u.x))
      u.z = Math.max(-MAP.halfL + 1, Math.min(MAP.halfL - 1, u.z))
    }
  }
  private pushOut(u: Unit, x: number, z: number, r: number) {
    // 大型单位可以半身跨过障碍，否则会卡在通道里
    const dx = u.x - x, dz = u.z - z, min = r + Math.min(u.radius, 1.6), d = Math.hypot(dx, dz)
    if (d >= min) return
    const nx = d < 0.01 ? 1 : dx / d, nz = d < 0.01 ? 0 : dz / d
    u.x = x + nx * min; u.z = z + nz * min
    // 正对圆心时给一个切向滑动，避免原地顶牛
    u.x += (dx >= 0 ? 1 : -1) * 0.04
  }

  private updateFront(dt: number) {
    const line = (side: Side) => {
      const f = forward(side), p: number[] = []
      for (const u of this.units) if (!u.dead && u.side === side && !u.staged && ROLES[u.role].placement === 'block') p.push(u.z * f)
      if (!p.length) return -MAP.baseZ + 8
      p.sort((a, b) => b - a)
      const n = Math.max(1, Math.ceil(p.length * 0.2))
      return p.slice(0, n).reduce((s, v) => s + v, 0) / n
    }
    const target = (-line(0) + line(1)) / 2
    this.front += (target - this.front) * Math.min(1, dt * 0.9)
  }
}
