import { useEffect, useMemo, useRef } from 'react'
import { useMap } from 'react-leaflet'
import type { PreparedFeature } from '@/utils/preparedGeoJson'
import { featureArea } from '@/utils/terrainDecor'
import { PAPER_SPRITE } from '@/utils/paperTexture'
import {
  chunkFeatures, createChunkedLayer, projectChunks,
  type ChunkLayerHandle, type ChunkStep, type ViewBox,
} from './chunkedCanvas'

/**
 * 陆地 + 国界：整层画在一块分块 canvas 上（overlay pane z=400，插在 SVG 之下）。
 *
 * 【为什么从 SVG 改成 canvas（第 42 轮，1440×900 真 GPU 剖析版实测）】
 * 第 41 轮把浅滩搬进 canvas 后，z5 缩放已到 51.9fps，但 z3/z4 缩放仍有 1~2 帧
 * 150~250ms（z3 setZoom(4)：gap 217 / 150；z4：150 / 100）。逐 pane 隐藏归因确认：
 * 陆地 9 条合并 path（7 条大陆 1.3px + 2 条小岛 0.45px，纸纹 pattern 填充，d 共 41KB）
 * 和国界 3 条虚线 path（d 27KB）同住 overlay SVG —— 每次 zoomend 改 viewBox/d，
 * 整棵 SVG 一起重新光栅，中途没法分摊；而小岛档一条 path 里上千个碎环 evenodd 填充，
 * q=1 一次就是 24~27ms。
 * 浏览器实测（`_landcost42.mjs`，Canvas2D，q=1）：
 *   · land 9 条逐条画合计 39~55ms（两条小岛 path 占 48~54ms）→ 按要素数 ≤160 再切细，
 *     每块 6~9ms；borders 3 条合计 0~2ms；
 *   · 分块画进备用 canvas（每帧 2~5 块），画完翻面 —— 缩放动画期间只拉伸旧位图，
 *     zoomend 后不再有单帧整层光栅。
 *
 * 【样式口径原样保留（与第 27~41 轮一致）】
 *   · 填充：纸纹 `paper_tile.webp`（384×384，pattern 单元边长 = PAPER_TILE，1:1 不平铺 slicing）；
 *     用 `ctx.createPattern(img, 'repeat')`：ctx 用户空间就是 layer 坐标（setTransform 平移
 *     -left/-top），pattern 原点落在 layer (0,0)，与原来 SVG `<pattern patternUnits=
 *     "userSpaceOnUse" x=0 y=0>`（viewBox user space = layer 坐标）同一个铺法；
 *     fillRule 仍 `evenodd`（Leaflet Polygon 默认）。
 *   · 描边：大陆（bbox 面积 ≥ 0.3 度²）1.3px / 0.9；小岛 0.45px / 0.55；色 #3d2810；
 *     round cap/join —— 分档阈值与原来 landStyleFor 同一把尺（featureArea 的 WeakMap 缓存仍共用）。
 *   · 国界：#7a5a30、0.6px、0.4、虚线 `3 2`、round cap/join；画在陆地之后（原来 DOM 次序）。
 *   · 画布像素：CSS px 1:1（resQ=1）—— 1.3px 海岸墨线不能像浅滩晕带那样半分辨率糊掉。
 *   · 贴图加载：index.html 不 preload paper_tile（会跟主包抢首屏带宽），所以首帧先用
 *     纸纹均值色 #d2be99 兜底（与 paper_tile.webp 147,456 像素均值同色），图片 onload 后
 *     再分块补画一遍翻面（旧画面留在屏上，不会闪白）。
 */
const LAND_INK = '#3d2810'
/** paper_tile.webp 全部像素的均值（R210 G190 B154）—— 贴图到位前的兜底色 */
const LAND_PAPER_FALLBACK = '#d2be99'
/** 小岛分档阈值（度²）：p75=0.24、p90=1.33，取两者之间把「群岛碎块」与「真正的岛」分开 */
const LAND_SMALL_AREA = 0.3
const LAND_MAJOR = { weight: 1.3, opacity: 0.9 }
const LAND_SMALL = { weight: 0.45, opacity: 0.55 }
const BORDERS = { color: '#7a5a30', weight: 0.6, opacity: 0.4 }
const BORDER_DASH: [number, number] = [3, 2]
/** 与 PreparedGeoJSON.mergeByStyle 同一分块上限（8000 点）；另有「每块最多 160 个要素」防碎环堆积 */
const LAND_CHUNK_POINTS = 8000
const LAND_CHUNK_ITEMS = 160
const RES_Q = 1
const PAD_RATIO = 0.2
const CULL_MARGIN = 8

