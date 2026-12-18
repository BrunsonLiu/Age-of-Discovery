import { useEffect, useMemo } from 'react'
import { useMap } from 'react-leaflet'
import L from 'leaflet'
import type { PreparedFeature } from '@/utils/preparedGeoJson'

export type PreparedStyle = L.PathOptions | ((feature?: GeoJSON.Feature) => L.PathOptions)

type Props = {
  data: PreparedFeature[]
  style: PreparedStyle
  pane?: string
  interactive?: boolean
  /** 给这一组 path 加 class（`whenMapDrawn` 靠 `land-layer` 认「陆地已进 DOM」） */
  className?: string
}

/** Leaflet 内部字段：构造完再直接写，跳过构造函数的逐点转换（见下） */
type RawPath = L.Path & {
  _latlngs: unknown
  _bounds: L.LatLngBounds
  feature?: GeoJSON.Feature
}

/**
 * 【第 27 轮：大数据集按样式合并成多环 path】
 *
 * 陆地 1,420 个 Feature（60,669 点）、岸浪同量、国界 390 段，此前是 **一 Feature
 * 一个 `<path>`**：4G 挂载提交 133.6ms 里相当一部分是逐条建图层对象、逐条写 DOM，
 * 随后样式/布局（UpdateLayoutTree 1,763 元素 21.1ms + Layout 1,806 对象 20.1ms）
 * 也按 path 条数线性涨。而 SVG 的 `<path>` 本来就支持一条 path 里放多个子路径
 * （Leaflet 的 MultiPolygon / MultiLineString 就是一个 Feature 一条 path）——
 * 把这些样式相同的 Feature 合并成「每条 path 若干个环」，几何一点不变：
 *   · 只合并 **interactive === false** 的图层（合并后没有逐 Feature 的 `feature`
 *     挂载与事件目标；可交互图层保持一 Feature 一 path）；
 *   · 只合并 **解析后样式完全相同** 的相邻批次（陆地按 featureArea < 0.3 分两档
 *     描边，两档各合各的，不串样式）；
 *   · 按点数分块（`MERGE_MAX_POINTS`），不让某一条 path 的 `d` 长到几万点；
 *   · 纬度/经度、去掉闭合尾点的口径、`_bounds` 全沿用 preparedGeoJson 的产物，
 *     DOM 里的子路径集合与合并前逐字相同（`_cmp_paths` 对拍见第 27 轮记录）。
 * 小数据集（< MERGE_MIN 个 Feature，如 12 层浅滩的 15 块）仍走一 Feature 一 path。
 */
const MERGE_MIN = 64
const MERGE_MAX_POINTS = 8000

type MergeChunk = {
  kind: 'poly' | 'line'
  style: L.PathOptions
  /** 合并后的 latlngs：poly 是「多边形 → 环」两层嵌套，line 是「线 → 点」一层嵌套（与 Multi* 同形） */
  parts: unknown[]
  points: number
  minLat: number
  maxLat: number
  minLng: number
  maxLng: number
  valid: boolean
}

type MergedLayer = {
  kind: 'poly' | 'line'
  opts: L.PolylineOptions
  latlngs: unknown
  bounds: L.LatLngBounds
}

/**
 * 把逐 Feature 的 prepared 列表按「同类型 + 同样式」合并、按点数分块。
 * 返回 null 表示这组数据不合并（小数据集或可交互图层），调用方走逐 Feature 路径。
 */
