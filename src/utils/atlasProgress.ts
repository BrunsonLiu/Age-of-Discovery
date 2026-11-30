import { ports } from '@/data/ports'
import { achievements } from '@/data/achievements'
import { RELICS } from '@/data/relics'
import { DEBRIS_INFO } from '@/data/debris'

/**
 * 图鉴「已点亮 N / M 格」的唯一算法。
 *
 * 【为什么要抽出来】这个数原来在两处各算一遍：
 *   · 册子侧栏的「图鉴」页签徽标：`discoveredPorts.length / ports.length` → **1/21**
 *   · 图鉴页页头：港口 + 成就 + 拾遗 + 遗物 → **1/51**
 * 同一页，左边 1/21、右边 1/51。玩家读到的不是"两个口径"，是"这游戏在乱数"。
 * 现在两边都调这一个函数，分母只有一个来源。
 *
 * 【分母里到底算什么】只算**这一页真的画出来的格子**（港口 / 成就 / 海上拾遗 /
 * 海上遗物）—— 图鉴页有这四段网格。航路（3 段）与传说（每国 1 条）自己带进度、
 * 名字也不会藏（见 LogbookViews 里那段注释），所以不进这个总数。
 *
 * 以后加一类收集物：改这里一处，两边的数一起变。
 */
export interface AtlasTally {
  lit: number
  total: number
}

export function atlasTally(state: {
  discoveredPorts: number[]
  achievements: string[]
  collectedDebris: string[]
  collectedRelics: string[]
}): AtlasTally {
  const debrisKinds = Object.keys(DEBRIS_INFO)
  return {
    lit:
      state.discoveredPorts.length +
      state.achievements.length +
      state.collectedDebris.length +
      state.collectedRelics.length,
    total: ports.length + achievements.length + debrisKinds.length + RELICS.length,
  }
}

/**
 * 册子侧栏徽标的短格式。
 *
 * 分母变了（21 → 51）之后，徽标数字会比以前大 —— 这是**对的**：
 * 它现在和点进去看到的那一行是同一个数。
 */
export function atlasBadge(state: Parameters<typeof atlasTally>[0]): string {
  const { lit, total } = atlasTally(state)
  return `${lit}/${total}`
}
