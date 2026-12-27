import * as THREE from 'three'
import { ROLES, type Role, type Side } from '../config/units'
import { FLY_Y, type Sim, type Unit } from '../sim/sim'
import { AnimatedMesh } from './material'
import { unitGeometry } from './models'

const CAP = 260
const o = new THREE.Object3D()
o.rotation.order = 'YXZ'
const lerpAngle = (a: number, b: number, t: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t
const outBack = (t: number) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2

/** 18 种兵 = 最多 18 次绘制调用（阴影再 18 次），与单位数量无关 */
export class ArmyRenderer {
  readonly group = new THREE.Group()
  readonly geometries: THREE.BufferGeometry[][] = [[], []]
  private meshes: AnimatedMesh[][] = [[], []]

  constructor() {
    for (const side of [0, 1] as Side[]) for (let r = 0; r < 9; r++) {
      const g = unitGeometry(side, r as Role)
      this.geometries[side].push(g)
      const m = new AnimatedMesh(g, side, CAP)
      this.meshes[side].push(m); this.group.add(m)
    }
  }

  sync(sim: Sim, alpha: number) {
    for (const row of this.meshes) for (const m of row) m.count = 0
    for (const u of sim.units) {
      const m = this.meshes[u.side][u.role]
      if (m.count >= CAP) continue
      const i = m.count++
      this.pose(u, alpha)
      m.setMatrixAt(i, o.matrix)
      const dur = ROLES[u.role].cd * 0.62
      m.anim.setXYZW(i, u.stride, u.move, Math.min(1, u.attackT / dur), u.role >= 7 ? 1 : 0)
      m.fx.setXYZW(i, u.flash, u.elite ? 1 : 0, u.dead ? Math.min(1, u.deadT * 0.9) : Math.max(0, 1 - u.age * 1.6) * 0.8, (u.id * 0.618) % 1)
    }
    for (const row of this.meshes) for (const m of row) { m.visible = m.count > 0; if (m.count) m.flush() }
  }

  private pose(u: Unit, a: number) {
    const def = ROLES[u.role], age = u.age
    let y = def.fly ? FLY_Y + Math.sin(age * 2 + u.id) * 0.35 : 0, sy = 1, sxz = 1
    o.rotation.set(0, lerpAngle(u.pheading, u.heading, a), 0)
    if (!u.dead && age < 0.75) {
      if (u.side === 0) {
        // 熔炉：从天而降，砸地压扁回弹
        const t = Math.min(1, age / 0.32)
        y += (1 - t * t) * 26
        if (age > 0.32) { const k = Math.sin((age - 0.32) / 0.43 * Math.PI * 2) * (1 - (age - 0.32) / 0.43) * 0.35; sy -= k; sxz += k * 0.6 }
      } else {
        // 深渊：破地而出，弹性长大
        const t = outBack(Math.min(1, age / 0.6))
        y -= (1 - t) * def.height * 0.9; sy = Math.max(0.05, t); sxz = Math.max(0.05, 0.4 + 0.6 * t)
      }
    }
    if (u.dead) {
      const t = Math.min(1, u.deadT / 0.55), k = t * t
      if (def.fly) { y *= 1 - k; o.rotation.z = k * 2.4; o.rotation.y += k * 3 } else { o.rotation.x = -k * 1.35; y += Math.sin(t * Math.PI) * 0.8 }
      y -= Math.max(0, u.deadT - 0.7) * def.height * 1.2
    }
    o.position.set(u.px + (u.x - u.px) * a, y, u.pz + (u.z - u.pz) * a)
    o.scale.set(sxz * u.scale, sy * u.scale, sxz * u.scale)
    o.updateMatrix()
  }
  reset() { for (const row of this.meshes) for (const m of row) m.count = 0 }
}
