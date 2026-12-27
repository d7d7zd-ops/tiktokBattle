import { Color } from 'three'
import type { Side } from '../config/units'
import type { Fx } from './fx'
import { HOT } from './fx'

export const clamp = (v: number) => Math.min(1, Math.max(0, v))
export const outCubic = (t: number) => 1 - (1 - t) ** 3
export const inOut = (t: number) => t * t * (3 - 2 * t)
export const outBack = (t: number) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2
const PI = Math.PI
// 大量叠加的火焰用低亮度色，叠起来才有从红到黄的层次
const FLAME = HOT[0].clone().multiplyScalar(0.8), EMBER = new Color(1.7, 0.16, 0.02)

/** 演员姿态。x/z 为舞台坐标，y 以面板底边为 0、面板高度为 1；k 为相对标准身高的倍率 */
export interface Pose { x: number; y: number; z: number; rx: number; ry: number; rz: number; k: number; sy: number; atk: number; mv: number; walk: number; /** 设置后：把身高的这个比例处对准面板中心（特写用），y 变为附加偏移 */ look?: number }

/** 一次演出的导演台：舞台每帧重置，编排函数往里写 */
export interface Stage {
  t: number            // 归一化进度 0~1
  sec: number          // 原速秒数
  dt: number
  side: Side
  sign: 1 | -1         // 本阵营所在侧：熔炉 -1（左），深渊 +1（右）
  W: number; h: number // 舞台宽、面板高（世界单位）
  fx: number           // 主角定位 x
  rest: number         // 主角定位朝向
  dark: number         // 0~1 灯光熄灭
  crack: number        // 0~1 屏幕裂纹
  aim: number          // 0~1 瞄准镜
  heat: number         // 0~1 背景爆亮
  fxp: Fx
  /** 只触发一次的时刻 */
  at(key: string, t: number): boolean
  slam(power: number): void
  actor(i: number, p: Partial<Pose>): void
}
type Choreo = (s: Stage) => void

const S = (t: number, a: number, b: number) => clamp((t - a) / (b - a))
/** 落地压扁回弹 */
const squash = (t: number, at: number, amt = 0.28) => { const q = S(t, at, at + 0.13); return t < at ? 1.08 : 1 - Math.sin(q * PI * 2) * (1 - q) * amt }
const loop = (t: number, from: number, len: number) => t < from ? 1 : ((t - from) % len) / len
const exit = (s: Stage) => S(s.t, 0.86, 1) ** 2
const floorY = (s: Stage) => -s.h * 0.44
const rnd = (a: number, b: number) => a + Math.random() * (b - a)

/** 持续喷射粒子（按真实时间折算数量，任何帧率下密度一致） */
function spray(s: Stage, perSec: number, fn: () => void) { const n = perSec * s.dt; for (let i = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); i > 0; i--) fn() }
function dust(s: Stage, x: number, n: number, speed = 4, size = 0.35) { for (let i = 0; i < n; i++) s.fxp.particle(x + rnd(-0.6, 0.6), floorY(s) + 0.1, 9 + rnd(-1, 1), rnd(-1, 1) * speed, rnd(0.2, 1) * speed, rnd(-1, 1) * 2, rnd(0.5, 1.2) * size, rnd(0.35, 0.8), HOT[s.side], s.side ? 5 : 10) }

const out = (s: Stage) => s.sign * exit(s) * s.W * 1.3

