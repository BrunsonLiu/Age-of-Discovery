/**
 * 2D 海图的矢量层提速：**视口裁剪** + **投影记忆** + **远处图层先不投影**。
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
 * 在那里把记忆清掉（`_pkZ = undefined`），换数据后必然重投影。
 *
 * 【补丁三：远处图层先不投影（`_project` 的预筛）】
 * 裁剪做完之后，缩放一级还剩 121ms 全在 `_project` 上 —— 3418 层逐点投影，其中 89%
 * 投影完立刻在 `_clipPoints` 里被整条丢掉。所以判"这一帧注定看不见"**应该发生在投影之前**。
 *
 * 判据来源是 LatLng 而不是像素：Leaflet 的 `Polyline._convertLatLngs` 顺手就把每条 path 的
 * 经纬度 bbox 建好了（`this._bounds`，`_bounds.extend(latlng)`），**不花我们一分钱**；
 * 视口那边每次视角变化只 unproject 两个角（缓存在 renderer 上）。于是预筛就是
 * 8 次数值比较，比"投影一整条海岸线"便宜四个数量级。
 *
 * 与第一版"直接按经纬度裁掉 `_project`"的差别 —— 上一版被证伪的原因是**没有回头路**：
 * 平移不会重新投影（Leaflet 靠 SVG viewBox 挪整层，这正是拖拽能跑 82fps 的原因），
 * 一旦判错就成永久缺口。这一版补了回头路：
 *   - 被预筛跳过的图层，`_pkZ` 记成哨兵 `DEFERRED`（不是真实 zoom 值）；
 *   - `_update` 第一件事就是查这个哨兵：命中就**当场**用同一套 bbox 判据重新判一次，
 *     还在外面 → 继续跳过（`_parts` 本来就是空的，DOM 仍是 `'M0 0'`）；
 *     进了视口 → 立刻退回原版 `_project` 真投影，再走正常裁剪；
 *   - 几何变更（`_convertLatLngs`）清掉 `_pkZ`，不会带着旧判定跑。
 * 也就是说"跳过"只在**这一帧确实什么都不用画**时成立，下一帧随时可以推翻。
 *
 * 两条保守措施（宁可多算一帧，也不赌）：
 *   - 视口跨过 180° 经线 / 出现越界经纬度时（`wrap`）**一律不预筛**；
 *   - 判"外面"要求超出视口 **16px 等效**的余量（`_pxBounds` 按 `_clickTolerance`
 *     最多膨胀 10px + weight/2，余量必须盖住它）。
 *
 * 【补丁八：同视角状态不重算（第 39 轮）】
 * 平移/缩放后 Leaflet 会把每个 path 重跑一遍 `_clipPoints` → `_simplifyPoints` →
 * `pointsToPath` → `setAttribute('d')`。剖析版实测（1440×900，z5 连续平移 100 帧）：
 *   `_clipPoints` 系列 857+117+52ms、`SimplifyDP` 420ms、`setAttribute` 157ms、
 *   `_updatePoly` 79ms —— 帧间隔 p50 150ms（6.6fps），z3 更差到 534ms（1.9fps）。
 * 两条「输入完全一样 → 输出逐字一样」的捷径：
 *   八 a（图层）：`_update` 的输入只有 (zoom, pixelOrigin, 渲染器裁剪框, 几何, 线宽)，
 *     后两者变了 `_convertLatLngs` / `setStyle` 已经清了记忆；前三者与上次 `origUpdate`
 *     逐位相同就直接返回（`d` 逐字相同）。Leaflet 一次 `_resetView` 会连跑两轮
 *     `_updatePaths`（moveend 一轮、viewreset 再逐层 `_reset` 一轮），第二轮因此全部命中。
 *   八 b（渲染器）：纯平移只挪 mapPane（pixelOrigin 不变，`d` 的坐标系不动，SVG 靠
 *     viewBox 平移）。只要**新视口仍落在上一次裁剪用的框里**（框 = 视口 ± padding），
 *     旧 `d` 在可见区域里就是完整的 → `SVG._updatePaths` 整轮跳过。
 *     留 1px 余量；超出裁剪框照旧重裁，`_bounds` 保持新值。
 *   八 c（渲染器）：连同 `SVG._update` 一起跳过（不写 viewBox/setPosition —— 实测只跳 b
 *     仍 150ms/帧，因为整层 SVG 会重新光栅化；跳 c 后 z5 p50 33ms）。
 *   八 d：SVG 渲染器 padding 0.1 → 0.2（边距 144×90 → 288×180px，松手/连续平移不易出框）。
 *   八 e（登记）：`onAdd` 里 `_update()` 先于 `update` 监听器绑定，首次登记的缝由
 *     `_update` 包装补记；`Path.onAdd` 换新 `<path>` 节点时清空记忆，避免新节点没 `d`。
 *
 * 【A/B 开关（只在 dev / 剖析版认）】`?vecperf=off|nocull|nomemo|nopre|noclip|noupdate`
 * 三个补丁可以单独关，出视觉差异时一眼看出是哪一半的责任；
 * `noclip` 是反向档（默认裁剪，加它才拿掉裁剪，见补丁五）；`noupdate` 关补丁八。
 * 另有补丁六（内联投影）、补丁七（预筛放开 + DEFERRED 清 d）、补丁四（同视角平移不重写）默认开。
 */
