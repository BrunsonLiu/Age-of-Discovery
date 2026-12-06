import type { Task } from '@/types'

/**
 * 「还没到火候」这张单子该按什么排。
 *
 * 【原来的排法没有排法】`locked` 是 `tasks.filter(...)` 的结果，所以顺序就是
 * 任务表里的**声明顺序 = id 顺序**。2026-12-06 实测开局那一屏 22 条：
 *
 *   第 1 行「东方的诱惑」第 10 天 → 第 2 行「环球之梦」第 25 天 → 第 3 行「蔗糖订单」
 *   在哈瓦那接 → … → **第 22 行「送一船生丝去满剌加」第 3 天**。
 *
 * 全表最早能接的一单在最后一行，最晚的「第 40 天」在中间。玩家从上往下读，
 * 读到的既不是"还要等多久"，也不是"顺路能接哪些"——**是任务表的录入顺序**。
 * 而那段 multicol 的注释写着"清单是按天数从上往下查的，所以列优先"——
 * 立论本身就是错的，清单从来没有按天数排过。
 *
 * 【正确的两个问题】这张单子只该回答两件事，各占一段：
 *   ① 天数够了、只差一趟航程 —— 现在就买得起，缺的只是一个目的地。
 *      按港口聚在一起（同港相邻），玩家看一眼就能把它并进下一条航线。
 *   ② 天数还没到 —— 在哪儿都接不了。按还差的天数升序，先到的在前。
 * 为什么"只差航程"排前面：它是**可以动手的**，而"等天数"只能等。
 * 为什么不用第三种分法（主线优先）：主线只有 2 条、而且自带类型签，
 * 为它单开一段会把两段的单调性都打断，得不偿失。
 *
 * 单一来源：分段与排序只在这里做，组件只管画。测试直接调这个函数。
 */
export interface LockedTasks {
  /** 天数已够、只差一趟航程：去那个港就能接 */
  sailNow: Task[]
  /** 天数还没到：在哪儿都接不了，只能等 */
  waiting: Task[]
}

/** 天数门槛到了没有（没有门槛 = 到了） */
export function dayGateOpen(t: Task, day: number): boolean {
  return t.minDay === undefined || day >= t.minDay
}

export function splitLockedTasks(locked: readonly Task[], day: number): LockedTasks {
  const sailNow: Task[] = []
  const waiting: Task[] = []
  for (const t of locked) (dayGateOpen(t, day) ? sailNow : waiting).push(t)

  // ① 同港相邻：按 portId，再按 id（稳定，不随遍历顺序抖动）
  sailNow.sort((a, b) => (a.portId - b.portId) || (a.id - b.id))
  // ② 还差几天：minDay 升序；同一天再按港口、再按 id
  waiting.sort((a, b) => ((a.minDay ?? 0) - (b.minDay ?? 0)) || (a.portId - b.portId) || (a.id - b.id))

  return { sailNow, waiting }
}
