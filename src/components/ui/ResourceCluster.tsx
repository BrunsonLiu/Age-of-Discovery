import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Drumstick, Droplets, Heart } from 'lucide-react'
import { useGameStore } from '@/store/useGameStore'
import { useMapStore } from '@/store/useMapStore'
import { useRolledNumber } from '@/hooks/useRolledNumber'
import { DURATION, EASE_STANDARD } from '@/utils/motion'
import {
  LOW_MORALE,
  dailyRates,
  daysToDestination,
  formatSupplyDays,
  moraleLevel,
  supplyDaysRemaining,
  supplyLevel,
  type SupplyLevel,
} from '@/utils/voyage'
import { STANCES } from '@/utils/segment'
import { GAME_BALANCE } from '@/data/gameConfig'
import { portServiceMul, supplyAmounts, supplyCost } from '@/utils/crewPerks'

/**
 * 常驻资源条（粮 / 水 / 士气）。
 *
 * ## 为什么值得占这一条屏幕
 *
 * 在它之前，底栏只显示三个裸数字：`食物 68`。这个数字是**不可行动**的——
 * 玩家不知道 68 份粮意味着什么，不知道船上有多少人每天吃多少，
 * 更不知道按这个吃法还能撑几天、够不够走到下一个港口。
 * 于是「断粮」不是一次决策失误，而是一次**信息缺席导致的意外死亡**
 * （断粮当天士气开始崩，且每天 12% 概率死船员）。
 *
 * 这违反好玩四指标里的「状态可见性」：玩家必须随时能回答
 * 「我现在离出事还有多远」。
 *
 * ## 三条设计原则
 *
 * 1. **口径必须同源。** 「还能撑几天」用的消耗公式与 store.advanceDay
 *    实际扣的公式是同一个函数（utils/voyage.dailyRates）。
 *    界面说的天数 = 实际会发生的天数，否则又是数字在骗人。
 *
 * 2. **预警要说清差多少。** 不只是变红，而是直接写「差 2 天」——
 *    红色只说明「有问题」，差额才说明「该怎么办」（就地补给 / 改抢行）。
 *
 * 3. **变化要看得见。** 数值滚动 + 增减瞬间的方向闪烁。
 *    粮水每天都在扣，玩家却完全看不出在扣——这是「反馈延迟」失衡：
 *    输入（过了一天）与输出（少了粮）之间没有任何可感知的连接。
 */

type Level = SupplyLevel
/**
 * 两套颜色，不是一个。
 *
 * 【为什么必须拆开】同一种颜色画成"实心块"和写成"11px 小字"，可读性差着一倍：
 * 块是面，字是线。原先两处共用一个值，结果是为"块要饱和"挑的深色，
 * 直接拿去当字色 → 在底栏 #2e2212 褐底上实测对比度：
 *   · 安全绿 #5f9440 → 4.28:1（低于正文 4.5 的下限）
 *   · 危急红 #b8432e → **2.87:1** —— 全底栏最难读的颜色，偏偏是"出事了"那个
 * 也就是说玩家最需要一眼看到的预警，是全屏最看不清的字。
 * 现在：方块继续用饱和色（要沉、要像仪表灯），文字用提亮版本（要能读）。
 * 所有值都在 #2e2212 上验过 ≥5:1。
 */
const LEVEL_BAR: Record<Level, string> = {
  ok: '#7d8a45',
  warn: '#d4a838',
  critical: '#c94a32',
}
/** 只在文字上用：对比 5.45 / 8.74 / 5.01 :1 */
const LEVEL_TEXT: Record<Level, string> = {
  ok: '#a3ad6a',
  warn: '#e8bd52',
  critical: '#e0735c',
}

/** 数值变动时闪烁的底色（绿=增加，红=减少） */
const FLASH_COLOR = { up: 'rgba(74,158,56,0.55)', down: 'rgba(184,67,46,0.55)' } as const

/** 统一过渡曲线与时长——单一来源在 utils/motion.ts，别处再抄一遍就会有两种手感 */
const TRANSITION = `width ${DURATION.quick}ms ${EASE_STANDARD}, background-color ${DURATION.quick}ms ${EASE_STANDARD}`

