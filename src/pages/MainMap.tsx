import { useEffect, lazy, Suspense } from 'react'
import { Ship, Anchor, Scroll, Flag, Package, HelpCircle, Trophy, Newspaper, Hammer, Skull, Tag } from 'lucide-react'
import { useGameStore, isRecordPanel, saleLeadLegs } from '@/store/useGameStore'
import { useMapStore } from '@/store/useMapStore'
import HarborInvite from '@/components/harbor/HarborInvite'
import { HARBOR_FALLBACK_BG } from '@/utils/harborBackdropCss'
import SailingController from '@/components/map/SailingController'
import WeatherFx from '@/components/map/WeatherFx'
import SeaOmen from '@/components/map/SeaOmen'
import BottomBar from '@/components/ui/BottomBar'
import BrokerTip from '@/components/map/BrokerTip'
import VoyageControls from '@/components/map/VoyageControls'
import VoyageNextHint from '@/components/map/VoyageNextHint'
import Compass from '@/components/ui/Compass'
import WeatherBadge from '@/components/ui/WeatherBadge'
import Badge from '@/components/ui/Badge'
import TimelineBar from '@/components/ui/TimelineBar'
import NotificationToast from '@/components/ui/NotificationToast'
import MobileTabBar from '@/components/ui/MobileTabBar'
import FxLayer from '@/components/ui/FxLayer'
import BgmController from '@/components/ui/BgmController'
import IntroScreen from '@/components/intro/IntroScreen'
import { TUTORIAL_STEP_COUNT } from '@/constants/tutorial'
import TutorialOverlay from '@/components/intro/TutorialOverlay'
import DialogueOverlay from '@/components/ui/DialogueOverlay'
import WindParticles from '@/components/map/WindParticles'
import { useKeyboardControls } from '@/hooks/useKeyboardControls'
import { useIsMobile } from '@/hooks/useIsMobile'
import { prevailingWindBearing } from '@/utils/navigation'
import { fetchLandGeojsonForRender, loadLandData } from '@/utils/landCheck'
import type { PanelType } from '@/types'
import { currentTitle } from '@/data/titles'
import { FACTIONS } from '@/data/factions'
import { CREW_CHAR_MAP } from '@/data/crewChars'
import { achievements } from '@/data/achievements'
import { BG_ASSETS } from '@/data/envAssets'
import { OPENING_SCRIPT_ID } from '@/utils/dialogue'
import { pickDialogue } from '@/utils/dialogueTriggers'
import { skyAt } from '@/utils/skyClock'
import { DURATION, EASE_STANDARD, prefersReducedMotion } from '@/utils/motion'
import { ports } from '@/data/ports'
import { portAvailableTasks } from '@/utils/portTasks'
import { prefetchLegGeometry, type LegPair } from '@/utils/routePrefetch'
import { prefetchHarborBackdrop } from '@/utils/harborPrefetch'
import { whenMapDrawn } from '@/utils/mapReady'

/*
 * 【懒加载：把「地图 + 面板 + 浮层」移出首屏】
 * bundle 实测（`.workbuddy/vite.analyze.ts`）：首屏 JS 313KB gz，其中 leaflet 43KB、
 * app-map 28KB、app-panels 15KB、app-events 15KB、app-harbor 4KB ——
 * 这 105KB 在「开局 4 屏」阶段一行都用不到（地图被开场界面整块盖着）：
 * 实测第一屏出现要 900ms，等的就是那个 313KB 的 index chunk。
 * 拆开之后，开局只需要 index（自家数据/商店/文案）+ react。
 *
 * 【不能让玩家等 chunk】`prefetchSurface()` 在第一屏画完后（空闲时）就把这些块取回来，
 * 玩家读完 4 屏点「启航」时它们已经在内存里 —— 因此点开面板仍然是"立刻"。
 */
const MapView = lazy(() => import('@/components/map/MapView'))
const HarborView = lazy(() => import('@/components/harbor/HarborView'))
const FleetPanel = lazy(() => import('@/components/panels/FleetPanel'))
const PortDetail = lazy(() => import('@/components/panels/PortDetail'))
const TradePanel = lazy(() => import('@/components/panels/TradePanel'))
const ShipyardPanel = lazy(() => import('@/components/panels/ShipyardPanel'))
/*
 * 航海志（整屏）取代了四个记录类侧板：事件日志 / 任务 / 成就 / 同代船长。
 * 它自己就是一块懒加载块 —— 里面装着图鉴、遗物、传说、21 张港口图和
 * 15 位船员的肖像映射，不该跟着主包一起下来。
 */
const LogbookScreen = lazy(() => import('@/components/logbook/LogbookScreen'))
const VoyagePlanModal = lazy(() => import('@/components/map/VoyagePlanModal'))
const SegmentDecision = lazy(() => import('@/components/map/SegmentDecision'))
const HelmModal = lazy(() => import('@/components/map/HelmModal'))
const EventCard = lazy(() => import('@/components/events/EventCard'))
/*
 * 帮助面板也是懒加载块（2026-12-15）：它 28KB 的正文只在他按「?」/点帮助时才看，
 * 原先是静态 import 躺在首屏主包里（主包 gzip 省下约 8KB，也少解析一整个组件）。
 * 预取放在地图画出来之后的空闲批里，点开时 chunk 通常已经在内存。
 */
const HelpPanel = lazy(() => import('@/components/intro/HelpPanel'))

/**
 * 开局期间把上面这些块悄悄取回来（幂等：同一 specifier 的 import() 只会发一次请求）。
 *
 * 用 `requestIdleCallback` 而不是立刻执行：第一屏刚画完时主线程正在解码开局大图
 * （bg_title 161KB + 船精灵 190KB），这时候抢带宽/主线程会拖慢第一屏本身。
 * 带 timeout 兜底，避免一直空闲不下来（某些浏览器后台标签页 rIC 不触发）。
 */

/*
 * 最强的那一块提前到**模块求值时**就去取：它是唯一"玩家随时可能立刻需要"的块
 * （点「启航」→ 地图）。放在首帧后再取的话，急性子玩家要等约 280ms（实测）；
 * 而 62KB gz 提前下载对第一屏的影响可以忽略（同一批请求里还有 199KB 的主包）。
 */
if (import.meta.env.PROD) {
  void import('@/components/map/MapView')
  /*
   * 地图数据也在模块求值时就开始取。
   *
   * 【为什么不是"等 MapView 挂上再取"】那样是一条**串行链**：
   *   主包(199KB) → MapView 分块(69KB) → land.geojson(368KB)
   * slow4g 实测（probe-cold-start --net=slow4g）时间轴：
   *   land.geojson 一直到 **@1768ms** 才发出 —— 而它才是"能不能看见地图"的那一份，
   *   前面 1.7 秒全在等两块 JS 下完。总传输一样，但整条链串起来了。
   *
   * 这里发起之后，land 和 MapView 分块**并行**下载，player 点开地图时数据已在手里。
   * 两个函数都是幂等的（`fetchLandGeojsonForRender` 与 `loadLandData` 都缓存 Promise，
   * 见 utils/landCheck），MapView 挂上时不会重复请求。
   *
   * 【代价】玩家如果在开场就退出，这 368KB 白下。判断：开场日志卡的按钮就是
   * 「翻开日志」→ 下一步就是地图，没有别的去处；而 MapView 分块本来就是同样处理。
   *
   * 【为什么 `loadLandData` 也要提前】地图内容挂载的条件是
   * `landDataReady || landDataFailed`（几何必须有结论，否则航线是横穿陆地的直线）。
   * 它要的是 sea-mask.bin（39KB）+ 港口航道，不提前就绪的话地图会白等。
   */
  void fetchLandGeojsonForRender().catch(() => { /* 失败由 MapView 自己报错重试 */ })
  void loadLandData().catch(() => { /* 掩码缺失时 MapView 会退回"不可用" */ })
}

function prefetchSurface(): void {
  /*
   * 只在生产构建里预取。
   * dev server 是按需编译的：这 13 个动态 import 会立刻触发几十个模块的编译请求，
   * 把主线程和 dev server 一起占住 —— e2e 在 dev 上跑，会变成"点开面板/帮助偶尔没反应"的假故障。
   * 而 dev 下拆包本来就没有收益（模块是分开请求的）。生产里 chunk 是切好的，预取才有意义。
   */
  if (!import.meta.env.PROD) return
  /*
   * 【第 27 轮：拆成两批，第二批晚 2.5 秒再排空闲】
   *
   * 4G 瀑布（生产包）显示：地图画出来（landSvg ~1.4s）后，whenMapDrawn 的空闲回调
   * 一到，11 个面板块 **1874→2491ms 连发 150KB**，正好压在岸上全景图（295KB，
   * 1649→2140 仍在路上）、地图片字体、纸纹贴图上面 —— 同一时间还有地图自己的
   * stage2/stage3 两次提交在跑。其中 `events`(35KB)+`EventCard`(30.8KB)+
   * `LogbookScreen`(16.6KB)+浮层/帮助这一组是"要打开才用"的，开局第一秒根本用不到。
   * 所以：
   *   ① 面板/岸上（HarborView、FleetPanel、PortDetail、TradePanel、ShipyardPanel）——
   *      海图上侧栏/底栏一点就开，仍在地图画完后的空闲里立刻取（原时机不变）；
   *   ② 航海志 / 出航计划 / 段决策 / 操舵 / 事件卡 / 帮助 —— 延后 2500ms 再排空闲回调，
   *      把 1.9~2.5s 的请求风暴让给首屏尾部资源；真有人抢先点开也不过多等这几十 KB。
   */
  const loadPanels = () => {
    void import('@/components/harbor/HarborView')
    void import('@/components/panels/FleetPanel')
    void import('@/components/panels/PortDetail')
    void import('@/components/panels/TradePanel')
    void import('@/components/panels/ShipyardPanel')
  }
  const loadLater = () => {
    void import('@/components/logbook/LogbookScreen')
    void import('@/components/map/VoyagePlanModal')
    void import('@/components/map/SegmentDecision')
    void import('@/components/map/HelmModal')
    void import('@/components/events/EventCard')
    void import('@/components/intro/HelpPanel')
  }
  const ric = (window as unknown as {
    requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number
  }).requestIdleCallback
  if (ric) ric(loadPanels, { timeout: 1200 })
  else window.setTimeout(loadPanels, 300)
  const later = () => {
    if (ric) ric(loadLater, { timeout: 2000 })
    else window.setTimeout(loadLater, 800)
  }
  window.setTimeout(later, 2500)
}
import { useDialogueStore } from '@/store/useDialogueStore'