import L from 'leaflet'

type VecPath = {
  _map?: L.Map
  _renderer?: VecRenderer
  _pxBounds?: L.Bounds
  _parts?: L.Point[][]
  /** Leaflet 自己在 `_convertLatLngs` 里建的经纬度 bbox（免费，见"补丁三"） */
  _bounds?: L.LatLngBounds
  _pkZ?: number
  _pkX?: number
  _pkY?: number
  /** 上一轮原版 `_update` 走完时，该图层整块都在渲染器裁剪框内（没有被裁掉任何边） */
  _upFull?: boolean
  /** DOM 上 `d` 实际是按哪套 (zoom, pixelOrigin) 画出来的（补丁四：同视角平移不再重写） */
  _upZ?: number
  _upX?: number
  _upY?: number
  /** 上一次真正跑完 `origUpdate` 时渲染器裁剪框的四个边（补丁八 a：全等即 d 逐字相同） */
  _ubx0?: number
  _uby0?: number
  _ubx1?: number
  _uby1?: number
  options?: { weight?: number; stroke?: boolean; noClip?: boolean }
  _update: () => void
  _project: () => void
  _convertLatLngs: (latlngs: unknown) => unknown
  _projectLatlngs: (latlngs: LlNode[], result: L.Point[][], projectedBounds: L.Bounds) => void
  _simplifyPoints: () => void
  _rings?: L.Point[][]
  _path?: SVGPathElement
}

/** `_latlngs` 的递归结构：要么是一环 LatLng，要么是更深一层的数组 */
type LlNode = LatLngLike[] | LlNode[]
type LatLngLike = { lat: number; lng: number }

type CrsLike = {
  scale: (zoom: number) => number
  projection: { R: number; MAX_LATITUDE?: number }
  transformation: { _a: number; _b: number; _c: number; _d: number }
}

/** 视口在经纬度上的包围盒（每次视角变化只算一遍，缓存在 renderer 上） */
type Vp = {
  z: number
  ox: number
  oy: number
  bx0: number
  by0: number
  bx1: number
  by1: number
  latMin: number
  latMax: number
  lngMin: number
  lngMax: number
  /** 跨 180° 经线或经纬度越界 → 预筛一律不做 */
  wrap: boolean
}

type VecRenderer = { _bounds?: L.Bounds; _vp?: Vp }

/** SVG 渲染器上记录「上一次真正裁剪时用的框」与当时的视角（补丁八 b） */
type SvgPerfProto = {
  _map?: L.Map
  _bounds?: L.Bounds
  _vpZ?: number
  _vpX?: number
  _vpY?: number
  _vpCx0?: number
  _vpCy0?: number
  _vpCx1?: number
  _vpCy1?: number
  _update: () => void
  _updatePaths: () => void
}

/** 被预筛跳过的图层把 `_pkZ` 记成这个值（真实 zoom 不可能为负） */
const DEFERRED = -1

/**
 * 补丁六 b：环数组 → 投影结果。键是**环数组对象本身**（`_latlngs` 里的那一层），
 * 多个图层共享同一组预转换 LatLng（浅滩 12 层）时第二层起直接命中。
 * 只存 (zoom, pixelOrigin) 的最后一组：视角一变就整体替换（旧点列随图层 `_rings` 一起被换掉后回收）。
 */
type RingProj = { z: number; ox: number; oy: number; pts: L.Point[]; min: L.Point; max: L.Point }
const ringProjCache = new WeakMap<object, RingProj>()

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
 * `nocull` / `nomemo` / `nopre` 是诊断档：三个补丁分开上，
 * 出视觉差异时能一眼看出是哪一半的责任（写这个模块时就是这么定的责）。
 */
const FLAG = PROBE && typeof location !== 'undefined'
  ? (/[?&]vecperf=(off|nocull|nomemo|nopre|noclip|noupdate)\b/.exec(location.search)?.[1] ?? '')
  : ''
