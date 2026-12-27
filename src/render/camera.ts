import * as THREE from 'three'
import type { Sim, Unit } from '../sim/sim'
import { ROLES } from '../config/units'

export type Shot = 'intro' | 'overview' | 'front' | 'follow' | 'base'
interface Pose { x: number; y: number; z: number; dist: number; pitch: number; yaw: number }

/**
 * 导播镜头：平时盯战线，定时切换景别；高阶单位登场后切到跟随，跟完或单位阵亡就回到战线。
 * 只对目标参数做临界阻尼，镜头永远不会瞬移晕人。
 */
export class CameraDirector {
  readonly camera = new THREE.PerspectiveCamera(30, 9 / 16, 5, 420)
  mode: Shot = 'intro'
  private cur: Pose = { x: 0, y: 0, z: 0, dist: 210, pitch: 0.62, yaw: 0.5 }
  private vel: Pose = { x: 0, y: 0, z: 0, dist: 0, pitch: 0, yaw: 0 }
  private follow: Unit | null = null
  private followT = 0
  private pendingFollow: { unit: Unit; dur: number } | null = null
  private shake = 0
  private t = 0
  private lift = 0
  private baseSide: 0 | 1 = 0

  /** 演出面板播放期间镜头先飞到位，面板一收就是主角特写 */
  startFollow(unit: Unit | null, dur: number) { if (unit && !unit.dead) { this.follow = unit; this.followT = dur } }
  queueFollow(unit: Unit | null, dur: number) { this.pendingFollow = unit ? { unit, dur } : null }
  addShake(v: number) { this.shake = Math.min(1.6, this.shake + v) }
  showBase(side: 0 | 1) { this.mode = 'base'; this.baseSide = side; this.follow = null; this.pendingFollow = null }
  setMode(m: Shot) { this.mode = m; if (m !== 'front') { this.follow = null; this.pendingFollow = null } }
  get following() { return this.follow }
  get target() { return this.cur }

  update(dt: number, sim: Sim, cinematicActive: boolean, bottomPanel = 0) {
    this.t += dt
    const want: Pose = { x: 0, y: 0, z: 0, dist: 150, pitch: 0.92, yaw: 0 }
    let omega = 2.2
    if (this.pendingFollow && sim.fighting) {
      // 战斗中不为登场拉走镜头：等主角杀到战线附近再给特写，对抗始终在画面里
      const { unit, dur } = this.pendingFollow
      if (unit.dead) this.pendingFollow = null
      else if (Math.abs(unit.z - sim.front) < 17) { this.startFollow(unit, dur); this.pendingFollow = null }
    } else if (this.pendingFollow && !cinematicActive) { this.startFollow(this.pendingFollow.unit, this.pendingFollow.dur); this.pendingFollow = null }
    const f = this.follow
    if (f && (this.mode === 'front' || this.mode === 'overview')) {
      if (!cinematicActive) this.followT -= dt
      if (this.followT <= 0 || f.dead) this.follow = null
      const def = ROLES[f.role], h = def.height * f.scale
      want.x = f.x * 0.8; want.y = (def.fly ? 6 : h * 0.4); want.z = f.z
      want.dist = 26 + h * 4.6; want.pitch = 0.6
      if (sim.fighting) { want.dist = 74 + h * 1.6; want.pitch = 0.76; want.z = f.z * 0.45 + sim.front * 0.55; want.x = f.x * 0.4 }
      want.yaw = sim.fighting ? 0.25 : (f.side === 0 ? 1.2 : 0.45) + Math.sin(this.t * 0.5) * 0.12
      omega = 4
    } else if (this.mode === 'overview') {
      // 准备阶段：两军对垒全景，缓慢摇移
      want.dist = 172; want.pitch = 0.9; want.yaw = Math.sin(this.t * 0.22) * 0.13; want.z = 2
    } else if (this.mode === 'front') {
      // 每 9 秒换一次景别：中景 → 侧推 → 全景
      const k = Math.floor(this.t / 9) % 3
      want.z = sim.front * 0.92 + 2
      want.dist = [118, 92, 142][k]; want.pitch = [0.88, 0.72, 0.95][k]; want.yaw = [0.06, k === 1 && Math.floor(this.t / 27) % 2 ? -0.38 : 0.38, -0.05][k] + Math.sin(this.t * 0.3) * 0.05
      want.x = Math.sin(this.t * 0.35) * [4, 6, 1][k]
      omega = 1.5
    } else if (this.mode === 'base') {
      want.z = this.baseSide === 0 ? 46 : -46; want.y = 4; want.dist = 74; want.pitch = 0.55; want.yaw = Math.sin(this.t * 0.4) * 0.25; omega = 2.4
    } else { want.dist = 185; want.yaw = 0.3; omega = 1.2 }

    // 底部有演出横幅时，把战线推到画面上半部，谁都不挡谁
    if (bottomPanel > 0 || this.lift > 0.001) this.lift += (bottomPanel - this.lift) * Math.min(1, dt * 3.5)
    if (this.mode === 'front') want.z += want.dist * 0.05

    for (const k of Object.keys(want) as (keyof Pose)[]) {
      // 临界阻尼弹簧
      const x = this.cur[k] - want[k], tmp = (this.vel[k] + omega * x) * dt, e = Math.exp(-omega * dt)
      this.vel[k] = (this.vel[k] - omega * tmp) * e
      this.cur[k] = want[k] + (x + tmp) * e
    }
    this.shake = Math.max(0, this.shake - dt * 2.4)
    const c = this.cur, s = this.shake * this.shake * c.dist * 0.008
    const h = Math.cos(c.pitch) * c.dist
    this.camera.position.set(
      c.x + Math.sin(c.yaw) * h + Math.sin(this.t * 47) * s,
      c.y + Math.sin(c.pitch) * c.dist + Math.sin(this.t * 53 + 1) * s,
      c.z + Math.cos(c.yaw) * h)
    this.camera.setViewOffset(9, 16, 0, this.lift * 0.42 * 16, 9, 16)
    this.camera.lookAt(c.x + Math.sin(this.t * 41) * s * 0.5, c.y, c.z)
  }
}
