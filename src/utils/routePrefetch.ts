import { getRouteGeometry, hasRouteGeometry } from '@/utils/routePath'

/**
 * 空闲时预取「这一港的委托」要用的航段几何。
 *
 * 【要解决什么 —— 2026-12-08 实测，生产构建 1440×900、CPU ×1、预取已落地】
 *
 *   点开港口面板（塞维利亚，3 条可接委托）  shell 391ms   其中一段 longtask 305ms
 *   点开港口面板（里斯本，1 条可接委托）    shell 113ms   其中一段 longtask 112ms
 *   **同一屏第二次打开（塞维利亚）**        shell  47ms   longtask 0
 *
 * 冷/热差 344ms，而两次渲染的 DOM 一模一样（节点数、图片都已解码 ——
 * 反向实验：把 1672×941 的横幅大图先 decode 完再冷开，仍是 391ms）。
 * CDP 的调用树把这段耗时指到一个地方：
 *
 *   we (React flushWork) → … → TaskLines 的 useMemo 回调 → 312ms
 *
 * `useTaskLeg` 的 useMemo 里正是 `routeFacts → getRouteGeometry → A*`。
 * `utils/seaRoute.ts` 自己写着「A* 搜索一次几十到几百毫秒」，单条实测 ~100ms
 * （塞维利亚→哈瓦那 4121 海里 / →果阿 9846 / →澳门 9287）。三条就是 300ms。
 *
 * 出航计划弹窗是同一个病：点海面 → `sailToWaypoint` → 一次 A*，
 * 首次 167ms、几何缓存后 46ms。
 *
 * 所以这 300ms 不是「渲染贵」，是「A* 跑在玩家点击那一下的主线程上」。
 *
 * 【做法：只挪时机，不动任何数字】
 * 还是在同一台机器上调用同一个 `getRouteGeometry`（航程的唯一来源），
 * 只是把时机从「点开面板那一刻」挪到「船靠岸之后的空闲时间」，**一次一条**：
 *
 *   · 数字一个都不变 —— 同一个函数、同一份输入、同一张缓存表；
 *   · 点开面板时缓存已命中 → 只剩渲染（实测 47ms，无 longtask）；
 *   · 空闲里每条 100ms 的长任务仍会发生，但不落在玩家的点击上，
 *     而且一条一个 idle 回调，不会连成 300ms 的一整段。
 *
 * 【为什么一条一个回调】`requestIdleCallback` 的额度只有 ~50ms，而一条航段要 100ms。
 * 三条塞进一次回调 = 在空闲里造一个 300ms 的卡顿（只是挪了地方，没解决问题）；
 * 分开之后每次只超一点，中间把主线程让回去给地图动画与输入。
 *
 * 【为什么在"到港"而不是"开局"预取】本港只有 1~3 条委托（`data/tasks.ts`：
 * 23 条里只有 6 号塞维利亚有 3 条），而全表 23 条分散在 21 个港 ——
 * 开局把所有港的都算一遍是 1.1 秒的空闲开销，其中 20/21 白算。到港再算，代价最小。
 *
 * 【失败了会怎样】这个方法不返回任何东西、也不报错：算不出来时 `getRouteGeometry`
 * 自己会退化成大圆（见 routePath.ts），面板照样能开，只是那时又要现算一次。
 * 它是一笔"提前付"的钱，不是一条新链路 —— 面板不依赖它是否成功。
 */

export interface LegPair {
  from: [number, number]
  to: [number, number]
}

/** 待算队列（去重靠 geomCache 本身，不另建账本） */
const queue: LegPair[] = []
let armed = false

type IdleWindow = Window & {
  requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number
}

function arm(): void {
  if (armed) return
  armed = true
  const ric = (window as IdleWindow).requestIdleCallback
  // timeout 兜底：地图一直在跑动效时 idle 可能迟迟不来，1.5s 后强制插一次
  if (ric) ric(run, { timeout: 1500 })
  else window.setTimeout(run, 400)
}

function run(): void {
  armed = false
  // 跳过已经算过的（玩家可能自己已经打开过那一屏，或者上一次已经算完）
  let next: LegPair | undefined
  while (queue.length) {
    const pair = queue.shift()!
    if (!hasRouteGeometry(pair.from, pair.to)) { next = pair; break }
  }
  if (!next) return
  getRouteGeometry(next.from, next.to)
  // 还有剩下的就再排一次空闲，绝不在这里连着算
  if (queue.length) arm()
}

/**
 * 把若干航段排进空闲队列。重复调用是安全的（已算过的会被跳过）。
 *
 * 调用方负责决定"哪些航段值得提前付"（见 `pages/MainMap` 里那段
 * 「到港后预取本港委托」）—— 这里不认识港口、委托、天数，只认坐标对。
 */
export function prefetchLegGeometry(pairs: readonly LegPair[]): void {
  for (const pair of pairs) {
    if (hasRouteGeometry(pair.from, pair.to)) continue
    queue.push(pair)
  }
  if (queue.length) arm()
}
