import { useGameStore } from '@/store/useGameStore'
import { Compass, Scroll, Trophy, AlertTriangle, Coins, X } from 'lucide-react'
import type { NotificationKind } from '@/types'
import { useEffect, useRef, useState } from 'react'
import { useIsMobile, useShortViewport } from '@/hooks/useIsMobile'

/** 四类语义各一个线性图标：发现 / 史事 / 成就 / 赚钱机会（warning 留给真坏消息） */
const iconMap: Record<NotificationKind, typeof Compass> = {
  discovery: Compass,
  history: Scroll,
  achievement: Trophy,
  market: Coins,
  warning: AlertTriangle,
}

const colorMap: Record<NotificationKind, string> = {
  discovery: 'border-ocean-200/60 bg-slate-900/95',
  history: 'border-gold-400/60 bg-slate-900/95',
  achievement: 'border-gold-300/60 bg-slate-900/95',
  // 行情用金铜色（钱），不用红色 —— 它不是警告
  market: 'border-gold-500/70 bg-slate-900/95',
  warning: 'border-danger-300/60 bg-slate-900/95',
}

const iconColorMap: Record<NotificationKind, string> = {
  discovery: 'text-ocean-200',
  history: 'text-gold-400',
  achievement: 'text-gold-300',
  market: 'text-gold-300',
  warning: 'text-danger-300',
}

interface VisibleNotification {
  id: string
  type: NotificationKind
  title: string
  message: string
  timestamp: number
  removing: boolean
}

const AUTO_DISMISS_MS = 3500
const REMOVE_AFTER_ANIM_MS = 500

/**
 * 同时最多显示几条。
 *
 * 通知是**奖励反馈**，不紧急；但它固定在右上角，而右侧面板（贸易/港口/船厂）
 * 也在右上角。早期版本一次渲染全部通知——一次交易同时解锁 4 个成就时，
 * 4 条通知叠起来把整个面板盖住，玩家 3.5 秒内什么都点不了。
 * 超出的折叠成「+N」，内容不丢（前几条消失后自然补位）。
 */
const MAX_VISIBLE = 2

export default function NotificationToast() {
  const notifications = useGameStore(s => s.notifications)
  const activePanel = useGameStore(s => s.activePanel)
  const removeNotification = useGameStore(s => s.removeNotification)
  const [visible, setVisible] = useState<VisibleNotification[]>([])
  const visibleRef = useRef<VisibleNotification[]>([])
  const isMobile = useIsMobile()
  const short = useShortViewport()

  useEffect(() => {
    visibleRef.current = visible
  }, [visible])

  useEffect(() => {
    if (notifications.length === 0) {
      setVisible(prev => prev.length > 0 ? [] : prev)
      return
    }

    const prevById = new Map(visibleRef.current.map(v => [v.id, v]))
    const newVisible = notifications.map(n => {
      const existing = prevById.get(n.id)
      return existing ?? { ...n, removing: false }
    })
    setVisible(newVisible)
  }, [notifications])

  useEffect(() => {
    if (visible.length === 0) return

    const timers: ReturnType<typeof setTimeout>[] = []

    for (const n of visible) {
      if (n.removing) continue
      const dismissTimer = setTimeout(() => {
        setVisible(prev => prev.map(v => v.id === n.id ? { ...v, removing: true } : v))
      }, AUTO_DISMISS_MS)
      const removeTimer = setTimeout(() => {
        removeNotification(n.id)
      }, AUTO_DISMISS_MS + REMOVE_AFTER_ANIM_MS)
      timers.push(dismissTimer, removeTimer)
    }

    return () => timers.forEach(clearTimeout)
  }, [visible, removeNotification])

  const handleDismiss = (id: string) => {
    setVisible(prev => prev.map(v => v.id === id ? { ...v, removing: true } : v))
    setTimeout(() => removeNotification(id), REMOVE_AFTER_ANIM_MS)
  }

  if (visible.length === 0) return null

  const shown = visible.slice(0, MAX_VISIBLE)
  const overflow = visible.length - shown.length
  /**
   * 面板开着时，通知改停面板底部中央。
   *
   * 【为什么不是原来那套"滑到面板左边"】那是给右侧 320~416px 窄浮窗设计的；
   * 2026-11-17 起四块面板都是**整屏**（Z.PANEL_FULL=66），横移没有"左边"可去，
   * 而且层级本来就低一档 —— 实测整条通知被面板盖住，交易解锁的成就一次也看不见。
   * 现在：层级提到 68（见 MainMap 的 Z.NOTIFICATION），位置挪到面板下沿上方，
   * 不压标题/页签/关闭，只临时盖住底部那行按键提示。3.5 秒后自己退场。
   */
  const overPanel = activePanel != null
  /*
   * 手机横屏（844×390）两个数：通栏是 828px 宽（一句话的通知铺满 98% 屏），
   * 而且正好压在「船上 / 2D 海图」那一行（y 56~94）。
   * 所以窄屏也改成"定宽 352 + 居中"，横屏再下移到按钮行之下（top 104）。
   */

  return (
    // pointer-events-none：通知是纯展示，**绝不能挡住玩家的点击**。
    // 视觉上它可能压在右侧面板上，但下面的按钮照样能点。
    <div
      className={`absolute flex flex-col gap-2 pointer-events-none ${
        overPanel
          ? 'bottom-20 left-1/2 -translate-x-1/2 w-[min(22rem,calc(100vw-2rem))]'
          : isMobile
            ? `${short ? 'top-[6.5rem]' : 'top-[3.25rem]'} left-1/2 -translate-x-1/2 w-[min(22rem,calc(100vw-1rem))]`
            /* 固定 320 宽，不是 max-w：两条通知同时在场时，`max-w` 会让短标题那条
               缩成一小块，看起来像没对齐（实测"行情速报"比"发现新港口"窄一截）。 */
            : 'top-14 right-4 w-[320px]'
      }`}
    >      {shown.map(n => {
        const Icon = iconMap[n.type]
        return (
          <div
            key={n.id}
            className={`
              ${colorMap[n.type]}
              ${n.removing ? 'animate-slide-out-right' : 'animate-slide-in-right'}
              border rounded-lg p-3 backdrop-blur-sm shadow-xl
              flex items-start gap-3
            `}
          >
            <div className={`${iconColorMap[n.type]} mt-0.5 shrink-0`}>
              <Icon size={18} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-gold-100 font-serif text-[15px] tracking-wide truncate">{n.title}</div>
              {/*
                历史节点与**成就**的正文允许两行，其余保持单行紧凑。
                【为什么成就也要两行】成就正文里带数字（「赚到 120 金」「击退 2 次海盗」），
                单行 truncate 在 320 宽上实测截成「赚到 12…」—— 数字被切一半比不显示更糟。
              */}
              <div className={`text-gold-400 text-xs mt-0.5 ${n.type === 'history' || n.type === 'achievement' ? 'line-clamp-2' : 'truncate'}`}>
                {n.message}
              </div>
            </div>
            <button
              onClick={() => handleDismiss(n.id)}
              aria-label="关闭通知"
              className="pointer-events-auto -my-1 -mr-1 grid h-8 w-8 shrink-0 place-items-center rounded text-gold-600 hover:bg-gold-700/25 hover:text-gold-300 transition-colors"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        )
      })}
      {overflow > 0 && (
        <div className="self-end text-gold-500 text-xs font-serif px-2 py-0.5 rounded bg-ocean-900/85 border border-gold-700/25">
          还有 {overflow} 条通知
        </div>
      )}
    </div>
  )
}
