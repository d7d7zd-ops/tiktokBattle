import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { Audio } from './audio'
import { CINEMA, CinemaQueue, panelLayout } from './cinema/queue'
import { MAP } from './config/game'
import { SOURCES } from './config/gifts'
import { FACTIONS, ROLES, type Role, type Side } from './config/units'
import { Game } from './game/game'
import { DemoCrowd, connectLive, type LiveEvent } from './game/live'
import { ArmyRenderer } from './render/army'
import { CameraDirector } from './render/camera'
import { Fx } from './render/fx'
import { AnimatedMesh, TIME, studioEnvironment } from './render/material'
import { CinematicStage } from './render/stage'
import { World } from './render/world'
import { FLY_Y, type SimEvent, type Unit } from './sim/sim'
import { Hud, type Plate } from './ui/hud'
import { lang, tr } from './ui/i18n'

const q = new URLSearchParams(location.search)
const stageEl = document.getElementById('stage')!, canvas = document.getElementById('gl') as HTMLCanvasElement
const quality = q.get('quality') ?? 'auto'

// ———————————————— 渲染器 ————————————————
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
renderer.toneMapping = THREE.NeutralToneMapping
renderer.toneMappingExposure = 1.05
renderer.shadowMap.enabled = quality !== 'low'
renderer.shadowMap.type = THREE.PCFShadowMap
renderer.info.autoReset = false

const scene = new THREE.Scene()
scene.background = new THREE.Color('#0c0a16')
scene.fog = new THREE.Fog('#0c0a16', 170, 330)
const environment = studioEnvironment(renderer)
scene.environment = environment; scene.environmentIntensity = 0.5
scene.add(new THREE.HemisphereLight('#c9d8ff', '#6b4a55', 0.95))
const sun = new THREE.DirectionalLight('#fff0dc', 2.5)
sun.castShadow = true
sun.shadow.mapSize.set(2048, 2048)
Object.assign(sun.shadow.camera, { left: -46, right: 46, top: 62, bottom: -62, near: 10, far: 220 })
sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.25
scene.add(sun, sun.target)

const world = new World(), army = new ArmyRenderer(), fx = new Fx(), director = new CameraDirector()
scene.add(world.group, army.group, fx.group)
const stage = new CinematicStage(environment)
const audio = new Audio()

const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 })
const composer = new EffectComposer(renderer, target)
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.5, 0.95)
bloom.enabled = quality !== 'low'
composer.addPass(new RenderPass(scene, director.camera)); composer.addPass(bloom); composer.addPass(new OutputPass())

let resScale = quality === 'low' ? 0.7 : 1
function resize() {
  const w = stageEl.clientWidth, h = stageEl.clientHeight
  // 直播推流最高 1080×1920，再高只是浪费显卡
  const px = Math.min(devicePixelRatio, 1920 / h) * resScale
  renderer.setPixelRatio(px); renderer.setSize(w, h, false)
  composer.setPixelRatio(px); composer.setSize(w, h)
}
addEventListener('resize', resize)

// ———————————————— 兵种图标：直接用模型拍一张 ————————————————
function makeIcons() {
  const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true })
  r.setSize(192, 192); r.toneMapping = THREE.NeutralToneMapping
  const s = new THREE.Scene(), cam = new THREE.PerspectiveCamera(20, 1, 1, 200)
  s.environment = studioEnvironment(r); s.environmentIntensity = 0.7
  s.add(new THREE.HemisphereLight('#ffffff', '#8a7088', 1))
  const l = new THREE.DirectionalLight('#fff4e2', 2.4); l.position.set(4, 8, 9); s.add(l)
  const out = army.geometries.map((row, side) => row.map(g => {
    const m = new AnimatedMesh(g, side as Side, 1); m.count = 1
    g.computeBoundingSphere()
    const b = g.boundingSphere!, a = side ? -0.55 : 0.55
    m.setMatrixAt(0, new THREE.Matrix4().makeRotationY(a)); m.anim.setXYZW(0, 0.6, 0.6, 1, 0)
    s.add(m)
    const c = b.center.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), a)
    cam.position.set(c.x, c.y + b.radius * 1.2, c.z + b.radius * 4.6); cam.lookAt(c)
    r.render(s, cam)
    s.remove(m)
    return r.domElement.toDataURL()
  }))
  r.dispose(); r.forceContextLoss()
  return out
}
const hud = new Hud(document.getElementById('hud')!, makeIcons())

