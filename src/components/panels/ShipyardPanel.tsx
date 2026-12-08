import { Ship as ShipIcon, Users, Package, Gauge, Anchor, Crown } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useGameStore } from '@/store/useGameStore'
import { shipTemplates, shipResaleValue } from '@/data/ships'
import { shipSprite } from '@/data/shipSprites'
import { ports } from '@/data/ports'
import { effectiveFleetSpeed } from '@/utils/navigation'
import FullScreenPanel from '@/components/ui/FullScreenPanel'
import { DOCK_TABS } from '@/components/ui/dockTabs'
import DockEmpty from '@/components/ui/DockEmpty'
import ActionButton from '@/components/ui/ActionButton'
import { useFxStore as useFx } from '@/store/useFxStore'

const buyableKeys = ['sloop', 'frigate', 'galleon'] as const

/**
 * 每条船的一句「性格」。
 *
 * 【为什么卡片上要有一句话】
 * 这一屏玩家只做一个决定：换哪条。而卡片原来只有四个数和一个价 ——
 * 「速度 12 节 +4 / 耐久 40 −20 / 舱位 20 −20 / 船员 12 −8」，玩家读到的是
 * **一串加减**，读不出"我为什么要它"。差值的意义要靠玩家自己翻译成用途，
 * 而本作一贯的规矩是别让玩家做这层翻译（同 掮客条要给利润÷天数）。
 *
 * 【这句话必须能从上面那四个数读出来】
 * 不写"远洋神器""打海盗首选"这种没有机制支撑的承诺（`titles.ts` 的教训）：
 * · 快 → 天数少（航程 = 里程 ÷ 航速，抢行再 ×1.7，快的船省得更多）；
 * · 耐久薄 → 磨损容错低；
 * · 舱位 / 船员 → 装多少、招多少。
 * 三句都只是把这四个数的**后果**说出来，没有一句是四个数里没有的。
 */
const SHIP_BLURB: Record<string, string> = {
  sloop: '航速最快，同样一段路省下的天数最多；耐久最薄',
  frigate: '四样都居中，没有短板',
  galleon: '舱位最大、最抗损耗；航速最慢',
}

const shipTypeNames: Record<string, string> = {
  caravel: '卡拉维尔', galleon: '盖伦大帆船', sloop: '单桅快船', frigate: '护卫舰',
}

/** 整数就写整数，小数保留一位（速度是 8.0 这种，耐久是 120） */
const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1))

/**
 * 一项属性 + 它相对**你的旗舰**的差。
 *
 * 【为什么要有这个差】原来四个数字是绝对值的并列：
 *   `8.0 节 · 耐久 120 · 100 舱 · 60 人`
 * 玩家要判断"该不该换船"，得自己把四个数跟现在的船比一遍 —— 而"现在的船"的数字
 * 在另一个面板里（舰队）。这是本作反复修的那类问题：**别让玩家做算术**。
 *
 * 对比对象是**旗舰**（你天天开的那艘），不是"舰队里最好的那艘"：
 * 换船换的正是旗舰，和最好的那艘比会得出"买了反而变差"的错觉。
 */
