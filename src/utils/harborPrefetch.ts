import { harborBackdrop } from '@/data/portImages'

/**
 * 预取某一港的「岸上整屏」底图（21 张全景，单张 250~390KB）。
 *
 * 【为什么要有它（2026-12-17）】
 * 岸上视图的入场上屏依赖两样东西：`HarborView` 分块（prod 在主包里的
 * `prefetchSurface` 已经空闲取回）和这一港的全景图。全景图此前**只有**
 * `PortDetail` 的 useEffect 在取 —— 也就是"先打开港口面板、再从面板点「上岸走走」"
 * 这条路才热。可上岸还有两个入口不走港口面板：
 *   · 到港 9 秒的「靠岸邀请」条（HarborInvite）
 *   · 右侧栏 / 移动底栏常驻的海图↔岸上开关（以及键盘 A）
 * 从这两个入口进去时，图是 `HarborView` 挂上那一刻才开始下的：4G 上
 * 250~390KB 要等半秒以上，屏幕只有氛围渐变底兜着 —— 正是 harbor-enter-frames
 * 在"从面板进入"那条路修掉的那个空窗，只是换了一扇门又出现。
 *
 * 【为什么不在这里 import HarborView】分块预取在 `MainMap.prefetchSurface`
 * 里统一管（带 PROD 判断与空闲调度），这里只负责图；两件事分开计时各自可验。
 *
 * 【去重】同一 URL 只建一次 `Image`：PortDetail 与 MainMap 都会调，
 * 浏览器缓存本身会合并请求，但少建一个对象就少一份解码排队。
 */
const requested = new Set<string>()

export function prefetchHarborBackdrop(portId: number): void {
  const src = harborBackdrop(portId)
  if (!src || requested.has(src)) return
  requested.add(src)
  const im = new Image()
  /*
   * 低优先级 + 异步解码：这道预取虽排在"地图画完后的空闲"，但 4G 上那一刻
   * 首屏尾部往往还有字体/贴图在途（probe-load 的资源表里 noto map 字体、
   * paper_tile、elev-map 等都在地图之后才回来）。这张 250~390KB 的全景图
   * 只服务"玩家下一步点上岸"，晚几百毫秒到也来得及，不该和它们抢同一条下行。
   * `fetchPriority='low'` 让浏览器把它排在关键资源后面；去重仍按 URL 只建一次。
   */
  im.fetchPriority = 'low'
  im.decoding = 'async'
  im.src = src
}
