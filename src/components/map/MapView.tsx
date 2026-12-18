import { useEffect, useState, useCallback, useRef, Component, useMemo, lazy, Suspense, memo } from 'react'
import { MapContainer, useMap } from 'react-leaflet'
import { useMapStore } from '@/store/useMapStore'
import { useGameStore } from '@/store/useGameStore'
import { seasonSeaCss } from '@/utils/season'
import { setMapHandle } from '@/utils/mapHandle'
import { useIsMobile } from '@/hooks/useIsMobile'
import { ports } from '@/data/ports'
import { PortMarker } from './PortMarker'
import TerrainDecor from './TerrainDecor'
import SeaDebris from './SeaDebris'
import SeaRelics from './SeaRelics'
import OldChartMarks from './OldChartMarks'
import { SeaPhenomena } from './SeaPhenomena'
import MiniMap from './MiniMap'
import { ScaleBar } from './ScaleBar'
import { VoyageRings } from './VoyageRings'
import { Graticule } from './Graticule'
import { ClimateLines } from './ClimateLines'
import { SurfLine } from './SurfLine'
import { PreparedGeoJSON } from './PreparedGeoJSON'
import { prepareGeoJson } from '@/utils/preparedGeoJson'
import { buildMajorLand, featureArea } from '@/utils/terrainDecor'
import { RouteLine } from './RouteLine'
import { ShipAnimation } from './ShipAnimation'
import NpcShips2D from './NpcShips2D'
import { MapOverlays } from './MapOverlays'
import MapClickHandler from './MapClickHandler'
import { CursorCoords } from './CursorCoords'
import NationLegend from './NationLegend'
import NationStory from './NationStory'
import OceanLabels from './OceanLabels'
import RhumbLines from './RhumbLines'
import VintageMapOverlay from './VintageMapOverlay'
import { loadLandData, fetchLandGeojsonForRender } from '@/utils/landCheck'
import { landPaperPatternMarkup, PAPER_SPRITE } from '@/utils/paperTexture'
import { fetchBordersGeojson } from '@/utils/mapGeoJson'
import { prefetch3D, prefetch3DLater } from '@/utils/prefetch3d'
import { installVectorPerf } from '@/utils/leafletVectorPerf'
import { whenMapDrawn } from '@/utils/mapReady'
import 'leaflet/dist/leaflet.css'
import { Compass, Map as MapIcon, Sailboat } from 'lucide-react'

/*
 * 给 Leaflet 的折线/多边形图层装视口裁剪 + 投影记忆（细节与判据见 leafletVectorPerf.ts）。
 *
 * 【为什么放在模块顶层、而不是 useEffect】
 * `<GeoJSON>` 在**渲染阶段**就把图层加进地图了，而 `moveend`/`viewreset` 触发的
 * `_updatePaths` 可能在第一次 effect 之前就跑过（`setView` 在 MapContainer 挂载时发一次）。
 * 补丁是**幂等**的（`installed` 只让第一次生效），放在 import 之后就一定早于任何图层。
 */
installVectorPerf()

/*
 * 浅滩 12 层的透明度。
 *
 * 为什么要 12 层：描边只能一级一级叠，每一层的边就是一道台阶。
 * 3 层时实测台阶 20+ 个亮度级（肉眼是三条等宽色带）；
 * 7 层降到 ~4.7，还能数出来；12 层摊成 ~2 个级差，肉眼就连成一片了。
 *
 * 数值是 0.045 起步、缓慢抬到 0.058：靠外那层面积最大、最容易被看成"描边"，
 * 所以最淡；越靠岸叠加越多，自然就成了"水越浅越亮"。
 */
const SHALLOW_OPACITY = [0.045, 0.046, 0.047, 0.048, 0.049, 0.050, 0.051, 0.052, 0.053, 0.055, 0.056, 0.058]
/*
 * 浅滩 12 层的线宽（由外到内）与模块级 style 常量。
 *
 * 【为什么 style 提到模块级】原来每层在 JSX 里内联 `style={{...}}`：MapView 每次
 * 重渲染都会造 12 个新对象 → Leaflet 的 `updateGeoJSON` 对每层 `setStyle`，调
 * `_updateStyle` 把 1,420 条 path 的描边属性重写一遍。现在引用稳定，图层建好后
 * 不再有任何 setStyle（与 SurfLine 的 SURF_STYLE 同一做法）。
 */
const SHALLOW_WIDTHS = [76, 64, 54, 45, 37, 30, 24, 19, 14, 10, 7, 4]
const SHALLOW_STYLES = SHALLOW_WIDTHS.map((w, i) => ({
  fillColor: 'transparent', fillOpacity: 0,
  color: '#7fa3bd',
  weight: w,
  opacity: SHALLOW_OPACITY[i],
  lineJoin: 'round' as const, lineCap: 'round' as const,
}))

/*
 * 建 coastal pane（浅滩 12 层，z=398，压在 overlay-pane 的陆地之下；岸浪另有
 * surf pane z=399 夹在两者之间；三者 z 都取整数，399.5 会被 CSS 计算取整成 400）。
 *
 * 【为什么必须在渲染期建，不能放进 useEffect】与 RhumbLines 同一个坑：浅滩的
 * `<GeoJSON pane={COASTAL_PANE}>` 在**渲染阶段**就创建图层，pane 不存在的话
 * Leaflet 拿不到 renderer，卸载/重绘时 `_removePath` 直接崩。
 * 【为什么把浅滩也搬进来】岸浪的粗细/亮度随天气变：只要和陆地同住 overlay-pane
 * 那棵 SVG，改一条 path 的描边就会让整层（陆地 + 12 层浅滩 + 岸浪）重光栅化，
 * 真 GPU 1920×1080 实测天气换代那一帧 174~244ms（见 SurfLine 注释）。
 * 岸浪自己有单独的 surf pane（z=399，见 SurfLine）；这里只放浅滩 12 层。
 */
const COASTAL_PANE = 'coastal'

function CoastalPaneGate() {
  const map = useMap()
  useMemo(() => {
    if (!map.getPane(COASTAL_PANE)) {
      const pane = map.createPane(COASTAL_PANE)
      pane.style.zIndex = '398'
      // 纯装饰层不接指针事件，否则会挡住"点海面出航"
      pane.style.pointerEvents = 'none'
    }
  }, [map])
  return null
}

