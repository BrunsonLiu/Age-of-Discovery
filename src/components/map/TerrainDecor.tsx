import { useEffect, useRef, useState } from 'react'
import { useMap } from 'react-leaflet'
import L from 'leaflet'
import { buildTerrainSymbolsChunked, hasSnow, rankMaxForZoom, type TerrainSymbol } from '@/utils/terrainDecor'
import { loadElevationSampler, type ElevationSampler } from '@/utils/elevation'
import { runInIdleChunks } from '@/utils/idleChunks'
import { whenMapDrawn } from '@/utils/mapReady'

/**
 * 地形装饰层：把 terrainDecor 生成的山丘 / 树丛画到地图上。
 *
 * 【为什么从 divIcon 改成一块 canvas】
 * 第一版是每颗符号一个 `L.marker(divIcon)` —— 1260 个符号就是 1260 个 DOM 节点，
 * 每个还内联一段 `<svg>`。实测代价：把密度提一倍（2800 个）后，
 * 缩放时的帧间隔中位从 20.1ms 涨到 37.9ms（近翻倍），几乎线性。
 * 因为 Leaflet 在 pan/zoom 时要逐个 `_setPos` 重算每个 marker 的位置。
 *
 * 改成一块 canvas 之后：DOM 只有 1 个节点，重画成本与**视口内**的符号数相关
 * （视口裁剪后通常几百个），与总数无关。于是密度可以从 1260 提到 4400，
 * 而 pan/zoom 反而更轻。
 *
 * 【为什么符号仍是固定像素尺寸】
 * 用地理坐标画三角形，缩到 zoom 2 会退化成一条线、放到 zoom 8 又撑满屏幕。
 * canvas 每次重画都按「当前 zoom 下的屏幕像素」绘制，尺寸天然恒定；
 * 只有位置随投影变。这比 SVG 图层（符号会随缩放变形）更合适。
 *
 * 【为什么单独建一个 pane】
 * 默认 markerPane(z=600) 是港口标记住的。地形挤进同一层就得靠 DOM 顺序
 * 决定谁在上面。自定义 terrainPane(z=450) 夹在 overlayPane(400) 与
 * markerPane(600) 之间：地形压着陆地、被港口压着——正是想要的层次。
 *
 * 【为什么 canvas 要抵消 mapPane 的平移】
 * pane 会随地图拖动被 transform 平移。canvas 若留在原地（left:0），
 * 拖一下就会跑到屏幕外。Leaflet 自己的 SVG overlay 也是靠
 * `left = -mapPanePos` 把图层钉在屏幕上，这里照做。
 */

const TERRAIN_PANE = 'terrainPane'

/**
 * 画布在视口外多画一圈的边距（占视口比例，每边）。
 * 0.25 → 1440×900 时 360×225px：连续平移 3px/帧可以一直拖 120 帧才需要重画，
 * 一般拖拽（半屏内）松手不触发重画；225% 像素面积对位图内存也可接受。
 */
const PAD_RATIO = 0.25

/**
 * 山：双坡明暗 + 山脊线 + 雪顶，模仿古地图的笔触（26×19，锚点在底边中心）。
 *
 * 【为什么拆成左亮坡 / 右暗坡两整面】原来是「整座山一个平涂色 + 右侧一条窄暗带」，
 * 2 倍放大下读起来仍是一枚剪下来的三角纸片：没有受光面，也没有山脊。
 * 把两坡从峰顶各铺到山脚（各占一半），再补一笔山脊线，符号才有体积。
 */
const PEAK = {
  body: 'M2 18 L13 1 L24 18 Z',
  lit: 'M13 1 L2 18 L13 18 Z',
  shade: 'M13 1 L24 18 L13 18 Z',
  snow: 'M9.2 7.6 L13 1 L16.8 7.6 Z',
  ridge: 'M13 1.2 L13 11.5',
}

/** 树：两层针叶 + 受光面 + 树干（14×19，锚点在底边中心） */
const TREE = {
  lower: 'M7 4 L13 15.5 L1 15.5 Z',
  lowerLit: 'M7 4 L1 15.5 L7 15.5 Z',
  upper: 'M7 0.5 L11.4 9.4 L2.6 9.4 Z',
  upperLit: 'M7 0.5 L2.6 9.4 L7 9.4 Z',
  trunk: { x: 5.9, y: 15, w: 2.2, h: 3.2 },
}

