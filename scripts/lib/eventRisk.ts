/*
 * 事件风险折成金币 —— **全项目唯一一份**。
 *
 * 【为什么要抽出来】`sim:risk`（护送这一单值不值）与 `sim:tasks`（23 条委托横向比）
 * 原来各写一套：sim:risk 折了代价，sim:tasks 没折。于是同一张护送单，
 * 一个报 **50 金/天**、一个报 **80 金/天** —— 差 60%，而两边当时都被当成"权威数字"。
 * 这不是两个工具各有口径，是**同一件事被算了两遍、错了其中一遍**。
 * 所以公式搬到这里，两边 import 同一份，再想加成本项也只改这一处。
 *
 * 【单价从 GAME_BALANCE 来，不抄常数】耐久 5 金/点、补员 10 金/人、粮 2 金/份、水 1 金/份。
 * 任何一个写死，这条账明天就失真。
 *
 * 【口径：按"最优支"算】玩家不是必输的 NPC。每一支都印出来，结论不依赖某一支。
 */
import { events } from '../../src/data/events'
import { GAME_BALANCE } from '../../src/data/gameConfig'
import type { GameEvent, Task } from '../../src/types'

const B = GAME_BALANCE

export type RawCost = { gold: number; dur: number; crew: number; food: number; water: number }

/** 把一次遭遇折算成金币（正数 = 好东西；代价因此是负数，取负得"代价"） */
export const toGold = (d: RawCost): number =>
  d.gold
  + d.dur * B.REPAIR_COST_PER_DURABILITY
  + d.crew * B.CREW_COST_PER_PERSON
  + d.food * B.FOOD_PRICE
  + d.water * B.WATER_PRICE

/** 一条事件某一支的期望金币值（已按概率加权） */
export const choiceValue = (ev: GameEvent, choiceIndex: number): number =>
  ev.choices[choiceIndex].outcomes.reduce((acc, o) => acc + o.probability * toGold({
    gold: o.goldChange ?? 0,
    dur: o.durabilityChange ?? 0,
    crew: o.crewChange ?? 0,
    food: o.foodChange ?? 0,
    water: o.waterChange ?? 0,
  }), 0)

/** 一条事件的**最优支代价**（正数 = 玩家要付出的金） */
export const bestCostOf = (ev: GameEvent): number =>
  Math.min(...ev.choices.map((_, i) => -choiceValue(ev, i)))

/**
 * 「接这类委托，路上必然要付的那笔账」。
 *
 * 判据不是事件类型，而是 `triggerCondition.requiresTaskType` —— 那才是
 * "这件事只在你身上有一份委托时发生"的声明（目前只有护送有：事件 #254）。
 * `mandatory` 必须同时为真：如果它还要掷骰子，这笔账就不该整笔扣进去
 * （那时它是概率成本，归 `sim:risk` 的随机那一半管）。
 */
export const mandatoryCostFor = (type: Task['type']): { total: number; events: GameEvent[] } => {
  const hits = events.filter(e =>
    e.triggerCondition?.mandatory && e.triggerCondition?.requiresTaskType === type)
  return { total: hits.reduce((a, e) => a + bestCostOf(e), 0), events: hits }
}