/** 船上视角：独立 three 场景，必须懒加载（否则把 three 拖进主包） */
const DeckView = lazy(() => import('@/components/deck/DeckView'))

const totalAchievements = achievements.length

const panelButtons: { type: PanelType; icon: React.ReactNode; label: string; side: 'left' | 'right' }[] = [
  { type: 'fleet', icon: <Ship size={15} strokeWidth={1.5} />, label: '舰队', side: 'left' },
  { type: 'task', icon: <Flag size={15} strokeWidth={1.5} />, label: '任务', side: 'left' },
  { type: 'event', icon: <Scroll size={15} strokeWidth={1.5} />, label: '日志', side: 'left' },
  { type: 'achievement', icon: <Trophy size={15} strokeWidth={1.5} />, label: '成就', side: 'left' },
  { type: 'rival', icon: <Newspaper size={15} strokeWidth={1.5} />, label: '船长', side: 'left' },
  { type: 'port', icon: <Anchor size={15} strokeWidth={1.5} />, label: '港口', side: 'right' },
  { type: 'trade', icon: <Package size={15} strokeWidth={1.5} />, label: '贸易', side: 'right' },
  // 造船厂原来只能按键盘 8 打开，没有任何可见入口——功能存在但玩家发现不了。
  // 既然侧栏现在都带中文标签了，把它一并放进来。
  { type: 'shipyard', icon: <Hammer size={15} strokeWidth={1.5} />, label: '造船', side: 'right' },
]

const Z = {
  MAP: 0,
  WIND: 5,
  COMPASS: 10,
  /** 岸上视角：盖住地图与罗盘，但让侧栏 / 面板 / 底栏照常可点（见 HarborView 注释） */
  HARBOR: 12,
  SIDE_BUTTONS: 20,
  /** 常驻「下一站」指引：压过侧栏容器，但让位给打开的面板 */
  NEXT_HINT: 25,
  PANEL: 30,
  BOTTOM_BAR: 40,
  TIMELINE: 50,
  /**
   * 通知（成就 / 发现 / 行情）。
   *
   * 【为什么必须在 PANEL_FULL(66) 之上】这四块面板 2026-11-17 起是整屏的，
   * 而交易就在贸易面板里做 —— 成就也正好在那时解锁。实测（1440）：
   * 面板打开时通知整条被压在面板下面，elementFromPoint 命中的是面板遮罩，
   * 玩家做完第一笔交易永远看不到「初露锋芒」。通知是纯展示层
   * （容器 pointer-events-none），抬高只影响可见性，不影响点击。
   * 位置由 NotificationToast 自己挪到面板底部中央（见该文件）。
   */
  NOTIFICATION: 68,
  /** 航海志整屏：压过侧栏与底栏（它有自己的一整套页签与关闭），让位给事件卡 */
  LOGBOOK: 66,
  /**
   * 整屏操作面板（港口 / 贸易 / 造船 / 舰队）。
   *
   * 【为什么和航海志同级，而不是沿用 PANEL=30】
   * 它们原来是右侧 320~416px 的窄浮窗，压在海图角落，z 只要高过侧栏就够。
   * 2026-11-17 起改成整屏（理由见 components/ui/FullScreenPanel 的文件头）：
   * 侧栏五个按钮里四个进整屏、只剩它们在弹小窗，玩家读作"有些按钮只弹个窗"。
   * 整屏就必须压过侧栏与底栏 —— 和航海志同一个道理。
   * 两者互斥（一次只开一个），所以同档不会打架。
   */
  PANEL_FULL: 66,
  OVERLAY: 70,
  /**
   * 翻船屏（终局）。
   *
   * 【为什么单开一档，不复用 OVERLAY(70)】原来它用 70，而对白是 75、
   * 事件卡与出航计划是 80、操舵/段决策是 85 —— 全部压在它上面。
   * 实测（gameover-screen.mjs，390 宽）按钮中心命中的是 `dlg-float`
   * 那张对白立绘：终局屏明明"开着"，玩家的点击全被一张立绘吃掉了。
   * 终局是这一局最后一次交互，它必须盖住一切（只让位给开局 9999 / 教学 9999）。
   */
  GAMEOVER: 95,
}

/*
 * 左侧浮窗现在只剩「舰队」。
 * 任务 / 日志 / 成就 / 同代船长搬进了航海志整屏（`gameStore.RECORD_PANEL_TAB`），
 * 它们仍然有侧栏按钮，但点下去是把整屏打开，不是开这块浮窗。
 */
const LEFT_PANELS: readonly PanelType[] = ['fleet'] as const
const RIGHT_PANELS: readonly PanelType[] = ['port', 'trade', 'shipyard'] as const