/**
 * 每帧画几块：按「画布内顶点数」分档（同 ShallowBands 的口径，真正送进光栅的只有画布内的点）。
 * 实测 q=1 一块 6~9ms（最重的小岛碎环块）；z3 全图约 20 块、z5 局部约 10 块。
 * 每帧 2~5 块 → 单帧 10~20ms，旧画面一直显示到全部画完翻面。
 */
function landPerFrame(insidePts: number): number {
  if (insidePts > 12000) return 2
  if (insidePts > 5000) return 3
  if (insidePts > 1500) return 4
  return 5
}

type Props = {
  land: PreparedFeature[]
  /** 国界（stage3 之后才取回来；到手后 chunks 变了会补画一遍） */
  borders?: PreparedFeature[]
}

export function LandLayer({ land, borders }: Props) {
  const map = useMap()

  const chunks = useMemo(() => {
    const landChunks = chunkFeatures(
      land,
      (item) => (featureArea(item.feature) < LAND_SMALL_AREA ? 'small' : 'major'),
      LAND_CHUNK_POINTS,
      LAND_CHUNK_ITEMS,
    )
    const borderChunks = borders && borders.length > 0
      ? chunkFeatures(borders, () => 'border', LAND_CHUNK_POINTS, LAND_CHUNK_ITEMS)
      : []
    return landChunks.concat(borderChunks)
  }, [land, borders])

  const chunksRef = useRef(chunks)
  const handleRef = useRef<ChunkLayerHandle | null>(null)

  useEffect(() => {
    if (chunksRef.current === chunks) return
    chunksRef.current = chunks
    handleRef.current?.redraw()
  }, [chunks])

  useEffect(() => {
    const img = new Image()
    img.decoding = 'async'
    const paper = { loaded: false, patterns: new WeakMap<CanvasRenderingContext2D, CanvasPattern | null>() }
    const getPattern = (ctx: CanvasRenderingContext2D): CanvasPattern | null => {
      if (!paper.loaded || !img.naturalWidth) return null
      let pat = paper.patterns.get(ctx)
      if (pat === undefined) {
        pat = ctx.createPattern(img, 'repeat')
        paper.patterns.set(ctx, pat)
      }
      return pat
    }
    let handle: ChunkLayerHandle | null = null
    img.onload = () => {
      paper.loaded = true
      handle?.redraw()
    }
    img.src = `${import.meta.env.BASE_URL}${PAPER_SPRITE}`

    handle = createChunkedLayer(map, {
      // 陆地画在 Leaflet 自带的 overlay pane（z=400）里、插在 SVG 之下：
      // 原来在 SVG 里排最后的国界/岛屿等其它 overlay path 仍画在陆地之上
      name: 'land',
      pane: 'overlay',
      resQ: RES_Q,
      padRatio: PAD_RATIO,
      build: (box: ViewBox) => {
        const cs = chunksRef.current
        const { paths, insidePts, visiblePts } = projectChunks(box, map, cs, CULL_MARGIN)
        const steps: ChunkStep[] = []
        for (let i = 0; i < cs.length; i++) {
          const path = paths[i]
          if (!path) continue
          const key = cs[i].key
          if (key === 'border') {
            steps.push((ctx) => {
              ctx.globalAlpha = BORDERS.opacity
              ctx.strokeStyle = BORDERS.color
              ctx.lineWidth = BORDERS.weight
              ctx.lineCap = 'round'
              ctx.lineJoin = 'round'
              ctx.setLineDash(BORDER_DASH)
              ctx.stroke(path)
              ctx.setLineDash([])
            })
          } else {
            const small = key === 'small'
            const st = small ? LAND_SMALL : LAND_MAJOR
            steps.push((ctx) => {
              // 一个块就是原来 SVG 里的一条多环 path：先 evenodd 填充、再描边（同 DOM 次序）
              ctx.globalAlpha = 1
              ctx.fillStyle = getPattern(ctx) ?? LAND_PAPER_FALLBACK
              ctx.fill(path, 'evenodd')
              ctx.globalAlpha = st.opacity
              ctx.strokeStyle = LAND_INK
              ctx.lineWidth = st.weight
              ctx.lineCap = 'round'
              ctx.lineJoin = 'round'
              ctx.setLineDash([])
              ctx.stroke(path)
            })
          }
        }
        return { steps, insidePts, visiblePts }
      },
      perFrame: landPerFrame,
    })
    handleRef.current = handle
    return () => {
      handle?.destroy()
      handle = null
      handleRef.current = null
      img.onload = null
    }
  }, [map])

  return null
}

export default LandLayer
