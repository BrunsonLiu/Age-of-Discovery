import L from 'leaflet'
import type { PreparedFeature } from '@/utils/preparedGeoJson'

/**
 * 分块 canvas 图层引擎（第 42 轮从 `ShallowBands.tsx` 抽出，陆地 / 国界 / 岸浪共用）。
 *
 * 【为什么要抽出来】第 41 轮把浅滩 12 层 SVG 描边改成分块 canvas 后，z5 缩放从
 * 39.6fps → 51.9fps；但 z3/z4 缩放仍有 1~2 帧 150~250ms。逐 pane 隐藏归因确认
 * 剩下的长帧来自 overlay SVG 里的陆地（9 条合并 path、纸纹 pattern 填充 + 两档描边，
 * 41KB d）与 surf SVG 里的岸浪（9 条虚线 path，42KB d）：它们和其余矢量同住一棵 SVG，
 * 每次 zoomend 改 viewBox/d 都要**整层重光栅**，中途没法分摊。
 * 浏览器实测（`_landcost42.mjs`，1440×900 真 GPU，q=1）这些路径用 Canvas2D 一条条画：
 *   land 9 条合计 39~55ms（其中两条小岛档各 24~27ms —— 上千个碎环的 evenodd 填充，
 *     按「要素数上限 160」再切细后每块 6~9ms）；borders 3 条合计 0~2ms；surf 9 条 5~17ms。
 * 所以和浅滩一样搬进分块 canvas：缩放动画期间只拉伸旧位图；zoomend 后按帧分块画进
 * 备用画布，画完翻面。区别是陆地的海岸墨线（1.3px）要保清晰，用 **1:1 全分辨率**
 * （浅滩是低透明度晕带才用 0.5）。
 *
 * 【为什么不直接改 ShallowBands 让它也走这里】浅滩那一套已被 20 多条测试逐字锁住且
 * 实测通过；这里把同一份「视图框 / 投影 / 双缓冲 / 缩放动画变换」逻辑参数化，
 * 浅滩保持原样不动（两处公式必须一致：改了一处要同步另一处）。
 *
 * 【缩放动画为什么能只拉伸位图】同 Leaflet 矢量渲染器（Renderer._updateTransform）：
 * zoomanim 时把「旧视角」投到目标视角的 layer 坐标，给 `.leaflet-zoom-animated` 元素
 * 写 transform；CSS `transition: transform .25s`（leaflet.css）平滑过渡；画布带
 * `will-change:transform`，合成器直接拉伸位图、不按目标 scale 重新光栅。
 */

/** 画布四周多画的边距（占视口比例，每边）—— 与 Leaflet 矢量渲染器原来的 padding 一致 */
export const DEFAULT_PAD_RATIO = 0.2

export type ViewBox = {
  zoom: number
  center: L.LatLng
  /** 画布左上角在 layer 坐标里的位置 */
  left: number
  top: number
  /** 画布 CSS 尺寸 */
  w: number
  h: number
  pad: number
  /** 画布对应的 pixelOrigin（pixelOrigin 变了 layer 坐标的含义就变了，必须一起校验） */
  originX: number
  originY: number
}

export type CanvasShape = {
  pts: L.LatLng[]
  minLat: number
  maxLat: number
  minLng: number
  maxLng: number
  /** 多边形环（闭合，可填可描）/ 折线（不闭合，只描） */
  closed: boolean
}

function shapeOf(pts: L.LatLng[] | undefined, closed: boolean): CanvasShape | null {
  if (!pts || pts.length < 2) return null
  let minLat = Infinity
  let maxLat = -Infinity
  let minLng = Infinity
  let maxLng = -Infinity
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    if (p.lat < minLat) minLat = p.lat
    if (p.lat > maxLat) maxLat = p.lat
    if (p.lng < minLng) minLng = p.lng
    if (p.lng > maxLng) maxLng = p.lng
  }
  return { pts, minLat, maxLat, minLng, maxLng, closed }
}

