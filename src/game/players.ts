import type { Side } from '../config/units'

export interface Player { id: string; name: string; avatar: string; side: Side; score: number; likes: number }

/** 玩家名册：一局内阵营固定，下一局重新选择 */
export class Roster {
  private map = new Map<string, Player>()
  private counts: [number, number] = [0, 0]

  get(id: string) { return this.map.get(id) }
  count(side: Side) { return this.counts[side] }
  /** 没指定阵营时加入人少的一方；人数相同则加入贡献低的一方 */
  join(id: string, name: string, avatar: string, side?: Side): Player {
    const old = this.map.get(id)
    if (old) return old
    const auto = (): Side => this.counts[0] !== this.counts[1] ? (this.counts[0] < this.counts[1] ? 0 : 1) : this.total(0) !== this.total(1) ? (this.total(0) < this.total(1) ? 0 : 1) : Math.random() < 0.5 ? 0 : 1
    const p: Player = { id, name, avatar, side: side ?? auto(), score: 0, likes: 0 }
    this.map.set(id, p); this.counts[p.side]++
    return p
  }
  total(side: Side) { let s = 0; for (const p of this.map.values()) if (p.side === side) s += p.score; return s }
  top(side: Side, n: number) { return [...this.map.values()].filter(p => p.side === side && p.score > 0).sort((a, b) => b.score - a.score).slice(0, n) }
  sample(side: Side, n: number) {
    const all = [...this.map.values()].filter(p => p.side === side)
    for (let i = 0; i < Math.min(n, all.length); i++) { const j = i + Math.floor(Math.random() * (all.length - i)); [all[i], all[j]] = [all[j], all[i]] }
    return all.slice(0, n)
  }
  clear() { this.map.clear(); this.counts = [0, 0] }
}
