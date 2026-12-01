import type { Fleet, FactionId, OfficerId, CrewCharId } from '@/types'
import { GAME_BALANCE } from '@/data/gameConfig'
import { type CaptainTitle } from '@/data/titles'

/**
 * 船长特质：开局三选一（实际五选一），为不同玩家提供差异化玩法。
 *
 * 设计原则：
 * - 每个特质改变一类核心决策的权重，而不是单纯加数值
 * - 效果全部集中在两处生效：价格计算（merchant）与事件结算（bulwark/leader/surgeon）
 *   /事件触发（explorer），保证可解释、可测试
 */
export interface Trait {
  id: string
  name: string
  /** 称号/风格描述 */
  title: string
  desc: string
  /** 给玩家看的效果说明 */
  effect: string
  /** 特质图标（emoji） */
  icon: string
}

export const traits: Trait[] = [
  {
    id: 'merchant',
    name: '商界血脉',
    title: '银行家的私生子',
    desc: '你从小在交易所的钟声里长大，看得懂价目表背后的人心。金币在你手里似乎总比在别人手里经用。',
    effect: '所有港口买卖价格优惠 5%',
    icon: '💰',
  },
  {
    id: 'bulwark',
    name: '铁壁舰长',
    title: '风浪炼出来的硬骨头',
    desc: '船匠们说你的船"格外经撞"。其实你只是比别人更清楚哪一块船板能多挨一炮。',
    effect: '事件中船只耐久损失降低 15%（整数结算，小数舍去）',
    icon: '🛡️',
  },
  {
    id: 'leader',
    name: '魅力领袖',
    title: '甲板上的太阳',
    desc: '你记得每个水手的名字和家乡。叛乱前夕，总有人愿意为你再撑一个航次。',
    effect: '事件中士气增益提升 25%（整数结算，四舍五入）',
    icon: '✨',
  },
  {
    id: 'explorer',
    name: '天生探险家',
    title: '罗盘指向未知',
    desc: '别人的航海图止于已知海岸，你的好奇心止于——不，你的好奇心没有止境。',
    effect: '发现类事件触发率提升 30%',
    icon: '🧭',
  },
  {
    id: 'surgeon',
    name: '随船医生',
    title: '柳叶刀与柑橘',
    desc: '你在医学院读过三年，登船时带了一箱柠檬和一本翻烂的《航海医学》。',
    effect: '事件中船员损失降低 25%（整数结算，小数舍去）',
    icon: '⚕️',
  },
]

export const DEFAULT_TRAIT = 'merchant'

export function getTrait(id: string | null | undefined): Trait | undefined {
  return traits.find(t => t.id === id)
}

/** 声望/特质/名船员/派系/称号合成的价格系数：<1 = 买方优惠 / 卖方加价 */
export function priceMultiplier(
  fleet: Pick<Fleet, 'fame' | 'trait'> | undefined,
  opts?: {
    officers?: OfficerId[]
    crewRoster?: CrewCharId[]
    factionRep?: Partial<Record<FactionId, number>>
    title?: CaptainTitle | null
    /** 当前交易港的归属势力（见 data/factions.portFaction）—— 兄弟会的"自家港口"特权要用 */
    portFaction?: FactionId
  },
): number {
  const fame = fleet?.fame ?? 0
  let m = 1
  if (fame >= 100) m -= 0.10
  else if (fame >= 40) m -= 0.05
  if (fleet?.trait === 'merchant') m -= 0.05
  // 名船员：账房先生精于算计
  if (opts?.crewRoster?.includes('purser')) m -= 0.02
  // 派系：商会的朋友享大宗优惠
  if ((opts?.factionRep?.guild ?? 0) >= 60) m -= 0.03
  else if ((opts?.factionRep?.guild ?? 0) >= 30) m -= 0.01
  // 王室授勋
  if ((opts?.factionRep?.crown ?? 0) >= 90) m -= 0.03
  // 称号：贪婪者更会榨取每一枚铜板
  if (opts?.title?.id === 'hoarder') m -= GAME_BALANCE.GREED_PROFIT_BONUS
  /*
   * 兄弟会：自家港口（皇家港/拿骚/托尔图加）买卖便宜 4%。
   *
   * 【为什么只有这一条带"港口归属"】其余阵营特权要么是全局折扣（王室 90 / 商会 30·60），
   * 要么还没实现（见 data/factions.ts 里的设计稿注释）。兄弟会这三档原本一条都做不了，
   * 因为价格链上根本没有"这是谁的港口"这个维度 —— 加上之后，它至少有一条真的了。
   * 归属只认 `portFaction(portId)` 一处，别的地方不许再判港口 id。
   */
  if (opts?.portFaction === 'brethren' && (opts?.factionRep?.brethren ?? 0) >= 30) m -= 0.04
  return Math.max(0.5, m)
}

/*
 * 这里原本还有一个 `titleFromNotoriety()` —— 只是 `currentTitle()` 的薄包装，
 * 而全项目调用称号的地方（FleetPanel）直接用的是 `currentTitle`。
 * 两个入口做同一件事，删掉包装那个。
 */

/** 事件结算时按特质修正结果数值（返回新对象，不改原值） */
export interface RawOutcome {
  goldChange: number
  foodChange: number
  waterChange: number
  moraleChange: number
  durabilityChange: number
  crewChange: number
}

/*
 * 【"降低 15%"在整数世界里是什么】
 *
 * 三处修正原来都用 `Math.round`，于是小额损失上**承诺落空**：
 *   · 船员损 -1（事件表里 79 条损失中有 26 条是 -1，占 1/3）：
 *     round(-1 × 0.75) = round(-0.75) = **-1** —— "随船医生"在三分之一的场合
 *     一点用都没有；
 *   · 船员损 -2：round(-1.5) = -1（少了 50%，比承诺的 25% 多一倍）；
 *   · 耐久损 -3：round(-2.55) = -3（完全无效）。
 *
 * 换成"小数舍去"（对损失 = 向上取整到 0），-1 的船员损失变成 0 人，
 * 承诺开始兑现；同时文案里如实写出"整数结算，小数舍去"，
 * 玩家自己就能核对 —— 屏幕上的数必须等于实际发生的数。
 *
 * 士气是**增益**，舍去会变成"少给"，所以仍用四舍五入（文案写"四舍五入"）。
 */
const reduceLoss = (v: number, keep: number): number =>
  (v < 0 ? -Math.floor(Math.abs(v) * keep) : v)

export function applyTraitToOutcome<T extends RawOutcome>(outcome: T, trait: string | null | undefined): T {
  const next = { ...outcome }
  if (trait === 'bulwark' && next.durabilityChange < 0) {
    next.durabilityChange = reduceLoss(next.durabilityChange, 0.85)
  }
  if (trait === 'leader' && next.moraleChange > 0) {
    next.moraleChange = Math.round(next.moraleChange * 1.25)
  }
  if (trait === 'surgeon' && next.crewChange < 0) {
    next.crewChange = reduceLoss(next.crewChange, 0.75)
  }
  return next
}