/** 把一个 prepared Feature 摊平成环/线列表（Polygon/MultiPolygon 每环闭合；LineString/MultiLineString 不闭合） */
export function shapesOfFeature(item: PreparedFeature): CanvasShape[] {
  const out: CanvasShape[] = []
  const push = (pts: L.LatLng[] | undefined, closed: boolean) => {
    const s = shapeOf(pts, closed)
    if (s) out.push(s)
  }
  if (!item.kind || !item.latlngs) return out
  if (item.kind === 'poly') {
    if (item.multi) {
      for (const poly of item.latlngs as L.LatLng[][][]) for (const ring of poly) push(ring, true)
    } else {
      for (const ring of item.latlngs as L.LatLng[][]) push(ring, true)
    }
  } else if (item.multi) {
    for (const line of item.latlngs as L.LatLng[][]) push(line, false)
  } else {
    push(item.latlngs as L.LatLng[], false)
  }
  return out
}

export type ShapeChunk = {
  /** 样式分组键（由调用方解释：同一键的要素合并进同一块，如 land 的 major / small、borders 的 border） */
  key: string
  shapes: CanvasShape[]
  points: number
  items: number
}

/**
 * 按「样式分组键」把 prepared Feature 合并成多环块。
 *
 * 与 `PreparedGeoJSON.mergeByStyle` 同一套分块口径（同样式按点数 8000 分块、块的创建
 * 顺序 = 首次出现顺序），所以画笔的填充/描边次序与原来 SVG 里的 `<path>` DOM 次序一致
 * （尤其是 evenodd 填充的语义不会因合并而变）。
 * 另加 **要素数上限**：小岛档 1,200 多个碎环合在一块 path 里，q=1 下一次 evenodd 填充
 * 要 24~27ms（实测），按 160 个要素切开后每块 6~9ms，能摊进不同帧。
 */
export function chunkFeatures(
  data: PreparedFeature[],
  groupOf: (item: PreparedFeature) => string,
  maxPoints: number,
  maxItems: number,
): ShapeChunk[] {
  const chunks: ShapeChunk[] = []
  const open = new Map<string, ShapeChunk>()
  for (const item of data) {
    if (!item.kind || item.points === 0) continue
    const key = groupOf(item)
    let cur = open.get(key)
    if (!cur || cur.points + item.points > maxPoints || cur.items >= maxItems) {
      cur = { key, shapes: [], points: 0, items: 0 }
      open.set(key, cur)
      chunks.push(cur)
    }
    cur.items++
    cur.points += item.points
    for (const s of shapesOfFeature(item)) cur.shapes.push(s)
  }
  return chunks
}

export type ProjectedChunks = {
  /** 与 chunks 同序；该块在本视图里一个环都看不到时为 null（跳过这帧步骤） */
  paths: (Path2D | null)[]
  /** 落在画布内（含 cullMargin）的顶点数 —— 分块档位按它选 */
  insidePts: number
  /** 通过 bbox 预筛的环的顶点总数（诊断用） */
  visiblePts: number
}

/** 把各块的环投到当前视图框的 layer 坐标里（EPSG:3857 内联公式，与 map.project 同口径） */
export function projectChunks(
  box: ViewBox,
  map: L.Map,
  chunks: ShapeChunk[],
  cullMargin: number,
): ProjectedChunks {
  // 画布外扩 cullMargin 像素换算成经纬度包围盒，整环在盒外的直接跳过（连投影都不算）
  const nw = map.layerPointToLatLng(L.point(box.left - cullMargin, box.top - cullMargin))
  const se = map.layerPointToLatLng(L.point(box.left + box.w + cullMargin, box.top + box.h + cullMargin))
  const north = Math.max(nw.lat, se.lat)
  const south = Math.min(nw.lat, se.lat)
  const west = Math.min(nw.lng, se.lng)
  const east = Math.max(nw.lng, se.lng)

  const world = 256 * Math.pow(2, box.zoom)
  const ox = box.originX
  const oy = box.originY
  const kx = world / 360
  const x0 = box.left - cullMargin
  const y0 = box.top - cullMargin
  const x1 = box.left + box.w + cullMargin
  const y1 = box.top + box.h + cullMargin
  let insidePts = 0
  let visiblePts = 0
  const paths: (Path2D | null)[] = new Array<Path2D | null>(chunks.length)
  for (let c = 0; c < chunks.length; c++) {
    const shapes = chunks[c].shapes
    let path: Path2D | null = null
    for (const r of shapes) {
      if (r.maxLng < west || r.minLng > east || r.maxLat < south || r.minLat > north) continue
      if (!path) path = new Path2D()
      const pts = r.pts
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i]
        const lat = p.lat > 85.0511287798 ? 85.0511287798 : p.lat < -85.0511287798 ? -85.0511287798 : p.lat
        const s = Math.sin(lat * (Math.PI / 180))
        const x = (p.lng + 180) * kx - ox
        const y = (0.5 - Math.log((1 + s) / (1 - s)) * (1 / (4 * Math.PI))) * world - oy
        if (i === 0) path.moveTo(x, y)
        else path.lineTo(x, y)
        if (x >= x0 && x <= x1 && y >= y0 && y <= y1) insidePts++
      }
      if (r.closed) path.closePath()
      visiblePts += pts.length
    }
    paths[c] = path
  }
  return { paths, insidePts, visiblePts }
}

