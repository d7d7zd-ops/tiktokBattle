import { describe, expect, it } from 'vitest'
import { ROLES, type Role, type Side } from '../src/config/units'
import { SOURCES, resolveGift } from '../src/config/gifts'
import { BLOCK_HALF, layoutFormation } from '../src/sim/formation'
import { Sim } from '../src/sim/sim'
import { GAME } from '../src/config/game'

const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32 }
const army = (counts: number[]) => counts.flatMap((n, role) => Array.from({ length: n }, () => ({ role: role as Role, radius: ROLES[role].radius })))

/** 返回胜方剩余血量占比（0 方为正，1 方为负） */
function duel(a: [Role, number], b: [Role, number], seed: number) {
  const s = new Sim(rng(seed))
  // 逐组召唤 = 不同观众各送一份；一次送 10 份会合成精英，是另一种玩法
  for (let i = 0; i < a[1]; i++) s.summon(0, a[0], 'a')
  for (let i = 0; i < b[1]; i++) s.summon(1, b[0], 'b')
  s.startBattle()
  for (let i = 0; i < 20 * 90 && s.alive[0] && s.alive[1]; i++) s.step(0.05)
  const left = (side: Side) => s.units.filter(u => u.side === side && !u.dead).reduce((n, u) => n + u.hp, 0)
  const full = (r: Role, n: number) => ROLES[r].hp * ROLES[r].count * n
  return left(0) / full(...a) - left(1) / full(...b)
}

describe('阵型', () => {
  const cases = { 小队: [6, 4, 2, 2, 1, 1, 0, 0, 0], 混编: [36, 24, 16, 12, 9, 9, 4, 2, 1], 满编: [60, 40, 24, 14, 12, 9, 6, 3, 2] }
  for (const [name, c] of Object.entries(cases)) it(`${name}：每个单位都有槽位、左右对称、互不重叠`, () => {
    const u = army(c), s = layoutFormation(u, 200)
    expect(s.filter(Boolean).length).toBe(u.length)
    const block = u.map((x, i) => ({ ...x, ...s[i] })).filter(x => ROLES[x.role].placement === 'block')
    for (const a of block) {
      expect(Math.abs(a.x)).toBeLessThanOrEqual(BLOCK_HALF + 0.01)
      expect(block.some(b => b.role === a.role && Math.abs(b.x + a.x) < 0.01 && Math.abs(b.d - a.d) < 0.01)).toBe(true)
      for (const b of block) if (a !== b) expect(Math.hypot(a.x - b.x, a.d - b.d)).toBeGreaterThan((a.radius + b.radius) * 0.95)
    }
  })
})

describe('礼物映射', () => {
  it('名称优先，未知礼物按价格落档并折算份数', () => {
    expect(resolveGift('Rose', 1)).toEqual({ role: 2, count: 1 })
    expect(resolveGift('Unknown', 1)).toEqual({ role: 2, count: 1 })
    expect(resolveGift('Unknown', 450)).toEqual({ role: 6, count: 1 })
    expect(resolveGift('Lion', 29999)).toEqual({ role: 8, count: 29 })
    expect(new Set(SOURCES.map(s => s.role)).size).toBe(9)
  })
})

describe('战斗', () => {
  it('每条克制关系在同等价值下都成立', () => {
    // 用“镜像内战强度”估算单组价值，换算成等值数量后对打
    const value = ROLES.map(r => {
      const dps = r.dmg / r.cd * (r.splash ? 1.8 : 1) * (r.range > 5 ? 1.25 : 1)
      return r.count * Math.sqrt(r.hp * dps)
    })
    const table: string[] = []
    for (let a = 0; a < 9; a++) for (const b of ROLES[a].beats) {
      const base = Math.max(value[a], value[b], 900)
      const na = Math.max(1, Math.round(base / value[a])), nb = Math.max(1, Math.round(base / value[b]))
      const cap = (n: number) => Math.min(n, 14)
      const r = [1, 2, 3].map(seed => (duel([a as Role, cap(na)], [b, cap(nb)], seed) - duel([b, cap(nb)], [a as Role, cap(na)], seed)) / 2)
      const m = r.reduce((x, y) => x + y) / 3
      table.push(`${ROLES[a].job.zh}×${cap(na)} → ${ROLES[b].job.zh}×${cap(nb)}: ${m.toFixed(2)}`)
    }
    console.log(table.join('\n'))
    for (const t of table) expect(Number(t.split(': ')[1]), t).toBeGreaterThan(0)
  }, 60000)

  it('双方胜率对称，且大规模战斗单步耗时可控', () => {
    let wins = 0, ms = 0, steps = 0, maxAlive = 0
    const durations: number[] = []
    const N = 10
    for (let g = 0; g < N; g++) {
      const r = rng(g * 77 + 5), s = new Sim(r)
      for (let i = 0; i < 25; i++) for (const side of [0, 1] as Side[]) s.summon(side, Math.floor(r() * r() * 7) as Role, 'p')
      s.startBattle()
      let i = 0
      for (; i < 20 * GAME.battleTime && s.baseHp[0] > 0 && s.baseHp[1] > 0; i++) {
        s.frenzy = i > 20 * (GAME.battleTime - GAME.frenzyTime)
        if (i % 24 === 0) s.summon(r() < 0.5 ? 0 : 1, Math.floor(r() ** 2 * 9) as Role, 'p')
        const t = performance.now(); s.step(0.05); ms += performance.now() - t; steps++
        s.events.length = 0
        maxAlive = Math.max(maxAlive, s.alive[0] + s.alive[1])
        for (const u of s.units) if (!Number.isFinite(u.x + u.z + u.hp)) throw new Error('NaN')
      }
      durations.push(Math.round(i / 20))
      if (s.baseHp[0] > s.baseHp[1]) wins++
    }
    console.log(`熔炉胜 ${wins}/${N}，时长 ${durations.join(',')}s，峰值 ${maxAlive} 单位，平均 ${(ms / steps).toFixed(2)}ms/步`)
    expect(wins).toBeGreaterThan(1); expect(wins).toBeLessThan(N - 1)
    expect(ms / steps).toBeLessThan(8)
  }, 120000)

  it('满编后进入预备队，阵亡后补位；十连合成精英', () => {
    const s = new Sim(rng(3))
    s.summon(0, 0, 'x', 9 * 40)
    expect(s.units.some(u => u.elite)).toBe(true)
    for (let i = 0; i < 80; i++) s.summon(0, 0, 'y', 3)
    expect(s.alive[0]).toBe(GAME.unitCap)
    const before = s.reserveCount(0)
    expect(before).toBeGreaterThan(0)
    s.startBattle()
    s.units.slice(0, 10).forEach(u => { u.dead = true; s.alive[0]-- })
    s.step(0.05); s.step(0.05); s.step(0.05)
    expect(s.reserveCount(0)).toBeLessThan(before)
  })
})
