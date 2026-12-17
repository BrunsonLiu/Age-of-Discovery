import { useEffect, useState } from 'react'
import { useShortViewport } from '@/hooks/useIsMobile'
import { getStatusColor } from '@/utils/resourceColor'
import { Anchor, Wrench, Package, Users, Coins, Shield, Heart, Ship, Map, Compass, ScrollText, Moon, PartyPopper, Utensils, Droplets, Star, ChevronDown, CheckCircle2 } from 'lucide-react'
import { useGameStore } from '@/store/useGameStore'
import { useMapStore } from '@/store/useMapStore'
import { ports } from '@/data/ports'
import { tasks } from '@/data/tasks'
import { GAME_BALANCE } from '@/data/gameConfig'
import { goods } from '@/data/goods'
import { tributeState } from '@/data/nations'
import { OFFICERS } from '@/data/officers'
import { CREW_CHARS } from '@/data/crewChars'
import { officerPortrait, crewPortrait } from '@/data/portraits'
import { portPanelImage } from '@/data/portImages'
import { prefetchHarborBackdrop } from '@/utils/harborPrefetch'
import { portServiceMul, escortRewardMul } from '@/utils/crewPerks'
import { repairCost, taskGold, supplyCost, supplyAmounts, recruitOffer } from '@/utils/crewPerks'
import { effectiveDelta } from '@/utils/effects'
import { portAvailableTasks } from '@/utils/portTasks'
import { FACTIONS, portFaction, factionAttitude } from '@/data/factions'
import { donatableRelics, donateFame, DONATE_DOUBLE_REP, DONATE_FAME } from '@/utils/donation'
import Badge from '@/components/ui/Badge'
import { UI_ASSETS } from '@/data/uiAssets'
import { prefersReducedMotion } from '@/utils/motion'
import FullScreenPanel from '@/components/ui/FullScreenPanel'
import { DOCK_TABS } from '@/components/ui/dockTabs'
import DockEmpty from '@/components/ui/DockEmpty'
import ActionButton from '@/components/ui/ActionButton'
import { LegLine, NeedsLine } from '@/components/ui/TaskLines'
import type { Task } from '@/types'

const regionNames: Record<string, string> = {
  europe: '欧洲', africa: '非洲', asia: '亚洲', caribbean: '加勒比',
}

const serviceIcons: Record<string, React.ReactNode> = {
  repair: <Wrench size={14} />,
  supply: <Package size={14} />,
  recruit: <Users size={14} />,
  trade: <Coins size={14} />,
  shipyard: <Ship size={14} />,
}

const serviceNames: Record<string, string> = {
  repair: '修理', supply: '补给', recruit: '招募', trade: '贸易', shipyard: '造船厂',
}

/**
 * 效果芯片：**图标 + 标签 + 带符号的数**，比如 `❤ 士气 +8` / `🍖 食物 −2`。
 *
 * 【为什么要有它】「休整一日：士气+8（耗食物2/淡水2）」和「甲板盛宴：士气+15、
 * 声望+2」是两句带括号的话 —— 玩家要读完才知道这一按的代价。而事件卡上早就是
 * 芯片形态（图标 + `士气 ~+8`），同一个游戏里"一件事的得失"却有两种读法。
 * 现在港口服务也用芯片：**名称一行、得失一行、按钮在右**，与事件选项同一个节奏。
 *
 * 正负各一色（绿/红），数字带符号，和结算屏同一条规矩。
 */
function EffectChip({ icon: Icon, label, value }: { icon: typeof Heart; label: string; value: number }) {
  const up = value > 0
  return (
    <span
      data-effect-chip={label}
      data-value={value}
      className={`inline-flex items-center gap-1 rounded-sm border px-1.5 py-[1px] font-serif t-caption ${
        up ? 'border-safe-700/60 bg-safe-900/45 text-safe-200' : 'border-danger-800/60 bg-danger-900/35 text-danger-200'
      }`}
    >
      <Icon size={11} className="opacity-80" aria-hidden="true" />
      <span>{label}</span>
      <span className="font-mono tabular-nums">{up ? '+' : ''}{value}</span>
    </span>
  )
}

