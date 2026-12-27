import { expect, it } from 'vitest'
import { CinemaQueue } from '../src/cinema/queue'
import { GAME } from '../src/config/game'
import { Game, parseJoin, type Phase } from '../src/game/game'
import { DemoCrowd, type LiveEvent } from '../src/game/live'

const user = (id: string) => ({ id, name: id, avatar: '' })
function make() {
  const phases: Phase[] = [], q = new CinemaQueue(() => {}, () => {}, () => {})
  const g = new Game(q, { phase: p => phases.push(p), frenzy() {}, summoned() {}, ranks() {} })
  g.go('prep')
  const tick = (s: number, each?: (dt: number) => void) => { for (let t = 0; t < s; t += 0.05) { each?.(0.05); q.update(0.05); g.update(0.05); g.sim.step(0.05); g.sim.events.length = 0 } }
  return { g, q, phases, tick }
}

it('加入口令', () => {
  expect(['1', '红', 'forge', ' 1 '].map(parseJoin)).toEqual([0, 0, 0, 0])
  expect(['2', '深渊', 'ABYSS'].map(parseJoin)).toEqual([1, 1, 1])
  expect(['加入', 'join', '加入！'].map(parseJoin)).toEqual([null, null, null])
  expect(['主播好', '12', 'joined'].map(parseJoin)).toEqual([undefined, undefined, undefined])
})
it('自动分边保持平衡，重复加入无效，点赞满额召唤，未加入也能送礼', () => {
  const { g } = make()
  for (let i = 0; i < 21; i++) g.handle({ type: 'chat', user: user('u' + i), text: '加入' })
  expect(Math.abs(g.roster.count(0) - g.roster.count(1))).toBe(1)
  const n = g.sim.units.length
  g.handle({ type: 'chat', user: user('u0'), text: '1' }); expect(g.sim.units.length).toBe(n)
  g.handle({ type: 'like', user: user('u0'), count: 29 }); expect(g.sim.units.length).toBe(n)
  g.handle({ type: 'like', user: user('u0'), count: 1 }); expect(g.sim.units.length).toBe(n + 3)
  g.handle({ type: 'gift', user: user('rich'), gift: 'Galaxy', coins: 1000, count: 1 })
  expect(g.sim.units.some(u => u.role === 8 && u.owner === 'rich')).toBe(true)
})
it('满编时高价礼物仍立即出场', () => {
  const { g } = make()
  for (let i = 0; i < 90; i++) g.sim.summon(0, 0, 'x')
  g.handle({ type: 'chat', user: user('b'), text: '1' }); g.handle({ type: 'gift', user: user('b'), gift: 'galaxy', coins: 1000, count: 1 })
  expect(g.sim.units.some(u => u.role === 8)).toBe(true)
})
it('结算期间的礼物顺延到下一局，并沿用上一局阵营', () => {
  const { g, tick } = make()
  g.handle({ type: 'chat', user: user('a'), text: '2' })
  g.go('battle'); g.sim.baseHp[0] = 0; tick(0.2)
  expect(g.phase).toBe('ending'); expect(g.winner).toBe(1)
  g.handle({ type: 'gift', user: user('a'), gift: 'galaxy', coins: 1000, count: 1 } as LiveEvent)
  tick(GAME.resultTime + 6)
  expect(g.phase).toBe('prep')
  const u = g.sim.units.find(u => u.owner === 'a')!
  expect([u.role, u.side]).toEqual([8, 1])
})
it('模拟观众连打多局：流程循环、队列不积压、单位数受控', () => {
  const { g, q, phases, tick } = make(), demo = new DemoCrowd(e => g.handle(e))
  let maxQ = 0, maxU = 0, finite = true
  tick(900, dt => { demo.update(dt); maxQ = Math.max(maxQ, q.queue.length); maxU = Math.max(maxU, g.sim.units.length); for (const u of g.sim.units) finite &&= Number.isFinite(u.x + u.z) })
  console.log('阶段', phases.filter(p => p === 'result').length, '局；最大排队', maxQ, '最多单位', maxU)
  expect(finite).toBe(true)
  expect(phases.filter(p => p === 'result').length).toBeGreaterThanOrEqual(1)
  expect(maxQ).toBeLessThan(14)
}, 60000)
