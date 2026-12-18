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
}

/** Leaflet 内部字段：构造完再直接写，跳过构造函数的逐点转换（见下） */
type RawPath = L.Path & {
  _latlngs: unknown
  _bounds: L.LatLngBounds
  feature?: GeoJSON.Feature
}

/**
 * 用预转换好的 `L.LatLng` 环建图层，替代 react-leaflet 的 `<GeoJSON>`。
 *
 * 形状与 Leaflet 的 `geometryToLayer` 一一对应：Polygon/MultiPolygon 一个 Feature
 * 一个 `L.Polygon`（MultiPolygon 是嵌套环，仍只产出一条 `<path>`），LineString/
 * MultiLineString 是 `L.Polyline`；`layer.feature` 挂回原对象；样式按 Feature 回调。
 * 生命周期也与 react-leaflet 相同：渲染期建图层，effect 里加进地图，卸载时移除。
 *
 * 【为什么用 `L.Polygon([])` 再写 `_latlngs`/`_bounds`，而不是 `L.polygon(latlngs)`】
 * 构造函数会走 `_convertLatLngs`：对环里每个点 `toLatLng`（instanceof 检查）再
 * `this._bounds.extend(pt)`。浅滩 12 层共享同一组 LatLng，那 12 层就把 15 环 × 31,038 点
 * 再扫了两遍 —— 剖析版 M5-PREP 里 `extend <- _convertLatLngs` 8.3ms、`_convertLatLngs`
 * 6.7+4.9ms。`preparedGeoJson.ts` 已经把 Leaflet 口径下的 `latlngs`（多边形去闭合尾点）
 * 与 `bounds` 一次算好，这里空数组构造只是拿一份带默认 options 的图层对象，
 * 随后直接落值，结果与 `new L.Polygon(latlngs, opts)` 的 `_latlngs`/`_bounds` 逐项相同。
 */
export function PreparedGeoJSON({ data, style, pane, interactive = true }: Props) {
  const map = useMap()
  const group = useMemo(() => {
    const g = L.layerGroup()
    for (const item of data) {
      if (!item.kind) continue
      const s = typeof style === 'function' ? style(item.feature) : style
      const opts = { ...(s ?? {}), pane, interactive } as L.PolylineOptions
      const layer = item.kind === 'poly' ? new L.Polygon([], opts) : new L.Polyline([], opts)
      const raw = layer as unknown as RawPath
      raw._latlngs = item.latlngs
      raw._bounds = item.bounds
      raw.feature = item.feature
      g.addLayer(layer)
    }
    return g
  }, [data, style, pane, interactive])

  useEffect(() => {
    group.addTo(map)
    return () => { map.removeLayer(group) }
  }, [map, group])

  return null
}
