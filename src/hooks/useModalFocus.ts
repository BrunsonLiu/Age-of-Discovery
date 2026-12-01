import { useEffect, useRef } from 'react'

/**
 * 模态/整屏浮层的焦点接管：打开时把焦点搬进来，关掉时还回去。
 *
 * 【为什么要有这一条】全站原来没有任何 focus 管理（`grep -rn "\.focus()" src/` 零命中）。
 * 键盘玩家按 7 打开「贸易」，焦点还留在被面板盖住的海图上，按 Tab 走的是
 * **面板背后**的侧栏按钮 —— 看得见的控件一个也到不了；事件卡弹出时同理，
 * 读屏软件也不会被告知"有个对话框盖住了整个屏幕"。
 *
 * 【用法】
 *   const ref = useModalFocus<HTMLDivElement>()
 *   <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={标题}>
 *
 * 三个约束，缺一个就白做：
 *   · 容器必须 `tabIndex={-1}` —— 不可聚焦的元素 `.focus()` 是空操作；
 *   · `preventScroll: true` —— 焦点一落，浏览器会尝试把它滚进视口；
 *     整屏面板本来就在视口里，滚一下反而让标题带抖半帧；
 *   · 卸载时还给**原来那个元素** —— 否则关掉面板后键盘"失联"，
 *     下一次 Tab 从文档开头重新数。
 *
 * 容器不画焦点环由 index.css 的 `[tabindex='-1']:focus-visible { outline: none }`
 * 兜住（键盘触发时浏览器会把程序化聚焦也当成 focus-visible）。
 */
export function useModalFocus<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T>(null)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    ref.current?.focus({ preventScroll: true })
    return () => {
      try { prev?.focus?.({ preventScroll: true }) } catch { /* 元素可能已经卸载 */ }
    }
  }, [])

  /*
   * ---- Tab 循环：不许跑回被盖住的界面 ----
   *
   * 只把焦点搬进来还不够：面板里 Tab 到最后一个控件之后，焦点会继续走到
   * **面板背后**的海图按钮（它们还在 DOM 里、只是被盖住），键盘玩家于是
   * "看得见的都不响应、响应的都看不见"。`aria-modal` 只对读屏软件有意义，
   * 浏览器不会因此改变 Tab 顺序。
   *
   * 这里用最朴素也最可靠的做法：捕获 Tab，在首尾两个可聚焦元素之间环回。
   * 不用 `inert` 是因为整屏面板与海图是**兄弟节点**，给海图挂 inert 需要
   * 在 MainMap 里维护一份"现在有没有浮层"的清单（面板、册子、事件卡、出航计划、
   * 小游戏、翻船屏…），漏一处就是那条路径上的 Tab 又会漏出去。
   *
   * 捕获阶段（capture: true）挂：面板内部若有自己的 keydown（列的左右键之类），
   * 也不会先把 Tab 吃掉。
   */
  useEffect(() => {
    const root = ref.current
    if (!root) return
    const FOCUSABLE = [
      'a[href]', 'button:not([disabled])', 'input:not([disabled])',
      'select:not([disabled])', 'textarea:not([disabled])',
      '[tabindex]:not([tabindex="-1"])',
    ].join(',')
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.altKey || e.ctrlKey || e.metaKey) return
      const items = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE))
        .filter((el) => el.offsetParent !== null || el.getClientRects().length > 0)
      /*
       * 面板里一个可聚焦控件都没有时（小游戏就是这种：里面的按钮全是触屏替代，
       * 标了 tabIndex={-1}，键盘玩法走的是游戏自己的按键），不能就这么放行 ——
       * 放行的结果是焦点一路 Tab 到被盖住的事件卡/海图上。
       * 这里把焦点摁在容器上：没有可去的地方，就哪儿也别去。
       */
      if (items.length === 0) {
        if (e.key === 'Tab') {
          e.preventDefault()
          root.focus({ preventScroll: true })
        }
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement as HTMLElement | null
      const inside = !!active && (active === root || root.contains(active))
      if (e.shiftKey) {
        if (!inside || active === root || active === first) {
          e.preventDefault()
          last.focus({ preventScroll: true })
        }
      } else if (!inside || active === root || active === last) {
        /*
         * `active === root` 这一支是必须的：焦点刚被搬进容器时停在**容器自己**身上，
         * 这时按 Tab 的默认行为是"从当前位置往后找下一个可聚焦元素" ——
         * 面板内的控件都在 DOM 后面，正常能找到；但小游戏的按钮全是触屏替代
         * （tabIndex={-1}），面板内**一个可聚焦元素都没有**，浏览器就直接
         * 走到被盖住的事件卡上去了。实测：连按 10 次 Tab 泄漏 10 次。
         */
        e.preventDefault()
        first.focus({ preventScroll: true })
      }
    }
    root.addEventListener('keydown', onKey, true)
    return () => root.removeEventListener('keydown', onKey, true)
  }, [])

  return ref
}
