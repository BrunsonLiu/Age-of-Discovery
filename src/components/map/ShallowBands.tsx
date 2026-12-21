import { useEffect } from 'react'
import { useMap } from 'react-leaflet'
import L from 'leaflet'
import type { PreparedFeature } from '@/utils/preparedGeoJson'

/**
 * 浅滩光晕（12 层由粗到细、极低透明度的海岸描边）—— 整层一块 canvas。
 *
 * 【为什么从 12 个 SVG 图层改成一块 canvas（第 41 轮，真 GPU 1440×900 剖析版实测）】
 * 第 40 轮把地形装饰层改成 canvas 后，平移已到 52~59fps；但缩放动画仍有长帧：
 *   z5 setZoom(6)：zoom 动画 250ms 跑完（zoomstart@17 → zoomend@287）之后，
 *     还有 67~100ms 的单帧（#3@133 / #4@199 / #12@416 / #13@483）；
 *   z3 setZoom(4)：动画结束后挂 250~430ms 的大帧（gap 267 / 217 / 234）。
 * CDP trace 显示这些长帧全在 GPU 光栅线程（RendererRasterWorker →
 * RasterDecoderImpl::DoRasterCHROMIUM 195 / 135 / 56ms），不是 JS。
 * 逐 pane 隐藏做对照：只藏 coastal（浅滩）z5 就从 max 83~150 → 17~33、z3 从
 * 217~267 → 117~134；藏其余任何单个装饰 pane 都几乎无变化。原因是这 12 层
 * 宽描边（76px 递减到 4px、round join）在 SVG 里每次投影/缩放改变都要整层重光栅，
 * 而同一个 SVG 图层的光栅是原子的 —— 中途没法分摊。
 *
 * 【为什么「只在缩放动画期间 display:none、结束再显示」没用】
 * 实测（zoomHide* 变体）：z5 max 仍是 83~84、z3 217~334。长帧只是从动画期间
 * 挪到了 zoomend 后重新显示的那一帧，总账没少。
 *
 * 【canvas 方案做对了什么】
 *  ① 缩放动画期间：Leaflet 用 CSS transform + transition 缩放 `.leaflet-zoom-animated`
 *     元素；canvas 是位图，合成器只把旧位图拉伸（与 SVG 缩放动画里旧投影被拉伸
 *     是同一视觉语义），**不重跑描边**；
 *  ② zoomend 之后：新的 12 层描边按帧分块画进备用 canvas（每帧 2~12 层，见
 *     `pickPerFrame`），画完两帧间「翻面」，旧画面一直留在屏上直到新画面就绪；
 *  ③ 纯平移：canvas 是 coastal pane 的子元素，随 mapPane 一起被 CSS transform 平移，
 *     视口还在画布边距（±20%）内就一帧都不画；超出时也在 moveend 后分块补画。
 * 实测（画布按 1440×900 视口 + 20% 边距，半分辨率，z3 全世界 12 层都落在视口内）：
 *   · 整块 SVG 光栅 217~267ms 一帧；
 *   · canvas 一次画 12 层：100~117ms 一帧（round join）；
 *   · 分块每帧 2 层（round join + butt cap）：每一帧 17ms，6 帧画完；
 *   · 每帧 3 层（bevel join）：17ms，但 bevel 会改岸角形状，不做 —— 视觉要和
 *     原来的 `lineJoin: 'round'` 一致（环是闭合的，`lineCap` 本来就画不到，取 butt）。
 * 描边能成立的前提没变：描边居中画，内侧一半被 overlay-pane（z=400）上的陆地
 * 填充盖住，只留海岸外侧；所以 coastal pane 的 z 仍是 398（低于陆地 400、岸浪 399）。
 */

export const COASTAL_PANE = 'coastal'

/*
 * 12 层的透明度与线宽（由外到内）—— 数值与原因见原 MapView 注释：
 * 12 层把台阶摊到 ~2 个亮度级差，肉眼连成一片连续的水深过渡；
 * 0.045 起步缓慢抬到 0.058（外圈面积最大最容易被看成"描边"所以最淡）。
 */
const SHALLOW_OPACITY = [0.045, 0.046, 0.047, 0.048, 0.049, 0.050, 0.051, 0.052, 0.053, 0.055, 0.056, 0.058]
const SHALLOW_WIDTHS = [76, 64, 54, 45, 37, 30, 24, 19, 14, 10, 7, 4]
const SHALLOW_COLOR = '#7fa3bd'

/** 画布四周多画的边距（占视口比例，每边）—— 与 Leaflet 矢量渲染器原来的 padding 一致 */
const PAD_RATIO = 0.2
/** 位图分辨率相对 CSS 像素的比例（半分辨率：浅滩是低透明度渐变带，双线性放大后肉眼无差） */
const RES_Q = 0.5
/** 裁剪余量（px）：最粗描边半宽 38 + 圆角余量 */
const CULL_MARGIN = 48

