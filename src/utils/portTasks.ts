import type { Task } from '@/types'
import { tasks } from '@/data/tasks'
import { dayGateOpen } from '@/utils/taskOrdering'

/**
 * 「这个港现在能接哪些委托」—— **全项目唯一的筛选口径**。
 *
 * 【为什么提到 utils】同一份条件原来抄了两遍：
 *   · `components/panels/PortDetail.tsx` 的「可接委托」小节
 *   · `components/logbook/LogbookScreen.tsx` 的「眼下能接」
 * 两处都在过滤"未接、未完成、天数到了、在这个港"。抄两遍的代价不是行数，
 * 是**它们会分开漂**：一边加了"不重复计算已接的"、另一边忘了，
 * 玩家就会在册子里看见一条港口面板里没有的单。
 *
 * 第三处调用方是 2026-12-08 加的 `utils/routePrefetch` 入口（到港后空闲预取）：
 * 它必须算**同一批**委托的航段 —— 多算一条就是白跑一次 100ms 的 A*，
 * 少算一条就是玩家点开面板还卡。所以它不能另写一遍条件。
 *
 * 【为什么 portId 是参数而不是 fleet.currentPortId】
 * 港口面板允许"点地图看简介"：那时船不在港里（`isAtPort` 为假），
 * 但面板列的是**被点选那个港**的委托。口径必须按"面板讲的是哪个港"来，
 * 不能按"船在哪儿"。航海志那边传的就是 `fleet.currentPortId`。
 */
export interface PortTaskQuery {
  /** 讲的是哪个港（不一定是船所在的那个） */
  portId: number
  activeTasks: readonly { id: number }[]
  completedTasks: readonly number[]
  /** 游戏天数：`minDay` 门槛按它判 */
  day: number
}

export function portAvailableTasks(q: PortTaskQuery): Task[] {
  return tasks.filter(t => {
    if (t.portId !== q.portId || t.status !== 'available') return false
    if (q.activeTasks.some(at => at.id === t.id)) return false
    if (q.completedTasks.includes(t.id)) return false
    if (!dayGateOpen(t, q.day)) return false
    return true
  })
}
