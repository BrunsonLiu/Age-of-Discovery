import { useEffect, useMemo, useRef } from 'react'
import { useMap } from 'react-leaflet'
import { useGameStore } from '@/store/useGameStore'
import { surfDash, surfOpacity, surfStrength, surfWeight } from '@/utils/surf'
import { prepareGeoJson } from '@/utils/preparedGeoJson'
import {
  chunkFeatures, createChunkedLayer, projectChunks,
  type ChunkLayerHandle, type ChunkStep, type ViewBox,
} from './chunkedCanvas'

/**
 * 岸边浪线：沿海岸画一道白沫（surf pane z=399，在浅滩 398 之上、陆地 400 之下）。
 *
 * 【位置靠渲染顺序】描边沿几何线居中画，「落在陆地上」的那半截被 overlay pane 上的
 * 陆地填色盖住，只留海面外侧那一道 —— 浅水带用的是同一个办法。
 * 所以 z 次序不能动：coastal 398 < surf 399 < overlay 400。
 *
 * 【第 42 轮：9 条虚线 path（42KB d）从 SVG 改成一块分块 canvas】
 * 原来 1,420 块岸线按样式合并成 9 条 dashed path 住在 surf pane 的 SVG 里；
 * 每次 zoomend 整层重新光栅（z3 缩放后的长帧来源之一）。测量（`_landcost42.mjs`，
 * q=1，9 条逐条 Canvas2D 描边）合计只要 5~17ms，所以和陆地/浅滩走同一套分块
 * canvas 引擎（`chunkedCanvas.ts`）：缩放动画只拉伸旧位图，zoomend 后每帧描 3~9 块
 * 画进备用画布、画完翻面。
 *
 * 【为什么仍要 1:1 分辨率】白沫段只有 2.4~4.8px、线宽 3.4~6.6px，半分辨率会把虚线
 * 糊成一片 —— resQ=1。
 *
 * 【强弱只跟风速走（与航速同源）】公式仍在 utils/surf 同一套：
 * 线宽 surfWeight(s)、亮度 surfOpacity(s)、虚线 surfDash(s)（周期 12px）。
 * 状态变了不重建图层，只 `redraw()`：旧画面留在屏上直到新画面画完翻面，不闪。
 *
 * 【为什么是静态的】白沫沿虚线爬（stroke-dashoffset 动画）实测代价：
 * 同一台无头 Edge（软件渲染）里 60 → 10.2 fps；撤掉后 60.1。
 * 这个文件里**没有** animation / keyframes —— 不是漏了；e2e map-surf 仍量帧率。
 *
 * 【试过又换掉的做法】自建 pane z=398（陆地之下）时白沫被浅滩 12 层洗掉大半；
 * z=399.5 被 CSS 取整成 400 压到陆地之上（z 必须是整数）。
 */
export const SURF_PANE = 'surf'
const SURF_COLOR = '#eef8fd'
const RES_Q = 1
const PAD_RATIO = 0.2
const CULL_MARGIN = 8
const SURF_CHUNK_POINTS = 8000
const SURF_CHUNK_ITEMS = 160

type SurfStyle = {
  weight: number
  opacity: number
  /** 解析好的虚线 [白沫, 空隙]（px） */
  dash: [number, number]
}

function styleOf(s: number): SurfStyle {
  const [d, g] = surfDash(s).split(' ').map(Number)
  return { weight: surfWeight(s), opacity: surfOpacity(s), dash: [d, g] }
}

/**
 * 每帧描几块：一块 ~1~3ms（9 条 path 合计 5~17ms）。
 * 大视角（z3）每帧 3 块；小视角（z5，白沫只有几段在画布内）一块画面一次描完。
 */
function surfPerFrame(insidePts: number, stepCount: number): number {
  if (insidePts > 12000) return 3
  if (insidePts > 1500) return 4
  return Math.max(1, stepCount)
}

export function SurfLine({ land }: { land: GeoJSON.GeoJsonObject | null }) {
  const map = useMap()
  const s = useGameStore((st) => surfStrength(st.weather.windSpeed))
  const style = useMemo(() => styleOf(s), [s])

  // 与陆地共用同一组 LatLng（见 utils/preparedGeoJson）：这里只查缓存，不重复转换
  const prepared = useMemo(() => prepareGeoJson(land), [land])
  const chunks = useMemo(
    () => (prepared.length > 0 ? chunkFeatures(prepared, () => 'surf', SURF_CHUNK_POINTS, SURF_CHUNK_ITEMS) : []),
    [prepared],
  )

  const styleRef = useRef(style)
  const chunksRef = useRef(chunks)
  const handleRef = useRef<ChunkLayerHandle | null>(null)

  useEffect(() => {
    if (chunksRef.current === chunks) return
    chunksRef.current = chunks
    handleRef.current?.redraw()
  }, [chunks])

  useEffect(() => {
    const prev = styleRef.current
    if (prev === style) return
    styleRef.current = style
    handleRef.current?.redraw()
  }, [style])

  useEffect(() => {
    const handle = createChunkedLayer(map, {
      name: 'surf',
      pane: SURF_PANE,
      zIndex: '399',
      resQ: RES_Q,
      padRatio: PAD_RATIO,
      build: (box: ViewBox) => {
        const cs = chunksRef.current
        const { paths, insidePts, visiblePts } = projectChunks(box, map, cs, CULL_MARGIN)
        const steps: ChunkStep[] = []
        for (let i = 0; i < cs.length; i++) {
          const path = paths[i]
          if (!path) continue
          steps.push((ctx) => {
            const st = styleRef.current
            ctx.globalAlpha = st.opacity
            ctx.strokeStyle = SURF_COLOR
            ctx.lineWidth = st.weight
            ctx.lineCap = 'round'
            ctx.lineJoin = 'round'
            ctx.setLineDash(st.dash)
            ctx.stroke(path)
            ctx.setLineDash([])
          })
        }
        return { steps, insidePts, visiblePts }
      },
      perFrame: surfPerFrame,
    })
    handleRef.current = handle
    return () => {
      handle.destroy()
      handleRef.current = null
    }
  }, [map])

  return null
}

export default SurfLine
