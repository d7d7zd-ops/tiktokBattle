import * as THREE from 'three'
import { FACTIONS, type Side } from '../config/units'

export const HOT = [new THREE.Color('#ff8a24').multiplyScalar(1.7), new THREE.Color('#2fe6ff').multiplyScalar(1.4)]
const WHITE = new THREE.Color(1.6, 1.5, 1.3)
const MAX_P = 2600, MAX_S = 260, MAX_R = 64, MAX_B = 40
const o = new THREE.Object3D(), c = new THREE.Color(), up = new THREE.Vector3(0, 1, 0)

interface Shot { x0: number; y0: number; z0: number; x: number; y: number; z: number; t: number; dur: number; arc: number; size: number; side: Side; trail: boolean }
interface Ring { x: number; z: number; r: number; t: number; dur: number; color: THREE.Color }
interface Beam { x: number; z: number; w: number; h: number; t: number; dur: number; color: THREE.Color }

/** 所有战斗特效都是固定容量的实例池，数量再多也只有 4 次绘制调用 */
export class Fx {
  readonly group = new THREE.Group()
  private n = 0
  private pos = new Float32Array(MAX_P * 4)   // xyz + size
  private col = new Float32Array(MAX_P * 4)   // rgb + life(0~1)
  private vel = new Float32Array(MAX_P * 4)   // xyz + 重力
  private life = new Float32Array(MAX_P * 2)  // 剩余, 总
  private aPos: THREE.InstancedBufferAttribute
  private aCol: THREE.InstancedBufferAttribute
  private pGeo: THREE.InstancedBufferGeometry
  private shots: Shot[] = []
  private rings: Ring[] = []
  private beams: Beam[] = []
  private shotMesh: THREE.InstancedMesh
  private ringMesh: THREE.InstancedMesh
  private beamMesh: THREE.InstancedMesh

