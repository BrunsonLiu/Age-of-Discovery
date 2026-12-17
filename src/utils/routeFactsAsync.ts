/**
 * `routeFacts` 的异步入口：把航线计算交给 Worker，主线程不再被 A* 打断。
 *
 * 【为什么不直接在 hook 里 `new Worker`】
 * 主屏常驻条、航路卡、甲板面板三处都调 `useVoyageNext`，各自是独立的 hook 实例。
 * 若每处各起一个 Worker、各存一份缓存，同一帧三个调用点会各算一遍 A*——
 * 这正是 `geomCache` 当初要避免的事。所以 Worker 单例、在途去重、结果缓存都收在
 * 这一层：同一个 (起、终、天、已知航路) 只算一次，三处拿到同一个 Promise / 同一个对象。
 *
 * 【数字口径不变】
 * Worker 里跑的仍是 `utils/voyage.routeFacts`（去重键精度与 `geomKey` 一致：4 位小数），
 * `routeFacts` 内部再走 `getRouteGeometry`（A* 避陆弧长）——这里不写任何新公式。
 *
 * 【降级路径】
 *   · Worker 不可用（node 单测 / 极旧浏览器 / Worker 创建抛错）→ 退回主线程同步 `routeFacts`，
 *     行为与加 Worker 前完全一致；
 *   · Worker 回报 error（掩码在 Worker 侧没加载成功）→ 同样退回主线程算一次
 *     （主线程的 `landDataReady` 为真时，主线程这份掩码是齐的）。
 *     不会把直线距离当结果交出去。
 */
import { routeFacts, type RouteFacts } from '@/utils/voyage'

/** 缓存最多留这么多条（一条只有 3 个数，但航行中每格一条会无限涨） */
const MAX_FACTS_CACHE = 96

const factsCache = new Map<string, RouteFacts>()
const inflight = new Map<string, Promise<RouteFacts>>()

/** 与 routePath.geomKey 同精度：起点/终点各 4 位小数，避免同一几何被不同写法拆成两条 */
function factsKey(
  from: readonly [number, number],
  to: readonly [number, number],
  day: number,
  knownPassages: readonly string[],
): string {
  return `${from[0].toFixed(4)},${from[1].toFixed(4)}->${to[0].toFixed(4)},${to[1].toFixed(4)}|${day}|${knownPassages.join('+')}`
}

function remember(key: string, facts: RouteFacts): void {
  factsCache.delete(key)
  factsCache.set(key, facts)
  while (factsCache.size > MAX_FACTS_CACHE) {
    const oldest = factsCache.keys().next().value
    if (oldest === undefined) break
    factsCache.delete(oldest)
  }
}

interface Pending {
  resolve: (facts: RouteFacts) => void
  reject: (err: Error) => void
}

let worker: Worker | null = null
/** Worker 创建失败过就不再重试（每次请求都 try/new 会反复抛错） */
let workerUnavailable = false
let seq = 0
const pending = new Map<number, Pending>()

function failAllPending(message: string): void {
  const err = new Error(message)
  for (const p of pending.values()) p.reject(err)
  pending.clear()
}

function ensureWorker(): Worker | null {
  if (workerUnavailable) return null
  if (worker) return worker
  if (typeof Worker === 'undefined') {
    workerUnavailable = true
    return null
  }
  try {
    const w = new Worker(new URL('./routeWorker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (ev: MessageEvent) => {
      const msg = ev.data as { id: number; facts?: RouteFacts; error?: string }
      const p = pending.get(msg.id)
      if (!p) return
      pending.delete(msg.id)
      if (msg.facts && !msg.error) p.resolve(msg.facts)
      else p.reject(new Error(msg.error || 'route worker failed'))
    }
    w.onerror = () => {
      // Worker 脚本本身没加载起来 / 运行时崩了：丢掉它，后续请求走主线程同步兜底
      workerUnavailable = true
      if (worker === w) worker = null
      try { w.terminate() } catch { /* 已终止 */ }
      failAllPending('route worker error')
    }
    worker = w
    return w
  } catch {
    workerUnavailable = true
    return null
  }
}

/**
 * 同步读缓存。用于 hook 的 `useState` 初始化：
 * 常驻条已经算过这一对起终点时，航路卡/甲板面板挂载的**第一帧**就能读到同一个值，
 * 不会出现"先空一帧再补上"的闪动（e2e 同源对账也读得到）。
 */
export function peekRouteFacts(
  from: readonly [number, number],
  to: readonly [number, number],
  day: number,
  knownPassages: readonly string[],
): RouteFacts | null {
  return factsCache.get(factsKey(from, to, day, knownPassages)) ?? null
}

/** 请求航线事实：同键去重、命中缓存直接返回、Worker 不可用时退回主线程 */
export function requestRouteFacts(
  from: [number, number],
  to: [number, number],
  day: number,
  knownPassages: readonly string[],
): Promise<RouteFacts> {
  const key = factsKey(from, to, day, knownPassages)
  const hit = factsCache.get(key)
  if (hit) return Promise.resolve(hit)
  const running = inflight.get(key)
  if (running) return running

  const w = ensureWorker()
  let p: Promise<RouteFacts>
  if (!w) {
    p = Promise.resolve().then(() => {
      const facts = routeFacts(from, to, day, knownPassages)
      remember(key, facts)
      return facts
    })
  } else {
    const id = ++seq
    p = new Promise<RouteFacts>((resolve, reject) => {
      pending.set(id, { resolve, reject })
      w.postMessage({
        id,
        from: [from[0], from[1]],
        to: [to[0], to[1]],
        day,
        knownPassages: [...knownPassages],
      })
    }).then(
      (facts) => {
        remember(key, facts)
        return facts
      },
      () => {
        // Worker 没能给出结果（掩码没就绪 / 脚本崩溃）：退回主线程同一函数算一次
        const facts = routeFacts(from, to, day, knownPassages)
        remember(key, facts)
        return facts
      },
    )
  }
  p = p.finally(() => { inflight.delete(key) })
  inflight.set(key, p)
  return p
}
