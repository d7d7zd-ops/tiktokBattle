import { expect, it } from 'vitest'
import { CINEMA, CinemaQueue, type Cinematic } from '../src/cinema/queue'
import type { Role } from '../src/config/units'

function make() {
  const log: string[] = [], down: Cinematic[] = []
  const q = new CinemaQueue(c => log.push(`+${c.role}`), c => log.push(`-${c.role}`), c => down.push(c))
  const push = (role: Role, user = 'a', count = 1) => q.push({ side: 0, role, user, count, unitId: 1 })
  const run = (s: number) => { for (let i = 0; i < s * 60; i++) q.update(1 / 60) }
  return { q, log, down, push, run }
}

it('占屏大小与时长随档位递增', () => {
  for (let i = 3; i < 9; i++) { expect(CINEMA[i].panel).toBeGreaterThan(CINEMA[i - 1].panel); expect(CINEMA[i].dur).toBeGreaterThan(CINEMA[i - 1].dur) }
})
it('高档优先播放', () => {
  const { log, push, run } = make()
  push(2); push(5); push(8); push(4); run(30)
  expect(log.filter(l => l[0] === '+')).toEqual(['+8', '+5', '+4', '+2'])
})
it('高档抢占正在播放的低档，相近档位不抢占', () => {
  const a = make(); a.push(3); a.run(0.1); a.push(8); a.run(1.2)
  expect(a.log).toEqual(['+3', '-3', '+8'])
  const b = make(); b.push(7); b.run(1); b.push(8); b.run(1)
  expect(b.log).toEqual(['+7'])
})
it('同兵种合并，连击累加', () => {
  const { q, push, run } = make()
  push(8); run(0.1)
  push(2, 'a'); push(2, 'b'); push(2, 'a', 5)
  expect(q.queue.length).toBe(1)
  expect(q.queue[0].count).toBe(7); expect(q.queue[0].users).toEqual(['a', 'b'])
  push(8, 'a'); expect(q.current!.count).toBe(2)
})
it('积压时加速，且君王有速度上限', () => {
  const { q } = make()
  expect(q.speedFor(4)).toBe(1)
  for (const side of [0, 1] as const) for (const role of [4, 5, 6, 7] as Role[]) q.push({ side, role, user: 'u', count: 1, unitId: 1 })
  expect(q.speedFor(4)).toBe(3); expect(q.speedFor(8)).toBe(1.5)
})
it('低档等太久降级为小卡，不丢失', () => {
  const { down, push, run } = make()
  push(8, 'x'); run(0.1); push(8, 'y'); push(8, 'z'); push(7, 'k'); push(2, 'poor'); run(25)
  expect(down.some(d => d.users[0] === 'poor')).toBe(true)
})
