import { expect, it } from 'vitest'
// @ts-expect-error 纯 JS 模块
import { chatOf, createGiftNormalizer, likeOf } from '../server/normalize.mjs'

const user = { id: '7', idStr: '7', nickname: 'Mia', displayId: 'mia', avatarThumb: { urlList: ['a.webp'] } }
const gift = (repeatCount: number, repeatEnd = 0, type = 1) => ({ user, giftId: '5655', groupId: 'g1', repeatCount, repeatEnd, gift: { name: 'Rose', type, diamondCount: 1 } })

it('连击只计新增，结束事件不重复', () => {
  const f: (d: unknown) => any = createGiftNormalizer()
  const total = [gift(1), gift(3), gift(3), gift(8), gift(8, 1)].map(f).reduce((s, e) => s + (e?.count ?? 0), 0)
  expect(total).toBe(8)
})
it('中途漏掉推送时，结束事件补齐差额；非连击礼物直接计数', () => {
  const f: (d: unknown) => any = createGiftNormalizer()
  expect([gift(2), gift(5, 1)].map(e => f(e).count)).toEqual([2, 3])
  expect(f(gift(1, 0, 2))).toMatchObject({ gift: 'Rose', coins: 1, count: 1, user: { id: '7', name: 'Mia', avatar: 'a.webp' } })
})
it('弹幕与点赞', () => {
  expect(chatOf({ user, content: '加入' }).text).toBe('加入')
  expect(likeOf({ user, count: 15 }).count).toBe(15)
})
