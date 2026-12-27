import type { Role, Side } from '../config/units'

/** 每个兵种的演出规格：panel = 占屏高度比例，dur = 原速时长 */
export const CINEMA: { panel: number; dur: number; follow: number }[] = [
  { panel: 0, dur: 0, follow: 0 },      // 0/1 档数量巨大，走侧边滚动小卡，不占主舞台
  { panel: 0, dur: 0, follow: 0 },
  { panel: 0.15, dur: 2.2, follow: 0 },
  { panel: 0.18, dur: 2.4, follow: 0 },
  { panel: 0.23, dur: 2.9, follow: 0 },
  { panel: 0.29, dur: 3.4, follow: 1.6 },
  { panel: 0.37, dur: 4.0, follow: 2 },
  { panel: 0.47, dur: 5.0, follow: 2.6 },
  { panel: 0.64, dur: 6.8, follow: 3.4 },
]

export interface Cinematic {
  side: Side; role: Role
  users: string[]
  count: number
  /** 镜头跟随的单位 */
  unitId: number
  queuedAt: number
}

export interface Playing extends Cinematic {
  /** 0~1 归一化进度 */
  t: number
  speed: number
  leaving: boolean
  /** 战斗阶段：贴底小画幅 */
  low: boolean
}

/** 战斗中的演出：贴在屏幕最下方的横幅，不遮挡战线 */
export const BATTLE_PANEL = [0, 0, 0.12, 0.135, 0.16, 0.19, 0.23, 0.28, 0.34]
const BOTTOM_MARGIN = 0.02

export interface PanelLayout { h: number; cy: number; big: boolean }
/** 面板布局（屏幕比例）。准备阶段居中大画幅；战斗阶段贴底、图文左右分栏 */
export function panelLayout(role: Role, low: boolean): PanelLayout {
  if (!low) return { h: CINEMA[role].panel, cy: 0.42, big: CINEMA[role].panel >= 0.29 }
  const h = BATTLE_PANEL[role]
  return { h, cy: 1 - BOTTOM_MARGIN - h / 2, big: false }
}

const OUTRO = 0.86
const MIN_SHOW = 0.45

/**
 * 主舞台演出队列。
 * - 优先级：档位为主，等待时间慢慢加分（老化），低档不会永远饿死
 * - 合并：同阵营同兵种排队时合成一条“A、B 等 N 人 ×12”
 * - 加速：按积压的总时长提速，1x ~ 3x；君王最多 1.5x，不能让大哥的钱白花
 * - 抢占：高出 2 档以上的演出会让当前演出立即进入退场
 * - 降级：中低档等太久就转成侧边小卡
 * 部队在收礼瞬间就已参战，队列只影响演出，绝不拖慢战斗生效。
 */
export class CinemaQueue {
  queue: Cinematic[] = []
  current: Playing | null = null
  /** 战斗进行中 → 新演出使用贴底布局 */
  low = false
  private now = 0

  constructor(private onStart: (c: Playing) => void, private onEnd: (c: Playing) => void, private onDowngrade: (c: Cinematic) => void) {}

  push(c: Omit<Cinematic, 'queuedAt' | 'users'> & { user: string }) {
    if (CINEMA[c.role].panel === 0) { this.onDowngrade({ ...c, users: [c.user], queuedAt: this.now }); return }
    // 正在播同一个人的同一兵种：直接累加连击数字
    const cur = this.current
    if (cur && !cur.leaving && cur.side === c.side && cur.role === c.role && cur.users.length === 1 && cur.users[0] === c.user) {
      cur.count += c.count
      return
    }
    const same = this.queue.find(q => q.side === c.side && q.role === c.role)
    if (same) {
      same.count += c.count
      if (!same.users.includes(c.user)) same.users.push(c.user)
      return
    }
    this.queue.push({ side: c.side, role: c.role, count: c.count, unitId: c.unitId, users: [c.user], queuedAt: this.now })
  }

  priority(c: Cinematic) { return c.role * 10 + Math.min(25, (this.now - c.queuedAt) * 1.2) }

  private backlog() { return this.queue.reduce((s, c) => s + CINEMA[c.role].dur, 0) }

  speedFor(role: Role) {
    const cap = role === 8 ? 1.5 : role === 7 ? 2 : 3
    return Math.min(cap, 1 + this.backlog() / 6)
  }

  update(dt: number) {
    this.now += dt
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const c = this.queue[i]
      if (c.role <= 4 && this.now - c.queuedAt > 10) { this.queue.splice(i, 1); this.onDowngrade(c) }
    }
    const cur = this.current
    if (cur) {
      const boss = this.queue.some(q => q.role >= cur.role + 2)
      if (boss && !cur.leaving && cur.t * CINEMA[cur.role].dur > MIN_SHOW && cur.role < 8) { cur.leaving = true; cur.t = Math.max(cur.t, OUTRO) }
      // 平滑变速，避免演出突然“抽帧”
      cur.speed += (this.speedFor(cur.role) - cur.speed) * Math.min(1, dt * 4)
      cur.t += dt * cur.speed / CINEMA[cur.role].dur
      if (cur.t >= OUTRO) cur.leaving = true
      if (cur.t >= 1) { this.current = null; this.onEnd(cur) }
    }
    if (!this.current && this.queue.length) {
      let k = 0
      for (let i = 1; i < this.queue.length; i++) if (this.priority(this.queue[i]) > this.priority(this.queue[k])) k = i
      const [c] = this.queue.splice(k, 1)
      this.current = { ...c, t: 0, speed: this.speedFor(c.role), leaving: false, low: this.low }
      this.onStart(this.current)
    }
  }

  clear() { this.queue = []; this.current = null }
}
