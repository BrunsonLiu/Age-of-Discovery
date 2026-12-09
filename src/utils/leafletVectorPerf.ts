/**
 * 2D 海图的矢量层提速：**视口裁剪** + **投影记忆**。
 *
 * 【为什么要动 Leaflet 内部】
 * Leaflet 1.9 的 `SVG` 渲染器挂在 `moveend` 上：
 *     SVG._update()  →  fire('update')  →  Renderer._updatePaths()
 *     _updatePaths() { for (var id in this._layers) { this._layers[id]._update(); } }
 * —— **一个视口裁剪都没有**。视口外的多边形照样要跑一遍
 * `_clipPoints` → `_simplifyPoints` → `_updatePoly`，最后 `setAttribute('d', 'M0 0')`
 * 把一条根本看不见的路径写成退化点。
 *
 * 【实测（剖析版 1440×900，本地 Chrome）】
 *   overlayPane 挂 3418 个 path 图层（陆地 1420 + 海岸浪花 1420 + 国界 390 + 港口光环…）；
 *   `map.fire('moveend')` 同步 58ms，其中 `_updatePaths` 占 55ms；
 *   3418 次 `_update` 里 **3076 次（89%）** 命中"图层在视口外、上一轮也没画出任何东西"。
 *   缩放一级同步 450ms：`_project` 266ms（3418 层被投影 **两遍**）、
 *   `_update` 158ms（被调用 **三遍**），其中 clip 100 / updatePath 34 / setPath 29 / simplify 10。
 *
 * 【补丁一：视口裁剪（`_update`）】
 * 跳过条件：**渲染器 `_bounds` 与图层 `_pxBounds` 不相交，且上一轮 `_parts` 为空**。
 * 为什么这条是**像素等价**的、不是"少画一点"：
 *   - `_parts` 为空只可能来自 `_clipPoints` 的提前 return，而它恒在 `_updatePoly` 之前，
 *     所以此时 DOM 上那条 path 的 `d` 一定已经是 `pointsToPath([])` = `'M0 0'`；
 *   - 跳过 = 不写这次 `setAttribute`，`d` 保持 `'M0 0'` —— **与不跳过写进去的值逐字相同**；
 *   - 等它回到视口内，`_pxBounds` 与 `_bounds` 相交，条件不成立，照旧重算。
 * 判据：`.workbuddy/probe-map-path-hash.mjs` 把 3418 条 `d` 全量拼起来做 FNV 哈希，
 * 13 个视角（含 zoom 4/5/6/7/8、真实拖拽语义的小步平移、拖出远海再拖回）**逐字不变**。
 *
 * 【补丁二：投影记忆（`_project`）】
 * `latLngToLayerPoint(latlng)` = `project(latlng, zoom)._round()._subtract(getPixelOrigin())`，
 * 也就是**只由 (latlng, zoom, pixelOrigin) 决定**的纯函数。同一视角里被投影两遍时，
 * 第二遍的输出逐位相同 —— 直接记下 (zoom, pixelOrigin) 三元组，命中就跳过。
 * 这不是"近似"，是同一个纯函数在同一入参下的重复计算。
 * 唯一要防的是**几何本身变了**：`_convertLatLngs` 是 `_setLatLngs` 与构造函数的必经之路，
 * 在那里把记忆清掉（`_projKey = null`），换数据后必然重投影。
 *
 * 【为什么不顺手裁掉 `_project`（按经纬度 bbox 预筛）】
 * 试过，不安全：跳过 `_project` 会让 `_rings` / `_pxBounds` 停在旧视角，
 * 而平移**不会**重新投影（Leaflet 靠 SVG 的 viewBox 平移整层，这正是拖拽能跑 82fps 的原因）。
 * 于是"被判定在视口外 → 玩家拖回来 → 没人再投影它"就成了一条**永久缺口**。
 * 要补这个缺口得让 `_update` 自己判断"投影过期了没"，那等于每次 `_update` 都多一次 bbox 测试 ——
 * 收益（266→133ms）不如风险大，**明确放弃**。
 */
import L from 'leaflet'

type VecPath = {
  _map?: L.Map
  _renderer?: { _bounds?: L.Bounds }
  _pxBounds?: L.Bounds
  _parts?: L.Point[][]
  _pkZ?: number
  _pkX?: number
  _pkY?: number
  options?: { weight?: number }
  _update: () => void
  _project: () => void
  _convertLatLngs: (latlngs: unknown) => unknown
}

