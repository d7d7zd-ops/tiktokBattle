/** 阵营：0 = 熔炉军团（近端/下方），1 = 深渊潮汐（远端/上方） */
export type Side = 0 | 1
export type Role = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8
export type Lang = 'zh' | 'en'
type Text = Record<Lang, string>

export const FACTIONS: { key: string; name: Text; short: Text; color: string; hot: string; dark: string }[] = [
  { key: 'forge', name: { zh: '熔炉军团', en: 'FORGE LEGION' }, short: { zh: '熔炉', en: 'FORGE' }, color: '#ff7a1f', hot: '#ffd35a', dark: '#3a1208' },
  { key: 'tide', name: { zh: '深渊潮汐', en: 'ABYSS TIDE' }, short: { zh: '深渊', en: 'ABYSS' }, color: '#18c5d9', hot: '#9dfff0', dark: '#0b1d3f' },
]

/** 阵型里的站位方式 */
export type Placement = 'block' | 'flank' | 'air'

export interface RoleDef {
  names: [Text, Text]
  /** 职业名，用于克制说明 */
  job: Text
  hp: number
  dmg: number
  /** 攻击间隔（秒） */
  cd: number
  range: number
  splash: number
  speed: number
  radius: number
  /** 模型高度（米），用于演出构图和血条定位 */
  height: number
  /** 一次召唤的数量 */
  count: number
  fly: boolean
  /** 能否攻击空中单位 */
  antiAir: boolean
  placement: Placement
  /** 阵型前后顺序，小的在前 */
  rank: number
  /** 被我克制的兵种 */
  beats: Role[]
  /** 覆盖默认克制倍率 */
  bonus?: number
}

// 两个阵营数值镜像：付费对抗必须绝对公平，差异只放在造型、演出和特效上。
export const ROLES: RoleDef[] = [
  {
    names: [{ zh: '煤炉小兵', en: 'Cinder Grunt' }, { zh: '深海虾兵', en: 'Shrimp Trooper' }],
    job: { zh: '步兵', en: 'Infantry' },
    hp: 480, dmg: 23, cd: 0.8, range: 1.3, splash: 0, speed: 5, radius: 0.85, height: 2.5, count: 3,
    fly: false, antiAir: false, placement: 'block', rank: 1, beats: [6],
  },
  {
    names: [{ zh: '铆钉枪手', en: 'Rivet Gunner' }, { zh: '墨鱼射手', en: 'Squid Shooter' }],
    job: { zh: '射手', en: 'Shooter' },
    hp: 340, dmg: 21, cd: 1.1, range: 13, splash: 0, speed: 4.7, radius: 0.8, height: 2.6, count: 3,
    fly: false, antiAir: true, placement: 'block', rank: 3, beats: [5],
  },
  {
    names: [{ zh: '铁砧盾卫', en: 'Anvil Guard' }, { zh: '巨蟹盾卫', en: 'Crab Guard' }],
    job: { zh: '盾卫', en: 'Shield' },
    hp: 1900, dmg: 15, cd: 1, range: 1.5, splash: 0, speed: 4.4, radius: 1.2, height: 2.9, count: 2,
    fly: false, antiAir: false, placement: 'block', rank: 0, beats: [1, 3],
  },
  {
    names: [{ zh: '熔蹄战猪', en: 'Ember Boar' }, { zh: '剑鱼突袭者', en: 'Swordfish Raider' }],
    job: { zh: '突骑', en: 'Charger' },
    hp: 1900, dmg: 42, cd: 0.8, range: 1.8, splash: 0, speed: 10, radius: 1.35, height: 2.7, count: 3,
    fly: false, antiAir: false, placement: 'flank', rank: 0, beats: [1, 4],
  },
  {
    names: [{ zh: '熔岩投手', en: 'Magma Mortar' }, { zh: '灯笼鱼术士', en: 'Angler Mage' }],
    job: { zh: '法师', en: 'Mage' },
    hp: 2000, dmg: 62, cd: 1.8, range: 15, splash: 3.2, speed: 4.4, radius: 1.25, height: 3.2, count: 3,
    fly: false, antiAir: true, placement: 'block', rank: 4, beats: [0, 2],
  },
  {
    names: [{ zh: '黄铜旋翼', en: 'Brass Rotor' }, { zh: '幽影魔鳐', en: 'Shadow Manta' }],
    job: { zh: '飞行', en: 'Flyer' },
    hp: 4600, dmg: 95, cd: 1, range: 8, splash: 0, speed: 6.5, radius: 1.9, height: 2.8, count: 3,
    fly: true, antiAir: true, placement: 'air', rank: 0, beats: [4, 7],
  },
  {
    names: [{ zh: '破甲重弩', en: 'Siege Harpooner' }, { zh: '海螺巨炮', en: 'Conch Cannon' }],
    job: { zh: '猎手', en: 'Hunter' },
    hp: 9800, dmg: 620, cd: 2.4, range: 20, splash: 0, speed: 4.2, radius: 1.9, height: 4.2, count: 2,
    fly: false, antiAir: true, placement: 'block', rank: 5, beats: [5, 7, 8], bonus: 1.95,
  },
  {
    names: [{ zh: '熔炉巨像', en: 'Furnace Colossus' }, { zh: '珊瑚巨龟', en: 'Coral Titan' }],
    job: { zh: '巨像', en: 'Colossus' },
    hp: 56000, dmg: 330, cd: 1.8, range: 3.4, splash: 4.5, speed: 4, radius: 3.1, height: 7.5, count: 1,
    fly: false, antiAir: false, placement: 'block', rank: 2, beats: [0, 2],
  },
  {
    names: [{ zh: '炉心龙皇', en: 'Emberwyrm Emperor' }, { zh: '深渊海妖王', en: 'Kraken Sovereign' }],
    job: { zh: '君王', en: 'Sovereign' },
    hp: 98000, dmg: 560, cd: 1.6, range: 11, splash: 5.5, speed: 3.8, radius: 4.3, height: 10, count: 1,
    fly: false, antiAir: true, placement: 'block', rank: 6, beats: [3],
  },
]

/** 该档位及以上的兵种首次倒下时会原地复苏一次 */
export const REVIVE_FROM: Role = 7
export const REVIVE_HP = 0.45

/** 克制：伤害 ×1.7；反打克制者只有 ×0.7 */
export const COUNTER_BONUS = 1.7
export const COUNTER_PENALTY = 0.7

const TABLE = ROLES.map((a, i) => ROLES.map((b, j) =>
  a.beats.includes(j as Role) ? a.bonus ?? COUNTER_BONUS : b.beats.includes(i as Role) ? COUNTER_PENALTY : 1))
export const damageMul = (attacker: Role, victim: Role) => TABLE[attacker][victim]
export const beatenBy = (role: Role) => ROLES.flatMap((r, i) => r.beats.includes(role) ? [i as Role] : [])
