import { expect, it } from 'vitest'
import { CinemaQueue } from '../src/cinema/queue'
import { ROLES } from '../src/config/units'
import { Game } from '../src/game/game'
import { DemoCrowd } from '../src/game/live'

/** 付费体验的底线：从接敌到阵亡的中位存活时间（秒） */
it('越贵的兵活得越久，付费兵不会一碰就没', () => {
  const life: number[][] = ROLES.map(() => []), rounds: number[] = []
  const q = new CinemaQueue(() => {}, () => {}, () => {})
  let t = 0, start = 0
  const g = new Game(q, { phase(p) { if (p === 'battle') start = t; if (p === 'ending') rounds.push(Math.round(t - start)) }, frenzy() {}, summoned() {}, ranks() {} })
  const demo = new DemoCrowd(e => g.handle(e)), met = new Map<number, number>()
  g.go('prep')
  for (; t < 2400; t += 0.05) {
    if (g.phase === 'prep' || g.phase === 'battle') demo.update(0.05)
    g.update(0.05); g.sim.step(0.05)
    for (const u of g.sim.units) if (!met.has(u.id) && u.hp < u.maxHp) met.set(u.id, t)
    for (const e of g.sim.events) if (e.type === 'death') life[e.unit.role].push(t - (met.get(e.unit.id) ?? t))
    g.sim.events.length = 0
    if (g.phase === 'result') met.clear()
  }
  const med = life.map(l => l.sort((a, b) => a - b)[l.length >> 1] ?? 999)
  console.log('局长', rounds.join(','), '\n' + med.map((m, i) => `${ROLES[i].job.zh} ${m.toFixed(1)}s (${life[i].length})`).join('  '))
  expect(med[8]).toBeGreaterThan(25); expect(med[7]).toBeGreaterThan(20); expect(med[6]).toBeGreaterThan(12); expect(med[5]).toBeGreaterThan(8)
  for (const i of [2, 3, 4]) expect(med[i]).toBeGreaterThan(4)
}, 90000)