export default function MainMap() {
  const gamePhase = useGameStore(s => s.gamePhase)
  const activePanel = useGameStore(s => s.activePanel)
  const setActivePanel = useGameStore(s => s.setActivePanel)
  const currentEvent = useGameStore(s => s.currentEvent)
  const resetGame = useGameStore(s => s.resetGame)
  const fleet = useGameStore(s => s.fleet)
  const tutorialStep = useGameStore(s => s.tutorialStep)
  const showHelp = useGameStore(s => s.showHelp)
  const setShowHelp = useGameStore(s => s.setShowHelp)
  const claimedVictories = useGameStore(s => s.claimedVictories)
  const continueAsVisitor = useGameStore(s => s.continueAsVisitor)
  /** 侧栏「日志」的小圆点：这趟带回的新页还没翻过 */
  const unreadLogbook = useGameStore(s => s.logbook.filter(e => !e.read).length)
  const discoveredPorts = useGameStore(s => s.discoveredPorts)
  const completedTasks = useGameStore(s => s.completedTasks)
  const stats = useGameStore(s => s.stats)
  const earnedAchievements = useGameStore(s => s.achievements)
  const rivals = useGameStore(s => s.rivals)
  const factionRep = useGameStore(s => s.factionRep)
  const notoriety = useGameStore(s => s.notoriety)
  const crewRoster = useGameStore(s => s.crewRoster)
  const captainTitle = currentTitle(notoriety)

  /**
   * 移动端布局：侧栏变底部标签栏、面板变底部抽屉。
   *
   * 这是**结构**上的切换，不是样式——所以必须用 JS 判断，
   * 不能靠 Tailwind 的 md: 断点把侧栏"藏起来"（那样面板容器还留在原地）。
   */
  const isMobile = useIsMobile()

  // 全键盘控制：1-8 面板 / Space 暂停 / H 操舵 / Esc 关闭 / ? 帮助 / 剧情致辞
  useKeyboardControls()

  // 剧情线触发点①：开局致辞。initGame 会清空 dialogueSeen，故每开新局必播一次；
  // 开局 4 屏期间把地图/面板的 chunk 取回来（见文件上方的 prefetchSurface）
  useEffect(() => {
    /*
     * 【为什么不是"首帧之后"就预取】实测（slow4g 限速）：首帧之后 rIC 立刻触发，
     * 13 个块约 150KB 一起发出去，而此时真正挡在地图前面的是 `land.geojson`（368KB）——
     * 预取在和地图数据抢同一条 400KB/s 的管子，等于让玩家多等 0.4 秒才看见地图。
     *
     * 现在等**陆地真的画出来**再预取：那时玩家已经能看、能点，才算真空闲。
     * 判据只有一份（`utils/mapReady.whenMapDrawn`），下面那段"到港预取航段"用的是同一个。
     */
    return whenMapDrawn(() => {
      const ric = (window as unknown as {
        requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number
      }).requestIdleCallback
      if (ric) ric(() => prefetchSurface(), { timeout: 2000 })
      else window.setTimeout(prefetchSurface, 300)
    })
  }, [])

  /**
   * 靠岸之后、空闲的时候，把「这一港的委托」要用的航段几何先算出来。
   *
   * 【要解决什么 —— 2026-12-08 实测，生产构建 1440×900、CPU ×1】
   *   点开港口面板（塞维利亚，3 条可接委托）  shell 391ms   longtask 305ms
   *   点开港口面板（里斯本，1 条可接委托）    shell 113ms   longtask 112ms
   *   同一屏第二次打开（几何已缓存）          shell  47ms   longtask 0
   * 冷/热差 344ms，而两次渲染的 DOM 一模一样。CDP 调用树把这段指到一个地方：
   * `we`(React flush) → … → `TaskLines` 的 useMemo 回调 → 312ms，
   * 里面正是 `routeFacts → getRouteGeometry → A*`（单条实测 ~100ms）。
   * 所以不是"渲染贵"，是 **A\* 跑在玩家点击那一下的主线程上**。
   *
   * 这里不改任何数字：同一个 `getRouteGeometry`、同一份 `geomCache`，
   * 只把时机从"点开时才算"挪到"靠岸后空闲时算"，一次一条。
   * 详见 utils/routePrefetch 的文件头（那里记着反向实验：先把横幅大图 decode 完再冷开，仍是 391ms）。
   *
   * 【为什么必须等 `landDataReady`】掩码没到位时 `buildRouteGeometry` 会退化成
   * 穿陆的直线，而掩码到位那一刻 `invalidateRouteGeometryCache()` 会把整张表清掉 ——
   * 提前算等于白算，还让缓存里短暂躺着一条错线。
   *
   * 【为什么还要再等"地图画出来"】`landDataReady` 只是一句"掩码到位"，
   * 那一刻 MapView 才刚挂载、陆地还没进 DOM。而一条航段要占主线程 ~100ms（A*），
   * 压在首帧上就是"玩家多等一截才看见地图"，换来的只是"面板以后快一点"。
   * 所以排到 `whenMapDrawn` 之后 —— 与上面那段 chunk 预取用**同一个**判据
   * （同一件事不该有两种"可以开始干活了"的定义）。
   *
   * 【为什么依赖里有天数】"能接哪些"要过 `minDay`（塞维利亚那三条是第 1/10/25 天）。
   * 在港里休整到第 10 天时，第二条单才浮出来 —— 若只在"换港"时才预取，
   * 那一条要等玩家点开面板才现算。而算这一次几乎不要钱：过滤 23 条 + 每条查一次缓存。
   * 真的漏了也只是"这一条没提前算"，面板照样现算 —— 预取是提前付的钱，不是新链路。
   */
  const landDataReady = useMapStore(s => s.landDataReady)
  const dockedPortId = fleet.currentPortId
  const dockedDay = fleet.day
  /*
   * 货舱里"有哪几件"才是卖页比价表的输入 —— **件数不影响任何一格**：
   * 候选按"每件差价 ÷ 直线海里"粗排，天数与价格都是单位量的。
   * 所以依赖用排好序的 id 串而不是 `fleet.cargo` 的引用：否则每买 1 件
   * 都要重排一次预取队列，玩家在港里连点 +10 时后台会一直有事做。
   */
  const cargoGoodKey = fleet.cargo
    .filter(c => c.quantity > 0)
    .map(c => c.goodId)
    .sort((a, b) => a - b)
    .join(',')
  useEffect(() => {
    if (!landDataReady || dockedPortId == null) return
    const here = ports.find(p => p.id === dockedPortId)
    if (!here) return
    const st = useGameStore.getState()
    const legs: LegPair[] = []
    for (const t of portAvailableTasks({
      portId: dockedPortId,
      activeTasks: st.activeTasks,
      completedTasks: st.completedTasks,
      day: st.fleet.day,
    })) {
      const to = t.targetPortId == null ? undefined : ports.find(p => p.id === t.targetPortId)
      if (!to) continue
      legs.push({
        from: [here.latitude, here.longitude],
        to: [to.latitude, to.longitude],
      })
    }
    /*
     * 贸易页切到「出售」时那张比价表要现算的几条航段，一并在这里提前付。
     *
     * 【实测】2026-12-09，生产构建 1440×900、CPU ×1：
     *   「购买 → 出售」首次  shell 168ms  长任务 1×167ms
     *   同一个动作再切一次    shell   1ms  长任务 0
     * 剖析窗口里 A* 未命中 4 条合计 133ms —— 占那 167ms 的 79.6%，
     * 所以卡的不是渲染，是"切到卖页那一下现算 4 条跨洋航路"（加的斯→蒙巴萨 64ms 等）。
     *
     * 航段几何只由 (from, to) 决定，与价格/件数/天数无关 → 提前算不改任何数字，
     * 只是把同一份 geomCache 先填上。候选口径由 `saleLeadLegs` 出，
     * 与表上真正用的那三个港是同一份粗排（见 useGameStore 里那条"只有这一份"）。
     */
    const cargoIds = cargoGoodKey ? cargoGoodKey.split(',').map(Number) : []
    if (cargoIds.length > 0) legs.push(...saleLeadLegs(st, cargoIds))
    if (legs.length === 0) return
    return whenMapDrawn(() => prefetchLegGeometry(legs))
  }, [landDataReady, dockedPortId, dockedDay, cargoGoodKey])

  /*
   * 靠岸之后（地图已画出来、空闲时）把这一港的岸上整屏底图先取回来。
   *
   * 【补的是哪条路】此前全景图只有 PortDetail 的 useEffect 在取 ——
   * 从「靠岸邀请」条或侧栏/底栏常驻的海图↔岸上开关进岸上，都不经过港口面板，
   * 图要等 HarborView 挂上那一刻才开始下（250~390KB，4G 上半秒以上），
   * 屏幕只剩氛围渐变底。全景图是 HarborView 的入场底图，靠岸就该先取。
   *
   * 【为什么等 whenMapDrawn + 空闲】与 chunk 预取、航段预取同一条判据与同一档时机：
   * 开局停在港里时不能抢 land.geojson / 首屏的带宽；靠岸那一刻地图早已画完，
   * whenMapDrawn 立刻放行，再排一个空闲回调，不压玩家当下的操作。
   *
   * 【第 28 轮实验后回退】试过再往后挪（等 window load / 地图画完后 +600ms / +1200ms）：
   * 4G 上 borders.pack 下载确实短了 ~55ms（239→186ms）、面板早 ~25~70ms 到，
   * 但全景图就绪从 landSvg+0.7s 拖到 +1.0~1.6s —— 代价大于收益，回到原时机。
   */
  useEffect(() => {
    if (dockedPortId == null || fleet.isSailing) return
    return whenMapDrawn(() => {
      const ric = (window as unknown as {
        requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number
      }).requestIdleCallback
      const go = () => prefetchHarborBackdrop(dockedPortId)
      if (ric) ric(go, { timeout: 2000 })
      else window.setTimeout(go, 300)
    })
  }, [dockedPortId, fleet.isSailing])

  // 刷新页面时 dialogueSeen 已存档，不重播。后续触发点（rival 遭遇等）照此模式加。
  //
  // 【顺序：致辞在前，教学在后】原先是"教学进行中不弹，等教学结束再开场致辞"，
  // 实际效果是玩家先被 10 步教学教完，刚点「开始冒险」想做第一个决定，一段
  // 老领航员对白才压上来把侧栏全盖住——实测这时候连点两次「贸易」都命中在那层
  // `bg-black/45` 上（`elementFromPoint` 返回 DIV，`activePanel` 一直是 null）。
  // 叙事顺序也拧着：教学第一句本来就是"欢迎来到大航海时代"，等于先说结论再说开场白。
  // 现在反过来：致辞先播，教学等它播完（见下方 TutorialOverlay 的渲染条件）。
  const dialogueSeen = useGameStore(s => s.dialogueSeen)
  const dialogueOpen = useDialogueStore(s => s.scriptId !== null)
  const tutorialActive = gamePhase === 'playing' && tutorialStep >= 0 && tutorialStep < TUTORIAL_STEP_COUNT
  useEffect(() => {
    if (gamePhase === 'playing' && !dialogueSeen.includes(OPENING_SCRIPT_ID)) {
      useDialogueStore.getState().open(OPENING_SCRIPT_ID)
    }
  }, [gamePhase, dialogueSeen])

  // 视野中心所处的行星风带（罗盘风向标 + 风向粒子的风向来源）
  const mapCenter = useMapStore((s) => s.center)
  // 风向以真实天气状态为准（天气按海域生成、持续 1-3 天；初始回退到纬度风带）
  /*
   * 【只订阅三个原始值，不订阅整个 `weather` 对象（2026-12-18）】
   * `advanceWeather` 每天都换出一个新对象；订阅对象会让 MainMap 在**天没变**
   * 的每一天也整树重渲染（连带 Compass/粒子/底栏……）。拆成三个 Object.is
   * 可比的原始值后，只有真正变了的那一项才触发，与 `pickDialogue` 依赖的
   * `weather.kind` 同一口径。
   */
  const weatherKind = useGameStore(s => s.weather.kind)
  const weatherWindDir = useGameStore(s => s.weather.windDir)
  const weatherWindSpeed = useGameStore(s => s.weather.windSpeed)
  /*
   * 航海志是否打开。**必须和 activePanel 一起判**：项目里有两套「整屏浮层」开关
   * （四块操作面板用 activePanel，册子用 mapStore.recordsOpen）。彩蛋对白层是
   * z-75 的全屏遮罩 —— 只判 activePanel 时，玩家正翻着册子，对白会盖在册子上，
   * 而 Esc 只关最上面那层，退两次才回到海图。
   */
  const recordsOpen = useMapStore(s => s.recordsOpen)

  /*
   * 剧情线触发点②：彩蛋对白（14 个角色，见 utils/dialogueTriggers 的规则表）。
   *
   * 【为什么统一走 pickDialogue，而不是给每个条件各写一个 useEffect】
   * 分散写会出两个必然的 bug：一是同一帧里两条条件同时成立、两个 open 抢着
   * 设 scriptId（后一个覆盖前一个，玩家只看到一段）；二是没有任何地方能回答
   * "现在到底该不该弹"。规则表 + 一个入口，条件和优先级都只在一个地方。
   *
   * 【三条护栏，全都来自踩过的坑】
   * · 教学进行中不弹：教学是全屏遮罩，对白压在底下既看不全也推进不了；
   * · 已经有对白开着就不弹：否则会顶掉玩家正在读的那一段；
   * · 额度（day >= 2+2×(已看-1)）：防止"水少+士气低+船破+到港"四连弹。
   */
  const flagship = fleet.ships.find(sh => sh.id === fleet.flagshipId)
  const flagshipDurability = flagship?.durability ?? 100
  /** 旗舰编制上限：船员招满时会有"吊床都得轮着睡"那段彩蛋 */
  const flagshipMaxCrew = flagship?.maxCrew ?? 0
  const portHasShipyard = fleet.currentPortId !== null
    && (ports.find(p => p.id === fleet.currentPortId)?.services.includes('shipyard') ?? false)
  useEffect(() => {
    if (gamePhase !== 'playing' || tutorialActive) return
    if (useDialogueStore.getState().scriptId) return
    /**
     * 玩家正在看面板 / 帮助时**不弹**。
     *
     * 【为什么加这一条】对白层是 `fixed inset-0` + z-index 75 的全屏遮罩，
     * 它一出现就会把面板、侧栏、底栏的点击全部吃掉。而这个 effect 的依赖里
     * 有 gold / morale / water / durability / currentPortId —— 玩家在港口面板里
     * 点「休整」改变士气，effect 立刻重跑、条件成立、遮罩升起，
     * 于是面板看起来"点了没反应"（其实是被遮住了）。
     *
     * 面板开着说明玩家正在做事，这时候不该被打断。关掉面板后 effect 会重跑，
     * 该弹的自然还会弹，只是挪到了玩家手空的时候。
     */
    if (activePanel || showHelp || recordsOpen) return
    const id = pickDialogue({
      day: fleet.day,
      gold: fleet.gold,
      fame: fleet.fame,
      morale: fleet.morale,
      water: fleet.water,
      durability: flagshipDurability,
      currentPortId: fleet.currentPortId,
      portHasShipyard,
      discoveredCount: discoveredPorts.length,
      weatherKind,
      isSailing: fleet.isSailing,
      crewCount: crewRoster.length,
      crewMax: flagshipMaxCrew,
      completedTasks: completedTasks.length,
      /*
       * 日照只为"夜航"那一条彩蛋服务。
       * 【为什么这里也调 skyAt】它只按"时刻 + 航程增量"算，不持有进度状态以外
       * 任何东西；2D 的 rAF 与 3D 的帧循环也在调，三处拿同一个公式，
       * 所以不会出现"触发时机上的天色和画面上的天色不一致"。
       */
      lit: skyAt(performance.now(), useGameStore.getState().routeProgress ?? 0).lit,
      wellStocked: fleet.food >= 80 && fleet.water >= 80,
      seen: dialogueSeen,
    })
    if (id) useDialogueStore.getState().open(id)
  }, [
    gamePhase, tutorialActive, dialogueSeen,
    fleet.day, fleet.gold, fleet.fame, fleet.morale, fleet.water, fleet.currentPortId,
    flagshipDurability, portHasShipyard, discoveredPorts.length, weatherKind,
    fleet.isSailing, crewRoster.length, completedTasks.length, fleet.food,
    flagshipMaxCrew,
    // 面板/帮助/册子一关，effect 重跑，把刚才让掉的彩蛋补上
    activePanel, showHelp, recordsOpen,
  ])

  const viewMode = useMapStore(s => s.viewMode)
  const setViewMode = useMapStore(s => s.setViewMode)
  const deckView = useMapStore(s => s.deckView)
  const setDeckView = useMapStore(s => s.setDeckView)

  /*
   * 船一离港（或当前港被清空）就自动回海图。
   * 岸上是「人走到了码头上」的视角，船开走后还留在岸上等于视角撒谎；
   * 也顺手保证出航时玩家立刻看见航线，不用先手动退一层。
   * 放在 UI 层而不是 store：viewMode 是会话状态，不该污染游戏状态机。
   */
  useEffect(() => {
    if (viewMode === 'harbor' && (fleet.isSailing || fleet.currentPortId == null)) {
      setViewMode('chart')
    }
  }, [viewMode, fleet.isSailing, fleet.currentPortId, setViewMode])

  /*
   * V 键开「船上」视角。
   *
   * 【为什么搬到这里】这个快捷键原来写在 DeckView 里 —— 那时 DeckView 常驻挂载，
   * 副作用里挂监听没问题。现在 DeckView 只在打开时才 import，它的监听自然也不存在，
   * 所以开场（还没上过船）按 V 会没反应。入口在哪、谁负责它的快捷键，应该在同一层。
   * 关闭仍由 DeckView 自己处理（Esc / 再按 V），因为只有它在打开时才知道当前状态。
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.key !== 'v' && e.key !== 'V') return
      const st = useMapStore.getState()
      if (st.viewMode === 'harbor') return
      /*
       * 【面板打开时不接地图级快捷键】
       * 原来这里只看"是不是在岸上"。于是开着港口面板按 V，会直接把甲板
       * 盖在面板上面（两块整屏层层叠），而 Esc 只关最上面那层 ——
       * 玩家退两次才回到海图，中间还闪过一个他没打算去的甲板。
       *
       * 快捷键的优先级应该和 Esc 一致：**有模态层在，地图就不接命令**。
       * 这一条同样适用于 H（操舵）与 A（上岸），它们在 useKeyboardControls
       * 里已经有 activePanel 判断，只有这个 V 是单独挂的 window 监听漏了。
       */
      if (useGameStore.getState().activePanel !== null || useGameStore.getState().showHelp) return
      if (useMapStore.getState().recordsOpen) return
      st.setDeckView(!st.deckView)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  /*
   * 第二空间的常驻开关。
   *
   * 上一轮「岸上」只在港口面板里有一个入口，加上到港 9 秒就收的邀请，
   * 玩家完全可能整局都没发现还有另一个景别 —— 那"第二个空间"等于没做。
   * 现在桌面右侧栏、移动底栏各放一个**一直都在**的切换按钮，
   * 与 A 键、Esc 退层、出航自动回海图共用同一套判定。
   *
   * 航行中不隐藏按钮：隐藏会让玩家以为功能时有时无；改成明确的禁用态 +
   * title 说明「靠岸后才能上岸」，是可预期的灰，不是"点了没反应"。
   */
  const canAshore = !fleet.isSailing && fleet.currentPortId != null
  /*
   * 航海志是**整屏界面**：它占满一屏、有自己的页签与关闭按钮。
   * 所以主屏那套浮层（罗盘、下一站、掮客卡、操舵、侧栏、底栏、空间入口）
   * 在航海志开着时一律不挂 —— 否则"整屏"就只是"盖了一层"，
   * 边角还露着地图上的按钮（实测「船上」入口是 z-900，会浮在资料页头顶）。
   *
   * 判据用 `recordsOpen` 而不是 viewMode：航海志是**浮层**，不是空间 ——
   * 它在岸上也开着（岸上是整屏、自带服务按钮，不需要让位，反正被盖住），
   * 在海图/甲板上要让开。岸上那份 chart UI 本来就由 viewMode 排除了。
   */
  /*
   * 帮助也是整屏浮层（第三个开关 `showHelp`）。它一直没被算进来：地图那套浮层
   * 在帮助打开时**仍然挂着**，只是被盖在下面 —— 实测 320 用 elementsFromPoint
   * 四个点全部命中帮助面板，所以肉眼看不出来。但这是一颗定时炸弹：任何地图侧
   * 按钮把 z 提到 66 以上（历史上「船上」入口就是 z-900），就会从手册上冒出来。
   * 册子早就是这么做的（`recordsOpen` 一并排除），帮助跟它对齐。
   */
  const chartUiVisible = viewMode !== 'harbor' && !recordsOpen && !showHelp

  const viewLabel = viewMode === 'harbor' ? '回海图' : '上岸走走'
  const toggleViewMode = () => {
    if (viewMode === 'harbor') { setViewMode('chart'); return }
    if (!canAshore) return
    setViewMode('harbor')
  }

  const windBearing = weatherWindDir || prevailingWindBearing(mapCenter[0])
  const windSpeed = weatherWindSpeed
  /*
   * 风痕层只在"玩家真看得见海图"的相位里挂载。
   * 开局（gamePhase='start'）整屏被 IntroScreen（z 9999、95% 不透明底）盖住 ——
   * 风痕一条都看不见，但整屏 canvas 照样分配、rAF 照样以 30fps 跑。
   * 结算/退休那两块整屏（胜利/失败底图）同理。
   */
  const windLayerOn = gamePhase !== 'start' && gamePhase !== 'gameover' && gamePhase !== 'retired'

  // 同代船长最终座次（按金币，声望决胜）
  const finalRanking = [
    { name: '你', gold: fleet.gold, fame: fleet.fame, ports: discoveredPorts.length, isPlayer: true },
    ...rivals.map(r => ({ name: r.name, gold: r.gold, fame: r.fame, ports: r.portsFound, isPlayer: false })),
  ].sort((a, b) => b.gold - a.gold || b.fame - a.fame)

  /*
   * 侧栏按钮 = 面板开关。但「记录类」（任务/日志/成就/同代船长）没有侧板版本 ——
   * 它们进**航海志**整屏，路由表在 gameStore.RECORD_PANEL_TAB（唯一来源）。
   * 这里只负责"同一个按钮再点一次就退出"，因为整屏界面没有"点别处关闭"的手感。
   */
  const togglePanel = (panel: PanelType) => {
    if (showHelp) setShowHelp(false)
    /*
     * 记录类四个按钮只是**入口**：册子一开，侧栏整列就不在 DOM 里了，
     * 所以"再点一次关掉"根本点不到 —— 关闭只走册子自己的「回海图」与 Esc。
     * （别为它留一条永远走不到的 toggle 分支：那会让人以为侧栏还在。）
     */
    if (isRecordPanel(panel)) { setActivePanel(panel); return }
    setActivePanel(activePanel === panel ? null : panel)
  }

  /*
   * 【移动端底部抽屉已经删除】
   * 它曾经是手机上面板的统一形态（遮罩 + 从下升起 + 把手）。
   * 2026-11-17 四块操作面板、然后帮助面板，全部改成整屏 ——
   * 抽屉在桌面上一次也不会被用到，留着就是一段没人走的分支：
   * 里面的 `max-h-[82dvh]`、把手条、遮罩关闭都要跟着改，
   * 而它们已经不在任何玩家的路径上。整屏面板自己会滚、自己有「回海图」按钮，
   * 手机上靠 Esc 不行，但关闭按钮就在顶栏右上角（44px 命中区）。
   */

  const activeLeftPanel = activePanel && LEFT_PANELS.includes(activePanel) ? activePanel : null
  const activeRightPanel = activePanel && RIGHT_PANELS.includes(activePanel) ? activePanel : null

  return (
    <div className="h-screen w-screen overflow-hidden bg-ocean-900">

      {/*
        地图层不卸载：Leaflet / three.js 实例重建要几百毫秒，还会丢掉相机位置。
        上岸时把它「推远压暗」当背景，关掉命中测试即可；切回来零重建。
        transform/filter 与岸上层的淡入共用 motion.ts 的同一档时长。
      */}
      <div
        className="absolute inset-0"
        style={{
          zIndex: Z.MAP,
          transform: viewMode === 'harbor' ? 'scale(0.94)' : undefined,
          filter: viewMode === 'harbor' ? 'brightness(0.55) saturate(0.75)' : undefined,
          transition: prefersReducedMotion()
            ? undefined
            : `transform ${DURATION.grand}ms ${EASE_STANDARD}, filter ${DURATION.grand}ms ${EASE_STANDARD}`,
          pointerEvents: viewMode === 'harbor' ? 'none' : undefined,
        }}
        aria-hidden={viewMode === 'harbor'}
        data-testid="chart-layer"
      >
        <Suspense fallback={null}>
          <MapView />
        </Suspense>
        <SailingController />
        <WeatherFx />
        {/* 海上异闻：只画剪影与一行字，不接收任何点击（pointer-events-none） */}
        <SeaOmen />
      </div>

      {/*
        【为什么不再无条件挂载】DeckView 自带「船上」入口按钮，所以原来一直挂在树上 ——
        代价是它的 chunk（63KB gz）+ **three（187KB gz）** + post（13KB）在每次冷启动
        都要下载，哪怕玩家从不上船。慢速 4G 实测（test/e2e/probe-cold-start.mjs --net=slow4g）：
        这批请求在 @1934ms 发出，把地图数据（land.geojson 368KB @3000ms）挤到后面，
        冷启动 7343ms 里有约 0.7 秒是白等这三个视角。
        现在入口按钮搬到本文件，**点下去才 import**。
      */}
      {deckView && (
        <Suspense fallback={null}>
          <DeckView />
        </Suspense>
      )}

      {!deckView && chartUiVisible && (
        /*
         * 「船上」入口。原来这个按钮在 DeckView 内部（它未打开时返回按钮）——
         * 那等于"为了一个按钮把三个视角的代码都下载下来"。搬到这里之后
         * DeckView 只在点下去时才 import。testid 保持不变，e2e 照旧按它找。
         */
        <button
          type="button"
          onClick={() => setDeckView(true)}
          data-testid="deck-view-toggle"
          title="船上视角（V）：贴着海面看自己的船"
          /*
           * 【为什么 z 是 SIDE_BUTTONS(20) 而不是 900】
           * 这个按钮与 3D 切换是并排的两个"地图动作"，容易顺手写成 z-[900]。
           * 但它在 chart-layer 之外，z-900 会直接参与根层叠 —— 于是它压住了
           * 面板(30)右上角的关闭按钮。实测（panel-clickable 巡检）：
           * 港口/贸易/造船厂三个面板的关闭按钮中心都被它命中，
           * 玩家点叉会切到甲板。地图动作只要压过地图(0)与侧栏(20)即可；
           * 它也不与顶栏(48, top-0)重叠（本按钮在 top-56）。
           */
          className="absolute right-[7.4rem] top-14 flex items-center gap-1.5 rounded border
                     border-[#8b6f3e]/70 bg-[#1b1408]/95 px-3 py-2.5 text-xs font-serif text-[#e8d4a8]
                     shadow-[0_2px_8px_rgba(0,0,0,0.55)] transition-colors
                     hover:bg-[#2a1f0c] active:scale-95"
          style={{ zIndex: Z.SIDE_BUTTONS }}
        >
          <Anchor size={14} aria-hidden="true" />
          船上
        </button>
      )}

      {/* 航海志整屏：压过侧栏与底栏，自带页签与关闭 */}
      {recordsOpen && (
        <div className="absolute inset-0" style={{ zIndex: Z.LOGBOOK }}>
          <Suspense fallback={null}>
            <LogbookScreen />
          </Suspense>
        </div>
      )}

      {viewMode === 'harbor' && (
        <div
          className="absolute inset-0 overflow-hidden"
          /*
           * 【2026-12-07：容器自己铺氛围底，不再是一层纯色】
           *
           * 这一层到 `HarborView` 挂载上屏之间有一个真实空窗。实测两路：
           * · 长度（harbor-enter-frames.mjs，机制层计时）：挂载 61~199ms；
           * · 内容（transition-frames.mjs，CDP 连拍）：空窗里只有 `#140d06` 一层，
           *   L=16.1 / sd=7.3，就是一块死黑纯色，之后才 26.3→38.8→78.2 爬上来。
           * 图本身不是瓶颈（同一时刻 img 已经 decoded），等的是组件挂载。
           * 注意连拍会抢主线程、把挂载拖长，所以帧数不能当时长读；sd 是像素量，不受影响。
           *
           * 所以把岸上那条**渐变氛围底**铺在这里（与 HarborView 用同一个常量），
           * 空窗里看到的是"黄昏的岸"而不是"空壳"。命中测试照旧由岸上层接管。
           */
          style={{ zIndex: Z.HARBOR, backgroundColor: '#140d06', background: HARBOR_FALLBACK_BG }}
        >
          <Suspense fallback={null}>
            <HarborView />
          </Suspense>
        </div>
      )}

      {/*
        罗盘 + 天候徽章（左上角）。

        【移动端为什么要缩小罗盘】
        桌面端罗盘 96px、徽章排在罗盘正下方（top-14 + 96 ≈ 152px，徽章 156px）。
        手机竖屏照搬的话，徽章会直接压在罗盘盘面上（实测截图证实），
        指针和方位字母全被盖住。所以移动端把罗盘缩到 64px，
        徽章再排到 114px —— 关系和桌面端一致（徽章永远在罗盘下方），只是整体更紧凑。
      */}
      {/*
        岸上不挂罗盘与天候徽章。

        【为什么】岸上是整屏不透明层（harbor-view），左上角被完全盖住 ——
        elementFromPoint(60,65) 命中的是 harbor-view 本身，玩家一个字也看不到。
        但它们仍在 DOM 里：Compass 有一个常驻 requestAnimationFrame 在转指针、
        玫瑰图还占一张解码，天候徽章的定时预报也在跑。全屏看不见还白烧一帧一帧。
        顺带，对比度审计此前正是在这里报出两条 1.09:1 的假红
        （它只看 rect 与 opacity，不看遮挡）。
      */}
      {chartUiVisible && (
        <>
          <div
            /* 移动端原本是 top-11(44px)，而顶栏 h-12 是 48px —— 罗盘顶部被顶栏压住
               4px，加上 drop-shadow 看起来像被切掉一角。桌面一直是 top-14(56px)，
               移动端没跟着改。现在两端统一，留 8px 间隙。 */
            className={isMobile ? 'absolute top-14 left-2' : 'absolute top-14 left-3'}
            style={{ zIndex: Z.COMPASS }}
          >
            <Compass windBearing={windBearing} size={isMobile ? 'w-16 h-16' : 'w-24 h-24'} />
          </div>

          {/* 天候徽章：当前天气 + 风速 + 航速影响，点击展开三日预报 */}
          <div
            /*
              【桌面：徽章挪到「航路条」正下方，不再挂在罗盘底下】
              原来是三件东西摆成一个 L：罗盘(12~108) 与徽章(12~191) 在左列，
              航路条(120~469) 在右列。于是 x∈[120,469] / y∈[101,156] 是一块
              55px 高的**空洞** —— 这块空白两边没有边界，读作"这里少了个东西"。
              现在徽章归到右列（120, 107）：左列只有罗盘、右列两条读数，
              两列底边几乎齐平（152 vs 145），左上角从 L 变成一个整齐的两列块。
              移动端不变（那里没有右列的航路条，徽章仍在罗盘正下方 4px，
              见 mobile-layout 的重叠断言）。
            */
            className={isMobile ? 'absolute top-[7.75rem] left-2' : 'absolute top-[6.7rem] left-[7.5rem]'}
            style={{ zIndex: Z.COMPASS }}
          >
            <WeatherBadge />
          </div>
        </>
      )}

      {/*
        常驻「下一站」。

        【为什么放在罗盘右边这块空地】实测这一带 x∈[120,460] / y∈[56,100] 是空的：
        罗盘在 x12~108、天候徽章从 y156 起、两列侧栏按钮垂直居中在 y300+、
        靠岸邀请条居中在 x560~880、通知在桌面右上。放在这里不新增遮罩、
        不挤顶栏时间轴，也不需要再动任何一处的定位。

        【为什么移动端走另一套结构】390px 屏没有这块空地，顶部还压着通知通栏。
        stack 分支并入底部 fixed 容器（见下），按文档流往上叠，不写死 bottom。
      */}
      {!isMobile && chartUiVisible && (
        <div className="absolute left-[7.5rem] top-14" style={{ zIndex: Z.NEXT_HINT }}>
          <VoyageNextHint />
        </div>
      )}

      {/* 风向氛围层：粒子随风带漂移，让"风"被看见（不拦截点击）
          【第 28 轮：开局遮罩期间不挂载】见 `windLayerOn`：
          整屏位图 + 30fps 循环只留给玩家看得见海图的相位。 */}
      {windLayerOn && (
        <div className="absolute inset-0 pointer-events-none" style={{ zIndex: Z.WIND }}>
          <WindParticles windBearing={windBearing} windSpeed={windSpeed} />
        </div>
      )}

      {/*
        侧栏按钮（桌面）：图标 + 常驻可见的中文标签。

        【为什么必须有文字】
        原来只有 lucide 图标，中文名藏在 title 里——那是"鼠标悬停才出现"的
        提示。玩家第一眼看到的是一列无名的符号，得一个个悬停试过去才知道
        哪个是港口、哪个是贸易。而触屏/手写板根本没有 hover。

        标签横向排（图标在左、文字在右，左侧栏反之），整列看起来像船上的
        仪表盘开关条，而不是一排猜谜图标。文字用 font-serif 与全局基调一致。

        【移动端不用这两列】
        竖排在 360-430px 宽的屏上会把地图挤没。移动端走底部标签栏
        （见下方 MobileTabBar）。
      */}
      {!isMobile && chartUiVisible && (
        <>
        {/* pointer-events-none：这两列容器是 top-60/bottom-52 的整条矩形，按钮却是
            垂直居中排布的，两侧留出大片透明区域。容器默认拦截点击，会把落在
            这片"空白"里的别的控件（比如地图右上角的 3D 切换）挡掉。
            容器只负责布局，点击交给按钮自己。（记忆里那条"浮层必须
            pointer-events-none"的同一条原则。） */}
        <div
          className="absolute left-0 flex flex-col justify-center gap-1.5 px-3 pointer-events-none"
          style={{ zIndex: Z.SIDE_BUTTONS, top: '60px', bottom: '52px' }}
        >
          {panelButtons.filter(b => b.side === 'left').map(btn => (
            <button
              key={btn.type}
              onClick={() => togglePanel(btn.type)}
              data-tut={btn.type}
              /*
               * 【定宽 + 居中，不许让文字撑宽】原来是 pl-2.5 pr-3 + 内容自适应：
               * 左侧「舰队/任务/日志/成就/船长」五个两个字的按钮约 74px 宽，
               * 右侧「上岸走走/港口/贸易/造船/帮助」里有一个四个字的约 102px ——
               * 两组各自贴边、各自的左边界随机，整列读起来像没对齐的标签。
               * 6.5rem(=104px) 是"上岸走走 + 图标 + 内边距"刚好放得下的宽度，
               * 所有按钮统一到它，两侧就各自有一条整齐的内外边界。
               */
              className={`side-plate pointer-events-auto w-[6.5rem] justify-center flex items-center gap-2 py-2.5 rounded-sm ${
                activePanel === btn.type ? 'side-plate--active' : ''
              }`}
              title={btn.label}
              aria-label={btn.label}
              aria-pressed={activePanel === btn.type}
            >
              <span className="shrink-0 flex items-center justify-center w-5">{btn.icon}</span>
              <span className="font-serif text-sm whitespace-nowrap leading-none">{btn.label}</span>
              {btn.type === 'event' && unreadLogbook > 0 && (
                <span
                  className="w-2 h-2 rounded-full bg-gold-300 shrink-0"
                  aria-label={`${unreadLogbook} 页新见闻`}
                  data-testid="logbook-unread-dot"
                />
              )}
            </button>
          ))}
        </div>

        <div
          className="absolute right-0 flex flex-col justify-center gap-1.5 px-3 pointer-events-none"
          style={{ zIndex: Z.SIDE_BUTTONS, top: '60px', bottom: '52px' }}
        >
          {/* 空间切换不是「第九个面板」：金边更亮、带一道分隔，和下面三块
              面板入口分开。位置固定在最上面，两个空间一眼可辨。 */}
          {/*
            这个按钮只出现在海图（chartUiVisible 已排除 harbor / log）——
            岸上回海图的入口在 HarborView 自己的「回海图 · 准备出航」上，
            资料页有自己的关闭按钮。所以下面不再判 viewMode。
          */}
          <button
            onClick={() => toggleViewMode()}
            disabled={!canAshore}
            data-testid="view-mode-switch"
            aria-label={viewLabel}
            title={!canAshore ? '还在海上，靠岸后才能上岸' : '上岸走走（A）'}
            /*
             * 【为什么不再是半透明深蓝】原来是 `bg-ocean-900/55`：
             * 0.55 的底，海图上的地名（实测「地中海」）**从按钮底下透出来**，
             * 一块按钮上压着半个地名 —— 这比"材质跟旁边不一样"难看得多。
             * 项目自己的判据是"浮层 alpha ≥0.85"，这个按钮是全站唯一越线的。
             * 现在换成同一块铜牌（.side-plate），另用 .side-plate--space
             * 换成一节冷色：它换的是**空间**、不是开面板，要能一眼分开，
             * 但材质（铆钉 + 顶棱受光 + 底棱背光）必须和下面四块一致。
             */
            className={`side-plate side-plate--space pointer-events-auto w-[6.5rem] justify-center flex items-center gap-2 py-2.5 rounded-sm
              font-serif text-sm whitespace-nowrap leading-none press
              disabled:opacity-40 disabled:cursor-not-allowed`}
          >
            <span>{viewLabel}</span>
            <span className="shrink-0 flex items-center justify-center w-5">
              <Anchor size={15} strokeWidth={1.5} />
            </span>
          </button>
          <div className="h-px mx-2 bg-gold-700/40" aria-hidden="true" />
          {panelButtons.filter(b => b.side === 'right').map(btn => (
            <button
              key={btn.type}
              onClick={() => togglePanel(btn.type)}
              data-tut={btn.type}
              className={`side-plate pointer-events-auto w-[6.5rem] justify-center flex items-center gap-2 py-2.5 rounded-sm ${
                activePanel === btn.type ? 'side-plate--active' : ''
              }`}
              title={btn.label}
              aria-label={btn.label}
              aria-pressed={activePanel === btn.type}
            >
              <span className="font-serif text-sm whitespace-nowrap leading-none">{btn.label}</span>
              <span className="shrink-0 flex items-center justify-center w-5">{btn.icon}</span>
            </button>
          ))}
          <button
            onClick={() => {
              if (activePanel) setActivePanel(null)
              setShowHelp(!showHelp)
            }}
            className={`side-plate pointer-events-auto w-[6.5rem] justify-center flex items-center gap-2 py-2.5 rounded-sm ${
              showHelp ? 'side-plate--active' : ''
            }`}
            title="帮助"
            aria-label="帮助"
            aria-pressed={showHelp}
          >
            <span className="font-serif text-sm whitespace-nowrap leading-none">帮助</span>
            <span className="shrink-0 flex items-center justify-center w-5"><HelpCircle size={15} strokeWidth={1.5} /></span>
          </button>
        </div>
        </>
      )}

      {/*
        面板容器。

        桌面：左右两侧各挂一块 320px 宽的侧板。
        移动：改成**底部抽屉**——从屏幕底部升起、占满宽度。
        抽屉不是"把侧板挪到下面"，是换了一套结构：
          · 侧板固定在 `left-[5.75rem]`，在手机上会溢出屏幕；
          · 侧板高度写死 `top-12 bottom-12`，在抽屉里需要自适应内容；
          · 侧板是横向滑入的动画，抽屉应该从下往上滑。
        所以移动端走独立的渲染分支，而不是靠 CSS 挪位置。
      */}
      {/* 面板组件都是懒加载块：整块包一层 Suspense，fallback 用 null
          —— 面板平时没打开时这里本来就是空的，不会闪白。 */}
      <Suspense fallback={null}>
      {/*
       * 只剩「舰队」这一块走左侧。另外四个记录类早就是航海志整屏。
       * 2026-11-17：舰队也从窄浮窗改成整屏，与另外四块同一种形态 ——
       * 不再区分桌面浮窗 / 手机抽屉（两套实现出过不一致）。
       */}
      {activeLeftPanel && (
        <div className="absolute inset-0" style={{ zIndex: Z.PANEL_FULL }}>
          <FleetPanel />
        </div>
      )}
      </Suspense>

      <Suspense fallback={null}>
      {/*
       * 港口 / 贸易 / 造船：整屏（与舰队、航海志同一种形态）。
       * 宽度不再按面板区分 —— 整屏里由 FullScreenPanel 的 max-w-3xl 统一限宽居中。
       */}
      {activeRightPanel && (
        <div className="absolute inset-0" style={{ zIndex: Z.PANEL_FULL }}>
          {activeRightPanel === 'port' && <PortDetail />}
          {activeRightPanel === 'trade' && <TradePanel />}
          {activeRightPanel === 'shipyard' && <ShipyardPanel />}
        </div>
      )}
      </Suspense>

      {showHelp && (
        /*
         * 帮助也走整屏（2026-11-17）。原来桌面是 `right-[5.75rem] w-80` 的侧板、
         * 手机是底部抽屉 —— 侧栏那一列按钮里它是最后一个还在弹窄窗的。
         * 现在与其他五块同一种形态，`Z.PANEL_FULL` 与它们同级（互斥）。
         */
        <div className="absolute inset-0" style={{ zIndex: Z.PANEL_FULL }}>
          <Suspense fallback={null}>
            <HelpPanel />
          </Suspense>
        </div>
      )}

      {/*
        底部区。
        桌面：只有一条状态/操作栏（速度、+1天、资源、图层开关）。
        移动：状态栏**压缩成一行**，下面再叠一排面板入口标签栏。
        两者放进同一个 fixed 容器，免得用魔法数字互相错位。
      */}
      {/*
        掮客推荐。
        桌面：浮在左下、底栏之上。
        移动：不放这里 —— 底栏高度会随折行变（42/64/三行），任何写死的 bottom
        都会在某一档把卡片压到栏底下（实测手机按钮被整条盖住）。改由下面那个
        fixed 容器按文档流往上叠，结构上就不可能重叠。
      */}
      {/* 岸上是另一个空间：跑商提案是"站在海图前"的提示，压在港口近景上
          既违和、移动端还会盖住服务按钮。回海图后照常出现，不丢功能。 */}
      {!isMobile && chartUiVisible && <BrokerTip />}
      {/*
        航行中：改方针 / 亲手掌舵 / 加餐（原来前两个是每段自动弹的全屏层）。
        桌面：浮在左下、底栏之上。
        移动：见下面的 fixed 容器（按文档流往上叠，避免写死的 bottom 被折行底栏压住）。

        【这里原来是一句注释、没有组件】代码写着"航行中：改方针 / 亲手掌舵"，
        但只渲染了移动端那一份 —— 桌面玩家除非知道按 H，否则**看不到这两个入口**。
        与掮客卡互斥（一个停泊时出现、一个航行时出现），所以同在左下不会打架。
      */}
      {!isMobile && chartUiVisible && <VoyageControls />}


      {isMobile ? (
        <div className="fixed bottom-0 left-0 right-0" style={{ zIndex: Z.BOTTOM_BAR }}>
          {/*
           * 手机只保留一条情境操作带：航行时是方针/掌舵/加餐，停泊时是掮客推荐；
           * 没有推荐才退回「下一站」。下一站与掮客卡同时常驻会各占一行，
           * 实测让底部叠到 392px。现在两条互斥，地图多出约 90px 可视高度。
           */}
          <div data-testid="mobile-context-band">
            {chartUiVisible && (fleet.isSailing
              ? <VoyageControls placement="stack" />
              : <BrokerTip placement="stack" fallback={<VoyageNextHint placement="stack" />} />)}
          </div>
          <BottomBar compact />
          <MobileTabBar
            buttons={panelButtons.map(b => ({
              type: b.type,
              icon: b.icon,
              label: b.label,
              badge: b.type === 'event' ? unreadLogbook : 0,
            }))}
            activePanel={activePanel}
            onToggle={togglePanel}
            viewMode={viewMode}
            canAshore={canAshore}
            onToggleView={toggleViewMode}
            showHelp={showHelp}
            onToggleHelp={() => {
              if (activePanel) setActivePanel(null)
              setShowHelp(!showHelp)
            }}
          />
        </div>
      ) : (
        <div className="absolute bottom-0 left-0 right-0" style={{ zIndex: Z.BOTTOM_BAR }}>
          <BottomBar />
        </div>
      )}

      <div className="absolute top-0 left-0 right-0" style={{ zIndex: Z.TIMELINE }}>
        <TimelineBar />
      </div>

      {/* 靠岸邀请条：只在"刚从海上回来"时露 9 秒，自己定位、自己收起。
          不放进下面的通知容器——那层是 pointer-events-none，按钮会点不动。 */}
      <HarborInvite />

      {/* 通知自己定位（桌面右上 / 移动端顶部通栏），这里只给层级。
          容器必须 pointer-events-none，否则这层会盖住整张地图的点击。 */}
      <div className="absolute inset-0 pointer-events-none" style={{ zIndex: Z.NOTIFICATION }}>
        <NotificationToast />
      </div>

      {/* 兑现层：音效 + 飘字 + 闪光 + 横幅 */}
      <FxLayer />

      {/* 配乐控制器：情绪跟随游戏状态 */}
      <BgmController />

      {/* 出航计划 / 航段抉择 / 操舵挑战 —— 都在懒加载块里 */}
      {/* 【为什么开局遮罩期间不挂载（2026-12-15）】这三个在 gamePhase='start' 时
          永远不渲染任何东西，但 `lazy()` 组件一进 React 树就会触发它的 import()：
          实测开局第一屏还没出来（@450~500ms）时，主包之外先下了 HelmModal 6KB +
          TouchKeyPad + VoyagePlanModal 5KB + SegmentDecision 4KB（gzip 共约 16KB），
          抢的正是开场字体/背景图的带宽。改成进入游戏后才挂载；空闲预取
          （whenMapDrawn 之后）仍然会在玩家读完开局四屏时把它们取回来。 */}
      {gamePhase !== 'start' && (
        <Suspense fallback={null}>
          {/* 出航计划：点击地图后先评估、（可选）买情报，再升起旗帜 */}
          <VoyagePlanModal />

          {/* 航段抉择：每段航程开始时选一个方针（1/2/3）——这是唯一的速度旋钮 */}
          <SegmentDecision />

          {/* 操舵挑战：航行中的实时操作小游戏（H 键或底部按钮进入） */}
          <HelmModal />
        </Suspense>
      )}

      {/* 剧情对白：角色立绘滑入致辞（开局由下方触发器拉起，Enter 推进 / Esc 跳过） */}
      <DialogueOverlay />

      {currentEvent && gamePhase === 'event' && (
        <div className="absolute inset-0 flex items-center justify-center" style={{ zIndex: Z.OVERLAY }}>
          <Suspense fallback={null}>
            <EventCard />
          </Suspense>
        </div>
      )}

      {gamePhase === 'start' && (
        <div className="absolute inset-0" style={{ zIndex: Z.OVERLAY }}>
          <IntroScreen />
        </div>
      )}

      {/* 教学引导：组件内部 portal 到 body，自带 z-index，不受这里的 OVERLAY 容器约束。
          有对白开着就先不开教学：两块都是整屏层，叠在一起玩家只会看见上面那块，
          而键盘 Enter 又同时被两边抢——先让致辞播完，教学再接手。 */}
      {gamePhase === 'playing' && !dialogueOpen && tutorialStep >= 0 && tutorialStep < TUTORIAL_STEP_COUNT && (
        <TutorialOverlay />
      )}

      {(gamePhase === 'gameover' || gamePhase === 'retired') && (
        <div
          data-testid="gameover-screen"
          /*
           * `items-start` + 内层 `my-auto`，不是 `items-center`。
           * flex 交叉轴居中碰上溢出，上下会**各裁一半**、且 scrollTop 永远到不了负值 ——
           * 实测 900 高下内容 873+64padding=937，骷髅图标被切掉 18px 且滚不回来。
           * `margin:auto` 在空间够时居中、不够时归零，两种情形都对。
           */
          className="fixed inset-0 flex items-start justify-center bg-black/85 overflow-y-auto py-8"
          style={{ zIndex: Z.GAMEOVER }}
        >
          {/*
            三条胜利阈值已经改成"写进日志的一页称号"，达标不再停机。
            所以这块全屏层现在**只**由翻船触发，不用再判是胜是败——
            留着 `victoryDay !== null ? 胜利 : 失败` 的分支，会让"先拿了称号、
            后来翻船"的玩家看到一屏「传奇船长」，那是在说谎。
          */}
          <img
            src={gamePhase === 'retired' ? BG_ASSETS.victory : BG_ASSETS.defeat}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 w-full h-full object-cover opacity-85"
          />
          {/*
             * space-y-4 而不是 6：这一屏有 9 个区块，24px 间距 ×8 就是 192px，
             * 在 1440×900 下把「接着看海 / 重新起航」挤出首屏（实测 937 > 900）。
             * 终局的唯一出路不该需要玩家滚一下才看得见。
             */}
            <div className="text-center space-y-4 max-w-md px-6 relative my-auto">
            {/* 原来这里是 48px 的彩色 emoji 🏴‍☠️ —— 全项目已系统性清过一遍彩色 emoji
                （首屏的 ⛵ 换罗盘、登船的 🏴‍☠️ 换 Skull、逃生游戏的 🧍 换线性图标、
                小游戏评级的 🌟/🌀/⚔️ 换图标），只有这块翻船屏漏了。
                骷髅是"航行终结"最直接的形，与登船小游戏用的是同一个字形。 */}
            {/*
              【同一屏，两种结论】翻船是"你失败了"，退休是"你在最好的时候收了手"。
              两者共用统计/座次/按钮这些**同一套事实**，只在图标、标题、一句话与
              主按钮上分叉 —— 不另起一屏，因为要显示的账是同一本。
            */}
            {gamePhase === 'retired'
              ? <Anchor size={44} strokeWidth={1.3} className="mx-auto mb-1 text-gold-500/80" aria-hidden="true" />
              : <Skull size={44} strokeWidth={1.3} className="mx-auto mb-1 text-gold-600/75" aria-hidden="true" />}
            <h1 className={`pirate-title text-4xl ${gamePhase === 'retired' ? 'text-gold-300' : 'text-danger-300'}`}>
              {gamePhase === 'retired' ? '金盆洗手' : '航行终结'}
            </h1>
            <p className="text-gold-400 font-serif text-lg">
              {gamePhase === 'retired'
                ? `你在第${fleet.day}天靠岸收帆，把船与名字一起留在了这座港`
                : `你的舰队在第${fleet.day}天走向了终结`}
            </p>
            <div className="space-y-1 text-gold-500 font-serif text-sm">
              <p>积累财富: <span className="text-gold-300">{fleet.gold} 金</span> · 声望: <span className="text-gold-300">{fleet.fame}</span></p>
              {/* 分母必须来自 ports.length：加了大明广州之后这里还写着 /20，
                翻船屏会显示"探索港口 21/20"。 */}
              <p>探索港口: <span className="text-gold-300">{discoveredPorts.length}/{ports.length}</span> · 完成冒险: <span className="text-gold-300">{completedTasks.length}</span></p>
              {claimedVictories.length > 0 && (
                <p className="text-gold-300">册子里已写下 {claimedVictories.length} 页称号，都还在。</p>
              )}
            </div>

            {/* 生涯总结 */}
            <div className="bg-black/70 border border-gold-700/30 rounded-lg p-3 text-left">
              <h3 className="font-pirate text-gold-400 text-sm mb-2 text-center">—— 航海生涯总结 ——</h3>
              <div className="grid grid-cols-2 gap-y-1 gap-x-4 text-xs font-serif">
                <span className="text-gold-600">海上航行</span><span className="text-gold-300 text-right">{stats.daysSailed} 天</span>
                <span className="text-gold-600">交易笔数</span><span className="text-gold-300 text-right">{stats.trades} 笔（最大单笔 {stats.bestDeal} 金）</span>
                <span className="text-gold-600">经历事件</span><span className="text-gold-300 text-right">{stats.eventsSurvived} 次</span>
                <span className="text-gold-600">击退海盗</span><span className="text-gold-300 text-right">{stats.pirateWins} 次</span>
                <span className="text-gold-600">历史目击</span><span className="text-gold-300 text-right">{stats.historySeen} 个节点</span>
                <span className="text-gold-600">解锁成就</span><span className="text-gold-300 text-right">{earnedAchievements.length}/{totalAchievements}</span>
              </div>
            </div>

            {/* 同代船长排名 */}
            <div className="bg-black/70 border border-gold-700/30 rounded-lg p-3 text-left">
              {/*
               * 排序规则必须写在界面上：`finalRanking` 是**金币降序、同分看声望**，
               * 而玩家看不见的排序规则就等于 bug（金币一样多却排在别人下面，只会
               * 被读成"这表算错了"）。册子的船长页早就写了表头，这里一直没写。
               */}
              <h3 className="font-pirate text-gold-400 text-sm text-center">—— 同代船长座次 ——</h3>
              <p className="text-center text-gold-600 text-xs font-serif mb-2">按金币排 · 同分看声望</p>
              <div className="space-y-1">
                {finalRanking.map((r, i) => (
                  <div
                    key={r.name}
                    className={`flex items-center justify-between text-xs font-serif px-2 py-1 rounded ${
                      r.isPlayer ? 'bg-gold-700/30 text-gold-200' : 'text-gold-500'
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      {/*
                       * 原来是 🥇🥈🥉 三个彩色奖牌 emoji。换成序号：
                       * 名次本身是数字，"第几"比"哪个牌子"更直接；而且彩色 emoji
                       * 在深色木纹底上是一块突兀的高饱和色，与整块材质不同源。
                       */}
                      <span
                        className={`w-4 shrink-0 text-center tabular-nums ${
                          i === 0 ? 'text-gold-300 font-semibold' : 'text-gold-600'
                        }`}
                      >
                        {i + 1}
                      </span>
                      {r.name}
                    </span>
                    {/*
                      【三项各占定宽格，数字才能竖着比】
                      原来整串是自由排版："600 金币 · 声望 10 · 探索 3/21" ——
                      四个人的数字与后面跟着的"金币/声望/探索"错开落，
                      扫一眼比不出谁声望高。这是全屏唯一一张"座次表"，
                      比不了列就只是四行字。
                      每个数字放进固定宽度的右对齐格（tabular-nums），
                      名次、金币、声望、探索各自成一列；文案保持原样
                      （e2e 用 /探索\s+(\d+)\/(\d+)/ 读分母，别让它在两处都改）。
                    */}
                    <span className="tabular-nums">
                      <span className="inline-block w-9 text-right">{r.gold}</span> 金币 ·
                      声望 <span className="inline-block w-5 text-right">{r.fame}</span> ·
                      探索 <span className="inline-block w-11 text-right">{r.ports}/{ports.length}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* 第二条线：后世如何记载你 */}
            <div className="bg-black/70 border border-gold-700/30 rounded-lg p-3 text-left">
              <h3 className="font-pirate text-gold-400 text-sm mb-2 text-center">—— 后世如何记载你 ——</h3>
              <div className="space-y-1.5 text-xs font-serif">
                {captainTitle && (
                  <p className="text-gold-200 flex items-baseline gap-1.5">
                    {/* 🏷️ 也是彩色 emoji（同一个屏上的第三处）。称号是一枚"标签"，用线性 Tag。 */}
                    <Tag size={12} className="shrink-0 self-center text-gold-500" aria-hidden="true" />
                    <span>海上人称你「<span className="text-gold-300">{captainTitle.name}</span>」——{captainTitle.epithet}</span>
                  </p>
                )}
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  {FACTIONS.map(f => {
                    const rep = factionRep[f.id] ?? 0
                    // 12px 小字：danger-400 在翻船屏卡片底上只有 3.50（要 ≥4.5），
                    // danger-300 是 5.41。safe-400 是 5.23，达标，保持不动。
                    const tone = rep >= 30 ? 'text-safe-400' : rep <= -30 ? 'text-danger-300' : 'text-gold-600'
                    return (
                      <span key={f.id} className={`inline-flex items-center gap-1 ${tone}`} data-testid={`gameover-faction-${f.id}`}>
                        {/*
                         * 原来直接写 {f.icon} —— 那是彩色 emoji（👑⚖️📜🏴‍☠️）。
                         * 全站另外三处（事件结算/舰队面板/港口卡）早就改成
                         * <Badge kind="faction"> 了，用的是 assets 里的矢量徽记，
                         * emoji 只是徽记缺失时的 fallback。就这块漏了。
                         */}
                        <Badge kind="faction" id={f.id} fallback={f.icon} size={12} />
                        <span>{f.name} {rep > 0 ? '+' : ''}{rep}</span>
                      </span>
                    )
                  })}
                </div>
                {crewRoster.length > 0 && (
                  <p className="text-gold-500">
                    与你共度此生的伙伴：{crewRoster.map(m => CREW_CHAR_MAP.get(m.id)?.name).filter(Boolean).join('、')}
                  </p>
                )}
                {crewRoster.length === 0 && (
                  <p className="text-gold-600">这一世，你的船上只有数字，没有名字。</p>
                )}
              </div>
            </div>

            <p className="text-gold-300 font-serif text-sm drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]">
              大海收回了它的租金。海图还在，日志也还在——不重来，也能接着往外看。
            </p>
            {/*
              翻船不再只有「重新起航」一条路。日志、图鉴、称号是这一局攒下的东西，
              因为一次士气归零全清掉，等于前面所有"会累积"的承诺一次性作废。
            */}
            {/*
              * 【终局的出路在每一台手机上都掉到首屏之外】实测 320×720：内容 990 高，
              * 「接着看海」在 896、「重新起航」在 948 —— 玩家翻船后第一眼看不到任何出口，
              * 得先往下滚。上面那条注释写的就是"唯一的出路不该需要滚一下才看得见"，
              * 1440×900 收间距只能治大屏，手机上还是够不着。
              * 现在把按钮行 sticky 到滚动区底部（带一层深色渐隐，避免正文从底下透出来），
              * 滚到哪儿都能点；滚动到底时它自然落回内容末尾，不遮最后一段。
              */}
            <div className="sticky bottom-0 z-10 -mx-3 px-3 pt-6 pb-2 bg-gradient-to-t from-[#0b0906] from-45% via-[#0b0906]/85 to-transparent">
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                onClick={continueAsVisitor}
                className="btn-nautical px-6 py-2 rounded-lg font-serif hover:bg-gold-500 transition-all"
                data-testid="continue-as-visitor"
              >
                接着看海（进度不清）
              </button>
              <button
                onClick={resetGame}
                className="px-5 py-2 rounded-lg font-serif text-gold-400 hover:text-gold-200 border border-gold-700/40 press transition-all"
                data-testid="restart-game"
              >
                {gamePhase === 'retired' ? '以新船长再来一局' : '重新起航'}
              </button>
            </div>
</div>
          </div>
        </div>
      )}
    </div>
  )
}