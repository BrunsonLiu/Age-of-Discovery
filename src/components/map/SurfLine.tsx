import { useEffect, useMemo } from 'react'
import { useMap } from 'react-leaflet'
import { useGameStore } from '@/store/useGameStore'
import { surfDash, surfOpacity, surfStrength, surfWeight } from '@/utils/surf'
import { prepareGeoJson } from '@/utils/preparedGeoJson'
import { PreparedGeoJSON } from './PreparedGeoJSON'

/**
 * 岸边浪线：沿海岸画一道白沫。
 *
 * 【位置靠**渲染顺序**，不靠 z-index】描边是沿几何线居中画的，所以「落在陆地上」
 * 的那半截必须被陆地填色盖住，只留海面外侧那一道 —— 这就是浅水带用的同一个办法
 * （12 层由粗到细的描边，内侧被陆地吃掉，不需要任何几何裁剪）。
 *
 * 于是本组件在 MapView 里必须夹在 **浅水层之后、陆地之前**：
 *   · 排在浅水层**之后**，白沫才不被那 12 层叠起来的青蓝（约 45%）洗淡；
 *   · 排在陆地**之前**，内半边才被陆地填色盖住（否则整条海岸套一圈亮边，
 *     连陆地内侧也亮，读起来像"地图外框"而不是浪）。
 *
 * 【试过又换掉的做法】自建 `surf` pane、z=398（在陆地之下）：位置对，但它同时
 * 落在浅水层**之下** —— A/B 差分里"亮度 >30 的像素"只有 0.11%，白沫被洗掉大半。
 *
 * 【为什么是静态的】白沫沿虚线爬（`stroke-dashoffset` 动画）实测代价：
 * 同一台无头 Edge（软件渲染）里 60 → **10.2 fps**（关掉动画立刻回到 59.5，
 * 图层留着不掉帧）。责任不在虚线本身（1420 条虚线静态绘制 60.0fps），
 * 而在"整片 SVG 每帧重新光栅化"——放在 3400 条 path 的大 SVG 里尤其明显
 * （挪进独立 pane 也要掉到 48）。为一个 1~2 Hz 的装饰丢掉帧率不划算，
 * 所以改成静态：强弱仍由风速决定（线宽 / 亮度 / 白沫段疏密），只是不爬。
 * 这个文件里**没有** animation / keyframes —— 不是漏了。
 *
 * 【为什么挪进独立的 coastal pane】（2026-12-18 实测）
 * 原来岸浪和陆地、浅滩、国界同住 overlay-pane 那一棵 SVG。weather 一换代
 * （雾 12 节 → 32 节风暴），岸浪的线宽/亮度/虚线跟着变 —— 不管怎么改（Leaflet
 * 逐条 setStyle 11360 次 setAttribute，还是只写一个 CSS 变量），**只要这棵 SVG
 * 里有一条 path 的描边变了，整层（陆地的复杂路径 + 12 层浅滩粗描边 + 岸浪）就要
 * 整层重光栅化**：真 GPU 1920×1080 剖析版量得天气换代那一帧 **243.8ms**
 * （雾→风暴）/ **174.9ms**（风暴→晴）；单独改一次 `--surf-weight`、不经过日结，
 * 也会在 ~220ms 后出现 **160~200ms** 的单帧（`.workbuddy/_probe_cssvar.mjs`）。
 * 把强度临时钉成常量后这两拍都消失（`.workbuddy/_probe_wx_mut2.mjs`）。
 * 现在三层各住各的 pane，相对次序与原来完全一致：
 *   · 浅滩 12 层  coastal  pane  z=398   （MapView 建）
 *   · 岸浪 1420 条 surf     pane  z=399   （本组件建）
 *   · 陆地/国界/… overlay  pane  z=400   （Leaflet 自带）
 * 【z 必须是整数】试过 z=399.5 插空：CSS z-index 的计算值是整数，399.5 被取整成
 * 400，与 overlay-pane 同级且 DOM 在后 → 岸浪整条压在陆地上面（探针实测）。
 * 改岸浪只重画 surf 这一棵只有 1420 条虚线的 SVG（实测把浅滩和岸浪放同一 pane
 * 时仍要 130~145ms，所以再拆开；见 `.workbuddy/_probe_cssvar.mjs`）。
 * 同时 style 改为模块级常量（引用永不变，GeoJSON 建好后再也不 setStyle），
 * 强弱只往 surf pane 上写 3 个 CSS 变量，由 index.css 的 `.surf-line` 规则
 * 盖掉 Leaflet 写在 path 上的呈现属性（CSS 规则优先级高于呈现属性）。
 * 强弱公式仍是 utils/surf 同一套。
 */
const SURF_PANE = 'surf'

const SURF_STYLE = {
  className: 'surf-line',
  color: '#eef8fd',
  // 以下三个只是无风时的初值/兜底；运行期由 CSS 变量覆盖
  weight: surfWeight(0),
  opacity: surfOpacity(0),
  dashArray: surfDash(0),
  lineCap: 'round' as const,
  /*
   * 【第 41 轮：关掉填充】`L.Polygon` 默认 fill=true、fillOpacity 0.2，而这里只写了
   * color（描边色）没写 fillColor —— Leaflet 于是把 1,420 块陆地多边形整块填成 20%
   * 半透明白。这层填充在 surf pane（z=399）里，而上面 overlay pane（z=400）的陆地
   * 纸纹填充是不透明的（fillOpacity 1 + 纸纹贴图 RGB 无 alpha），**整块被盖住、
   * 一个像素都看不到**，却在每次缩放时跟着 9 条合并 path 一起送进 GPU 光栅。
   * 实测（1440×900 真 GPU 剖析版，跨页确定性截图对拍）：`fill:none` 与原来的
   * 像素差 mean 0.039~0.050、p99=1（只剩会动的船/粒子的抖动，逐像素肉眼无差）；
   * z5 setZoom(6) 的长帧 max 83 → 33。
   */
  fill: false,
}

export function SurfLine({ land }: { land: GeoJSON.GeoJsonObject | null }) {
  const map = useMap()
  const s = useGameStore((st) => surfStrength(st.weather.windSpeed))

  // 渲染期同步建 pane：下面的 GeoJSON 在渲染阶段就创建图层，pane 不存在会崩（同 RhumbLines）
  const paneReady = useMemo(() => {
    if (!map.getPane(SURF_PANE)) {
      const pane = map.createPane(SURF_PANE)
      pane.style.zIndex = '399'
      pane.style.pointerEvents = 'none'
    }
    return !!map.getPane(SURF_PANE)
  }, [map])

  useEffect(() => {
    const pane = map.getPane(SURF_PANE)
    if (!pane) return
    pane.style.setProperty('--surf-weight', String(surfWeight(s)))
    pane.style.setProperty('--surf-opacity', String(surfOpacity(s)))
    pane.style.setProperty('--surf-dash', surfDash(s))
  }, [map, s])

  // 与陆地共用同一组 LatLng（见 utils/preparedGeoJson）：这里只查缓存，不重复转换
  const prepared = useMemo(() => prepareGeoJson(land), [land])

  if (!land || !prepared.length || !paneReady) return null

  return (
    <PreparedGeoJSON
      key="surf"
      data={prepared}
      pane={SURF_PANE}
      style={SURF_STYLE as never}
      interactive={false}
    />
  )
}

export default SurfLine
