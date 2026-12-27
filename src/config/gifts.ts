import type { Role } from './units'

/**
 * 召唤来源。gift 按名称精确匹配（不同地区礼物名/价格会不同，请按自己直播间的礼物面板修改），
 * 匹配不到的礼物按钻石数落到对应档位，保证任何礼物都有兵。
 */
export interface Source { role: Role; icon: string; label: { zh: string; en: string }; giftNames: string[]; coins: number }

export const LIKES_PER_SQUAD = 30

export const SOURCES: Source[] = [
  { role: 0, icon: '💬', label: { zh: '加入', en: 'JOIN' }, giftNames: [], coins: 0 },
  { role: 1, icon: '❤️', label: { zh: `点赞${LIKES_PER_SQUAD}`, en: `${LIKES_PER_SQUAD} LIKES` }, giftNames: [], coins: 0 },
  { role: 2, icon: '🌹', label: { zh: '玫瑰', en: 'Rose' }, giftNames: ['rose'], coins: 1 },
  { role: 3, icon: '🫰', label: { zh: '比心', en: 'Finger Heart' }, giftNames: ['finger heart'], coins: 5 },
  { role: 4, icon: '🍩', label: { zh: '甜甜圈', en: 'Doughnut' }, giftNames: ['doughnut'], coins: 30 },
  { role: 5, icon: '🧢', label: { zh: '帽子', en: 'Cap' }, giftNames: ['cap'], coins: 99 },
  { role: 6, icon: '🐶', label: { zh: '柯基', en: 'Corgi' }, giftNames: ['corgi'], coins: 299 },
  { role: 7, icon: '💸', label: { zh: '钞票枪', en: 'Money Gun' }, giftNames: ['money gun'], coins: 500 },
  { role: 8, icon: '🌌', label: { zh: '银河', en: 'Galaxy' }, giftNames: ['galaxy'], coins: 1000 },
]

/**
 * 名称匹配优先；否则取“不高于该价格的最高档”。
 * 价格远超所在档位时折算成多份，避免 30000 钻的礼物和 1000 钻效果一样。
 */
export function resolveGift(name: string, coins: number): { role: Role; count: number } {
  const key = name.trim().toLowerCase()
  const exact = SOURCES.find(s => s.giftNames.includes(key))
  if (exact) return { role: exact.role, count: 1 }
  const tiers = SOURCES.filter(s => s.coins > 0)
  const tier = [...tiers].reverse().find(s => s.coins <= coins) ?? tiers[0]
  return { role: tier.role, count: Math.max(1, Math.floor(coins / tier.coins)) }
}