  /** floor：粒子落地高度；舞台里没有地面 */
  constructor(private floor = 0.1, gain = 1) {
    const g = this.pGeo = new THREE.InstancedBufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3])
    this.aPos = new THREE.InstancedBufferAttribute(this.pos, 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute
    this.aCol = new THREE.InstancedBufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute
    g.setAttribute('iPos', this.aPos); g.setAttribute('iCol', this.aCol)
    const pm = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'attribute vec4 iPos,iCol; varying vec2 vP; varying vec4 vC; void main(){ vP=position.xy; vC=iCol; vec4 v=modelViewMatrix*vec4(iPos.xyz,1.); v.xy+=position.xy*iPos.w*(.35+.65*iCol.a); gl_Position=projectionMatrix*v; }',
      fragmentShader: 'varying vec2 vP; varying vec4 vC; void main(){ float d=length(vP); if(d>1.) discard; float a=pow(1.-d,1.6); gl_FragColor=vec4(vC.rgb*(a*.7+pow(a,5.)*.8)*min(1.,vC.a*1.8)*' + gain.toFixed(2) + ',1.); }',
    }))
    pm.frustumCulled = false
    const add = (side: THREE.Side, tex?: THREE.Texture) => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side, map: tex ?? null })
    this.shotMesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1), new THREE.MeshBasicMaterial(), MAX_S)
    this.ringMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), add(THREE.DoubleSide, radial()), MAX_R)
    this.beamMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 14, 1, true).translate(0, 0.5, 0), add(THREE.DoubleSide, vertical()), MAX_B)
    for (const m of [this.shotMesh, this.ringMesh, this.beamMesh]) { m.frustumCulled = false; m.count = 0; m.setColorAt(0, WHITE) ; this.group.add(m) }
    this.group.add(pm)
  }

  particle(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, color: THREE.Color, gravity = 14) {
    if (this.n >= MAX_P) return
    const i = this.n++, k = i * 4
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z; this.pos[k + 3] = size
    this.vel[k] = vx; this.vel[k + 1] = vy; this.vel[k + 2] = vz; this.vel[k + 3] = gravity
    this.col[k] = color.r; this.col[k + 1] = color.g; this.col[k + 2] = color.b; this.col[k + 3] = 1
    this.life[i * 2] = this.life[i * 2 + 1] = life
  }

  burst(x: number, y: number, z: number, side: Side, n: number, speed: number, size: number) {
    // 接近上限时自动减量，优先保证帧率
    n = Math.ceil(n * (1 - this.n / MAX_P * 0.8))
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, e = Math.random() * 1.4, s = speed * (0.35 + Math.random() * 0.75)
      this.particle(x, y, z, Math.cos(a) * Math.cos(e) * s, Math.sin(e) * s, Math.sin(a) * Math.cos(e) * s, size * (0.5 + Math.random() * 0.8), 0.3 + Math.random() * 0.4, Math.random() < 0.25 ? WHITE : HOT[side], side === 0 ? 16 : 7)
    }
  }
  flash(x: number, y: number, z: number, side: Side, size: number, life = 0.16) { this.particle(x, y, z, 0, 0, 0, size, life, HOT[side], 0) }
  ring(x: number, z: number, r: number, side: Side, dur = 0.5) { if (this.rings.length < MAX_R) this.rings.push({ x, z, r, t: 0, dur, color: HOT[side] }) }
  beam(x: number, z: number, w: number, h: number, side: Side, dur = 0.7) { if (this.beams.length < MAX_B) this.beams.push({ x, z, w, h, t: 0, dur, color: HOT[side] }) }
  shot(s: Omit<Shot, 't'>) { if (this.shots.length < MAX_S) this.shots.push({ ...s, t: 0 }) }

  spawn(x: number, y: number, z: number, side: Side, tier: number, radius: number) {
    if (tier >= 2) this.beam(x, z, radius * (tier >= 7 ? 1.5 : 0.9), 14 + tier * 5, side, 0.45 + tier * 0.09)
    this.ring(x, z, radius * 2.4, side, 0.45)
    this.burst(x, y + 0.4, z, side, 3 + tier * 5, 5 + tier * 1.3, 0.5 + tier * 0.09)
    if (tier >= 6) { this.ring(x, z, radius * 5, side, 0.9); this.flash(x, 3, z, side, radius * 4, 0.35) }
  }
  explode(x: number, y: number, z: number, side: Side, r: number) {
    this.flash(x, y, z, side, r * 1.05, 0.18); this.ring(x, z, r * 1.25, side, 0.4)
    this.burst(x, y, z, side, 10 + r * 3, 7 + r, 0.55 + r * 0.08)
  }

  update(dt: number) {
    const { pos, vel, col, life } = this
    let n = this.n
    for (let i = 0; i < n;) {
      const k = i * 4
      if ((life[i * 2] -= dt) <= 0) {
        // 与末尾交换删除
        n--
        pos.copyWithin(k, n * 4, n * 4 + 4); vel.copyWithin(k, n * 4, n * 4 + 4); col.copyWithin(k, n * 4, n * 4 + 4); life.copyWithin(i * 2, n * 2, n * 2 + 2)
        continue
      }
      vel[k + 1] -= vel[k + 3] * dt
      pos[k] += vel[k] * dt; pos[k + 1] = Math.max(this.floor, pos[k + 1] + vel[k + 1] * dt); pos[k + 2] += vel[k + 2] * dt
      col[k + 3] = life[i * 2] / life[i * 2 + 1]
      i++
    }
    this.n = n
    this.pGeo.instanceCount = n
    for (const a of [this.aPos, this.aCol]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true }

    let j = 0
    this.shots = this.shots.filter(s => (s.t += dt) < s.dur)
    for (const s of this.shots) {
      const t = s.t / s.dur, t2 = Math.min(1, t + 0.04)
      const at = (q: number, v: THREE.Vector3) => v.set(s.x0 + (s.x - s.x0) * q, s.y0 + (s.y - s.y0) * q + Math.sin(q * Math.PI) * s.arc, s.z0 + (s.z - s.z0) * q)
      at(t, o.position); at(t2, dir)
      dir.sub(o.position).normalize()
      o.quaternion.setFromUnitVectors(up, dir)
      o.scale.set(s.size, s.size * (s.arc > 0 ? 1.2 : 4), s.size); o.updateMatrix()
      this.shotMesh.setMatrixAt(j, o.matrix); this.shotMesh.setColorAt(j++, HOT[s.side])
      if (s.trail) this.particle(o.position.x, o.position.y, o.position.z, 0, 0.5, 0, s.size * 2.4, 0.22, HOT[s.side], 0)
    }
    finish(this.shotMesh, j)

    j = 0; o.quaternion.identity()
    this.rings = this.rings.filter(r => (r.t += dt) < r.dur)
    for (const r of this.rings) {
      const t = r.t / r.dur, k = r.r * (0.25 + 0.75 * (1 - (1 - t) ** 3))
      o.position.set(r.x, 0.12, r.z); o.scale.set(k, 1, k); o.updateMatrix()
      this.ringMesh.setMatrixAt(j, o.matrix); this.ringMesh.setColorAt(j++, c.copy(r.color).multiplyScalar((1 - t) ** 1.5 * 1.2))
    }
    finish(this.ringMesh, j)

    j = 0
    this.beams = this.beams.filter(b => (b.t += dt) < b.dur)
    for (const b of this.beams) {
      const t = b.t / b.dur, w = b.w * (t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85 * 0.75)
      o.position.set(b.x, 0, b.z); o.scale.set(w, b.h, w); o.updateMatrix()
      this.beamMesh.setMatrixAt(j, o.matrix); this.beamMesh.setColorAt(j++, c.copy(b.color).multiplyScalar((1 - t) * 0.38))
    }
    finish(this.beamMesh, j)
  }
  clear() { this.n = 0; this.shots = []; this.rings = []; this.beams = [] }
}
const dir = new THREE.Vector3()
function finish(m: THREE.InstancedMesh, n: number) { m.count = n; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true }

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h
  draw(cv.getContext('2d')!)
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace
  return t
}
const radial = () => canvasTex(128, 128, g => {
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  for (const [k, a] of [[0, 0], [0.6, 0.06], [0.82, 0.45], [0.9, 1], [0.95, 0.5], [1, 0]]) r.addColorStop(k, `rgb(${a * 255},${a * 255},${a * 255})`)
  g.fillStyle = r; g.fillRect(0, 0, 128, 128)
})
const vertical = () => canvasTex(4, 128, g => {
  const r = g.createLinearGradient(0, 0, 0, 128)
  r.addColorStop(0, '#000'); r.addColorStop(0.6, '#555'); r.addColorStop(1, '#fff')
  g.fillStyle = r; g.fillRect(0, 0, 4, 128)
})
export const factionColor = (s: Side) => new THREE.Color(FACTIONS[s].color)
