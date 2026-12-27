import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import type { Side } from '../config/units'

export const TIME = { value: 0 }

/** 所有兵种共用的 GPU 骨骼动画：一次 draw call 画完同兵种全部单位，每个单位步伐/攻击相位独立 */
const VERT = /* glsl */`
attribute vec4 aPart; attribute vec4 aMisc;
attribute vec4 iAnim; attribute vec4 iFx;
uniform float uTime;
varying vec3 vMat; varying vec4 vFx; varying vec3 vObj; varying vec3 vObjN;
vec3 rx(vec3 p, vec3 c, float a){ p-=c; float s=sin(a),k=cos(a); return vec3(p.x, p.y*k-p.z*s, p.y*s+p.z*k)+c; }
vec3 ry(vec3 p, vec3 c, float a){ p-=c; float s=sin(a),k=cos(a); return vec3(p.x*k+p.z*s, p.y, -p.x*s+p.z*k)+c; }
vec3 rz(vec3 p, vec3 c, float a){ p-=c; float s=sin(a),k=cos(a); return vec3(p.x*k-p.y*s, p.x*s+p.y*k, p.z)+c; }
vec3 animate(vec3 p){
  float walk=iAnim.x, mv=iAnim.y, a=iAnim.z, big=iAnim.w, t=uTime+iFx.w*7.0, ph=aMisc.y;
  int k=int(aPart.w+.5); vec3 c=aPart.xyz;
  // 蓄力 → 劈下 → 收招
  float up = a<.32 ? smoothstep(0.,.32,a) : 1.-smoothstep(.32,.5,a);
  float hit = a<.32 ? 0. : (1.-smoothstep(.42,1.,a));
  float kick = a<1. ? exp(-a*7.) : 0.;
  float leg = sin(walk)*.75*mv;
  if(k==1) p=rx(p,c,leg);
  else if(k==2) p=rx(p,c,-leg);
  else if(k==3) p=rx(p,c,-leg*.6-.12-up*.9*big);
  else if(k==4) p=rx(p,c,leg*.35-.08-up*2.1-hit*.35);
  else if(k==5){ p=rx(p,c,sin(t*2.)*.045-up*.16+hit*.2); p=ry(p,c,sin(t*.9)*.08); }
  else if(k==6){ float d=length(p-c); p.x+=sin(t*2.6+ph+d*1.1)*d*.13; p.z+=cos(t*2.1+ph*1.7+d)*d*.09+hit*d*.3; p.y+=up*d*.3; }
  else if(k==7) p=rz(p,c,sin(t*(5.-big*2.6))*.32+.08);
  else if(k==8) p=rz(p,c,-sin(t*(5.-big*2.6))*.32-.08);
  else if(k==9) p=ry(p,c,t*(big>.5?1.2:16.));
  else if(k==10) p=rz(p,c,t*.8);
  else if(k==11) p=rx(p,c,walk);
  else if(k==12) p.z+=-kick*.55+up*.12;
  else if(k==13) p=rx(p,c,.08+sin(t*1.7)*.05+hit*.6);
  else if(k==14) p=rz(p,c,max(0.,sin(walk*1.3+ph))*.4*mv);
  else if(k==15) p=rz(p,c,-max(0.,sin(walk*1.3+ph+1.5))*.4*mv);
  else if(k==16) p.y+=sin(t*2.2+ph)*.14;
  p.y*=1.+sin(t*2.4)*.012;
  p.y+=abs(sin(walk))*.13*mv*(1.+big);
  p.z+=(hit*.5-up*.18)*(1.+big);
  return p;
}
`
const DEPTH_VERT = VERT.replace(/varying vec3 vMat[^\n]+\n/, '\n')

/** 预烘焙可平铺噪声：R=分形噪声 G=龟裂边缘 B=水波焦散。地面和单位表面共用 */
let noise: THREE.DataTexture | null = null
export function noiseTexture() {
  if (noise) return noise
  const size = 256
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
    const u = x / size, v = y / size, n = oct.reduce((s, f, k) => s + f(u, v) / 2 ** (k + 1), 0) / 0.9375, w = (n - 0.5) * 0.06
    data.set([n * 255, Math.min(1, crack((u + w + 1) % 1, (v + w + 1) % 1)) * 255, Math.min(1, wave(u, v)) * 255, 255], (y * size + x) * 4)
  }
  const t = noise = new THREE.DataTexture(data, size, size)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true
  return t
}

/** 摄影棚环境贴图：金属的高光和反射全靠它 */
export function studioEnvironment(r: THREE.WebGLRenderer) {
  const g = new THREE.PMREMGenerator(r), t = g.fromScene(new RoomEnvironment(), 0.04).texture
  g.dispose()
  return t
}

/**
 * 单位材质：一张材质同时表现烤漆/钢/黄铜/皮肤/甲壳。
 * 金属度、粗糙度来自顶点；划痕、污渍、皮肤斑纹由噪声在物体空间实时生成，不需要任何贴图文件。
 */
