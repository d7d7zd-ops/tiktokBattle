import { MAP } from '../config/game'
import type { Side } from '../config/units'

const CELL = 2
export const COLS = MAP.halfW * 2 / CELL
export const ROWS = MAP.halfL * 2 / CELL
const N = COLS * ROWS

export const baseZ = (side: Side) => side === 0 ? MAP.baseZ : -MAP.baseZ
/** 前进方向（z 轴符号） */
export const forward = (side: Side) => side === 0 ? -1 : 1

export function cellOf(x: number, z: number) {
  const c = Math.min(COLS - 1, Math.max(0, Math.floor((x + MAP.halfW) / CELL)))
  const r = Math.min(ROWS - 1, Math.max(0, Math.floor((z + MAP.halfL) / CELL)))
  return r * COLS + c
}
const cx = (i: number) => (i % COLS + 0.5) * CELL - MAP.halfW
const cz = (i: number) => (Math.floor(i / COLS) + 0.5) * CELL - MAP.halfL

const blocked = new Uint8Array(N)
for (let i = 0; i < N; i++)
  for (const o of MAP.obstacles)
    if (Math.hypot(cx(i) - o.x, cz(i) - o.z) < o.r + 0.9) blocked[i] = 1

const NB: [number, number, number][] = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]]

/**
 * 流场寻路：每方一张“到敌方主堡的代价图”，几百个单位共享，单个单位只做一次采样。
 * 代价里叠加己方的拥堵密度，后续部队会自动绕开堵塞的通道。
 */
export class FlowField {
  readonly cost = new Float32Array(N)
  private heapI = new Int32Array(N * 8)
  private heapV = new Float32Array(N * 8)
  private size = 0

  constructor(readonly side: Side) { this.compute() }

  compute(density?: Float32Array) {
    const { cost } = this
    cost.fill(1e9)
    this.size = 0
    const tz = baseZ((1 - this.side) as Side)
    for (let i = 0; i < N; i++)
      if (Math.hypot(cx(i), cz(i) - tz) < MAP.baseR) { cost[i] = 0; this.push(i, 0) }
    while (this.size > 0) {
      const d = this.heapV[0], i = this.pop()
      if (d > cost[i]) continue
      const c = i % COLS, r = (i / COLS) | 0
      for (const [dc, dr, w] of NB) {
        const nc = c + dc, nr = r + dr
        if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) continue
        const n = nr * COLS + nc
        if (blocked[n]) continue
        if (dc && dr && (blocked[r * COLS + nc] || blocked[nr * COLS + c])) continue
        const v = d + w * (1 + (density ? Math.min(density[n] * 0.35, 3) : 0))
        if (v < cost[n]) { cost[n] = v; this.push(n, v) }
      }
    }
  }

  /** 写入单位化的前进方向 */
  sample(x: number, z: number, out: { x: number; z: number }) {
    const i = cellOf(x, z), c = i % COLS, r = (i / COLS) | 0
    const here = Math.min(this.cost[i], 1e8)
    let gx = 0, gz = 0
    for (const [dc, dr, w] of NB) {
      const nc = c + dc, nr = r + dr
      if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) continue
      const v = this.cost[nr * COLS + nc]
      if (v >= 1e8) continue
      const gain = (here - v) / w
      if (gain > 0) { gx += dc / w * gain; gz += dr / w * gain }
    }
    const l = Math.hypot(gx, gz)
    if (l < 1e-4) { out.x = 0; out.z = forward(this.side); return }
    out.x = gx / l; out.z = gz / l
  }

  private push(i: number, v: number) {
    const { heapI, heapV } = this
    let k = this.size++
    while (k > 0) {
      const p = (k - 1) >> 1
      if (heapV[p] <= v) break
      heapV[k] = heapV[p]; heapI[k] = heapI[p]; k = p
    }
    heapV[k] = v; heapI[k] = i
  }
  private pop() {
    const { heapI, heapV } = this
    const top = heapI[0], n = --this.size, v = heapV[n], i = heapI[n]
    let k = 0
    for (;;) {
      let c = 2 * k + 1
      if (c >= n) break
      if (c + 1 < n && heapV[c + 1] < heapV[c]) c++
      if (heapV[c] >= v) break
      heapV[k] = heapV[c]; heapI[k] = heapI[c]; k = c
    }
    heapV[k] = v; heapI[k] = i
    return top
  }
}

/** 直线是否被障碍挡住（线段到圆心距离） */
export function lineBlocked(ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1
  for (const o of MAP.obstacles) {
    const t = Math.max(0, Math.min(1, ((o.x - ax) * dx + (o.z - az) * dz) / l2))
    const ex = ax + dx * t - o.x, ez = az + dz * t - o.z
    if (ex * ex + ez * ez < o.r * o.r) return true
  }
  return false
}