/** Path2D 只建一次。SVG path 字符串可以直接喂给 Path2D 构造函数。 */
function makePaths() {
  return {
    peakBody: new Path2D(PEAK.body),
    peakLit: new Path2D(PEAK.lit),
    peakShade: new Path2D(PEAK.shade),
    peakSnow: new Path2D(PEAK.snow),
    peakRidge: new Path2D(PEAK.ridge),
    treeLower: new Path2D(TREE.lower),
    treeLowerLit: new Path2D(TREE.lowerLit),
    treeUpper: new Path2D(TREE.upper),
    treeUpperLit: new Path2D(TREE.upperLit),
  }
}

/**
 * 位置哈希 → 0~1。用于让"这座山有没有肩峰、在左还是在右"只取决于它自己的经纬度，
 * 而不消耗全局随机序列（团簇那次踩过：随机数消耗顺序一变，后面所有点整体错位）。
 */
function hash01(lat: number, lng: number): number {
  const v = Math.sin(lat * 12.9898 + lng * 78.233) * 43758.5453
  return v - Math.floor(v)
}

/** 画一座山。snow=true 才画雪顶——不是每座山都该有雪 */
function drawPeakAt(
  ctx: CanvasRenderingContext2D,
  paths: ReturnType<typeof makePaths>,
  x: number,
  y: number,
  scale: number,
  snow: boolean,
  faded = false,
) {
  // 锚点在底边中心：把局部坐标 (13,18) 对齐到 (x,y)
  ctx.save()
  ctx.translate(x - 13 * scale, y - 18 * scale)
  ctx.scale(scale, scale)

  // 山脚落影：让符号"踩"在羊皮纸上，而不是浮在纸面上
  ctx.fillStyle = faded ? 'rgba(86,60,28,0.09)' : 'rgba(86,60,28,0.15)'
  ctx.beginPath()
  ctx.ellipse(13, 18, 12.2, 2.2, 0, 0, Math.PI * 2)
  ctx.fill()

  // 肩峰整体后退一档：更淡、描边更细，读作"后面那座矮一点的山"
  ctx.fillStyle = faded ? 'rgba(146,116,72,0.66)' : 'rgba(138,106,62,0.72)'
  ctx.strokeStyle = faded ? 'rgba(63,44,20,0.60)' : 'rgba(63,44,20,0.75)'
  ctx.lineWidth = faded ? 0.8 : 1
  ctx.lineJoin = 'round'
  ctx.fill(paths.peakBody)
  ctx.stroke(paths.peakBody)

  // 左坡受光、右坡背光：两面各从峰顶铺到山脚，平涂三角这才有了体积
  ctx.fillStyle = faded ? 'rgba(255,242,208,0.09)' : 'rgba(255,242,208,0.15)'
  ctx.fill(paths.peakLit)
  ctx.fillStyle = faded ? 'rgba(63,44,20,0.20)' : 'rgba(63,44,20,0.30)'
  ctx.fill(paths.peakShade)

  // 山脊线：从峰顶落向山脚的一笔，把两坡分开
  ctx.strokeStyle = faded ? 'rgba(63,44,20,0.20)' : 'rgba(63,44,20,0.28)'
  ctx.lineWidth = 0.7
  ctx.lineCap = 'round'
  ctx.stroke(paths.peakRidge)

  if (snow) {
    ctx.fillStyle = 'rgba(247,240,216,0.75)'
    ctx.fill(paths.peakSnow)
  }

  ctx.restore()
}

