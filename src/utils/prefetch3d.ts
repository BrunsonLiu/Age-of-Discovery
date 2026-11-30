/**
 * 3D 海图的**按意图预取**。
 *
 * 【为什么需要】点「3D 海图」到画面出来，实测（本机、生产构建）：
 *   · 不限制网络：**5316ms**
 *   · 慢 4G（1.6Mbps / 150ms）：**10490ms**
 * 两者的差 ≈ 5.2 秒正是 `Map3DView`（80KB）+ `three.js`（729KB）的下载时间 ——
 * 这一块原来**只在点击那一刻**才开始取。剩下那 5 秒是 three 解析 + 着色器编译 + 场景搭建，
 * 预取救不了，但网络那 5 秒可以。
 *
 * 【为什么不是"进图就预取"】910KB 对没用 3D 的玩家是纯浪费，手机流量尤其。
 * 所以两条线：
 *   ① **意图**：鼠标悬停 / 键盘聚焦 / 手指按下 3D 按钮 → 立刻取（桌面悬停通常比点击早几百毫秒）；
 *   ② **背景**：地图挂上后空闲 6 秒再取一次 —— 那时玩家已经进游戏了，
 *      且**只在网络条件允许时**（见 `shouldPrefetch3D`）。
 *
 * 【为什么尊重 saveData / 2g / 3g】本作有相当一部分玩家在手机上用流量。
 * 「省流量」开关开着还偷偷下 910KB，比让他们多点一次 3D 更糟。
 */

interface ConnectionLike {
  saveData?: boolean
  effectiveType?: string
}

/**
 * 这一台设备/这一条网络，值不值得在后台预取 910KB？
 *
 * 判据（纯函数，单测直接喂各种 connection 对象）：
 *   · `saveData` 为真 → 不取（用户明确要求省流量）
 *   · `effectiveType` 是 slow-2g / 2g / 3g → 不取（宁可点下去等一下，也别偷偷吃流量）
 *   · 其余（4g / wifi / 拿不到 connection）→ 取
 *
 * 拿不到 `navigator.connection`（Safari、部分桌面浏览器）时返回 true：
 * 这些环境通常不是流量敏感场景，且没有别的信号可用。
 */
export function shouldPrefetch3D(conn?: ConnectionLike | null): boolean {
  if (!conn) return true
  if (conn.saveData) return false
  const t = conn.effectiveType ?? ''
  if (/(^|-)2g$/.test(t) || t === '3g') return false
  return true
}

let started = false

/**
 * 进 3D 才下的两张彩绘底图（与 Map3DView 的 `loadTexture` 同一路径）。
 *
 * 【为什么连贴图一起预取】2026-11-30 实测：点击后要下的 1164KB 里，
 * 这两张 PNG 占 777KB（慢 4G ≈ 3.9 秒）—— 比 three.js 本身还大。
 * 转 WebP 后只剩 95KB，但它们仍然是首帧前**唯一的网络等待**（约 1.0 秒）。
 * 悬停就先取，等于把这一秒挪到玩家决定之前。
 *
 * 【为什么不同时取 elev-map】它已经不阻塞首帧了（见 Map3DView 的
 * `reliefSeq`：地图先出来、山脊后贴上），而且它压缩后 126KB（原 385KB）也仍是
 * 两张彩绘底图的三倍多。悬停只是"可能要进"，不值得为它多下这么多；
 * 彩绘底图没有就画不出来，所以只取这两张。
 */
const HOVER_TEXTURES = ['data/painted-land.webp', 'data/painted-sea.webp'] as const

function prefetchTexture(name: string): void {
  if (typeof document === 'undefined') return
  const href = `${import.meta.env.BASE_URL}${name}`
  if (document.head.querySelector(`link[rel="prefetch"][href="${href}"]`)) return
  const link = document.createElement('link')
  link.rel = 'prefetch'
  link.as = 'image'
  link.href = href
  document.head.appendChild(link)
}

/** 立刻预取（幂等）。悬停/聚焦/触摸这些"意图信号"直接调它。 */
export function prefetch3D(): void {
  if (started) return
  if (typeof navigator === 'undefined') return
  const conn = (navigator as unknown as { connection?: ConnectionLike }).connection
  if (!shouldPrefetch3D(conn)) return
  started = true
  void import('@/components/map3d/Map3DView')
  for (const t of HOVER_TEXTURES) prefetchTexture(t)
}

/**
 * 地图挂上之后，隔一会儿在空闲时预取一次。
 *
 * 用 `setTimeout` 再套 `requestIdleCallback`：先等 6 秒（别和刚进图时的
 * 港口图/掮客卡抢带宽），再等主线程真空闲（three 解析要几百毫秒）。
 */
let scheduled = false

export function prefetch3DLater(delayMs = 6000): void {
  if (typeof window === 'undefined') return
  if (scheduled) return
  scheduled = true
  window.setTimeout(() => {
    const ric = (window as unknown as {
      requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number
    }).requestIdleCallback
    if (ric) ric(() => prefetch3D(), { timeout: 3000 })
    else prefetch3D()
  }, delayMs)
}

/** 测试用：把幂等开关复位（生产代码不会调） */
export function __reset3DPrefetch(): void { started = false; scheduled = false }
