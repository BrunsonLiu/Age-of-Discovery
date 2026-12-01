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
  return ref
}
