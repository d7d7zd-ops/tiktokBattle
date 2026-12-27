import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

/** 顶点着色器里的“骨骼”类型：每个部件只记一个轴心 + 一个类型，动画全部在 GPU 上算 */
export const P = {
  body: 0, legL: 1, legR: 2, armL: 3, armR: 4, head: 5, tentacle: 6, wingL: 7, wingR: 8,
  spinY: 9, spinZ: 10, wheel: 11, recoil: 12, jaw: 13, crabL: 14, crabR: 15, float: 16,
} as const

type V3 = [number, number, number]
interface Opt { r?: V3; g?: number; s?: V3 }

export class ModelBuilder {
  private geos: THREE.BufferGeometry[] = []
  private cur: { type: number; pivot: V3; phase: number } = { type: 0, pivot: [0, 0, 0], phase: 0 }

  part(type: number, pivot: V3 = [0, 0, 0], phase = 0) { this.cur = { type, pivot, phase }; return this }
  body() { return this.part(P.body) }
  /** 左右对称地建两次，s = +1 / -1 */
  mirror(fn: (s: 1 | -1) => void) { fn(1); fn(-1); return this }

  private add(g: THREE.BufferGeometry, pos: V3, color: string, o: Opt = {}) {
    if (o.s) g.scale(...o.s)
    if (o.r) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...o.r)))
    g.translate(...pos)
    g.deleteAttribute('uv')
    const n = g.attributes.position.count, c = new THREE.Color(color)
    const col = new Float32Array(n * 3), part = new Float32Array(n * 4), misc = new Float32Array(n * 2)
    for (let i = 0; i < n; i++) {
      col.set([c.r, c.g, c.b], i * 3)
      part.set([...this.cur.pivot, this.cur.type], i * 4)
      misc.set([o.g ?? 0, this.cur.phase], i * 2)
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    g.setAttribute('aPart', new THREE.BufferAttribute(part, 4))
    g.setAttribute('aMisc', new THREE.BufferAttribute(misc, 2))
    this.geos.push(g)
    return this
  }

  box(size: V3, pos: V3, color: string, o?: Opt) { return this.add(new THREE.BoxGeometry(...size), pos, color, o) }
  /** 上半径、下半径、高、边数 */
  cyl(rt: number, rb: number, h: number, seg: number, pos: V3, color: string, o?: Opt) { return this.add(new THREE.CylinderGeometry(rt, rb, h, seg), pos, color, o) }
  cone(r: number, h: number, seg: number, pos: V3, color: string, o?: Opt) { return this.add(new THREE.CylinderGeometry(0, r, h, seg), pos, color, o) }
  ball(r: number, pos: V3, color: string, o?: Opt) { return this.add(new THREE.SphereGeometry(r, 9, 6), pos, color, o) }
  gem(r: number, pos: V3, color: string, o?: Opt) { return this.add(new THREE.OctahedronGeometry(r), pos, color, o).fixIndex() }
  ring(R: number, r: number, pos: V3, color: string, o?: Opt) { return this.add(new THREE.TorusGeometry(R, r, 5, 12), pos, color, o) }
  /** 沿折线放置逐渐变细的节段，用于触手/尾巴/龙颈 */
  chain(pts: V3[], r0: number, r1: number, seg: number, color: string, o: Opt = {}) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = new THREE.Vector3(...pts[i]), b = new THREE.Vector3(...pts[i + 1]), d = b.clone().sub(a), len = d.length()
      const k0 = r0 + (r1 - r0) * i / (pts.length - 1), k1 = r0 + (r1 - r0) * (i + 1) / (pts.length - 1)
      const g = new THREE.CylinderGeometry(k1, k0, len * 1.06, seg)
      const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()))
      const m = a.add(b).multiplyScalar(0.5)
      this.add(g, [m.x, m.y, m.z], color, { ...o, r: [e.x, e.y, e.z] })
    }
    return this
  }
  private fixIndex() {
    const g = this.geos[this.geos.length - 1]
    if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()])
    return this
  }

  build(): THREE.BufferGeometry {
    const g = mergeGeometries(this.geos)!
    g.computeBoundingBox()
    // 假 AO：底部压暗、顶部提亮，远看体积感更强
    const p = g.attributes.position, c = g.attributes.color, m = g.attributes.aMisc
    const y0 = g.boundingBox!.min.y, h = g.boundingBox!.max.y - y0 || 1
    for (let i = 0; i < p.count; i++) {
      if (m.getX(i) > 0) continue
      const k = 0.62 + 0.5 * Math.min(1, (p.getY(i) - y0) / h * 1.3)
      c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k)
    }
    return g
  }
}
