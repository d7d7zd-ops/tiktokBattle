// TikTok 事件（tiktok-live-connector v2 / proto v3 字段）→ 游戏统一事件
export const userOf = u => ({
  id: String(u?.idStr || u?.id || u?.displayId || 'anon'),
  name: String(u?.nickname || u?.displayId || '?').slice(0, 24),
  avatar: u?.avatarThumb?.urlList?.[0] ?? '',
})
export const chatOf = d => ({ type: 'chat', user: userOf(d.user), text: String(d.content ?? '').slice(0, 60) })
export const likeOf = d => ({ type: 'like', user: userOf(d.user), count: Math.max(1, Number(d.count) || 1) })

/**
 * 连击礼物（gift.type === 1）会反复推送累计数 1,2,3…，最后再推一次 repeatEnd。
 * 这里换算成“新增数量”：部队随连击即时出现，又不会重复计算。没有新增时返回 null。
 */
export function createGiftNormalizer() {
  const seen = new Map()
  return d => {
    const info = d.gift ?? {}, total = Math.max(1, Number(d.repeatCount) || 1)
    let count = total
    if (info.type === 1) {
      const key = `${userOf(d.user).id}:${d.giftId}:${d.groupId}`, before = seen.get(key) ?? 0
      count = total - before
      if (d.repeatEnd) seen.delete(key); else seen.set(key, Math.max(before, total))
      if (seen.size > 5000) seen.delete(seen.keys().next().value)
    }
    if (count <= 0) return null
    return { type: 'gift', user: userOf(d.user), gift: String(info.name || d.extendedGiftInfo?.name || ''), coins: Number(info.diamondCount ?? d.extendedGiftInfo?.diamond_count) || 1, count }
  }
}
