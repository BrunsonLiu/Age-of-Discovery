/**
 * 航线事实的后台线程（`routeFacts` 的 Worker 入口）。
 *
 * 【为什么需要它】
 * 主屏常驻「下一站」指引在航行中每跨过 0.25° 网格就要对**新的船位**重算一次
 * `routeFacts`（A* 避陆弧长 + 风/流/现象）。剖析版实测（1440×900、默认航速 3×）：
 * 6 秒内主线程跑了 17 次 A*、合计 225ms，其中最慢的一帧 100ms；
 * CPU 限速 4× 时单次 A* 涨到 86~136ms，直接变成 5 条 114~158ms 的长任务。
 * 这不是"算法太慢"——单位毫秒级的同步计算放在主线程上，只要频率是"每跨一格"，
 * 就一定会跟渲染抢帧。
 *
 * 【做法：同一套算法，换个线程跑】
 * 这里的输入、算法、取整与主线程**完全一致**（同一个 `utils/voyage.routeFacts`，
 * 同一张 sea-mask.bin，同一个 `utils/routePath.geomCache` 逻辑）——
 * 它不新算任何口径，只是让 A* 不再占用渲染线程的 16.7ms。
 * 主线程侧见 `utils/routeFactsAsync`（去重/缓存/Worker 不可用时退回主线程）。
 *
 * 【为什么要自己加载掩码】
 * 海陆掩码是模块级状态（`utils/seaRoute`），Worker 有独立的全局环境，
 * 所以这里自己 `loadSeaMask` + `loadPortChannels` 一次（幂等）。
 * 掩码没加载成功时**不报一个直线距离回去**（会少报 35%~49%），而是回 `error`，
 * 主线程收到后自己兜底——宁可空着也不给错数字，与主线程同一条规则。
 */
import { isSeaMaskLoaded, loadPortChannels, loadSeaMask } from '@/utils/seaRoute'
import { routeFacts, type RouteFacts } from '@/utils/voyage'

interface RouteRequest {
  id: number
  from: [number, number]
  to: [number, number]
  day: number
  knownPassages: string[]
}

interface RouteResponse {
  id: number
  facts?: RouteFacts
  error?: string
}

/** Worker 里没有 DOM 的 `self` 类型（tsconfig 只加载了 DOM lib），这里按用到的两个字段收窄 */
const ctx = self as unknown as {
  onmessage: ((ev: MessageEvent<RouteRequest>) => void) | null
  postMessage: (msg: RouteResponse) => void
}

const BASE = (import.meta.env.BASE_URL as string | undefined) ?? '/'

// 加载失败也 resolve：进 onmessage 后由 isSeaMaskLoaded() 统一回 error，
// 不能让 ready 停在 rejected 把每条请求都挂死（主线程永远收不到回音）。
const ready: Promise<void> = Promise.all([
  loadSeaMask(BASE),
  loadPortChannels(BASE),
]).then(() => undefined, () => undefined)

ctx.onmessage = (ev: MessageEvent<RouteRequest>) => {
  const { id, from, to, day, knownPassages } = ev.data
  ready.then(() => {
    if (!isSeaMaskLoaded()) {
      ctx.postMessage({ id, error: 'sea-mask-not-loaded' })
      return
    }
    try {
      const facts = routeFacts(from, to, day, knownPassages ?? [])
      ctx.postMessage({ id, facts })
    } catch (err) {
      ctx.postMessage({ id, error: String((err as Error)?.message ?? err) })
    }
  })
}
