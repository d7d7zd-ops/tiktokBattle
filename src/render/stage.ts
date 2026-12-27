import * as THREE from 'three'
import { CINEMA, panelLayout, type Playing } from '../cinema/queue'
import type { Role, Side } from '../config/units'
import { CHOREO, clamp, outBack, type Pose, type Stage } from './choreo'
import { Fx } from './fx'
import { AnimatedMesh, TIME } from './material'
import { unitGeometry } from './models'

const FOV = 20, DIST = 42
const H = 2 * DIST * Math.tan(THREE.MathUtils.degToRad(FOV / 2)), W = H * 9 / 16
const CAST = 3
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a))

/**
 * 登场舞台：使用高精度模型，叠加渲染在画面最上层。每个兵种的编排在 choreo.ts。
 * 角色不受面板裁剪，会“冲出画框”。
 */
export class CinematicStage {
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(FOV, 9 / 16, 1, 200)
  /** 编排中的重击时刻，用于震屏/音效 */
  onSlam: (p: Playing, power: number) => void = () => {}
  private units = new Map<string, AnimatedMesh>()
  private panel: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  private crackMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
  private aimMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
  private hemi = new THREE.HemisphereLight('#ffffff', '#6a5068', 0.9)
  private key = new THREE.DirectionalLight('#fff4e2', 2.6)
  private back = new THREE.DirectionalLight('#ffffff', 2)
  private fx = new Fx(-99, 0.42)
  private playing: Playing | null = null
  private fired = new Set<string>()
  private warm: [Side, Role][] = []

