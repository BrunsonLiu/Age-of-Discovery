import { useMemo, useState } from 'react'
import { Ship, Utensils, Droplets, Heart, Anchor, Wind, Skull, Map as MapIcon, ChevronRight, Star, Users, Sailboat, Tag, Globe, Award, Crown } from 'lucide-react'
import { useGameStore } from '@/store/useGameStore'
import { useMapStore } from '@/store/useMapStore'
import { routes } from '@/data/routes'
import { ports } from '@/data/ports'
import { getTrait } from '@/data/traits'
import { OFFICER_MAP } from '@/data/officers'
import { CREW_CHAR_MAP } from '@/data/crewChars'
import ScrollFade from '@/components/ui/ScrollFade'
import { crewPortrait } from '@/data/portraits'
import { portThumb } from '@/data/portImages'
import { FACTIONS, factionAttitude, nextPerks, ownedPerks } from '@/data/factions'
import { sortCrewByRisk } from '@/utils/crewPerks'
import { currentTitle } from '@/data/titles'
import { shipSprite } from '@/data/shipSprites'
import { dailyDistanceNm, daysForDistance, effectiveFleetSpeed } from '@/utils/navigation'
import { STANCES } from '@/utils/segment'
import { WEATHER_INFO, weatherFavorFactor } from '@/utils/weather'
import { LOW_MORALE, dailyRates, daysToDestination, formatSupplyDays, routeFacts, supplyDaysRemaining, supplyLevel, voyageDays } from '@/utils/voyage'
import FullScreenPanel from '@/components/ui/FullScreenPanel'
import { useShortViewport } from '@/hooks/useIsMobile'
import { DOCK_TABS } from '@/components/ui/dockTabs'
import ResourceBar from '@/components/ui/ResourceBar'
import Badge from '@/components/ui/Badge'
import Ship3DView from '@/components/three/Ship3DView'

const shipTypeNames: Record<string, string> = {
  caravel: '卡拉维尔', galleon: '盖伦帆船', sloop: '单桅纵帆', frigate: '护卫舰',
}

const dangerLabels = ['安全', '低危', '中危', '高危', '极危']

