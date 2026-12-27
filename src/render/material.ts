import * as THREE from 'three'
import type { Side } from '../config/units'

export const TIME = { value: 0 }

/** 所有兵种共用的 GPU 骨骼动画：一次 draw call 画完同兵种全部单位，每个单位步伐/攻击相位独立 */
const VERT = /* glsl */`
attribute vec4 aPart; attribute vec2 aMisc;
attribute vec4 iAnim; attribute vec4 iFx;
uniform float uTime;
varying float vGlow; varying vec4 vFx;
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
const DEPTH_VERT = VERT.replace(/varying[^\n]+\n/, '\n')

let ramp: THREE.DataTexture | null = null
function toonRamp() {
  if (ramp) return ramp
  ramp = new THREE.DataTexture(new Uint8Array([105, 105, 175, 255]), 4, 1, THREE.RedFormat)
  ramp.minFilter = ramp.magFilter = THREE.NearestFilter
  ramp.needsUpdate = true
  return ramp
}

export function unitMaterial(side: Side | -1) {
  const m = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp() })
  ;(m as unknown as { flatShading: boolean }).flatShading = true
  const rim = new THREE.Color(side === 0 ? '#ff9440' : side === 1 ? '#38e8ff' : '#8f8fb8')
  m.onBeforeCompile = s => {
    s.uniforms.uTime = TIME
    s.uniforms.uRim = { value: rim }
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + VERT)
      .replace('#include <begin_vertex>', 'vec3 transformed = animate(position); vGlow=aMisc.x; vFx=iFx;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uRim; uniform float uTime; varying float vGlow; varying vec4 vFx;')
      // 发光部件只吃自发光，叠加漫反射会让橙色泛粉
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 1.0 - 0.8*min(1.0, vGlow);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vColor.rgb * vGlow * (0.62 + 0.12*sin(uTime*5.0+vFx.w*9.0));')
      .replace('#include <opaque_fragment>', `
        float rimK = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.6);
        vec3 rimC = mix(uRim, vec3(1.0,.82,.3), vFx.y);
        outgoingLight += rimC * rimK * (0.65 + vFx.y*1.6);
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
