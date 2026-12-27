import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

/** 顶点着色器里的“骨骼”类型：每个部件只记一个轴心 + 一个类型，动画全部在 GPU 上算 */
export const P = {
  body: 0, legL: 1, legR: 2, armL: 3, armR: 4, head: 5, tentacle: 6, wingL: 7, wingR: 8,
  spinY: 9, spinZ: 10, wheel: 11, recoil: 12, jaw: 13, crabL: 14, crabR: 15, float: 16,
} as const

export type V3 = [number, number, number]
type V2 = [number, number]
/** 表面材质：颜色 + 金属度 + 粗糙度 + 自发光 */
export interface Skin { c: string; me: number; ro: number; g?: number; to?: string }
interface Opt { r?: V3; s?: V3; g?: number; /** 底部渐变色 */ to?: string }
const UP = new THREE.Vector3(0, 1, 0)

/**
 * 模型构建器。同一份造型代码按精度出两版：
 * hero=false 战场版（省面数），hero=true 登场演出特写版（圆角、曲面更细）。
 */
export class ModelBuilder {
  private geos: THREE.BufferGeometry[] = []
  private cur: { type: number; pivot: V3; phase: number } = { type: 0, pivot: [0, 0, 0], phase: 0 }
  /** lod：战场版的曲面密度，数量越多的兵种越低 */
  constructor(readonly hero = false, private lod = 0.55) {}

  part(type: number, pivot: V3 = [0, 0, 0], phase = 0) { this.cur = { type, pivot, phase }; return this }
  body() { return this.part(P.body) }
  /** 左右对称地建两次，s = +1 / -1 */
  mirror(fn: (s: 1 | -1) => void) { fn(1); fn(-1); return this }
  /** 仅特写版才有的小细节 */
  fine(fn: () => void) { if (this.hero) fn(); return this }
  private seg(size: number, lo: number, hi: number) {
    // 小零件自动减面
    const k = Math.min(1, 0.45 + size * 0.55)
    return Math.max(lo, Math.round((this.hero ? hi : hi * this.lod) * k))
  }

