import { ports } from '@/data/ports'
import { loadSeaMask, loadPortChannels, isSeaMaskLoaded } from '@/utils/seaRoute'
import { unpackLand, type LandPack } from '@/utils/landPack'
import { pointInRingBanded } from './terrainDecor'

interface Polygon {
  rings: [number, number][][]
  bbox: { minLng: number; maxLng: number; minLat: number; maxLat: number }
}

let polygons: Polygon[] = []
let loaded = false
let loadingPromise: Promise<void> | null = null

const PORT_TOLERANCE_DEG = 0.6

function buildPolygonFromRings(rings: [number, number][][]): Polygon {
  const outer = rings[0] ?? []
  let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity
  for (const [lng, lat] of outer) {
    if (lng < minLng) minLng = lng
    if (lng > maxLng) maxLng = lng
    if (lat < minLat) minLat = lat
    if (lat > maxLat) maxLat = lat
  }
  return { rings, bbox: { minLng, maxLng, minLat, maxLat } }
}

function extractFromGeometry(geometry: GeoJSON.Geometry | null | undefined, out: Polygon[]) {
  if (!geometry) return
  if (geometry.type === 'Polygon') {
    out.push(buildPolygonFromRings(geometry.coordinates as [number, number][][]))
  } else if (geometry.type === 'MultiPolygon') {
    for (const poly of geometry.coordinates) {
      out.push(buildPolygonFromRings(poly as [number, number][][]))
    }
  }
}

function extractPolygons(geojson: GeoJSON.FeatureCollection | GeoJSON.Feature | GeoJSON.Geometry): Polygon[] {
  const out: Polygon[] = []
  if (geojson.type === 'FeatureCollection') {
    for (const feature of geojson.features) extractFromGeometry(feature.geometry, out)
  } else if (geojson.type === 'Feature') {
    extractFromGeometry(geojson.geometry, out)
  } else {
    extractFromGeometry(geojson, out)
  }
  return out
}

/**
 * 射线法判定点是否在环内 —— 走 terrainDecor 的**经度分带索引**（单一来源）。
 *
 * 【为什么不自带一份朴素整圈扫描】原来的实现每条边都要从第 0 个顶点扫到最后一个，
 * 欧亚大陆那种环上万条边；一个落在大环 bbox 里、其实在海上的点也要扫完整圈。
 * 实测 3D 航行时 seaLayer3d 每帧给靠拢的漂流物反投影查陆，pointInRing 在 4.4 秒的
 * CPU 采样里占 148~171ms（JS 函数第一名）。地形撒点两年前就为解决同一个问题
 * 写了 `pointInRingBanded`（按经度带分桶，结果与朴素版逐点相同，单测拿真实
 * 多边形比对过 naive vs banded）；索引按顶点数组 WeakMap 缓存，这里直接复用，
 * 不再维护第三份射线法。
 */
function pointInRing(lat: number, lng: number, ring: [number, number][]): boolean {
  return pointInRingBanded(lat, lng, ring)
}

function pointInPolygon(lat: number, lng: number, polygon: Polygon): boolean {
  const { minLng, maxLng, minLat, maxLat } = polygon.bbox
  if (lng < minLng || lng > maxLng || lat < minLat || lat > maxLat) return false
  if (!pointInRing(lat, lng, polygon.rings[0])) return false
  for (let i = 1; i < polygon.rings.length; i++) {
    if (pointInRing(lat, lng, polygon.rings[i])) return false
  }
  return true
}

function isNearAnyPort(lat: number, lng: number): boolean {
  for (const p of ports) {
    if (Math.abs(p.latitude - lat) < PORT_TOLERANCE_DEG &&
        Math.abs(p.longitude - lng) < PORT_TOLERANCE_DEG) {
      return true
    }
  }
  return false
}

/**
 * 空间索引：把多边形按 5°×5° 网格挂到格子上。
 *
 * 为什么需要：50m 精度的陆地数据有 1421 个多边形，
 * 逐个做 bbox 检查也要 0.034 ms/次——而航线避让要做成千上万次。
 * 有了网格索引，单次查询只测 2~5 个候选多边形，快一个数量级。
 */
const GRID_SIZE = 5
const grid = new Map<string, number[]>()

function gridKey(lat: number, lng: number): string {
  const gy = Math.floor((lat + 90) / GRID_SIZE)
  const gx = Math.floor((lng + 180) / GRID_SIZE)
  return `${gy}:${gx}`
}