const OFF = FLAG === 'off'
const NO_CULL = OFF || FLAG === 'nocull'
const NO_MEMO = OFF || FLAG === 'nomemo'
const NO_PRE = OFF || FLAG === 'nopre'
/** 补丁八（同视角状态不重算）的总开关；`?vecperf=noupdate` 关掉做 A/B */
const NO_UPD = OFF || FLAG === 'noupdate'
/**
 * 全局 `noClip`（补丁五）**默认关闭**，只在 `?vecperf=noclip` 下打开做 A/B。
 * 实测（剖析版 5174）：它让拖图变便宜（`updated` 554→256），但缩放反而崩 ——
 * 整环无裁剪写进 `d`，单次缩放后全图 SVG 文本 1.79MB（clip 下只有几 KB），
 * 放大 6 步 `_simplifyDPStep` 含子 499ms、`updated` 1062。所以默认走逐帧裁剪。
 */
const NO_CLIP_PATCH = PROBE && FLAG === 'noclip'

let installed = false

export function installVectorPerf(): void {
  if (installed) return
  installed = true
  if (OFF) return

  // Polygon 继承 Polyline，所以补在 Polyline 上就同时盖住陆地/国界/经纬网/航线。
  const proto = L.Polyline.prototype as unknown as VecPath
  /*
   * 补丁五：**全局 noClip** —— 仅 `?vecperf=noclip` 的 A/B 档，默认关闭（理由见常量定义处）。
   * 它确实省平移（同一视角 `d` 逐字不变，`_upZ` 命中整步跳过），但整环写进 `d` 让缩放变贵。
   */
  if (NO_CLIP_PATCH) {
    const po = proto.options as { noClip?: boolean } | undefined
    if (po) po.noClip = true
  }
  const origUpdate = proto._update
  const origProject = proto._project
  const origConvert = proto._convertLatLngs
  const origProjLatlngs = proto._projectLatlngs
  const origSimplifyPoints = proto._simplifyPoints

  const detail: Record<string, number> = {}
  const counters = {
    culled: 0, memoHit: 0, projected: 0, deferred: 0, updated: 0, fullHit: 0,
    /** 补丁八：同状态跳过的图层 `_update` 次数 / 整轮跳过的渲染器 `_updatePaths` 次数 / `SVG._update` 跳过的次数 */
    sameState: 0, pathsSkip: 0, viewSkip: 0, detail,
  }
  if (PROBE && typeof window !== 'undefined') {
    ;(window as unknown as { __vecPerf?: typeof counters }).__vecPerf = counters
  }

  proto._convertLatLngs = function (this: VecPath, latlngs: unknown) {
    this._pkZ = undefined // 几何换了 → 投影记忆作废（见文件头"补丁二"）
    this._upFull = undefined
    this._upZ = undefined
    this._ubx0 = undefined
    return origConvert.call(this, latlngs)
  }
  /*
   * 重新挂载 = 换一个新的 `<path>` 节点（`Path.onAdd` → `_initPath` 里 `create('path')`），
   * 但补丁的记忆挂在**图层对象**上。
   * 第 39 轮实测（map-legibility 抓到的）：同一图层 remove → add 后 `_project` 命中
   * 投影记忆、`_update` 命中补丁八的 sameState 记忆 → 双双 return，新节点没写 `d`，
   * 陆地 9 条合并 path 全是空属性（开发档 StrictMode 双跑 effect 就会触发；
   * 卸载再挂载的图层同理）。进 `onAdd` 一律清空记忆，让新节点按当前视野从头画。
   */
  {
    const pathProto = L.Path.prototype as unknown as {
      onAdd: (map: L.Map) => void
      _pkZ?: number
      _upZ?: number
      _upFull?: boolean
      _ubx0?: number
    }
    const origPathOnAdd = pathProto.onAdd
    pathProto.onAdd = function (this: {
      _pkZ?: number; _upZ?: number; _upFull?: boolean; _ubx0?: number
    }, map: L.Map) {
      this._pkZ = undefined
      this._upZ = undefined
      this._upFull = undefined
      this._ubx0 = undefined
      return origPathOnAdd.call(this, map)
    }
  }
  // 线宽变了 → 裁剪框外扩量（weight）与 _pxBounds 的 clickTolerance 都跟着变，两条记忆都作废
  {
    const pathProto = L.Path.prototype as unknown as {
      setStyle: (style: unknown) => unknown
      options?: { weight?: number }
      _upFull?: boolean
      _pkZ?: number
    }
    const origSetStyle = pathProto.setStyle
    pathProto.setStyle = function (this: { options?: { weight?: number }; _upFull?: boolean; _upZ?: number; _ubx0?: number; _pkZ?: number }, style: unknown) {
      const before = this.options?.weight
      const r = origSetStyle.call(this, style)
      if (this.options?.weight !== before) {
        this._upFull = undefined
        this._upZ = undefined
        this._ubx0 = undefined
        this._pkZ = undefined
      }
      return r
    }
  }

  if (!NO_MEMO || !NO_PRE) {
    proto._project = function (this: VecPath) {
      const map = this._map
      const origin = map?.getPixelOrigin()
      if (!map || !origin) return origProject.call(this)
      const zoom = map.getZoom()
      if (this._pkZ === zoom && this._pkX === origin.x && this._pkY === origin.y) {
        if (!NO_MEMO) {
          if (PROBE) counters.memoHit++
          return
        }
      }
      /*
       * 补丁三的预筛：按经纬度 bbox 判"这一帧注定看不见"就不投影（见文件头）。
       * 对上一帧画着东西的图层同样成立 —— 但那种图层的 DOM 里还留着按旧缩放画的 d，
       * 所以判定交给 `_update` 的 DEFERRED 分支去清（补丁七）。
       */
      if (!NO_PRE) {
        const lb = this._bounds
        if (lb && lb.isValid()) {
          const vp = viewportLl(map, this._renderer, zoom, origin)
          if (vp && !vp.wrap
            && llOutside(vp, lb.getSouth(), lb.getNorth(), lb.getWest(), lb.getEast(),
              degPerPx(zoom) * 16)) {
            this._pkZ = DEFERRED
            if (PROBE) counters.deferred++
            return
          }
        }
      }
      this._pkZ = zoom
      this._pkX = origin.x
      this._pkY = origin.y
      if (PROBE) counters.projected++
      return origProject.call(this)
    }
  }

  if (NO_CLIP_PATCH) {
    // 无裁剪时 `_parts` 是整条原始环：Leaflet 的 Douglas-Peucker（smoothFactor=1）会对整环跑
    // O(n log n)，实测缩放窗口 `_simplifyDPStep` 499ms。拿掉裁剪后简化不再省任何光栅化开销
    // （全环都进了 d），直接跳过。
    proto._simplifyPoints = function (this: VecPath) {
      if (this.options?.noClip) return
      return origSimplifyPoints.call(this)
    }
  }

  /*
   * 补丁六：`_projectLatlngs` 内联投影。
   *
   * 缩放结束（`_onZoomEnd`）要把每个可见图层逐点重投影。原版每个点走
   *   latLngToLayerPoint → toLatLng×2 → project → crs.latLngToPoint
   *   → SphericalMercator.project（new Point）→ Transformation._transform（就地）
   *   → _round（Math.round×2）→ _subtract（又 new Point）+ getPixelOrigin()
   * 一个点 3 个 Point 分配 + 6 次函数调用；实测缩放窗口里 latLngToPoint 自耗时 66ms、
   * GC 49ms、latLngToLayerPoint 15ms、_round 11ms、getPixelOrigin 13ms。
   * 这里把同一套公式在每层开头取一次常量（crs.scale / transformation / projection.R），
   * 逐点只做「clamp → sin → 两次乘加 → Math.round → 减原点 → new Point」。
   * **运算顺序与原版逐项对齐**（`R * lng * D`、`R * log((1+sin)/(1-sin)) / 2`、
   * `scale * (a * x + b)`），输出点逐位相同，不是近似（`probe-map-path-hash` 核对）。
   *
   * 【补丁六 b：按「环数组」共享投影结果（第 26 轮）】
   * 剖析版 M5-PREP 里内联投影仍占 `walk` 20.6ms：挂载时浅滩 12 层引用的是**同一组**
   * LatLng 环（`prepareGeoJson` 逐 Feature 缓存），同一份 15 环 / 31,038 点在同一个
   * (zoom, pixelOrigin) 下被投影了 12 遍。投影是纯函数（见补丁二），所以按环数组对象
   * 记 `{zoom, pixelOrigin, 点列, 本环 bbox}`：第二层起直接复用同一组 `L.Point`，
   * 外包盒用环的两个极值角 extend（与逐点 extend 的 bbox 恒等）。
   * 复用点列是否安全：Leaflet 的 `clipPolygon` / `clipSegment` / `simplify` / `pointsToPath`
   * 都只读环数组并产出新数组（`_parts` 每条线各自持有），默认开启裁剪时
   * `_parts = _rings` 那条路（可能别名写回）只在诊断档 `noClip` 下才会走。
   * `addLatLng` 会就地 push 进环数组，所以命中时还核对长度一致；几何换了（新数组）即自然失效。
   */
  proto._projectLatlngs = function (
    this: VecPath,
    latlngs: LlNode[],
    result: L.Point[][],
    projectedBounds: L.Bounds,
  ) {
    const map = this._map
    const origin = map?.getPixelOrigin()
    if (!map || !origin) return origProjLatlngs.call(this, latlngs, result, projectedBounds)
    const crs = map.options.crs as unknown as CrsLike
    const proj = crs.projection
    const tr = crs.transformation
    if (!proj || typeof proj.R !== 'number' || !tr) {
      return origProjLatlngs.call(this, latlngs, result, projectedBounds)
    }
    const zoom = map.getZoom()
    const scale = crs.scale(zoom)
    const R = proj.R
    const MAX = proj.MAX_LATITUDE ?? 85.0511287798
    const D = Math.PI / 180
    const a = tr._a, b = tr._b, c = tr._c, dd = tr._d
    const ox = origin.x, oy = origin.y
    const point = L.point
    const walk = (nodes: LlNode[]): void => {
      const len = nodes.length
      if (len === 0) return
      const first = nodes[0] as unknown as LatLngLike
      if (typeof first.lat === 'number') {
        const hit = ringProjCache.get(nodes as unknown as object)
        if (hit && hit.z === zoom && hit.ox === ox && hit.oy === oy && hit.pts.length === len) {
          result.push(hit.pts)
          projectedBounds.extend(hit.min)
          projectedBounds.extend(hit.max)
          return
        }
        const ring: L.Point[] = new Array(len)
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
        for (let i = 0; i < len; i++) {
          const ll = nodes[i] as unknown as LatLngLike
          let lat = ll.lat
          lat = lat > MAX ? MAX : lat < -MAX ? -MAX : lat
          const sin = Math.sin(lat * D)
          const xProj = R * ll.lng * D
          const yProj = R * Math.log((1 + sin) / (1 - sin)) / 2
          const x = Math.round(scale * (a * xProj + b)) - ox
          const y = Math.round(scale * (c * yProj + dd)) - oy
          ring[i] = point(x, y)
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
        const min = point(minX, minY)
        const max = point(maxX, maxY)
        projectedBounds.extend(min)
        projectedBounds.extend(max)
        ringProjCache.set(nodes as unknown as object, { z: zoom, ox, oy, pts: ring, min, max })
        result.push(ring)
      } else {
        for (let i = 0; i < len; i++) walk(nodes[i] as LlNode[])
      }
    }
    walk(latlngs)
  }

  /*
   * 三个补丁分开关的时候有一个坑要堵：`?vecperf=nocull`（只关裁剪）如果连"回头路"一起关掉，
   * 那么被预筛打过票的图层就永远回不来了 —— 一个只用于诊断的开关会自己制造空洞，
   * A/B 出来的差异就分不清是裁剪的责任还是这个洞的责任。所以这个包装在"裁剪或预筛
   * 任一开启"时都装上，里面按开关各管各的。
   */
  if (!NO_CULL || !NO_PRE) {
    proto._update = function (this: VecPath) {
      if (!this._map) return
      /*
       * 上一帧被预筛跳过 → 先用同一套判据重新判一次（这是"回头路"，见文件头"补丁三"）。
       * 还在视口外就继续跳过：DOM 上那条 path 本来就是 `'M0 0'`，什么都不会变。
       * 进了视口就退回原版 `_project` 真投影，后面照常裁剪。
       */
      if (this._pkZ === DEFERRED) {
        this._pkZ = undefined
        this._project()
        if (this._pkZ === DEFERRED) {
          if (PROBE) counters.culled++
          this._upFull = false
          this._upZ = undefined
          this._ubx0 = undefined
          // 上一帧的 d 是按旧缩放画的：留在新缩放的坐标里会错位，清成退化路径（只清一次）
          if ((this._parts?.length ?? 0) > 0) {
            this._parts = []
            const path = this._path
            if (path && path.getAttribute('d') !== 'M0 0') path.setAttribute('d', 'M0 0')
          }
          return
        }
      }
      const bounds = this._renderer?._bounds
      const px = this._pxBounds
      /*
       * 补丁八 a：输入全同（zoom + pixelOrigin + 渲染器裁剪框 + 线宽几何未变） →
       * 这次 `_update` 做出来的 `d` 与上一次逐字相同，直接跳过。
       * 典型命中：一次视角变化里 Leaflet 连跑的两轮 `_updatePaths`（moveend + viewreset）。
       */
      if (!NO_UPD && bounds && this._upZ !== undefined
        && this._ubx0 === bounds.min.x && this._uby0 === bounds.min.y
        && this._ubx1 === bounds.max.x && this._uby1 === bounds.max.y) {
        const map = this._map
        const originNow = map.getPixelOrigin()
        if (originNow && this._upZ === map.getZoom()
          && this._upX === originNow.x && this._upY === originNow.y) {
          if (PROBE) counters.sameState++
          return
        }
      }
      // 上一轮就没画出任何东西 + 这一轮仍在视口外 → 写下去也还是一条退化路径
      // 外扩余量只给 Polygon（`Polygon._clipPoints` 把裁剪框按 weight 外扩），
      // Polyline 用的是紧框（差一个 weight 的余量会让贴边线每轮都白跑一次 `_update`）
      if (!NO_CULL && bounds && px && (this._parts?.length ?? 0) === 0) {
        const w = this instanceof L.Polygon ? (this.options?.weight ?? 0) : 0
        if (outsideClip(bounds, px, w)) {
          if (PROBE) counters.culled++
          this._upFull = false
          return
        }
      }
      /*
       * 补丁四：平移结束时不重算「整块都在裁剪框内」的图层。
       *
       * 纯平移不换 zoom / pixelOrigin → 投影结果 `_pts` 逐位不变（补丁二已证），
       * 所以在 `_onMoveEnd` 里只有渲染器 `_bounds` 挪了位置。原版 Leaflet 仍然对每个图层
       * 重跑 clip → simplify → pointsToPath → setAttribute('d', 同一串字)：
       * 实测松手一次 1097 个可见 path 全写一遍（JS ~30ms），接着 GPU 进程把整片 SVG 重新
       * 光栅化（单帧 150ms）。而「上一轮就没被裁过、这一轮仍完整落在裁剪框内」的图层，
       * clipPolygon 返回的就是原环，d 与 DOM 现值逐字相同 —— 整步跳过，像素等价。
       */
      if (!OFF && bounds && px && (this._parts?.length ?? 0) > 0) {
        const map = this._map
        const origin = map.getPixelOrigin()
        const zoom = map.getZoom()
        const w = this.options?.weight
        const noClip = !!this.options?.noClip
        if (origin && this._upZ === zoom && this._upX === origin.x && this._upY === origin.y
          && (noClip || (this._upFull && insideClip(bounds, px, w)))) {
          if (PROBE) counters.fullHit++
          return
        }
        if (PROBE) {
          const paneCls = ((this._renderer as unknown as { _container?: HTMLElement })?._container?.parentElement?.getAttribute('class') ?? '').replace(/leaflet-pane ?|leaflet-/g, '') || '?'
          let k: string
          if (!origin) k = 'noOrigin'
          else if (this._upZ === undefined) k = 'noUpZ@' + paneCls + ':pk' + String(this._pkZ)
          else if (this._upZ !== zoom) k = 'zMiss'
          else if (this._upX !== origin.x || this._upY !== origin.y) k = 'xyMiss'
          else if (!noClip && !this._upFull) {
            k = insideClip(bounds, px, w) ? 'notFullButInside' : 'partialClip'
          } else k = 'other:' + (noClip ? 'noclip' : 'clip')
          detail[k] = (detail[k] ?? 0) + 1
        }
      }
      if (PROBE) {
        counters.updated++
        if (!bounds || !px) detail.noBox = (detail.noBox ?? 0) + 1
        else if ((this._parts?.length ?? 0) === 0) {
          const paneCls = ((this._renderer as unknown as { _container?: HTMLElement })?._container?.parentElement?.getAttribute('class') ?? '').replace(/leaflet-pane ?|leaflet-/g, '') || '?'
          const k = 'empty@' + paneCls + ':pk' + String(this._pkZ) + ':' + ((this._bounds && this._bounds.isValid()) ? 'b' : 'nb')
          detail[k] = (detail[k] ?? 0) + 1
          const dbg = (window as unknown as { __vecSamples?: unknown[] }).__vecSamples
          if (dbg && dbg.length < 24) {
            dbg.push({
              pane: paneCls, px: [px.min.x, px.min.y, px.max.x, px.max.y],
              b: bounds ? [bounds.min.x, bounds.min.y, bounds.max.x, bounds.max.y] : null,
              w: this.options?.weight, isPoly: this instanceof L.Polygon, noclip: !!this.options?.noClip,
              rings: this._rings?.length ?? -1, ring0: this._rings?.[0]?.length ?? -1,
              upZ: this._upZ, upX: this._upX, pkZ: this._pkZ, upFull: this._upFull,
            })
          }
        }
      }
      origUpdate.call(this)
      if (PROBE) {
        const paneCls = ((this._renderer as unknown as { _container?: HTMLElement })?._container?.parentElement?.getAttribute('class') ?? '').replace(/leaflet-pane ?|leaflet-/g, '') || '?'
        const dl = this._path?.getAttribute('d')?.length ?? 0
        const k = 'bytes@' + paneCls + ':' + String(this.options?.weight ?? '')
        detail[k] = (detail[k] ?? 0) + dl
      }
      const b2 = this._renderer?._bounds
      const origin2 = this._map.getPixelOrigin()
      const zoom2 = this._map.getZoom()
      this._upFull = !!(b2 && this._pxBounds && (this._parts?.length ?? 0) > 0
        && insideClip(b2, this._pxBounds, this.options?.weight))
      if (origin2 && this._pkZ === zoom2 && this._pkX === origin2.x && this._pkY === origin2.y) {
        this._upZ = zoom2
        this._upX = origin2.x
        this._upY = origin2.y
        if (b2) {
          this._ubx0 = b2.min.x
          this._uby0 = b2.min.y
          this._ubx1 = b2.max.x
          this._uby1 = b2.max.y
        } else {
          this._ubx0 = undefined
        }
      } else {
        this._upZ = undefined
        this._ubx0 = undefined
      }
      return
    }
  }

  /*
   * 补丁八 b：渲染器级整轮跳过（见文件头"补丁八"）。
   *
   * 只挂在 `L.SVG.prototype`（Canvas 渲染器有自己的 `_updatePaths`，不受影响）。
   * `SVG._update` 每次都会先更新 `_bounds` 与 viewBox 再 fire('update')，
   * 所以跳过 `_updatePaths` 后画面平移依旧正确，只是不再重写 `d`。
   */
  if (!NO_UPD) {
    const svgProto = (L as unknown as { SVG?: { prototype: SvgPerfProto & { options?: { padding?: number } } } }).SVG?.prototype
    /*
     * 补丁八 d：SVG 渲染器的裁剪框外扩量 padding 0.1 → 0.2（只影响 SVG 自己的 options）。
     * 补丁八 b/c 的「免费平移」只在可见区域还落在裁剪框里时成立，框 = 视口 ± padding。
     * 0.1 时 1440×900 的边距只有 144×90px —— 拖一下、连续平移四十几帧就出框，
     * 出框那一帧要把所有可见 path 重裁 + 整层重新光栅化（剖析版实测 z3 一帧 433ms）。
     * 0.2 → 288×180px：一般拖拽（半个屏内）松手不触发重裁，连续平移 90 帧 3px/帧
     * （270px）也不再中途出框；而出框时的重裁成本几乎不变（框 1.56×面积对应
     * 只多保留边界附近一圈顶点，实测见 .workbuddy/_motion39.mjs after3 / 缩放行）。
     */
    if (svgProto && svgProto.options) {
      if (!Object.prototype.hasOwnProperty.call(svgProto, 'options')) svgProto.options = { ...svgProto.options }
      svgProto.options.padding = 0.2
    }
    if (svgProto && typeof svgProto._updatePaths === 'function') {
      /** 新视口（可见区域，layer 坐标）是否整块落在「上一次真正裁剪时用的框」里 */
      const visibleStillInside = (r: SvgPerfProto): boolean => {
        const map = r._map
        if (!map || !r._bounds) return false
        if (r._vpCx0 === undefined || r._vpCy0 === undefined
          || r._vpCx1 === undefined || r._vpCy1 === undefined) return false
        const origin = map.getPixelOrigin()
        if (!origin || r._vpZ !== map.getZoom() || r._vpX !== origin.x || r._vpY !== origin.y) return false
        const size = map.getSize()
        const tl = map.containerPointToLayerPoint(L.point(0, 0))
        // 留 1px 取整余量（裁剪边界含端点，见文件头）
        return tl.x >= r._vpCx0 + 1 && tl.y >= r._vpCy0 + 1
          && tl.x + size.x <= r._vpCx1 - 1 && tl.y + size.y <= r._vpCy1 - 1
      }
      const record = (r: SvgPerfProto): void => {
        const map = r._map
        const o2 = map?.getPixelOrigin()
        const b2 = r._bounds
        if (map && o2 && b2) {
          r._vpZ = map.getZoom()
          r._vpX = o2.x
          r._vpY = o2.y
          r._vpCx0 = b2.min.x
          r._vpCy0 = b2.min.y
          r._vpCx1 = b2.max.x
          r._vpCy1 = b2.max.y
        } else {
          r._vpZ = undefined
        }
      }
      /*
       * 补丁八 c：`SVG._update` 整步跳过。
       * 只跳过 `_updatePaths` 还不够——实测（剖析版 1440×900，z5）JS 已经从
       * 857ms 掉到近 0，但帧间隔仍是 150ms：`SVG._update` 每帧还在写
       * `container.setAttribute('viewBox', ...)` 和 `setPosition(container, b.min)`，
       * 浏览器于是把整层 SVG 重新光栅化（z3 全-world 海岸线要 450ms/帧）。
       * 可见区域还在旧裁剪框里时，`d`、容器位置、viewBox **全都不用动**：
       * mapPane 自己带着 CSS transform 平移（拖拽中本来就是这条路径，60fps），
       * 裁剪框也覆盖得住新视口 → 直接 return，一个 DOM 属性都不写。
       * 代价：`renderer._bounds` 保留旧值（= 旧裁剪框，仍包住可见区）——
       * 与 DOM 上真正用的裁剪框一致；超出边距时照常走原版 `_update` 更新。
       */
      if (typeof svgProto._update === 'function') {
        const origSvgUpdate = svgProto._update
        svgProto._update = function (this: SvgPerfProto) {
          if (visibleStillInside(this)) {
            if (PROBE) counters.viewSkip++
            return
          }
          origSvgUpdate.call(this)
          /*
           * 首次登记（第 39 轮 e2e 抓到的缝）：`Renderer.onAdd` 的顺序是
           * `this._update(); this.on('update', this._updatePaths, this);`
           * —— 挂载时第一次 `_update` 触发 'update' 时监听器还没绑上，
           * 所以 `_updatePaths` 包装根本没跑过、`record` 一直没执行；
           * 图层各自 `onAdd` 时直接画 d，也不经过渲染器的 'update'。
           * 结果：**第一次** moveend 时 `_vp*` 还是空的 → 照旧全量重裁一次
           * （玩家第一次拖地图/松手就是那 100~400ms 的卡顿），之后才进快路。
           * 在 `_update` 包装里补一次登记：原版返回时若正处于缩放动画且已有
           * `_bounds`，`SVG._update` 会直接 return（上面那两行没有真正按当前
           * zoom 重算），这种状态不能当"已按此状态裁剪过"记进去。
           */
          const mp = this._map as unknown as { _animatingZoom?: boolean } | undefined
          if (!(mp && mp._animatingZoom && this._bounds)) record(this)
        }
      }
      const origUpdatePaths = svgProto._updatePaths
      svgProto._updatePaths = function (this: SvgPerfProto) {
        const map = this._map
        if (!map || !this._bounds) {
          this._vpZ = undefined
          return origUpdatePaths.call(this)
        }
        if (visibleStillInside(this)) {
          if (PROBE) counters.pathsSkip++
          return
        }
        origUpdatePaths.call(this)
        record(this)
      }
    }
  }
}

/** `px` 整块都在渲染器裁剪框内（按描边宽度外扩）——clip 不会切掉任何一点 */
function insideClip(bounds: L.Bounds, px: L.Bounds, weight: number | undefined): boolean {
  const w = weight ?? 0
  return px.min.x >= bounds.min.x - w && px.max.x <= bounds.max.x + w
    && px.min.y >= bounds.min.y - w && px.max.y <= bounds.max.y + w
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

/**
 * 视口在经纬度上的包围盒。**每个视角只算一次**（缓存在 renderer 上，3418 层共用）。
 *
 * 键取了 7 个数（zoom + 像素原点 + 渲染器 `_bounds` 四个边），因为
 * `_renderer._bounds` 会随容器尺寸/内边距变，而像素原点会随平移变 ——
 * 只要其中一个动了，换算出来的经纬度包围盒就不一样。
 */
function viewportLl(map: L.Map, r: VecRenderer | undefined, zoom: number, origin: L.Point): Vp | null {
  const b = r?._bounds
  if (!r || !b) return null
  const ox = origin.x, oy = origin.y
  const bx0 = b.min.x, by0 = b.min.y, bx1 = b.max.x, by1 = b.max.y
  const last = r._vp
  if (last && last.z === zoom && last.ox === ox && last.oy === oy
    && last.bx0 === bx0 && last.by0 === by0 && last.bx1 === bx1 && last.by1 === by1) return last
  const tl = map.unproject(L.point(bx0 + ox, by0 + oy), zoom)
  const br = map.unproject(L.point(bx1 + ox, by1 + oy), zoom)
  const vp: Vp = {
    z: zoom, ox, oy, bx0, by0, bx1, by1,
    latMin: Math.min(tl.lat, br.lat), latMax: Math.max(tl.lat, br.lat),
    lngMin: Math.min(tl.lng, br.lng), lngMax: Math.max(tl.lng, br.lng),
    wrap: Math.abs(tl.lng) > 180 || Math.abs(br.lng) > 180 || Math.abs(tl.lng - br.lng) > 200,
  }
  r._vp = vp
  return vp
}

/** 一度经度在这个 zoom 下等于多少像素的倒数（用经度差做余量，纬度量纲近似即可） */
function degPerPx(zoom: number): number {
  return 360 / (256 * Math.pow(2, zoom))
}

/** 图层的经纬度 bbox 与视口 bbox 一定不相交？余量 `m` 用度表示，见文件头"两条保守措施" */
function llOutside(vp: Vp, latMin: number, latMax: number, lngMin: number, lngMax: number, m: number): boolean {
  return latMax < vp.latMin - m || latMin > vp.latMax + m
    || lngMax < vp.lngMin - m || lngMin > vp.lngMax + m
}
