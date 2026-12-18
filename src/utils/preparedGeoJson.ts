/**
 * 把 GeoJSON 的坐标数组一次性转成 `L.LatLng` 环 + 经纬度 bbox，并按 Feature 缓存，供多个图层复用。
 *
 * 【为什么要做这件事（2026-12-18 实测，4G 剖析版 390×844）】
 * 冷启动地图挂载那条 224ms 长任务里，Leaflet 把 GeoJSON 转成图层时逐点 `new LatLng`：
 *   coordsToLatLngs 14.1 + coordsToLatLng 7.7 + LatLng 5.1 + isFlat 6.0 + extend 4.6
 *   + toLatLng 4.6 + _convertLatLngs 3.4 = 约 45ms，另有 GC 46ms（短命对象太多）。
 * 而同一份几何被反复转换了十几遍：
 *   · 浅滩 12 层各自对 `majorLand`（15 环 / 31,038 点）转一遍 → 37 万次 new LatLng；
 *   · 岸浪与陆地各自对全量 `land`（1,420 块 / 60,669 点）各转一遍 → 12 万次；
 * 一份坐标本只需要一组 LatLng。这里把「几何坐标 → LatLng 环」抽成纯函数并缓存：
 *   · 浅滩 12 层共用 `majorLand` 的一组 LatLng（`buildMajorLand` 从 `land` 里挑出的
 *     Feature 对象与 `land` 是同一个引用 → 逐 Feature 缓存直接命中，**额外转换 0 次**）；
 *   · 岸浪与陆地共用同一组全量 LatLng。
 * 图层本身仍是各自独立的 `L.Polygon` / `L.Polyline`（path 数量、样式、pane、DOM 顺序
 * 与 Leaflet 的 GeoJSON 完全一致），只省掉重复的坐标转换与分配。
 *
 * 【同一份产物第二轮的实测：`L.polygon(latlngs)` 构造函数仍会再扫一遍】
 * 剖析版 M5-PREP 里 `coordsToLatLngs/coordsToLatLng` 消失了，但 `extend <- _convertLatLngs`
 * 8.3ms、`proto._convertLatLngs` 6.7+4.9ms 还在：`L.Polygon` 的构造函数对传进去的
 * 每个环逐点 `toLatLng`（instanceof 检查）并 `_bounds.extend`，12 层浅滩又把 37 万个点
 * 扫了两遍。所以这里顺带把 Leaflet 自己会算出来的两样东西也备好：
 *   · `latlngs`：**已按 Leaflet 口径处理完**的嵌套数组。对 Polygon/MultiPolygon 的每个环，
 *     若尾点与首点重合则去掉尾点（`Polygon._convertLatLngs` 的 pop），保证直接赋给
 *     `layer._latlngs` 的结果与 `new L.Polygon(coords)` 逐点相同；
 *   · `bounds`：所有顶点（含闭合重复点，与 Leaflet 先 extend 再 pop 的顺序一致）的
 *     `L.LatLngBounds`，即 `layer._bounds` / `getBounds()` 的值；空几何得到无效包围盒。
 * `PreparedGeoJSON.tsx` 构造图层后直接写 `_latlngs` / `_bounds`，跳过构造函数里的重复扫描。
 *
 * 【为什么不直接抽稀几何】实测 Douglas-Peucker 容差 0.05°（约 5km）也只从 3.1 万点降到
 * 1.06 万点（-66%），而 zoom 10 下 1px ≈ 0.0027°，0.05° 的偏移有十几个像素、浅滩内圈
 * 会明显脱离海岸。省的点数抵不上画质风险，不做。
 */
import L from 'leaflet'

export type PreparedFeature = {
  /** 原 GeoJSON Feature（作为 layer.feature 挂回去，事件/样式回调拿到的还是同一个对象） */
  feature: GeoJSON.Feature
  /** 'poly' = Polygon/MultiPolygon（用 L.Polygon），'line' = LineString/MultiLineString（用 L.Polyline） */
  kind: 'poly' | 'line' | null
  /** 已转好的 L.LatLng 嵌套数组（Polygon 环已按 Leaflet 口径去掉闭合重复尾点）；kind 为 null 时是 null */
  latlngs: unknown
  /** Leaflet `Polyline._bounds` 同口径的经纬度包围盒；空几何为无效包围盒（与 Leaflet 一致，不是 null） */
  bounds: L.LatLngBounds
  /** 顶点总数（去闭合尾点后）；合并小图层时按它分块（第 27 轮） */
  points: number
  /** 原几何是不是嵌套型（MultiPolygon / MultiLineString）：合并时决定 latlngs 怎么摊平 */
  multi: boolean
}

const EMPTY: PreparedFeature[] = []
const featureCache = new WeakMap<object, PreparedFeature>()
const dataCache = new WeakMap<object, PreparedFeature[]>()

type RingBox = { pts: L.LatLng[]; minLat: number; maxLat: number; minLng: number; maxLng: number }