function buildGrid() {
  grid.clear()
  polygons.forEach((poly, idx) => {
    const { minLng, maxLng, minLat, maxLat } = poly.bbox
    const gx0 = Math.floor((minLng + 180) / GRID_SIZE)
    const gx1 = Math.floor((maxLng + 180) / GRID_SIZE)
    const gy0 = Math.floor((minLat + 90) / GRID_SIZE)
    const gy1 = Math.floor((maxLat + 90) / GRID_SIZE)
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const key = `${gy}:${gx}`
        let bucket = grid.get(key)
        if (!bucket) { bucket = []; grid.set(key, bucket) }
        bucket.push(idx)
      }
    }
  })
}

/**
 * 登记已经取回来的 land.geojson，不再自己 fetch 一遍。
 *
 * 为什么需要：land.geojson 有 1.2MB。渲染地图要一份，
 * 陆地碰撞检测（航线避让）也要同一份——原先两处各 fetch 一次，
 * 同一份数据在网络上白跑两趟。改成单一来源：谁先拿到就登记给谁用。
 */
export function registerLandGeojson(geojson: GeoJSON.FeatureCollection | GeoJSON.Feature | GeoJSON.Geometry): void {
  if (loaded) return
  polygons = extractPolygons(geojson)
  buildGrid()
  loaded = true
}

/**
 * land.geojson 的**唯一**取数入口。
 *
 * 渲染地图与陆地碰撞检测共用这一份 Promise——
 * 两边并发调用也只会发一次请求。
 * 地图那边拿到数据后会调 registerLandGeojson 提前登记，
 * 这里的 fetch 若稍后才回来，看到 loaded 已为真就直接跳过。
 */
let landFetchPromise: Promise<void> | null = null
let landGeojsonPromise: Promise<GeoJSON.FeatureCollection> | null = null

/**
 * 取 land.geojson（原始 geojson，供地图渲染用）。
 * 与陆地碰撞检测共用同一个请求——同一份 1.2MB 只走一趟网络。
 */
export function fetchLandGeojsonForRender(): Promise<GeoJSON.FeatureCollection> {
  if (landGeojsonPromise) return landGeojsonPromise
  /*
   * 传输格式是**差分整数**的 `land.pack.json`（gzip 172KB），不是 368KB 的 geojson。
   *
   * 【为什么改格式而不是抽稀】land.geojson 已经降到 3 位小数（约 100 米，
   * 再降就看得出），抽稀会毁锯齿状海岸线（见 scripts/slim_geo_precision.mjs）。
   * 剩下的空间全在编码上：相邻点差 1~2 位整数，JSON 原文每个数字 7 个字符。
   * 打包后 **gzip 368KB → 172KB（-53%）**，逐点无损。
   *
   * 实测这条就是 LCP 的闸门（慢 4G：geojson 1.56s 开始、6.22s 下完，LCP 7.43s），
   * 所以省下的 196KB 直接换成首屏时间。
   *
   * 解码在 `utils/landPack`；**返回类型不变**，下游（地图渲染、3D、碰撞检测）
   * 一行都不用改。旧的 `land.geojson` 仍留在仓库里当可读源（单测逐点比对），
   * 只是运行时不再请求它。
   */
  landGeojsonPromise = fetch(`${import.meta.env.BASE_URL}data/land.pack.json`)
    .then(r => {
      if (!r.ok) throw new Error(`land.pack.json ${r.status}`)
      return r.json() as Promise<LandPack>
    })
    .then(pack => unpackLand(pack))
    .then(geojson => {
      // 顺带登记给碰撞检测，省掉它那次独立请求
      registerLandGeojson(geojson)
      return geojson
    })
  landFetchPromise = landGeojsonPromise.then(() => undefined).catch(err => {
    console.warn('陆地数据加载失败，陆地碰撞检测将禁用', err)
  })
  return landGeojsonPromise
}