  constructor(environment: THREE.Texture) {
    this.camera.position.z = DIST
    this.scene.environment = environment
    this.key.position.set(5, 9, 12); this.back.position.set(-6, 5, -8)
    this.scene.add(this.hemi, this.key, this.back, this.fx.group)
    this.panel = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      // 不能标记为 transparent：three.js 会把透明物体排在模型之后绘制，盖住角色
      depthTest: false, depthWrite: false,
      uniforms: { uTime: TIME, uSide: { value: 0 }, uOpen: { value: 0 }, uAspect: { value: 1 }, uPower: { value: 0 }, uDark: { value: 0 }, uHeat: { value: 0 }, uFocus: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: /* glsl */`
        varying vec2 vUv; uniform float uTime,uSide,uOpen,uAspect,uPower,uDark,uHeat,uFocus;
        float h1(float n){ return fract(sin(n*127.1)*43758.5); }
        void main(){
          vec2 p=vUv*2.-1.; float dirn=mix(1.,-1.,uSide);
          float y=(p.y - dirn*p.x*.16/max(uAspect,.3)*.4)/ (.86*uOpen+.0001);
          float e=1.-abs(y); if(e<0.) discard;
          vec2 q=vec2(p.x-uFocus, p.y*uAspect);
          vec3 deep=mix(vec3(.16,.025,.02),vec3(.012,.04,.15),uSide), mid=mix(vec3(.78,.19,.03),vec3(.03,.34,.56),uSide), hot=mix(vec3(1.,.68,.16),vec3(.45,1.,.93),uSide);
          float r=length(q), a=atan(q.y,q.x);
          vec3 c=mix(mid,deep,smoothstep(.0,1.15,r));
          float n=floor(a*14.+floor(uTime*14.)*7.); float ray=step(.62,h1(n))*smoothstep(.45,1.2,r+h1(n+3.)*.3);
          c+=mid*ray*(.3+uPower*.35+uHeat*.8);
          float l=floor(p.y*22.); float s=fract(p.x*.35*dirn+uTime*(1.1+h1(l)*2.)+h1(l+9.)); c+=hot*smoothstep(.93,1.,s)*step(.55,h1(l+4.))*.3;
          vec2 g=fract(vec2(p.x,p.y*uAspect)*26.)-.5; c*=1.-.2*step(length(g),.34*smoothstep(.3,1.2,r));
          c=mix(c,hot*(1.1-.5*r),uHeat*.55); c*=1.-uDark*.95;
          // 地平光带，让角色“站住”
          c+=mid*.5*exp(-abs(p.y+.72)*9.)*(1.-uDark);
          float px=e*uOpen*uAspect;
          c=mix(hot*1.2,c,smoothstep(.022,.030,px)); c=mix(vec3(.02),c,smoothstep(.034,.040,px)+step(px,.030));
          gl_FragColor=vec4(c,1.); }`,
    }))
    this.panel.renderOrder = -1
    const overlay = (tex: THREE.Texture, z: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }))
      m.position.z = z; m.renderOrder = 5; m.visible = false
      return m
    }
    this.crackMesh = overlay(crackTexture(), 0); this.aimMesh = overlay(aimTexture(), 0)
    this.scene.add(this.panel, this.crackMesh, this.aimMesh)
    for (let r = 8; r >= 2; r--) this.warm.push([0, r as Role], [1, r as Role])
  }

  /** 空闲时逐个预建高精模型，避免首次登场卡顿 */
  warmUp() { const n = this.warm.shift(); if (n) this.mesh(...n) }

  private mesh(side: Side, role: Role) {
    const k = `${side}${role}`
    let m = this.units.get(k)
    if (!m) {
      m = new AnimatedMesh(unitGeometry(side, role, true), side, CAST)
      m.visible = false; m.castShadow = m.receiveShadow = false
      this.units.set(k, m); this.scene.add(m)
    }
    return m
  }

  update(p: Playing | null, dt: number) {
    for (const m of this.units.values()) m.visible = false
    this.crackMesh.visible = this.aimMesh.visible = false
    if (p !== this.playing) { this.playing = p; this.fired.clear(); this.fx.clear() }
    if (!p) { this.fx.update(dt); return }
    const { t, side, role } = p, spec = CINEMA[role], L = panelLayout(role, p.low), sign = side === 0 ? -1 : 1
    // 平移投影而不是移动相机：面板无论在屏幕哪个高度，角色透视都是正的
    this.camera.setViewOffset(9, 16, 0, (0.5 - L.cy) * 16, 9, 16)
    const h = L.h * H, focus = L.big ? 0 : sign * (role >= 7 ? 0.38 : 0.44)
    const u = this.panel.material.uniforms
    const open = outBack(seg(t, 0, 0.05)) * (1 - seg(t, 0.9, 1) ** 2)

    const m = this.mesh(side, role), geo = m.geometry
    if (!geo.boundingBox) geo.computeBoundingBox()
    const bb = geo.boundingBox!, hh = bb.max.y - bb.min.y, ww = Math.max(bb.max.x - bb.min.x, 1)
    const fit = Math.min(h * (L.big ? 0.88 : 1.06) / hh, W * (L.big ? 1.1 : 0.62) / ww)
    m.count = 0; m.visible = open > 0.05
    const base = -h * (L.big ? 0.36 : 0.44)

    const s: Stage = {
      t, sec: t * spec.dur, dt: dt * p.speed, side, sign, W, h, fx: focus * W / 2, rest: -sign * (L.big ? 0.35 : 0.5), dark: 0, crack: 0, aim: 0, heat: 0, fxp: this.fx,
      at: (key, time) => { if (t < time || this.fired.has(key)) return false; this.fired.add(key); return t < 0.86 },
      slam: power => this.onSlam(p, power),
      actor: (i, pose) => {
        const q: Pose = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, k: 1, sy: 1, atk: 1, mv: 0, walk: 0, ...pose }
        if (i >= CAST) return
        m.count = Math.max(m.count, i + 1)
        const k = fit * q.k
        E.set(q.rx + (L.big ? 0.06 : 0.1), q.ry, q.rz, 'YXZ'); Q.setFromEuler(E)
        // 绕身体中心旋转，桶滚/筋斗才自然
        C.set(0, (bb.min.y + hh / 2) * k * q.sy, 0).applyQuaternion(Q)
        const foot = q.look === undefined ? base + q.y * h : q.y * h - hh * q.look * k
        V.set(q.x - C.x, foot + hh / 2 * k * q.sy - C.y, q.z - C.z)
        m.setMatrixAt(i, M.compose(V, Q, K.set(k / Math.sqrt(q.sy), k * q.sy, k / Math.sqrt(q.sy))))
        m.anim.setXYZW(i, q.walk, q.mv, clamp(q.atk), role >= 7 ? 1 : 0)
        m.fx.setXYZW(i, 0, p.count >= 10 ? 1 : 0, 0, 0.3 + i * 0.21)
      },
    }
    CHOREO[role - 2][side](s)
    m.flush()

    this.panel.scale.set(W * 1.02, h, 1)
    u.uSide.value = side; u.uOpen.value = Math.max(0.0001, open); u.uAspect.value = h / W; u.uPower.value = role / 8; u.uFocus.value = focus; u.uDark.value = s.dark; u.uHeat.value = s.heat
    const light = 1 - s.dark
    this.hemi.intensity = 0.9 * light; this.key.intensity = 2.6 * light; this.back.intensity = 2 * light + s.dark * 0.35; this.scene.environmentIntensity = 0.6 * light
    if (s.crack > 0.01) { this.crackMesh.visible = true; const k = Math.max(h * 1.5, 3); this.crackMesh.scale.set(k, k, 1); this.crackMesh.position.set(s.fx * 0.35, 0, 15); this.crackMesh.material.opacity = Math.min(1, s.crack) }
    if (s.aim > 0.01) { this.aimMesh.visible = true; const k = h * (1.5 - s.aim * 0.7); this.aimMesh.scale.set(k, k, 1); this.aimMesh.position.set(-s.fx * 0.35 * (1 - s.aim), 0, 15); this.aimMesh.rotation.z = (1 - s.aim) * 2; this.aimMesh.material.opacity = s.aim * 0.9 }
    this.fx.update(dt * p.speed)
  }
}
const E = new THREE.Euler(), Q = new THREE.Quaternion(), C = new THREE.Vector3(), V = new THREE.Vector3(), K = new THREE.Vector3(), M = new THREE.Matrix4()

