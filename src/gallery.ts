// 开发用：一屏预览全部兵种造型。?t=时间 &atk=攻击进度 可以定格动作
import * as THREE from 'three'
import { ROLES, type Role, type Side } from './config/units'
import { AnimatedMesh, TIME, studioEnvironment } from './render/material'
import { unitGeometry } from './render/models'

const q = new URLSearchParams(location.search)
const r = new THREE.WebGLRenderer({ antialias: true })
r.setSize(innerWidth, innerHeight); r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1.05
document.body.append(r.domElement)
const scene = new THREE.Scene(); scene.background = new THREE.Color('#31405a')
scene.environment = studioEnvironment(r); scene.environmentIntensity = 0.55
scene.add(new THREE.HemisphereLight('#cfe4ff', '#5a4650', 0.8))
const sun = new THREE.DirectionalLight('#fff2dd', 2.6); sun.position.set(4, 9, 7); scene.add(sun)
const W = q.has('side') ? 4.8 : 9, cam = new THREE.OrthographicCamera(-W, W, W * innerHeight / innerWidth, -W * innerHeight / innerWidth, -50, 80)
cam.position.set(0, 6, 14); cam.lookAt(0, 0, 0); scene.add(cam)
let tris = 0
const t0 = performance.now()
const meshes: AnimatedMesh[] = []
for (const side of [0, 1] as Side[]) for (let i = 0; i < 9; i++) {
  const geo = unitGeometry(side, i as Role, !q.has('lod')); tris += geo.index!.count / 3
  const m = new AnimatedMesh(geo, side, 1); m.count = 1
  if (q.has('side') && Number(q.get('side')) !== side) continue
  const col = i % 3 - 1, row = Math.floor(i / 3)
  const k = 1.75 / Math.max(ROLES[i].height, geo.boundingBox!.max.x)
  m.setMatrixAt(0, new THREE.Matrix4().compose(
    new THREE.Vector3(q.has('side') ? col * 3.1 : (side ? 4.6 : -4.6) + col * 2.9, 1.9 - row * 2.9 + (ROLES[i].fly ? 1 : 0), 0), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), side ? -0.55 : 0.55), new THREE.Vector3(k, k, k)))
  m.fx.setXYZW(0, 0, 0, 0, i * 0.1); scene.add(m); meshes.push(m)
}
console.log('18 个模型共', tris, '三角形', Math.round(performance.now() - t0), 'ms')
r.setAnimationLoop(ms => {
  TIME.value = Number(q.get('t') ?? ms / 1000)
  meshes.forEach((m, i) => { m.anim.setXYZW(0, TIME.value * 6, q.has('walk') ? 1 : 0, Number(q.get('atk') ?? 1), i % 9 >= 7 ? 1 : 0); m.flush() })
  r.render(scene, cam)
})