// ———————————————— 演出队列 ————————————————
const findUnit = (id: number): Unit | null => game.sim.units.find(u => u.id === id && !u.dead) ?? null
const cinema = new CinemaQueue(
  p => {
    audio.fanfare(p.side, p.role)
    const spec = CINEMA[p.role]
    // 战斗中只有巨像/君王才短暂跟随，而且用中景，战线始终在画面里
    if (spec.follow > 0 && (!p.low || p.role >= 7)) director.queueFollow(findUnit(p.unitId), p.low ? spec.follow * 0.6 : spec.follow)
    if (p.role >= 7 && !p.low) director.startFollow(findUnit(p.unitId), 0.1)
  },
  () => {},
  c => hud.chip(c.side, c.role, c.users, c.count),
)
stage.onSlam = (p, power) => { director.addShake(power * (p.low ? 0.45 : 0.9)); audio.boom(0.5 + power * 0.7) }

// ———————————————— 游戏流程 ————————————————
const demo = new DemoCrowd(e => game.handle(e))
const lowWarned = [false, false]
let slowmo = 0
const game = new Game(cinema, {
  phase(p) {
    hud.setPhase(p === 'prep', false); cinema.low = p === 'battle'
    if (p === 'prep') { hud.hideResult(); fx.clear(); director.setMode('overview'); demo.newRound(); lowWarned.fill(false) }
    if (p === 'battle') { director.setMode('front'); hud.shout(tr('fight'), `${FACTIONS[0].name[lang]}  VS  ${FACTIONS[1].name[lang]}`, '#ffe45a'); audio.boom(1.4); director.addShake(0.8) }
    if (p === 'ending') {
      slowmo = 1.6
      const w = game.winner
      if (w !== -1) {
        const lose = (1 - w) as Side
        director.showBase(lose)
        if (game.sim.baseHp[lose] <= 0) for (let i = 0; i < 9; i++) setTimeout(() => { fx.explode((Math.random() - 0.5) * 12, 2 + Math.random() * 9, (lose ? -1 : 1) * MAP.baseZ + (Math.random() - 0.5) * 12, w, 5 + Math.random() * 5); director.addShake(0.6); audio.boom(1.5) }, i * 330)
      }
    }
    if (p === 'result') { hud.showResult(game.winner, [game.roster.top(0, 5), game.roster.top(1, 5)], game.winner === -1 ? 0 : game.streak[game.winner]); audio.fanfare(game.winner === 1 ? 1 : 0, 8) }
  },
  frenzy() { hud.setPhase(false, true); hud.shout(tr('frenzyBig'), tr('frenzySub'), '#ff5a3a', 2000); audio.fanfare(0, 7) },
  summoned(side, role) { hud.pulse(side, role); if (role < 2) audio.join() },
  ranks() { ranksDirty = true },
})
let ranksDirty = true