export default function PortDetail() {
  /*
   * 金盆洗手要两步确认（一次点击就结束一局，误触代价太大）。
   * 必须声明在**组件最上方、所有 early return 之前** —— 第一次写在了
   * `if (!port) return <DockEmpty/>` 之后，eslint 的 rules-of-hooks 直接拦下。
   */
  const [confirmRetire, setConfirmRetire] = useState(false)
  /*
   * 【两张招募表默认收起】1440 实测：酒馆·招募军官与码头·寻访名船员各 790px，
   * 两节占掉整屏 1804px 里的 1580 —— 港口面板因此要滚 2.3 屏，
   * 而"这里有没有值得雇的人"其实一句话就能答：几人、多少钱起。
   * 收起时行高 24px，两节合计 48；整屏 1804 → 约 470，一屏放得下。
   * 展开后与原来完全一致（不删任何信息，只是折叠）。
   */
  const [openOfficers, setOpenOfficers] = useState(false)
  const [openCrew, setOpenCrew] = useState(false)
  /*
   * 【刚接下的那一单：卡消失之后总得留个回执】
   * 21 个港里 **20 个只有一条可接委托**（`data/tasks.ts` 实测：只有 6 号港 3 条）。
   * 于是「接受」按下去，最常见的形态不是"少一张卡"，而是**整个「可接任务」小节消失** ——
   * 标题、卡、目的地、奖励一起没了，面板当场缩短 150px。玩家看到的是一次删除，
   * 不是一次成功：接下的那单叫什么、要去哪、还差多少、到哪交付，一个字都没有。
   * 而这时候他手里唯一的凭据在航海志（要另开一页）。
   *
   * 所以接单之后把那一张卡换成一枚**回执**：同样的目的地/里程/天数（同一个 LegLine），
   * 加一句"到港再交付"。卡片变成回执，比卡片凭空消失更像"我按对了"。
   * 只在本次打开面板期间有效（状态随组件卸载清空），换港时也清 —— 免得
   * 玩家在另一个港看见上一个港的回执。
   */
  const [acceptedId, setAcceptedId] = useState<number | null>(null)
  /**
   * 手机横屏（高 < 520）：港头压成一条横带，让五个港口服务按钮回到首屏。
   *
   * 【为什么原来那句注释没兑现】上一版只把插图限到 18rem、去掉装饰旗 ——
   * 但 844×390 下港头高度**不是图决定的**，是右列决定的：
   *   名称行 26 + 简介 46 + 势力行 36 + 「上岸走走」整宽两行 52 + 间距 30 = 197
   * 图只有 162，港头照样 197。可视区只有 285px（65..350），港头吃掉 69%，
   * 五个铜牌的第二行落在 383..418 —— 屏外 68px（不是 28：判据拿 innerHeight 比，
   * 而内容在 350 就被脚注条截住）。
   *
   * 现在三件事一起做（每件都对着一张实测数）：
   *   图 18rem → 9rem（144×81 缩略图）      港头不再有 162 这个下限
   *   「上岸走走」挤进名称行右端、去副题      -52（整宽两行 → 32px 小按钮）
   *   右列间距 2.5 → 2（-8）；简介 clamp 2 行（防 3 行把港头又撑高）
   * 结果：港头 197 → 107，铜牌 252..328，全在 350 以内（余 22px）。
   * 实测 812×375 / 768×400 / 926×428 / 1024×390 四个横屏尺寸：港头都是 107，
   * 铜牌底 328，视口底分别是 335 / 360 / 388 / 350 —— 最紧的一档（812×375）余 7px。
   */
  const short = useShortViewport()
  const fleet = useGameStore(s => s.fleet)
  const retire = useGameStore(s => s.retire)
  const selectedPortId = useMapStore(s => s.selectedPortId)
  const setActivePanel = useGameStore(s => s.setActivePanel)
  const repairShip = useGameStore(s => s.repairShip)
  const supplyFleet = useGameStore(s => s.supplyFleet)
  const recruitCrew = useGameStore(s => s.recruitCrew)
  const activeTasks = useGameStore(s => s.activeTasks)
  const completedTasks = useGameStore(s => s.completedTasks)
  const acceptTask = useGameStore(s => s.acceptTask)
  const restAtPort = useGameStore(s => s.restAtPort)
  const holdFeast = useGameStore(s => s.holdFeast)
  const officers = useGameStore(s => s.officers)
  const recruitOfficer = useGameStore(s => s.recruitOfficer)
  const crewRoster = useGameStore(s => s.crewRoster)
  const recruitCrewMember = useGameStore(s => s.recruitCrewMember)
  const factionRep = useGameStore(s => s.factionRep)
  const setViewMode = useMapStore(s => s.setViewMode)
  const nation = useGameStore(s => s.nation)
  const lastTributeDay = useGameStore(s => s.lastTributeDay)
  const payTribute = useGameStore(s => s.payTribute)
  const tributeCount = useGameStore(s => s.tributes)
  const claimedVictories = useGameStore(s => s.claimedVictories)
  const collectedRelics = useGameStore(s => s.collectedRelics)
  const donatedRelics = useGameStore(s => s.donatedRelics)
  const donateRelic = useGameStore(s => s.donateRelic)

  const portId = fleet.currentPortId || selectedPortId
  const port = ports.find(p => p.id === portId)

  /*
   * 预取岸上视图：玩家在港口面板里正对着「上岸走走」的这几秒，chunk 与该港底图先拉下来。
   *
   * 【为什么需要】不预取的话，请求是在**点下去那一刻**才发。MainMap 里岸上那层是
   * `viewMode==='harbor'` 才挂上的包装层（`backgroundColor:#140d06`, z=12），
   * 它的 `Suspense fallback={null}` 在 chunk 到达前什么都不画 —— 屏幕中间就只剩那块
   * 写死的底色。实测 1440×900 连拍：点击后连续 233~400ms 中心带 stdev 是 0（整块纯色），
   * 到岸上真的看得见要 500~984ms。表现是「点一下 → 空一块 → 岸上才升起来」。
   *
   * 预取只做两件事：拉模块、解码底图。它不改变 HarborView 自己的入场动画（那是设计），
   * 只是把"什么都没有"压到一帧内。判据见 test/e2e/harbor-enter-frames.mjs（量像素 stdev，
   * 不看代码怎么写）。
   *
   * 【只在真的能上岸时预取（2026-12-17）】原来条件只有 `if (!port) return`：
   * 在海图上点任何一个远处港口看简介，也会顺手把 HarborView 分块 + 这一港
   * 250~390KB 的全景图拉下来（`port` 随点选变化，每点一个就下一张）。
   * 可「上岸走走」按钮只在 `isAtPort && !fleet.isSailing` 时渲染 —— 远处港口的
   * 那些字节 100% 白下，还和地图请求抢带宽。现在判据与按钮完全同一个：
   * 必须就站在这座港、且没在航行。
   */
  useEffect(() => {
    if (!port || fleet.currentPortId !== port.id || fleet.isSailing) return
    void import('@/components/harbor/HarborView')
    prefetchHarborBackdrop(port.id)
  }, [port, fleet.currentPortId, fleet.isSailing])

  /*
   * 换港就清掉「刚接下的回执」：否则在下一个港看见的是上一个港的委托，
   * 而那一单的目的地/里程是按**新的起点**算的 —— 一个玩家已经用不上的数。
   */
  useEffect(() => { setAcceptedId(null) }, [port?.id])

  /*
   * 既不在港、也没点选过任何港口 —— 这一页没有对象可讲。
   * 原来 `return null`，点「港口」毫无反应；现在明确说"船在海上"。
   */
  if (!port) {
    return (
      <DockEmpty
        testId="port-panel"
        title="港口"
        activeTab="port"
        onTab={setActivePanel}
        onClose={() => setActivePanel(null)}
        hint="这一页讲的是你脚下这座港：服务、军官、补给都在岸上。点地图上的港口可以先看简介，靠上去才算到。"
      />
    )
  }

  const isAtPort = fleet.currentPortId === port.id
  /*
   * 公会登记（学者 60 档）：只能在学者港、且手上还有"已拾到但未报呈"的遗物。
   * 报呈的是**记录**不是实物 —— 图鉴里那一格不会空，这是这个动作的定义。
   */
  const scholarsRep = factionRep.scholars ?? 0
  const canDonate = donatableRelics(collectedRelics, donatedRelics)
  const donateGain = donateFame(scholarsRep)
  /*
   * 面板插图：在港里用全景（预取里已经下过同一张 = 零额外字节），
   * 远处看港用 400×225 缩略图（12~29KB）—— 见 data/portImages.portPanelImage。
   */
  const portImg = portPanelImage(port, isAtPort)
  // 筛选口径只有一处（utils/portTasks）：到港预取算的是同一批委托的航段
  const portTasks = portAvailableTasks({
    portId: port.id, activeTasks, completedTasks, day: fleet.day,
  })
  /** 刚在这个港接下的那一单（渲染成一枚回执，见 acceptedId 的注释） */
  const acceptedTask = acceptedId != null ? tasks.find(t => t.id === acceptedId) : undefined

  /*
   * 两张招募表的"一句话摘要"（收起时显示）：几人可招、最便宜多少。
   * 口径与列表本身同一份数据 —— 招完之后摘要立刻跟着变，
   * 不会出现"写着 3 人、点开只剩 1 个"。
   */
  const hireableOfficers = OFFICERS.filter(o => !officers.includes(o.id))
  const officerSummary = hireableOfficers.length === 0
    ? '全员已在编'
    : `${hireableOfficers.length} 人可招 · ${Math.min(...hireableOfficers.map(o => o.hireCost))} 金起`
  const hireableCrew = CREW_CHARS.filter(c =>
    (c.portId === undefined || c.portId === fleet.currentPortId) && !crewRoster.some(m => m.id === c.id),
  )
  const crewSummary = hireableCrew.length === 0
    ? '暂无可招的人'
    : `${hireableCrew.length} 人可招 · ${Math.min(...hireableCrew.map(c => c.hireCost))} 金起`

  // 修理费与 store 结算共用同一个函数（utils/crewPerks.repairCost）：
  // 按钮上写的数字，就是点下去实际扣的数字
  const hasCarpenter = crewRoster.some(m => m.id === 'carpenter')
  const hasMerchant = crewRoster.some(m => m.id === 'merchant')
  /*
   * 【两张卡的得失芯片显示**实际**增减】与 store 结算同一个 `effectiveDelta`：
   * 士气 80 时「盛宴 士气 +30」其实只给 +20，士气满 100 时给 +0 ——
   * 那个 0 不是笔误，是这一按对士气真的没用（盛宴仍给声望，所以不拦）。
   * 休整没有别的收益，gain 为 0 就变灰并写明「士气已满」。
   */
  const restGain = {
    morale: effectiveDelta(fleet.morale, GAME_BALANCE.REST_MORALE, { max: GAME_BALANCE.MORALE_MAX }),
    food: effectiveDelta(fleet.food, -GAME_BALANCE.REST_FOOD, { min: 0 }),
    water: effectiveDelta(fleet.water, -GAME_BALANCE.REST_WATER, { min: 0 }),
  }
  const feastGain = {
    morale: effectiveDelta(fleet.morale, GAME_BALANCE.FEAST_MORALE, { max: GAME_BALANCE.MORALE_MAX }),
    food: effectiveDelta(fleet.food, -GAME_BALANCE.FEAST_FOOD, { min: 0 }),
    water: effectiveDelta(fleet.water, -GAME_BALANCE.FEAST_WATER, { min: 0 }),
  }
  /*
   * 王室特权（声望 ≥60 的王室港修理/补给九折；≥30 的护送委托 +25%）。
   * 倍率只从 utils/crewPerks 出，这里只把"当前港 + 声望"传进去 ——
   * 与 store 里扣款那两处调的是同一个函数，屏幕上写多少就扣多少。
   */
  const serviceMul = portServiceMul(fleet.currentPortId, factionRep.crown ?? 0)
  // 航海士谈得下补给价：按钮上写的数字，就是点下去实际扣的数字
  const supplyCostNow = supplyCost(GAME_BALANCE.SUPPLY_TOTAL_COST, crewRoster.some(m => m.id === 'navigator'), serviceMul)
  // 到手多少也要同一个函数：厨子多给一半粮，面板上写的份量就是实际增加的份量
  const supplyGot = supplyAmounts(GAME_BALANCE.SUPPLY_AMOUNT, { hasCook: crewRoster.some(m => m.id === 'cook') })
  const feastDisabledReason = fleet.gold < GAME_BALANCE.FEAST_COST
    ? '金币不足'
    : fleet.food < GAME_BALANCE.FEAST_FOOD || fleet.water < GAME_BALANCE.FEAST_WATER
      ? '粮水不足'
      : undefined

  const handleRepair = (shipId: number) => {
    const ship = fleet.ships.find(s => s.id === shipId)
    if (!ship) return
    const cost = repairCost(ship.maxDurability - ship.durability, hasCarpenter, serviceMul)
    if (fleet.gold < cost) return
    repairShip(shipId)
  }

  const handleSupply = () => {
    if (fleet.gold < supplyCostNow) return
    supplyFleet()
  }

  const handleRest = () => {
    restAtPort()
  }

  const handleFeast = () => {
    holdFeast()
  }

  /*
   * 朝贡状态：与 store 用同一个函数，所以"按钮灰/亮"与"点下去成不成"必然一致。
   * 没有国别、或这个国别没有朝贡规则（四国都是 undefined）时返回 null，整块不出现。
   */
  const tribute = tributeState(
    nation, fleet.day, lastTributeDay, fleet.cargo, fleet.currentPortId, fleet.isSailing,
  )

  const handleRecruit = (shipId: number) => {
    recruitCrew(shipId, GAME_BALANCE.DEFAULT_RECRUIT_COUNT)
  }

  /*
   * 「上岸走走」：常规视口是整宽两行大按钮；短视口压成名称行右端的小按钮。
   * 一份定义、两个落点，不各写一遍 —— 否则"点它进岸上"这件事会有两个实现。
   *
   * 【mt-auto：卡片高度由左边的画定，不是由右边的字定】
   * 左列 = 图 336×189 + 垂下的旗幔 100 = 288；右列四段（港名 / 简介 / 势力 / 按钮）
   * 只有 174。原来按钮跟在简介后面，于是按钮下方空出 114px —— 卡片的底边还画在
   * 那里，读作"这里没做完"。让右列撑满行高、把按钮钉在卡底，它与旗幔下沿对齐，
   * 那 114px 就变成两段之间的留白，而不是卡片底部的一个洞。
   * （短视口走 compact 分支，本来就是右栏内联的小按钮，不吃这条。）
   */
  const ashoreBtn = (compact: boolean) => (
    <button
      onClick={() => { setActivePanel(null); setViewMode('harbor') }}
      data-testid="harbor-enter"
      className={compact
        ? 'shrink-0 min-h-8 px-2.5 py-1 rounded border border-gold-500/60 bg-gold-700/25 hover:bg-gold-700/45 press transition-colors'
        : 'mt-auto w-full px-3 py-2.5 rounded border border-gold-500/60 bg-gold-700/25 hover:bg-gold-700/45 press transition-colors text-left'}
    >
      <span className="flex items-center gap-1.5 text-gold-100 font-serif text-[14px]">
        <Map size={14} aria-hidden="true" />
        上岸走走
      </span>
      {!compact && (
        <span className="block text-gold-300 font-serif t-caption mt-0.5 pl-5">
          收起海图，走进这座城
        </span>
      )}
    </button>
  )

  return (
    <FullScreenPanel
      testId="port-panel"
      tabs={DOCK_TABS}
      activeTab="port"
      onTab={setActivePanel}
      width="lg"
      title={port.nameCn}
      subtitle={`第 ${fleet.day} 天 · ${fleet.isSailing ? '在海上' : '已靠岸'}`}
      /* "都是真按钮"是写给自己的辩解，不是给玩家的信息：脚注要说清这里有什么 */
      /*
       * 【脚注原来在说假话】旧文案是「修理 · 补给 · 招募 · 贸易 · 造船厂 · 军官与船员在下面」，
       * 两个问题：
       *   ① 前五个名字就是屏幕正中间那五块铜牌（y≈332，一眼可见），复述一遍不提供任何信息；
       *   ② 「在下面」语法上挂在整串后面，读起来是"这五件事在下面"—— 假的。
       * 真正在折线以下、玩家自己看不见的只有「军官 / 船员」两组。脚注只留这一句。
       */
      footer={<span>军官与船员在下面</span>}
      onClose={() => setActivePanel(null)}
    >
        {/*
          【顶部改成左右分栏】
          侧板时代这里是竖着堆的：图（288）→ 上岸按钮（288）→ 旗子 → 文字，
          一条 288 宽的窄巷子，所以图恰好和按钮同宽。
          搬进整屏后正文变成 768，图仍是 max-w-md(448)、下面所有块是 768 ——
          图的左右边和按钮的左右边各差 160px，一眼就是"没对齐"。
          现在图钉在左列 320，文字在右列：图有它的框，信息有它的栏，
          两者顶边对齐，右边再也不会空出一条 448 宽的死区。
        */}
        {/*
          * 【左列 21rem → 18rem（2026-12-08）】
          * 21rem 时图 336×189、旗幔 100 = 左列 288；右列四段只有 174 —— 空 114。
          * 把按钮钉到卡底以后那 114 变成卡内留白，可是整张卡仍然有 43% 是空的。
          * 卡高是**左边的画**定的，右边的字定不了它；所以只有两个方向：
          * 删掉装饰（宁缺毋滥），或者把画收小让两边接近。选了后者 ——
          * 图是"认路"用的，不是贴纸，能留就留；旗幔也只是垂在画底下的一排彩旗。
          * 18rem：图 288×162 + 旗幔 86 = 248，右列 174，留白 74（原来是 114）。
          */}
        <div className={`grid items-start ${short
          ? 'gap-3 md:grid-cols-[9rem_minmax(0,1fr)]'
          : 'gap-4 md:gap-6 md:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]'}`}>
          <div className="min-w-0">
            {/* 港口场景插图：在港看全景、远处看缩略图（同一个港、同一张画） */}
            {portImg && (
              /*
               * 【立绘要"装裱"】
               * 原来只是一张 96px 高的 img，圆角 + border-gold-700/30。
               * 立绘本身是写实油画，周围全是手绘羊皮纸与铜件 —— 没有画框时，
               * 它读作"贴上去的一张图"，而不是"挂在舱壁上的画"。
               * 画框 = 外 1px 金线 + 内 3px 暗色卡纸 + 内侧暗角（inset 18px 阴影）。
               */
              /*
               * 【必须限宽】`aspect-[16/9]` 铺满正文会变成 768×432 —— 半屏都是画，
               * 「港口服务 / 军官 / 船员」全被推到折叠线以下。这张图的作用是"认路"，
               * 不是主角：448 封顶，再大就是喧宾夺主。
               */
              <div
                className={`relative aspect-[16/9] w-full ${short ? 'max-w-[9rem]' : 'max-w-md'} overflow-hidden rounded-sm`}
                style={{
                  boxShadow:
                    'inset 0 0 0 1px rgba(206,172,108,0.62), inset 0 0 0 3px rgba(18,12,5,0.9), inset 0 0 18px rgba(0,0,0,0.5), 0 2px 7px rgba(0,0,0,0.55)',
                }}
              >
                <img
                  src={portImg}
                  alt=""
                  aria-hidden="true"
                  className="w-full h-full object-cover object-center"
                />
                {/* 底部渐隐，融进卡片 */}
                <div
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2"
                  style={{ background: 'linear-gradient(180deg, rgba(30,22,13,0) 0%, rgba(30,22,13,0.85) 100%)' }}
                />
              </div>
            )}
            {/*
              三角旗串（F5）：港口张灯结彩。
              原来是 `w-[86%] mx-auto mt-2.5` —— 比图窄一截、还浮在下面 10px，
              读作"贴上去的一张彩旗贴纸"。现在与图同宽、紧贴下沿（-mt-px 让
              两道边重合），读作"这张画底下垂着的一排旗"，是一体的。
            */}
            {!short && (
              <img
                src={UI_ASSETS.pennants}
                alt=""
                aria-hidden="true"
                className="w-full h-auto block -mt-px opacity-70"
                style={{ filter: 'saturate(0.4) brightness(0.9)' }}
              />
            )}
          </div>

          <div className={`min-w-0 ${short ? 'space-y-2' : 'flex flex-col gap-2.5 self-stretch'}`}>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-gold-400 font-serif text-sm">{port.name}</span>
              <span className="t-caption bg-black/30 text-gold-300 px-2 py-0.5 rounded font-serif">
                {regionNames[port.region] || port.region}
              </span>
              {/* 短视口：「上岸走走」挤进这一行右端，不再单独占 52px */}
              {short && isAtPort && !fleet.isSailing && ashoreBtn(true)}
            </div>

            {/*
                 * 【简介是"正文"，不是"说明"】第一版把它降到淡墨，截图里它反而
                 * 比上面那排 12px 的分组标签更退后 —— 层级错了：这一屏最该读的
                 * 就是这两行。正文用**暖白**（parchment-200，压在 #14100b 上约 12:1），
                 * 金色留给数值与可点，淡墨留给"读了有用的补充"。
                 */}
            <p className={`text-parchment-200 t-body font-serif leading-relaxed [text-wrap:balance] ${short ? 'line-clamp-2' : ''}`}>{port.description}</p>

            {/* 本港势力态度：第二条线的本地视角 */}
            {(() => {
              const fid = portFaction(port.id)
              const f = FACTIONS.find(x => x.id === fid)
              if (!f) return null
              const rep = factionRep[fid] ?? 0
              const att = factionAttitude(rep)
              return (
                <div className="flex items-center justify-between inlay border border-gold-700/20 rounded p-1.5 t-body font-serif">
                  <span className="text-gold-500 flex items-center gap-1.5">
                    <Badge kind="faction" id={fid} fallback={f.icon} size={15} />
                    本港由{f.name}话事
                  </span>
                  <span className={
                    /*
                     * 【四方态度：danger-400 → danger-300】
                     * 2026-12-11 实测（contrast-audit --panel=port --rep=-60 --danger，
                     * 量的是截图像素）：这一行压的底是 **rgb(25,19,10)**，
                     * danger-400 在那儿 3.3 上下，14px 要 4.5。
                     * 换成 danger-300 后同底 **8.27:1**（`--danger` 直接读出这个数）。
                     *
                     * 顺带纠正一条旧结论：`.inlay` 并不是"亮底"。
                     * 它是 `rgba(24,16,6,.60)` 的暗渐变，叠在面板底上反而**更暗**
                     * （rgb(28,21,12) → rgb(25~27,17~19,10)）。旧的 rgb(51,39,24)
                     * 是造船屏那块 `bg-gold-900/10` 亮块，二者不是一回事。
                     */
                    att.tone === 'good' ? 'text-safe-400' : att.tone === 'bad' ? 'text-danger-300' : 'text-gold-500'
                  }>
                    {/*
                      * 【原来只有一个括号里的数字】320 实测这一行是「中立（0）」——
                      * 0 是什么？关系值、天数、还是这一港的货价档？界面里没有说。
                      * 同一份数据在舰队面板叫"四方态度"，奖励行写"+2 声望"，
                      * 这里也把词补上；括号换成间隔号，读起来是"中立 · 声望 0"。
                      */}
                    {att.label} <span className="text-gold-600" aria-hidden>·</span>{' '}声望{' '}
                    <span className="font-mono tabular-nums">{rep > 0 ? '+' : ''}{rep}</span>
                  </span>
                </div>
              )
            })()}

            {!isAtPort && (
              <div className="flex items-center gap-1.5 inlay border border-gold-700/20 rounded p-2 t-body text-gold-400 font-serif">
                <Ship size={12} aria-hidden="true" className="shrink-0" />
                你当前不在此港，点击地图航行前往
              </div>
            )}

            {/*
              上岸入口：紧跟在港口信息下面 —— "可以放大看"的那一步。
              只在**人真的在这座港且没在航行**时出现：远处港口的详情卡不该
              承诺一个走不到的岸。点进去先收起面板，让岸上视图独占这一层。
            */}
            {isAtPort && !fleet.isSailing && !short && ashoreBtn(false)}
          </div>
        </div>

        {/*
          * 【1440 上这一列只用到 896 里的 896，右边空 272px，6 个小节还要往下滚】
          * 宽屏改两栏：每节自带 `border-t`，两列排下来像一张两栏的港务表。
          *
          * 【分栏点 1280 → 1024（2026-12-05）】上一版写"1024 分两栏会挤"，
          * 那是没量过的猜测。同一局（停塞维利亚、船有伤、5 个服务全开）
          * 六个视口实测正文需求 / 需滚：
          *   390×844   1598 / 870   单栏（手机档，结构级移动布局）
          *   768×1024  1357 / 438 → 两栏 1062 / 143   ← 这一档就是 iPad 竖屏
          *   1024×768  1357 / 694 → 两栏 1011 / 348
          *   1280×800  1011 / 316（单栏时的值，与 1024 两栏完全相等）
          *   1440×900  1011 / 216
          *
          * 【为什么一路降到 768】`useIsMobile` 的分界是 `<768`（MOBILE_BREAKPOINT），
          * 所以 768 本身走的是**桌面结构**（侧栏 + 桌面底栏），不是手机抽屉 ——
          * iPad 竖屏 768×1024 是这一档唯一的真实设备，而它原来要滚 1.4 屏。
          * 两栏后 1062px，只溢出 143（相当于一次轻微滚动）。每栏 330。
          *
          * 【330 宽的栏里逐块量过，只有一处需要配合：退役那行】
          * 详见退役区块自己的注释（说明文字 `flex-none` + `flex-wrap`）。
          * 其余各块在 330 下都不换行：服务铜牌仍 3+2、补给物资仍一行、
          * 任务卡仍三张并排（`col-span-2`，每张 ~232）。
          * 网格空洞与 1024 同源：补给物资（80）与港口休整（274）同排，
          * 左栏下方空 194（1024 是同 150），属于两栏网格的固有代价，不是 768 才有的。
          */}
        <div className={`space-y-3 ${short ? 'mt-2.5' : 'mt-4'} min-[768px]:grid min-[768px]:grid-cols-2 min-[768px]:gap-x-7 min-[768px]:gap-y-3 min-[768px]:space-y-0 min-[768px]:items-start`}>          {isAtPort && (
            <div className="border-t border-gold-700/60 pt-3">
              <h4 className="text-gold-400 font-serif t-body tracking-[0.16em] mb-2 flex items-center gap-1">
                <Anchor size={14} /> 港口服务
              </h4>
              {/*
                【五个按钮，三列，必空一格】
                原来用固定三列网格：修理 / 补给 / 招募 一行，贸易 / 造船厂
                一行，右下角空一格 —— 那一格读作"这里还该有个按钮"。
                改成拉伸填满：第一行三个等宽，第二行两个各占一半。
                网格不该为了"整齐的列宽"留下一个假空位。
              */}
              {/*
                【一律 3+2，不按视口切一行五个】原来 `md:basis-20%` 假设视口宽
                就等于容器宽：1440 两栏各 522 时 5×88+24=464 放得下（一行五个），
                但 1024 两栏各 418 放不下 → 变成 4+1，「造船厂」**独占整行**
                （394 宽 vs 其它 94），读起来像这是主按钮，其实五个是平级的。
                改成固定 1/3：永远 3 个一行 + 2 个各占一半，两种宽度下都填满。
                试过容器查询（`@container` + `@[29rem]:`）按容器宽切换，
                本项目 Tailwind 3.4.19 没生成任何 container-type 规则（实测 CSS 里 0 条），
                所以退回纯 flex 方案 —— 少一行不如没有假主按钮。
              */}
              <div className="flex flex-wrap gap-1.5">
                {port.services.map(svc => (
                  <button
                    key={svc}
                    /*
                     * 这五个以前是"**长得像动作、按下去什么也没有**"：
                     * 只有 trade / shipyard 挂了 onClick，修理/补给/招募
                     * 三块铜牌点了毫无反应 —— 正是玩家最早反馈的那句
                     * "点了没反应"。它们下面其实各有真按钮（每船修理、
                     * 补给出价、招募船员/军官），所以正确做法不是删掉，
                     * 而是让它们**跳到那块真控件**：scrollIntoView 看得见，
                     * 玩家不会以为面板是坏的。
                     * 贸易/造船厂不在这张卡里，仍然切面板。
                     */
                    onClick={() => {
                      if (svc === 'trade') { setActivePanel('trade'); return }
                      if (svc === 'shipyard') { setActivePanel('shipyard'); return }
                      const anchor = document.querySelector(`[data-service-anchor="${svc}"]`)
                      anchor?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' })
                    }}
                    data-service={svc}
                    aria-label={svc === 'trade' || svc === 'shipyard'
                      ? `去${serviceNames[svc]}`
                      : `跳到${serviceNames[svc]}那一栏`}
                    /*
                     * 铜牌材质（.plate-btn），不是凹陷槽（.inlay）。
                     * 这五个是**动作**（修理/补给/招募/贸易/造船厂），按下去要有
                     * "被按下"的回执；凹陷槽读作"这里是个输入框/展示位"。
                     * 原来用 inlay + 1px 金边，在深棕面板上是一块扁平色块。
                     */
                    className="flex-1 basis-[calc(33.333%-0.4rem)] min-w-[5.5rem] flex items-center justify-center gap-1.5
                      plate-btn rounded px-2 py-1.5 t-body text-gold-300 font-serif
                      transition-colors hover:text-gold-200"
                  >
                    {serviceIcons[svc]}
                    {serviceNames[svc]}
                  </button>
                ))}
                {/*
                  【大明的第六块铜牌】港口服务那张网格是玩家一眼能看见的地方；
                  朝贡那一栏在卡片下方（要滚动才看得到）。不在这里放一个入口，
                  这个"只有大明有"的动作就等于藏起来了 —— 实测第一次截图时
                  它落在 y=978，整个屏幕之外。
                  行为与修理/补给一致：滚到那一栏（不切面板）。
                */}
                {tribute && port.id === tribute.rule.portId && (
                  <button
                    type="button"
                    onClick={() => {
                      const anchor = document.querySelector('[data-service-anchor="tribute"]')
                      anchor?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' })
                    }}
                    data-service="tribute"
                    aria-label="跳到交勘合那一栏"
                    className="flex-1 basis-[calc(33.333%-0.4rem)] min-w-[5.5rem] flex items-center justify-center gap-1.5
                      plate-btn rounded px-2 py-1.5 t-body text-gold-300 font-serif
                      transition-colors hover:text-gold-200"
                  >
                    <ScrollText size={14} />
                    {tribute.rule.label}
                  </button>
                )}
              </div>
            </div>
          )}

          {/*
            ---- 交勘合（**只有大明**，只在广州）----
            这是"朝贡"落到界面上的那一下：交出香料，换名号与朝廷的脸面。
            判据走 `tributeState`（与 store 同一个函数）：
            货不够时按钮灰着并写清"还差几担"，冷却时写"再过几天"——
            不会出现"写着能交、点下去没反应"。
          */}
          {/*
            ---- 公会登记（学者港：里斯本 / 广州）----
            「把发现物报呈公会」是学者 60 档的特权。原文写的是"献学者换双倍报酬"，
            而这一作不再扩展金钱玩法，所以两处都换了词、但意思没变小：
              · "献" → **报呈**：实物还在你手上（图鉴那一格不会空），公会抄一份存档；
              · "报酬" → **名号**：60 档的实现就是翻倍（+6 → +12）。
            没有可报呈的时候这里写清"捞起来才算数"，而不是让按钮灰着让人猜。
          */}
          {isAtPort && !fleet.isSailing && portFaction(port.id) === 'scholars' && (
            <div data-service-anchor="donate" className="border-t border-gold-700/60 pt-3">
              <h4 className="text-gold-400 font-serif t-body tracking-[0.16em] mb-2 flex items-center gap-1">
                <ScrollText size={12} /> 公会登记
              </h4>
              {canDonate.length === 0 ? (
                <p className="text-gold-400 font-serif text-xs leading-snug">
                  {collectedRelics.length === 0
                    ? '手上没有可报呈的发现物 —— 海上那些半埋着的旧物，捞起来才算数。'
                    : `你带回来的 ${collectedRelics.length} 件都已经登记过了。`}
                </p>
              ) : (
                <div className="space-y-1.5">
                  <div className="text-gold-400 font-serif t-body">
                    可报呈 <span className="text-gold-200">{canDonate.length}</span> 件
                    <span className="text-ink-muted"> · 已登记 {donatedRelics.length}/{collectedRelics.length}</span>
                  </div>
                  <div className="flex items-center justify-between t-body">
                    <span className="text-gold-400 font-serif">
                      《{canDonate[0].name}》 · 名号 +{donateGain}
                    </span>
                    {/* data-testid：面板里还有别的次级按钮，e2e 要点的是这一颗 */}
                    <ActionButton onClick={donateRelic} variant="secondary" testId="donate-submit">
                      报呈
                    </ActionButton>
                  </div>
                  <p className="text-gold-300 text-xs font-serif leading-snug">
                    {scholarsRep >= DONATE_DOUBLE_REP
                      ? `学者公会 ${DONATE_DOUBLE_REP} 档：名号翻倍（+${DONATE_FAME} → +${donateGain}）`
                      : `学者公会声望到 ${DONATE_DOUBLE_REP} 后名号翻倍（+${DONATE_FAME} → +${DONATE_FAME * 2}）`}
                  </p>
                  <p className="text-gold-400 text-xs font-serif leading-snug">
                    实物不会被收走 —— 公会要的是「记录」。报呈之后册子里多一页档案。
                  </p>
                </div>
              )}
            </div>
          )}

          {isAtPort && tribute && port.id === tribute.rule.portId && (() => {
            /*
             * 回赐的士气要按当前士气折算 —— 士气 95 时「士气+8」实际只加 5。
             * store 的 payTribute 用的是同一个 `effectiveDelta`，所以这行写的
             * 就是到账的（与休整/盛宴/操舵那条规矩一致：结算与显示同一个函数）。
             */
            const tribMorale = effectiveDelta(fleet.morale, tribute.rule.gain.morale, { min: 0, max: GAME_BALANCE.MORALE_MAX })
            return (
            <div data-service-anchor="tribute" className="border-t border-gold-700/60 pt-3">
              <h4 className="text-gold-400 font-serif t-body tracking-[0.16em] mb-2 flex items-center gap-1">
                <ScrollText size={12} /> {tribute.rule.label}
              </h4>
              <div className="space-y-1.5">
                <div className="text-gold-400 font-serif t-body">
                  {tribute.rule.goods.map(g => {
                    const have = fleet.cargo.find(c => c.goodId === g.goodId)?.quantity ?? 0
                    const name = goods.find(x => x.id === g.goodId)?.nameCn ?? '货'
                    return (
                      <span key={g.goodId} className="mr-2">
                        {name} ×{g.qty}
                        <span className={have >= g.qty ? 'ink-good' : 'ink-bad'}>（船上 {have}）</span>
                      </span>
                    )
                  })}
                </div>
                <div className="flex items-center justify-between t-body">
                  <span className="text-gold-400 font-serif" data-testid="tribute-gain">
                    回赐：名号 +{tribute.rule.gain.fame} · 士气 {tribMorale >= 0 ? '+' : ''}{tribMorale}
                  </span>
                  {/* data-testid：e2e 要点的是**这颗**按钮（面板里还有别的次级按钮） */}
                  <ActionButton
                    onClick={payTribute}
                    disabled={!tribute.ready}
                    variant="secondary"
                    testId="tribute-submit"
                  >
                    {tribute.cooldownLeft > 0 ? `${tribute.cooldownLeft} 天后再来` : tribute.rule.label}
                  </ActionButton>
                </div>
                {/*
                  【别让玩家做算术】交够几次给名号，直接把"已交 N 次 · 再交 M 次"写出来。
                  名号本身走 claimedVictories 去重，所以这里也读它：拿到之后改口"名号已得"。
                */}
                <p className="text-gold-300 text-xs font-serif">
                  {claimedVictories.includes(tribute.rule.title.key)
                    ? `已交 ${tributeCount} 次 · 名号「${tribute.rule.title.name}」已经记在册子里`
                    : `已交 ${tributeCount} 次 · 再交 ${Math.max(0, tribute.rule.titleAt - tributeCount)} 次得名号「${tribute.rule.title.name}」`}
                </p>
                <p className="text-gold-400 text-xs font-serif">
                  {tribute.ready
                    ? '市舶司收下香料，记下你的船名。'
                    : tribute.cooldownLeft > 0
                      ? '上一趟的勘合还在市舶司手里核着，急不来。'
                      : '香料得从满剌加一带运回来——广州本地卖得贵。'}
                </p>
              </div>
            </div>
            )
          })()}

          {isAtPort && port.services.includes('repair') && (
            <div data-service-anchor="repair" className="border-t border-gold-700/60 pt-3">
              <h4 className="text-gold-400 font-serif t-body tracking-[0.16em] mb-2 flex items-center gap-1">
                <Shield size={12} /> 修理船只
              </h4>
              {fleet.ships.map(ship => {
                const damage = ship.maxDurability - ship.durability
                const cost = repairCost(damage, hasCarpenter, serviceMul)
                return (
                  /*
                   * 【耐久从括号数字改成一条小条】原来写「圣玛利亚号 (60/100)」——
                   * 玩家要靠读数字算比例，才知道这条船到底还行不行；而舰队面板里
                   * 同一件事早就是一条进度条。**同一个量在两个屏用两种读法**是这一周
                   * 反复在修的问题，这里补齐。
                   * 配色直接调 `getStatusColor`（耐久按百分比判），与舰队面板同一条规则 ——
                   * 不在这里另写一套阈值，否则两个屏会在 55% 上给出不同颜色。
                   */
                  <div key={ship.id} className="mb-1 flex items-center justify-between gap-2 t-body">
                    <span className="flex min-w-0 items-center gap-2">
                      {/* 名字定宽：不定宽时船名长短不同，三条耐久条的起点会各在各处，比不了长短 */}
                      <span className="w-[76px] shrink-0 truncate text-gold-300 font-serif">{ship.name}</span>
                      <span
                        className="relative h-[5px] w-[56px] shrink-0 overflow-hidden rounded-full bg-black/35"
                        data-ship-durability={ship.id}
                        data-pct={Math.round((ship.durability / ship.maxDurability) * 100)}
                        title={`${ship.name} 耐久 ${ship.durability} / ${ship.maxDurability}`}
                      >
                        <span
                          className={`absolute inset-y-0 left-0 rounded-full ${getStatusColor(ship.durability, ship.maxDurability)}`}
                          style={{ width: `${Math.min(100, Math.max(2, (ship.durability / ship.maxDurability) * 100))}%` }}
                        />
                      </span>
                      <span className="shrink-0 font-mono t-caption tabular-nums text-gold-400">
                        {ship.durability}/{ship.maxDurability}
                      </span>
                    </span>
                    {damage > 0 ? (
                      <ActionButton
                        onClick={() => handleRepair(ship.id)}
                        disabled={fleet.gold < cost}
                        disabledReason="金币不足"
                        variant="secondary"
                      >
                        {cost} 金
                      </ActionButton>
                    ) : (
                      <span className="ink-good t-body">完好</span>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {isAtPort && (portTasks.length > 0 || acceptedTask) && (
            <div className="border-t border-gold-700/60 pt-3 min-[768px]:col-span-2">
              <h4 className="text-gold-400 font-serif t-body tracking-[0.16em] mb-2 flex items-center gap-1">
                <ScrollText size={12} /> 可接任务
              </h4>
              {/*
                【接单之后：卡变回执，不是凭空消失】
                21 个港里 20 个只有一条可接委托 —— 「接受」最常见的形态是**整个小节消失**。
                玩家看到的是一次删除，不是一次成功。回执里给同样的目的地/里程/天数
                （同一个 LegLine、同一个 useTaskLeg），加一句"到港再交付"：
                接下的那单现在在哪、还差多远、要交给谁，一句话答完。
              */}
              {acceptedTask && (
                <div
                  data-testid="port-task-accepted"
                  className="mb-2 rounded-sm border border-safe-700/45 bg-safe-900/25 px-2 py-1.5"
                >
                  <p className="t-caption font-serif text-safe-300 flex items-center gap-1 flex-wrap">
                    <CheckCircle2 size={11} aria-hidden="true" />
                    已接下「{acceptedTask.title}」· 到港再交付
                  </p>
                  <div className="mt-0.5">
                    <LegLine
                      taskId={acceptedTask.id}
                      targetPortId={acceptedTask.targetPortId ?? acceptedTask.portId}
                    />
                  </div>
                </div>
              )}
              {/*
                【任务排三列，别铺满一整行】这一块现在跨两栏 —— 一条「标题…接受」铺在
                1072px 上，中间空 700px，正是"名称在左、按钮在右、中间什么都没有"那种排法。
                三条任务并排之后每张 ~340px，标题/奖励/目的地在同一张卡里，
                「接受」就在奖励旁边，眼睛不用横跨整屏去找。
              */}
              <div className="min-[768px]:grid min-[768px]:grid-cols-3 min-[768px]:gap-2">
              {portTasks.slice(0, 3).map(task => (
                <PortTaskCard
                  key={task.id}
                  task={task}
                  onAccept={() => { acceptTask(task.id); setAcceptedId(task.id) }}
                  gold={taskGold(task.reward.gold, hasMerchant, escortRewardMul(task.type, factionRep.crown ?? 0))}
                />
              ))}
              </div>
            </div>
          )}

          {isAtPort && port.services.includes('supply') && (
            <div data-service-anchor="supply" className="border-t border-gold-700/60 pt-3">
              <h4 className="text-gold-400 font-serif t-body tracking-[0.16em] mb-2 flex items-center gap-1">
                <Package size={12} /> 补给物资
              </h4>
              <div className="flex items-center justify-between gap-2 t-body">
                <span className="flex flex-wrap items-center gap-1.5">
                  <EffectChip icon={Utensils} label="食物" value={supplyGot.food} />
                  <EffectChip icon={Droplets} label="淡水" value={supplyGot.water} />
                </span>
                <ActionButton
                  onClick={handleSupply}
                  disabled={fleet.gold < supplyCostNow}
                  disabledReason="金币不足"
                  variant="secondary"
                >
                  {supplyCostNow} 金
                </ActionButton>
              </div>
            </div>
          )}

          {isAtPort && (
            <div className="border-t border-gold-700/60 pt-3">
              <h4 className="text-gold-400 font-serif t-body tracking-[0.16em] mb-2 flex items-center gap-1">
                <Heart size={12} /> 港口休整
              </h4>
              {/*
                两行"带括号的话"改成两张卡：**名称一行、得失一行、按钮在右**。
                原来「休整一日：士气+8（耗食物2/淡水2）」要读完才知道代价，
                而事件卡上早就是芯片形态（图标 + 士气 ~+8）——同一个游戏里
                "一件事的得失"不该有两种读法。
              */}
              {/*
                【xl 起两张卡并排（2026-12-08）】
                这一块是两栏网格里最高的一节（1440 实测 230，768 时 274），
                与它同排的「补给物资」只有 80 —— 于是左栏在它下面空出 162px
                （768 时 206），页面中段凭空少一块，正是"没做完"的样子。
                两栏网格是按行对齐的，短块没法往上挤（改成 multicol 就是列优先读，
                任务那张 span-2 的卡也会散），唯一的杠杆是把这一节自己压矮。
                两张卡本来就**平级**（都在港口花钱换士气），并排读也成立：
                1440 每张 257 宽，四枚芯片各自一行或两行，块高 230 → 158。
                1024 及以下不并排（每张 223，芯片会挤成三行，得不偿失）。
              */}
              <div className="space-y-2 xl:grid xl:grid-cols-2 xl:gap-2 xl:space-y-0">
                <div className="rounded-sm border border-gold-700/30 bg-black/20 px-2.5 py-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-serif t-body text-gold-300">
                      <Moon size={12} aria-hidden="true" /> 休整一日
                    </span>
                    <ActionButton
                      onClick={handleRest}
                      disabled={restGain.morale <= 0}
                      disabledReason="士气已满"
                      variant="secondary"
                    >
                      休整
                    </ActionButton>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    <EffectChip icon={Heart} label="士气" value={restGain.morale} />
                    <EffectChip icon={Utensils} label="食物" value={restGain.food} />
                    <EffectChip icon={Droplets} label="淡水" value={restGain.water} />
                  </div>
                </div>
                <div className="rounded-sm border border-gold-700/30 bg-black/20 px-2.5 py-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-serif t-body text-gold-300">
                      <PartyPopper size={12} aria-hidden="true" /> 甲板盛宴
                    </span>
                    <ActionButton
                      onClick={handleFeast}
                      disabled={feastDisabledReason != null}
                      disabledReason={feastDisabledReason}
                      variant="secondary"
                    >
                      {GAME_BALANCE.FEAST_COST} 金
                    </ActionButton>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    <EffectChip icon={Heart} label="士气" value={feastGain.morale} />
                    <EffectChip icon={Star} label="声望" value={GAME_BALANCE.FEAST_FAME} />
                    <EffectChip icon={Utensils} label="食物" value={feastGain.food} />
                    <EffectChip icon={Droplets} label="淡水" value={feastGain.water} />
                  </div>
                </div>
                <p className="text-gold-400 text-xs font-serif xl:col-span-2">士气低于 45 时，舰队可能爆发哗变——疲惫的船员比风暴更危险。</p>
              </div>
            </div>
          )}

          {/*
            【金盆洗手：主动退休】原来一局只有两种走法 —— 翻船，或者永远开下去。
            "我赚够了，想看看这一辈子怎么样"没有出口，而"何时收手"正是这类游戏
            最有张力的决策之一。入口放在港口服务的最末（不在主操作区旁边），
            并且**两步确认**：一次点击就结束一局，误触代价太大。
          */}
          {isAtPort && !fleet.isSailing && (
            <div data-service-anchor="retire" className="border-t border-gold-700/60 pt-3">
              <h4 className="text-gold-400 font-serif t-body tracking-[0.16em] mb-2 flex items-center gap-1">
                <Anchor size={12} /> 退役
              </h4>
              {!confirmRetire ? (
                <>
                  {/*
                    【说明文字 `flex-none` 是关键】这一行是「19 字说明 + 按钮」并排。
                    原来只写了 `justify-between`，flex 会先把**文字压窄**再让它折行：
                    768 分栏后栏宽 330，文字被压到 238 → 折成 2 行，
                    而右侧按钮端端正正挂在第 1 行 —— 读起来像一句话断在半截
                    （实测 768x1024：文字 238×2 行；1024 栏宽 458 → 252×1 行）。
                    改成 `flex-wrap` + 文字 `flex-none`：文字的假设主轴尺寸=max-content，
                    不许压缩；一行放不下时换行的是**按钮**，`ml-auto` 让它靠右。
                    这样不需要写断点，也不需要写"栏宽 <344 就换行"这种魔数 ——
                    规则由文字本身的宽度决定：
                      390(13px, 350 宽) 234+88=322 同排；
                      768(14px, 330 宽) 252+92=344 换行；
                      1024+(458+) 同排。
                  */}
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 t-body">
                    <span className="flex-none text-gold-400 font-serif">金盆洗手：把这一局收在一份生涯评价上</span>
                    <button
                      type="button"
                      onClick={() => setConfirmRetire(true)}
                      data-testid="retire-open"
                      className="ml-auto shrink-0 px-3 py-1.5 rounded-sm border border-gold-700/40 t-body font-serif text-gold-300 hover:bg-gold-700/20 transition-colors"
                    >
                      金盆洗手…
                    </button>
                  </div>
                  <p className="text-ink-muted text-xs font-serif mt-1">
                    退役不清掉图鉴与见闻，只是这一局的船不再出海。
                  </p>
                </>
              ) : (
                <>
                  <p className="text-gold-300 font-serif t-body leading-relaxed">
                    就此收帆？这一局会在第 {fleet.day} 天结束，生涯评价按此刻的账算。
                  </p>
                  <div className="flex items-center gap-2 mt-1.5">
                    <button
                      type="button"
                      onClick={retire}
                      data-testid="retire-confirm"
                      className="px-3 py-1.5 rounded-sm border border-gold-600/60 t-body font-serif text-gold-200 hover:bg-gold-700/25 transition-colors"
                    >
                      确定收帆
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRetire(false)}
                      data-testid="retire-cancel"
                      className="px-3 py-1.5 rounded-sm t-body font-serif text-gold-500 hover:text-gold-300 transition-colors"
                    >
                      再想想
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {isAtPort && port.services.includes('recruit') && (
            <div data-service-anchor="recruit" className="border-t border-gold-700/60 pt-3">
              <h4 className="text-gold-400 font-serif t-body tracking-[0.16em] mb-2 flex items-center gap-1">
                <Users size={12} /> 招募船员
              </h4>
              {fleet.ships.map(ship => {
                /*
                 * 【最后一批必然不满 5 人，按钮不许照写 5 人 50 金】
                 * 空位由 `recruitOffer` 与 store 一起算（同一个函数）：
                 * 船 18/20 时写「+2人 · 20 金」，手里 30 金也是亮的。
                 */
                const offer = recruitOffer(
                  ship.crew, ship.maxCrew,
                  GAME_BALANCE.CREW_COST_PER_PERSON, GAME_BALANCE.DEFAULT_RECRUIT_COUNT,
                )
                return (
                <div key={ship.id} className="flex items-center justify-between t-body mb-1">
                  <span className="text-gold-400 font-serif">{ship.name} ({ship.crew}/{ship.maxCrew})</span>
                  {offer.count > 0 ? (
                    <ActionButton
                      onClick={() => handleRecruit(ship.id)}
                      disabled={fleet.gold < offer.cost}
                      disabledReason="金币不足"
                      variant="secondary"
                    >
                      +{offer.count}人 · {offer.cost} 金
                    </ActionButton>
                  ) : (
                    /*
                     * 【"没有按钮"和"按钮灰着"是两回事】
                     * 这条原来满员时什么都不渲染：同一屏里「修理」那一栏
                     * 会写「完好」，这一栏却空着 —— 玩家分不清是"满员了"
                     * 还是"这里坏了"。同一个意思（此刻无需动作）用同一种写法。
                     */
                    <span className="ink-good t-body">满员</span>
                  )}
                </div>
                )
              })}
            </div>
          )}

          {isAtPort && (
            <div className="border-t border-gold-700/60 pt-3">
              <h4 className="text-gold-400 font-serif t-body tracking-[0.16em] mb-1 flex items-center">
                <button
                  type="button"
                  onClick={() => setOpenOfficers(v => !v)}
                  aria-expanded={openOfficers}
                  className="flex w-full min-h-[32px] items-center gap-1 text-left text-gold-400 hover:text-gold-300 transition-colors"
                >
                  <Compass size={12} aria-hidden="true" /> 酒馆·招募军官
                  <span className="ml-auto t-caption font-normal tracking-normal text-gold-500" data-testid="officer-summary">
                    {officerSummary}
                  </span>
                  <ChevronDown size={12} aria-hidden="true" className={`shrink-0 transition-transform ${openOfficers ? 'rotate-180' : ''}`} />
                </button>
              </h4>
              {openOfficers && (
              <>
              <p className="text-gold-400 text-xs font-serif mb-1.5">
                军官按日支薪——养团队是长期投资，也是长期开销。
              </p>
              <div className="space-y-1.5">
                {OFFICERS.map(o => {
                  const hired = officers.includes(o.id)
                  const portrait = officerPortrait(o.id)
                  return (
                    <div key={o.id} className="inlay--flat rounded p-2 flex gap-2.5">
                      {portrait && (
                        <img
                          src={portrait}
                          alt=""
                          aria-hidden="true"
                          className="w-11 h-16 object-cover object-top rounded border border-gold-700/30 shrink-0"
                          onError={(e) => { e.currentTarget.style.visibility = 'hidden' }}
                        />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between mb-0.5">
                          <span className="text-gold-200 t-body font-serif">
                            <o.icon size={11} className="inline -mt-0.5 mr-1" aria-hidden="true" />
                            {o.name} <span className="text-gold-400">· {o.title}</span>
                          </span>
                          {/*
                            320 实测：名字长时雇佣按钮被压到 60px，「400 金」断成
                            「400 / 金」——价格牌读成两个数。价格不折，
                            让名字换行（名字本来就有「· 头衔」两段，可读）。
                          */}
                          {hired ? (
                            <span className="text-safe-400 t-body font-serif">已在编</span>
                          ) : (
                            <ActionButton
                              onClick={() => recruitOfficer(o.id)}
                              disabled={fleet.gold < o.hireCost}
                              disabledReason="金币不足"
                              variant="secondary"
                              className="shrink-0 whitespace-nowrap"
                            >
                              {o.hireCost} 金
                            </ActionButton>
                          )}
                        </div>
                        <p className="text-ink-muted text-xs font-serif">{o.effect}</p>
                        <p className="text-gold-400 text-xs font-serif">日薪 {o.dailyWage} 金</p>
                      </div>
                    </div>
                  )
                })}
              </div>
              </>
              )}
            </div>
          )}

          {isAtPort && (
            <div className="border-t border-gold-700/60 pt-3">
              <h4 className="text-gold-400 font-serif t-body tracking-[0.16em] mb-1 flex items-center">
                <button
                  type="button"
                  onClick={() => setOpenCrew(v => !v)}
                  aria-expanded={openCrew}
                  className="flex w-full min-h-[32px] items-center gap-1 text-left text-gold-400 hover:text-gold-300 transition-colors"
                >
                  <Users size={12} aria-hidden="true" /> 码头·寻访名船员
                  <span className="ml-auto t-caption font-normal tracking-normal text-gold-500" data-testid="crew-summary">
                    {crewSummary}
                  </span>
                  <ChevronDown size={12} aria-hidden="true" className={`shrink-0 transition-transform ${openCrew ? 'rotate-180' : ''}`} />
                </button>
              </h4>
              {openCrew && (
              <>
              <p className="text-gold-400 text-xs font-serif mb-1.5">
                这些人有名字、有过去、有脾气。低士气会磨掉他们的忠诚——忠诚归零，人就会走。
              </p>
              <div className="space-y-1.5">
                {/*
                  第一批 8 位没有 portId —— 行会介绍所里挂着的名字，哪个港都问得到。
                  第二批 7 位有 portId —— 具体的人只在自己的港口出现。
                  全挂在 15 张卡片的长列表里，等于把"探索"换成"滚动"。
                */}
                {CREW_CHARS.filter(c => c.portId === undefined || c.portId === fleet.currentPortId).map(c => {
                  const hired = crewRoster.some(m => m.id === c.id)
                  const portrait = crewPortrait(c.id)
                  return (
                    <div key={c.id} className="inlay--flat rounded p-2 flex gap-2.5">
                      {portrait && (
                        <img
                          src={portrait}
                          alt=""
                          aria-hidden="true"
                          className="w-11 h-16 object-cover object-top rounded border border-gold-700/30 shrink-0"
                          onError={(e) => { e.currentTarget.style.visibility = 'hidden' }}
                        />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between mb-0.5">
                          <span className="text-gold-200 t-body font-serif">
                            <c.icon size={11} className="inline -mt-0.5 mr-1" aria-hidden="true" />
                            {c.name} <span className="text-gold-400">· {c.title}</span>
                          </span>
                          {/* 同军官行：价格不折，名字可换行 */}
                          {hired ? (
                            <span className="text-safe-400 t-body font-serif">已在船</span>
                          ) : (
                            <ActionButton
                              onClick={() => recruitCrewMember(c.id)}
                              disabled={fleet.gold < c.hireCost}
                              disabledReason="金币不足"
                              variant="secondary"
                              className="shrink-0 whitespace-nowrap"
                            >
                              {c.hireCost} 金
                            </ActionButton>
                          )}
                        </div>
                        <p className="text-ink-muted text-xs font-serif">{c.perk}</p>
                        <p className="text-gold-400 text-xs font-serif">“{c.quote}”</p>
                      </div>
                    </div>
                  )
                })}
              </div>
              </>
              )}
            </div>
          )}

        </div>
      </FullScreenPanel>
  )
}

/**
 * 港口面板里的一张「可接任务」卡。
 *
 * 【为什么从内联 JSX 抽出来】这张卡原来只有三样：标题、接受、奖励 + 目的地。
 * 而船坞里真正的接单动作全在这儿 —— 玩家在港口面板看到「送一船生丝去满剌加 ·
 * 奖励 900 金」，要去航海志才能看到"这一趟 1691 海里、约 11 天"和"要自带 6 箱生丝、
 * 此港约 89 金/件"。同一个决定被拆在两页，玩家得自己在脑子里拼。
 *
 * 现在四行，从上到下就是做决定的顺序：
 *   ① 去哪、走多久（LegLine）      —— 值不值得跑这一趟
 *   ② 要自带什么货、多少钱（NeedsLine）—— 身上够不够、要不要现买
 *   ③ 奖励多少                    —— 抵不抵得上
 *   ④ 接受按钮在标题右侧             —— 眼睛不用横跨整张卡
 *
 * 数字一律来自 `hooks/useTaskLeg` 与 `selectBuyPrice`（与航海志、出航计划面板同一份口径），
 * 三处对账的判据在 test/e2e/logbook-screen.mjs。
 */
function PortTaskCard({ task, onAccept, gold }: {
  task: Task
  onAccept: () => void
  gold: number
}) {
  const cargo = useGameStore(s => s.fleet.cargo)
  const cargoOf = (goodId: number) => cargo.find(c => c.goodId === goodId)?.quantity ?? 0

  return (
    <div
      data-testid={`port-task-${task.id}`}
      className="inlay--flat rounded p-1.5 mb-1 min-[768px]:mb-0 flex flex-col"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-gold-200 t-body font-serif min-w-0 [text-wrap:balance]">{task.title}</span>
        <button
          type="button"
          onClick={onAccept}
          className="inline-flex min-h-[32px] shrink-0 items-center rounded px-2 text-gold-400 hover:bg-gold-700/20 hover:text-gold-300 t-body font-serif transition-colors"
        >
          接受
        </button>
      </div>
      <div className="mt-1 space-y-0.5">
        <LegLine taskId={task.id} targetPortId={task.targetPortId ?? task.portId} />
        {task.requiredGoods?.map(req => (
          <NeedsLine key={req.goodId} req={req} have={cargoOf(req.goodId)} atPort />
        ))}
      </div>
      {/* 奖励推到底：三张卡高度不一时，赏金仍然对齐在一条线上 */}
      <div className="mt-auto pt-1 text-gold-500 t-body font-serif">
        <span className="tabular-nums">奖励 {gold} 金</span>
        {task.reward.fame ? <span className="tabular-nums"> · +{task.reward.fame} 声望</span> : null}
      </div>
    </div>
  )
}