export function unitMaterial(side: Side | -1) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true })
  const rim = new THREE.Color(side === 0 ? '#ff9440' : side === 1 ? '#38e8ff' : '#8f8fb8')
  m.onBeforeCompile = s => {
    s.uniforms.uTime = TIME
    s.uniforms.uRim = { value: rim }
    s.uniforms.uNoise = { value: noiseTexture() }
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + VERT)
      // 法线随骨骼一起转：对“顶点沿法线偏移一点”也做动画，取差值
      .replace('#include <beginnormal_vertex>', 'vec3 aniPos = animate(position); vec3 objectNormal = normalize(animate(position + normal*.02) - aniPos);')
      .replace('#include <begin_vertex>', 'vec3 transformed = aniPos; vMat=vec3(aMisc.x,aMisc.z,aMisc.w); vFx=iFx; vObj=position; vObjN=normal;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uRim; uniform float uTime; uniform sampler2D uNoise; varying vec3 vMat; varying vec4 vFx; varying vec3 vObj; varying vec3 vObjN;')
      // 发光部件只吃自发光，叠加漫反射会让橙色泛粉
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 bw = abs(vObjN); bw /= bw.x+bw.y+bw.z+1e-4;
        vec3 na = texture2D(uNoise,vObj.zy*.11).rgb*bw.x + texture2D(uNoise,vObj.xz*.11).rgb*bw.y + texture2D(uNoise,vObj.xy*.11).rgb*bw.z;
        vec3 nb = texture2D(uNoise,vObj.zy*.43).rgb*bw.x + texture2D(uNoise,vObj.xz*.43).rgb*bw.y + texture2D(uNoise,vObj.xy*.43).rgb*bw.z;
        float metal = smoothstep(.05,.3,vMat.y);
        float wear = smoothstep(.56,.70,nb.r);
        float spots = smoothstep(.62,.68,na.r) ;
        // 金属：污渍 + 露底划痕；生物：柔和斑驳 + 深色斑点
        diffuseColor.rgb *= mix(mix(.86,1.12,na.r) * (1.-.16*spots), mix(.78,1.1,nb.r), metal);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*1.25+.03, wear*metal*.5);
        diffuseColor.rgb *= 1.0 - 0.8*min(1.0, vMat.x);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vMat.z + (nb.r-.5)*.34*metal, .06, 1.);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vMat.y;')
      .replace('#include <emissivemap_fragment>', `
        // 发光体中心偏黄白、边缘偏深，像烧透的炭火/深海荧光，而不是一块平涂色
        float nv = pow(max(0., dot(normal, normalize(vViewPosition))), 1.5);
        vec3 hotC = mix(vColor.rgb*.5, vColor.rgb + (vColor.r>vColor.b ? vec3(.0,.30,.03) : vec3(.12,.1,.1))*nv, .25+.75*nv);
        totalEmissiveRadiance += hotC * vMat.x * (0.55 + 0.11*sin(uTime*5.0+vFx.w*9.0) + .3*(nb.r-.5));`)
      .replace('#include <opaque_fragment>', `
        float rimK = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.8);
        vec3 rimC = mix(uRim, vec3(1.0,.82,.3), vFx.y);
        // 生物皮肤透光感：边缘带出自身颜色
        outgoingLight += diffuseColor.rgb * rimK * (1.-metal) * .55 + rimC * rimK * (0.4 + vFx.y*1.6);
        outgoingLight = mix(outgoingLight, vec3(.92), vFx.x*0.5);
        outgoingLight = mix(outgoingLight, uRim*1.4, vFx.z);
        #include <opaque_fragment>`)
  }
  m.customProgramCacheKey = () => 'unit'
  return m
}

export function unitDepthMaterial() {
  const m = new THREE.MeshDepthMaterial()
  m.onBeforeCompile = s => {
    s.uniforms.uTime = TIME
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + DEPTH_VERT).replace('#include <begin_vertex>', 'vec3 transformed = animate(position);')
  }
  m.customProgramCacheKey = () => 'unit-depth'
  return m
}

/** 给几何体套上实例动画属性。iAnim=(步态相位, 移动强度, 攻击进度, 是否巨型)  iFx=(受击闪白, 精英, 消散, 随机种子) */
export class AnimatedMesh extends THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material> {
  readonly anim: THREE.InstancedBufferAttribute
  readonly fx: THREE.InstancedBufferAttribute
  constructor(geo: THREE.BufferGeometry, side: Side | -1, capacity: number) {
    // 浅拷贝：顶点数据共享，实例属性各自独立
    const g = new THREE.BufferGeometry()
    for (const k of Object.keys(geo.attributes)) g.setAttribute(k, geo.attributes[k])
    g.setIndex(geo.index)
    const anim = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute
    const fx = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute
    g.setAttribute('iAnim', anim); g.setAttribute('iFx', fx)
    super(g, unitMaterial(side), capacity)
    this.anim = anim; this.fx = fx
    this.customDepthMaterial = unitDepthMaterial()
    this.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.frustumCulled = false
    this.castShadow = this.receiveShadow = true
    this.count = 0
  }
  flush() {
    // 只上传用到的区段
    for (const a of [this.instanceMatrix, this.anim, this.fx]) { a.clearUpdateRanges(); a.addUpdateRange(0, this.count * a.itemSize); a.needsUpdate = true }
  }
}
