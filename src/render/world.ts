import * as THREE from 'three'
import { MAP } from '../config/game'
import { AnimatedMesh, TIME } from './material'
import { baseGeometry, propGeometry } from './models'

/** 预烘焙可平铺噪声：R=分形噪声 G=龟裂边缘 B=水波焦散。比逐像素算噪声便宜得多 */
function noiseTexture(size = 256) {
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const lattice = (n: number) => { const g = Array.from({ length: n * n }, rnd); return (x: number, y: number) => {
    const X = x * n, Y = y * n, i = Math.floor(X), j = Math.floor(Y), f = X - i, h = Y - j, s = f * f * (3 - 2 * f), t = h * h * (3 - 2 * h)
    const v = (a: number, b: number) => g[(b % n) * n + a % n]
    return (v(i, j) * (1 - s) + v(i + 1, j) * s) * (1 - t) + (v(i, j + 1) * (1 - s) + v(i + 1, j + 1) * s) * t
  } }
  const oct = [4, 8, 16, 32].map(lattice)
  const cells = (n: number) => { const p = Array.from({ length: n * n }, () => [rnd(), rnd()]); return (x: number, y: number) => {
    const X = x * n, Y = y * n, i = Math.floor(X), j = Math.floor(Y); let a = 9, b = 9
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const q = p[((j + dy + n) % n) * n + (i + dx + n) % n], d = Math.hypot(i + dx + q[0] - X, j + dy + q[1] - Y)
      if (d < a) { b = a; a = d } else if (d < b) b = d
    }
    return b - a
  } }
  const crack = cells(9), wave = cells(14)
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, n = oct.reduce((s, f, k) => s + f(u, v) / 2 ** (k + 1), 0) / 0.9375
    const w = (n - 0.5) * 0.06
    data.set([n * 255, Math.min(1, crack((u + w + 1) % 1, (v + w + 1) % 1)) * 255, Math.min(1, wave(u, v)) * 255, 255], (y * size + x) * 4)
  }
  const t = new THREE.DataTexture(data, size, size)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true
  return t
}

export class World {
  readonly group = new THREE.Group()
  readonly bases: [AnimatedMesh, AnimatedMesh]
  private uniforms = { uTime: TIME, uFront: { value: 0 }, uNoise: { value: noiseTexture() }, uHeat: { value: 0 } }
  private baseShake: [number, number] = [0, 0]

  constructor() {
    this.group.add(this.ground(), this.motes())
    this.bases = [0, 1].map(s => {
      const m = new AnimatedMesh(baseGeometry(s as 0 | 1), s as 0 | 1, 1)
      m.count = 1
      m.anim.setXYZW(0, 0, 0, 9, 1)
      this.group.add(m)
      return m
    }) as [AnimatedMesh, AnimatedMesh]
    this.props()
  }