export type ChunkStep = (ctx: CanvasRenderingContext2D) => void

export type ChunkBuild = {
  steps: ChunkStep[]
  insidePts: number
  visiblePts: number
}

export type ChunkLayerOptions = {
  /** 类名/dataset 前缀：canvas 带 `${name}-canvas`，dataset 写 `${name}Pts` / `${name}In` / `${name}Steps` */
  name: string
  /** 'overlay' = 用 Leaflet 自带的 overlayPane 并插在 SVG 之下；其余 = 自建同名 pane */
  pane: string
  /** 自建 pane 的 z-index（必须整数；'overlay' 不用） */
  zIndex?: string
  /** 位图分辨率相对 CSS 像素的比例（陆地/岸浪 = 1 保墨线清晰；浅滩 0.5） */
  resQ: number
  padRatio?: number
  build: (box: ViewBox) => ChunkBuild
}

/**
 * 共享帧预算调度器（第 44 轮）：陆地 / 国界 / 岸浪 / 浅滩四块画布**共用一个 rAF 泵**。
 *
 * 【为什么】第 43 轮后 z3 setZoom(4) 的帧时间线（`_zm42.mjs`，1440×900 真 GPU）：
 * zoomend@283 / moveend@293，之后帧间隔 17 / 33 / 33 / 50 / 67 / 50 / 34ms ——
 * 每块画布各自 `requestAnimationFrame(pump)`，同一帧里 land 2 块 + surf 3 块 +
 * shallow 2 层叠在一起画，单帧 JS 30~50ms（合成器还要上传新位图）。三层的
 * 「每帧几块」分档各自算各自的，加起来照样爆一帧。
 * 改成：每个任务每次只做**一个最小单位**（一个分块 / 一层描边），调度器在一帧里
 * 从上次停下的位置轮转，累计真实耗时到 `FRAME_BUDGET_MS` 就收手，余下的留给下一帧
 * （rAF 由合成器按 16.7ms 节拍叫醒）。总工作量不变、翻面晚几帧，但再也没有
 * 「三层挤在一帧」的长帧；轮转游标保证不会总是同一层先吃预算。
 * 第 42 轮那套「每帧 N 块」的 perFrame 分档（landPerFrame / surfPerFrame /
 * pickPerFrame）随之删除 —— 由预算取代。
 *
 * 【为什么每步之后要 flush】Canvas2D 的 fill/stroke 在 Chromium 里只是把命令录进
 * display list —— 实测（`_flush44.mjs`）3000 点 6px 描边 `stroke()` 本身 0.0~0.1ms，
 * 真正光栅发生在 `getImageData` 强制提交时（2.5~7ms）或帧末合成时。不 flush 的话
 * 按 performance.now() 量到的预算永远「没超」，一帧就会把 40 个单位全录完，
 * 光栅成本照样堆在同一帧的合成里（首版实测 z3 出现一帧 167ms）。
 * 所以每个单位画完用 `flush()`（1×1 getImageData）把本步光栅成本落袋再量预算。
 *
 * 【为什么是 4ms 而不是 8~10ms】预算只在「下一步」开始前检查，是软上限：
 * 若前面几步都很小（陆地/岸浪多数块 0.1~1ms），最后再塞进一个 8~15ms 的大块
 * （实测最大的一块陆地 evenodd 填充+描边 8~15ms、一层浅滩 4~7ms），单帧 JS
 * 会叠到 20ms+（实测 8ms 预算时 z3 出现 50/67/67 三个长帧；4ms 时降到 2 个）。
 * 取 4ms：一个 5~6ms 的浅滩层做过之后本帧就停；小的陆/浪块能顺手捎带几步。
 */