function Stat({ icon: Icon, label, value, delta, unit }: {
  icon: LucideIcon
  label: string
  value: number
  delta: number
  unit: string
}) {
  /*
   * 判"相等"不能用 `delta === 0`：速度是小数，`8.0 - 8.0` 之外还会有
   * `-0` 与 `1e-16` 这种浮点残差。第一版就踩到了 —— 耐久明明一样，
   * 屏幕上却写着「−0」，看着像有个我们不认识的负数。
   */
  const flat = Math.abs(delta) < 0.05
  /*
   * 色阶要挑亮一档：safe-400 (#5f9440) 在深棕底上是 4.51（刚好卡线），
   * danger-400 (#b8432e) 只有 **3.02** —— 12px 的差值读不清。
   * 实测（截图像素直方图，底色是 inlay 的 rgb(51,39,24) 而不是面板底）：
   * safe-300 = 7.72 过，但 danger-300 只有 **4.15** —— 再提一档到 danger-200。
   */
  const tone = flat ? 'text-gold-500' : delta > 0 ? 'text-safe-300' : 'text-danger-200'
  return (
    /*
     * 【差值自己占一格，右对齐定宽】
     * 原来是「图标 标签 数值 差值」一路 inline：差值的起点跟着数值宽度跑，
     * 实测同一张卡里四个差值的左边缘分别是 428 / 432 / 484 / 508 ——
     * 而这四列存在的唯一理由就是"竖着比船型"（速度 +4 / 耐久 −20 …）。
     * 差值挤在数值后面时，比的是"哪行短"，不是"哪个数大"。
     * 现在 `ml-auto + w-[2.1rem] + 右对齐`，四个差值落在四列等宽的网格里，
     * 三张卡共用同一套列线，整列往下扫就能看出哪条船更能装。
     */
    <span className="flex items-baseline gap-1 t-body font-serif text-gold-400 whitespace-nowrap">
      <Icon size={10} className="shrink-0 self-center" aria-hidden="true" />
      <span className="text-gold-500">{label}</span>
      <span className="text-gold-200 tabular-nums">{fmt(value)}{unit}</span>
      <span
        className={`ml-auto w-[2.1rem] text-right tabular-nums t-caption ${tone}`}
        data-delta={flat ? 0 : delta}
        aria-label={flat ? '与旗舰相同' : `比旗舰${delta > 0 ? '多' : '少'} ${fmt(Math.abs(delta))}`}
      >
        {flat ? '0' : `${delta > 0 ? '+' : '-'}${fmt(Math.abs(delta))}`}
      </span>
    </span>
  )
}

