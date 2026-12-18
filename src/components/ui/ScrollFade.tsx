import { useEffect, useRef, useState, type ReactNode } from 'react'

/**
 * 可滚动列表 + 「下面还有内容」的渐隐提示。
 *
 * 【为什么不用滚动条来提示】
 * 面板里的商品/任务/日志列表都设了 max-h + overflow-y-auto，内容溢出是常态。
 * 但滚动条在这个环境里**靠不住**：
 *   · 7 个面板原来写的 `scrollbar-thin` 是 tailwind-scrollbar 插件的类名，
 *     本项目没装这个插件，等于一行样式都没生成；
 *   · 换成项目自己的 `.scroll-parchment`（::-webkit-scrollbar 6px 金色）后，
 *     Windows 的 overlay 滚动条策略会让它默认隐藏，只有滚动时闪一下。
 * 结果就是玩家看到「朱砂」被切一半、右边什么都没有，以为功能坏了。
 *
 * 【做法】
 * 不用滚动条，直接在底部盖一层渐变——有内容可滚时是"雾"，滚到底自动消失。
 * 这跟滚动条实现无关，任何浏览器、任何系统设置下都成立。
 *
 * 渐隐色默认 = `--panel-bg`(#14100b)，也就是六个整屏面板与航海志的底色。
 *
 * 【这条默认值原来是 #30241a，是错的】那是"侧边浮窗"时代的面板纸色，
 * 整屏化之后所有面板底色都成了 #14100b，而默认值没跟着改。
 * 后果实测（1440×900，像素取样）：航海志底部 28px 的带子里是
 * rgb(44.8, 33.7, 24.5)，旁边底色是 rgb(21,17,12) —— 亮度比 **1.21:1**，
 * 而且是**变亮**。在近黑面板上这不是"内容消散进底色"，是一条偏褐的亮带；
 * 航海志又几乎一直在滚，这条带子大部分时间都在屏幕上。
 * `VoyagePlanModal` 早有人显式传了 #14100b（注释还写着"不写 #30241a"），
 * 只修了一个调用点，航海志和舰队里的船只列表漏了。
 *
 * 现在默认值就是底色，需要别的底色（首屏那张 `parchment-bg-dark` 卡片）必须显式传。
 * 判据不读这个 prop，而是读**像素**：渐隐带内与带外的底色亮度比 ≤1.10
 * （test/e2e/scroll-fade.mjs），换个底色忘了传也会红。
 */
export default function ScrollFade({
  className = '',
  wrapperClassName = '',
  fadeColor = '#14100b',
  fadeHeight = 28,
  children,
}: {
  /** 滚动容器自己的类（max-h / overflow-y-auto / padding 都写这里） */
  className?: string
  /**
   * 最外层那个 `relative` 的类。
   *
   * 【为什么需要它】内部结构是 `relative`(定位渐隐) > 滚动 div > 渐隐层。
   * 当调用方想让滚动区**填满父容器**时，写在这层的 `h-full` 必须相对
   * `relative` 那一层算 —— 而它默认高度是 auto，`h-full` 会被解析成
   * `height: auto`，滚动区于是照内容撑高、整块溢出父级并被裁掉。
   * 实测：港口面板的卡片高 804 而滚动区 2652，底部服务按钮玩家永远看不到。
   */
  wrapperClassName?: string
  fadeColor?: string
  fadeHeight?: number
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [atBottom, setAtBottom] = useState(true)
  const [scrollable, setScrollable] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return

    const measure = () => {
      // 差 2px 容错：缩放/小数高度下 scrollTop 常差零点几
      const canScroll = el.scrollHeight > el.clientHeight + 2
      setScrollable(canScroll)
      setAtBottom(!canScroll || el.scrollTop + el.clientHeight >= el.scrollHeight - 2)
    }

    /*
     * 【第 29 轮：首次测量让过第一帧，不在挂载任务里强制整页布局】
     *
     * `measure()` 读 scrollHeight/clientHeight 会触发一次同步布局。挂载时同步调用，
     * 这次布局就把当时**整页**（含地图 DOM）算进去：桌面冷启动剖析
     * （`_prof_boot28.mjs`，不限速 1440×900）里 `measure` 自耗时最高 54.2ms，
     * 而且正好卡在首屏绘制前（第一个 200ms 桶）。
     *
     * 改成「rAF 之后的下一个宏任务」（与 MiniMap 画轮廓同款）：先让浏览器按自己的
     * 节奏完成这一帧的布局与绘制（那时布局无论如何都要算），测量时布局已干净，
     * 读的是缓存后的尺寸，几乎不花时间。
     *
     * 为什么不等价性成立：初始状态 `scrollable=false / atBottom=true` → `showFade=false`
     * → 渐隐层本来就透明；晚一两帧测量只是让渐隐晚一两帧出现（过渡本身还有 200ms）。
     * 滚动/resize/内容变化三种触发仍即时调用 measure，不经过这段延迟。
     */
    let alive = true
    let raf = 0
    let timer = 0
    raf = requestAnimationFrame(() => {
      timer = window.setTimeout(() => { if (alive) measure() }, 0)
    })
    el.addEventListener('scroll', measure, { passive: true })

    // 观察容器本身：内容少时容器高度会跟着变（< max-h），这时要重算"能不能滚"
    const ro = new ResizeObserver(measure)
    ro.observe(el)

    /**
     * 观察子树的 DOM 变化：内容已经撑满 max-h 之后，再往里加东西，
     * 容器高度**不会变**（被 max-h 卡住），ResizeObserver 就不会触发，
     * 于是"底部还有内容"的判断停留在旧值。贸易面板买入数量变化、
     * 日志新增一条都属于这种情况。所以内容变化必须单独听。
     */
    const mo = new MutationObserver(measure)
    mo.observe(el, { childList: true, subtree: true, characterData: true })

    return () => {
      alive = false
      cancelAnimationFrame(raf)
      window.clearTimeout(timer)
      el.removeEventListener('scroll', measure)
      ro.disconnect()
      mo.disconnect()
    }
  }, [])

  const showFade = scrollable && !atBottom

  return (
    /*
     * 传了 wrapperClassName 就由它完全接管定位。
     * 不能写成 `relative ${wrapperClassName}`：`relative` 与 `absolute`
     * 是同一属性，谁赢取决于 Tailwind 输出顺序 —— 实测 relative 赢，
     * absolute inset-0 被吃掉，滚动区又按内容撑高（2652px 溢出 804 的卡片）。
     */
    <div className={wrapperClassName || 'relative'}>
      <div ref={ref} className={className}>{children}</div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 transition-opacity duration-200"
        style={{
          height: fadeHeight,
          opacity: showFade ? 1 : 0,
          background: `linear-gradient(to top, ${fadeColor} 0%, ${fadeColor}b3 45%, transparent 100%)`,
        }}
      />
    </div>
  )
}