function onSim(e: SimEvent) {
  switch (e.type) {
    case 'spawn': {
      const u = e.unit, land = u.side === 0 ? 300 : 120, sim = game.sim
      setTimeout(() => { if (game.sim === sim) { fx.spawn(u.x, ROLES[u.role].fly ? FLY_Y : 0, u.z, u.side, u.role, u.radius); if (u.role >= 7) { director.addShake(0.5); audio.boom(1.2) } } }, land)
      break
    }
    case 'shot': {
      const u = e.from, def = ROLES[u.role], s = u.scale, hy = (def.fly ? FLY_Y : 0) + def.height * 0.62 * s, f = u.radius + 0.6
      const x0 = u.x + Math.sin(u.heading) * f, z0 = u.z + Math.cos(u.heading) * f
      fx.shot({ x0, y0: hy, z0, x: e.x, y: e.y, z: e.z, dur: e.dur, arc: def.splash ? 2 + Math.hypot(e.x - x0, e.z - z0) * 0.16 : 0, size: [0, 0.17, 0, 0, 0.5, 0.26, 0.42, 0, 1.1][u.role] * s, side: u.side, trail: u.role >= 4 })
      fx.flash(x0, hy, z0, u.side, 0.6 + u.role * 0.18, 0.09)
      audio.shoot(u.role >= 6)
      break
    }
    case 'hit':
      if (e.splash > 0) { fx.explode(e.x, e.splash > 4 ? 1.5 : e.y, e.z, e.side, e.splash); audio.boom(0.4 + e.splash * 0.09); if (e.role >= 7) director.addShake(0.16) }
      else { fx.burst(e.x, e.y, e.z, e.side, e.heavy ? 14 : 3, e.heavy ? 11 : 6, e.heavy ? 0.9 : 0.45); audio.clash() }
      break
    case 'death': {
      const u = e.unit, k = (1 - u.side) as Side
      fx.burst(u.x, game.sim.midY(u), u.z, u.side, 4 + u.role * 5, 5 + u.role, 0.5 + u.role * 0.09)
      if (u.role >= 6) { fx.explode(u.x, 2, u.z, k, u.radius * 2.6); director.addShake(u.role * 0.1); audio.boom(1.3) }
      break
    }
    case 'revive': {
      const u = e.unit
      fx.beam(u.x, u.z, u.radius * 1.1, 30, u.side, 1.2); fx.ring(u.x, u.z, u.radius * 4, u.side, 0.9); fx.ring(u.x, u.z, u.radius * 2.5, u.side, 0.6); fx.burst(u.x, 1, u.z, u.side, 40, 12, 0.9)
      director.addShake(0.4); audio.fanfare(u.side, u.role)
      hud.chip(u.side, u.role, [u.owner || ROLES[u.role].names[u.side][lang]], 1, tr('revive'))
      break
    }
    case 'nova': {
      const u = e.unit
      for (let i = 0; i < 3; i++) setTimeout(() => fx.ring(u.x, u.z, e.r * (0.6 + i * 0.25), u.side, 0.8), i * 110)
      fx.burst(u.x, 2, u.z, u.side, 46, 22, 1); fx.beam(u.x, u.z, u.radius * 1.2, 34, u.side, 0.7)
      director.addShake(0.8); audio.boom(1.6)
      break
    }
    case 'baseHit': {
      world.hitBase(e.side)
      const k = game.sim.baseHp[e.side]
      if (!lowWarned[e.side] && k > 0 && k < world_low) { lowWarned[e.side] = true; hud.shout(`${FACTIONS[e.side].short[lang]} ${tr('baseLow')}`, '', '#ff5a3a', 1500); audio.fanfare(e.side, 5) }
      break
    }
    case 'baseShot': {
      const z = e.side === 0 ? MAP.baseZ : -MAP.baseZ
      fx.shot({ x0: 0, y0: 12, z0: z, x: e.x, y: e.y, z: e.z, dur: 0.12, arc: 0, size: 0.4, side: e.side, trail: false })
      fx.burst(e.x, e.y, e.z, e.side, 8, 8, 0.7)
      break
    }
  }
}
const world_low = game.sim.baseHp[0] * 0.3

// ———————————————— 名牌 ————————————————
const v = new THREE.Vector3()
function updatePlates() {
  const cur = cinema.current, bottom = cur ? 100 - panelLayout(cur.role, cur.low).h * 100 - 3 : 80, list: Plate[] = []
  if (!(cur && !cur.low && CINEMA[cur.role].panel >= 0.29) && (game.phase === 'prep' || game.phase === 'battle')) {
    const seen = new Set<string>()
    const add = (u: Unit, boss: boolean) => {
      const h = ROLES[u.role].height * u.scale + (ROLES[u.role].fly ? FLY_Y : 0)
      v.set(u.x, h + 1, u.z).project(director.camera)
      const x = (v.x * 0.5 + 0.5) * 100, y = (0.5 - v.y * 0.5) * 100
      if (x < 6 || x > 94 || y < 22 || y > (cur?.low ? Math.min(80, bottom) : 80)) return
      list.push({ x, y, name: u.owner, side: u.side, hp: u.hp / u.maxHp, boss })
    }
    for (const u of game.sim.units) if (!u.dead && u.role >= 7 && list.length < 8) { add(u, true); seen.add(u.owner) }
    // 新兵登场 3.5 秒内显示主人名字，观众能立刻找到“我的兵”
    for (let i = game.sim.units.length - 1; i >= 0 && list.length < 16; i--) {
      const u = game.sim.units[i]
      if (u.age > 3.5 || u.dead || !u.owner || seen.has(u.owner)) continue
      seen.add(u.owner); add(u, false)
    }
  }
  hud.setPlates(list)
}