/**
 * 与 Leaflet 的 coordsToLatLng 同一口径：GeoJSON 是 [lng, lat]，LatLng 是 (lat, lng)。
 * `dropClosing` 对应 `Polygon._convertLatLngs` 的「尾点等于首点就去掉」；
 * bbox 仍按全部原始点算（Leaflet 也是先 `extend` 再 pop，闭合点与首点重合不改 bbox）。
 */
function ringToLatLngs(ring: number[][], dropClosing: boolean): RingBox {
  const n = ring.length
  let minLat = Infinity
  let maxLat = -Infinity
  let minLng = Infinity
  let maxLng = -Infinity
  let outLen = n
  if (dropClosing && n >= 2) {
    const a = ring[0]
    const b = ring[n - 1]
    if (a[0] === b[0] && a[1] === b[1]) outLen = n - 1
  }
  const out = new Array<L.LatLng>(outLen)
  for (let i = 0; i < n; i++) {
    const c = ring[i]
    const lat = c[1]
    const lng = c[0]
    if (lat < minLat) minLat = lat
    if (lat > maxLat) maxLat = lat
    if (lng < minLng) minLng = lng
    if (lng > maxLng) maxLng = lng
    if (i < outLen) out[i] = new L.LatLng(lat, lng)
  }
  return { pts: out, minLat, maxLat, minLng, maxLng }
}

function prepareFeature(f: GeoJSON.Feature): PreparedFeature {
  const cached = featureCache.get(f)
  if (cached) return cached
  const g = f.geometry
  let kind: PreparedFeature['kind'] = null
  let latlngs: unknown = null
  let multi = false
  const rings: RingBox[] = []
  if (g) {
    if (g.type === 'Polygon') {
      kind = 'poly'
      const coords = g.coordinates as number[][][]
      const out = new Array<L.LatLng[]>(coords.length)
      for (let i = 0; i < coords.length; i++) {
        const r = ringToLatLngs(coords[i], true)
        out[i] = r.pts
        rings.push(r)
      }
      latlngs = out
    } else if (g.type === 'MultiPolygon') {
      kind = 'poly'
      multi = true
      const coords = g.coordinates as number[][][][]
      const out = new Array<L.LatLng[][]>(coords.length)
      for (let p = 0; p < coords.length; p++) {
        const poly = coords[p]
        const pr = new Array<L.LatLng[]>(poly.length)
        for (let i = 0; i < poly.length; i++) {
          const r = ringToLatLngs(poly[i], true)
          pr[i] = r.pts
          rings.push(r)
        }
        out[p] = pr
      }
      latlngs = out
    } else if (g.type === 'LineString') {
      kind = 'line'
      const r = ringToLatLngs(g.coordinates as number[][], false)
      rings.push(r)
      latlngs = r.pts
    } else if (g.type === 'MultiLineString') {
      kind = 'line'
      multi = true
      const coords = g.coordinates as number[][][]
      const out = new Array<L.LatLng[]>(coords.length)
      for (let i = 0; i < coords.length; i++) {
        const r = ringToLatLngs(coords[i], false)
        out[i] = r.pts
        rings.push(r)
      }
      latlngs = out
    }
  }
  // 与 `Polyline._setLatLngs` 一样：先 `new LatLngBounds()`，有顶点才 extend；空几何保持无效
  let minLat = Infinity
  let maxLat = -Infinity
  let minLng = Infinity
  let maxLng = -Infinity
  let points = 0
  for (let i = 0; i < rings.length; i++) {
    const r = rings[i]
    points += r.pts.length
    if (r.pts.length === 0 && !Number.isFinite(r.minLat)) continue
    if (r.minLat < minLat) minLat = r.minLat
    if (r.maxLat > maxLat) maxLat = r.maxLat
    if (r.minLng < minLng) minLng = r.minLng
    if (r.maxLng > maxLng) maxLng = r.maxLng
  }
  const bounds = minLat === Infinity
    ? new L.LatLngBounds([])
    : L.latLngBounds([minLat, minLng], [maxLat, maxLng])
  const prepared: PreparedFeature = { feature: f, kind, latlngs, bounds, points, multi }
  featureCache.set(f, prepared)
  return prepared
}

/**
 * 把 GeoJSON（FeatureCollection / Feature / 裸几何）准备成可复用的 Feature 列表。
 * 同一对象重复调用直接命中缓存；`buildMajorLand(land)` 挑出的 Feature 与 `land` 内的
 * Feature 是同一批对象，所以第二次准备只做 14 次数组查找、不构造任何 LatLng。
 */
export function prepareGeoJson(data: GeoJSON.GeoJsonObject | null | undefined): PreparedFeature[] {
  if (!data) return EMPTY
  const key = data as object
  const hit = dataCache.get(key)
  if (hit) return hit
  const out: PreparedFeature[] = []
  if (data.type === 'FeatureCollection') {
    for (const f of (data as GeoJSON.FeatureCollection).features) out.push(prepareFeature(f))
  } else if (data.type === 'Feature') {
    out.push(prepareFeature(data as GeoJSON.Feature))
  } else {
    out.push(prepareFeature({ type: 'Feature', properties: {}, geometry: data as GeoJSON.Geometry }))
  }
  dataCache.set(key, out)
  return out
}