  /** 地面颜色跟随战线：谁占上风，岩浆/海潮就真的往前推进 */
  private ground() {
    const m = new THREE.MeshLambertMaterial({ color: '#ffffff' })
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, this.uniforms)
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vW;').replace('#include <begin_vertex>', 'vec3 transformed=position; vW=(modelMatrix*vec4(position,1.)).xz;')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec2 vW; uniform float uTime,uFront,uHeat; uniform sampler2D uNoise;
        vec3 gGlow;`)
        .replace('#include <color_fragment>', /* glsl */`
        vec3 n1=texture2D(uNoise,vW*.013).rgb, n2=texture2D(uNoise,vW*.034).rgb;
        float line=(vW.y-uFront) + (n1.r-.5)*13. + (n2.r-.5)*5. + sin(vW.x*.35+uTime*1.3)*.5;
        float forge=smoothstep(-.7,.7,line);
        float crack=1.-smoothstep(.0,.085,n2.g);
        float pulse=.55+.45*sin(uTime*1.4+n1.r*14.);
        vec3 fc=mix(vec3(.085,.036,.040),vec3(.235,.105,.075),n1.r*.7+n2.r*.35); fc*=mix(.86,1.08,smoothstep(.1,.5,n2.g));
        vec3 tc=mix(vec3(.018,.065,.14),vec3(.045,.21,.27),n1.r*.75+n2.r*.35);
        float ca=texture2D(uNoise,vW*.03+vec2(uTime*.010,uTime*.006)).b, cb=texture2D(uNoise,vW*.026-vec2(uTime*.008,uTime*.011)).b;
        float caustic=pow(1.-min(ca,cb)*1.0,7.);
        vec3 col=mix(tc,fc,forge);
        float open=smoothstep(.5,.72,n1.r);
        gGlow=mix(vec3(.05,.42,.5)*caustic*.42, vec3(1.3,.24,.03)*crack*pulse*open*.8, forge);
        float seam=exp(-abs(line)*1.05);
        gGlow+=mix(vec3(.15,1.1,1.3),vec3(1.8,.55,.08),forge)*seam*(.75+uHeat*.9)*(.65+.7*n2.r);
        // 中央熔潮池
        for(int i=-1;i<2;i+=2){ float d=length(vW-vec2(float(i)*11.,0.))-4.6+(n2.r-.5)*.8;
          float pool=1.-smoothstep(-.35,.1,d); float sw=texture2D(uNoise,vW*.05+vec2(uTime*.02,-uTime*.015)).r;
          col=mix(col,vec3(.04),pool); gGlow=mix(gGlow,mix(vec3(.05,.55,.75),vec3(1.5,.32,.04),forge)*(.16+sw*.62),pool);
          col*=1.-.55*exp(-max(d,0.)*1.6)*(1.-pool); }
        // 场外压暗，视线集中到战场
        float edge=smoothstep(27.,33.,abs(vW.x))+smoothstep(58.,66.,abs(vW.y));
        col*=1.-.62*clamp(edge,0.,1.); gGlow*=1.-.6*clamp(edge,0.,1.);
        diffuseColor.rgb=col;`)
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=gGlow;')
    }
    const g = new THREE.Mesh(new THREE.PlaneGeometry(150, 230).rotateX(-Math.PI / 2), m)
    g.receiveShadow = true
    return g
  }

  /** 环境粒子：熔炉一侧飘火星，深渊一侧冒气泡，全部在着色器里运动 */
  private motes() {
    const n = 320, pos = new Float32Array(n * 3), rnd = new Float32Array(n)
    for (let i = 0; i < n; i++) { pos.set([(Math.random() - 0.5) * 70, Math.random() * 22, (Math.random() - 0.5) * 130], i * 3); rnd[i] = Math.random() }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aR', new THREE.BufferAttribute(rnd, 1))
    const m = new THREE.ShaderMaterial({
      uniforms: { uTime: TIME, uFront: this.uniforms.uFront }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */`attribute float aR; uniform float uTime,uFront; varying vec3 vC; varying float vS;
        void main(){ vec3 p=position; float f=step(uFront,p.z); float h=mod(p.y+uTime*(1.2+aR*2.4),22.); p.y=h; p.x+=sin(uTime*(.6+aR)+aR*40.)*1.3;
          vS=f; vC=mix(vec3(.3,.95,1.1),vec3(1.8,.55,.1),f); vC*=smoothstep(0.,2.,h)*(1.-smoothstep(13.,22.,h));
          vec4 v=modelViewMatrix*vec4(p,1.); gl_Position=projectionMatrix*v; gl_PointSize=(14.+aR*26.)*60./-v.z*(1.4-f*.6); }`,
      fragmentShader: /* glsl */`varying vec3 vC; varying float vS; void main(){ float d=length(gl_PointCoord-.5)*2.; float a=mix(smoothstep(1.,.85,d)*(.05+.28*smoothstep(.55,.9,d)),pow(max(0.,1.-d),2.),vS); gl_FragColor=vec4(vC*a,1.); }`,
    })
    const p = new THREE.Points(g, m); p.frustumCulled = false
    return p
  }

  private props() {
    let s = 11
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
    const place = (name: string, side: -1 | 0 | 1, list: [number, number, number][]) => {
      const mesh = new AnimatedMesh(propGeometry(name), side === -1 ? -1 : side as 0 | 1, list.length)
      const o = new THREE.Object3D()
      list.forEach(([x, z, k], i) => { o.position.set(x, 0, z); o.rotation.y = rnd() * 6.3; o.scale.setScalar(k); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); mesh.anim.setXYZW(i, 0, 0, 9, 1); mesh.fx.setXYZW(i, 0, 0, 0, rnd()) })
      mesh.count = list.length; mesh.flush(); this.group.add(mesh)
    }
    const border = (sign: number, k: number, n: number) => Array.from({ length: n }, (_, i): [number, number, number] =>
      [(i % 2 ? 1 : -1) * (30 + rnd() * 6), sign * (4 + (i / n) * 60 + rnd() * 3), k * (0.75 + rnd() * 0.7)])
    place('forgeRock', 0, border(1, 1.5, 26)); place('forgeSpire', 0, border(1, 1.25, 14))
    place('tideCoral', 1, border(-1, 1.5, 24)); place('tideShell', 1, border(-1, 1.5, 18))
    place('pillar', -1, MAP.obstacles.filter(o => !o.pool).map(o => [o.x, o.z, o.r / 2.3]))
  }

  hitBase(side: 0 | 1) { this.baseShake[side] = 1 }

  update(dt: number, front: number, heat: number, hp: [number, number]) {
    this.uniforms.uFront.value += (front - this.uniforms.uFront.value) * Math.min(1, dt * 1.5)
    this.uniforms.uHeat.value += (heat - this.uniforms.uHeat.value) * Math.min(1, dt * 2)
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler()
    for (const s of [0, 1] as const) {
      const k = this.baseShake[s] = Math.max(0, this.baseShake[s] - dt * 5), dead = hp[s] <= 0 ? 1 : 0
      const wob = Math.sin(TIME.value * 60) * k * 0.12
      this.sink[s] += (dead - this.sink[s]) * Math.min(1, dt * 0.9)
      q.setFromEuler(e.set(this.sink[s] * 0.22, 0, this.sink[s] * 0.16))
      m.compose(new THREE.Vector3(wob, -this.sink[s] * 7, s === 0 ? MAP.baseZ : -MAP.baseZ), q, new THREE.Vector3(1, 1, 1))
      this.bases[s].setMatrixAt(0, m)
      this.bases[s].fx.setXYZW(0, k * 0.5, 0, 0, 0)
      this.bases[s].flush()
    }
  }
  private sink: [number, number] = [0, 0]
}
