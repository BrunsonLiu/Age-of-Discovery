/**
 * 地图 GeoJSON 的**共享取数入口**。
 *
 * 【为什么要单独立一个模块】
 * land.geojson 已经有 `landCheck.fetchLandGeojsonForRender()` 做单一 Promise，
 * 但 borders 在 2D 的 MapView 里原先直接 fetch。现在 3D 也要用它——如果两边
 * 各 fetch 一次，同一份数据就在网络上白跑两趟。这里的做法和 land 一致：
 * **模块级缓存 Promise**，谁先调用谁发请求，后来者直接复用同一个 Promise。
 *
 * 【2026-12-15：传输格式改成差分整数 `borders.pack.json`】
 * 原文件 borders.geojson 是 625KB 原始 JSON / gzip 125KB，390 个要素每个都挂着
 * 几十个渲染层从不读的 Natural Earth 属性字段与 bbox，坐标却只到 3 位小数。
 * 打包（scripts/pack_borders.mjs）后 raw 142KB / **gzip 54KB（-57%）**，逐点无损；
 * 解码在 `unpackBorders`，返回的仍是 GeoJSON FeatureCollection，下游一行不改。
 * 旧的 borders.geojson 留在仓库里当可读源，**运行时不再请求它**。
 *
 * 【失败怎么办】国界线是装饰性图层，缺了不影响玩法。所以失败时返回 null，
 * 调用方跳过该图层即可——不能因为一个装饰图层把整个地图搞崩。
 */

import type { BordersPack } from './bordersPack'

export type { BordersPack }

/**
 * 国界线的类型。
 * 直接用 GeoJSON.FeatureCollection —— @types/geojson 已在项目里，
 * 2D 的 MapView 也用同一套类型（GeoJsonObject），两边保持一致。
 */
export type BordersGeoJson = GeoJSON.FeatureCollection

/**
 * 解码 `borders.pack.json` → GeoJSON FeatureCollection（逐点无损）。
 *
 * 每条线是 `[x0,y0, dx,dy, ...]`（整数 = 度 × 1000）。
 * 要素原来的几何类型由线的条数还原：1 条 → LineString，≥2 条 → MultiLineString
 * （原始数据正好 388 条 LineString + 2 条 MultiLineString，逐要素一致）。
 * properties 传空对象：2D/3D 的国界样式都是统一描边，从不按属性区分。
 */
export function unpackBorders(pack: BordersPack): BordersGeoJson {
  const scale = pack.s
  const features = pack.f.map((lines) => {
    const coords = lines.map((arr) => {
      const pts: number[][] = []
      let x = 0
      let y = 0
      for (let i = 0; i + 1 < arr.length; i += 2) {
        if (i === 0) { x = arr[0]; y = arr[1] }
        else { x += arr[i]; y += arr[i + 1] }
        pts.push([x / scale, y / scale])
      }
      return pts
    })
    return {
      type: 'Feature',
      properties: {},
      geometry: coords.length === 1
        ? { type: 'LineString', coordinates: coords[0] }
        : { type: 'MultiLineString', coordinates: coords },
    } as GeoJSON.Feature
  })
  return { type: 'FeatureCollection', features }
}

let bordersPromise: Promise<BordersGeoJson | null> | null = null

/**
 * 取国界线（borders.pack.json → GeoJSON）。
 * 全局只发一次请求；失败返回 null（调用方跳过该图层）。
 */
export function fetchBordersGeojson(): Promise<BordersGeoJson | null> {
  if (bordersPromise) return bordersPromise
  bordersPromise = fetch(`${import.meta.env.BASE_URL}data/borders.pack.json`)
    .then(r => {
      if (!r.ok) throw new Error(`borders.pack.json ${r.status}`)
      return r.json() as Promise<BordersPack>
    })
    .then(pack => unpackBorders(pack))
    .catch(err => {
      console.warn('国界线数据加载失败，该图层将不显示', err)
      return null
    })
  return bordersPromise
}
