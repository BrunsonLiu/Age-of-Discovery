import { X } from 'lucide-react'

/**
 * 整屏容器的关闭按钮 —— 全站只有这一份实现。
 *
 * 【为什么抽出来】原来是四份手写的：
 *   · `FullScreenPanel`（港口/贸易/造船/舰队/帮助 5 个面板）
 *   · `LogbookScreen`（航海志）
 *   · `DeckView`（甲板，压在海面上的胶囊）
 *   · `HarborInvite`（港口邀请卡，32×32 只有图标）
 * 实测（1440×900，`.workbuddy/_probe-close.mjs`）四份的差别是：
 *
 *   面板 88×38  圆角 2px  边框 rgb(163,127,52) 实色 + 金属牌底（plate-btn）
 *   航海志 88×42  圆角 2px  边框 rgba(138,108,42,.4) 半透明、无底
 *   甲板 82×34  圆角 9999px  黑底 60% + 模糊
 *   邀请卡 32×32  圆角 4px  图标 13px（其余都是 14）
 *
 * 玩家看到的是：从港口面板切到航海志，右上角那个「回海图」**高 4px、
 * 往下 12px（移动端）、边框从实金变成一圈淡线**。同一层级的两个整屏容器，
 * 同一个功能，同一个位置，长得不一样 —— 这不是"风格"，是没统一。
 *
 * 【为什么是三个变体而不是一个】甲板那枚按钮压在 3D 海面上、周围是浪花，
 * 必须自带黑底才读得出来（`bg-black/60` + `backdrop-blur`）；它做成胶囊
 * 是因为甲板上的另一枚「上甲板」就是胶囊，两者是一组。强行和面板统一成
 * 方角金属牌，会在一片海面上贴两块 UI 卡片。所以变体只保留材质差，
 * **尺寸档、图标尺寸、圆角档数不放松**：见 `close-consistency.mjs`。
 *
 * 【圆角只有两档】方角牌 2px（sm）/ 胶囊 full。中间那些 4px、6px 是
 * 历史遗留，这一族里不再出现。
 */
type Variant = 'plate' | 'pill' | 'icon'

interface PanelCloseButtonProps {
  onClick: () => void
  /** e2e 锚点，如 `trade-panel-close` */
  testId: string
  /** 按钮文字；`icon` 变体只读给屏幕阅读器 */
  label: string
  variant?: Variant
  /** 悬停提示，如「回海图（Esc）」 */
  title?: string
  className?: string
}

const SKIN: Record<Variant, string> = {
  // 金属牌：和面板里其他主要动作同一材质（`.plate-btn`）
  plate:
    'min-h-[32px] px-3 py-2 rounded-sm plate-btn text-sm font-serif text-gold-300 hover:text-gold-100 press transition-colors',
  // 压在海面上的胶囊：自带黑底，与「上甲板」成组
  pill:
    'px-3 py-2 rounded-full border border-gold-600/50 bg-black/60 text-xs text-parchment-100 backdrop-blur transition hover:bg-black/60',
  // 卡片角上的图标按钮：正方形，只有 X
  icon:
    'h-8 w-8 rounded-sm grid place-items-center text-gold-500 hover:text-gold-200 hover:bg-gold-700/25 press transition-colors',
}

export default function PanelCloseButton({
  onClick, testId, label, variant = 'plate', title, className = '',
}: PanelCloseButtonProps) {
  const iconOnly = variant === 'icon'
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      title={title ?? (iconOnly ? label : undefined)}
      aria-label={iconOnly ? label : undefined}
      className={`shrink-0 ${iconOnly ? '' : 'flex items-center gap-1.5'} ${SKIN[variant]} ${className}`}
    >
      {/*
        图标只有一档：14px。之前邀请卡写的是 13 —— 1px 的差看着无所谓，
        但它让"同一控件"这件事失去一个可判定的锚点（判据只能按档位查）。
      */}
      <X size={14} aria-hidden="true" />
      {/*
        文字：面板与航海志在窄屏只留图标（标题栏本来就窄，`sm` 起才放得下
        「回海图」三个字）；甲板胶囊一直带字，它靠这行字说明"这一下会离开甲板"；
        `icon` 变体不带可见文字，语义交给 `aria-label`。
      */}
      {!iconOnly && (
        <span className={variant === 'pill' ? '' : 'hidden sm:inline'}>{label}</span>
      )}
    </button>
  )
}