export default function FleetPanel() {
  /*
   * 844×390：面板正文只有 285px，四格条 + 船长 + 船况已经占满，
   * 「推荐航线」标题落在 562px —— 这一屏唯一的动作要滚两屏才看得到。
   * 短视口把它提到正文最前（见下方 order-first），读作「先看去哪、再看船况」。
   */
  const shortViewport = useShortViewport()
  const fleet = useGameStore(s => s.fleet)
  const currentRoute = useGameStore(s => s.currentRoute)
  const setActivePanel = useGameStore(s => s.setActivePanel)
  const selectRoute = useGameStore(s => s.selectRoute)
  const setCenter = useMapStore(s => s.setCenter)
  const landDataReady = useMapStore(s => s.landDataReady)
  const knownPassages = useGameStore(s => s.knownPassages)
  /* 航线进度按整数百分比订阅（与底栏 / 资源条同一口径，见 BottomBar 的同名注释） */
  const progressPct = useGameStore(s => Math.round(s.routeProgress * 100))
  const setFlagship = useGameStore(s => s.setFlagship)
  const officers = useGameStore(s => s.officers)
  const stance = useGameStore(s => s.stance)
  const weather = useGameStore(s => s.weather)
  const factionRep = useGameStore(s => s.factionRep)
  const crewRoster = useGameStore(s => s.crewRoster)
  /*
   * 「船上的人」的排序：**要到危险线的人排最前**（见 utils/crewPerks.sortCrewByRisk）。
   * 排序规则看不见的时候界面读起来像 bug：人某天少了一个，
   * 而他那一行原本排在列表第五个、要滚动才看得到。
   */
  const crewSorted = useMemo(() => sortCrewByRisk(crewRoster), [crewRoster])
  const notoriety = useGameStore(s => s.notoriety)
  const [selectedRouteId, setSelectedRouteId] = useState<number | null>(null)
  const [previewId, setPreviewId] = useState<number | null>(null)

  const totalCapacity = fleet.ships.reduce((sum, sh) => sum + sh.capacity, 0)
  const totalCrew = fleet.ships.reduce((sum, sh) => sum + sh.crew, 0)
  const maxCrew = fleet.ships.reduce((sum, sh) => sum + sh.maxCrew, 0)
  const avgSpeed = effectiveFleetSpeed(fleet, officers)
  const fleetTrait = getTrait(fleet.trait)
  const totalWage = officers.reduce((sum, id) => sum + (OFFICER_MAP.get(id)?.dailyWage ?? 0), 0)
  const captainTitle = currentTitle(notoriety)

  /* ---- 补给余量折算（与底栏 ResourceCluster、store 结算同源）---- */
  /*
   * 【在港也按"出海会怎样"算】
   * `dailyRates` 在港按 1/4 折算 —— 船抛锚时确实吃得少。可这一屏是**出航前的
   * 决策屏**：玩家看到「可撑 120 天」，选了条 40 天的航线，离港第二天就按
   * 2 份/天吃（15 名船员），真实只有 60 天。差一倍，而且方向是高估。
   *
   * 所以这里恒定用航行速率（同一个 `dailyRates`，只是 isSailing 传 true）：
   * 屏上的天数 = 离港后的天数。方针也一起算进去，因为它是玩家此刻的选择。
   */
  const rates = dailyRates({ ...fleet, isSailing: true }, stance)
  const voyageNeedDays = currentRoute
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

  type SupplyKind = 'food' | 'water'
  const supplyDays = (kind: SupplyKind): number =>
    supplyDaysRemaining(kind === 'food' ? fleet.food : fleet.water, kind === 'food' ? rates.foodPerDay : rates.waterPerDay)

  const supplyHint = (kind: SupplyKind): string => {
    const perDay = kind === 'food' ? rates.foodPerDay : rates.waterPerDay
    if (perDay <= 0) return '无船员，不消耗'
    const days = supplyDays(kind)
    if (fleet.isSailing && voyageNeedDays > 0 && days < voyageNeedDays) {
      return `差 ${Math.ceil(voyageNeedDays - days)} 天`
    }
    /*
     * 【这里不截成「30+」】这一行要跟右边推荐航线的「约 40 天」对照着看 ——
     * 30+ 会把 33 天和 66 天说成同一句，玩家没法判断这趟够不够。
     * 顶栏那枚紧凑读数仍用 30+（见 formatSupplyDays 的 cap 参数）。
     */
    return `可撑 ${formatSupplyDays(days, Infinity)} 天`
  }

  const supplyTone = (kind: SupplyKind): 'normal' | 'warn' | 'critical' => {
    const level = supplyLevel(
      kind === 'food' ? fleet.food : fleet.water,
      kind === 'food' ? rates.foodPerDay : rates.waterPerDay,
      voyageNeedDays,
    )
    return level === 'ok' ? 'normal' : level
  }

  const availableRoutes = fleet.currentPortId
    ? routes.filter(r => r.fromPortId === fleet.currentPortId)
    : []
  /*
   * 推荐航线的「多少海里 / 约几天」必须和任务卡、出航计划、主屏「下一站」同源。
   *
   * 【原来用 routes.ts 的静态表】那张表是早期演示数据：塞维利亚→哈瓦那写
   * `distance: 3800, windFavor: 0.4`，而船实际走的 A* 避陆弧长是 4121 海里，
   * 真实风力 1.32。静态 windFavor 进 `dailyDistanceNm` 又被 `Math.max(0.5, …)`
   * 夹到 0.5，于是列表写「约 40 天」，同一目的港的委托与出航计划写「约 17 天」
   * —— 同一个目的地，两个界面差 23 天，玩家不知道该按哪张备水。
   * 现在：弧长/风/现象走 `routeFacts`（与出航时同一个几何缓存），
   * 天数走 `voyageDays`（按部就班，含军官与天候）——与全项目其他「约 N 天」
   * 同一个算法。海陆掩码未就绪时退回旧静态值（此时本来也不报里程）。
   */
  const routeLegs = useMemo(() => {
    const m = new Map<number, { nm: number; days: number }>()
    const here = fleet.currentPortId != null ? ports.find(p => p.id === fleet.currentPortId) : undefined
    if (!here || !landDataReady) return m
    for (const r of routes) {
      if (r.fromPortId !== here.id) continue
      const to = ports.find(p => p.id === r.toPortId)
      if (!to) continue
      const facts = routeFacts([here.latitude, here.longitude], [to.latitude, to.longitude], fleet.day, knownPassages)
      m.set(r.id, { nm: facts.distanceNm, days: voyageDays({ ...facts, fleet, officers, weather }) })
    }
    return m
  }, [fleet, officers, weather, landDataReady, knownPassages])

  const handleConfirmRoute = () => {
    const route = availableRoutes.find(r => r.id === selectedRouteId)
    if (!route) return
    selectRoute(route)
    const toPort = ports.find(p => p.id === route.toPortId)
    if (toPort) setCenter([toPort.latitude, toPort.longitude])
    setSelectedRouteId(null)
    /*
     * 出航后合上面板。
     *
     * 点了「再点一次，扬帆出航」之后，玩家要看的是船从港口出发 ——
     * 而面板正好盖住那片海（320px 宽的右侧/左侧板）。实测：
     * 出航后 isSailing=true 但 activePanel 仍是 'fleet'，
     * 玩家第一眼看到的是一张没变化的面板，要自己想起来去关掉它。
     */
    setActivePanel(null)
  }

  return (
    <FullScreenPanel
      testId="fleet-panel"
      /*
       * 【宽档从 wide 提到 lg：这一屏是账本，不是散文】
       * 实测 1440×900：wide（896）下正文只有 816px，左右各空 312px，
       * 而内容竖着要 960px —— 差 165px，玩家必须滚一下才能看见「四方态度」的后两个。
       * 贸易面板早就是 lg（1152），同样是账本；舰队跟着它，1440 上左右空 184 而不是 312。
       */
      width="lg"
      tabs={DOCK_TABS}
      activeTab="fleet"
      onTab={setActivePanel}
      title="舰队状态"
      subtitle={`${fleet.name} · 第 ${fleet.day} 天 · ${fleet.ships.length} 艘`}
      /*
       * 【脚注只能写"这一屏做得到的事"】
       * 原来写的是「点地图上的港口立航线；点海面任意位置就是目的地」——
       * 可整屏面板把这屏盖住了整片海图，玩家照着做会发现哪里都点不动。
       * 这一屏真正能做的是：选中一条推荐航线、再点一次出航。
       * 自己挑目的地要合上这屏 —— 那就把"合上这屏"写出来。
       */
      footer="点一下选中、再点一下出航；或合上这屏去地图挑目的地"
      onClose={() => setActivePanel(null)}
    >
        <div className="flex flex-col gap-3 min-[1024px]:grid min-[1024px]:grid-cols-2 min-[1024px]:items-start min-[1024px]:gap-x-8">
          {/*
            【四格仪表条】原来这里是"舰队名 + 金币"一行，紧跟一块三格总览
            （船只/均速/总货舱）—— 舰队名在顶栏副标题里已经有了，重复一遍
            只是多占一行；金币则被缩成 13px 挂在右边。四格等分之后，
            "这条船队现在什么状态"四个数字在第一眼就能读完。
          */}
          <div className="grid grid-cols-4 rounded-sm border border-gold-700/25 bg-black/25 overflow-hidden
            divide-x divide-gold-700/25 min-[1024px]:col-span-2">
            <div className="px-3 py-2.5 min-w-0">
              <div className="t-caption tracking-[0.1em] text-gold-600 font-serif">金币</div>
              <div className="flex items-baseline gap-1 mt-0.5">
                <span className="text-gold-200 text-[17px] md:text-[20px] font-serif tabular-nums leading-none">{fleet.gold}</span>
                {/*
                  【后缀单位只能是字，不能是图标】
                  这里原来是一枚 11px 金币图标。它在 20px 数字后面读作 "500 ％"
                  —— 和贸易账本里那枚被读成 "‰" 的是同一个病。
                  这一行另外两格写的是「1 艘」「8.0 节」，单位都是字；
                  金币这一格改成「金」，四格才是同一套写法。
                */}
                <span className="text-ink-muted t-caption font-serif">金</span>
              </div>
            </div>
            <div className="px-3 py-2.5 min-w-0">
              <div className="t-caption tracking-[0.1em] text-gold-600 font-serif">船只</div>
              <div className="mt-0.5">
                <span className="text-gold-200 text-[17px] md:text-[20px] font-serif tabular-nums leading-none">{fleet.ships.length}</span>
                <span className="text-ink-muted t-caption font-serif ml-1">艘</span>
              </div>
            </div>
            <div className="px-3 py-2.5 min-w-0">
              <div className="t-caption tracking-[0.1em] text-gold-600 font-serif">均速</div>
              <div className="mt-0.5">
                <span className="text-gold-200 text-[17px] md:text-[20px] font-serif tabular-nums leading-none">{avgSpeed.toFixed(1)}</span>
                <span className="text-ink-muted t-caption font-serif ml-1">节</span>
              </div>
            </div>
            <div className="px-3 py-2.5 min-w-0">
              <div className="t-caption tracking-[0.1em] text-gold-600 font-serif">总货舱</div>
              <div className="mt-0.5">
                <span className="text-gold-200 text-[17px] md:text-[20px] font-serif tabular-nums leading-none">{totalCapacity}</span>
                {/* 四格里另外三格都带单位（金 / 艘 / 节），只有这格是裸数字 40 */}
                <span className="text-ink-muted t-caption font-serif ml-1">件</span>
              </div>
            </div>
          </div>

          {/*
            【容器只留两种：段落 / 清单】
            这一屏原来有五种容器：无底、淡金底+边、凹陷 inlay、仅有边框、
            以及"什么容器都没有"。同层级的东西五种长相，分组就全靠猜。
            现在只允许两种：
              · **段落** = `border-t` + 标题（声望、补给、船只、四方态度、航线）
              · **清单** = `inlay` 凹陷底（军官团、船上的人：它们是"一条条记录"，
                需要一个面把它们括起来）
            只有"旗舰"那张船卡额外用淡金底 —— 那是这一屏唯一需要被挑出来的实体。
          */}
          {/*
            【≥1024 两栏：左边"我的船"，右边"去哪 + 谁记得我"】
            一栏排到 960px 时，1440 上左右各空 312px 却还要竖着滚 165px。
            【分栏点 1280 → 1024（2026-12-05）】六视口实测：1024×768 单栏
            正文 981px、可视 663，要滚 318；两栏后 663/663 一屏正好放下
            （左栏 5 行、右栏 船只/推荐航线/四方态度 2×2）。768 那档保持单栏。
            拆栏的依据不是"字数差不多"，是**玩家读它的时机**：
            左栏是"我现在什么状况"（船长/军官/船员/船况/船只），
            右栏是"下一步做什么、世界怎么看我"（推荐航线/四方态度）。

            实现细节：两栏容器在 1024 以下是 `display:contents` ——
            子项直接回到外层 flex 里，`gap-3` 与 `shortViewport` 的
            `order-first`（844×390 横屏时航线提到最前）都照旧生效。
            这比复制两份 JSX 稳：只有一套 DOM，不存在两处漂移。
          */}
          <div className="contents min-[1024px]:flex min-[1024px]:min-w-0 min-[1024px]:flex-col min-[1024px]:gap-3">
          {/* 声望与船长特质：声望 ≥40 起港口交易享优惠 */}
          <div className="border-t border-gold-700/60 pt-3 space-y-1.5">
            {/*
              每一条分隔线都要有归属。原来"声望 / 天赋 / 海上人称"三行直接挂在
              四格条下面，没有标题也没有分隔线（那一格是 25% 透明度的线，
              截图里根本看不见）—— 玩家读到的是一条连续的清单，看不出换组了。
              现在段落 = 分隔线 + 标题 + 内容，三条线各自有名字。
            */}
            <h4 className="text-gold-400 font-serif t-body tracking-[0.16em] flex items-center gap-1">
              <Star size={11} aria-hidden="true" />船长
            </h4>
            <div className="flex items-center justify-between t-body font-serif">
              {/* 段落标题已经有一枚星了，这一行再挂一枚纯属重复 */}
              <span className="text-gold-500">声望</span>
              <span className="text-gold-300">
                {/*
                  【"0" 后面必须有单位】原来是 `0（≥40 起享交易优惠）`，
                  读起来像"0 个什么"或"0 档"。四格条里写的是「500 金」「1 艘」「8.0 节」，
                  这一行也补上「点」——声望是点数，不是等级。
                */}
                {fleet.fame} 点
                {/* 括号里是"这有什么用"，属于说明；跟着数字一起全金会让它抢数字的注意力 */}
                <span className="text-ink-muted">
                  {fleet.fame >= 100 ? '（交易优惠 10%）' : fleet.fame >= 40 ? '（交易优惠 5%）' : '（≥40 起享交易优惠）'}
                </span>
              </span>
            </div>
            {fleetTrait && (
              <div className="flex items-center justify-between t-body font-serif">
                <span className="text-gold-500 flex items-center gap-1">
                  <Badge kind="trait" id={fleetTrait.id} fallback={fleetTrait.icon} size={15} />
                  天赋
                </span>
                <span className="text-gold-300">{fleetTrait.name} · {fleetTrait.effect}</span>
              </div>
            )}
            {captainTitle && (
              <div className="flex items-center justify-between t-body font-serif">
                <span className="text-gold-500 flex items-center gap-1"><Tag size={11} aria-hidden="true" />海上人称</span>
                <span className="text-gold-300">{captainTitle.name} · {captainTitle.effect}</span>
              </div>
            )}
          </div>


          {/* 军官栏：按日支薪的团队成员 */}
          {officers.length > 0 && (
            <div className="rounded p-2 inlay border border-gold-700/20 space-y-1">
              <div className="flex items-center justify-between t-body font-serif">
                <span className="flex items-center gap-1 text-gold-500"><Award size={11} aria-hidden="true" />军官团</span>
                <span className="text-gold-400">日薪合计 {totalWage} 金</span>
              </div>
              {officers.map(id => {
                const o = OFFICER_MAP.get(id)
                if (!o) return null
                return (
                  <div key={id} className="flex items-center justify-between t-body font-serif">
                    <span className="flex items-center gap-1 text-gold-300"><o.icon size={11} aria-hidden="true" />{o.name}</span>
                    <span className="text-ink-muted text-xs">{o.effect}</span>
                  </div>
                )
              })}
            </div>
          )}

          {/* 名船员栏：有名字、有忠诚、会离船也会死的人 */}
          {crewRoster.length > 0 && (
            <div className="rounded p-2 inlay border border-gold-700/20 space-y-1.5">
              <div className="flex items-center justify-between t-body font-serif">
                <span className="text-gold-500 flex items-center gap-1"><Users size={11} /> 船上的人</span>
                <span className="text-gold-400 text-xs">忠诚低会离船</span>
              </div>
              {crewSorted.map(m => {
                const def = CREW_CHAR_MAP.get(m.id)
                if (!def) return null
                const portrait = crewPortrait(m.id)
                return (
                  <div key={m.id} className="t-body font-serif">
                    <div className="flex items-center justify-between">
                      <span className="text-gold-300 flex items-center gap-1.5">
                        {portrait && (
                          <img
                            src={portrait}
                            alt=""
                            aria-hidden="true"
                            className="w-7 h-10 object-cover object-top rounded border border-gold-700/30 shrink-0"
                            onError={(e) => { e.currentTarget.style.visibility = 'hidden' }}
                          />
                        )}
                        <def.icon size={11} className="inline -mt-0.5 mr-1" aria-hidden="true" />
                        {def.name} <span className="text-gold-400">· {def.title}</span>
                      </span>
                      <span className="flex items-center gap-2">
                        {/*
                          上船那天（`CrewMember.hiredDay`）：这个字段从第 29 轮就在存档里，
                          但**从来没被读过** —— 写进去等于死数据。这里把它显示出来：
                          一行小字交代"这个人跟了你多久"，也是忠诚之外的另一条时间线
                          （忠诚会因为事件掉，资历只会变长）。
                        */}
                        <span className="t-caption text-gold-500 font-mono tabular-nums" data-hired-day={m.hiredDay}>
                          第 {m.hiredDay} 天上船
                        </span>
                        <span className={`text-xs ${
                          /*
                           * 【忠诚那一格：danger-400 → danger-300】
                           * 船员卡是 `.inlay`。它**不是亮底**：`rgba(24,16,6,.60)`
                           * 的暗渐变叠在面板底上，实测 rgb(25~27,17~19,10)
                           * （contrast-audit --panel=port --rep=-60 在同类 inlay 上
                           * 读到的就是这组数）。danger-400 在那儿 3.3~3.5，12px 要 4.5；
                           * danger-300 同底 **5.2**，与全项目其他危险文字同一档。
                           *
                           * 旧笔记里"inlay 亮底 rgb(51,39,24)"是错的：那是造船屏
                           * `bg-gold-900/10` 那块亮卡的底色，被记混了。
                           */
                          m.loyalty <= 25 ? 'text-danger-300' : m.loyalty < 50 ? 'text-gold-400' : 'text-safe-400'
                        }`}>
                          忠诚 {m.loyalty}
                        </span>
                      </span>
                    </div>
                    <div className="h-1 bg-black/30 rounded-full mt-0.5 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${m.loyalty <= 25 ? 'bg-danger-500' : m.loyalty < 50 ? 'bg-gold-500' : 'bg-safe-500'}`}
                        style={{ width: `${m.loyalty}%` }}
                      />
                    </div>
                    <p className="text-gold-400 text-xs mt-0.5">{def.perk}</p>
                  </div>
                )
              })}
            </div>
          )}

          <div className="border-t border-gold-700/60 pt-3 space-y-1.5">
            <h4 className="text-gold-400 font-serif t-body tracking-[0.16em] flex items-center gap-1">
              <Heart size={11} aria-hidden="true" />船况
              {/*
                【口径要写出来】在港时这一行显示的是"离港后还能撑几天"，
                不是"抛锚不动还能撑几天"（后者是按 1/4 折算的另一个数）。
                顶栏那枚读数仍是"此刻"的口径 —— 两处问的不是同一件事，
                所以这里必须自己说明，否则 100/200 写「可撑 50 天」会被当成算错。
              */}
              {!fleet.isSailing && (
                <span className="ml-auto t-caption font-normal tracking-normal text-gold-600">按出海估</span>
              )}
            </h4>
            {/* 阈值的两处细节：
                食物/淡水用「可撑天数」判定（见 voyage.supplyLevel），
                但条的填充仍按 200 份算——若把天数折成百分比，
                就会出现「条才一半、却已经标红」的错位。
                士气则必须用游戏的绝对线 45/60，不能用百分比：
                沿用 30% 会让士气 38 显示成金色，而系统已按低士气处理。

                【颜色也必须跟着天数走，否则同一行里两种说法打架】
                2026-11-18 实测：食物 100/200（=50%，被 60% 的默认阈值判成
                `warn`）条是金色，可右边那句提示写的是「可撑 30+ 天」。
                危险与否在这里由"还能撑几天 vs 这趟要走几天"决定，
                不由"还剩几成"决定 —— 所以用 `tone={supplyTone(...)}`
                把判定权交给同一个函数：条的颜色与它右边的字永远说同一件事。
                反过来更危险的那个方向也一并堵住：粮水 65% 但差 27 天时，
                条会跟着变红，而不是绿着骗人。 */}
            <ResourceBar
              value={fleet.food}
              maxValue={200}
              label="食物"
              icon={<Utensils size={14} />}
              hint={supplyHint('food')}
              hintTone={supplyTone('food')}
              tone={supplyTone('food')}
            />
            <ResourceBar
              value={fleet.water}
              maxValue={200}
              label="淡水"
              icon={<Droplets size={14} />}
              hint={supplyHint('water')}
              hintTone={supplyTone('water')}
              tone={supplyTone('water')}
            />
            <ResourceBar
              value={fleet.morale}
              maxValue={100}
              label="士气"
              icon={<Heart size={14} />}
              warnBelow={60}
              criticalBelow={LOW_MORALE}
            />
            {/*
              总船员也走同一条：原先它只有一行「总船员 20/20」的裸文字，
              和上面三条进度条不是一套东西，读起来像"还有一条没画完"。
              满员时条是全色，一样能一眼看出还剩多少位置。
            */}
            <ResourceBar
              value={totalCrew}
              maxValue={maxCrew}
              label="船员"
              icon={<Users size={14} />}
            />
          </div>
          </div>

          {/*
            【分栏点定在"船况"之后，不是"船只"之后】
            第一版把船只留在左栏，实测中局（3 军官 + 4 名船员）左栏 763px、右栏 554px，
            1440 上仍要滚 103px —— 左右差 209px，等于没拆。
            把船卡（148px）挪到右栏，左右变成 615 / 774，两个都进得去一屏。
            分栏依据仍是语义：左=人（船长/军官/船员/补给），右=船与去处。
          */}
          <div className="contents min-[1024px]:flex min-[1024px]:min-w-0 min-[1024px]:flex-col min-[1024px]:gap-3">
          <div data-section="ships" className="border-t border-gold-700/60 pt-3 space-y-2">
            <h4 className="text-gold-400 font-serif t-body tracking-[0.16em] flex items-center gap-1">
              <Ship size={11} aria-hidden="true" />船只
            </h4>
            {fleet.ships.map(ship => {
              const isFlagship = ship.id === fleet.flagshipId
              return (
              <div
                key={ship.id}
                data-ship-card={ship.id}
                className={`rounded p-2 ${isFlagship ? 'bg-gold-700/15 border border-gold-600/30' : 'inlay'}`}
              >
                <div className="flex items-center justify-between text-sm mb-1">
                  <span className="text-gold-300 font-serif flex items-center gap-1.5">
                    <img
                      src={shipSprite(ship.type)}
                      alt=""
                      aria-hidden="true"
                      className="h-9 w-auto object-contain drop-shadow-md"
                      onError={(e) => { e.currentTarget.style.visibility = 'hidden' }}
                    />
                    {isFlagship && <span title="旗舰" aria-label="旗舰"><Crown size={10} className="text-gold-400" /></span>}
                    {/*
                      船名与船型之间要有分隔：原来只隔一个空格，「圣玛利亚号 卡拉维尔」
                      读起来像一个名字（卡拉维尔是船型，不是她的姓）。
                    */}
                    {ship.name}
                    <span aria-hidden="true" className="text-gold-700 mx-1">·</span>
                    <span className="text-gold-400 t-body">{shipTypeNames[ship.type]}</span>
                  </span>
                  <button
                    onClick={() => {
                      const next = previewId === ship.id ? null : ship.id
                      setPreviewId(next)
                      /*
                       * 【展开后要把预览滚进视野】844×390 实测：面板正文只有 285px，
                       * 点「查看 3D」后 180px 的预览块挂在按钮下方 —— 只有 66px 露在屏内，
                       * 玩家看到的是一条船的顶棚，还会以为模型没加载出来。
                       * 展开后等一帧（新块挂上去）再把预览居中。
                       */
                      if (next) {
                        requestAnimationFrame(() => {
                          /* 量的是**整张船卡**（船名行 + 耐久 + 船员 + 预览），不是预览本身：
                             只对齐预览会把「收起 3D」那颗按钮顶出屏（实测 844 上按钮底 49 < 正文顶 65），
                             想收起时没处点。卡片 230px 左右，285 的正文放得下。 */
                          const card = document.querySelector<HTMLElement>(`[data-ship-card="${ship.id}"]`)
                          const scroller = card?.closest('.overflow-y-auto') as HTMLElement | null
                          if (!card || !scroller) return
                          const b = scroller.getBoundingClientRect()
                          const r = card.getBoundingClientRect()
                          if (r.top >= b.top - 1 && r.bottom <= b.bottom + 1) return
                          /* 卡片比可视区高就对齐顶（否则永远看不到按钮行），否则把底边贴到正文下沿 */
                          const delta = r.height > b.height - 8 ? r.top - (b.top + 4) : r.bottom - (b.bottom - 4)
                          if (Math.abs(delta) > 2) scroller.scrollBy({ top: delta })
                        })
                      }
                    }}
                    className="text-gold-500 hover:text-gold-300 t-body font-serif transition-colors
                      px-1 py-1.5 underline decoration-dotted decoration-gold-700/70 underline-offset-4"
                    aria-expanded={previewId === ship.id}
                  >
                    {previewId === ship.id ? '收起 3D' : '查看 3D'}
                  </button>
                </div>
                <ResourceBar value={ship.durability} maxValue={ship.maxDurability} label="耐久" icon={<Ship size={12} />} />
                <div className="flex justify-between items-center t-body text-gold-500 mt-1">
                  <span>船员 {ship.crew}/{ship.maxCrew}</span>
                  <span>货舱 {ship.usedCapacity}/{ship.capacity}</span>
                  {isFlagship ? (
                    <span className="text-gold-400 text-xs font-serif">旗舰</span>
                  ) : (
                    <button
                      onClick={() => setFlagship(ship.id)}
                      className="text-gold-400 hover:text-gold-300 text-xs font-serif transition-colors"
                    >
                      设为旗舰
                    </button>
                  )}
                </div>
                {previewId === ship.id && (
                  <div
                    data-ship-preview={ship.id}
                    className="mt-2 rounded overflow-hidden border border-gold-700/20 bg-ocean-900/60"
                  >
                    <Ship3DView type={ship.type} name={ship.name} height={shortViewport ? 150 : 180} />
                  </div>
                )}
              </div>
            )})}
          </div>

          {/*
            【航线在派系态度之前】推荐航线是这一屏唯一的动作，四方态度只是长期参考。
            原来航线排在最后一个段落：390×844 上标题正好压在折叠线，列表整块在屏外；
            320 与 1440 也一样，玩家读完四段数据才能看见「去哪」。
            动作在前、参考在后，才符合「决策界面只显示此刻要做的决定」。
          */}
          {fleet.currentPortId && !currentRoute && (
            <div className={shortViewport ? 'order-first' : 'border-t border-gold-700/30 pt-2'}>
              {/*
                「点击地图上的港口或任意位置开始航行」两行提示原来横在
                四方态度和推荐航线之间，把一条操作说明插进了数据区。
                它现在在面板的脚注条里（见 FullScreenPanel 的 footer）。
              */}
              {availableRoutes.length > 0 && (
                <>
                  <h4 className="font-pirate text-gold-500 t-body mb-1.5 flex items-center gap-1">
                    <Anchor size={12} /> 推荐航线
                  </h4>
                  {/*
                    【1280 起放开 128px 的高度上限】两栏之后右栏有富余，而列表仍只露两条、
                    还要在面板里再滚一次 —— 套娃滚动条是这一屏最差的体验。
                    1280 以上不设上限（这个港的推荐航线一般 3~6 条，全列得完）；
                    短屏上它是唯一能被压缩的块。
                    【1024 不收上限会多滚 75px】1024 视口低（768 高、可视 663），
                    两栏之后这一屏就差最后一条航线的高度（实测溢出 75px）。
                    所以上限只在 1024~1279 两栏窄屏保留。
                    【<1024 单栏不设上限】390×844 实测：两条航线 140px，被 128px 砍掉最后
                    12px，列表里出现一条"只能滚 12px"的套娃滚动条（scroll-fade e2e 量到
                    舰队[0] 140/128）。单栏时整块面板本来就会滚，不该再套一层。
                  */}
                  <ScrollFade className="space-y-1.5 min-[1024px]:max-h-32 min-[1280px]:max-h-none overflow-y-auto scroll-parchment">
                    {availableRoutes.map(route => {
                      const toPort = ports.find(p => p.id === route.toPortId)
                      /*
                       * 里程与天数走全项目同一套算法：routeFacts 弧长 + voyageDays
                       * （按部就班，含军官与天候）。海陆掩码未就绪时 routeLegs 里没有
                       * 这一条，退回静态表（此时连里程都算不准，只在面板开得极早时出现）。
                       */
                      const leg = routeLegs.get(route.id)
                      const nm = leg ? leg.nm : route.distance
                      const days = leg
                        ? leg.days
                        : daysForDistance(
                            route.distance,
                            dailyDistanceNm(
                              fleet, officers,
                              route.windFavor * (route.phenomenonFactor ?? 1),
                              STANCES[stance].speedMul,
                              WEATHER_INFO[weather.kind].sailMul * weatherFavorFactor(weather.kind),
                            ),
                          )
                      const isSelected = selectedRouteId === route.id
                      /*
                       * 【目的港的那张画】
                       * 这两行原来只有一枚 9~11px 的线性图标 + 港名 —— 而项目里
                       * 21 个港一港一张画（`portImages`，缩略图 400×225 共 512KB）。
                       * 图鉴那边早就把这条写进注释了：「只写「⚓ 马六甲 / 东方」，
                       * 21 个格子排下来就是一本通讯录」。推荐航线是同一个问题：
                       * 玩家在这一屏做的决定是"往哪儿开"，而"那边是座什么样的城"
                       * 恰恰是这个决定里唯一有画面的部分。
                       * 用缩略图不用原图：原图 150~390KB，两条航线就是 0.7MB。
                       */
                      const routeThumb = portThumb(route.toPortId)
                      return (
                        <button
                          key={route.id}
                          /*
                           * 两次点击：第一次选中、第二次出航。
                           *
                           * 【为什么不是"点一下就出航"】出航是不可逆的高代价动作
                           * （粮食、耐久、可能全损），误触一次代价太大。
                           * 【为什么不是"只选中、再去下面找确认按钮"】那正是原设计，
                           * 用户反馈"点了没反应"—— 选中只改了背景色一档，
                           * 而变化最该发生的地方（确认按钮）在列表下方、可能还要滚动。
                           * 现在选中后这一条自己变成"再点一次出航"，下一步就在指尖下面。
                           */
                          onClick={() => {
                            if (isSelected) handleConfirmRoute()
                            else setSelectedRouteId(route.id)
                          }}
                          className={`relative w-full text-left rounded p-1.5 pl-2.5 t-body transition-all ${
                            isSelected
                              ? 'bg-gold-700/40 border border-gold-500/70'
                              : 'inlay--flat border border-transparent hover:border-gold-700/30'
                          }`}
                        >
                          {/*
                            选中标记用**左侧竖金条**而不是只靠背景深浅：
                            深褐底上 `bg-gold-700/30` 与凹槽只差几个色阶，实测看着一样。
                            竖条在列表里是线性信号，扫一眼就知道选的是哪条。
                          */}
                          {isSelected && (
                            <span
                              aria-hidden="true"
                              className="absolute left-0 top-0 bottom-0 w-[2px] rounded-l"
                              style={{
                                background:
                                  'linear-gradient(180deg, rgba(229,195,92,0) 0%, rgba(229,195,92,0.95) 25%, rgba(229,195,92,0.95) 75%, rgba(229,195,92,0) 100%)',
                              }}
                            />
                          )}
                          <div className="flex items-center gap-2.5">
                            <span className="relative block h-[52px] w-[92px] shrink-0 overflow-hidden rounded border border-gold-700/50 bg-black/40">
                              {routeThumb && (
                                <img
                                  src={routeThumb}
                                  alt=""
                                  aria-hidden="true"
                                  loading="lazy"
                                  decoding="async"
                                  data-testid={`route-thumb-${route.id}`}
                                  data-route-id={route.id}
                                  className="h-full w-full object-cover"
                                  onError={(e) => { e.currentTarget.style.visibility = 'hidden' }}
                                />
                              )}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between">
                                <span className="text-gold-200 font-serif flex items-center gap-1">
                                  <MapIcon size={11} /> {toPort?.nameCn}
                                </span>
                                {/*
                                  危险等级越高越要用**亮一档**的红：`danger-400`(#b8432e)
                                  压在面板底 rgb(28,21,12) 上实测只有 **3.34:1**
                                  （contrast-audit --panel=fleet 量的是截图像素，不是 CSS），
                                  而 14px 正文要 4.5 —— 「高危」是全屏最该被看见的那个词，
                                  却比旁边的「低危」绿还难读。danger-300 提一档后过线。
                                  同一课在造船屏的 ±差值上已经吃过一次（见 ShipyardPanel）。
                                */}
                                <span className={`t-body ${
                                  route.dangerLevel >= 4 ? 'text-danger-300' :
                                  route.dangerLevel >= 3 ? 'text-gold-400' : 'text-safe-400'
                                }`}>
                                  {dangerLabels[route.dangerLevel - 1]}
                                </span>
                              </div>
                              <div className="flex items-center gap-3 text-gold-500 mt-0.5">
                                <span className="flex items-center gap-0.5"><Wind size={9} /> {nm}海里</span>
                                <span>约{days}天</span>
                                <span className="flex items-center gap-0.5"><Skull size={9} /> Lv.{route.dangerLevel}</span>
                              </div>
                            </div>
                          </div>
                          {isSelected && (
                            <div className="mt-1 flex items-center justify-end gap-1 t-caption font-serif text-gold-200">
                              再点一次，扬帆出航
                              <ChevronRight size={12} aria-hidden="true" />
                            </div>
                          )}
                        </button>
                      )
                    })}
                  </ScrollFade>
                  {/*
                    原来这里有一个「确认出航」按钮，只在选中航线后出现。
                    现在选中项自己就是确认入口（再点一次），这个按钮只会让
                    同一个动作出现两遍 —— 而"屏幕上多一个不用点的按钮"
                    正是这轮要清理的东西。已删除。
                  */}
                </>
              )}
            </div>
          )}
          {/*
            【派系态度：世界上有人记得你做过什么】

            ≥1024 时四家排成 2×2。原因不是"好看"，是高度：
            竖排四家（每家两行小字）要 300px，是右栏超标的主因 ——
            实测中局 1440 上右栏 714px 超出可视区 54px、1280 上超出 154px，
            换句话说四家里的最后一家永远要滚一下才看得见。2×2 之后
            右栏降到 584px，两档视口都进得去。四家的信息一条不少。
          */}
          <div data-section="factions" className="border-t border-gold-700/60 pt-3 space-y-2
            min-[1024px]:grid min-[1024px]:grid-cols-2 min-[1024px]:items-start
            min-[1024px]:gap-x-7 min-[1024px]:gap-y-2 min-[1024px]:space-y-0">
            <div className="flex items-center justify-between min-[1024px]:col-span-2">
              <h4 className="text-gold-400 font-serif t-body tracking-[0.16em] flex items-center gap-1">
                <Globe size={11} aria-hidden="true" />四方态度
              </h4>
              <span className="text-gold-600 t-caption font-serif">同一行为，两副面孔</span>
            </div>
            {FACTIONS.map(f => {
              const rep = factionRep[f.id] ?? 0
              const att = factionAttitude(rep)
              /*
               * 声望涨了能换到什么 —— 原来只显示星级与数字，玩家知道"友善"，
               * 却不知道友善有什么用：factions.ts 里写好的三档特权一条都没进界面，
               * nextPerk() 这个 helper 写完就一直没人调用（死代码）。
               *
               * 只显示**真的实现了的**那几条（perks 里只剩实装的，设计稿在注释里）。
               * 已达成 → 打勾；还没到 → 写清还差几点。这条信息对玩家永远有用，
               * 也不需要点击展开：声望是长期线，玩家不会天天点开看。
               *
               * 【2026-12-01：同一档可以有多条】兄弟会 30 档是"自家港口 4% + 黑市 15%"。
               * 旧写法 `find` / `reverse().find` 各只取一条 —— 黑市那条从没进过界面，
               * 而它在卖价里是真的加成的。改成"已生效的全部列出来、下一档的全部合并成一行"。
               */
              const next = nextPerks(f, rep)
              const owned = ownedPerks(f, rep)
              return (
                <div key={f.id} className="t-body font-serif pt-2 first:pt-0 min-[1024px]:pt-0">
                  <div className="flex items-center justify-between">
                    <span className="text-gold-400 flex items-center gap-1.5">
                      <Badge kind="faction" id={f.id} fallback={f.icon} size={15} />
                      {f.name}
                    </span>
                    <span className={`flex items-center gap-1 ${
                      /* 这一处不在 inlay 里，是面板正文底（rgb(28,21,12)）：
                         danger-400 3.34:1 → danger-300 5.16:1，与左边「高危」同一档 */
                      att.tone === 'good' ? 'text-safe-400' : att.tone === 'bad' ? 'text-danger-300' : 'text-gold-500'
                    }`}>
                      <span aria-hidden>{'★'.repeat(att.level)}{'☆'.repeat(Math.max(0, 5 - att.level))}</span>
                      {att.label} <span className="font-mono text-xs">({rep > 0 ? '+' : ''}{rep})</span>
                    </span>
                  </div>
                  {/* 已生效的档位与下一档**都要显示**：只写"再 +5 点 → 3%"会让已是 30 档的玩家
                      以为现在没有任何优惠。容器只挂一个 testid，里面每条一行（e2e 读 textContent）。 */}
                  {owned.length > 0 && (
                    <div className="text-safe-400/85 text-xs leading-snug pl-[21px] mt-0.5" data-testid={`faction-owned-${f.id}`}>
                      {owned.map(pk => <div key={pk.text}>✓ {pk.text}</div>)}
                    </div>
                  )}
                  {next && (
                    <div className="text-ink-muted text-xs leading-snug pl-[21px] mt-0.5" data-testid={`faction-next-${f.id}`}>
                      再 +{Math.ceil(next.at - rep)} 点 → {next.perks.map(pk => pk.text).join('；')}
                    </div>
                  )}
                  {/*
                    「被记恨」状态：`factions.ts` 里那四条 `hostility` 从写下起
                    就没进过界面（死数据）。可玩家**能感觉到代价**却找不到原因 ——
                    声望掉下去、自家港口折扣突然没了、学者公会情报不再半价。
                    不写清"为什么"，那看起来就像 bug。

                    判据绑在 `factionAttitude` 的分级上（tone === 'bad'，即 rep < -30），
                    不写死数字：分级表是"冷淡/敌对"的唯一来源，写 `rep < 0` 会与
                    帮助面板的「≤-30」打架（第一版就是这么错的）。
                  */}
                  {att.tone === 'bad' && f.hostility && (
                    <div className="text-danger-200 text-xs leading-snug pl-[21px] mt-0.5" data-testid={`faction-hostility-${f.id}`}>
                      ⚠ {f.hostility}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          </div>

          {currentRoute && (
            <div className="border-t border-gold-700/30 pt-2 min-[1024px]:col-span-2">
              <div className="flex items-center justify-center gap-1.5 text-gold-400 font-serif text-sm">
                <Sailboat size={13} aria-hidden="true" />
                航行中... {progressPct}%
              </div>
              <div className="h-1.5 bg-black/30 rounded-full mt-1 overflow-hidden">
                <div className="h-full bg-gold-500 rounded-full transition-all duration-500" style={{ width: `${progressPct}%` }} />
              </div>
            </div>
          )}
        </div>
      </FullScreenPanel>
  )
}
