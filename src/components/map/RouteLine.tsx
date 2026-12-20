import { Fragment, useEffect, useMemo, useReducer, useRef } from 'react'
import { Polyline, Marker, useMap } from 'react-leaflet'
import L from 'leaflet'
import { useGameStore } from '@/store/useGameStore'
import { ports } from '@/data/ports'
import { routes } from '@/data/routes'
import { calculateBearing } from '@/utils/navigation'
import { getRouteGeometry, toLatLngList } from '@/utils/routePath'
import { runInIdleChunks } from '@/utils/idleChunks'

function getDangerColor(level: number): string {
  if (level <= 2) return '#6b4a2a'
  if (level === 3) return '#8b5a2a'
  return '#7a2810'
}

function createArrowIcon(angle: number, color: string) {
  const html = `<div style="
    width:10px;height:10px;
    transform:rotate(${angle}deg);
    opacity:0.7;
  "><svg viewBox="0 0 10 10" fill="${color}" xmlns="http://www.w3.org/2000/svg">
    <path d="M5 0 L10 8 L5 6 L0 8 Z"/>
  </svg></div>`
  return L.divIcon({
    html,
    className: 'route-arrow-icon',
    iconSize: [10, 10],
    iconAnchor: [5, 5],
  })
}

/** 终点星标：静态 HTML，模块级只造一次（原先每帧重建 divIcon → Marker setIcon） */
const WAYPOINT_DEST_ICON = L.divIcon({
  html: `<div style="
    width:20px;height:20px;
    display:flex;align-items:center;justify-content:center;
    color:#3d2810;font-size:18px;font-weight:bold;
    text-shadow:0 0 4px rgba(244,228,193,0.6);
  ">✦</div>`,
  className: 'waypoint-dest-icon',
  iconSize: [20, 20],
  iconAnchor: [10, 10],
})

/** 航线样式表：静态字符串，模块级生成一次（原先每帧重造 <style> 文本） */
const ROUTE_LINE_STYLE = `
  .route-arrow-icon {
    background: none !important;
    border: none !important;
  }
  .waypoint-dest-icon {
    background: none !important;
    border: none !important;
  }
  .route-selected-animated {
    animation: routeDash 1.5s linear infinite;
  }
  .waypoint-route-animated {
    animation: waypointDash 1.2s linear infinite;
  }
  @keyframes routeDash {
    to { stroke-dashoffset: -40; }
  }
  @keyframes waypointDash {
    to { stroke-dashoffset: -52; }
  }
`

/**
 * 流动虚线单独一层 pane。
 *
 * 【为什么不能留在默认 overlay-pane（2026-12-18 真 GPU 实测）】
 * `.route-selected-animated` / `.waypoint-route-animated` 每帧都在跑
 * `stroke-dashoffset` 动画——这是 SVG 的 paint 失效，Chrome 会把**整个 SVG 图层**
 * 重新光栅化。overlay-pane 一个 SVG 里装着 3400 多条 path（陆地 1420 + 海岸浪花
 * 1420 + 国界……见 utils/leafletVectorPerf.ts），于是航行时每帧都要把上千条
 * 多边形重画一遍：UHD 630 + 1920×1080 GPU 主线程 99% 占满、RendererRasterWorker
 * 5 秒 3.1s，帧间隔 p90 33ms、每几秒一次 ~200ms 的冻结。
 * 挪进独立 pane 后，这层 SVG 里只有 1~2 条虚线（+ 兜底调色），重光栅化只画两笔；
 * trace 实测帧间隔 p90 16.9ms、>33ms 帧 76→12（5 秒）。
 */
const ANIM_PANE = 'routeAnim'
const ANIM_PANE_Z = '410'