function mergeByStyle(
  data: PreparedFeature[],
  style: PreparedStyle,
  pane: string | undefined,
  interactive: boolean,
  className: string | undefined,
): MergedLayer[] | null {
  if (interactive || data.length < MERGE_MIN) return null
  const chunks: MergeChunk[] = []
  const open = new Map<string, MergeChunk>()
  for (const item of data) {
    if (!item.kind) continue
    // 空几何（0 点）在 Leaflet 里也是一条空 path，合并没有可见内容，跳过
    if (item.points === 0) continue
    const s = (typeof style === 'function' ? style(item.feature) : style) ?? {}
    const key = item.kind + '|' + JSON.stringify(s)
    let cur = open.get(key)
    if (!cur || cur.points + item.points > MERGE_MAX_POINTS) {
      cur = {
        kind: item.kind,
        style: s,
        parts: [],
        points: 0,
        minLat: Infinity,
        maxLat: -Infinity,
        minLng: Infinity,
        maxLng: -Infinity,
        valid: false,
      }
      open.set(key, cur)
      chunks.push(cur)
    }
    if (item.multi) {
      for (const part of item.latlngs as unknown[]) cur.parts.push(part)
    } else {
      // 单个 Polygon 的 latlngs 是「环 → 点」；包一层变成「多边形 → 环」才与 MultiPolygon 同形
      cur.parts.push(item.latlngs)
    }
    cur.points += item.points
    if (item.bounds.isValid()) {
      const sw = item.bounds.getSouthWest()
      const ne = item.bounds.getNorthEast()
      if (sw.lat < cur.minLat) cur.minLat = sw.lat
      if (ne.lat > cur.maxLat) cur.maxLat = ne.lat
      if (sw.lng < cur.minLng) cur.minLng = sw.lng
      if (ne.lng > cur.maxLng) cur.maxLng = ne.lng
      cur.valid = true
    }
  }
  const out: MergedLayer[] = []
  for (const c of chunks) {
    if (c.parts.length === 0) continue
    const opts = {
      ...c.style,
      pane,
      interactive,
      ...(className ? { className } : {}),
    } as L.PolylineOptions
    out.push({
      kind: c.kind,
      opts,
      latlngs: c.parts,
      bounds: c.valid
        ? L.latLngBounds([c.minLat, c.minLng], [c.maxLat, c.maxLng])
        : new L.LatLngBounds([]),
    })
  }
  return out
}

/**
 * 用预转换好的 `L.LatLng` 环建图层，替代 react-leaflet 的 `<GeoJSON>`。
 *
 * 形状与 Leaflet 的 `geometryToLayer` 一一对应：Polygon/MultiPolygon 一个 Feature
 * 一个 `L.Polygon`（MultiPolygon 是嵌套环，仍只产出一条 `<path>`），LineString/
 * MultiLineString 是 `L.Polyline`；`layer.feature` 挂回原对象；样式按 Feature 回调。
 * 生命周期也与 react-leaflet 相同：渲染期建图层，effect 里加进地图，卸载时移除。
 * （大数据集合并成多环 path 见上方 `mergeByStyle`。）
 *
 * 【为什么用 `L.Polygon([])` 再写 `_latlngs`/`_bounds`，而不是 `L.polygon(latlngs)`】
 * 构造函数会走 `_convertLatLngs`：对环里每个点 `toLatLng`（instanceof 检查）再
 * `this._bounds.extend(pt)`。浅滩 12 层共享同一组 LatLng，那 12 层就把 15 环 × 31,038 点
 * 再扫了两遍 —— 剖析版 M5-PREP 里 `extend <- _convertLatLngs` 8.3ms、`_convertLatLngs`
 * 6.7+4.9ms。`preparedGeoJson.ts` 已经把 Leaflet 口径下的 `latlngs`（多边形去闭合尾点）
 * 与 `bounds` 一次算好，这里空数组构造只是拿一份带默认 options 的图层对象，
 * 随后直接落值，结果与 `new L.Polygon(latlngs, opts)` 的 `_latlngs`/`_bounds` 逐项相同。
 */
export function PreparedGeoJSON({ data, style, pane, interactive = true, className }: Props) {
  const map = useMap()
  const group = useMemo(() => {
    const g = L.layerGroup()
    const merged = mergeByStyle(data, style, pane, interactive, className)
    if (merged) {
      for (const m of merged) {
        const layer = m.kind === 'poly' ? new L.Polygon([], m.opts) : new L.Polyline([], m.opts)
        const raw = layer as unknown as RawPath
        raw._latlngs = m.latlngs
        raw._bounds = m.bounds
        g.addLayer(layer)
      }
      return g
    }
    for (const item of data) {
      if (!item.kind) continue
      const s = typeof style === 'function' ? style(item.feature) : style
      const opts = { ...(s ?? {}), pane, interactive, ...(className ? { className } : {}) } as L.PolylineOptions
      const layer = item.kind === 'poly' ? new L.Polygon([], opts) : new L.Polyline([], opts)
      const raw = layer as unknown as RawPath
      raw._latlngs = item.latlngs
      raw._bounds = item.bounds
      raw.feature = item.feature
      g.addLayer(layer)
    }
    return g
  }, [data, style, pane, interactive, className])

  useEffect(() => {
    group.addTo(map)
    return () => { map.removeLayer(group) }
  }, [map, group])

  return null
}