function fetchLandGeojson(): Promise<void> {
  if (landFetchPromise) return landFetchPromise
  // 直接复用渲染侧的 Promise，保证"无论谁先跑，全局只发一次请求"。
  //
  // 原来这里自己 fetch：一旦碰撞检测先于渲染启动（2.5D 视图就是这个顺序——
  // 碰撞数据在游戏开局就要，渲染数据切到 3D 模式才取），
  // 渲染侧之后调 fetchLandGeojsonForRender() 会看到 landGeojsonPromise 仍为 null，
  // 于是**同一份 1.2MB 发两趟**。这正是本文件注释想避免的事。
  landFetchPromise = fetchLandGeojsonForRender()
    .then(() => undefined)
    .catch(err => {
      console.warn('陆地数据加载失败，陆地碰撞检测将禁用', err)
    })
  return landFetchPromise
}

export function loadLandData(): Promise<void> {
  // 已有进行中的加载 → 复用同一个 Promise（绝不重复发请求）
  if (loadingPromise) return loadingPromise
  // 全都到位了（geojson 已登记 + 海陆掩码已加载）→ 直接返回。
  //
  // 【为什么掩码也要查】`loaded` 只表示 land.geojson 到手了；
  // A* 航路搜索要的是**海陆掩码**（sea-mask.bin）。掩码没到位时
  // getRouteGeometry 只能给一条直线，于是「航程」会少报近一半。
  // 所以这里的就绪判据必须是两个都到位。
  if (loaded && isSeaMaskLoaded()) return Promise.resolve()
  loadingPromise = Promise.all([
    fetchLandGeojson(),
    // 海陆掩码（1 bit/格）供 A* 航路搜索使用
    loadSeaMask(import.meta.env.BASE_URL),
    // 港口航道（构建期挖好的内河/内湾通道）
    loadPortChannels(import.meta.env.BASE_URL),
  ])
    .then(async () => {
      // 数据到位后，之前算出的航线几何全部作废——
      // 那时掩码可能还没加载，航路退化成了直线。必须清缓存重算。
      //
      // 这里用动态 import 断开循环依赖：
      // routePath 需要 seaRoute，而这里又要让 routePath 清缓存。
      // 直接 import 会形成环，ESM 下会拿到未初始化的绑定。
      //
      // 【为什么必须 await 完成再 resolve】调用方（MapView）拿到这个 Promise
      // 的 resolve 之后就去置「几何已就绪」标志，让界面开始显示真实航程。
      // 若这里不 await，清缓存会晚一步，界面先读到的是清缓存前算好的直线几何，
      // 于是又回到「显示错的里程」这个坑。
      try {
        const m = await import('@/utils/routePath')
        m.invalidateRouteGeometryCache()
      } catch { /* 清缓存失败不影响功能，只是航路可能偏旧 */ }

      /*
       * 【第 33 轮：掩码没到位必须当作失败】
       * loadSeaMask 内部自己 catch 了 fetch 的错误（只打一条 warn），
       * 所以 Promise.all 照样 resolve —— 调用方（MapView）会把「几何已就绪」
       * 置起来，界面开始报里程。可这时候掩码根本没有，
       * getRouteGeometry 只能给一条**横穿陆地的直线**：
       * 埃尔米纳 → 里斯本 报 2157 海里，真值是 2903 海里，差 35%。
       *
       * 所以这里自己判一次：掩码不到位就 reject，
       * 让调用方把就绪标志留在 false —— 界面上所有里程/天数一律不报。
       * （船照样能开：退化路径不卡死玩家，报数才是不能将就的那一环。）
       */
      if (!isSeaMaskLoaded()) throw new Error('海陆掩码加载失败，航线几何退化为直线')
    })
  return loadingPromise
}

export function isLandLoaded(): boolean {
  return loaded
}

export function isOnLand(lat: number, lng: number): boolean {
  if (isNearAnyPort(lat, lng)) return false
  const bucket = grid.get(gridKey(lat, lng))
  if (!bucket) return false
  for (const idx of bucket) {
    if (pointInPolygon(lat, lng, polygons[idx])) return true
  }
  return false
}

export function findNearestOceanPoint(
  lat: number,
  lng: number,
  maxSearchDeg = 8,
  stepDeg = 0.4,
): [number, number] | null {
  if (!isOnLand(lat, lng)) return [lat, lng]

  for (let r = stepDeg; r <= maxSearchDeg; r += stepDeg) {
    for (let theta = 0; theta < Math.PI * 2; theta += Math.PI / 8) {
      const newLat = lat + Math.sin(theta) * r
      const newLng = lng + Math.cos(theta) * r
      if (!isOnLand(newLat, newLng)) return [newLat, newLng]
    }
  }
  return null
}
