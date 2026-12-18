import { mercNorm } from './mapProjection'

/**
 * 高程采样器：给一个经纬度，返回归一到 0~1 的相对高度。
 *
 * 数据来自 `public/data/elev-map.webp`（2048×1024，Web Mercator）。
 * 这张图之前一直躺在 public/data 里没人引用——它本来是给 3D 用的备用素材。
 *
 * 【为什么是 Mercator 而不是等经纬度】
 * 把 land.geojson 按两种投影分别栅格化，再量"陆地点下的平均高程 vs 海点下的"：
 *   Mercator   陆地 44.5 / 海 0.8   （差 43.7）
 *   等经纬度   陆地 28.3 / 海 12.2  （差 16.1）
 * 所以这张图是 Web Mercator，纵向必须用 mercNorm(lat)，否则整张图的纬度会错开
 * ——而"大致看着还行"正是这类错误最难发现的地方。
 */
export type ElevationSampler = (lat: number, lng: number) => number

/** 采样不到（图片还没加载好）时返回 -1，调用方据此退回旧行为 */
export const NO_ELEVATION = -1

/**
 * 把高程图读进 canvas，返回采样器。
 *
 * 只读一次、常驻内存：2048×1024 的 ImageData 是 8MB，换来的是上万个符号生成时
 * 不用反复解码。加载失败返回 null（调用方退回"不看高程"的旧行为，不能让地图空白）。
 */
/**
 * 已加载过的采样器（按 url 缓存 Promise）。
 *
 * 【为什么必须缓存】2D 的 TerrainDecor 与 2.5D 的地形符号都要用它。
 * 不缓存就是**解码两次 2048×1024 的 PNG、常驻两份 8MB ImageData**，
 * 而且两次解码都在主线程上（`getImageData` + 逐点采样），
 * 切视图时会各卡一下。缓存的是 Promise 而不是结果：
 * 两个视图几乎同时请求，只有这样才能合并成一次加载。
 */
const samplerCache = new Map<string, Promise<ElevationSampler | null>>()

export function loadElevationSampler(url: string): Promise<ElevationSampler | null> {
  const hit = samplerCache.get(url)
  if (hit) return hit
  const p = loadElevationSamplerUncached(url)
  samplerCache.set(url, p)
  // 失败不缓存：网络一时抽风之后再想加载还有机会（缓存了 null 就永远没有高程）
  p.then((fn) => { if (!fn) samplerCache.delete(url) })
  return p
}

/**
 * 让出到**空闲且已绘制之后**再继续。
 *
 * 高程图的同步尾巴（2048×1024 的 drawImage + getImageData 8MB）实测 32ms
 * （第 25 轮冷启动剖析 `loadElevationSamplerUncached` 自耗时）—— `img.decode()`
 * 的 promise 一 resolve 它就插进当时正在跑哪一帧就在哪一帧。
 * 它是装饰层（地形符号）的输入，不是首帧可见的条件：先 rIC 等到空闲，再退一个宏任务
 * 确保浏览器的渲染步骤已经跑完，才做这段同步读图。没有 rIC 的环境退回 setTimeout。
 */
function waitForIdle(): Promise<void> {
  return new Promise((resolve) => {
    const w = window as unknown as {
      requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number
    }
    if (typeof w.requestIdleCallback === 'function') {
      w.requestIdleCallback(() => window.setTimeout(resolve, 0), { timeout: 600 })
    } else {
      window.setTimeout(resolve, 0)
    }
  })
}

