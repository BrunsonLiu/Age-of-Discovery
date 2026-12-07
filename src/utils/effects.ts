/**
 * 把「名义增减」折成**实际会发生的增减**。
 *
 * 【为什么需要它】2026-12-07 实测（港口面板，开局士气 70、国别加成后 70~75）：
 *
 *   休整一次 → 士气 80
 *   这时点「甲板盛宴」，卡上写 **士气 +30**，实际只涨 **20**（80+30 撞上限 100）。
 *   150 金 + 10 粮 + 5 水换 20 点，界面报的是 30 点。
 *
 * 同理，休整在士气 95 时报 +10、实得 +5；士气满 100 时休整**一点士气都不给**，
 * 却照收 5 粮 5 水与一整天。这就是「屏幕数字 ≠ 实际变化」——本项目最硬的一条规矩
 * 的反面，而且它出现在玩家每次靠港都会看到的两张卡上。
 *
 * 【为什么不让界面自己算一遍】上下限的算式在 store 里已经有一份
 * （`Math.min(MORALE_MAX, …)` / `Math.max(0, …)`）。界面再写一遍
 * `Math.min(100, morale + 30) - morale` 就是第二份实现 —— 改倍率、改上限时
 * 总有一次只改一边。所以这份折算是**唯一实现**：store 结算与界面显示都调它，
 * 一条单测把两边钉在一起（见 test/logic.test.ts 的「名义数 vs 实际数」一节）。
 *
 * @param current 当前值（士气 / 食物 / 淡水 …）
 * @param nominal 名义增减（可正可负，来自 GAME_BALANCE）
 * @param bounds  往哪个方向封顶：加士气给 `{ max: MORALE_MAX }`，耗粮给 `{ min: 0 }`
 * @returns 实际会发生的增减（0 表示这一按对这项**没有任何作用**）
 */
export function effectiveDelta(
  current: number,
  nominal: number,
  bounds: { max?: number; min?: number } = {},
): number {
  const max = bounds.max ?? Number.POSITIVE_INFINITY
  const min = bounds.min ?? Number.NEGATIVE_INFINITY
  const target = Math.min(max, Math.max(min, current + nominal))
  return target - current
}