class MapErrorBoundary extends Component<{
  children: React.ReactNode
  onRetry?: () => void
  onSwitchTo2D?: () => void
}, { hasError: boolean; error: string }> {
  constructor(props: { children: React.ReactNode; onRetry?: () => void; onSwitchTo2D?: () => void }) {
    super(props)
    this.state = { hasError: false, error: '' }
  }
  static getDerivedStateFromError(error: Error) {
    // 原始 message 只留在控制台供排查，不直接抛给玩家看。
    return { hasError: true, error: error.message }
  }
  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    console.error('[MapErrorBoundary]', error.message, info.componentStack)
  }
  private retry = () => {
    this.setState({ hasError: false, error: '' })
    this.props.onRetry?.()
  }
  render() {
    if (this.state.hasError) {
      return (
        <div
          data-testid="map-error"
          className="h-full w-full flex items-center justify-center bg-ocean-900 px-6 text-center text-gold-400 font-serif"
        >
          <div className="max-w-md">
            <MapIcon size={36} className="mx-auto mb-3 text-gold-600" strokeWidth={1.2} aria-hidden="true" />
            <p className="text-base">海图暂时没能展开</p>
            <p className="mt-2 text-[13px] leading-relaxed text-[#c9b48a]">
              航程与存档不会丢失。可以重新装载海图；若立体海图无法启动，也能先回到 2D 海图继续航行。
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                data-testid="map-error-retry"
                onClick={this.retry}
                className="min-h-8 rounded border border-gold-600/60 bg-gold-700/25 px-4 py-2 text-sm text-[#f0dfb4] transition-colors hover:bg-gold-700/40 press"
              >
                重新装载海图
              </button>
              {this.props.onSwitchTo2D && (
                <button
                  type="button"
                  data-testid="map-error-use-2d"
                  onClick={this.props.onSwitchTo2D}
                  className="min-h-8 rounded border border-[#8b6f3e]/70 bg-[#1b1408]/80 px-4 py-2 text-sm text-[#e8d4a8] transition-colors hover:bg-[#2a1f0c] press"
                >
                  切回 2D 海图
                </button>
              )}
            </div>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

/**
 * 地图写死的初始视野：大西洋中部。
 *
 * 这个值在 1440px 的桌面上能容下塞维利亚（实测标记落在 x=497，还在屏内），
 * 但 390px 的手机上只剩约 17° 经度 → 塞维利亚被推到屏幕右侧外面，
 * **屏幕上一个港口标记都没有**。而出航的唯一入口就是点地图上的港口，
 * 于是手机上打开游戏看到的是一片空海，不知道该点哪儿。
 *
 * 所以窄屏时不直接用这个值，而是换成玩家自己的位置（见 MapController）。
 */
const DEFAULT_CENTER: [number, number] = [25, -20]

/**
 * 2.5D 立体海图：懒加载，three.js 单独成 chunk，不进主包。
 *
 * 父层用 `key` 让本组件在重试时重新挂载：动态 import 失败后 React.lazy 会缓存
 * 那个 rejected promise，仅重置 ErrorBoundary 只会立刻再失败一次。换一个 lazy
 * 实例才会真的重新发起 import，玩家的「重新装载海图」才不是假按钮。
 */
function LazyMap3DView() {
  const [Map3DView] = useState(() => lazy(() => import('@/components/map3d/Map3DView')))
  return (
    <Suspense fallback={(
      <div className="absolute inset-0 z-10 flex items-center justify-center text-[#e8d4a8] font-serif"
           style={{ letterSpacing: 3, background: 'linear-gradient(180deg,#16212e 0%,#0d1620 100%)' }}>
        装配立体海图...
      </div>
    )}>
      <Map3DView />
    </Suspense>
  )
}

/**
 * 给陆地铺一层羊皮纸纹理。
 *
 * 【为什么要在 SVG 里注入 pattern】
 * Leaflet 的 GeoJSON 只能填纯色（fill 属性），而参考图里的陆地是有纸纹和
 * 颗粒的——一整块米黄平涂是"网页色块"和"游戏地图"之间最明显的那条分界。
 * SVG 的 <pattern> 可以引用图片，把 landStyle.fillColor 写成 url(#landPaper)
 * 就行，不用改数据、不用换渲染库。
 *
 * 【为什么图案放大 1.5 倍再平移】
 * ui_parchment.png 四周有暗角（vignette），直接 240×240 平铺会看到一格一格
 * 的边。所以把 360×360 的图往左上偏移 60px，只露出它的中心区。
 *
 * 【为什么挂在 zoomend 上】
 * Leaflet 在视图重建时会换掉 svg 节点，defs 跟着丢；每次缩放结束补一次，
 * 幂等（已有 #landPaper 就跳过）。
 */
/**
 * 把地图实例登记到共享句柄（只有海上异闻会读它）。
 * 只登记、只读，不在这里改任何地图状态。
 */
function MapHandleBridge() {
  const map = useMap()
  useEffect(() => {
    setMapHandle(map)
    /*
     * 只读探针钩子（dev / VITE_PROBE 才有，生产 tree-shake）。
     *
     * 【为什么需要】"地图缩放/平移卡不卡"是玩家全程都在做的事，
     * 但这一屏的流畅度**从来没量过**：Leaflet 实例只活在 `useMap()` 里，
     * 外面拿不到，探针就没法真的驱动缩放与平移，只能靠人去拖鼠标。
     * 与其他钩子（`__prices` / `__map3d` / `__routeApi`）同一类：
     * 给脚本量数字，不是给业务代码用的。读者：`.workbuddy/probe-map-motion.mjs`。
     */
    if (import.meta.env.DEV || import.meta.env.VITE_PROBE === '1') {
      ;(window as unknown as { __map2d?: unknown }).__map2d = map
    }
    return () => {
      setMapHandle(null)
      if (import.meta.env.DEV || import.meta.env.VITE_PROBE === '1') {
        delete (window as unknown as { __map2d?: unknown }).__map2d
      }
    }
  }, [map])
  return null
}

function LandPaperPattern() {
  const map = useMap()
  useEffect(() => {
    const ensure = () => {
      const svg = map.getPanes().overlayPane?.querySelector('svg')
      if (!svg || svg.querySelector('#landPaper')) return
      // 贴图已由 scripts/gen_paper_sprite.mjs 预烘焙（不再在地图首帧现场画 canvas，
      // 实测那一步同步占主线程 191ms），index.html 里提前 preload 过。
      const sprite = `${import.meta.env.BASE_URL}${PAPER_SPRITE}`
      const NS = 'http://www.w3.org/2000/svg'
      const defs = document.createElementNS(NS, 'defs')
      // 标记由 paperTexture 生成并单测锁死「尺寸必须等于单元、不能用 slice」——
      // 这条约束在截图上测不出来（1~2 个色阶的台阶会被纹理自身的起伏淹没）。
      defs.innerHTML = landPaperPatternMarkup(sprite)
      svg.insertBefore(defs, svg.firstChild)
    }
    ensure()
    map.on('zoomend', ensure)
    return () => { map.off('zoomend', ensure) }
  }, [map])
  return null
}

function MapController() {
  const map = useMap()
  const storeCenter = useMapStore((s) => s.center)
  const zoom = useMapStore((s) => s.zoom)
  const isMobile = useIsMobile()
  const currentPortId = useGameStore((s) => s.fleet.currentPortId)
  /*
   * 只有「窄屏 + 还停在默认视野」时中心才跟玩家走（见下方 center 的注释），
   * 而桌面端永远用 storeCenter —— 这里却原来无条件订阅 shipPosition：
   * 航行中船每动一帧，整棵 MapController 就重渲染一次（连带 here 新数组）。
   * 改成：需要跟随（follow）时才订阅逐帧船位，否则选择器恒返 null。
   */
  const isDefaultView = storeCenter[0] === DEFAULT_CENTER[0] && storeCenter[1] === DEFAULT_CENTER[1]
  const follow = isMobile && isDefaultView
  const shipPosition = useGameStore((s) => (follow ? s.shipPosition : null))

  /** 玩家此刻在哪：港内是所在港口，航行中是船位 */
  const here = useMemo<[number, number] | null>(() => {
    if (shipPosition && isFinite(shipPosition[0]) && isFinite(shipPosition[1])) {
      return [shipPosition[0], shipPosition[1]]
    }
    const p = ports.find(p => p.id === currentPortId)
    return p ? [p.latitude, p.longitude] : null
  }, [shipPosition, currentPortId])

  /**
   * 实际要显示的中心。
   *
   * 【为什么不"事后"把地图挪过去】
   * 先试过在挂载后调 map.fitBounds 把视野拉到玩家位置——视野被拉回去了：
   * center effect 用的是**上一次渲染的闭包**（那个写死的默认中心），
   * StrictMode 的双调用让它在 fitBounds 之后又跑一次，把地图拽回大西洋中部。
   *
   * 现在改成**不做事后修正**：窄屏且地图还停在写死的默认视野时，
   * 直接把"要显示的中心"换成玩家位置——center effect 本来就要把地图
   * 设到这个中心，于是两者天然一致，不用抢方向盘。
   *
   * `isDefaultView` 的含义是"玩家还没拖过地图"（拖过就持久化成别的值了）。
   */
  const center = follow && here ? here : storeCenter
  // 拆成标量再进依赖数组：center 是数组，每次渲染都是新引用
  const centerLat = center[0]
  const centerLng = center[1]

  useEffect(() => {
    if (!isFinite(centerLat) || !isFinite(centerLng) || !isFinite(zoom)) return
    const cur = map.getCenter()
    if (Math.abs(cur.lat - centerLat) > 0.0001 || Math.abs(cur.lng - centerLng) > 0.0001) {
      map.setView([centerLat, centerLng], zoom, { animate: true })
    } else if (map.getZoom() !== zoom) {
      map.setZoom(zoom)
    }
  }, [centerLat, centerLng, zoom, map])

  useEffect(() => {
    let cancelled = false
    const onMoveEnd = () => {
      if (cancelled) return
      const c = map.getCenter()
      const cur = useMapStore.getState().center
      if (Math.abs(c.lat - cur[0]) > 0.01 || Math.abs(c.lng - cur[1]) > 0.01) {
        useMapStore.getState().setCenter([c.lat, c.lng])
      }
    }
    const onZoomEnd = () => {
      if (cancelled) return
      const z = map.getZoom()
      if (z !== useMapStore.getState().zoom) {
        useMapStore.getState().setZoom(z)
      }
    }
    map.on('moveend', onMoveEnd)
    map.on('zoomend', onZoomEnd)
    return () => {
      cancelled = true
      map.off('moveend', onMoveEnd)
      map.off('zoomend', onZoomEnd)
    }
  }, [map])

  return null
}

/**
 * 海陆配色：靠"冷色海面 vs 暖色陆地"承担，玩家一眼就能分辨能不能开船。
 *
 * 【为什么陆地要近乎不透明】
 * 底图是手绘海浪（sea-tile.png），深蓝绿。如果陆地还半透明，
 * 羊皮纸色压在海浪上会变成浑浊的中间色——海陆又糊成一片。
 * 所以陆地是接近不透明的羊皮纸，海岸线再压一道深褐描边定边界。
 *
 * 【为什么海岸线由 land 自己描，而不是单独一层 coastline】
 * 原来有 land.geojson + coastline.geojson 两个文件，1.6MB + 1.6MB。
 * 实测两者的坐标 99.5% 重复（1429 条线里 1428 条完全落在 land 的坐标内），
 * 本质是同一份海岸线的两种表达：一份填色多边形、一份描边线。
 * 线上一共 4MB 地图数据，在真实网络下单个文件要下载 60 秒，
 * 玩家盯着「绘制航海图...」37 秒。
 *
 * 删掉 coastline.geojson，让 land 多边形自己带深褐粗描边：
 * 逐像素比对渲染结果，差异仅 0.99%~2.7%（且集中在描边处），填充色完全一致，
 * 海陆分界的清晰度不变。地图数据从 4MB 降到 1.9MB。
 */
// fillColor 用 SVG pattern（见 LandPaperPattern）。fillOpacity 保持 1，
// 因为纹理本身已经是"米黄纸"，再压透明会让海面透上来发绿。
const LAND_BASE = { fillColor: 'url(#landPaper)', fillOpacity: 1, color: '#3d2810', weight: 1.3, opacity: 0.9 }

/**
 * 陆地样式按**面积分档**：大陆粗细描边，小岛只留一层淡边。
 *
 * 【为什么不能一律 1.3px】
 * land.geojson 有 1420 块陆地，其中 858 块（60%）的 bbox 面积 < 0.1 度²
 * ——约 12km×12km。在 zoom 3 的世界视图里它们只有 2~3 个像素，
 * 却被 1.3px 的深褐描边包一圈，于是整片海域漂着一层褐色杂点，
 * 看起来既像渲染噪点、又抢走大陆的轮廓感。
 *
 * 但**不能删**：那些岛是真实存在的（希腊群岛、挪威峡湾、印尼），
 * 而且陆地碰撞检测用的是同一份数据——画面上看不见、船却撞上去，
 * 比噪点更糟。所以只降描边权重，几何一点不动。
 *
 * 分档阈值 0.3 度²：p75 是 0.24、p90 是 1.33，取在两者之间，
 * 正好把"群岛碎块"和"真正的岛"分开。
 */
function landStyleFor(feature?: GeoJSON.Feature) {
  if (!feature) return LAND_BASE
  return featureArea(feature) < 0.3
    ? { ...LAND_BASE, weight: 0.45, opacity: 0.55 }
    : LAND_BASE
}
const bordersStyle = { fillColor: 'transparent', fillOpacity: 0, color: '#7a5a30', weight: 0.6, opacity: 0.4, dashArray: '3 2' }

/**
 * 海面底色 + 纹理层。
 *
 * 【为什么从 MapView 里单独拆出来】
 * 底色要跟航季（`fleet.day`）、纹理要跟暴风雨（`weather.kind`）变，但 MapView
 * 下面挂着二十多个地图子组件（GeoJSON 海岸线/浅滩、航线、港口标记…）。订阅放在
 * MapView 上，等于**每过一天**（3× 航速约 2 秒一次）就把整棵地图子树重渲染一遍：
 * 剖析版实测日结前后连续 3~4 帧 33~83ms（主线程 React 24~32ms + 重排 8ms +
 * GPU 光栅 30~45ms），玩家感受到的是"航行中每隔两秒顿一下"。
 * 把这两个订阅收进只渲染一个 `<div>` 的叶子组件，日结只剩它自己换一次背景色。
 */
function SeaBackdrop() {
  // 海面纹理：暴风雨天换更暗的版本——底图也参与天候叙事
  const weatherKind = useGameStore(s => s.weather.kind)
  /*
   * 航季：海面底色随季节偏冷暖。
   *
   * 【为什么只改底色】2D 的海是「底色定色相 + 贴图给明暗（luminosity）」，
   * 底色一改整片海的色相就跟着走，不需要动贴图、也不会破坏对比度。
   * 3D 那边乘的是同一份 seaTint（见 utils/season），所以切视图颜色一致。
   */
  const gameDay = useGameStore(s => s.fleet.day)
  // 2026-12-15：PNG 66KB → WebP q90 17KB（逐像素 PSNR 45，平铺接缝与标准差不变）
  const seaTile = weatherKind === 'storm' ? 'sea-tile-storm.webp' : 'sea-tile.webp'
  const seaBg = `${import.meta.env.BASE_URL}assets/sea/${seaTile}`
  return (
    /*
      海面单独成层，不放在 MapContainer 的 background 上。
      理由：滤镜要分开给。
      - 海面：见下方 luminosity 混合（纹理只贡献明暗，色相可控）
      - 陆地：羊皮纸填充，本就该是暖色，不能被同一层滤镜染冷
      以前两者共用一个容器背景 + 容器级 sepia，结果海浪被洗成土黄、
      陆地被染灰，海陆糊成一片。现在海是深蓝、海岸线是深褐、陆地是暖黄，
      玩家的第一判断是"哪里能开船"。
    */
    <div
      className="absolute inset-0 pointer-events-none"
      style={{
        backgroundColor: seasonSeaCss(gameDay),
        // 再压一档：luminosity 只换色相、不改明度，纹理的 Y 约 83 偏亮，
        // 直接用会得到"晴朗天空蓝"。降明度 + 轻微去饱和，
        // 才落到参考图那种沉静的古海图深蓝。
        filter: 'saturate(0.82) brightness(0.86)',
        backgroundImage: `url(${seaBg})`,
        backgroundRepeat: 'repeat',
        backgroundSize: '512px 512px',
        /*
         * 【为什么用 background-blend-mode: luminosity】
         * sea-tile.png 是几乎不透明的青灰纹理，实测渲染像素 rgb(64,88,91)
         * 与底色常量 #3d5a5e=(61,90,94) 几乎一致——说明改 backgroundColor
         * 对画面**没有任何影响**，纹理自己把颜色定死了。
         *
         * 而那张纹理的色相是"青绿"（R 最低、G≈B），参考图的海是"深蓝"
         * （B 明显高于 G）。这不是深浅问题，是通道顺序不对，靠调暗调亮都改不出来。
         *
         * luminosity 模式：色相与饱和度全部取自 backgroundColor，明度取自纹理。
         * 于是纹理的手绘笔触、浪花、斑驳一点不丢，颜色却完全可控——
         * 想换海色只改这一个常量，连素材都不用动。
         */
        backgroundBlendMode: 'luminosity',
      }}
      aria-hidden="true"
    />
  )
}

/*
 * 【MapView 必须 memo（2026-12-18 真 GPU 实测）】
 * 父级 MainMap 订阅了 gamePhase / currentEvent / weather / fleet 等一堆字段，
 * 任何一条变（弹事件卡、换天气、日结）都会让 MainMap 整棵树重渲染。
 * 以前 MapView 没有 memo，于是上面每一次都会把整棵 react-leaflet 树
 * （MapContainer + GeoJSON 陆地 + 几十个 Marker/Polyline/装饰层）全量重协调，
 * 主线程单帧 40~100ms——这就是「事件一弹就顿一下」「换天气顿一下」的大头。
 * MapView 不接任何 props、自己订阅 mapStore，父级重渲染与它无关 → memo 掉。
 */
function MapViewInner() {
  /*
   * MapContainer 的 center/zoom 只在**首次挂载**时读一次（Leaflet 会忽略后续 props 变化），
   * 真正驱动地图视野的是 MapController 的 setView effect。
   * 以前这里用 useMapStore 订阅：拖图松手 setCenter、缩放结束 setZoom 都会让
   * MapViewInner 整棵树重渲染——连带 PortMarker 重建 20 个图标与 Tooltip
   * （Tooltip.update() 里读 offsetWidth 强制同步布局，实测拖图松手 ~28ms React
   * 工作 + 缩放中 ~56ms 布局），并把 3418 条矢量层全部重新协调一遍。
   * 改成非响应式读取：需要随 renderMode 变化拿到当前视野时（2D↔3D 切换会重渲染），
   * 渲染时 getState() 取的就是当时的最新值。
   */
  const mapCenter = useMapStore.getState().center
  const mapZoom = useMapStore.getState().zoom
  // 2D（Leaflet 矢量图）/ 3D（three.js 立体海图）两种视图，默认 2D
  const renderMode = useMapStore(s => s.renderMode)
  const setRenderMode = useMapStore(s => s.setRenderMode)
  const setLandDataReady = useMapStore(s => s.setLandDataReady)
  const setLandDataFailed = useMapStore(s => s.setLandDataFailed)
  /**
   * 航线几何有没有**结论**。
   *
   * 【为什么地图内容要等它】
   * 航线弧长靠 A* 在海陆掩码上搜。掩码没到位时 `buildRouteGeometry` 找不到海路，
   * 退化成一条**横穿陆地的大圆直线**（塞维利亚→埃尔米纳少报 49%）。
   *
   * 以前地图内容（候选航线虚线、NPC 商船）一挂载就算一次几何，
   * 而挂载那一刻掩码常常还在路上——那条直线被 memo/ref 记住，**永远不会自己纠正**。
   * 实测（本地 dev 探针）：
   *   挂载那一刻算出来的商船腿： 439 / 4035 / 1971 / 137 海里
   *   掩码到位后重算的真值：      781 / 4121 / 2158 / 140 海里   （第一条差 78%）
   *
   * 注意：`loading` 遮罩**挡不住子组件挂载**——它只是盖在上面的一个覆盖层，
   * `<MapContainer>` 与它的子组件在 2D 分支里是**立刻**挂载的。
   * 所以「在 loadData 里等掩码」这种改法对几何没有约束力（实测改完仍测到 439）。
   * 真正管用的是**让地图内容在几何有结论之后才挂载**。
   *
   * 两个标志的区别：
   *   landDataReady  = 掩码到位（几何是避陆后的真值）
   *   landDataFailed = 掩码确认拿不到（几何只能是大圆直线——但游戏照常能玩）
   * 地图内容等的是「两者之一」：**没结论不许画，有结论（哪怕是坏结论）才画**。
   */
  const landDataReady = useMapStore(s => s.landDataReady)
  const landDataFailed = useMapStore(s => s.landDataFailed)
  /*
   * 【第 25 轮：两段式挂载 —— 先让「陆地/海岸/港口」上屏，再补装饰与航线】
   *
   * 冷启动剖析（剖析版 1440×900，CDP Profiler）显示：地图子树挂载在同一个长任务里
   * 连做了几件**不是"看见地图"必需**的事：
   *   · RouteLine / NpcShips2D 的 useMemo 里现跑 A*（`searchFine` 25.7 + `greatCircleAt`
   *     10.9 + `findSeaPath` 8.1 + `searchCoarse` 5.6ms，都在挂载那一刻）；
   *   · 风向箭头（~87 个带 drop-shadow 的 div 图标）/ 洋流折线 / 海盗区；
   *   · 小地图 canvas、地形装饰 pane、漂流物/遗物/古海图墨圈/国别航路等装饰层。
   * 它们晚一两帧到玩家完全无感（`mapDrawn` 判据只看陆地多边形进没进 DOM），
   * 却让"地图能看"晚了一整段长任务。所以这里把它们排到 `whenMapDrawn` 之后的下一个
   * 宏任务（rAF 轮询命中 → 首帧已绘制 → setTimeout(0) → 第二次提交）。
   * 挂载失败的兜底已经在 `whenMapDrawn` 里（8s），不会永久缺席。
   */
  const [stage2, setStage2] = useState(false)
  useEffect(() => {
    if (stage2) return
    let alive = true
    let timer = 0
    const cancel = whenMapDrawn(() => {
      timer = window.setTimeout(() => { if (alive) setStage2(true) }, 0)
    })
    return () => {
      alive = false
      cancel()
      window.clearTimeout(timer)
    }
  }, [stage2])
  /*
   * 【第 25 轮：第二段再拆出第三段 —— 把 A* 与风向箭头挪到空闲时】
   *
   * 第 25 轮把第二段排到 `whenMapDrawn` 之后实测（剖析版 1440×900，CDP Profiler）：
   * 那次提交本身又是一个 92ms 长任务（生产产物 79ms）—— 因为里面混着
   *   · RouteLine 的 useMemo 对开局在港的每条候选航线跑 `getRouteGeometry`（A*：
   *     `searchFine` 26 + `greatCircleAt` 11 + `findSeaPath` 6 + `searchCoarse` 5）；
   *   · NpcShips2D 的 useMemo 对全部 NPC_LEGS 再跑一遍 A*；
   *   · MapOverlays 的 ~87 个风向箭头 Marker + 洋流折线（`splitAtLand` 里又跑 `isOnLand`）。
   * 这些没有一件是"陆地第一眼"必需的：航线虚线开局不显示（停泊时只是候选），
   * 商船、风向箭头晚一两帧到玩家无感 —— 但挤在同一个提交里，就是地图刚能看
   * 紧跟着一次明显卡顿。所以它们再等一次：第二段提交绘制完之后的空闲回调
   * （`requestIdleCallback`，没有就退 `setTimeout(0)`；`timeout` 兜底 600ms，
   * 不会因为页面一直忙而永久缺席）。
   */
  const [stage3, setStage3] = useState(false)
  useEffect(() => {
    if (!stage2 || stage3) return
    let alive = true
    let timer = 0
    let ricId = 0
    const run = () => { if (alive) setStage3(true) }
    const ric = (window as unknown as {
      requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number
      cancelIdleCallback?: (id: number) => void
    })
    if (typeof ric.requestIdleCallback === 'function') {
      ricId = ric.requestIdleCallback(run, { timeout: 600 })
    } else {
      timer = window.setTimeout(run, 0)
    }
    return () => {
      alive = false
      if (ricId && typeof ric.cancelIdleCallback === 'function') ric.cancelIdleCallback(ricId)
      window.clearTimeout(timer)
    }
  }, [stage2, stage3])
  const [geoData, setGeoData] = useState<{
    land: GeoJSON.GeoJsonObject | null
    borders: GeoJSON.GeoJsonObject | null
  }>({ land: null, borders: null })
  // 只取面积最大的十几块陆地来画浅滩光晕（见 buildMajorLand 注释）
  const majorLand = useMemo(
    () => (geoData.land ? buildMajorLand(geoData.land, 14) : null),
    [geoData.land],
  )
  /*
   * 坐标只转一次（见 utils/preparedGeoJson 的文件头）：陆地 / 岸浪共用全量的
   * 一组 LatLng，浅滩 12 层共用 majorLand 的一组（buildMajorLand 挑出的 Feature
   * 与 land 是同一批对象，逐 Feature 缓存直接命中，不重复构造）。
   */
  const preparedLand = useMemo(() => prepareGeoJson(geoData.land), [geoData.land])
  const preparedMajorLand = useMemo(() => prepareGeoJson(majorLand), [majorLand])
  const preparedBorders = useMemo(() => prepareGeoJson(geoData.borders), [geoData.borders])
  /*
   * 【第 27 轮：国界从"陆地一到就取"挪到 stage3 之后的空闲】
   *
   * 原来 loadData 里 land 到手就立刻 fetchBordersGeojson：4G 实测 1217→1366ms
   * 到（53.7KB），和地图字体/海面贴图抢同一条下行；到货后的那次 setGeoData
   * 提交正好落在映射挂载之后（时间线 1687ms +54.7ms FunctionCall），
   * 而国界只是 0.4 透明度的细虚线装饰，这一下停顿玩家看得见、国界早几百毫秒
   * 到却没人察觉。现在与 stage2（岸浪/小地图）、stage3（A* 与商船）同一套节奏：
   * 地图画出来、装饰补完、主线程真空闲了再取再挂；3D 视图自己会取（同一份
   * Promise，Map3DView boot 里调 fetchBordersGeojson），切回 2D 时已在手里。
   */
  useEffect(() => {
    if (!stage3 || geoData.borders) return
    let alive = true
    fetchBordersGeojson()
      .then(borders => {
        if (alive && borders) setGeoData(prev => (prev.borders ? prev : { ...prev, borders }))
      })
      .catch(() => { /* 国界线加载失败就不显示，不影响地图 */ })
    return () => { alive = false }
  }, [stage3, geoData.borders])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  // 3D chunk / 组件装配失败后的重试代数；只影响懒加载实例，不碰玩家存档。
  const [map3dEpoch, setMap3dEpoch] = useState(0)
  /**
   * land.geojson 是否已经到手。
   *
   * 【为什么要有这个】
   * 切视图时（3D → 2D）effect 会重跑、再次调 loadData()。
   * 若那时又把 loading 拉起来，**整棵地图子树会卸载再挂载**——
   * Leaflet 地图重建、视野回到默认，玩家看到的是"切回 2D 后画面闪一下"。
   * 而 land.geojson 是**同一个已 resolve 的 Promise**（全局只请求一次），
   * 根本不需要重新"加载中"。
   */
  const geoLoadedRef = useRef(false)

  /**
   * 地图内容能不能挂载。
   *
   * 两个条件都要满足：
   *   ① 渲染数据到了（land.geojson）——否则画不出陆地；
   *   ② 航线几何**有结论**（掩码到位，或确认拿不到）。
   *
   * ②是本轮加的，理由见上面 landDataReady 那段注释：
   * 几何消费者在挂载那一刻就算几何，掩码没到位时算出来的是横穿陆地的直线，
   * 而且被 memo 记住后不会自己纠正。
   */
  const geoSettled = landDataReady || landDataFailed
  const mapReady = geoSettled && !loading

  const loadData = useCallback(async () => {
    // 已经有 land.geojson 时**不要**再把 loading 拉起来（切视图回来会闪一下，理由见 geoLoadedRef）
    if (!geoLoadedRef.current) setLoading(true)
    try {
      // 注意：这里不再加载 ocean.geojson。
      // 那份文件在仓库里就是截断的（354112B，JSON 解析直接失败），
      // 而它原本只给海洋区叠一层 18% 的绿色微调——海面的表达已由
      // 手绘海浪纹理（sea-tile.png）承担，这层微调只会把海洗浑。
      // 一个永远加载失败的图层，除了白占 350KB 带宽没有任何价值。
      //
      // 同样不再加载 coastline.geojson：它的坐标 99.5% 与 land 重复，
      // 海岸线改由 land 多边形自己描边（见 landStyle 注释）。
      // 地图数据因此从 4MB 降到 1.9MB，「绘制航海图...」的等待从 37 秒降到个位数。
      // 国界（626KB）不再和陆地一起等。
      //
      // 两者原来挂在同一个 Promise.allSettled 上，意思是**国界没到，地图就是空白**——
      // 而国界只是一层细线装饰，陆地多边形才是这张图的骨架。
      // 现在陆地一到就画，国界随后淡入：首屏少等 626KB（约占加载数据的 20%）。
      //
      // 【第 34 轮：这里不再等海陆掩码——等它没用】
      // 上一轮在这里加了 loadLandData()，以为「地图内容晚点挂载、几何就是真的」。
      // 实测改完探针仍测到 439/4035/1971/137（退化直线），因为
      // **loading 遮罩只是盖在上面的一个覆盖层，它不阻止子组件挂载**：
      // `<MapContainer>` 及其子组件（RouteLine / NpcShips2D）在 2D 分支里立刻挂载。
      //
      // 真正管用的是**消费者侧**：地图内容在几何有结论之后才挂载（见下面的 mapReady）。
      // 这里只管渲染数据（land.geojson），掩码是碰撞检测那条线的事，两边不互相等。
      const land = await fetchLandGeojsonForRender().catch(() => null)
      geoLoadedRef.current = !!land
      // 国界不清空：切视图回来时它已经在手里了，清掉再重取只会让边界层闪一下
      setGeoData(prev => ({ land, borders: prev.borders }))
      if (!land) {
        setLoadError(true)
        setLoading(false)
        return
      }
      setLoading(false)
      /*
       * 地图已经画出来了，玩家也确实进了游戏 —— 这时再考虑后台把 3D 那块取回来
       * （910KB：Map3DView 80KB + three 729KB）。`prefetch3DLater` 自己会等 6 秒、
       * 等空闲，并按 saveData / effectiveType 决定要不要取。
       */
      prefetch3DLater()
      // 国界不在这里取（第 27 轮：挪到 stage3 之后的空闲，见上面 preparedBorders 下面那段）
    } catch {
      setLoadError(true)
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // 碰撞检测要的数据在两种视图下都得要（航线避让靠它）
    //
    // loadLandData() resolve 时**航线几何缓存已经清完**（见 landCheck 里的
    // await），所以这一刻起算出来的弧长才是避陆后的真实航程。
    // 主屏常驻的「下一站」指引等这个标志才显示里程——在那之前它宁可空着，
    // 也不显示一个少报 49% 的直线距离。
    //
    // 【第 33 轮：失败时不再置位】
    // 掩码加载失败 → 航线退化成直线（横穿陆地的几何）。
    // 原来这里 catch 里也置 true，理由是「别永远卡在空状态」，
    // 但那等于**允许界面报一个错的里程**——同一个问题在掮客卡上更贵：
    // 埃尔米纳→里斯本会报 2157 海里（真值 2903，差 35%）。
    // 船照样能开（退化路径不卡死玩家），所以失败只是"不报数字"，不是"不能玩"。
    //
    // 【第 34 轮：失败也是「有结论」，地图照常出来】
    // 这里除了把就绪标志留在 false，还要置「失败」标志：
    // 几何**有结论了**（结论是「只能走直线」），地图内容可以挂载——
    // 否则玩家会永远卡在「绘制航海图...」，一个可选文件拿不到就把游戏锁死。
    // 但里程/天数仍然一律不报（数据确实没有）。
    loadLandData().then(() => setLandDataReady(true)).catch(() => {
      // 掩码加载失败：碰撞检测被禁用，航线退化成直线 → 就绪标志保持 false，
      // 界面上所有里程/天数一律不报（宁可空着，也不报错数字）。
      setLandDataReady(false)
      setLandDataFailed(true)
    })
    // 渲染数据只有 2D 视图需要；3D 视图自己取（且与碰撞检测共用同一个 Promise）
    if (renderMode === '2d') loadData()
  }, [loadData, renderMode, setLandDataReady, setLandDataFailed])

  return (
    <div className="relative" style={{ width: '100%', height: '100%' }}>
      {/* 视图切换：2D 矢量海图 / 3D 立体海图

          【为什么是 top-14 而不是 top-3】顶栏 TimelineBar 是 top-0/h-12（48px）
          且压在更上层。这个按钮原先放 top-3（12px）、高 30px，整个落进顶栏
          覆盖范围里——玩家根本看不见、点不到，反馈"我还是没看到 3D"。
          之前的 e2e 之所以全绿，是因为脚本直接调 btn.click() 绕过了命中测试。
          现在躲到 56px（顶栏下方），右侧侧栏按钮是垂直居中排布，不会撞上。 */}
      <button
        type="button"
        onClick={() => setRenderMode(renderMode === '3d' ? '2d' : '3d')}
        /*
         * 意图预取：悬停 / 聚焦 / 手指按下就把 Map3DView + three.js 取回来。
         * 实测"点下去才取"要等 5316ms（本机）/ 10490ms（慢 4G），其中约 5.2 秒是下载。
         * 是否真的取由 `shouldPrefetch3D` 按 saveData / effectiveType 决定。
         */
        onPointerEnter={prefetch3D}
        onFocus={prefetch3D}
        onTouchStart={prefetch3D}
        className="absolute top-14 right-3 z-[900] px-3 py-1.5 rounded text-xs font-serif
                   bg-[#1b1408]/95 border border-[#8b6f3e]/70 text-[#e8d4a8]
                   shadow-[0_2px_8px_rgba(0,0,0,0.55)]
                   hover:bg-[#2a1f0c] active:scale-95 transition-colors"
        title={renderMode === '3d' ? '切回 2D 平面海图' : '切换到 3D 立体海图'}
        data-testid="map-mode-toggle"
      >
        <span className="inline-flex items-center gap-1.5">
          {renderMode === '3d'
            ? <><MapIcon size={14} aria-hidden="true" />2D 海图</>
            : <><Compass size={14} aria-hidden="true" />3D 海图</>}
        </span>
      </button>

      {renderMode === '3d' ? (
        // 懒加载：three.js 有 500KB，静态 import 会把它拖进主包、
        // 让首屏下载量涨一大截。2.5D 是可选视图，不该为此买单。
        // 边界同时兜住「chunk 下载失败」与「组件渲染抛错」：这两种失败发生在
        // Map3DView 自己的 boot().catch 之外，不能只靠内部 loading 状态机。
        <MapErrorBoundary
          onRetry={() => setMap3dEpoch((n) => n + 1)}
          onSwitchTo2D={() => setRenderMode('2d')}
        >
          <LazyMap3DView key={map3dEpoch} />
        </MapErrorBoundary>
      ) : (
        <>
          {!mapReady && (
            <div className="absolute inset-0 z-10 flex items-center justify-center text-[#5a3e1a] font-serif" style={{ fontSize: 18, letterSpacing: 3, background: 'linear-gradient(180deg, #e8d4a8 0%, #d4b884 50%, #e8d4a8 100%)' }}>
              <div className="text-center">
                <Sailboat size={36} className="mx-auto mb-4 text-gold-600" strokeWidth={1.2} style={{ animation: 'loadPulse 1.5s ease-in-out infinite' }} aria-hidden="true" />
                <div>绘制航海图...</div>
              </div>
            </div>
          )}

          {loadError && (
            <div className="absolute bottom-4 left-4 z-10 bg-danger-900/85 text-danger-200 px-3 py-1.5 rounded text-xs font-serif">
              GeoJSON 数据加载失败，地图将以简化模式显示
            </div>
          )}

          {/*
            【第 34 轮：地图内容等「几何有结论」才挂载】
            这一层是本轮修复的落点。下面挂着的每一个几何消费者
            （RouteLine 的候选航线虚线、NpcShips2D 的商船航线）都会在**挂载那一刻**
            算一次航线几何——而掩码没到位时那几何是横穿陆地的大圆直线，
            而且被 memo/ref 记住后**永远不会自己纠正**。

            所以这里把整棵地图子树挂在 mapReady 后面：
            mapReady = 渲染数据到了 **且** 几何有结论（就绪或确认失败）。
            于是玩家永远看不到一条横穿陆地的航线，商船也不会沿着直线开一整局。

            代价：掩码没到位时地图晚一点出现（生产环境掩码压完 48KB，
            与 380KB 的 land.geojson 并行下载，通常反而先到 → 感知不到延迟）。
            掩码确认失败时地图照常出现（几何退化成直线，但游戏能玩）。
          */}
          {mapReady && (
          <MapErrorBoundary>
            {/* 海面底色/纹理（航季与暴风雨的订阅收在 SeaBackdrop 里，日结不再重渲染整棵地图） */}
            <SeaBackdrop />
            {/*
              【海面第二层：只做暗角，不做光斑】
              第一版在这层放了两个大椭圆亮斑（想模拟"光从左上打过来"），
              截图一看是两团边界可辨的浅色雾 —— 海面上出现"云影"比均匀更假。
              海面高频做过 4 次都失败（贴图=方格布、正弦=灯芯绒），
              这一层就只保留**唯一一件确定无害的事**：四周压暗。
              它给整张图一个"纸放在桌上"的边界，越靠里越亮。
            */}
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                background:
                  'radial-gradient(ellipse 118% 96% at 50% 46%, transparent 40%, rgba(4,12,20,0.34) 100%)',
              }}
              aria-hidden="true"
            />
            <MapContainer
              center={mapCenter}
              zoom={mapZoom}
              style={{
                width: '100%',
                height: '100%',
                backgroundColor: 'transparent',
              }}
              /*
               * 【为什么关掉 Leaflet 自带的缩放按钮】
               * 它固定渲染在左上角 z-index 1000 的 control 角里，但整块地图容器
               * 是 z-index 0（层叠上下文），而顶栏是 50 —— 那两个 +/- 按钮
               * **一直压在我们的木梁下面，玩家从来没看见过**。
               * 对比度审计把它抓了出来：16px 粗体的「+」是 rgb(77,53,24) 压在
               * rgb(28,19,9) 上，1.6:1。既然不可见也没人用过，就直接不建。
               * 缩放本身走滚轮/双指捏合（见 useKeyboardControls 与 Leaflet 默认手势），
               * 3D 视图另有自己的缩放手势。
               */
              zoomControl={false}
              minZoom={2}
              maxZoom={10}
              attributionControl={false}
            >
              {geoData.land && (
                <>
                  <CoastalPaneGate />
                  {/* 浅滩光晕：在陆地**下面**叠一叠由粗到细的浅蓝描边，
                      陆地的填充会盖住内侧，只留海岸外侧那一圈——模拟近岸浅水。

                      【为什么从 3 层改成 7 层】
                      三层时每一级的透明度跨步太大（0.10 / 0.15 / 0.22），
                      6 倍放大下能数出三条等宽色带，像地形等高线的"梯田"，
                      而且最外一道是硬边——深蓝直接跳进青绿，读起来像荧光笔描边。
                      层数加密、每层透明度摊薄之后，相邻两级只差 1~2 个色阶，
                      叠加出来的就是连续的水深过渡。

                      【色相为什么从 #9fd3c6 换成 #7fa3bd】
                      原来那个是薄荷青绿（G≈B），而海面是深蓝（B 明显高于 G）。
                      近岸浅水应该是"同一族颜色更亮"，不是换一种颜色——
                      青绿压在深蓝上，海和岸之间像被画了一条荧光带。
                      现在只提亮、不换色相：RGB 三个通道同向抬高，B 仍然最高。

                      【为什么外圈只给 0.05】
                      描边是**居中**画的，一半被陆地盖住，所以露出来的最外侧
                      就对应权重最大的那一层。它决定"海与浅滩交界有多生硬"，
                      必须极淡；真正厚的水色由内侧几层叠出来。 */}
                  {preparedMajorLand.length > 0 && SHALLOW_WIDTHS.map((w, i) => (
                    <PreparedGeoJSON
                      key={`shallows-${w}`}
                      data={preparedMajorLand}
                      pane={COASTAL_PANE}
                      style={SHALLOW_STYLES[i]}
                      interactive={false}
                    />
                  ))}
                  {/* 岸边浪线：surf pane z=399，在浅滩(398)之上、陆地(400)之下 —— 描边居中画，
                      落进陆地的那半截被陆地填色自动盖住，只留海面外侧一道白沫。
                      强弱与推进速度都绑风速（weather.windSpeed），与航速同源。
                      【第 26 轮：挪到第二段挂载】它自住 surf pane（z=399 仍低于 overlay 400，
                      压序不靠 DOM 兄弟次序），所以可以晚于陆地一帧进 DOM。1,420 条虚线 path
                      约占首帧 path 总数（3,418）的四成：剖析版时间线里首帧 UpdateLayoutTree
                      3,186 元素 25.7ms + Layout 3,229 对象 24.8ms，少掉这四成让"陆地第一眼"
                      少做约四成的样式/布局/建层工作；白沫在地图画出后的下一个宏任务补上
                      （与 MiniMap/TerrainDecor 同一拍，见 stage2 注释）。 */}
                  {stage2 && <SurfLine land={geoData.land} />}
                  {/* className="land-layer"：whenMapDrawn 的唯一判据（合并成多环 path 后
                      条数不再是 1,420，不能再用 >100 条来认"陆地进 DOM"） */}
                  <PreparedGeoJSON key="land" data={preparedLand} style={landStyleFor} interactive={false} className="land-layer" />
                </>
              )}

              {stage3 && preparedBorders.length > 0 && (
                <PreparedGeoJSON key="borders" data={preparedBorders} style={bordersStyle} interactive={false} />
              )}

              {/* 经纬网 + 边缘度数：自带 z=340 的 pane（网线）与 z=520（度数）。
                  挂在等角线**之前**：线在同一片海上但更淡 —— 先有经纬度，
                  玩家才知道自己站在哪个风带里（风带分界就是 ±30°）。 */}
              <Graticule />
              {/* 气候线：回归线与极圈（自建 z=345 线 / z=522 名字）。
                  它们和网格**不重合**（23.4362° / 66.5638° 都不是整数度），
                  所以是独立一层；暖色虚线 + 名字写在线上，与冷色网格分开。 */}
              <ClimateLines />
              {/* 等角航线网：自带 z=380 的 pane，低于 overlayPane(400) 的陆地填充，
                  所以压到陆地上的那半截会被自动盖住，只留海面部分 */}
              <RhumbLines />
              <LandPaperPattern />
              <MapHandleBridge />
              <MapController />
              {/* 季节性海上现象：这一季的这片水（见 data/seaPhenomena）——
                  纯展示、不吃点击；画在底图之上、船与港口之下 */}
              <SeaPhenomena />
              {/* 右下角比例尺：长度从当前投影量出来（见 ScaleBar 的注释） */}
              <ScaleBar />
              {/* 航程圈（底栏开关）：半径 = 每日航程 × 天数，与出航计划同一个函数 */}
              <VoyageRings />
              <MapClickHandler />
              {/* 光标读数：指哪儿读哪儿（度分 + 气候带）。只改 DOM 不进 state —— 
                  mousemove 逐像素来，重渲染会把航速帧率吃掉 */}
              <CursorCoords />
              <OceanLabels />
              {/* 第 30 轮：港口名（Tooltip）随 stage2 挂载——初始提交里它的
                  `_setPosition` 强制布局要 29ms（见 PortMarker 文件头注释） */}
              <PortMarker namesReady={stage2} />
              {/*
                第二段：装饰层与航线（见上方 stage2 的注释）。
                不挡"看见地图"，等 `whenMapDrawn` 之后的下一个宏任务再挂。
              */}
              {stage2 && (
                <>
                  {/* 地形符号：山丘/树丛。挂在自定义 terrainPane(z=450)，
                      压在陆地之上、港口标记(z=600)之下 */}
                  <TerrainDecor geojson={geoData.land} />
                  {/* 右上角小地图：全世界轮廓 + 当前视野框，点击跳转 */}
                  <MiniMap land={geoData.land} />
                  {/* 传说海域：开局国别对应的那一个神话坐标（开到附近就兑现一次） */}
                  <NationLegend />
                  {/* 国别航路：下一段要去哪个港（菱形 + 段号），走完一段就跳到下一个 */}
                  <NationStory />
                  {/* 古海图（学者公会 90 档）：纸上的虚线墨圈，标出最近的未至之地。
                      放在 PortMarker 之后：它只是"图上的墨"，不该压住任何能点的东西 */}
                  <OldChartMarks />
                  {/* 海面漂流物：可点的木桶/货箱/零钱/瓶中信（见 data/debris） */}
                  <SeaDebris />
                  {/* 海上遗物：半埋在海里的历史/神话实物（见 data/relics） */}
                  <SeaRelics />
                </>
              )}
              {/*
                第三段：要跑 A* / 建几十个 Marker 的三块（见上方 stage3 的注释）。
                仍放在玩家船之前：NpcShips2D 的商船要压在 ShipAnimation 下面。
              */}
              {stage3 && (
                <>
                  <MapOverlays />
                  <RouteLine />
                  <NpcShips2D />
                </>
              )}
              <ShipAnimation />
            </MapContainer>
          </MapErrorBoundary>
          )}
        </>
      )}

      {/* sky 只在 2D 开：2.5D 是自己算光照的，再叠一层色片会变成两套昼夜叠加 */}
      <VintageMapOverlay dimmed={renderMode === '3d'} sky={renderMode !== '3d'} />
    </div>
  )
}

/* 无 props：父级（MainMap）重渲染不触发地图树重协调；mapStore 自身订阅照常生效 */
export default memo(MapViewInner)