/**
 * 读回高程图的每条带高度（行数）。
 *
 * 【第 29 轮：8MB 一次性回读会单独顶出一个 56~64ms 的长任务】
 * 长任务 × CPU 采样对齐（`.workbuddy/_lt29.mjs`，200µs 采样）实测：
 *   · 桌面 1440×900 不限速：长任务 @1102ms / 56ms，其中 `loadElevationSamplerUncached`
 *     自耗时 27.3ms（其余是 drawImage/渲染，被记在 program 里）；
 *   · 4G 390×844：长任务 @1365ms / 64ms，其中同一函数 17.8ms。
 * 也就是说这张 2048×1024 的图 `drawImage` + `getImageData` 全量（8MB）是一整块同步工作。
 * 它只是装饰层（山/树撒点）的输入，玩家此刻正在看地图 —— 没有任何理由把这一整块
 * 塞进一个任务里。按 128 行（1MB）一条带读回、条间让一个宏任务后：
 * 单块从 ~27ms 降到 ~3ms，总耗时不变（只是多了几次事件循环往返），
 * 像素与一次性读完**逐字节相同**（同一 canvas 同一 getImageData 行区间，按原偏移拷回）。
 * 条间用 `setTimeout(0)` 而不是 rIC：rIC 在忙时要等空闲（最多 600ms 兜底），
 * 9 条带会被拖到数秒后才跑完；宏任务让出足以让浏览器插入渲染/输入。
 */
const STRIP_ROWS = 128
function yieldMacrotask(): Promise<void> {
  return new Promise((resolve) => { window.setTimeout(resolve, 0) })
}

async function loadElevationSamplerUncached(url: string): Promise<ElevationSampler | null> {
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const W = img.naturalWidth
    const H = img.naturalHeight
    if (!W || !H) return null
    await waitForIdle()
    const canvas = document.createElement('canvas')
    canvas.width = W
    canvas.height = H
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(img, 0, 0)
    // drawImage 自己也单独让出一次：它和第一条带的回读不挤在同一个任务里
    await yieldMacrotask()
    /*
     * 逐条带回读再拼回一整块（第 29 轮，见 STRIP_ROWS 注释）。
     * `data[y0*W*4 ...]` 与 `getImageData(0,0,W,H).data` 的对应区间逐字节相同，
     * 下面的 `at`/采样器完全不用改。最后一条读完不再让出，省一次宏任务往返。
     */
    const data = new Uint8ClampedArray(W * H * 4)
    for (let y0 = 0; y0 < H; y0 += STRIP_ROWS) {
      const rows = Math.min(STRIP_ROWS, H - y0)
      const strip = ctx.getImageData(0, y0, W, rows).data
      data.set(strip, y0 * W * 4)
      if (y0 + rows < H) await yieldMacrotask()
    }

    const at = (x: number, y: number) => {
      const i = (y * W + x) * 4
      return (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255
    }

    /*
     * 取格内**最大值**，不是格心单点。
     *
     * 【为什么】地形符号的网格是 1.1°，而这张图一个 texel 只有 0.176°。
     * 山脉是**细长的一条脊**，格心那一点绝大多数时候落在山谷——实测按单点采样时，
     * 法国全境 0.039、阿尔卑斯一带 0.28 都算"低"，整个欧洲一个山峰符号都没有，
     * 而喜马拉雅 0.66。取 ±3 texel（±0.5°）邻域的最大值之后，山脊只要擦过这一格
     * 就算数：阿尔卑斯 0.28 / 安第斯 0.57 / 喜马拉雅 0.66，撒哈拉腹地 0.157。
     */
    const R = 3
    return (lat: number, lng: number) => {
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return NO_ELEVATION
      const x = Math.round(((lng + 180) / 360) * (W - 1))
      const y = Math.round(mercNorm(lat) * (H - 1))
      if (x < 0 || x >= W || y < 0 || y >= H) return NO_ELEVATION
      let max = 0
      for (let dy = -R; dy <= R; dy++) {
        const yy = Math.min(H - 1, Math.max(0, y + dy))
        for (let dx = -R; dx <= R; dx++) {
          const xx = Math.min(W - 1, Math.max(0, x + dx))
          const v = at(xx, yy)
          if (v > max) max = v
        }
      }
      return max
    }
  } catch {
    return null
  }
}