/** [兵种 2~8][阵营] */
export const CHOREO: [Choreo, Choreo][] = [
  [
    // 铁砧盾卫：三面巨盾依次砸下，拼成盾墙，最后齐声顿盾
    s => { for (let i = 0; i < 3; i++) {
      const land = 0.14 + i * 0.1, f = S(s.t, land - 0.09, land), x = s.fx + s.sign * [0, 1.15, -1.05][i], bash = s.t > 0.56 ? loop(s.t, 0.56, 0.15) : 1
      if (s.at('d' + i, land)) { s.slam(0.22 + i * 0.05); dust(s, x, 16) }
      if (i === 0 && s.at('b', 0.6)) { s.slam(0.35); dust(s, s.fx, 26, 6) }
      s.actor(i, { x: x + out(s), y: (1 - f * f) * 1.7, z: i ? -2 : 2, k: i ? 0.8 : 1, sy: squash(s.t, land), atk: bash, ry: s.rest * (i ? 0.7 : 1) })
    } },
    // 巨蟹盾卫：横着小碎步挪进来，钳子响板三连，猛夹镜头
    s => { for (let i = 0; i < 3; i++) {
      const go = outCubic(S(s.t, 0.06 + i * 0.05, 0.36 + i * 0.04)), snap = S(s.t, 0.6, 0.66) * (1 - S(s.t, 0.7, 0.78))
      const x = s.fx + s.sign * [0, 1.35, -1.25][i] + s.sign * (1 - go) * s.W * 1.1
      if (i === 0 && s.at('s', 0.64)) { s.slam(0.4); s.crack = 0 }
      s.actor(i, { x: x + out(s), y: Math.abs(Math.sin(s.sec * 13 + i)) * 0.07 * (1 - go), z: (i ? -2 : 2) + (i ? 0 : snap * 9), k: (i ? 0.78 : 1) + (i ? 0 : snap * 0.25), atk: loop(s.t, 0.38 + i * 0.03, 0.1), mv: 1 - go, walk: s.sec * 20, rz: Math.sin(s.sec * 12) * 0.05, ry: s.rest * 0.6 })
    }
      spray(s, 26, () => s.fxp.particle(rnd(-1, 1) * s.W / 2, floorY(s), 7, 0, rnd(1.5, 3.5), 0, rnd(0.08, 0.22), rnd(0.8, 1.5), HOT[1], -1)) },
  ],
  [
    // 熔蹄战猪：猪群狂奔穿屏，头猪急刹甩尾，冲镜头喷鼻息
    s => {
      for (let i = 1; i < 3; i++) { const g = S(s.t, 0.05 + i * 0.05, 0.4 + i * 0.05), x = s.sign * s.W * (0.95 - g * 2.1); s.actor(i, { x, y: Math.abs(Math.sin(s.sec * 11 + i)) * 0.12, z: -2 - i, k: 0.8, ry: -s.sign * PI / 2, mv: 1.3, walk: s.sec * 24 + i * 2 }); if (g > 0 && g < 1) spray(s, 60, () => dust(s, x + s.sign * 1.2, 1, 2.5, 0.3)) }
      const g = S(s.t, 0.1, 0.34), skid = S(s.t, 0.3, 0.46), charge = S(s.t, 0.6, 0.68) * (1 - S(s.t, 0.72, 0.8)), x = s.fx + s.sign * (1 - outCubic(g)) * s.W * 1.2
      if (g > 0 && skid < 1) spray(s, 110, () => dust(s, x + s.sign * 0.8, 1, 3.5, 0.4))
      if (s.at('r', 0.67)) { s.slam(0.45); s.fxp.burst(s.fx, 0, 12, 0, 30, 9, 0.35) }
      s.actor(0, { x: x + out(s), z: 3 + charge * 8, rx: -Math.sin(skid * PI) * 0.3 - charge * 0.12, ry: -s.sign * PI / 2 * (1 - outBack(skid)) + s.rest * outBack(skid), mv: 1.3 * (1 - skid) + (s.t > 0.5 ? 0.5 : 0), walk: s.sec * 24, atk: loop(s.t, 0.52, 0.16), k: 1 + charge * 0.12 })
    },
    // 剑鱼突袭者：海豚式连跳出水，最后一剑刺裂屏幕
    s => {
      const j = S(s.t, 0.05, 0.5) * 2, hop = Math.min(1, j) , hop2 = clamp(j - 1), second = j > 1
      const p = second ? hop2 : hop, x0 = second ? 0.15 : 1.1, x1 = second ? 0 : 0.15, x = s.fx + s.sign * (x0 + (x1 - x0) * p) * s.W * 0.75
      const stab = S(s.t, 0.58, 0.64) * (1 - S(s.t, 0.72, 0.82)), done = j >= 2
      if (s.at('a', 0.06) || s.at('b', 0.275) || s.at('c', 0.5)) { dust(s, x, 40, 6.5, 0.3); s.slam(0.18) }
      if (s.at('st', 0.635)) { s.slam(0.55); s.fxp.burst(s.fx * 0.4, 0, 13, 1, 34, 10, 0.3) }
      s.crack = S(s.t, 0.63, 0.64) * (1 - S(s.t, 0.8, 0.88))
      if (!done) spray(s, 60, () => s.fxp.particle(x, floorY(s) + Math.sin(p * PI) * s.h * 0.7, 8, rnd(-1, 1), rnd(-1, 1), 0, 0.22, 0.5, HOT[1], 6))
      s.actor(0, { x: x * (1 - stab * 0.7) + out(s), y: (done ? 0.04 : Math.sin(p * PI) * 0.75 - 0.25 * (1 - Math.sin(p * PI))), z: 2 + stab * 11, rx: done ? 0 : -Math.cos(p * PI) * 0.9, ry: done ? s.rest * (1 - stab) : -s.sign * 1.1, mv: 1, walk: s.sec * 8, atk: 1 })
    },
  ],
  [
    // 熔岩投手：一团岩浆糊住镜头，散开后他正在左右开弓抛火球
    s => {
      const splat = S(s.t, 0.05, 0.14); s.heat = splat * (1 - S(s.t, 0.16, 0.34))
      if (splat < 1) spray(s, 300, () => s.fxp.particle(s.fx * (1 - splat) + rnd(-0.6, 0.6), rnd(-0.6, 0.6) + (1 - splat) * s.h * 0.5, 6 + splat * 12, 0, 0, 0, 0.8 + splat * 2.4, 0.18, HOT[0], 0))
      if (s.at('s', 0.145)) { s.slam(0.45); s.fxp.burst(0, 0, 12, 0, 70, 9, 0.55) }
      for (const [i, a] of [0.42, 0.55, 0.68].entries()) if (s.at('f' + i, a)) { s.slam(0.15); s.fxp.flash(s.fx + s.sign * 0.8, s.h * 0.35, 12, 0, 1.6, 0.2); for (let k = 0; k < 26; k++) s.fxp.particle(s.fx + s.sign * 0.8, s.h * 0.3, 11, -s.sign * rnd(3, 6.5), rnd(4, 9), 0, rnd(0.2, 0.55), rnd(0.5, 1), HOT[0], 13) }
      s.actor(0, { x: s.fx + out(s), y: S(s.t, 0.13, 0.15) < 1 ? 2 : 0, sy: squash(s.t, 0.15), atk: loop(s.t, 0.42, 0.13), ry: s.rest + Math.sin(s.sec * 3) * 0.12, z: 2, mv: 0.25, walk: s.sec * 7 })
    },
    // 灯笼鱼术士：全场熄灯，只剩一盏灯晃过来……灯亮时一张大嘴已经贴脸
    s => {
      const lit = S(s.t, 0.42, 0.45), near = S(s.t, 0.08, 0.42), bite = lit * (1 - S(s.t, 0.56, 0.7)); s.dark = S(s.t, 0.02, 0.07) * (1 - lit); s.heat = bite * 0.6
      if (s.at('j', 0.43)) { s.slam(0.75); s.fxp.burst(s.fx * 0.5, 0, 14, 1, 50, 9, 0.35) }
      if (s.dark > 0.5) spray(s, 14, () => s.fxp.particle(rnd(-1, 1) * s.W / 2, rnd(-0.5, 0.5) * s.h, 4, 0, 0.5, 0, 0.09, 1, HOT[1], 0))
      s.actor(0, { x: s.fx * (1 - bite * 0.45) + (1 - inOut(near)) * -s.sign * s.W * 0.5 + Math.sin(s.sec * 2.6) * 0.5 * (1 - lit) + out(s), y: 0.03 + Math.sin(s.sec * 3.4) * 0.05, z: bite * 7, k: 0.75 + near * 0.25 + bite * 0.75, ry: s.rest * (1 - bite) + Math.sin(s.sec * 2) * 0.25 * (1 - lit), rx: -bite * 0.15, atk: lit ? 0.36 + S(s.t, 0.5, 0.62) * 0.64 : 1, mv: 0.4, walk: s.sec * 6 })
    },
  ],
  [
    // 黄铜旋翼：三机编队从远处俯冲，长机桶滚掠过，扫射横幅
    s => {
      for (let i = 0; i < 3; i++) {
        const g = outCubic(S(s.t, 0.05 + i * 0.04, 0.36 + i * 0.04)), tx = i ? s.fx + s.sign * (i === 1 ? 1.5 : -1.7) : s.fx, x = tx * g + (1 - g) * -s.sign * s.W * 0.5
        s.actor(i, { x: x + out(s), y: (i ? 0.38 : 0.1) + (1 - g) * 0.7 + Math.sin(s.sec * 2.4 + i * 2) * 0.05, z: (i ? -4 : 3) - (1 - g) * 90, k: i ? 0.62 : 1, rz: (i ? 0 : S(s.t, 0.2, 0.4) * PI * 2) + (1 - g) * s.sign * 0.8 + Math.sin(s.sec * 2 + i) * 0.1, ry: s.rest * g, rx: 0.3 * (1 - g) + 0.1, mv: 0 })
      }
      if (s.at('p', 0.36)) s.slam(0.3)
      if (s.t > 0.46 && s.t < 0.68) { s.heat = 0.25; spray(s, 46, () => { const y = rnd(-0.35, 0.35) * s.h; s.fxp.particle(s.fx, -s.h * 0.1, 11, -s.sign * 26, y * 4, 0, 0.3, 0.26, HOT[0], 0); s.fxp.flash(-s.sign * rnd(0.05, 0.5) * s.W, y, 9, 0, 0.55, 0.1) }); if (s.at('g', 0.5) || s.at('g2', 0.6)) s.slam(0.2) }
    },
    // 幽影魔鳐：从观众头顶掠过飞向远方，翻一个大筋斗杀回来
    s => {
      const away = S(s.t, 0.04, 0.26), back = S(s.t, 0.26, 0.55), a = inOut(back) * PI * 2, end = outCubic(back)
      const z = away < 1 ? 26 - away * 56 : -30 + end * 33, y = away < 1 ? 0.95 - away * 0.35 : 0.2 + Math.sin(a / 2) * 0.55
      const x = away < 1 ? 0 : s.fx * end
      if (s.at('w', 0.06)) s.slam(0.3); if (s.at('w2', 0.53)) { s.slam(0.35); dust(s, s.fx, 30, 6, 0.25) }
      if (s.t < 0.6) spray(s, 90, () => { const w = rnd(-1, 1) > 0 ? 1 : -1; s.fxp.particle(x + w * s.h * 0.45, (y - 0.4) * s.h, Math.min(16, z), rnd(-0.3, 0.3), rnd(-0.3, 0.3), 0, 0.2, 0.6, HOT[1], 0) })
      s.actor(0, { x: x + out(s), y: y + Math.sin(s.sec * 2) * 0.05 * end, z, rx: away < 1 ? 0.2 : -a, rz: Math.sin(s.sec * 1.8) * 0.18, ry: away < 1 ? PI : PI + (s.rest - PI) * end, k: 1.05 })
    },
  ],
  [
    // 破甲重弩：先瞄准观众，红圈锁定，一箭射裂屏幕
    s => {
      const walk = S(s.t, 0.05, 0.28), aim = S(s.t, 0.26, 0.42), shot = 0.5; s.aim = S(s.t, 0.24, 0.32) * (1 - S(s.t, shot, shot + 0.03)); s.crack = S(s.t, shot + 0.02, shot + 0.03) * (1 - S(s.t, 0.8, 0.88)); s.dark = s.aim * 0.45
      if (s.at('s', shot)) { s.slam(0.9); s.fxp.burst(s.fx * 0.6, s.h * 0.15, 14, 0, 70, 12, 0.4); s.fxp.flash(s.fx, s.h * 0.2, 14, 0, 4, 0.2) }
      for (let i = 0; i < 4; i++) if (s.at('w' + i, 0.09 + i * 0.05)) { s.slam(0.12); dust(s, s.fx + s.sign * (1 - walk) * s.W, 8) }
      const kick = S(s.t, shot, shot + 0.02) * (1 - S(s.t, shot + 0.02, shot + 0.2))
      s.actor(0, { x: s.fx + s.sign * (1 - outCubic(walk)) * s.W + out(s), z: 2 - kick * 4, rx: -kick * 0.3, ry: -s.sign * 1.1 * (1 - inOut(aim)) + s.rest * 0.35 * inOut(aim), mv: 1 - walk, walk: s.sec * 11, atk: s.t < shot ? 1 : loop(s.t, shot, 0.26), k: 1 + aim * 0.08 })
    },
    // 海螺巨炮：缩进壳里像钻头一样滚进来，弹开，蓄力，轰出一炮
    s => {
      const roll = S(s.t, 0.05, 0.3), e = outCubic(roll), charge = S(s.t, 0.36, 0.52), shot = 0.53, kick = S(s.t, shot, shot + 0.03) * (1 - S(s.t, shot + 0.03, shot + 0.22))
      if (roll < 1) spray(s, 90, () => dust(s, s.fx + s.sign * (1 - e) * s.W * 1.2, 1, 3.5, 0.28))
      if (s.at('o', 0.31)) { s.slam(0.35); dust(s, s.fx, 26, 6) }
      const mx = s.fx - s.sign * s.h * 0.28, my = s.h * 0.02
      if (charge > 0 && s.t < shot) { s.heat = charge * 0.3; s.dark = charge * 0.4; spray(s, 130, () => { const a = rnd(0, 6.28), r = rnd(1, 2.4); s.fxp.particle(mx + Math.cos(a) * r, my + Math.sin(a) * r, 12, -Math.cos(a) * r * 3, -Math.sin(a) * r * 3, 0, 0.2, 0.32, HOT[1], 0) }) }
      if (s.at('f', shot)) { s.slam(0.9); s.fxp.flash(mx, my, 13, 1, 4.5, 0.3) }
      if (s.t > shot && s.t < shot + 0.14) { s.heat = 0.7; spray(s, 420, () => s.fxp.particle(mx, my + rnd(-0.2, 0.2), 12, -s.sign * rnd(14, 34), rnd(-1.4, 1.4), 0, rnd(0.3, 0.85), 0.35, HOT[1], 0)) }
      s.actor(0, { x: s.fx + s.sign * (1 - e) * s.W * 1.2 + s.sign * kick * 1.1 + out(s), y: roll < 1 ? 0.06 : 0, rz: s.sign * (1 - e) * PI * 6, sy: roll < 1 ? 0.92 : squash(s.t, 0.31, 0.3), ry: roll < 1 ? s.rest : s.rest - s.sign * 0.45 * S(s.t, 0.32, 0.4), atk: s.t < shot ? 1 : loop(s.t, shot, 0.3), z: 2, k: 1 - 0.06 * charge + kick * 0.08 })
    },
  ],
  [
    // 熔炉巨像：墙后传来三记重拳，第三拳破墙而出，捶胸咆哮
    s => {
      for (let i = 0; i < 3; i++) if (s.at('p' + i, 0.06 + i * 0.06)) { s.slam(0.3 + i * 0.15); s.fxp.burst(s.fx * 0.5 + rnd(-1, 1), rnd(-0.2, 0.2) * s.h, 12, 0, 16 + i * 10, 6, 0.35) }
      const wall = 1 - S(s.t, 0.235, 0.25), out1 = S(s.t, 0.235, 0.36); s.crack = clamp(S(s.t, 0.06, 0.18) * 0.9 + 0.1) * wall * (s.t > 0.06 ? 1 : 0); s.dark = wall * 0.75; s.heat = S(s.t, 0.235, 0.25) * (1 - out1) + 0.12
      if (s.at('b', 0.24)) { s.slam(1.1); s.fxp.burst(s.fx * 0.5, 0, 13, 0, 110, 15, 0.6) }
      const beat = loop(s.t, 0.44, 0.085); for (let i = 0; i < 4; i++) if (s.at('c' + i, 0.465 + i * 0.085)) { s.slam(0.32); dust(s, s.fx, 12, 5) }
      s.actor(0, wall > 0 ? { y: 9 } : { x: s.fx * (0.4 + 0.6 * outCubic(out1)) + out(s), z: 10 * (1 - outCubic(out1)), k: 1.9 - 0.9 * outCubic(out1), y: -0.7 * (1 - outCubic(out1)), ry: s.rest * outCubic(out1), atk: s.t < 0.44 ? 0.4 : s.t < 0.78 ? beat : 1, rx: s.t > 0.44 && s.t < 0.78 ? -0.14 : 0, rz: s.t > 0.44 && s.t < 0.78 ? Math.sin(s.sec * 14) * 0.05 : 0, mv: 0.15, walk: s.sec * 7 })
    },
    // 珊瑚巨龟：缩壳陀螺从天而降，越转越慢，震碎地面后伸头怒吼
    s => {
      const fall = S(s.t, 0.05, 0.2), spin = 1 - outCubic(S(s.t, 0.05, 0.5)), roar = S(s.t, 0.56, 0.6) * (1 - S(s.t, 0.74, 0.8))
      if (s.at('l', 0.2)) { s.slam(1.1); for (const d of [-1, 1]) for (let i = 0; i < 40; i++) s.fxp.particle(s.fx, floorY(s) + 0.2, 11, d * rnd(4, 15), rnd(0.5, 6), 0, rnd(0.2, 0.6), rnd(0.4, 0.9), HOT[1], 9) }
      if (s.at('r', 0.58)) s.slam(0.9); s.crack = S(s.t, 0.2, 0.21) * (1 - S(s.t, 0.42, 0.52)) * 0.6; s.heat = roar * 0.45
      if (spin > 0.04 && fall >= 1) spray(s, 160 * spin + 20, () => { const a = rnd(0, 6.28); s.fxp.particle(s.fx + Math.cos(a) * s.h * 0.5, floorY(s) + 0.3, 8 + Math.sin(a) * 3, Math.cos(a) * 5, rnd(1, 3.5), 0, 0.28, 0.5, HOT[1], 4) })
      if (roar > 0) spray(s, 90, () => s.fxp.particle(s.fx - s.sign * s.h * 0.25, 0, 12, -s.sign * rnd(5, 14), rnd(-3, 3), 0, rnd(0.15, 0.4), 0.5, HOT[1], 0))
      s.actor(0, { x: s.fx + out(s), y: (1 - fall * fall) * 2.2, ry: s.rest + spin * PI * 14, rz: Math.sin(s.sec * 9) * spin * 0.12, sy: squash(s.t, 0.2, 0.32) * (spin > 0.3 ? 0.9 : 1), atk: s.t < 0.56 ? 1 : 0.34 + S(s.t, 0.58, 0.76) * 0.66, k: 1 + roar * 0.14, z: 2 + roar * 3, rx: -roar * 0.12, mv: spin > 0.05 ? 0 : 0.2, walk: s.sec * 6 })
    },
  ],
  [
    // 炉心龙皇：黑暗中睁眼特写 → 振翅掠过镜头 → 落地喷出横贯全屏的龙息
    s => {
      const eye = s.t < 0.2, fly = S(s.t, 0.2, 0.36), land = 0.43, dn = S(s.t, 0.35, land), breath = s.t > 0.52 && s.t < 0.8
      if (eye) { s.dark = 0.82 - S(s.t, 0.12, 0.2) * 0.4; s.actor(0, { x: s.fx * 0.25 + (s.t - 0.1) * 2 * s.sign, y: 0, look: 0.75, k: 2.9, z: -4, ry: s.rest * 1.15, atk: 1 }); spray(s, 40, () => s.fxp.particle(rnd(-1, 1) * s.W / 2, floorY(s), 10, rnd(-0.5, 0.5), rnd(1, 4), 0, rnd(0.08, 0.2), 1, HOT[0], -1)); if (s.at('e', 0.06)) s.slam(0.3) }
      else if (fly < 1) { s.heat = 0.35; if (s.at('w', 0.21)) s.slam(0.7); s.actor(0, { x: s.sign * s.W * (0.95 - fly * 1.9), y: 0.25 + Math.sin(fly * PI) * 0.35, z: 6, k: 1.35, ry: -s.sign * 1.35, rx: -0.15, rz: s.sign * 0.25, atk: 1 }); spray(s, 220, () => s.fxp.particle(s.sign * s.W * (0.95 - fly * 1.9) + rnd(0, 2) * s.sign, rnd(-0.3, 0.3) * s.h, 9, 0, rnd(-1, 1), 0, rnd(0.2, 0.6), 0.6, HOT[0], -2)) }
      else {
        if (s.at('l', land)) { s.slam(1.2); dust(s, s.fx, 70, 10, 0.5) }
        const mx = s.fx - s.sign * s.h * 0.1, my = s.h * 0.2
        if (breath) { s.heat = 0; s.dark = 0.45; if (s.at('b', 0.52)) s.slam(0.9); if (s.at('b2', 0.64)) s.slam(0.6); const sweep = Math.sin((s.t - 0.52) / 0.28 * PI) * -7; spray(s, 380, () => s.fxp.particle(mx, my, 12.5, -s.sign * rnd(9, 24), sweep + rnd(-4, 4) - 1, 0, rnd(0.3, 0.95), rnd(0.25, 0.6), Math.random() < 0.3 ? EMBER : FLAME, -5)) }
        s.actor(0, { x: s.fx + out(s), y: (1 - dn * dn) * 1.15, z: 1, sy: squash(s.t, land, 0.2), ry: s.rest * 1.25, rx: breath ? 0.08 : s.t > land && s.t < 0.52 ? -0.16 : 0, atk: breath ? 0.42 + Math.sin(s.sec * 30) * 0.03 : s.t > 0.47 && s.t < 0.52 ? 0.28 : 1, mv: 0.1, walk: s.sec * 4 })
      }
    },
    // 深渊海妖王：海面沉入黑暗，两只巨眼亮起，随后破水而出、双臂连砸
    s => {
      const lit = S(s.t, 0.27, 0.3), rise = outBack(S(s.t, 0.27, 0.42)); s.dark = S(s.t, 0.02, 0.06) * (1 - lit) * 0.97; s.heat = S(s.t, 0.27, 0.29) * (1 - S(s.t, 0.3, 0.45))
      if (s.at('h', 0.1) || s.at('h2', 0.19)) s.slam(0.35)
      if (lit < 1) { const near = S(s.t, 0.06, 0.27); s.actor(0, { x: s.fx * (1 - near * 0.4), y: 0, look: 0.56, k: 1.6 + near * 0.8, z: -3, ry: s.rest * 0.4, atk: 1 }); spray(s, 30, () => s.fxp.particle(rnd(-1, 1) * s.W / 2, floorY(s), 8, 0, rnd(1, 4), 0, rnd(0.07, 0.2), 1.2, HOT[1], -1)); return }
      if (s.at('u', 0.28)) { s.slam(1.2); for (let i = 0; i < 150; i++) s.fxp.particle(s.fx + rnd(-1.8, 1.8), floorY(s), 11 + rnd(-2, 2), rnd(-5, 5), rnd(4, 17), 0, rnd(0.2, 0.75), rnd(0.5, 1.2), HOT[1], 14) }
      for (let i = 0; i < 3; i++) if (s.at('k' + i, 0.555 + i * 0.1)) { s.slam(0.75); s.crack = 1; for (let k = 0; k < 40; k++) s.fxp.particle(s.fx - s.sign * 1.2, floorY(s) + 0.2, 12, rnd(-10, 10), rnd(1, 8), 0, rnd(0.2, 0.5), 0.6, HOT[1], 14) }
      s.crack = S(s.t, 0.555, 0.56) * (1 - S(s.t, 0.8, 0.88)) * 0.85
      s.actor(0, { x: s.fx + out(s), y: -1.2 * (1 - rise), z: 1, k: 1.05, ry: s.rest * 0.8 + Math.sin(s.sec * 1.6) * 0.08, atk: s.t > 0.51 && s.t < 0.81 ? loop(s.t, 0.51, 0.1) : 1, rx: s.t > 0.51 && s.t < 0.81 ? 0.08 : -0.05, sy: 1 + (1 - rise) * 0.2 })
    },
  ],
]
