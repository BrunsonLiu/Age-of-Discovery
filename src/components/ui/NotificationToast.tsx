import { useGameStore } from '@/store/useGameStore'
import { useMapStore } from '@/store/useMapStore'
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
  const showHelp = useGameStore(s => s.showHelp)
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

  /* hooks 必须在早退之前：册子开着时也要走"停在下沿"那一档 */
  const recordsOpen = useMapStore(s => s.recordsOpen)

  const handleDismiss = (id: string) => {
    setVisible(prev => prev.map(v => v.id === id ? { ...v, removing: true } : v))
    setTimeout(() => removeNotification(id), REMOVE_AFTER_ANIM_MS)
  }

  if (visible.length === 0) return null

  /**
   * 面板开着时，通知改停面板底部中央。
   *
   * 【为什么不是原来那套"滑到面板左边"】那是给右侧 320~416px 窄浮窗设计的；
   * 2026-11-17 起四块面板都是**整屏**（Z.PANEL_FULL=66），横移没有"左边"可去，
   * 而且层级本来就低一档 —— 实测整条通知被面板盖住，交易解锁的成就一次也看不见。
   * 现在：层级提到 68（见 MainMap 的 Z.NOTIFICATION），位置挪到面板下沿上方，
   * 不压标题/页签/关闭，只临时盖住底部那行按键提示。3.5 秒后自己退场。
   * 航海志（recordsOpen）与四块操作面板同一档处理 —— 它也是整屏浮层。
   */
  /**
   * 【航海志也是整屏浮层，不能当"没有面板"】册子走的是 `mapStore.recordsOpen`，
   * 不是 `activePanel`。只判后者时，册子开着通知会被当成"在海上"放到顶部 ——
   * 实测 320 / 390：卡片 52~119 直接压在「航海志」标题（32~56）与页签上；
   * 1440 压在正文栏右上角。册子打开时同样要走"停在下沿"这一档。
   */
  const overPanel = activePanel != null || recordsOpen || showHelp
  /**
   * 【整屏浮层开着：通知一律做成"贴底一条"】
   *
   * 三块整屏浮层各有各的开关（四块操作面板 `activePanel`、航海志 `recordsOpen`、
   * 帮助 `showHelp`），原先只判了前两个 —— 帮助开着时通知落回"海上"那套顶部位置：
   * 320 实测卡片 52~119 卡在「航海指南」标题与目录之间，**读起来像手册里夹了一张卡**；
   * 1440 落在正文栏顶部。
   *
   * 位置也不再分"桌面 bottom-20 / 短视口贴底"：两者都会压到正文行（844×390 的面板
   * 正文只有 285px，停在中段正好盖住货物表头与掮客那一行）。现在统一贴到最下沿，
   * 只盖脚注那 36~40px 静态说明，高度 48px、只显示一条、正文单行。
   */
  const compactOverPanel = overPanel

  const maxVisible = compactOverPanel ? 1 : MAX_VISIBLE
  const shown = visible.slice(0, maxVisible)
  const overflow = visible.length - shown.length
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
        compactOverPanel
          ? 'bottom-0 left-1/2 -translate-x-1/2 w-[min(26rem,calc(100vw-1rem))] pb-0.5'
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
              border rounded-lg ${compactOverPanel ? 'px-2.5 py-1' : 'p-3'} backdrop-blur-sm shadow-xl
              flex items-center gap-2.5
            `}
          >
            <div className={`${iconColorMap[n.type]} shrink-0`}>
              <Icon size={18} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-gold-100 font-serif text-[15px] tracking-wide truncate">{n.title}</div>
              {/*
                【海上 / 非浮层档：正文一律允许两行】
                原来只给 history / achievement 两行（它们的正文带数字，「赚到 120 金」被
                单行 truncate 截成「赚到 12…」）。但 discovery / warning / market 也是整句话：
                行情速报「加的斯正高价收购：蔗糖、香料——运来此处出手最划算。」实测 27 字
                scrollWidth 311px，而 320 宽卡的正文只有 228px（≈19 字），单行直接切掉句尾；
                警告里「全舰默哀一分钟。他的物品被仔细收进一只木箱，等着有一天带回故乡。」
                同样被截。短的正文不会因此变高（line-clamp 只在溢出时换行），所以没有再按 type 分档。
                浮层贴底档仍保持单行 truncate —— 那档的高度 ≤52px 是 e2e 判据（只能盖脚注）。
              */}
              <div className={`text-gold-400 text-xs ${compactOverPanel ? 'mt-0' : 'mt-0.5'} ${
                compactOverPanel ? 'truncate' : 'line-clamp-2'
              }`}>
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
      {/* 【贴底那一档不摆「还有 N 条」】那枚小签会把整叠通知顶高 28px，
          一顶就压回买入行（实测卡片 304~356）。第二条不是丢了：前一条 3.5 秒后
          自己退场，队列里的下一条接着出现 —— 只是晚三秒，比压住玩家正在看的那行好。 */}
      {overflow > 0 && !compactOverPanel && (
        <div className="self-end text-gold-500 text-xs font-serif px-2 py-0.5 rounded bg-ocean-900/85 border border-gold-700/25">
          还有 {overflow} 条通知
        </div>
      )}
    </div>
  )
}