  private add(g: THREE.BufferGeometry, pos: V3, skin: Skin, o: Opt = {}) {
    if (o.s) g.scale(...o.s)
    if (o.r) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...o.r)))
    g.translate(...pos)
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k)
    const p = g.attributes.position, n = p.count, a = new THREE.Color(skin.c), b = new THREE.Color(o.to ?? skin.to ?? skin.c), c = new THREE.Color()
    if (!g.index) g.setIndex([...Array(n).keys()])
    g.clearGroups(); g.computeBoundingBox()
    const y0 = g.boundingBox!.min.y, h = g.boundingBox!.max.y - y0 || 1
    const col = new Float32Array(n * 3), part = new Float32Array(n * 4), misc = new Float32Array(n * 4)
    for (let i = 0; i < n; i++) {
      c.lerpColors(b, a, Math.min(1, (p.getY(i) - y0) / h * 1.25))
      col.set([c.r, c.g, c.b], i * 3)
      part.set([...this.cur.pivot, this.cur.type], i * 4)
      misc.set([o.g ?? skin.g ?? 0, this.cur.phase, skin.me, skin.ro], i * 4)
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    g.setAttribute('aPart', new THREE.BufferAttribute(part, 4))
    g.setAttribute('aMisc', new THREE.BufferAttribute(misc, 4))
    this.geos.push(g)
    return this
  }

  /** 圆角盒 */
  box(size: V3, pos: V3, skin: Skin, o?: Opt & { rad?: number }) {
    const m = Math.min(...size), big = Math.max(...size)
    if (!this.hero && (big < 0.34 || m < 0.07)) return this.add(new THREE.BoxGeometry(...size), pos, skin, o)
    return this.add(new RoundedBoxGeometry(size[0], size[1], size[2], this.hero ? 3 : 1, Math.min(m * 0.49, o?.rad ?? Math.min(0.16, m * 0.28))), pos, skin, o)
  }
  /** 旋转体，轮廓从下到上 [半径, 高度] */
  lathe(profile: V2[], pos: V3, skin: Skin, o?: Opt) {
    const r = Math.max(...profile.map(p => p[0]))
    let pts = profile.map(p => new THREE.Vector2(Math.max(0.0001, p[0]), p[1]))
    if (this.hero && pts.length > 3) pts = new THREE.SplineCurve(pts).getPoints(pts.length * 3)
    return this.add(new THREE.LatheGeometry(pts, this.seg(r, 7, 30)), pos, skin, o)
  }
  /** 带倒角的圆柱/圆台：上半径、下半径、高 */
  cyl(rt: number, rb: number, h: number, pos: V3, skin: Skin, o?: Opt) {
    const b = Math.min(h * 0.3, Math.max(rt, rb) * 0.18, 0.12), H = h / 2, v = (x: number, y: number) => new THREE.Vector2(Math.max(0.0001, x), y)
    const pts = [v(0, -H), v(rb - b * 1.3, -H), v(rb, -H + b), v(rt, H - b), v(rt - b * 1.3, H), v(0, H)]
    if (this.hero) { pts.splice(2, 0, v(rb - b * 0.3, -H + b * 0.25)); pts.splice(5, 0, v(rt - b * 0.3, H - b * 0.25)) }
    return this.add(new THREE.LatheGeometry(pts, this.seg(Math.max(rt, rb), 6, 26)), pos, skin, o)
  }
  /** 圆头锥：角、牙、刺 */
  cone(r: number, h: number, pos: V3, skin: Skin, o?: Opt) {
    return this.add(new THREE.LatheGeometry([[0, -h / 2], [r * 0.9, -h / 2], [r, -h / 2 + r * 0.18], [r * 0.55, h * 0.08], [r * 0.12, h * 0.44], [0, h / 2]].map(p => new THREE.Vector2(Math.max(0.0001, p[0]), p[1])), this.seg(r, 5, 16)), pos, skin, o)
  }
  ball(r: number, pos: V3, skin: Skin, o?: Opt) { const n = this.seg(r, 7, 30); return this.add(new THREE.SphereGeometry(r, n, Math.max(5, Math.round(n * 0.62))), pos, skin, o) }
  /** 球冠：眼睑、肩甲、头盔。th = 从顶部张开的角度 */
  dome(r: number, th: number, pos: V3, skin: Skin, o?: Opt) {
    const n = this.seg(r, 7, 28), a = new THREE.SphereGeometry(r, n, Math.max(3, Math.round(n * 0.4)), 0, Math.PI * 2, 0, th)
    const p = a.attributes.position, idx = [...a.index!.array], base = p.count, ring = base - (n + 1)
    // 内壁收口，侧面看不会穿帮
    const y = r * Math.cos(th) + r * 0.02, pos2 = [...p.array, 0, y, 0], nor = [...a.attributes.normal.array, 0, -1, 0]
    for (let i = 0; i < n; i++) idx.push(ring + i, ring + i + 1, base)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos2, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx)
    return this.add(g, pos, skin, o)
  }
  gem(r: number, pos: V3, skin: Skin, o?: Opt) { return this.add(new THREE.OctahedronGeometry(r, 0), pos, skin, o) }
  ring(R: number, r: number, pos: V3, skin: Skin, o?: Opt) { return this.add(new THREE.TorusGeometry(R, r, this.hero ? 10 : 5, this.seg(R, 9, 36)), pos, skin, o) }

  /** 沿平滑曲线扫掠的渐变粗细管：触手、角、尾、管线。fat 可自定义各处粗细 */
  tube(pts: V3[], r0: number, r1: number, skin: Skin, o: Opt & { fat?: (t: number) => number } = {}) {
    const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), len = curve.getLength()
    const n = Math.max(4, Math.round((this.hero ? 9 : 4) + len * (this.hero ? 2.4 : this.lod * 1.45))), m = this.seg(Math.max(r0, r1) * 1.4, 5, 16)
    const f = curve.computeFrenetFrames(n, false), pos: number[] = [], nor: number[] = [], idx: number[] = [], v = new THREE.Vector3(), d = new THREE.Vector3()
    const rings: [number, number, number][] = [[0, 0.02, -0.5], [0, 0.72, -0.28]]
    for (let i = 0; i <= n; i++) rings.push([i, 1, 0])
    rings.push([n, 0.72, 0.28], [n, 0.02, 0.5])
    for (const [i, k, cap] of rings) {
      const t = i / n, c = curve.getPointAt(t), r = o.fat ? o.fat(t) : r0 + (r1 - r0) * t
      c.addScaledVector(f.tangents[i], cap * r * 1.6)
      for (let j = 0; j <= m; j++) {
        const a = j / m * Math.PI * 2
        d.copy(f.normals[i]).multiplyScalar(Math.cos(a)).addScaledVector(f.binormals[i], Math.sin(a))
        v.copy(c).addScaledVector(d, r * k); pos.push(v.x, v.y, v.z)
        if (cap) d.multiplyScalar(k).addScaledVector(f.tangents[i], Math.sign(cap) * (1.15 - k)).normalize()
        nor.push(d.x, d.y, d.z)
      }
    }
    for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < m; j++) { const a = i * (m + 1) + j, b = a + m + 1; idx.push(a, a + 1, b, b, a + 1, b + 1) }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx)
    return this.add(g, [0, 0, 0], skin, o)
  }
  /** 在曲线上等距取点，用来排鳞片/吸盘/背刺 */
  along(pts: V3[], n: number, fn: (p: V3, t: number, dir: THREE.Vector3) => void) {
    const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)))
    for (let i = 0; i < n; i++) { const t = n < 2 ? 0.5 : i / (n - 1), p = c.getPointAt(t); fn([p.x, p.y, p.z], t, c.getTangentAt(t)) }
    return this
  }
  /** 带倒角的平板：盾、鳍、翼膜、刀刃。轮廓在 XY 平面，smooth 时走样条 */
  plate(outline: V2[], thick: number, pos: V3, skin: Skin, o: Opt & { smooth?: boolean } = {}) {
    let pts = outline.map(p => new THREE.Vector2(...p))
    if (o.smooth) pts = new THREE.SplineCurve([...pts, pts[0]]).getPoints(outline.length * (this.hero ? 5 : 2)).slice(0, -1)
    const bev = Math.min(0.07, thick * 0.4)
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: thick - bev * 2, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelOffset: -bev, bevelSegments: this.hero ? 3 : 1, curveSegments: 1 })
    g.translate(0, 0, -(thick - bev * 2) / 2)
    return this.add(g, pos, skin, o)
  }

  build(): THREE.BufferGeometry {
    const g = mergeGeometries(this.geos)!
    g.computeBoundingBox()
    bakeAO(g)
    return g
  }
  static readonly up = UP
}