// ———————————————— 主循环 ————————————————
const STEP = 1 / 20
let acc = 0, last = performance.now(), simMs = 0, frameMs = 16, slowFrames = 0, hudT = 0
function frame(now: number) {
  const raw = (now - last) / 1000, dt = Math.min(0.1, raw)
  last = now
  frameMs += (raw * 1000 - frameMs) * 0.05
  if (demo.enabled && (game.phase === 'prep' || game.phase === 'battle')) demo.update(dt)
  cinema.update(dt)
  const cur = cinema.current
  // 巨型单位亮相时战场进入慢动作
  let scale = 1
  if (cur && !cur.low && cur.role >= 7 && cur.t < 0.55) scale = cur.role === 8 ? 0.35 : 0.6
  // 战斗中不拖慢战局，只在君王登场的重击瞬间顿一下
  if (cur && cur.low && cur.role === 8 && cur.t > 0.26 && cur.t < 0.34) scale = 0.4
  if (slowmo > 0) { slowmo -= dt; scale = 0.25 }
  const sdt = dt * scale
  TIME.value += sdt
  game.update(sdt)
  acc += sdt
  const t0 = performance.now()
  while (acc >= STEP) {
    acc -= STEP; game.sim.step(STEP)
    for (const e of game.sim.events) onSim(e)
    game.sim.events.length = 0
  }
  simMs += (performance.now() - t0 - simMs) * 0.05

  const sim = game.sim
  world.update(dt, sim.front, sim.frenzy ? 1 : 0, sim.baseHp)
  army.sync(sim, acc / STEP)
  fx.update(sdt)
  const panelBig = !!cur && !cur.low && CINEMA[cur.role].panel >= 0.29 && cur.t < 0.86
  director.update(dt, sim, panelBig, cur?.low && cur.t < 0.9 ? panelLayout(cur.role, true).h : 0)
  const c = director.target
  sun.target.position.set(0, 0, c.z); sun.position.set(-38, 96, c.z + 40)
  audio.drums(game.phase === 'battle' ? (sim.frenzy ? 1.7 : 1 + Math.min(0.5, (sim.alive[0] + sim.alive[1]) / 400)) : 0)

  renderer.info.reset()
  composer.render(dt)
  stage.update(cur, dt)
  if (!cur) stage.warmUp()
  if (cur) { renderer.autoClear = false; renderer.clearDepth(); renderer.render(stage.scene, stage.camera); renderer.autoClear = true }

  hud.cinema(cur)
  updatePlates()
  if ((hudT -= dt) <= 0) {
    hudT = 0.1
    hud.update(0.1, {
      time: game.phase === 'result' || game.phase === 'ending' ? 0 : game.timer, label: game.phase === 'prep' ? tr('prep') : sim.frenzy ? tr('frenzy') : '',
      hp: sim.baseHp, front: sim.front, alive: sim.alive, reserve: [sim.reserveCount(0), sim.reserveCount(1)],
      players: [game.roster.count(0), game.roster.count(1)], streak: game.streak, counts: game.countUnits(),
    })
    if (game.phase === 'result') hud.resultCountdown(game.timer)
    if (ranksDirty) { ranksDirty = false; hud.setRank(0, game.roster.top(0, 3)); hud.setRank(1, game.roster.top(1, 3)) }
    debugStats?.()
  }
  adapt(dt)
  requestAnimationFrame(frame)
}