export const FRAME_BUDGET_MS = 4

type FrameEntry = {
  /** 做最小一单位（一块 / 一层）；还有后续返回 true，做完返回 false（随后调 done 翻面） */
  step: () => boolean
  /** 把这一步真正提交光栅（ctx.getImageData(0,0,1,1)），让随后的耗时判断包含光栅成本 */
  flush: () => void
  done: () => void
}

const frameQueue: FrameEntry[] = []
let frameRaf: number | null = null
let frameCursor = 0

function frameTick() {
  frameRaf = null
  if (frameQueue.length === 0) return
  const t0 = performance.now()
  let first = true
  while (frameQueue.length > 0) {
    // 每帧至少做一单位（哪怕它本身就超预算）；之后量预算，超了就让出这一帧
    if (!first && performance.now() - t0 >= FRAME_BUDGET_MS) break
    first = false
    const idx = frameCursor % frameQueue.length
    const ent = frameQueue[idx]
    const more = ent.step()
    // 把这一单位真正提交光栅后再量预算（Canvas2D 的 stroke/fill 只是录命令，见文件头）
    ent.flush()
    if (more) {
      frameCursor = (idx + 1) % frameQueue.length
    } else {
      frameQueue.splice(idx, 1)
      if (frameCursor >= frameQueue.length) frameCursor = 0
      ent.done()
    }
  }
  if (frameQueue.length > 0) frameRaf = requestAnimationFrame(frameTick)
}

/** 把一个分块绘制任务挂进共享帧预算队列；返回取消函数（取消后不调 done，旧画面留在屏上） */
export function enqueueFrameTask(step: () => boolean, flush: () => void, done: () => void): () => void {
  const entry: FrameEntry = { step, flush, done }
  frameQueue.push(entry)
  if (frameRaf == null) frameRaf = requestAnimationFrame(frameTick)
  return () => {
    const i = frameQueue.indexOf(entry)
    if (i >= 0) frameQueue.splice(i, 1)
    // 队列空了就把 rAF 也撤掉：否则它还会在下一帧空跑；更糟的是连续平移时
    // 每帧 movestart 取消旧任务、moveend 又挂新任务，残留的 rAF 会在同一帧
    // 立刻执行刚挂上的任务（白白投影/光栅一个马上又要被取消的视图）
    if (frameQueue.length === 0 && frameRaf != null) {
      cancelAnimationFrame(frameRaf)
      frameRaf = null
    }
  }
}

export type ChunkLayerHandle = {
  /** 视角不变、样式/数据变了：用当前视图重画（旧画面留在屏上直到新画面就绪） */
  redraw(): void
  destroy(): void
}

type Shown = {
  canvas: HTMLCanvasElement
  box: ViewBox
  /** 当前是否处于「缩放动画的 transform 放大」状态 */
  transformed: boolean
}

type Job = {
  canvas: HTMLCanvasElement
  box: ViewBox
  steps: ChunkStep[]
  ctx: CanvasRenderingContext2D
  index: number
  /** 取消本任务（从共享帧队列里摘掉）；翻面前/新任务前调用 */
  cancel: () => void
}

const NOOP_HANDLE: ChunkLayerHandle = {
  redraw() { /* 地图/图层不在了 */ },
  destroy() { /* 无需清理 */ },
}

/**
 * 在 map 上挂一个分块 canvas 图层，返回 `{ redraw, destroy }`。
 * 必须在地图已初始化后调用（组件 useEffect 里）。
 */
