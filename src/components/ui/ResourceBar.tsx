import type { ReactNode } from 'react'
import { getStatusColor } from '@/utils/resourceColor'

interface ResourceBarProps {
  value: number
  maxValue: number
  label: string
  icon?: ReactNode
  /**
   * 数值右侧的补充说明，例如「还能撑 6.2 天」。
   *
   * 单独一个数量对玩家是不可行动的：68 份粮既可能是富余也可能是等死，
   * 差别全在每天吃多少、还要走几天。把折算结果摆在数字旁边，
   * 这条进度条才从装饰变成决策依据。
   */
  hint?: string
  /** 提示文案的颜色基调（默认跟随数值水位） */
  hintTone?: 'normal' | 'warn' | 'critical'
  /**
   * 变色阈值（按**数值**，不是百分比）。
   *
   * 为什么需要它：默认的 60% / 30% 对耐久度是合理的，但对士气不是——
   * 游戏的低士气规则是「< 45」（store 里 lowMorale 的判定线，
   * 低于它忠诚度每天掉 3）。若沿用 30%，士气 38 会显示成金色，
   * 而系统已经在按「士气崩溃」处理了——颜色在骗人。
   */
  warnBelow?: number
  criticalBelow?: number
  /**
   * 直接指定水位色（`normal` / `warn` / `critical`），跳过按数值算阈值。
   *
   * 给"危险与否不由百分比决定"的资源用：粮水的危险线是**还能撑几天对比这趟要走几天**，
   * 不是"还剩几成"。舰队面板里 食物 100/200 时条是金色（≤60% 判 warn），
   * 可它右边那句提示是「可撑 30+ 天」—— 同一行里两种说法打架。
   * 传了这个值，颜色就跟着游戏自己的判定走（`supplyTone`）。
   */
  tone?: 'normal' | 'warn' | 'critical'
}

const TONE_BG = { normal: 'bg-safe-400', warn: 'bg-gold-400', critical: 'bg-danger-400' } as const

export default function ResourceBar({
  value, maxValue, label, icon, hint, hintTone = 'normal', warnBelow, criticalBelow, tone,
}: ResourceBarProps) {
  const pct = Math.min(100, Math.max(0, (value / maxValue) * 100))
  const statusColor = tone ? TONE_BG[tone] : getStatusColor(value, maxValue, warnBelow, criticalBelow)
  const hintColor =
    hintTone === 'critical' ? 'text-danger-300'
      : hintTone === 'warn' ? 'text-gold-300'
        : 'text-gold-500'

  return (
    /*
     * 【单行对齐】原来是「标签 + 提示 + 数值」一行、进度条另一行的两行结构：
     * 舰队面板里连排四条时，每条占 44px，四条读起来像四段互不相干的小卡片，
     * 而真正要比的是**条的长度** —— 被压到第二行之后，四条的口径反而看不清。
     * 现在统一成一行：图标 | 标签（定宽）| 条（吃满剩余）| 提示 | 数值（右对齐定宽）。
     * 四条的槽起点、填充终点、数字右边界都在同一条竖线上。
     */
    <div className="flex items-center gap-2 md:gap-2.5 min-w-0">
      {icon && <span className="text-gold-400 shrink-0 flex items-center">{icon}</span>}
      <span className="text-[13px] text-gold-300 font-serif w-8 shrink-0">{label}</span>
      <div className="flex-1 min-w-[48px] h-1.5 bg-black/30 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-500 ease-out ${statusColor}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      {/*
        【提示列必须常驻，哪怕没有字】
        「可撑 30+ 天」这一列原来只在自己有字时才渲染（`{hint && …}`），
        于是有四条并排时，**有提示的两条轨道短 70px**：
        实测 食物/淡水 轨道 378..976（598px），士气/船员 378..1046（668px）。
        而这一屏让玩家做判断的方式恰恰是"比条的长短"——
        轨道右端不在同一条线上的时候，50% 看起来比 75% 还长。
        现在这列固定 5.5rem，没提示时留空，四条轨道的左右端点逐像素一致。
      */}
      {/*
        【320 这一行装不下，数字被挤到卡片外面】四列定宽 + 最小轨道 48：
        15(图标)+8+32(标签)+8+48(轨道)+8+88(提示)+8+72(数值)=287 > 320 的 280，
        实测「100/200」右缘到 306 —— 卡片右缘在 300，数字画在边框上。
        窄屏把提示与数值两列各收一档（68/56），轨道仍有 59~77，
        四条轨道的右端仍在同一条线上（这两列是定宽，四行共用）。
      */}
      <span
        aria-hidden={hint ? undefined : true}
        data-testid="resource-hint"
        data-hint-label={label}
        className={`block shrink-0 w-[5.5rem] max-[379px]:w-[4.25rem] text-right text-[12px] font-serif truncate ${hintColor}`}
      >
        {hint ?? ''}
      </span>
      <span className="text-[13px] sm:text-[15px] text-gold-400 font-mono tabular-nums w-[4.5rem] max-[379px]:w-[3.5rem] text-right shrink-0">
        {/*
          * 【斜杠后面是"上限"，不是"现值"】`120/200` 五个字形同亮度时，
          * 玩家要读完才知道哪个是现在、哪个是满。上限降一档（淡墨），
          * 现值仍是 gold-400 —— 一眼先看到"我还有多少"。
          */}
        {value}<span className="text-ink-muted">/{maxValue}</span>
      </span>
    </div>
  )
}