/**
 * 记录数值的增减方向，供闪烁动画使用。
 *
 * 返回 0 表示当前没有变动（或变动已展示完）。
 */
function useDelta(value: number, holdMs = 650): 1 | -1 | 0 {
  const prevRef = useRef(value)
  const [dir, setDir] = useState<1 | -1 | 0>(0)

  useEffect(() => {
    if (value === prevRef.current) return
    const next = value > prevRef.current ? 1 : -1
    prevRef.current = value
    setDir(next)
    const timer = window.setTimeout(() => setDir(0), holdMs)
    return () => window.clearTimeout(timer)
  }, [value, holdMs])

  return dir
}

interface ChipProps {
  label: string
  /**
   * 底栏里紧贴图标显示的单字/双字标签（粮 / 水 / 士气）。
   *
   * 为什么必须有：这三个片原先只有一枚 11px 图标 + 一个裸数字，
   * 玩家看到的是 `100 104 100`——三个数字长得一样，图标又小到看不清。
   * 数字不可读时，预警（变红、差 N 天）也就无从下手。
   * 标签占 12~22px，换掉的是「我得猜这数字是什么」。
   */
  short: string
  icon: ReactNode
  value: number
  /** 条的填充百分比 0~100 */
  barPct: number
  level: Level
  /** 每天消耗多少；null = 不按天计（士气） */
  perDay: number | null
  /** 按当前速率还能撑几天；null = 不按天计 */
  days: number | null
  /** 到目的港还需几天；0 = 不在航行 */
  needDays: number
  tip: string
  onClick?: () => void
}

function ResourceChip({
  label, short, icon, value, barPct, level, perDay, days, needDays, tip, onClick,
}: ChipProps) {
  const rolled = useRolledNumber(value)
  const delta = useDelta(value)
  const barColor = LEVEL_BAR[level]
  const color = LEVEL_TEXT[level]

  // 天数文案：撑不到目的港时直接说「差 N 天」，比单纯标红更可行动
  let daysText = ''
  if (days != null && perDay != null && perDay > 0) {
    if (needDays > 0 && days < needDays) {
      daysText = `差${Math.ceil(needDays - days)}天`
    } else {
      daysText = `${formatSupplyDays(days)}天`
    }
  }

  return (
    <button
      type="button"
      onClick={onClick}
      title={tip}
      aria-label={`${label} ${Math.round(value)}${daysText ? `，${daysText}` : ''}`}
      className="flex items-center gap-1 md:gap-1.5 rounded px-1 md:px-1.5 py-2 min-h-[32px] transition-colors hover:bg-gold-700/25 focus:outline-none focus-visible:ring-1 focus-visible:ring-gold-500/60 md:min-w-[112px]"
    >
      {/* 图标：危急时脉冲——不需要玩家去读数字就知道出事了 */}
      <span
        className={`flex shrink-0 ${level === 'critical' ? 'animate-res-pulse' : ''}`}
        style={{ color }}
      >
        {icon}
      </span>

      {/* 单字标签：把「100」变成「粮 100」。桌面与移动端都要——
          移动端宁可砍掉余量条也要保住它，因为条只是修饰，标签才是含义。
          颜色用 gold-400 而不是 gold-500/600：这批字只有 12px，
          在 #2e2212 褐底上 gold-600（#b08d3a）对比约 3.4:1 会融进背景，
          gold-500（#c9a96e）约 5.1:1 勉强，gold-400（#d4a838）约 6.4:1 才立得住。 */}
      <span className="shrink-0 font-serif text-xs leading-none text-gold-400">
        {short}
      </span>

      {/* 数值：等宽右对齐——三个片的条才能落在同一条竖线上，
          否则 46 / 88 / 52 会左冲右突，看起来像没排过版。

          【字号 11 → 15】这是玩家每一秒都在看、且直接决定生死的三个数
          （断粮当天士气崩、每天 12% 概率死人），原先给的是底栏最小的字。
          信息层级是反的：装饰性的「第N天」和它一样大，读数反而要眯眼。
          15px 是中文等宽数字在 1x 屏上的最小舒适字号。 */}
      <span
        className="min-w-[24px] md:min-w-[26px] text-right font-mono text-[15px] leading-none tabular-nums"
        style={{ color: level === 'critical' ? color : '#e5c35c' }}
      >
        {Math.round(rolled)}
      </span>

      {/* 迷你条：宽度即余量，颜色即水位。
          移动端隐藏——390px 上三个片各占 32px 的条会把数字挤成两行，
          而"余量多少"在手机上一眼看数字比一眼看短条更准。 */}
      <span /*
        余量条是**修饰**，数字才是含义："粮 100 30+天" 自己就说完了。
        底栏在 1280~1439 这一段本来就装不下（实测航行态要 1437px），
        先砍修饰、保数字：两条 36px 的条只在 1536+ 出现。
      */
      className="relative hidden 2xl:block h-1.5 w-9 shrink-0 overflow-hidden rounded-full bg-black/45">
        <span
          className="absolute inset-y-0 left-0 rounded-full"
          style={{ width: `${barPct}%`, background: barColor, transition: TRANSITION }}
        />
        {delta !== 0 && (
          <span
            className="absolute inset-0"
            style={{ background: delta > 0 ? FLASH_COLOR.up : FLASH_COLOR.down }}
          />
        )}
      </span>

      {daysText && (
        <>
          {/* 桌面：完整的天数说明（含"还剩 N 天"） */}
          <span
            className="hidden md:inline min-w-[36px] font-serif text-xs leading-none tabular-nums"
            style={{ color }}
          >
            {daysText}
          </span>
          {/* 移动端：只在危急时露出"差 N 天"——底栏太窄，
              但"撑不到目的港"这句话绝不能丢。 */}
          {level === 'critical' && (
            <span
              className="md:hidden font-serif text-xs leading-none tabular-nums whitespace-nowrap"
              style={{ color }}
            >
              {daysText}
            </span>
          )}
        </>
      )}
    </button>
  )
}

