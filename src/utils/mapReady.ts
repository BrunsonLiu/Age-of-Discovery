/**
 * 「地图已经能看了」—— **全项目唯一的那条判据**。
 *
 * 【原来它在哪儿】`pages/MainMap.tsx` 里那段预取 effect 自己写了一个
 * rAF 轮询：`.leaflet-overlay-pane path` 超过 100 条 = 陆地多边形画出来了。
 * 那条注释写着"与 e2e 的『可看』判据同一口径"。
 *
 * 【为什么现在要提出来】2026-12-08 加的"到港预取航段几何"（`utils/routePrefetch`）
 * 也要等这个时刻：它一次要占主线程 ~100ms（A*），
 * 而 `landDataReady` 一变就开算的话，那 100ms 会正好压在地图首帧上 ——
 * 首屏要多等一截，换来的只是"面板快一点"。同一件事要等同一个时刻，
 * 所以判据只能有一份（抄两遍 = 迟早一处改成 >200 而另一处还是 >100）。
 *
 * 【为什么不是 `landDataReady`】那个只是"海陆掩码到位"，此刻 MapView 才刚挂载、
 * 陆地还没画、玩家还看不见任何东西。真正能看 = 多边形进了 DOM。
 *
 * 【兜底】地图因为异常没画出来时也要放行（8 秒），否则预取永远不发生 ——
 * 那不是"更安全"，是把一个失效模式藏起来。
 */
export function whenMapDrawn(onReady: () => void, fallbackMs = 8000): () => void {
  let done = false
  let raf = 0
  let timer = 0

  const fire = () => {
    if (done) return
    done = true
    cancelAnimationFrame(raf)
    window.clearTimeout(timer)
    onReady()
  }

  /*
   * 【第 27 轮：判据从「>100 条 path」改成「带 land-layer 的 path 存在」】
   * 陆地原先一 Feature 一条 path（1,420 条），>100 只是它的代理指标；
   * 第 27 轮把同样式的陆地合并成十几条多环 path（几何逐点不变），条数不再够判。
   * PreparedGeoJSON 给陆地图层的 path 加了 className="land-layer"（见 MapView），
   * 直接认"陆地那层的 path 进了 DOM"比数条数更贴近判据本意。
   */
  const tick = () => {
    if (document.querySelector('.leaflet-overlay-pane path.land-layer')) fire()
    else raf = requestAnimationFrame(tick)
  }

  raf = requestAnimationFrame(tick)
  timer = window.setTimeout(fire, fallbackMs)

  return () => {
    done = true
    cancelAnimationFrame(raf)
    window.clearTimeout(timer)
  }
}
