import { useMemo } from 'react'
import { useGameStore } from '@/store/useGameStore'
import { useMapStore } from '@/store/useMapStore'
import { ports } from '@/data/ports'
import { routeFacts, voyageDays } from '@/utils/voyage'

/**
 * 从**此刻所在的港**到某个目的港：多少海里、按部就班要几天。
 *
 * 【为什么要单独有个 hook】2026-12-07 连着三处都要报这个数：
 *   · 航海志「眼下能接」的委托卡
 *   · 航海志「手上这单」
 *   · 港口面板「可接任务」
 * 每一处各写一遍 routeFacts + voyageDays，迟早有一处忘了传天候、或者
 * 换了另一个天数函数 —— 那正是第 33 轮掮客卡与出航计划面板打架的原因
 * （卡片写 13 天、面板写 28 天，差一倍多）。口径只留这一份。
 *
 * 【返回 null 的四种情况，每一种都有理由，不是"算不出来就算了"】
 *   ① 海陆掩码没到位（`landDataReady` 为假）—— 几何退化成大圆直线，
 *      埃尔米纳 → 里斯本 会报 2157 海里（横穿撒哈拉），真值 2903。少报 35%。
 *      宁可少一个数字，不报错数字（与主屏常驻条、掮客卡同一条规则）。
 *   ② 不在任何港口（航行中 `currentPortId` 为 null）—— 没有起点可算。
 *   ③ 目的港不存在（数据里 targetPortId 指向空）。
 *   ④ **人已经在目的港** —— 同港到同港是 0 海里，而 `voyageDays` 的 ceil 下限
 *      会给出「约 1 天」。那个 1 天是取整下限不是真的一天，会让人以为还要再走。
 */
export interface TaskLeg {
  nm: number
  days: number
}

export function useTaskLeg(targetPortId: number | null | undefined): TaskLeg | null {
  const landDataReady = useMapStore(s => s.landDataReady)
  const fleet = useGameStore(s => s.fleet)
  const officers = useGameStore(s => s.officers)
  const weather = useGameStore(s => s.weather)
  const knownPassages = useGameStore(s => s.knownPassages)
  const to = ports.find(p => p.id === targetPortId)
  const here = ports.find(p => p.id === fleet.currentPortId)

  /*
   * 依赖里给 `fleet` 整个对象而不是 `fleet.day`：天数也吃船速，而船速随载重变
   * （在贸易面板买一船货回来，同一趟就要多走几天）。
   * 每帧重算的风险不用担心：航行中打开面板会让主循环暂停（recordsOpen / activePanel ∈ uiOpen），
   * 那时 fleet 引用本来就不再变；而且一屏里要算的委托通常只有 1~4 条。
   */
  return useMemo(() => {
    if (!landDataReady || !to || !here) return null
    if (here.id === to.id) return null
    const facts = routeFacts(
      [here.latitude, here.longitude],
      [to.latitude, to.longitude],
      fleet.day,
      knownPassages,
    )
    return {
      nm: facts.distanceNm,
      days: voyageDays({ ...facts, fleet, officers, weather }),
    }
  }, [landDataReady, to, here, fleet, officers, weather, knownPassages])
}