function canvas(size: number, draw: (g: CanvasRenderingContext2D, c: number) => void) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size
  draw(cv.getContext('2d')!, size / 2)
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace
  return t
}
/** 屏幕被打裂 */
const crackTexture = () => canvas(512, (g, c) => {
  let s = 5; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
  const rays = Array.from({ length: 13 }, (_, i) => { const a = (i + rnd() * 0.7) / 13 * Math.PI * 2, pts: [number, number][] = [[c, c]]; let r = 0, b = a; while (r < c * (0.6 + rnd() * 0.38)) { r += 18 + rnd() * 34; b += (rnd() - 0.5) * 0.22; pts.push([c + Math.cos(b) * r, c + Math.sin(b) * r]) } return pts })
  for (const [w, col] of [[7, 'rgba(10,8,20,.55)'], [2.4, 'rgba(255,255,255,.95)']] as [number, string][]) {
    g.strokeStyle = col
    for (const p of rays) for (let i = 1; i < p.length; i++) { g.lineWidth = w * (1.25 - i / p.length); g.beginPath(); g.moveTo(...p[i - 1]); g.lineTo(...p[i]); g.stroke() }
    for (const k of [1, 2, 4]) { g.lineWidth = w * 0.55; for (let i = 0; i < rays.length; i++) { const a = rays[i], b = rays[(i + 1) % rays.length]; if ((i + k) % 4 && a[k] && b[k]) { g.beginPath(); g.moveTo(...a[k]); g.lineTo(...b[k]); g.stroke() } } }
  }
})
const aimTexture = () => canvas(256, (g, c) => {
  g.strokeStyle = g.fillStyle = '#ff3a1e'; g.lineWidth = 7; g.beginPath(); g.arc(c, c, 92, 0, 7); g.stroke(); g.lineWidth = 4; g.beginPath(); g.arc(c, c, 46, 0, 7); g.stroke()
  for (let i = 0; i < 4; i++) { g.save(); g.translate(c, c); g.rotate(i * Math.PI / 2); g.fillRect(58, -4, 62, 8); g.restore() }
  g.beginPath(); g.arc(c, c, 6, 0, 7); g.fill()
})