type ShallowRing = {
  pts: L.LatLng[]
  minLat: number
  maxLat: number
  minLng: number
  maxLng: number
}

/** 把 preparedMajorLand（Polygon / MultiPolygon）摊平成环列表 + 每环经纬度包围盒（只算一次） */
function collectRings(data: PreparedFeature[]): ShallowRing[] {
  const out: ShallowRing[] = []
  const push = (pts: L.LatLng[] | undefined) => {
    if (!pts || pts.length < 2) return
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
    out.push({ pts, minLat, maxLat, minLng, maxLng })
  }
  for (const item of data) {
    if (item.kind !== 'poly' || !item.latlngs) continue
    if (item.multi) {
      for (const poly of item.latlngs as L.LatLng[][][]) for (const ring of poly) push(ring)
    } else {
      for (const ring of item.latlngs as L.LatLng[][]) push(ring)
    }
  }
  return out
}

/**
 * 每帧画几层：按「落在画布内（视口±48px）的顶点数」分档。
 * 实测（真 GPU / 1440×900 / 半分辨率 canvas 一次 stroke 调用）：
 *   可见 3.1 万点（z3 全世界在视口里）：一次画 12 层 100~117ms；每帧 2 层 → 每帧 17ms；
 *   可见点少（z5+ 只看到局部海岸）：12 层一次画完也只要 17ms（见 z5 实测）。
 * 为什么用 insidePts 而不是 bbox 预筛后的 visiblePts：后者把「整环落在画布内、
 * 但环上点在画布外」的大陆也算进来（z5 新视角 visiblePts 20180、insidePts 只有 971），
 * 会把「只要 1 帧」的局部视角拖成 6 帧（实测 z5 zoomend 后补画期间仍有 50~67ms 帧）。
 * 真正送进光栅的只有画布内的点，所以档位按它走，而不是写死 zoom。
 */
function pickPerFrame(insidePts: number): number {
  if (insidePts > 12000) return 2
  if (insidePts > 5000) return 4
  if (insidePts > 1500) return 6
  return 12
}

