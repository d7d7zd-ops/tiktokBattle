import { CinemaQueue } from '../cinema/queue'
import { GAME } from '../config/game'
import { LIKES_PER_SQUAD, resolveGift } from '../config/gifts'
import type { Role, Side } from '../config/units'
import { Sim, type Unit } from '../sim/sim'
import type { LiveEvent, LiveUser } from './live'
import { Roster } from './players'

export type Phase = 'prep' | 'battle' | 'ending' | 'result'
export interface GameHooks {
  phase(p: Phase): void
  frenzy(): void
  summoned(side: Side, role: Role, user: string, count: number): void
  ranks(): void
}

const SIDE_WORDS: [RegExp, RegExp] = [/^(1+|红|炉|熔炉|火|forge|fire|red)$/i, /^(2+|蓝|潮|深渊|海|abyss|tide|sea|blue)$/i]
const JOIN_WORD = /^(加入|join|进|来|\+1|play)[!！.。]?$/i

/** undefined = 不是加入指令；null = 加入但没选边 */
export function parseJoin(text: string): Side | null | undefined {
  const t = text.trim()
  if (SIDE_WORDS[0].test(t)) return 0
  if (SIDE_WORDS[1].test(t)) return 1
  return JOIN_WORD.test(t) ? null : undefined
}

export class Game {
  sim = new Sim()
  roster = new Roster()
  phase: Phase = 'prep'
  timer = GAME.prepTime
  winner: Side | -1 = -1
  streak: [number, number]
  unitCounts: number[][] = [new Array(9).fill(0), new Array(9).fill(0)]
  private wave = 0
  private held: LiveEvent[] = []
  private lastSide = new Map<string, Side>()

  constructor(private cinema: CinemaQueue, private hooks: GameHooks) {
    let s: [number, number] = [0, 0]
    try { const v = JSON.parse(localStorage.getItem('fvt-streak') ?? ''); if (Array.isArray(v) && v.length === 2) s = [Number(v[0]) || 0, Number(v[1]) || 0] } catch { /* 首次运行 */ }
    this.streak = s
  }

  handle(e: LiveEvent) {
    if (e.type === 'status') return
    if (e.type === 'chat' && parseJoin(e.text) === undefined) return
    // 结算期间的互动不丢，顺延到下一局开场
    if (this.phase === 'ending' || this.phase === 'result') { if (this.held.length < 3000) this.held.push(e); return }
    if (e.type === 'chat') {
      if (this.roster.get(e.user.id)) return
      const side = parseJoin(e.text)
      const p = this.enter(e.user, side ?? undefined)
      p.score += 1
      this.deploy(p.side, 0, p.name, 1)
    } else if (e.type === 'like') {
      const p = this.enter(e.user)
      const before = Math.floor(p.likes / LIKES_PER_SQUAD)
      p.likes += e.count
      const n = Math.floor(p.likes / LIKES_PER_SQUAD) - before
      if (n > 0) { p.score += n; this.deploy(p.side, 1, p.name, n) }
    } else {
      const { role, count } = resolveGift(e.gift, e.coins), p = this.enter(e.user)
      p.score += e.coins * e.count
      this.deploy(p.side, role, p.name, count * e.count)
    }
    this.hooks.ranks()
  }

  /** 没指定阵营时，优先沿用上一局的选择 */
  private enter(u: LiveUser, side?: Side) { return this.roster.join(u.id, u.name, u.avatar, side ?? this.lastSide.get(u.id)) }

  private deploy(side: Side, role: Role, user: string, count: number) {
    const lead: Unit | null = this.sim.summon(side, role, user, count)
    this.cinema.push({ side, role, user, count, unitId: lead?.id ?? -1 })
    this.hooks.summoned(side, role, user, count)
  }

  /** realDt 用于流程计时，simDt 已乘上慢动作系数 */
  update(dt: number) {
    this.timer -= dt
    if (this.phase === 'prep' && this.timer <= 0) this.go('battle')
    else if (this.phase === 'battle') {
      if (!this.sim.frenzy && this.timer <= GAME.frenzyTime) { this.sim.frenzy = true; this.hooks.frenzy() }
      if ((this.wave -= dt) <= 0) { this.wave = GAME.waveInterval; this.sendWave() }
      const [a, b] = this.sim.baseHp
      if (a <= 0 || b <= 0 || this.timer <= 0) this.finish()
    } else if (this.phase === 'ending' && this.timer <= 0) this.go('result')
    else if (this.phase === 'result' && this.timer <= 0) this.newRound()
  }

  /** 定期让已加入的玩家自动补兵；一方没人时由守军顶上，战场不会冷场 */
  private sendWave() {
    for (const side of [0, 1] as Side[]) {
      if (this.sim.reserveCount(side) > 0 || this.sim.alive[side] > GAME.unitCap * 0.7) continue
      const list = this.roster.sample(side, GAME.wavePlayers)
      for (const p of list) this.sim.summon(side, 0, p.name)
      for (let i = list.length; i < 2; i++) this.sim.summon(side, 0, '')
    }
  }

  private finish() {
    const [a, b] = this.sim.baseHp, k = this.sim.kills
    const d = a !== b ? a - b : k[0] - k[1]
    this.winner = d > 0 ? 0 : d < 0 ? 1 : -1
    const w = this.winner
    if (w !== -1) { this.streak[w]++; this.streak[1 - w] = 0 }
    try { localStorage.setItem('fvt-streak', JSON.stringify(this.streak)) } catch { /* 隐私模式 */ }
    this.sim.fighting = false
    this.go('ending')
  }

  private newRound() {
    for (const s of [0, 1] as Side[]) for (const p of this.roster.sample(s, Infinity)) this.lastSide.set(p.id, s)
    this.roster.clear()
    this.sim = new Sim()
    this.go('prep')
    this.hooks.ranks()
    const held = this.held; this.held = []
    for (const e of held) this.handle(e)
  }

  go(p: Phase) {
    this.phase = p
    this.timer = { prep: GAME.prepTime, battle: GAME.battleTime, ending: 4.5, result: GAME.resultTime }[p]
    if (p === 'battle') { this.wave = 3; this.sim.startBattle() }
    if (p === 'ending') this.cinema.clear()
    this.hooks.phase(p)
  }

  countUnits() {
    for (const r of this.unitCounts) r.fill(0)
    for (const u of this.sim.units) if (!u.dead) this.unitCounts[u.side][u.role]++
    return this.unitCounts
  }
}