export function RouteLine() {
  const map = useMap()
  const paneReady = useMemo(() => {
    if (!map.getPane(ANIM_PANE)) {
      const pane = map.createPane(ANIM_PANE)
      pane.style.zIndex = ANIM_PANE_Z
      // 点击选线由 overlay-pane 里那几条静态候选线负责（它们仍可点）
      pane.style.pointerEvents = 'none'
    }
    return !!map.getPane(ANIM_PANE)
  }, [map])
  const currentPortId = useGameStore((s) => s.fleet.currentPortId)
  const currentRoute = useGameStore((s) => s.currentRoute)
  const selectRoute = useGameStore((s) => s.selectRoute)
  const waypoint = useGameStore((s) => s.waypoint)
  const isSailing = useGameStore((s) => s.fleet.isSailing)
  const routeOrigin = useGameStore((s) => s.routeOrigin)
  /*
   * 船位只在「没有 routeOrigin」时才是画线起点（航行中起点固定在出航位置）。
   * 正常航行 routeOrigin 非空 → 选择器返回 null → 船每帧移动都不触发本组件重渲染；
   * 这样每帧跑箭头 icon / Polyline 的协调与 setIcon 都没了。
   */
  const shipPosition = useGameStore((s) => (s.routeOrigin ? null : s.shipPosition))
  /*
   * 箭头图标的缓存：each render 都 `L.divIcon()` 新对象 → Marker 每次都 setIcon。
   * 按「角度(0.1°) + 颜色」Memo，重渲染时复用同一个 divIcon 实例。
   */
  const arrowIconCache = useRef(new Map<string, L.DivIcon>())
  const getArrowIcon = (angle: number, color: string): L.DivIcon => {
    const key = `${angle.toFixed(1)}|${color}`
    const cached = arrowIconCache.current.get(key)
    if (cached) return cached
    const icon = createArrowIcon(angle - 90, color)
    arrowIconCache.current.set(key, icon)
    return icon
  }

  const availableRoutes = useMemo(() => {
    if (!currentPortId) return []
    return routes.filter(
      (r) => r.fromPortId === currentPortId || r.toPortId === currentPortId,
    )
  }, [currentPortId])

  const portMap = useMemo(() => {
    const map = new Map(ports.map((p) => [p.id, p]))
    return map
  }, [])

  /**
   * 港口间的候选航线几何。
   *
   * 与船实际行走用的是**同一个** buildRouteGeometry，
   * 所以玩家在图上看到的虚线，就是船要走的那条路。
   *
   * 【为什么「只补还没算过的」就够了】
   * 航线几何要靠海陆掩码做 A* 避陆，掩码没到位时算出来的是横穿陆地的直线。
   * 这里能放心缓存，是因为 MapView 保证**地图内容在几何有结论之后才挂载**
   * （见 MapView 的 mapReady 注释）：组件一挂载，算到的就已经是避陆后的真值。
   *
   * 【第 39 轮：为什么从 useMemo 改成「空闲分片 + ref」】
   * 冷启动剖析（`_prof_boot28.mjs`，桌面 1440×900 不限速）里本组件的 useMemo 回调
   * 在挂载那一帧同步跑掉了 8.9ms 的 A*（`an <- (anon):133:649 <- useMemo`），
   * 同一帧里还叠着 NpcShips2D 的腿、Leaflet 首轮投影——单帧被顶成一条长任务。
   * 现在：几何本体存在 ref（跨港口切换保留，同一个 route.id 的几何不随「在哪个港」变），
   * 缺的那些交给 `runInIdleChunks` 在浏览器空闲时**一条一个**算，算完一条重渲染一次。
   * 语义不变：同一个 `getRouteGeometry`、同一份输入、同一张 geomCache；
   * 只是把 A* 从「挂载那一帧」挪到「首屏画完之后的空闲」。
   * 选中的那条排最前（点选时通常候选线早已算完 → 缓存命中，立刻在下一片给出）。
   */
  const geomStoreRef = useRef(new Map<number, [number, number][]>())
  const [, bumpGeoms] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    const store = geomStoreRef.current
    const missing = availableRoutes.filter((r) => {
      if (store.has(r.id)) return false
      return !!(portMap.get(r.fromPortId) && portMap.get(r.toPortId))
    })
    if (missing.length === 0) return
    const selectedId = currentRoute?.id
    missing.sort((a, b) => Number(b.id === selectedId) - Number(a.id === selectedId))
    function* work(): Generator<void, void, void> {
      // 第一口先让出：runInIdleChunks 会在调用时同步跑第一个 next()，不能在这里开算
      yield
      for (const route of missing) {
        const fromPort = portMap.get(route.fromPortId)
        const toPort = portMap.get(route.toPortId)
        if (!fromPort || !toPort) continue
        const geom = getRouteGeometry(
          [fromPort.latitude, fromPort.longitude],
          [toPort.latitude, toPort.longitude],
        )
        store.set(route.id, toLatLngList(geom))
        bumpGeoms()
        yield
      }
    }
    return runInIdleChunks(work(), () => {})
  }, [availableRoutes, portMap, currentRoute?.id])
  const routeGeometries = geomStoreRef.current

  return (
    <>
      {availableRoutes.map((route) => {
        const fromPort = portMap.get(route.fromPortId)
        const toPort = portMap.get(route.toPortId)
        if (!fromPort || !toPort) return null

        const isSelected = currentRoute?.id === route.id
        const color = getDangerColor(route.dangerLevel)
        const points = routeGeometries.get(route.id) ?? []

        if (points.length === 0) return null

        const arrowPositions = [0.25, 0.5, 0.75].map((frac) => {
          const idx = Math.round(frac * (points.length - 1))
          return { pos: points[idx], idx }
        })

        return (
          <Fragment key={route.id}>
            {isSelected && (
              <Polyline
                positions={points}
                pathOptions={{
                  color: '#3d2810',
                  weight: 9,
                  opacity: 0.18,
                  lineCap: 'round',
                  lineJoin: 'round',
                  className: 'route-line',
                }}
              />
            )}
            <Polyline
              key={isSelected ? 'route-sel' : 'route-cand'}
              positions={points}
                /*
                 * 选中的那条带流动虚线（CSS stroke-dashoffset）→ 单独放 routeAnim pane，
                 * 别让每帧重光栅化把 overlay-pane 的 3400 条陆地/海岸 path 一起拖下水。
                 * 未选中的候选线留在 overlay-pane（要接点击、且没有动画）。
                 */
                {...(isSelected && paneReady ? { pane: ANIM_PANE } : {})}
                pathOptions={{
                  /*
                   * 【候选航线必须比"已选的"安静一档】
                   * 原来两者只差 0.25 不透明度（0.95 vs 0.7）、线宽 3.5 vs 2.5 ——
                   * 停泊时朝西那条 3800 海里的候选（danger 4，暗红）横穿半个屏幕、
                   * 从船位旁边划过去，看上去就是"一条莫名其妙的辅助线"，
                   * 而不是"一条可以选的航路"。
                   * 候选改成**点线**（2 6）+ 1.6px + 0.45：读作"铅笔打的草稿"；
                   * 选中仍是实感虚线 3.5px + 0.95 + 描边光晕。
                   * 层级由此变成：草稿 < 已定 < 船。
                   */
                  color: isSelected ? '#3d2810' : color,
                  weight: isSelected ? 3.5 : 1.6,
                  opacity: isSelected ? 0.95 : 0.45,
                  dashArray: isSelected ? '10 6' : '2 6',
                  lineCap: 'round',
                  lineJoin: 'round',
                  // route-line 是**稳定选择器**：e2e 要能只挑出候选航线
                  // （.leaflet-overlay-pane path 里还有浅滩描边、等角网、国界…），
                  // 才能验证「屏幕上画的这条线不许穿陆」。
                  className: isSelected ? 'route-line route-selected-animated' : 'route-line',
                }}
              eventHandlers={{
                click: () => selectRoute(route),
              }}
            />
            {arrowPositions.map(({ pos, idx }, ai) => {
              const nextIdx = Math.min(idx + 1, points.length - 1)
              const angle = calculateBearing(points[idx][0], points[idx][1], points[nextIdx][0], points[nextIdx][1])
              return (
                <Marker
                  key={`${route.id}-arrow-${ai}`}
                  position={pos}
                  icon={getArrowIcon(angle, isSelected ? '#f0d88a' : color)}
                  interactive={false}
                keyboard={false}
                />
              )
            })}
          </Fragment>
        )
      })}
      {waypoint && isSailing && paneReady && (() => {
        if (!isFinite(waypoint.latitude) || !isFinite(waypoint.longitude)) return null

        // 航线起点 = 出航时的位置（不是当前船位）。
        // 用当前船位画线的话，线每帧都在变，玩家看到的不是船真正在走的那条路——
        // 这就是「船和路线没对齐」的根源。
        const startPos: [number, number] | null =
          routeOrigin && isFinite(routeOrigin[0]) && isFinite(routeOrigin[1])
            ? routeOrigin
            : shipPosition && isFinite(shipPosition[0]) && isFinite(shipPosition[1])
              ? shipPosition
              : currentPortId
                ? (() => {
                    const p = portMap.get(currentPortId)
                    return p ? [p.latitude, p.longitude] as [number, number] : null
                  })()
                : null

        if (!startPos) return null

        // 与 SailingController 用**同一个**记忆化几何对象——
        // 图上画的线就是船走的线，一模一样。
        const geom = getRouteGeometry(startPos, [waypoint.latitude, waypoint.longitude])
        const points = toLatLngList(geom)

        if (points.length === 0) return null

        return (
          <Fragment key="waypoint-route">
            <Polyline
              positions={points}
              pane={ANIM_PANE}
              pathOptions={{
                color: '#3d2810',
                weight: 3.5,
                opacity: 0.85,
                dashArray: '12 8',
                lineCap: 'round',
                lineJoin: 'round',
                className: 'waypoint-route-animated',
              }}
            />
            <Marker
              position={[waypoint.latitude, waypoint.longitude]}
              icon={WAYPOINT_DEST_ICON}
              interactive={false}
            keyboard={false}
            />
          </Fragment>
        )
      })()}
      <style>{ROUTE_LINE_STYLE}</style>
    </>
  )
}
