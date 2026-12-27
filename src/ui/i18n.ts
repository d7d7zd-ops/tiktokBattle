import type { Lang } from '../config/units'

export const lang: Lang = new URLSearchParams(location.search).get('lang') === 'en' ? 'en' : 'zh'

const T = {
  prep: { zh: '集结备战', en: 'ASSEMBLE' }, frenzy: { zh: '狂热 伤害×2', en: 'FRENZY DMG ×2' },
  cta: { zh: '发送 <b>1</b> 加入熔炉　发送 <b>2</b> 加入深渊', en: 'Send <b>1</b> for FORGE · <b>2</b> for ABYSS' },
  cta2: { zh: '发“加入”自动分配到人少的一方', en: 'or send “join” to auto-balance' },
  fight: { zh: '开 战！', en: 'FIGHT!' }, frenzyBig: { zh: '狂热时刻', en: 'FRENZY!' }, frenzySub: { zh: '全军伤害翻倍，最后一分钟', en: 'Double damage, final minute' },
  baseLow: { zh: '主堡告急！', en: 'CORE CRITICAL!' }, win: { zh: '胜利！', en: 'WINS!' }, draw: { zh: '势均力敌', en: 'DRAW' },
  joined: { zh: '加入战场', en: 'joined' }, liked: { zh: '点赞召唤', en: 'liked in' }, sent: { zh: '召唤', en: 'summons' },
  etc: { zh: (n: number) => ` 等${n}人`, en: (n: number) => ` +${n - 1}` },
  beats: { zh: '克制', en: 'beats' }, streak: { zh: '连胜', en: 'WIN STREAK' }, mvp: { zh: '本局功臣', en: 'TOP CONTRIBUTORS' }, next: { zh: '后下一局', en: ' to next round' },
  revive: { zh: '浴血复苏！', en: 'REVIVED!' },
  reserve: { zh: '预备队', en: 'RESERVE' }, squad: { zh: '组', en: 'x' }, elite: { zh: '精英', en: 'ELITE' }, idle: { zh: '虚位以待', en: 'Be the first' },
} as const
type Plain = { [K in keyof typeof T]: (typeof T)[K]['zh'] extends string ? K : never }[keyof typeof T]
export const tr = (k: Plain) => T[k][lang] as string
export const etc = (n: number) => T.etc[lang](n)
