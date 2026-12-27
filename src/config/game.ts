export const GAME = {
  prepTime: 40,
  battleTime: 480,
  /** 最后 N 秒进入狂热：全员伤害翻倍 */
  frenzyTime: 60,
  resultTime: 14,
  baseHp: 420000,
  /** 每方同时在场上限，超出进入预备队，阵亡后自动补上 */
  unitCap: 150,
  /** 付费兵种的在场上限；高价兵种（飞行及以上）不受限 */
  paidCap: 210,
  /** 连击送礼每满 N 组合成一组精英 */
  eliteEvery: 10,
  elitePower: 3.2,
  /** 已加入玩家的小兵自动补员 */
  waveInterval: 11,
  wavePlayers: 6,
}

export const MAP = {
  halfW: 28,
  halfL: 60,
  baseZ: 50,
  baseR: 6,
  /** 圆形障碍：中央两个熔潮池 + 对称的岩柱，保证双方路径完全一致 */
  obstacles: [
    { x: -11, z: 0, r: 4.6, pool: true }, { x: 11, z: 0, r: 4.6, pool: true },
    { x: 0, z: 12, r: 2.2, pool: false }, { x: 0, z: -12, r: 2.2, pool: false },
    { x: -21, z: 10, r: 2.4, pool: false }, { x: 21, z: 10, r: 2.4, pool: false },
    { x: -21, z: -10, r: 2.4, pool: false }, { x: 21, z: -10, r: 2.4, pool: false },
  ],
}