/** 帧率不足时逐级降低分辨率，最后关闭辉光；玩法不受影响 */
function adapt(dt: number) {
  if (quality !== 'auto') return
  slowFrames = frameMs > 24 ? slowFrames + dt : Math.max(0, slowFrames - dt)
  if (slowFrames < 3) return
  slowFrames = 0
  if (resScale > 0.62) { resScale -= 0.13; resize() } else bloom.enabled = false
}

// ———————————————— 直播接入 / 演示 / 调试 ————————————————
const ws = q.get('ws')
let debugStats: (() => void) | null = null
if (ws) {
  demo.enabled = false
  connectLive(ws === '1' ? 'ws://127.0.0.1:8787' : ws, e => { if (e.type === 'status') hud.setNet(e.ok ? '' : e.text); else game.handle(e) })
} else hud.setNet('DEMO')
if (q.get('demo') === '0') demo.enabled = false

const test = (side: Side, role: Role, count = 1) => {
  const user = { id: `test-${side}-${role}`, name: ['主播', 'Host'][lang === 'en' ? 1 : 0] + (role + 1), avatar: '' }
  game.roster.join(user.id, user.name, '', side)
  const s = SOURCES[role]
  const e: LiveEvent = role === 0 ? { type: 'chat', user: { ...user, id: user.id + Math.random() }, text: String(side + 1) } : role === 1 ? { type: 'like', user, count: 30 * count } : { type: 'gift', user, gift: s.giftNames[0], coins: s.coins, count }
  game.handle(e)
}
// 数字键 1-9 召唤熔炉，Shift+数字召唤深渊
addEventListener('keydown', e => { const m = /^Digit([1-9])$/.exec(e.code); if (m) test(e.shiftKey ? 1 : 0, (Number(m[1]) - 1) as Role) })

if (!ws || q.has('debug')) {
  const d = document.createElement('div'); d.id = 'debug'
  const fit = () => { d.style.display = innerWidth - stageEl.clientWidth > 540 || q.has('debug') ? '' : 'none' }
  const btn = (label: string, fn: () => void, box: HTMLElement) => { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; box.append(b); return b }
  const grid = () => { const g = document.createElement('div'); g.className = 'grid'; d.append(g); return g }
  const h = (s: string) => { const e = document.createElement('h3'); e.textContent = s; d.append(e) }
  h('控制台（不在直播画面内）')
  const g0 = grid()
  const db = btn(`模拟观众：${demo.enabled ? '开' : '关'}`, () => { demo.enabled = !demo.enabled; db.textContent = `模拟观众：${demo.enabled ? '开' : '关'}` }, g0)
  btn('跳过倒计时', () => { if (game.phase === 'prep' || game.phase === 'result') game.timer = 0 }, g0)
  btn('静音 / 开声', () => { audio.muted = !audio.muted }, g0)
  btn('满编压测', () => { for (const s of [0, 1] as Side[]) for (const [r, n] of [[0, 18], [1, 14], [2, 9], [3, 7], [4, 6], [5, 4], [6, 3], [7, 2], [8, 1]]) for (let i = 0; i < n; i++) game.sim.summon(s, r as Role, '') }, g0)
  h('召唤（键盘 1-9 / Shift+1-9）')
  const g1 = grid()
  for (let r = 0; r < 9; r++) for (const s of [0, 1] as Side[]) btn(`${SOURCES[r].icon} ${ROLES[r].names[s][lang]}`, () => test(s, r as Role), g1)
  const pre = document.createElement('pre'); d.append(pre); document.body.append(d)
  debugStats = () => { const i = renderer.info.render; pre.textContent = `FPS ${(1000 / frameMs).toFixed(0)}  模拟 ${simMs.toFixed(2)}ms\n单位 ${game.sim.units.length}  绘制 ${i.calls}\n三角形 ${(i.triangles / 1000).toFixed(0)}k\n演出队列 ${cinema.queue.length}  倍速 ${cinema.current?.speed.toFixed(2) ?? '-'}` }
  addEventListener('resize', fit); fit()
}

resize()
game.go('prep')
requestAnimationFrame(frame)
if (import.meta.env.DEV) Object.assign(window, { __g: { game, director, cinema, test, fx, renderer } })