type ViewBox = {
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

type Shown = {
  canvas: HTMLCanvasElement
  box: ViewBox
  /** 当前是否处于「缩放动画的 transform 放大」状态（zoomend 后旧画面先保持这个状态直到新画面翻上来） */
  transformed: boolean
}

type Job = {
  canvas: HTMLCanvasElement
  box: ViewBox
  path: Path2D
  visiblePts: number
  layer: number
  perFrame: number
  raf: number | null
}

export function ShallowBands({ data }: { data: PreparedFeature[] }) {
  const map = useMap()

  useEffect(() => {
    if (!map.getPane(COASTAL_PANE)) {
      const pane = map.createPane(COASTAL_PANE)
      pane.style.zIndex = '398'
      // 纯装饰层不接指针事件，否则会挡住"点海面出航"
      pane.style.pointerEvents = 'none'
    }
    const pane = map.getPane(COASTAL_PANE)
    if (!pane) return
    const rings = collectRings(data)
    if (!rings.length) return

    const makeCanvas = () => {
      const cv = document.createElement('canvas')
      // 让 Leaflet 的 `.leaflet-zoom-anim .leaflet-zoom-animated` 过渡规则接管缩放动画
      cv.className = 'leaflet-zoom-animated'
      // will-change:transform：告诉合成器「这层会被变换」，缩放动画期间直接拉伸位图，
      // 不按目标 scale 重新光栅化整块画布（没有它时，缩放动画那 250ms 里 canvas
      // 会在每帧/结束时按 2× 重新光栅，z5 实测 33~67ms、z3 仍出现 100~200ms 长帧）
      cv.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;display:none;will-change:transform;'
      cv.setAttribute('aria-hidden', 'true')
      pane.appendChild(cv)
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
      const min = map.containerPointToLayerPoint(size.multiplyBy(-PAD_RATIO)).round()
      return {
        zoom: map.getZoom(),
        center: map.getCenter(),
        left: min.x,
        top: min.y,
        w: Math.round(size.x * (1 + PAD_RATIO * 2)),
        h: Math.round(size.y * (1 + PAD_RATIO * 2)),
        pad: PAD_RATIO,
        originX: origin.x,
        originY: origin.y,
      }
    }

    const buildPath = (box: ViewBox): { path: Path2D; visiblePts: number; insidePts: number } => {
      const path = new Path2D()
      // 视口外扩 CULL_MARGIN 像素换算成经纬度包围盒，整环在盒外的直接跳过（连投影都不算）
      const nw = map.layerPointToLatLng(L.point(box.left - CULL_MARGIN, box.top - CULL_MARGIN))
      const se = map.layerPointToLatLng(L.point(box.left + box.w + CULL_MARGIN, box.top + box.h + CULL_MARGIN))
      const north = Math.max(nw.lat, se.lat)
      const south = Math.min(nw.lat, se.lat)
      const west = Math.min(nw.lng, se.lng)
      const east = Math.max(nw.lng, se.lng)

      // 与 map.project(latlng, zoom)（EPSG:3857）同一公式，内联省掉每个点一个 L.Point 分配与 _round
      const world = 256 * Math.pow(2, box.zoom)
      const ox = box.originX
      const oy = box.originY
      const kx = world / 360
      let visiblePts = 0
      let insidePts = 0
      const x0 = box.left - CULL_MARGIN
      const y0 = box.top - CULL_MARGIN
      const x1 = box.left + box.w + CULL_MARGIN
      const y1 = box.top + box.h + CULL_MARGIN
      for (const r of rings) {
        if (r.maxLng < west || r.minLng > east || r.maxLat < south || r.minLat > north) continue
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
        path.closePath()
        visiblePts += pts.length
      }
      return { path, visiblePts, insidePts }
    }

    const strokeLayer = (ctx: CanvasRenderingContext2D, path: Path2D, i: number) => {
      ctx.lineWidth = SHALLOW_WIDTHS[i]
      ctx.strokeStyle = SHALLOW_COLOR
      ctx.globalAlpha = SHALLOW_OPACITY[i]
      ctx.stroke(path)
    }

    const finish = () => {
      const j = job
      if (!j) return
      job = null
      const old = front
      j.canvas.style.display = ''
      j.canvas.style.visibility = ''
      front = { canvas: j.canvas, box: j.box, transformed: false }
      if (old && old.canvas !== j.canvas) {
        old.canvas.style.display = 'none'
        old.canvas.style.visibility = ''
      }
    }

    const pump = () => {
      const j = job
      if (!j) return
      j.raf = null
      const ctx = j.canvas.getContext('2d')
      if (!ctx) { job = null; return }
      const end = Math.min(SHALLOW_WIDTHS.length, j.layer + j.perFrame)
      for (; j.layer < end; j.layer++) strokeLayer(ctx, j.path, j.layer)
      if (j.layer < SHALLOW_WIDTHS.length) {
        j.raf = requestAnimationFrame(pump)
        return
      }
      finish()
    }

    const cancelJob = () => {
      if (!job) return
      if (job.raf != null) cancelAnimationFrame(job.raf)
      job.canvas.style.display = 'none'
      job = null
    }

    const startJob = (box: ViewBox) => {
      cancelJob()
      const canvas = front ? (front.canvas === cvA ? cvB : cvA) : cvA
      const { path, visiblePts, insidePts } = buildPath(box)
      const bw = Math.max(1, Math.round(box.w * RES_Q))
      const bh = Math.max(1, Math.round(box.h * RES_Q))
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
      ctx.setTransform(RES_Q, 0, 0, RES_Q, -box.left * RES_Q, -box.top * RES_Q)
      // 环是闭合的（closePath），lineCap 画不到，取 butt；lineJoin 保持与原来 SVG 样式一致的 round
      ctx.lineJoin = 'round'
      ctx.lineCap = 'butt'
      canvas.dataset.shallowPts = String(visiblePts)
      canvas.dataset.shallowIn = String(insidePts)

      // 镜头是"跳"过来的（setView/setZoom 无动画，或初始装图）：旧画面位置对不上，先藏起来等新画面翻上来；
      // 平移越界（同 zoom/origin）旧画面仍然正确，保留着；缩放动画刚结束时旧画面带着动画的 transform，也保留
      if (front && !front.transformed
        && (front.box.zoom !== box.zoom || front.box.originX !== box.originX || front.box.originY !== box.originY)) {
        front.canvas.style.visibility = 'hidden'
      }

      const perFrame = pickPerFrame(insidePts)
      canvas.dataset.shallowPerFrame = String(perFrame)
      job = { canvas, box, path, visiblePts, layer: 0, perFrame, raf: null }
      job.raf = requestAnimationFrame(pump)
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

    ensure()
    map.on('zoomanim', onAnimZoom)
    map.on('zoomstart', onZoomStart)
    map.on('movestart', onMoveStart)
    map.on('moveend', onMoveEnd)
    map.on('resize', onResize)

    return () => {
      cancelJob()
      map.off('zoomanim', onAnimZoom)
      map.off('zoomstart', onZoomStart)
      map.off('movestart', onMoveStart)
      map.off('moveend', onMoveEnd)
      map.off('resize', onResize)
      cvA.remove()
      cvB.remove()
    }
  }, [map, data])

  return null
}

export default ShallowBands