export default function ShipyardPanel() {
  const fleet = useGameStore(s => s.fleet)
  const buyShip = useGameStore(s => s.buyShip)
  const sellShip = useGameStore(s => s.sellShip)
  const setActivePanel = useGameStore(s => s.setActivePanel)

  const portId = fleet.currentPortId
  const port = portId ? ports.find(p => p.id === portId) : null
  const hasShipyard = !!port?.services.includes('shipyard')
  /*
   * 【没船厂时不再 return null】
   * 它原来是"顶栏页签点得到、点开一片空白"的来源：页签是四个恒定的入口，
   * 而这块面板在没有船坞的港口会直接返回 null —— 玩家点「造船」什么也不会发生，
   * 连"为什么没有"都不说。空态至少交代一句，并保留回海图/切别的页签的路。
   */
  if (!portId) {
    return (
      <DockEmpty
        testId="shipyard-panel"
        title="造船厂"
        activeTab="shipyard"
        onTab={setActivePanel}
        onClose={() => setActivePanel(null)}
        hint="买卖船只与整船大修只在带大船坞的港口办得成。"
      />
    )
  }
  if (!port || !hasShipyard) {
    return (
      <FullScreenPanel
        testId="shipyard-panel"
        title="造船厂"
        subtitle={port ? `${port.nameCn} · 第 ${fleet.day} 天` : `第 ${fleet.day} 天`}
        tabs={DOCK_TABS}
        activeTab="shipyard"
        onTab={setActivePanel}
        footer="只有带大船坞的港口能买卖船只"
        onClose={() => setActivePanel(null)}
      >
        <div className="rounded-sm border border-gold-700/25 bg-black/20 px-5 py-8 text-center">
          <p className="text-gold-300 font-serif text-[14px]">这座港没有造船厂</p>
          <p className="text-gold-500 font-serif t-body mt-2 leading-relaxed">
            买卖船只与整船大修只在有大船坞的港口办得成。日常修理与补给在「港口」那一页。
          </p>
        </div>
      </FullScreenPanel>
    )
  }

  const totalCapacity = fleet.ships.reduce((s, sh) => s + sh.capacity, 0)
  const usedCapacity = fleet.cargo.reduce((s, c) => s + c.quantity, 0)
  // 差值基准：旗舰（老存档没有 flagshipId 时退回第一艘）
  const flag = fleet.ships.find(s => s.id === fleet.flagshipId) ?? fleet.ships[0]
  const fleetSpeed = effectiveFleetSpeed(fleet)

  return (
    <FullScreenPanel
      testId="shipyard-panel"
      title="造船厂"
      subtitle={`${port.nameCn} · 第 ${fleet.day} 天`}
      tabs={DOCK_TABS}
      activeTab="shipyard"
      onTab={setActivePanel}
      /*
       * 【宽度从 md(768) 提到 lg(1152)】这是六块整屏面板里唯一还落在 768 的一块
       * （港口 / 贸易 / 舰队都是 1152），于是同一排页签切过去，内容宽度会缩
       * 三分之一 —— 读起来像"这块没那么重要"。
       *
       * 1440 实测（改前）：正文栏 688px 居中，左右各空 376，正文高 520 / 视口 860，
       * 下方再空 340。整屏**内容只占 38% 的面积**，是六块面板里最空的。
       * 提宽之后三张船卡能并排（见下面 offers 那段），宽度才有东西填。
       */
      width="lg"
      footer="差值一栏是拿新船和你的旗舰比；旗舰不能卖"
      onClose={() => setActivePanel(null)}
      >
        <div className="space-y-3">
          {/*
            【三格仪表条】与贸易面板同一套：金币 / 货舱 / 航速。
            这三个数是"能不能买"的全部约束，原来挤成顶上的一行 13px 小字。
          */}
          <div className="grid grid-cols-3 rounded-sm border border-gold-700/25 bg-black/25 overflow-hidden
            divide-x divide-gold-700/25">
            <div className="px-3 md:px-4 py-2.5">
              <div className="t-caption tracking-[0.1em] text-gold-600 font-serif">金币</div>
              <div className="flex items-baseline gap-1.5 mt-0.5">
                <span className="text-gold-200 text-[18px] md:text-[21px] font-serif tabular-nums leading-none">{fleet.gold}</span>
                {/* 后缀单位用字不用图标：那枚 12px 金币在 21px 数字后读作 "500 ％" */}
                <span className="text-gold-500 t-body font-serif">金</span>
              </div>
            </div>
            <div className="px-3 md:px-4 py-2.5">
              <div className="t-caption tracking-[0.1em] text-gold-600 font-serif">货舱</div>
              <div className="flex items-baseline gap-1 mt-0.5">
                <span className="text-gold-200 text-[18px] md:text-[21px] font-serif tabular-nums leading-none">{usedCapacity}</span>
                <span className="text-gold-500 t-body font-serif tabular-nums">/ {totalCapacity}</span>
              </div>
            </div>
            <div className="px-3 md:px-4 py-2.5">
              <div className="t-caption tracking-[0.1em] text-gold-600 font-serif">舰队航速</div>
              <div className="flex items-baseline gap-1 mt-0.5" data-testid="shipyard-fleet-speed">
                <span className="text-gold-200 text-[18px] md:text-[21px] font-serif tabular-nums leading-none">
                  {fleetSpeed.toFixed(1)}
                </span>
                <span className="text-gold-500 t-body font-serif">节</span>
              </div>
            </div>
          </div>

          <div className="border-t border-gold-700/30 pt-2">
            <h4 className="text-gold-300 font-serif t-body mb-1.5 flex items-center gap-1">
              <ShipIcon size={12} /> 出售旧船
              <span className="ml-auto text-gold-500 t-caption">{fleet.ships.length} 艘</span>
            </h4>
            {fleet.ships.map(ship => {
              const isFlagship = ship.id === fleet.flagshipId
              const canSell = fleet.ships.length > 1 && ship.usedCapacity === 0 && !isFlagship
              return (
                <div key={ship.id} className="flex items-center justify-between gap-2 t-body mb-1">
                  <span className="text-gold-400 font-serif truncate">
                    {isFlagship && <Crown size={10} className="inline -mt-0.5 mr-1 text-gold-400" aria-hidden="true" />}
                    {ship.name} <span className="text-gold-500">({shipTypeNames[ship.type]})</span>
                  </span>
                  {canSell ? (
                    <ActionButton onClick={() => sellShip(ship.id)} variant="secondary">
                      {shipResaleValue(ship)} 金
                    </ActionButton>
                  ) : (
                    <span className="text-gold-400 t-body shrink-0">
                      {fleet.ships.length <= 1 ? '唯一座舰' : isFlagship ? '旗舰（先改旗）' : '卸货后可售'}
                    </span>
                  )}
                </div>
              )
            })}
          </div>

          <div className="border-t border-gold-700/30 pt-2">
            <h4 className="text-gold-300 font-serif t-body mb-1.5 flex items-center gap-1">
              <Anchor size={12} /> 购入新船
              <span className="ml-auto text-gold-500 t-caption">差值对比旗舰</span>
            </h4>
            {/*
              【先把基准摆出来，再摆三个选项】
              三张卡上写着「速度 12 节 +4 / 耐久 40 −20 / 舱位 20 −20 / 船员 12 −8」，
              而「8 节 / 60 / 40 / 20」这一排——也就是每个差值的起点——
              **屏幕上从来没有出现过**。玩家看到 −20 只能猜"从多少减到 40"，
              而换不换船这件事，恰恰要拿"我现在这艘"去比。
              旗舰原本只在「出售旧船」里有一行名字（圣玛利亚号（卡拉维尔）），
              连四项数值都没有。
              这一条横在选项上方：读法是「先看我现在什么水平，再看三张卡差多少」。
            */}
            <div
              className="inlay rounded px-3 py-2 mb-2 flex flex-wrap items-center gap-x-3 gap-y-1.5"
              data-testid="shipyard-flagship"
              data-speed={flag.speed}
              data-dur={flag.maxDurability}
              data-cap={flag.capacity}
              data-crew={flag.maxCrew}
            >
              <img
                src={shipSprite(flag.type)}
                alt=""
                aria-hidden="true"
                className="h-8 w-auto object-contain drop-shadow-md"
                onError={(e) => { e.currentTarget.style.visibility = 'hidden' }}
              />
              <span className="flex items-baseline gap-2 min-w-0">
                <span className="text-gold-200 font-serif t-body truncate">{flag.name}</span>
                <span className="text-gold-500 t-caption font-serif whitespace-nowrap">
                  {shipTypeNames[flag.type] ?? flag.type}
                </span>
              </span>
              <span className="text-gold-400 t-caption font-serif">你现在开的</span>
              <span className="ml-auto flex flex-wrap items-baseline gap-x-3 gap-y-1 t-caption font-serif text-gold-400 tabular-nums">
                <span>速度 <span className="text-gold-200">{fmt(flag.speed)}</span> 节</span>
                <span>耐久 <span className="text-gold-200">{flag.maxDurability}</span></span>
                <span>舱位 <span className="text-gold-200">{flag.capacity}</span></span>
                <span>船员 <span className="text-gold-200">{flag.crew}/{flag.maxCrew}</span></span>
              </span>
            </div>
            <div className="space-y-2 xl:grid xl:grid-cols-3 xl:gap-3 xl:space-y-0">
              {buyableKeys.map(key => {
                const template = shipTemplates[key]
                const canBuyRegion = template.regions.includes(port.region)
                const affordable = fleet.gold >= template.price
                const disabled = !canBuyRegion || !affordable
                return (
                  /*
                   * 【船卡改成横向三段：剪影 | 名称+四项差值 | 价格】
                   * 原来是竖着堆的窄卡：名称在左上、价格按钮在右上，其余四行
                   * 数据贴着左边 —— 768 正文里右半边整整 500px 是空的，
                   * 三张卡读起来像三个测了一半的表格。
                   * 横向排之后每一行都填满，四列数值共用列线，可以竖着比船型。
                   *
                   * 【2026-12-08：≥1280 再改一档 —— 三张卡并排】
                   * 横向三段解决了"卡里空"，没解决"卡与卡之间要跨 100px 竖着比"：
                   * 「换哪条」是**三选一**，而三条船摞起来时，玩家要比「速度」得
                   * 在第一张卡读一次、往下跳 100px 再读一次 —— 差值的列线虽然对齐，
                   * 眼睛每次都要重新定位。并排之后同一项属性落在同一行，
                   * 横着扫一眼就是 12 / 7 / 5。
                   *
                   * 只在 xl(1280) 起并排，不提前到 lg(1024)：
                   * 1024 下正文 944，三列各 306px —— 单测/e2e 的底线是
                   * 「1024 下卡片 ≥320px（两列属性排得开）」，306 会挤成两行字。
                   * 宁可 1024 保留现在的单列大卡，也不把字挤坏。
                   */
                  <div
                    key={key}
                    className="inlay rounded px-3 py-2.5 grid gap-x-4 gap-y-2
                      sm:grid-cols-[5rem_minmax(0,1fr)_auto] sm:items-center
                      xl:grid-cols-1 xl:grid-rows-[auto_1fr_auto] xl:items-stretch xl:gap-y-2.5 xl:px-4 xl:py-3.5"
                    data-testid={`shipyard-offer-${key}`}
                  >
                    {/*
                      【xl 起把船放大到 144（2026-12-08）】
                      这张图是三张卡里唯一"这是条什么船"的东西，原来只有 80×80 ——
                      在 349×292 的卡里读作图标，而这一屏卖的是 800~5000 金的大件。
                      素材是 320×320（实测 webp 头），80 是 4 倍下采样、144 是 2.2 倍，
                      放大不糊。顺带把整页下半截那 208px 的空白收掉 64。
                      sm 档（1024 及以下）不动：那里卡是横排一行，48px 的剪影配一行字正好。
                    */}
                    <img
                      src={shipSprite(key)}
                      alt=""
                      aria-hidden="true"
                      className="h-12 w-auto object-contain drop-shadow-md justify-self-center xl:h-36 xl:mt-2"
                      onError={(e) => { e.currentTarget.style.visibility = 'hidden' }}
                    />
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-2 flex-wrap xl:justify-center">
                        <span className="text-gold-100 text-[15px] font-serif">{template.name}</span>
                        {/*
                          类型名不再重复显示：`shipTemplates[key].name` 本身就是
                          「单桅快船」这种中文全名，与 shipTypeNames 完全同字 ——
                          并排打出来是「单桅快船 单桅快船」，看起来像渲染了两次。
                          只在两者确实不同的时候才补类型。
                        */}
                        {shipTypeNames[key] && shipTypeNames[key] !== template.name && (
                          <span className="text-gold-500 t-caption font-serif">{shipTypeNames[key]}</span>
                        )}
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 mt-1.5 xl:grid-cols-2 xl:gap-x-4">
                        <Stat icon={Gauge} label="速度" value={template.speed} delta={template.speed - flag.speed} unit="节" />
                        <Stat icon={ShipIcon} label="耐久" value={template.maxDurability} delta={template.maxDurability - flag.maxDurability} unit="" />
                        <Stat icon={Package} label="舱位" value={template.capacity} delta={template.capacity - flag.capacity} unit="" />
                        <Stat icon={Users} label="船员" value={template.maxCrew} delta={template.maxCrew - flag.maxCrew} unit="" />
                      </div>
                      {/* 一句话把这四个数翻成"它是条什么船"（见文件顶部 SHIP_BLURB 的注释） */}
                      <p className="mt-1.5 t-caption font-serif leading-snug text-gold-500">
                        {SHIP_BLURB[key]}
                      </p>
                      {!canBuyRegion && (
                        <p className="flex items-start gap-1 text-gold-400 t-caption mt-1.5 font-serif leading-snug">
                          <Anchor size={10} aria-hidden="true" className="mt-0.5 shrink-0" />
                          <span>此型船只在{template.regions.map(r => r === 'europe' ? '欧洲' : r === 'caribbean' ? '加勒比' : r === 'asia' ? '亚洲' : '非洲').join('、')}造船厂才有售</span>
                        </p>
                      )}
                      {!affordable && canBuyRegion && (
                        <p className="text-gold-400 t-caption mt-1.5 font-serif" data-testid={`shipyard-short-${key}`}>
                          还差 {template.price - fleet.gold} 金
                        </p>
                      )}
                    </div>
                    <div className="justify-self-end sm:justify-self-auto xl:justify-self-stretch">
                      <ActionButton
                        onClick={() => {
                          const before = useGameStore.getState().fleet.ships.length
                          buyShip(key)
                          if (useGameStore.getState().fleet.ships.length > before) {
                            useFx.getState().fx(
                              { kind: 'banner', tone: 'gold', text: `${template.name} 入列`, sub: `-${template.price} 金` },
                              'ship',
                            )
                          }
                        }}
                        disabled={disabled}
                        variant="secondary"
                        className="w-24 justify-center xl:w-full"
                      >
                        {template.price} 金
                      </ActionButton>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </FullScreenPanel>
  )
}