export function createChunkedLayer(map: L.Map, opts: ChunkLayerOptions): ChunkLayerHandle {
  const padRatio = opts.padRatio ?? DEFAULT_PAD_RATIO
  const resQ = opts.resQ
  const name = opts.name
  const underSvg = opts.pane === 'overlay'

  let pane: HTMLElement | undefined
  if (underSvg) {
    // 注意：Leaflet 自带 overlay  pane 的注册名是 'overlayPane'（getPane('overlay') 返回
    // undefined —— 第 42 轮首跑就栽在这里，图层静默成了 NOOP、overlay 里始终没有陆地 canvas）
    pane = (map as unknown as { getPane(name: string): HTMLElement | undefined }).getPane('overlayPane')
  } else {
    pane = map.getPane(opts.pane)
    if (!pane) {
      pane = map.createPane(opts.pane)
      if (opts.zIndex) pane.style.zIndex = opts.zIndex
      // 纯装饰层不接指针事件，否则会挡住「点海面出航」
      pane.style.pointerEvents = 'none'
    }
  }
  if (!pane) return NOOP_HANDLE

  const makeCanvas = () => {
    const cv = document.createElement('canvas')
    // 让 Leaflet 的 `.leaflet-zoom-anim .leaflet-zoom-animated` 过渡规则接管缩放动画
    cv.className = `leaflet-zoom-animated ${name}-canvas`
    // will-change:transform：缩放动画期间让合成器直接拉伸位图，不按目标 scale 重新光栅化
    cv.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;display:none;will-change:transform;'
    cv.setAttribute('aria-hidden', 'true')
    if (underSvg) pane!.insertBefore(cv, pane!.firstChild)
    else pane!.appendChild(cv)
    return cv
  }
  const cvA = makeCanvas()
  const cvB = makeCanvas()

  let front: Shown | null = null
  let job: Job | null = null

  const viewBox = (): ViewBox | null => {
    const size = map.getSize()
    if (size.x === 0 || size.y === 0) return null
    const origin = map.getPixelOrigin()
    if (!origin) return null
    const min = map.containerPointToLayerPoint(size.multiplyBy(-padRatio)).round()
    return {
      zoom: map.getZoom(),
      center: map.getCenter(),
      left: min.x,
      top: min.y,
      w: Math.round(size.x * (1 + padRatio * 2)),
      h: Math.round(size.y * (1 + padRatio * 2)),
      pad: padRatio,
      originX: origin.x,
      originY: origin.y,
    }
  }

  const finish = () => {
    const j = job
    if (!j) return
    job = null
    const old = front
    j.canvas.style.display = ''
    j.canvas.style.visibility = ''
    j.canvas.dataset.ready = '1'
    front = { canvas: j.canvas, box: j.box, transformed: false }
    if (old && old.canvas !== j.canvas) {
      old.canvas.style.display = 'none'
      old.canvas.style.visibility = ''
    }
  }

  const cancelJob = () => {
    if (!job) return
    job.cancel()
    job.canvas.style.display = 'none'
    delete job.canvas.dataset.ready
    job = null
  }

  const startJob = (box: ViewBox) => {
    cancelJob()
    const canvas = front ? (front.canvas === cvA ? cvB : cvA) : cvA
    const { steps, insidePts, visiblePts } = opts.build(box)
    const bw = Math.max(1, Math.round(box.w * resQ))
    const bh = Math.max(1, Math.round(box.h * resQ))
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw
      canvas.height = bh
    }
    canvas.style.width = `${box.w}px`
    canvas.style.height = `${box.h}px`
    L.DomUtil.setTransform(canvas, L.point(box.left, box.top), 1)
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, bw, bh)
    ctx.setTransform(resQ, 0, 0, resQ, -box.left * resQ, -box.top * resQ)
    delete canvas.dataset.ready
    canvas.dataset[`${name}Pts`] = String(visiblePts)
    canvas.dataset[`${name}In`] = String(insidePts)
    // 总块数（诊断用；实际每帧画几块由共享帧预算调度器决定，不是 fixed 档位）
    canvas.dataset[`${name}Steps`] = String(steps.length)

    // 镜头是「跳」过来的（setView/setZoom 无动画，或初始装图）：旧画面位置对不上，先藏起来等新画面翻上来；
    // 平移越界（同 zoom/origin）旧画面仍然正确，保留着；缩放动画刚结束时旧画面带着动画的 transform，也保留
    if (front && !front.transformed
      && (front.box.zoom !== box.zoom || front.box.originX !== box.originX || front.box.originY !== box.originY)) {
      front.canvas.style.visibility = 'hidden'
    }

    const cur: Job = { canvas, box, steps, ctx, index: 0, cancel: () => { /* 入队后替换 */ } }
    job = cur
    if (steps.length === 0) {
      // 这一视图里没有任何几何（例如太平洋正中）：直接翻成一张空画布
      finish()
      return
    }
    // 一帧一步（只画一块），三层共用预算轮转；全部画完由调度器调 finish 翻面
    cur.cancel = enqueueFrameTask(() => {
      const i = cur.index
      cur.index = i + 1
      steps[i](ctx)
      return cur.index < steps.length
    }, () => { ctx.getImageData(0, 0, 1, 1) }, () => {
      if (job === cur) finish()
    })
  }

  const sameBox = (a: ViewBox, b: ViewBox) => a.zoom === b.zoom && a.left === b.left && a.top === b.top
    && a.w === b.w && a.h === b.h && a.originX === b.originX && a.originY === b.originY

  const ensure = () => {
    const box = viewBox()
    if (!box) return
    if (job) {
      if (sameBox(job.box, box)) return
    } else if (front && sameBox(front.box, box)) {
      return
    } else if (front && front.box.zoom === box.zoom && front.box.originX === box.originX && front.box.originY === box.originY) {
      // 同 zoom 同原点：视口还在上一块画布的边距里 → 纯平移，一帧都不画
      const size = map.getSize()
      const tl = map.containerPointToLayerPoint(L.point(0, 0))
      if (tl.x >= front.box.left && tl.y >= front.box.top
        && tl.x + size.x <= front.box.left + front.box.w && tl.y + size.y <= front.box.top + front.box.h) return
    }
    startJob(box)
  }

  /*
   * 缩放动画期间与 Leaflet 矢量渲染器（Renderer._updateTransform）同一套变换：
   * 把「画布对应的旧视角（box.center / box.zoom）」投到目标视角的 layer 坐标，
   * 再用 CSS transition（.leaflet-zoom-anim .leaflet-zoom-animated）平滑过渡。
   */
  const onAnimZoom = (e: L.ZoomAnimEvent) => {
    const f = front
    if (!f) return
    if (f.canvas.style.visibility === 'hidden') f.canvas.style.visibility = ''
    const scale = map.getZoomScale(e.zoom, f.box.zoom)
    const viewHalf = map.getSize().multiplyBy(0.5 + f.box.pad)
    const currentCenterPoint = map.project(f.box.center, e.zoom)
    const newOrigin = (map as unknown as {
      _getNewPixelOrigin(center: L.LatLng, zoom: number): L.Point
    })._getNewPixelOrigin(e.center, e.zoom)
    const topLeftOffset = viewHalf.multiplyBy(-scale).add(currentCenterPoint).subtract(newOrigin)
    L.DomUtil.setTransform(f.canvas, topLeftOffset, scale)
    f.transformed = true
  }

  const onZoomStart = () => { cancelJob() }
  const onMoveStart = () => { cancelJob() }
  const onMoveEnd = () => { ensure() }
  const onResize = () => { cancelJob(); ensure() }

  const redraw = () => {
    const box = viewBox()
    if (!box) return
    startJob(box)
  }

  ensure()
  map.on('zoomanim', onAnimZoom)
  map.on('zoomstart', onZoomStart)
  map.on('movestart', onMoveStart)
  map.on('moveend', onMoveEnd)
  map.on('resize', onResize)

  return {
    redraw,
    destroy() {
      cancelJob()
      map.off('zoomanim', onAnimZoom)
      map.off('zoomstart', onZoomStart)
      map.off('movestart', onMoveStart)
      map.off('moveend', onMoveEnd)
      map.off('resize', onResize)
      cvA.remove()
      cvB.remove()
    },
  }
}