/** 画一棵树。两层针叶 + 受光面 + 山脚落影（原来是单三角 + 树干） */
function drawTreeAt(
  ctx: CanvasRenderingContext2D,
  paths: ReturnType<typeof makePaths>,
  x: number,
  y: number,
  scale: number,
) {
  ctx.save()
  ctx.translate(x - 7 * scale, y - 18 * scale)
  ctx.scale(scale, scale)

  ctx.fillStyle = 'rgba(86,60,28,0.12)'
  ctx.beginPath()
  ctx.ellipse(7, 17.4, 5.4, 1.5, 0, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = 'rgba(91,107,54,0.62)'
  ctx.strokeStyle = 'rgba(51,64,28,0.70)'
  ctx.lineWidth = 0.9
  ctx.lineJoin = 'round'
  ctx.fill(paths.treeLower)
  ctx.stroke(paths.treeLower)
  ctx.fillStyle = 'rgba(190,206,128,0.18)'
  ctx.fill(paths.treeLowerLit)

  ctx.fill(paths.treeUpper)
  ctx.stroke(paths.treeUpper)
  ctx.fillStyle = 'rgba(190,206,128,0.20)'
  ctx.fill(paths.treeUpperLit)

  ctx.fillStyle = 'rgba(63,44,20,0.65)'
  ctx.fillRect(TREE.trunk.x, TREE.trunk.y, TREE.trunk.w, TREE.trunk.h)

  ctx.restore()
}

function drawSymbol(
  ctx: CanvasRenderingContext2D,
  paths: ReturnType<typeof makePaths>,
  s: TerrainSymbol,
  x: number,
  y: number,
) {
  const scale = s.scale

  if (s.kind === 'peak') {
    /*
     * 雪线：只有高纬（|lat| ≥ 48）才有雪顶。
     *
     * 【原来每座山都戴雪帽】`ctx.fill(paths.peakSnow)` 是**无条件**执行的，
     * 于是撒哈拉、阿拉伯半岛、印度的山尖上全是一撮白——5 倍放大下一眼就能看见，
     * 而且它是"事实错误"而不只是不好看：热带石灰岩山不该有永久积雪。
     * 雪线取 48°：阿尔卑斯（46~48）刚好在边缘、斯堪的纳维亚与北美北部有雪，
     * 地中海沿岸以南一律没有。
     */
    const snow = hasSnow(s.lat)

    /*
     * 肩峰：让山成"脉"而不是一堆孤立三角。
     *
     * 原来每座山都是一个等大的三角形，撒满整块陆地之后像图钉。
     * 手绘古地图上的山脉是**一组高低错落的三角**挤在一条脊线上。
     * 偏移必须够大：主峰底边 22 宽（半宽 11），肩峰缩到 0.62 后半宽只有 6.8——
     * 中心偏移小于 11 的话，肩峰会整块躲进主峰的范围里，
     * 只剩一条 5px 的边露在外面（第一版给 8.6，等于没画）。现在给 14.5。
     * 这里按位置哈希决定是否在大山旁边补 1~2 座小峰：小的先画（在后面）、
     * 偏一点底边、更淡更细，于是成组的山读作"一道山脊"。
     * 用 hash01 而不是随机数：符号的绘制顺序会随 zoom 变（rank 阈值筛掉一部分），
     * 一旦在这里消耗全局随机，同一个位置的山在不同缩放下会长得不一样。
     */
    const h = hash01(s.lat, s.lng)
    const shoulders = h > 0.78 ? 2 : h > 0.40 ? 1 : 0
    const side = hash01(s.lng, s.lat) > 0.5 ? 1 : -1
    for (let i = 0; i < shoulders; i++) {
      const dir = i === 0 ? side : -side
      const mag = i === 0 ? 1 : 0.78
      drawPeakAt(
        ctx,
        paths,
        x + dir * 14.5 * scale * mag,
        y + 2.2 * scale,
        scale * (i === 0 ? 0.62 : 0.52),
        snow,
        true,
      )
    }

    drawPeakAt(ctx, paths, x, y, scale, snow)
    return
  }

  drawTreeAt(ctx, paths, x, y, scale)
}

export default function TerrainDecor({ geojson }: { geojson: GeoJSON.GeoJsonObject }) {
  const map = useMap()

  /*
   * 高程采样器：决定"山画在哪里"。
   *
   * 【为什么要等它】符号一旦生成就是固定的世界坐标，先按随机画一遍、等高程到了
   * 再重画一遍，屏幕上会看到整片山"跳"一次。高程图只有 394KB，等它比看它跳好。
   * 加载失败（离线/资源 404）就退回不看高程的旧行为——不能让地形整层消失。
   */
  const [elev, setElev] = useState<{ ready: boolean; fn: ElevationSampler | null }>({ ready: false, fn: null })
  useEffect(() => {
    let alive = true
    /*
     * 【2026-12-15：高程图（126KB）等地图画出来再取，别抢首屏带宽】
     * 它是一个**装饰层**的输入（山/树画在哪），不是"能不能看见地图"的条件；
     * 原先它在 TerrainDecor 一挂载（陆地刚到、地图还没画完）就去 fetch，
     * 正好和海岸线/国界/字体挤在同一个首帧窗口里。
     * 等 `whenMapDrawn`（全项目唯一的地图可看判据）之后再取，地图先出来，
     * 符号随后按原来的空闲分片补齐 —— 观测不到"跳一下"，只观测到地图更早可看。
     */
    const cancel = whenMapDrawn(() => {
      loadElevationSampler(`${import.meta.env.BASE_URL}data/elev-map.webp`).then((fn) => {
        if (alive) setElev({ ready: true, fn })
      })
    })
    return () => { alive = false; cancel() }
  }, [])

  /*
   * 【为什么不再是 useMemo】实测冷启动（生产构建）到"陆地画出来"2.8 秒里，
   * `pointInRing` 一个人占 **2008ms** —— 和 3D 板的地形撒点是同一个函数，
   * 而 2D 这边走的是同步入口，整段卡在首屏上：地图还没出，主线程已经在算山该在哪。
   *
   * 改成渐进：先让地图（陆地、海岸、港口）立刻出来，山与树在接下来不到一秒里补上。
   * 符号是**装饰** —— 晚半秒到不影响"船在哪、岸在哪"这些要立刻读的信息。
   * 分片跑的是 3D 那边同一个生成器，所以两条路径的符号位置逐项相同（有单测守）。
   *
   * 【为什么跑完再一次性 setSymbols，而不是每片都 set】
   * 这个图层是一张整屏 canvas，每次 `symbols` 变化都会整层重画。
   * 逐片 set 会让它重画十几次，反而更卡；跑完一次性换上去只有一次重画。
   */
  const [symbols, setSymbols] = useState<TerrainSymbol[]>([])
  useEffect(() => {
    if (!elev.ready) { setSymbols([]); return }
    /*
     * 【为什么用空闲调度而不是 rAF】rAF 是"每帧固定塞 8ms"，实测时间轴显示
     * 撒点会从 1.2 秒一直占到 4.4 秒（每 200ms 占 170ms）—— 地图出来了，
     * 但玩家第一下拖地图排在装饰工作后面。
     * `runInIdleChunks` 只在浏览器真空闲时推进：玩家一操作就让路。
     * 详见 `utils/idleChunks` 里的取舍说明。
     */
    return runInIdleChunks(buildTerrainSymbolsChunked(geojson, { elevationAt: elev.fn ?? undefined }), setSymbols)
  }, [geojson, elev])
  const rafRef = useRef<number | null>(null)

  useEffect(() => {
    if (!map.getPane(TERRAIN_PANE)) {
      const pane = map.createPane(TERRAIN_PANE)
      pane.style.zIndex = '450'
      // 纯装饰层不接收指针事件：否则整块 canvas 会接住本该落到地图上的点击，
      // 玩家点海面出航就点不动了。
      pane.style.pointerEvents = 'none'
    }
    const pane = map.getPane(TERRAIN_PANE)
    if (!pane) return
    const paths = makePaths()

    const canvas = document.createElement('canvas')
    canvas.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;transition:opacity .12s linear;'
    canvas.setAttribute('aria-hidden', 'true')
    pane.appendChild(canvas)

    /*
     * 【第 40 轮：画布按 layer 坐标定位、随 mapPane 平移，纯平移不再重画符号】
     *
     * 原来 canvas 被"钉在屏幕上"（left = -mapPanePos），视口多大画布就多大，
     * 所以地图每挪 1px 每个符号的屏幕坐标都变 → 每个 `move` 帧整屏 clearRect +
     * 重画所有山/树（剖析版 z5 平移 100 帧：createIcon 28 + fill 27 + draw 22 + stroke 9ms，
     * 占帧间隔的大头，z5 只有 38fps、z3 25fps）。
     *
     * 改成：画布属于 terrainPane（在 mapPane 里，拖动时 Leaflet 用 CSS transform
     * 平移整棵子树）→ 按 **layer 坐标** 把符号画进画布，画布自身放在 layer 坐标
     * (left, top)，视口四周多画 PAD_RATIO 一圈。纯平移时浏览器只挪位图，一个符号
     * 都不用重画；等可见区快出画布边（或 zoom / pixelOrigin / 尺寸变了）才整体重画。
     * 与 SVG overlay 同一条思路（补丁八）：视觉逐像素一致，因为
     * container = layer + mapPanePos 这一等式对画布与符号同时成立。
     */
    type DrawnBox = {
      z: number; ox: number; oy: number; dpr: number; w: number; h: number
      left: number; top: number; right: number; bottom: number
    }
    let drawn: DrawnBox | null = null

    const draw = () => {
      rafRef.current = null
      const size = map.getSize()
      if (size.x === 0 || size.y === 0) return
      const origin = map.getPixelOrigin()
      if (!origin) return
      const dpr = window.devicePixelRatio || 1
      const zoom = map.getZoom()
      // 可见视口在 layer 坐标里的矩形（= 容器左上角换算回 layer 坐标）
      const tl = map.containerPointToLayerPoint(L.point(0, 0))
      const vx0 = tl.x, vy0 = tl.y, vx1 = tl.x + size.x, vy1 = tl.y + size.y
      if (drawn && drawn.z === zoom && drawn.ox === origin.x && drawn.oy === origin.y
        && drawn.dpr === dpr && drawn.w === size.x && drawn.h === size.y
        && vx0 >= drawn.left && vy0 >= drawn.top && vx1 <= drawn.right && vy1 <= drawn.bottom) {
        return
      }

      const padX = Math.round(size.x * PAD_RATIO)
      const padY = Math.round(size.y * PAD_RATIO)
      const left = Math.floor(vx0) - padX
      const top = Math.floor(vy0) - padY
      const cw = size.x + padX * 2
      const ch = size.y + padY * 2
      // 位图尺寸按 DPR 放大、CSS 尺寸按逻辑像素：否则 2 倍屏上符号发糊
      const bw = Math.round(cw * dpr)
      const bh = Math.round(ch * dpr)
      if (canvas.width !== bw || canvas.height !== bh) {
        canvas.width = bw
        canvas.height = bh
        canvas.style.width = `${cw}px`
        canvas.style.height = `${ch}px`
      }
      canvas.style.left = `${left}px`
      canvas.style.top = `${top}px`
      drawn = { z: zoom, ox: origin.x, oy: origin.y, dpr, w: size.x, h: size.y, left, top, right: left + cw, bottom: top + ch }

      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, cw, ch)

      // zoom 分级：拉远只画 rank 小的那一部分，拉近逐层放出来。
      // 阈值表挪到 utils（`rankMaxForZoom`）—— 它是纯逻辑，可以单测
      // "必须随缩放单调不减"和"放大后确实更密"，比埋在这里的魔法数字可靠。
      const rankMax = rankMaxForZoom(zoom)

      // 裁剪包围盒 = 画布矩形对应的经纬度（已含视口外那一圈 padding）；
      // 数据里上万颗符号，画布内通常只有几百颗，剩下的连投影都不必算。
      const sw = map.layerPointToLatLng(L.point(left, top + ch))
      const ne = map.layerPointToLatLng(L.point(left + cw, top))
      const south = sw.lat
      const north = ne.lat
      const west = sw.lng
      const east = ne.lng
      for (const s of symbols) {
        if (s.rank > rankMax) continue
        if (s.lat < south || s.lat > north) continue
        if (s.lng < west || s.lng > east) continue
        const p = map.latLngToLayerPoint([s.lat, s.lng])
        drawSymbol(ctx, paths, s, p.x - left, p.y - top)
      }
    }

    // move 在拖动过程中每帧触发一次，用 rAF 合并（一帧只画一次）
    const schedule = () => {
      if (rafRef.current != null) return
      rafRef.current = requestAnimationFrame(draw)
    }

    // zoom 动画期间 Leaflet 会对整个 mapPane 做 scale，canvas 作为子元素
    // 会被一起拉伸成一团糊。隐藏 250ms 比看糊图好（Leaflet 自己也隐藏 svg 层）。
    const hide = () => { canvas.style.opacity = '0' }
    const show = () => { canvas.style.opacity = '1'; schedule() }

    draw()
    map.on('move', schedule)
    map.on('moveend zoomend resize', schedule)
    map.on('zoomstart', hide)
    map.on('zoomend', show)

    return () => {
      map.off('move', schedule)
      map.off('moveend zoomend resize', schedule)
      map.off('zoomstart', hide)
      map.off('zoomend', show)
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current)
      canvas.remove()
    }
  }, [map, symbols])

  return null
}