export default function ResourceCluster() {
  const fleet = useGameStore((s) => s.fleet)
  const crewRoster = useGameStore((s) => s.crewRoster)
  const factionRep = useGameStore((s) => s.factionRep)
  const stance = useGameStore((s) => s.stance)
  const officers = useGameStore((s) => s.officers)
  const currentRoute = useGameStore((s) => s.currentRoute)
  /* 航线进度按整数百分比订阅（与底栏 / 舰队面板同一口径，见 BottomBar 的同名注释） */
  const progressPct = useGameStore((s) => Math.round(s.routeProgress * 100))
  const weather = useGameStore((s) => s.weather)
  const addNotification = useGameStore((s) => s.addNotification)
  const setSelectedPortId = useMapStore((s) => s.setSelectedPortId)

  const rates = dailyRates(fleet, stance)
  const sailing = fleet.isSailing

  const needDays = currentRoute
    ? daysToDestination({
        routeDistanceNm: currentRoute.distance,
        progress: progressPct / 100,
        fleet,
        officers,
        windFavor: currentRoute.windFavor,
        phenomenonFactor: currentRoute.phenomenonFactor,
        stance,
        weather,
      })
    : 0

  const foodDays = supplyDaysRemaining(fleet.food, rates.foodPerDay)
  const waterDays = supplyDaysRemaining(fleet.water, rates.waterPerDay)

  const foodLevel: Level = supplyLevel(fleet.food, rates.foodPerDay, needDays)
  const waterLevel: Level = supplyLevel(fleet.water, rates.waterPerDay, needDays)
  const moraleLevelValue = moraleLevel(fleet.morale)

  /**
   * 点击粮/水时打开港口面板——把「发现问题」和「解决问题」压缩成一次点击。
   * 在海上则明确告知无处补给：沉默的按钮比没有按钮更糟。
   */
  const handleSupplyClick = (what: '食物' | '淡水') => {
    if (!fleet.currentPortId) {
      addNotification({
        id: `no-supply-${what}-${Date.now()}`,
        type: 'warning',
        title: `海上无处补给${what}`,
        message: `${what}只能在港口补充。出航计划的顶部会直接告诉你补给够不够走到——不够就回港补，别硬走。`,
      })
      return
    }
    setSelectedPortId(fleet.currentPortId)
  }

  const stanceName = STANCES[stance].name
  const supplyNote = sailing ? `（${stanceName} ×${STANCES[stance].supplyMul}）` : '（港内自给）'
  const supplyGot = supplyAmounts(GAME_BALANCE.SUPPLY_AMOUNT, {
    hasCook: crewRoster.some(m => m.id === 'cook'),
  })
  const supplyPrice = supplyCost(
    GAME_BALANCE.SUPPLY_TOTAL_COST,
    crewRoster.some(m => m.id === 'navigator'),
    portServiceMul(fleet.currentPortId, factionRep.crown ?? 0),
  )
  const supplyTip = fleet.currentPortId
    ? `点击打开港口补给（+${supplyGot.food} 食物 +${supplyGot.water} 淡水，${supplyPrice} 金币）`
    : '海上无法补给；靠岸后点击这里查看本港实际份量与价格'

  const foodTip = [
    `食物 ${fleet.food} 份`,
    rates.foodPerDay > 0
      ? `每天吃 ${rates.foodPerDay} 份${supplyNote} → 还能撑 ${formatSupplyDays(foodDays)} 天`
      : '船上没有船员，不消耗食物',
    needDays > 0
      ? foodLevel === 'critical' && foodDays < needDays
        ? `到目的港还需 ${needDays} 天 · 差 ${Math.ceil(needDays - foodDays)} 天，必须补给`
        : `到目的港还需 ${needDays} 天 · 余量充足`
      : supplyTip,
  ].join('\n')

  const waterTip = [
    `淡水 ${fleet.water} 份`,
    rates.waterPerDay > 0
      ? `每天喝 ${rates.waterPerDay} 份${supplyNote} → 还能撑 ${formatSupplyDays(waterDays)} 天`
      : '船上没有船员，不消耗淡水',
    needDays > 0
      ? waterLevel === 'critical' && waterDays < needDays
        ? `到目的港还需 ${needDays} 天 · 差 ${Math.ceil(needDays - waterDays)} 天，必须补给`
        : `到目的港还需 ${needDays} 天 · 余量充足`
      : supplyTip,
  ].join('\n')

  const moraleTip = [
    `士气 ${fleet.morale} / 100`,
    fleet.morale < LOW_MORALE
      ? '低于 45：忠诚度每天掉 3，且断粮断水时士气崩得更快'
      : '通过事件、港口休整、甲板盛宴与谨慎方针回升',
    '点击打开港口休整',
  ].join('\n')

  return (
    <div className="flex items-center gap-1">
      <ResourceChip
        label="食物"
        short="粮"
        icon={<Drumstick size={14} />}
        value={fleet.food}
        /* 条 = 相对补给容量（100 份为满仓）。超过 100 就画满：
           多存的粮有意义（能多走几天），但条的分辨率只到满仓为止，
           再往上由旁边的「还能撑 N 天」负责说明。 */
        barPct={Math.min(100, fleet.food)}
        level={foodLevel}
        perDay={rates.foodPerDay}
        days={foodDays}
        needDays={needDays}
        tip={foodTip}
        onClick={() => handleSupplyClick('食物')}
      />
      <ResourceChip
        label="淡水"
        short="水"
        icon={<Droplets size={14} />}
        value={fleet.water}
        barPct={Math.min(100, fleet.water)}
        level={waterLevel}
        perDay={rates.waterPerDay}
        days={waterDays}
        needDays={needDays}
        tip={waterTip}
        onClick={() => handleSupplyClick('淡水')}
      />
      <ResourceChip
        label="士气"
        short="士气"
        icon={<Heart size={14} />}
        value={fleet.morale}
        barPct={fleet.morale}
        level={moraleLevelValue}
        perDay={null}
        days={null}
        needDays={0}
        tip={moraleTip}
        onClick={() => {
          if (fleet.currentPortId) {
            setSelectedPortId(fleet.currentPortId)
            return
          }
          addNotification({
            id: `no-rest-${Date.now()}`,
            type: 'warning',
            title: '海上无处休整',
            message: '士气只能在港口休整，或靠事件与航行中的加餐回升。',
          })
        }}
      />
    </div>
  )
}
