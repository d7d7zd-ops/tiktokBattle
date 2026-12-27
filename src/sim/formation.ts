import { ROLES, type Role } from '../config/units'

export interface Slot { x: number; d: number }
export interface FormationUnit { role: Role; radius: number }

/** 主方阵半宽；其外侧留给突骑 */
export const BLOCK_HALF = 17
const FLANK_X = 21.5

/**
 * 阵型：给一组单位分配槽位。x 为横向位置，d 为到阵前线的纵深。
 *
 *   突骑 |  盾卫 → 步兵 → 巨像 → 射手 → 法师 → 猎手 → 君王  | 突骑
 *                 飞行单位在上空排成 V 字雁阵
 *
 * 规则：同兵种成排、居中展开、奇偶行错位、左右严格对称；行距由最大半径决定，大小单位不会互相穿插。
 */
export function layoutFormation(units: readonly FormationUnit[], maxDepth: number): Slot[] {
  const slots: Slot[] = new Array(units.length)
  const groups = new Map<Role, number[]>()
  units.forEach((u, i) => {
    const g = groups.get(u.role)
    if (g) g.push(i); else groups.set(u.role, [i])
  })
  const block: number[] = []
  let depth = 0
  const roles = [...groups.keys()].sort((a, b) => ROLES[a].rank - ROLES[b].rank)
  for (const role of roles) {
    // 精英体型更大，放在本兵种队列最前、最中间
    const ids = groups.get(role)!.sort((a, b) => units[b].radius - units[a].radius || a - b)
    const place = ROLES[role].placement
    if (place === 'flank') { flank(ids, units, slots); continue }
    if (place === 'air') { wedge(ids, units, slots); continue }
    let i = 0, row = 0
    while (i < ids.length) {
      const r = units[ids[i]].radius
      const gap = r * 2.5
      const cap = Math.max(1, Math.floor((BLOCK_HALF * 2) / gap))
      // 错位行少放一个，才能左右对称
      const n = Math.min(row % 2 && cap > 2 ? cap - 1 : cap, ids.length - i)
      depth += r * 1.25
      // 不满的一行适当拉开，避免中间挤成一坨
      const spread = n > 1 ? Math.min(gap * 1.6, (BLOCK_HALF * 2 - r * 2) / (n - 1)) : 0
      const step = n < cap * 0.6 ? spread : gap
      const xs = Array.from({ length: n }, (_, k) => (k - (n - 1) / 2) * step).sort((a, b) => Math.abs(a) - Math.abs(b))
      for (const x of xs) { slots[ids[i]] = { x, d: depth }; block.push(ids[i]); i++ }
      depth += r * 1.25
      row++
    }
    depth += 0.8
  }
  if (depth > maxDepth) for (const i of block) slots[i].d *= maxDepth / depth
  return slots
}

/** 两翼纵队：左右交替，两列一组向后延伸 */
function flank(ids: number[], units: readonly FormationUnit[], slots: Slot[]) {
  const gap = units[ids[0]].radius * 2.5
  ids.forEach((id, k) => {
    const sign = k % 2 ? 1 : -1, n = k >> 1
    slots[id] = { x: sign * (FLANK_X + (n % 2) * Math.min(gap, 4)), d: 1 + (n >> 1) * gap * 1.1 + (n % 2) * gap * 0.55 }
  })
}

/** V 字雁阵：每 7 架一个楔形，依次向后 */
function wedge(ids: number[], units: readonly FormationUnit[], slots: Slot[]) {
  const gap = units[ids[0]].radius * 2.1
  ids.forEach((id, k) => {
    const w = Math.floor(k / 7), n = k % 7, arm = Math.ceil(n / 2), sign = n % 2 ? 1 : -1
    slots[id] = { x: sign * arm * gap, d: 3 + arm * gap * 0.6 + w * gap * 1.5 }
  })
}
