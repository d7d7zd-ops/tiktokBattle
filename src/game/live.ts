import { SOURCES } from '../config/gifts'

/** 与 server/bridge.mjs 约定的统一事件，游戏本体不关心来自真实直播还是模拟 */
export interface LiveUser { id: string; name: string; avatar: string }
export type LiveEvent =
  | { type: 'chat'; user: LiveUser; text: string }
  | { type: 'like'; user: LiveUser; count: number }
  | { type: 'gift'; user: LiveUser; gift: string; coins: number; count: number }
  | { type: 'status'; ok: boolean; text: string }

/** 断线自动重连的 WebSocket 客户端 */
export function connectLive(url: string, on: (e: LiveEvent) => void) {
  let wait = 1000
  const open = () => {
    const ws = new WebSocket(url)
    ws.onopen = () => { wait = 1000 }
    ws.onmessage = m => { try { on(JSON.parse(m.data)) } catch (e) { console.warn('无法解析直播事件', e) } }
    ws.onclose = () => { on({ type: 'status', ok: false, text: '直播桥接已断开，重连中' }); setTimeout(open, wait); wait = Math.min(wait * 2, 15000) }
  }
  open()
}

const NAMES = ['Mia', '小鹿', 'Kenji', 'Luna', '阿豪', 'Diego', 'Sofia', '晚风', 'Omar', 'Nina', '橘子汽水', 'Leo', 'Yuki', '老王', 'Ivy', 'Max', '星河', 'Tariq', 'Emma', '北极熊', 'Rio', 'Zoe', '可乐', 'Finn']

/** 本地演示：模拟一个中等热度直播间的弹幕、点赞和礼物 */
export class DemoCrowd {
  enabled = true
  private users: LiveUser[] = Array.from({ length: 60 }, (_, i) => ({ id: 'demo' + i, name: NAMES[i % NAMES.length] + (i >= NAMES.length ? i : ''), avatar: '' }))
  private timers = { join: 0, like: 1, gift: 3, big: 14 }
  private joined = 0
  constructor(private on: (e: LiveEvent) => void) {}
  newRound() { this.joined = 0 }
  update(dt: number) {
    if (!this.enabled) return
    const t = this.timers, pick = () => this.users[Math.floor(Math.random() * this.users.length)]
    const gift = (role: number, count: number) => { const s = SOURCES[role]; this.on({ type: 'gift', user: pick(), gift: s.giftNames[0], coins: s.coins, count }) }
    if ((t.join -= dt) <= 0 && this.joined < this.users.length) { t.join = 0.5 + Math.random() * 0.9; this.on({ type: 'chat', user: this.users[this.joined++], text: ['1', '2', '加入', 'join'][Math.floor(Math.random() * 4)] }) }
    if ((t.like -= dt) <= 0) { t.like = 0.35; this.on({ type: 'like', user: pick(), count: 5 + Math.floor(Math.random() * 15) }) }
    if ((t.gift -= dt) <= 0) { t.gift = 1 + Math.random() * 2; const r = Math.random(); gift(r < 0.5 ? 2 : r < 0.75 ? 3 : r < 0.92 ? 4 : 5, Math.random() < 0.12 ? 10 : 1 + Math.floor(Math.random() ** 2 * 4)) }
    if ((t.big -= dt) <= 0) { t.big = 11 + Math.random() * 9; const r = Math.random(); gift(r < 0.4 ? 6 : r < 0.75 ? 7 : 8, 1) }
  }
}
