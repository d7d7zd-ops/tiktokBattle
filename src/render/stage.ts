import * as THREE from 'three'
import { CINEMA, type Playing } from '../cinema/queue'
import { ROLES } from '../config/units'
import { AnimatedMesh, TIME } from './material'

const FOV = 20, DIST = 42
const H = 2 * DIST * Math.tan(THREE.MathUtils.degToRad(FOV / 2)), W = H * 9 / 16
/** 面板中心在屏幕上的位置（从上往下的比例），HUD 文字与它对齐 */
export const PANEL_CENTER = 0.42

const clamp = (v: number) => Math.min(1, Math.max(0, v))
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a))
const outCubic = (t: number) => 1 - (1 - t) ** 3
const outBack = (t: number) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2

/**
 * 半屏登场舞台：直接用战场里的同一个模型和动画，叠加渲染在画面最上层。
 * 角色不受面板裁剪，会“冲出画框”。
 */
export class CinematicStage {
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(FOV, 9 / 16, 1, 200)
  /** 演出中的重击时刻，用于震屏/音效 */
  onSlam: (p: Playing) => void = () => {}
  private units: AnimatedMesh[][]
  private panel: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  private slammed: Playing | null = null

  constructor(geometries: THREE.BufferGeometry[][]) {
    this.camera.position.z = DIST
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#6a5068', 1.5))
    const key = new THREE.DirectionalLight('#fff4e2', 2.4); key.position.set(5, 9, 12)
    const back = new THREE.DirectionalLight('#ffffff', 1.2); back.position.set(-6, 5, -8)
    this.scene.add(key, back)
    this.panel = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      // 不能标记为 transparent：three.js 会把透明物体排在模型之后绘制，盖住角色
      depthTest: false, depthWrite: false,
      uniforms: { uTime: TIME, uSide: { value: 0 }, uOpen: { value: 0 }, uAspect: { value: 1 }, uPower: { value: 0 }, uFlash: { value: 0 }, uFocus: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: /* glsl */`
        varying vec2 vUv; uniform float uTime,uSide,uOpen,uAspect,uPower,uFlash,uFocus;
        float h1(float n){ return fract(sin(n*127.1)*43758.5); }
        void main(){
          vec2 p=vUv*2.-1.; float dirn=mix(1.,-1.,uSide);
          // 斜切边框，两个阵营倾斜方向相反
          float y=(p.y - dirn*p.x*.16/max(uAspect,.3)*.55)/ (.86*uOpen+.0001);
          float e=1.-abs(y); if(e<0.) discard;
          vec2 q=vec2(p.x-uFocus, p.y*uAspect);
          vec3 deep=mix(vec3(.20,.03,.015),vec3(.015,.05,.17),uSide), mid=mix(vec3(.95,.25,.03),vec3(.03,.42,.62),uSide), hot=mix(vec3(1.,.74,.2),vec3(.5,1.,.93),uSide);
          float r=length(q), a=atan(q.y,q.x);
          vec3 c=mix(mid,deep,smoothstep(.05,1.25,r));
          // 以角色为中心的爆裂速度线
          float n=floor(a*14.+floor(uTime*14.)*7.); float ray=step(.62,h1(n))*smoothstep(.45,1.2,r+h1(n+3.)*.3);
          c+=mid*ray*(.35+uPower*.4);
          // 横向飞驰条纹
          float l=floor(p.y*22.); float s=fract(p.x*.35*dirn+uTime*(1.1+h1(l)*2.)+h1(l+9.)); c+=hot*smoothstep(.93,1.,s)*step(.55,h1(l+4.))*.35;
          // 网点
          vec2 g=fract(vec2(p.x,p.y*uAspect)*26.)-.5; c*=1.-.22*step(length(g),.34*smoothstep(.3,1.2,r));
          // 上升的火星/气泡
          for(int i=0;i<9;i++){ float f=float(i); vec2 o=vec2(h1(f+1.)*2.-1.+sin(uTime*2.+f)*.05,(fract(h1(f+20.)+uTime*(.25+h1(f)*.4))*2.4-1.2)*uAspect); float d=length(vec2(p.x,p.y*uAspect)-o)/(.02+.03*h1(f+5.)); c+=hot*exp(-d*d)*1.2; }
          float px=e*uOpen*uAspect;
          c=mix(hot*1.25,c,smoothstep(.022,.030,px)); c=mix(vec3(.02),c,smoothstep(.034,.040,px)+step(px,.030));
          c=mix(c,vec3(1.),uFlash);
          gl_FragColor=vec4(c,1.); }`,
    }))
    this.panel.renderOrder = -1
    this.scene.add(this.panel)
    this.units = geometries.map((row, side) => row.map(g => {
      const m = new AnimatedMesh(g, side as 0 | 1, 1)
      m.count = 1; m.visible = false; m.castShadow = m.receiveShadow = false
      this.scene.add(m)
      return m
    }))
  }

  get visible() { return !!this.slammed }

  update(p: Playing | null) {
    for (const r of this.units) for (const m of r) m.visible = false
    if (!p) { this.slammed = null; return }
    const { t, side, role } = p, def = ROLES[role], spec = CINEMA[role], big = spec.panel >= 0.29
    const open = outBack(seg(t, 0, 0.1)) * (1 - seg(t, 0.88, 1) ** 2), h = spec.panel * H
    const cy = (0.5 - PANEL_CENTER) * H, sign = side === 0 ? -1 : 1
    const u = this.panel.material.uniforms
    // 小条幅角色偏一侧，给文字留位置；大画幅居中
    const focus = big ? 0 : sign * 0.42
    this.panel.position.set(0, cy, 0)
    this.panel.scale.set(W * 1.02, h, 1)
    u.uSide.value = side; u.uOpen.value = Math.max(0.0001, open); u.uAspect.value = h / W; u.uPower.value = role / 8; u.uFocus.value = focus

    const m = this.units[side][role]
    m.visible = open > 0.05
    const geo = m.geometry
    if (!geo.boundingBox) geo.computeBoundingBox()
    const bb = geo.boundingBox!, hh = bb.max.y - bb.min.y, ww = Math.max(bb.max.x - bb.min.x, 1)
    const fit = Math.min(h * (big ? 0.9 : 1.02) / hh, W * (big ? 1.08 : 0.5) / ww)

    // —— 登场编排：熔炉从天砸落，深渊自下涌出；飞行单位横向掠入；越强停顿越久 ——
    const hitAt = role >= 8 ? 0.3 : role >= 7 ? 0.24 : 0.17
    const inn = seg(t, 0.05, hitAt), out = seg(t, 0.86, 1)
    let x = focus * W / 2, y = cy - hh * fit * 0.5 - bb.min.y * fit, rot = -sign * (big ? 0.35 : 0.5), k = fit, sy = 1
    if (big) y += h * 0.05
    if (def.fly || role === 3) { x += sign * (1 - outCubic(inn)) * W * 1.3; rot += -sign * (1 - outCubic(inn)) * 1.1 }
    else if (side === 0) y += (1 - inn * inn) * H * 0.75
    else y -= (1 - outBack(inn)) * h * 1.1
    if (t >= hitAt) {
      const s = seg(t, hitAt, hitAt + 0.12)
      if (!def.fly) sy = 1 - Math.sin(s * Math.PI * 2) * (1 - s) * 0.22
      if (this.slammed !== p) { this.slammed = p; this.onSlam(p) }
    }
    if (role >= 7) {
      // 巨型单位：先怼脸特写，再拉开全身
      const zoom = 1 - outCubic(seg(t, hitAt, hitAt + 0.26))
      k = fit * (1 + zoom * 0.75); y -= zoom * hh * fit * 0.62
    }
    rot += (t - 0.5) * sign * 0.42
    x += -sign * outCubic(out) * W * 1.4 * out
    u.uFlash.value = Math.max(0, 1 - Math.abs(t - hitAt) / 0.045) * 0.6
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(big ? 0.06 : 0.12, rot, 0))
    m.setMatrixAt(0, new THREE.Matrix4().compose(new THREE.Vector3(x, y, 8), q, new THREE.Vector3(k, k * sy, k)))
    // 亮相后循环攻击动作 + 咆哮
    const beat = role >= 7 ? 0.32 : 0.26, at = t < hitAt + 0.08 ? 1 : ((t - hitAt - 0.08) % beat) / beat
    m.anim.setXYZW(0, t * spec.dur * 9, role === 3 ? 1 : inn < 1 ? 0.8 : 0.12, Math.min(1, at * 1.15), role >= 7 ? 1 : 0)
    m.fx.setXYZW(0, u.uFlash.value * 0.6, p.count >= 10 ? 1 : 0, 0, 0.3)
    m.flush()
  }
}