/** 体素化环境光遮蔽：部件接缝、腋下、甲片下方自然变暗，体感立刻“实”起来。运行时零开销 */
function bakeAO(g: THREE.BufferGeometry) {
  const R = 34, bb = g.boundingBox!, size = bb.getSize(new THREE.Vector3()), cell = Math.max(size.x, size.y, size.z) / (R - 6)
  const ox = bb.min.x - cell * 3, oy = bb.min.y - cell * 3, oz = bb.min.z - cell * 3
  const occ = new Uint8Array(R * R * R), p = g.attributes.position.array, nor = g.attributes.normal.array, idx = g.index!.array
  const at = (x: number, y: number, z: number) => { const i = ((x - ox) / cell) | 0, j = ((y - oy) / cell) | 0, k = ((z - oz) / cell) | 0; return i < 0 || j < 0 || k < 0 || i >= R || j >= R || k >= R ? -1 : (k * R + j) * R + i }
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3
    const e = Math.max(Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]), Math.hypot(p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]))
    const n = Math.min(16, Math.max(1, Math.ceil(e / cell * 1.3)))
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
      const u = i / n, v = j / n, w = 1 - u - v, q = at(p[a] * w + p[b] * u + p[c] * v, p[a + 1] * w + p[b + 1] * u + p[c + 1] * v, p[a + 2] * w + p[b + 2] * u + p[c + 2] * v)
      if (q >= 0) occ[q] = 1
    }
  }
  const dirs: number[][] = []
  for (let i = 0; i < 20; i++) { const y = 1 - (i + 0.5) / 10, r = Math.sqrt(1 - y * y), a = i * 2.39996; dirs.push([Math.cos(a) * r, y, Math.sin(a) * r]) }
  const col = g.attributes.color, misc = g.attributes.aMisc, y0 = bb.min.y, h = size.y
  for (let i = 0; i < col.count; i++) {
    if (misc.getX(i) > 0) continue
    const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2], nx = nor[i * 3], ny = nor[i * 3 + 1], nz = nor[i * 3 + 2]
    let sum = 0, tot = 0
    for (const d of dirs) {
      const dot = d[0] * nx + d[1] * ny + d[2] * nz
      if (dot < 0.15) continue
      tot += dot
      for (let s = 1; s <= 5; s++) {
        const q = at(x + nx * cell * 1.5 + d[0] * cell * s, y + ny * cell * 1.5 + d[1] * cell * s, z + nz * cell * 1.5 + d[2] * cell * s)
        if (q >= 0 && occ[q]) { sum += dot * (1 - (s - 1) / 6); break }
      }
    }
    const ao = 1 - Math.min(0.72, sum / (tot || 1) * 0.95), k = ao * (0.78 + 0.26 * Math.min(1, (y - y0) / h * 1.6))
    col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k)
  }
}