/**
 * 只在 dev / 剖析版暴露的计数器。
 *
 * 存在的理由是**判据得有地方读**：探针要能说"这次 moveend 裁掉了 3076 次、命中记忆 3418 次"，
 * 而不是只能靠总耗时反推。与 `__routeApi`（routePath 的 ROUTE_PROBE 块）同类：
 * 生产构建（`VITE_PROBE` 未定义且非 DEV）整块被 tree-shake 掉。
 */
const PROBE = import.meta.env.DEV || import.meta.env.VITE_PROBE === '1'

/**
 * `?vecperf=off` —— 只在 dev / 剖析版认，用来**同一份产物做 A/B**。
 *
 * 没有它就只能"改代码→重建→量→改回去→重建→量"，两次产物的其他差异（哈希改名、
 * 分块顺序）会混进结果里；而且基线一旦被覆盖就再也量不回来了。
 * 有了它，探针跑两遍同一个 URL（只差一个查询串）就能给出 before/after。
 *
 * `?vecperf=nocull` / `?vecperf=nomemo` 是诊断档：两个补丁分开上，
 * 出视觉差异时能一眼看出是哪一半的责任（写这个模块时就是这么定的责）。
 */
const FLAG = PROBE && typeof location !== 'undefined'
  ? (/[?&]vecperf=(off|nocull|nomemo)\b/.exec(location.search)?.[1] ?? '')
  : ''
const OFF = FLAG === 'off'
const NO_CULL = OFF || FLAG === 'nocull'
const NO_MEMO = OFF || FLAG === 'nomemo'

let installed = false

export function installVectorPerf(): void {
  if (installed) return
  installed = true
  if (OFF) return

  // Polygon 继承 Polyline，所以补在 Polyline 上就同时盖住陆地/国界/经纬网/航线。
  const proto = L.Polyline.prototype as unknown as VecPath
  const origUpdate = proto._update
  const origProject = proto._project
  const origConvert = proto._convertLatLngs

  const counters = { culled: 0, memoHit: 0, projected: 0, updated: 0 }
  if (PROBE && typeof window !== 'undefined') {
    ;(window as unknown as { __vecPerf?: typeof counters }).__vecPerf = counters
  }

  proto._convertLatLngs = function (this: VecPath, latlngs: unknown) {
    this._pkZ = undefined // 几何换了 → 投影记忆作废（见文件头"补丁二"）
    return origConvert.call(this, latlngs)
  }

  if (!NO_MEMO) {
    proto._project = function (this: VecPath) {
      const map = this._map
      const origin = map?.getPixelOrigin()
      if (!map || !origin) return origProject.call(this)
      const zoom = map.getZoom()
      if (this._pkZ === zoom && this._pkX === origin.x && this._pkY === origin.y) {
        if (PROBE) counters.memoHit++
        return
      }
      this._pkZ = zoom
      this._pkX = origin.x
      this._pkY = origin.y
      if (PROBE) counters.projected++
      return origProject.call(this)
    }
  }

  if (!NO_CULL) {
    proto._update = function (this: VecPath) {
      if (!this._map) return
      const bounds = this._renderer?._bounds
      const px = this._pxBounds
      // 上一轮就没画出任何东西 + 这一轮仍在视口外 → 写下去也还是一条退化路径
      if (bounds && px && (this._parts?.length ?? 0) === 0 && outsideClip(bounds, px, this.options?.weight)) {
        if (PROBE) counters.culled++
        return
      }
      if (PROBE) counters.updated++
      return origUpdate.call(this)
    }
  }
}

/**
 * "这个环一定被裁空了吗"——**必须带上 `weight` 的膨胀**。
 *
 * 第一版用的是 `bounds.intersects(px)`，结果误杀了一条岸线碎片：
 * 它的 `d` 是 `M-148 200L-148 201z`，1px 宽、在视口左边缘外 4px。
 * 原因是 `Polygon._clipPoints` 里有一段
 *     var w = this.options.weight; p = new Point(w, w);
 *     bounds = new Bounds(bounds.min.subtract(p), bounds.max.add(p));
 * —— 为了不把描边切在裁剪边上，它会**把裁剪框按描边宽度向外扩**。
 * 于是"`_pxBounds` 与 `_bounds` 不相交"并不等于"裁完是空的"，
 * 差的那几像素正好能留下一条 1px 的 sliver。
 *
 * 这里用四次数值比较代替 `Bounds.intersects`：moveend 一次要跑 3418×3 遍，
 * 每次 new 三个 Point 的分配不值得。
 */
function outsideClip(bounds: L.Bounds, px: L.Bounds, weight: number | undefined): boolean {
  const w = weight ?? 0
  return px.min.x > bounds.max.x + w || px.max.x < bounds.min.x - w
    || px.min.y > bounds.max.y + w || px.max.y < bounds.min.y - w
}
