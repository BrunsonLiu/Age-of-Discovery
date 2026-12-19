import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type {
  Fleet, Ship, GameState, GameEvent, EventOutcome, EventLogEntry,
  Route, PanelType, CargoItem, Waypoint, GameStats, RouteIntel, OfficerId, Rival, RivalNews,
  FactionId, CrewCharId, CrewMember, NotorietyAxis, StanceId, GameMode,
  VictoryClaim, NationId, NotificationKind, Port,
} from '@/types'
import { ports, portGoods, localDemands } from '@/data/ports'
/*
 * 事件表（64 条、gzip 35KB）**不进首屏包**。
 *
 * 【为什么】它只在 `advanceDay` 抽事件时用得到，而第一次抽事件至少要等到玩家出航
 * （起手停在母港，daysSinceLastEvent 虽是 99，但只有航行日才走这条分支）。
 * 把它挪成动态 import 之后，首屏 JS 少 35KB（gzip），事件表在空闲时单独到货。
 *
 * 【池子为空的那一刻怎么办】不出事件，并在后台把加载再踢一次 ——
 * 宁可能少一次遭遇，也不能让 `advanceDay` 抛异常或者卡住画面。
 */
let eventPool: GameEvent[] | null = null
let eventPoolPromise: Promise<void> | null = null

/** 预取事件表（幂等）。空闲时调用一次；抽事件时若还没到货也会再踢一次。 */
export function preloadEventPool(): Promise<void> {
  if (eventPoolPromise) return eventPoolPromise
  const p = import('@/data/events')
    .then(m => { eventPool = m.events })
    .catch(err => {
      /*
       * 【失败必须把缓存清掉，否则再也没有第二次机会】
       *
       * 原来 catch 里只 warn 一句，`eventPoolPromise` 仍然指着这条**已经结束**的
       * promise —— 之后那两个调用点（`confirmDeparture` 一次的预取、以及
       * `advanceDay` 里池子为空时的"再踢一次"）全部原样返回同一个结果，
       * 一次真正的请求都不会再发。
       *
       * 造成的后果很隐蔽：地铁进隧道那一下断网，这一整局就永久没有随机事件，
       * 而界面上没有任何异常 —— 只是"海上格外安静"。玩家不会知道自己丢了什么。
       *
       * 清成 null 之后，下一次推进日会重新 import（失败就再试，一天最多一次），
       * 网络恢复后事件表自己就回来了。
       */
      eventPoolPromise = null
      console.warn('事件表加载失败，本局暂时不会有随机遭遇（下一次推进日会重试）', err)
    })
  eventPoolPromise = p
  return p
}

/** 测试与自检用：读当前池（null = 还没到货） */
export function __eventPool(): GameEvent[] | null { return eventPool }
import { tasks } from '@/data/tasks'
import { goods } from '@/data/goods'
import { calculateDailyConsumption, dangerLevelFromDistance, effectiveFleetSpeed, prevailingWindBearing, calculateSailingDays, dailyDistanceNm, haversineNm } from '@/utils/navigation'
import { getRouteGeometry } from '@/utils/routePath'
import { routeFacts, voyageDays, windFavorForRoute, LOW_MORALE } from '@/utils/voyage'
import { getRandomEvents, consumeEventFlags, RECENT_EVENT_WINDOW, isPirateRepelled } from '@/utils/eventEngine'
import { pickVoyageMod } from '@/data/voyageModifiers'
import { moonEventMul } from '@/utils/moon'
import { STANCES, segmentCountFor, nextSegmentBoundary, hazardLabel, dailyFoodUse, dailyWaterUse, dailyWearRate, settleWear } from '@/utils/segment'
import { repairCost, taskGold, supplyCost, supplyAmounts, intelCost, portServiceMul, escortRewardMul, recruitOffer } from '@/utils/crewPerks'
import { donatableRelics, donateFame } from '@/utils/donation'
import { rollSeaOmen } from '@/utils/seaOmen'
import { canAfford, hasCargoSpace } from '@/utils/trade'
import { effectiveDelta } from '@/utils/effects'
import { historicalTimeline } from '@/data/historicalTimeline'
import { GAME_BALANCE } from '@/data/gameConfig'
import { shipTemplates, shipResaleValue } from '@/data/ships'
import { priceMultiplier, DEFAULT_TRAIT } from '@/data/traits'
import { portFaction } from '@/data/factions'
import { portMilestone } from '@/data/ports'
import { checkAchievements } from '@/data/achievements'
import { RIVALS, RIVAL_ACTIONS } from '@/data/rivals'
import { OFFICER_MAP } from '@/data/officers'
import { CREW_CHAR_MAP } from '@/data/crewChars'
import { currentTitle } from '@/data/titles'
import { useFxStore } from '@/store/useFxStore'
import { useMapStore, type LogTab } from '@/store/useMapStore'

/**
 * 「记录类」面板 → 航海志的哪一页。
 *
 * 这四样是**长期积累、反复翻阅**的资料，塞进 320px 侧板只能当便条；
 * 舰队 / 港口 / 贸易 / 造船要边看边点地图，继续留在浮窗里。
 * 这张表是"哪个面板进哪一页"的唯一来源（setActivePanel 与侧栏都用它）。
 */
export const RECORD_PANEL_TAB: Partial<Record<PanelType, LogTab>> = {
  task: 'task',
  event: 'journal',
  achievement: 'achievement',
  rival: 'rival',
}

/** 这个面板是不是「记录类」（会进航海志整屏，而不是开侧板） */
export const isRecordPanel = (panel: PanelType): boolean => !!panel && panel in RECORD_PANEL_TAB
import type { CueName } from '@/utils/audio'
import { helmReward, type HelmRunResult } from '@/utils/helm'
import {
  WEATHER_INFO, advanceWeather, createInitialWeather, isNotableWeather,
  weatherChangeMessage, weatherFavorFactor,
} from '@/utils/weather'
import { advanceDebris } from '@/utils/seaDebris'
import { debrisGain, DEBRIS_INFO, type DebrisSpot } from '@/data/debris'
import { findRelic, relicDistanceNm, relicInSeason, RELIC_PICKUP_NM } from '@/data/relics'
import { nationById, legendPending, nextChapter, tributeState, DEFAULT_NATION } from '@/data/nations'
import { phenomenonAt, phenomenonEventBias, SEA_PHENOMENA, routePhenomenonFactor } from '@/data/seaPhenomena'
import { newlyReached } from '@/data/voyageMilestones'
import { appendLogbook, findClueFor, makeArrivalEntry, makeDepartureEntry, makeDonationEntry, makeEchoEntry, makeLegendEntry, makeTitleEntry, makeTributeEntry, markAllRead } from '@/data/logbook'
import { SAVE_KEY, SAVE_VERSION, createSafeStorage, createCoalescedSaveStorage } from '@/utils/saveFile'

const createStartingShip = (name = '圣玛利亚号'): Ship => ({
  id: 1,
  ...shipTemplates.caravel,
  name,
})

/**
 * 事件场景 → 开场音效。
 * 声音必须与画面同源：玩家看到暗礁就该听到浪，看到风暴就该听到雷。
 */
const EVENT_SCENE_CUE: Record<string, CueName> = {
  storm: 'thunder',
  cape: 'thunder',
  pirate: 'cannon',
  navy: 'cannon',
  mutiny: 'creak',
  disease: 'creak',
  reef: 'wave',
  wave: 'wave',
  meteor: 'bell',
  doldrums: 'creak',
  ghostship: 'bell',
  kraken: 'wave',
  siren: 'bell',
}

/**
 * 开局舰队。
 *
 * 【国别只改四样东西：出发港、船名、士气、船员】
 * 不改金币、不改船型、不改载重——用户的方向是**不再扩展金钱/数值玩法**。
 * 四种国别的"强度"因此几乎相等，差别在**起点在哪片海、船上是什么人、
 * 起手谁认你**（`start.faction`，那一条在 initGame 里单独写）。
 *
 * 默认参数 = 老版本的塞维利亚开局，所以没选国别的路径（存档升级、测试、
 * 参观模式）看到的世界与从前一模一样。
 */
const createStartingFleet = (nationId?: NationId | null): Fleet => {
  const nation = nationId ? nationById(nationId) : null
  const portId = nation?.portId ?? 6
  const ship = createStartingShip(nation?.shipName)
  if (nation) {
    ship.crew = Math.min(ship.maxCrew, ship.crew + nation.start.crew)
  }
  return {
    id: 1,
    name: '无敌舰队',
    gold: 500,
    fame: nation?.start.fame ?? 0,
    morale: Math.min(100, 70 + (nation?.start.morale ?? 0)),
    food: 100,
    water: 100,
    currentPortId: portId,
    isSailing: false,
    day: 1,
    ships: [ship],
    cargo: [],
    flagshipId: 1,
    trait: null,
    /** 磨损累进余数（满 1 点才真正扣船，见 types/index.ts 的说明） */
    durabilityCarry: 0,
  }
}

const createInitialStats = (): GameStats => ({
  daysSailed: 0,
  trades: 0,
  bestDeal: 0,
  pirateWins: 0,
  eventsSurvived: 0,
  historySeen: 0,
})

/** 第二条线：四方势力初始态度（中立偏冷） */
const createInitialFactionRep = (): Record<FactionId, number> => ({
  crown: 0,
  guild: 0,
  scholars: 0,
  brethren: 0,
})

/** 第二条线：身份取向初始值 */
const createInitialNotoriety = (): Record<NotorietyAxis, number> => ({
  cruel: 0,
  mercy: 0,
  greed: 0,
  bold: 0,
  secret: 0,
})

/** 价格合成参数：把第二条线的状态喂给 priceMultiplier */
function priceOpts(state: GameState, portId?: number) {
  return {
    officers: state.officers,
    crewRoster: state.crewRoster.map(c => c.id),
    factionRep: state.factionRep,
    title: currentTitle(state.notoriety),
    // 港口归属只认 portFaction 一处（兄弟会的"自家港口"特权要用）
    portFaction: portId != null ? portFaction(portId) : undefined,
  }
}

/**
 * 名船员每日忠诚结算：低士气与高危航段磨掉忠诚，
 * 忠诚跌破风险线时按概率离船（带走特长）——"人"是会走的。
 */
/**
 * 每日名船员结算：忠诚、离船、病死。
 *
 * 导出并带 `rand` 参数，是为了能测「航医把病死概率减半」这类**概率型**改动。
 * 不注入随机源就只能在测试里跑几百次 advanceDay 数比例 —— 那是抽样，
 * 不是断言：它测得出"大概少了"，测不出"从 0.12 变成 0.06"。
 * 钉死一个 0.07 的掷值，正好卡在两条线之间：无航医必死、有航医必活。
 */
export function tickCrewLoyalty(
  state: GameState,
  fleet: Fleet,
  day: number,
  routeDanger: number,
  rand: () => number = Math.random,
): { roster: CrewMember[]; left: CrewCharId[]; died: CrewCharId[] } {
  const roster = state.crewRoster
  if (roster.length === 0) return { roster, left: [], died: [] }
  // 士气警戒线只有 utils/voyage.LOW_MORALE 一个来源（帮助面板、舰队面板、底栏都读它）
  const lowMorale = fleet.morale < LOW_MORALE
  // 这两位的特点都是"某个坏结果不再那么坏"，所以在这里一次算好，循环里直接用
  const hasGuide = roster.some(r => r.id === 'guide')
  const hasMedic = roster.some(r => r.id === 'medic')
  const deathChance = GAME_BALANCE.CREW_DEATH_CHANCE * (hasMedic ? 0.5 : 1)
  const next: CrewMember[] = []
  const left: CrewCharId[] = []
  const died: CrewCharId[] = []
  for (const m of roster) {
    let loyalty = m.loyalty
    if (lowMorale) loyalty -= GAME_BALANCE.CREW_LOYALTY_DECAY_LOW_MORALE
    /*
     * 向导认路：「高危航段不再掉忠诚」。
     *
     * 危险度 ≥4 本来是每天 -1 忠诚（CREW_LOYALTY_DECAY_DANGER）。塔内在船上时，
     * 那几段最险的水道是他熟的——玩家仍然要承担风浪与损耗，但那不再是"人心的损耗"。
     * 注意只免这一项：士气低落（<45）的 -3 照扣，否则他会变成一张免死金牌。
     */
    if (routeDanger >= 4 && !hasGuide) loyalty -= GAME_BALANCE.CREW_LOYALTY_DECAY_DANGER
    // 水手长看人看得紧：衰减减半
    if (roster.some(r => r.id === 'boatswain')) loyalty = m.loyalty - (m.loyalty - loyalty) / 2
    /*
     * 坏血病风险：缺粮断水的日子可能带走一个人。
     * 航医在船时概率减半——他治不好坏血病（那需要新鲜果蔬），但能让更多人熬到下一个港口。
     * 只减概率不减到 0：断粮断水仍然是要死人的，航医不是保险。
     */
    if ((fleet.food === 0 || fleet.water === 0) && rand() < deathChance) {
      died.push(m.id)
      continue
    }
    /*
     * 随船神甫：「船员离船概率下降」。
     *
     * 他的 perk 是两半——士气衰减 -2/天（在上面 advanceDay 那段，和船医叠加）
     * 和这一条。两半都在，才叫"这条 perk 生效了"。
     * 取 0.65 而不是 0.5：忠诚见底（≤ RISK）的人本来就该走，
     * 神甫能做的是劝住一部分，不是把离船变成不可能。
     */
    const desertChance = GAME_BALANCE.CREW_DESERT_CHANCE
      * (roster.some(r => r.id === 'chaplain') ? 0.65 : 1)
    if (loyalty <= GAME_BALANCE.CREW_LOYALTY_RISK && rand() < desertChance) {
      left.push(m.id)
      continue
    }
    next.push({ ...m, loyalty: Math.max(0, Math.min(100, Math.round(loyalty))) })
  }
  void day
  return { roster: next, left, died }
}

/** 生成初始市场库存表（key: portId:goodId） */
function createInitialMarketStock(): Record<string, number> {
  const stock: Record<string, number> = {}
  for (const pg of portGoods) {
    stock[`${pg.portId}:${pg.goodId}`] = pg.stock
  }
  return stock
}

const initialGameState: GameState = {
  fleet: createStartingFleet(),
  lastPortId: null,
  currentRoute: null,
  routeProgress: 0,
  routeOrigin: null,
  waypoint: null,
  pendingVoyage: null,
  segmentCount: 0,
  segmentIndex: 0,
  stance: 'steady',
  pendingSegment: null,
  pendingHelm: null,
  helmAdvance: null,
  routeIntel: {},
  completedTasks: [],
  activeTasks: [],
  eventLog: [],
  discoveredPorts: [6],
  currentEvent: null,
  gamePhase: 'start',
  marketStock: createInitialMarketStock(),
  seenMarketTips: [],
  victoryDay: null,
  eventFlags: {},
  recentEvents: [],
  stats: createInitialStats(),
  achievements: [],
  rivals: RIVALS.map(r => ({ ...r })),
  rivalNews: [],
  officers: [],
  factionRep: createInitialFactionRep(),
  crewRoster: [],
  notoriety: createInitialNotoriety(),
  weather: createInitialWeather(),
  /** 剧情线：已播过的致辞 id（防刷新重播；新开局清空） */
  dialogueSeen: [],
  /** 默认船长模式；参观模式由 initGame(mode) 写入 */
  gameMode: 'captain',
  logbook: [],
  claimedVictories: [],
  collectedDebris: [],
  collectedRelics: [],
  donatedRelics: [],
  knownPassages: [],
  /** 开局国别（见 data/nations）；initGame(nationId) 写入 */
  nation: null,
  /** 已兑现的传说（见 data/nations 的 legend.id） */
  collectedLegends: [],
  /** 已走完的航路段落（见 data/nations 的 story[].id） */
  storyDone: [],
  /** 上一次朝贡是第几天（-99 = 从没交过；只有大明用） */
  lastTributeDay: -99,
  /** 一共交过几次朝贡（够 titleAt 次给名号） */
  tributes: 0,
}

interface GameStore extends GameState {
  activePanel: PanelType
  tutorialStep: number
  showHelp: boolean
  notifications: Array<{ id: string; type: NotificationKind; title: string; message: string; timestamp: number }>
  seenHistoricalEvents: number[]
  simSpeed: number
  shipPosition: [number, number] | null
  lastEventDay: number
  /**
   * 最近一次海上异闻（纯氛围：一个剪影 + 一行字，不改任何数值、不弹窗）。
   *
   * 为什么放在 store 而不是组件本地状态：它是**日结算**的产物（每天判定一次），
   * 放在组件里就得自己复刻一套冷却与概率，两处迟早不一致。
   */
  seaOmen: { kind: string; text: string; day: number } | null
  /**
   * 上一次日结算时船所在的海上现象 id（瞬态，不进存档）。
   *
   * 只用来判"这一刻是不是刚驶入一片新的坏水"——驶入时给一次回执，
   * 否则玩家只会觉得"这两天怎么慢了两成"，而原因藏在天气面板里。
   * 与 seaOmen 一样是瞬态：刷新后重来一次也无妨（那时船已经在那里了）。
   */
  lastPhenomenonId: string | null
  /** 上一次异闻发生在第几天（冷却用） */
  lastOmenDay: number
  /**
   * 海面漂流物：地图上可以主动去点的东西。
   *
   * 放 store 而不是组件本地：它是日结算的产物（每天可能生成、过期），
   * 而且点击结算要改粮/水/金币 —— 与异闻同理，两处各写一套迟早不一致。
   */
  debrisSpots: DebrisSpot[]
  /** 上一次航行中加餐发生在第几天（每天一次的上限用） */
  messDay: number
  /** 打捞一个漂流物：结算小收益并从海面移除 */
  collectDebris: (id: string) => void
  /**
   * 拾起一件海上遗物：结算名号/补给/士气，并把它记进图鉴。
   *
   * 遗物是**永久**的世界物件（不像漂流物会漂走），
   * 同一件遗物只能拾一次——重复拾取不结算任何东西。
   */
  collectRelic: (id: string) => void
  addNotification: (notification: Omit<GameStore['notifications'][0], 'timestamp'>) => void
  removeNotification: (id: string) => void
  setWaypoint: (waypoint: Waypoint | null) => void
  setSimSpeed: (speed: number) => void
  setShipPosition: (pos: [number, number]) => void
  /** 点击地图：只生成出航计划，等玩家确认后才起航 */
  sailToWaypoint: (waypoint: Waypoint) => void
  changeCourse: (waypoint: Waypoint) => void
  /** 确认出航计划（升起旗帜） */
  confirmDeparture: () => void
  /** 取消出航计划 */
  cancelVoyage: () => void
  /**
   * 航行中主动召唤操舵（原「按 H」）。
   *
   * 操舵从"每段必弹"改成"随时可召唤"之后，需要一个入口把玩家送进那个状态。
   * 与时序无关的纯状态切换，所以放在 store 里而不是 UI 里的 setTimeout。
   */
  requestHelm: () => void
  /**
   * 航行中打开方针面板（默认只在第一段自动弹一次，之后由玩家主动调）。
   *
   * 复用 pendingSegment + gamePhase='segment' 这条既有链路：
   * 航行循环本来就会在 pendingSegment 存在时停下等玩家，
   * 没必要为"主动打开"再写一套面板。
   */
  openStancePicker: () => void
  /**
   * 选定当前航段的航段方针。
   *
   * 这是玩家在航程中唯一能「做主」的动作：方针决定了本段的
   * 航速、补给消耗、船体磨损、事件触发率与事件强度，
   * 全部是确定乘数——选之前就能看见，选完就算数。
   *
   * 【它同时取代了原「航速档位」】游戏里不再有第二个速度旋钮：
   * 两个旋钮都在改速度与补给，叠乘后玩家无法推演因果。
   */
  chooseStance: (stance: StanceId) => void
  /**
   * 航段边界检查（由航行循环每帧调用）。
   *
   * 航段按**航线进度**划分而非天数——这样无论玩家选哪个姿态，
   * 一次远航永远是同样段数，进度条上的分段刻度始终对得上。
   */
  syncSegmentBoundary: (progress: number) => void
  /** 购买当前待出航航线的情报 */
  buyRouteIntel: () => void
  /** 招募军官 */
  recruitOfficer: (id: OfficerId) => void
  /** 第二条线：招募名船员（一次性招募费，有名字、忠诚与个人事件的人） */
  recruitCrewMember: (id: CrewCharId) => void
  /**
   * 开新局。
   *
   * @param trait  天赋 id
   * @param mode   玩法模式：captain = 完整玩法；visitor = 只逛逛（不被迫）
   */
  /** 开新局：天赋 + 玩法模式 + 开局国别（见 data/nations）。不传国别 = 老的塞维利亚开局 */
  initGame: (trait?: string, mode?: GameMode, nationId?: NationId) => void
  /*
   * 这里原本还有一个 `setGamePhase(phase)`。全项目**零调用**：
   * 相位切换一律在各自的 action 里一次性写（`gamePhase: 'helm'` / `'segment'` …），
   * 测试也走 `setState({ gamePhase })`。留一个"看起来能改相位"的入口，
   * 反而让后来的人以为相位有第二条通路 —— 删掉。
   */
  setCurrentEvent: (event: GameEvent) => void
  clearCurrentEvent: () => void
  selectRoute: (route: Route) => void
  advanceDay: () => void
  arriveAtPort: (portId: number) => void
  buyGood: (portId: number, goodId: number, quantity: number) => void
  sellGood: (portId: number, goodId: number, quantity: number) => void
  repairShip: (shipId: number) => void
  supplyFleet: () => void
  recruitCrew: (shipId: number, count: number) => void
  buyShip: (templateKey: string) => void
  sellShip: (shipId: number) => void
  setFlagship: (shipId: number) => void
  acceptTask: (taskId: number) => void
  completeTask: (taskId: number) => void
  applyEventOutcome: (outcome: EventOutcome) => void
  /**
   * 记一条日志。**收完整事件、存瘦快照**（见 types 的 `LoggedEvent`）：
   * 调用方（事件卡）手里就是完整事件，不该为了写日志先自己裁剪一遍；
   * 裁剪只在这个入口做一次，才不会出现"某个调用方忘了裁"。
   */
  addEventLog: (entry: { event: GameEvent; choiceIndex: number; outcome: EventOutcome; day: number }) => void
  discoverPort: (portId: number) => void
  /** 港口休整：耗时一日回士气（消耗少量补给） */
  restAtPort: () => void
  /** 甲板盛宴：花金币与食物大幅回士气、小幅涨声望 */
  holdFeast: () => void
  /**
   * 航行中加餐：食物 2 + 淡水 1 换士气 +10，**每天最多一次**。
   *
   * 与港口休整/盛宴的分工：那两个是"进港后一次性补满"，这个是"海上续命"。
   *
   * 【更正一个我先前的误解，写在这里免得后人再按错的假设改数值】
   * 士气**没有每日被动衰减**。advanceDay 里唯一的自然消耗是
   * `if (newFood === 0 || newWater === 0)` —— 断粮断水那天才掉 5 点。
   * 实测 20 天航行（粮水充足）士气一动不动。
   * 所以士气是**事件驱动**的：海盗/风暴/坏血病打掉，休整/盛宴/士气事件补回来。
   *
   * 这条特长的真实价值因此是："在海上被事件打掉士气后，不必为了补士气
   * 特意绕回港口"——对 30 天以上的远洋是实打实的，对两天短途则没用。
   * 不要把它包装成"对抗每日衰减"，那是假的。
   */
  holdMess: () => void
  /**
   * 交勘合（**只有大明**）：把香料交给市舶司，换名号/士气/朝廷脸面。
   *
   * 判据走 `tributeState`（与界面同一份）：不在广州、冷却没到、货不够，
   * 一律不放行 —— 界面那边按钮也据此变灰，不会出现"写着能交、点下去没反应"。
   */
  payTribute: () => void
  /**
   * 学者 60 档：把一件**已拾到、未报呈**的遗物报呈公会，换名号（60 档翻倍）。
   *
   * 只在学者港（里斯本/广州）能按；没有可报呈的就什么都不做（按钮那时是灰的）。
   */
  donateRelic: () => void
  /** 第三条线：操舵挑战结算——沿当前航线真实推进一段航程，并按评级结算士气/耐久/声望 */
  finishHelmRun: (result: HelmRunResult) => void
  /**
   * 跳过本段操舵：把这节拍交给水手，自己不碰舵轮。
   *
   * 为什么必须有这条路：操舵一度是**每段必经**的硬门槛——
   * 选完方针就被弹进一个必须玩 15 秒实时操作的模态，不想玩也得玩。
   * 对"只想看看这张海图"的人说，那不是游戏，是路障。
   *
   * 跳过的代价只有一条：**本段拿不到操舵奖励**（省里程 / 士气 / 声望）。
   * 不扣任何东西、不掉士气、不磨损船体——纯粹的"不参与，就没有回报"。
   */
  skipHelmRun: () => void
  /** 剧情线：标记一段致辞已播过（幂等） */
  markDialogueSeen: (scriptId: string) => void
  setActivePanel: (panel: PanelType) => void
  nextTutorialStep: () => void
  skipTutorial: () => void
  setShowHelp: (show: boolean) => void
  /** 打开「见闻」页时清掉侧栏的小圆点 */
  markLogbookRead: () => void
  /**
   * 翻船之后不清进度、以参观模式继续看海。
   * 失败结局不再只能是"重新起航"——日志是本局的资产，不该跟着一起清空。
   */
  continueAsVisitor: () => void
  resetGame: () => void
  /**
   * 金盆洗手：主动把这一局收在一份生涯评价上。
   *
   * 【为什么它必须存在】原来一局只有两种结局：翻船，或者永远开下去。
   * 玩家没有"我赚够了、想看看这一辈子怎么样"的出口 —— 而"何时收手"
   * 正是这类游戏最有张力的决策之一（Pirates! 的退休结算）。
   * 只在**靠岸且未航行**时可用（海上退休等于凭空消失一支舰队）。
   */
  retire: () => void
}

function updateCargo(cargo: CargoItem[], goodId: number, delta: number, fromPortId?: number): CargoItem[] {
  const existingIndex = cargo.findIndex(c => c.goodId === goodId)
  if (existingIndex >= 0) {
    const newQty = cargo[existingIndex].quantity + delta
    if (newQty <= 0) return cargo.filter((_, i) => i !== existingIndex)
    /*
     * 合并时**保留最早那一票的起运港**（见 types 里 fromPortId 的说明）：
     * 同一趟里补货不该让远洋溢价凭空变化，也不该按"最新一票"重算 ——
     * 玩家会以为多买一点就能改价。
     */
    return cargo.map((c, i) => i === existingIndex ? { ...c, quantity: newQty } : c)
  }
  if (delta > 0) return [...cargo, { goodId, quantity: delta, fromPortId }]
  return cargo
}

function syncUsedCapacity(fleet: Fleet): Fleet {
  const totalUsed = fleet.cargo.reduce((sum, c) => sum + c.quantity, 0)
  let remaining = totalUsed
  const newShips = fleet.ships.map(ship => {
    const allocated = Math.min(ship.capacity, remaining)
    remaining -= allocated
    return { ...ship, usedCapacity: allocated }
  })
  return { ...fleet, ships: newShips }
}

/**
 * 动态定价：库存越低越贵。
 * 实际买价 = 基准价 × modifier × (1 + (1 - 库存率) × 0.4) × 声望/特质系数
 * 每日 +1 天时库存回升 STOCK_RECOVER_PER_DAY，高需求商品随时间自然回补。
 */
export function dynamicBuyPrice(pg: { price: number; priceModifier: number }, currentStock: number, baseStock: number, fleet?: Pick<Fleet, 'fame' | 'trait'>, opts?: Parameters<typeof priceMultiplier>[1]): number {
  const stockRatio = baseStock > 0 ? Math.min(1, currentStock / baseStock) : 1
  const surge = 1 + (1 - stockRatio) * 0.4
  return Math.round(pg.price * pg.priceModifier * surge * priceMultiplier(fleet, opts))
}

/**
 * 动态卖价。
 *
 * 【14 号修订：库存过剩必须压价，否则套利永远成立】
 * 原实现是 `stockRatio = Math.min(1, 库存 / 基准库存)`，把"库存超过基准"
 * 的情况全部截成 1 —— 于是 `surge` 恒等于 1，**卖得越多、本港越满，
 * 卖价一分不降**。实测（塞维利亚→加的斯，丝绸）：
 *   加的斯库存 40 → 62 → 100（+150%），卖价始终 301；
 *   同期塞维利亚库存 60 → 0，买价只从 85 涨到 97（+14%，上限 +40%）。
 * 结果是 500 金 3 天内滚到 12953 金（26 倍），而且这笔钱是零风险的
 * ——54 海里、1 天航程，连补给都不怎么耗。
 *
 * 现在两侧对称：
 *   库存 < 基准（缺货）→ 涨价，最高 +40%（原逻辑不变）
 *   库存 > 基准（过剩）→ 按 1/(1 + 超出比例×0.55) 压价，永远高于 0
 * 系数 0.55 是权衡：库存翻倍（ratio=2）时卖价降到 0.645，
 * 既能把套利利润压到"值得跑但不再暴利"，又不会让正常卖货变成亏损。
 *
 * 声望/特质仍按"除以同一系数"处理（系数 <1 即加价），与买价同源。
 */
export function dynamicSellPrice(pg: { price: number; priceModifier: number }, currentStock: number, baseStock: number, fleet?: Pick<Fleet, 'fame' | 'trait'>, opts?: Parameters<typeof priceMultiplier>[1]): number {
  const stockRatio = baseStock > 0 ? currentStock / baseStock : 1
  const surge = stockRatio <= 1
    ? 1 + (1 - stockRatio) * 0.4
    : 1 / (1 + (stockRatio - 1) * 0.55)

  const mult = priceMultiplier(fleet, opts)
  // 同港买入价（不含 surge 之外任何额外项），用来给卖价兜底
  const buySide = pg.price * pg.priceModifier * surge * mult
  // 声望/特质让卖出更划算：除以同一系数（系数 <1 即加价）
  const raw = pg.price * pg.priceModifier * surge * 0.85 / mult

  /*
   * 【15 号修订：卖价必须永远低于同港买价】
   * 买价是 `× mult`、卖价是 `÷ mult`，两边都朝着"对玩家有利"的方向，
   * 于是 mult 一旦足够小（声望高），除法带来的加价就会吃掉 15% 的价差并反超。
   * 实测：
   *   fame=0    同港卖价 > 买价 的组合 0 / 99
   *   fame=50   **92 / 99**
   *   fame=100  **97 / 99**（哈瓦那丝绸：买 286、卖 336）
   * 玩家因此可以在原地反复买卖赚钱，一步不用挪。
   *
   * 【为什么上限是「买价取整后 − 1」而不是「买价 × 0.95」】
   * 百分比在低价商品上会被四舍五入吃掉：买价 5 时 0.95 倍是 4.75，
   * 卖价四舍五入又回到 5 —— 价差归零。货币的最小单位是 1，那就按 1 保证：
   * 卖价永远比同港买价至少便宜一枚金币。高价商品几乎不受影响，
   * 低价商品则获得明确的"买了立刻卖必亏"。
   */
  const buyRounded = Math.max(1, Math.round(buySide))
  // 下限 1：库存被灌到几十倍基准时 surge 趋近 0，四舍五入会变成 0 价。
  // 白送比"价格低"更危险（0 价买入 = 无限资源）。
  return Math.max(1, Math.min(Math.round(raw), buyRounded - 1))
}

/**
 * 本港不经营某商品时的折价收购比例（相对全局基准价）。
 *
 * 为什么必须有这条退路：商品的经营覆盖极不均匀——香料只在少数东方港口经营、
 * 雪茄只有哈瓦那一处出产（2026-12-12 起塞维利亚高价收，但产地仍只有一处）。
 * 若这里直接拒绝出售，玩家一旦带着这些货离开产地，货舱里就多了一份
 * **永远换不成钱**的死货，白占容量、无法处置。
 */
export const OFFER_PRICE_RATIO = 0.5

/**
 * 商会 90 档「滞销货按底价七折回收」。
 *
 * 原来不经营的货一律按底价五折出清（那是最初的"死货退路"）。
 * 商会最高档把这个比例抬到七折 —— 这不是新机制，是**同一处比例**按声望换一档：
 * 面板与结算都走 selectSellPrice，所以屏幕上写多少、入账就是多少。
 *
 * 只影响"本港不经营的货"（真正的滞销）。本港要的货走 dynamicSellPrice，
 * 不叠这个比例 —— 否则商会 90 会让所有买卖都变一遍，那是另一条特权。
 */
export const GUILD_BUYBACK_REP = 90
export const GUILD_BUYBACK_RATIO = 0.7

/**
 * 兄弟会 30 档「黑市开放：禁运品（武器/奢侈品）溢价收购」。
 *
 * 货物表本来就有 `category`（food / luxury / material / weapon / spice）——
 * 这条特权不需要新维度，只要在**卖价**上按"这是谁的港口 + 这货是不是禁运品"再乘一档。
 *
 * 为什么只加在卖价、不加在买价：黑市是"有人肯收你的违禁品"，不是"卖你便宜货"。
 * 买价给优惠是商会那条线的事，两条混在一起，玩家就说不清哪个声望在起作用。
 */
export const BRETHREN_BLACKMARKET_REP = 30
export const BRETHREN_BLACKMARKET_MUL = 1.15
const BLACKMARKET_CATEGORIES: ReadonlyArray<string> = ['weapon', 'luxury']

function blackMarketMul(
  portId: number,
  category: string,
  factionRep: Partial<Record<string, number>>,
): number {
  if (!BLACKMARKET_CATEGORIES.includes(category)) return 1
  if (portFaction(portId) !== 'brethren') return 1
  return (factionRep.brethren ?? 0) >= BRETHREN_BLACKMARKET_REP ? BRETHREN_BLACKMARKET_MUL : 1
}
function offerRatioFor(guildRep: number): number {
  return guildRep >= GUILD_BUYBACK_REP ? GUILD_BUYBACK_RATIO : OFFER_PRICE_RATIO
}

/**
 * 买入报价 —— 面板显示价与实际结算价的**唯一来源**。
 *
 * 以前 TradePanel 自己抄了一份公式（漏乘 priceMultiplier、也漏掉 surge），
 * 于是面板上写的价和真正结算的价能差到 67 金：玩家照着面板的价做买卖
 * 决策，看到的却不是真实世界。现在面板与结算共用同一个函数，数字不可能再分叉。
 *
 * @returns 单价；null = 本港不经营该商品
 */
export function selectBuyPrice(state: GameState, portId: number, goodId: number): number | null {
  const pg = portGoods.find(p => p.portId === portId && p.goodId === goodId)
  if (!pg) return null
  const stock = state.marketStock[`${portId}:${goodId}`] ?? pg.stock
  return dynamicBuyPrice(pg, stock, pg.stock, state.fleet, priceOpts(state, portId))
}

/**
 * 卖出报价 —— 面板显示价与实际结算价的**唯一来源**。
 *
 * 本港不经营该商品时走折价收购（见 OFFER_PRICE_RATIO），而不是拒绝：
 * 拒绝会让货变成死货，而面板此前却显示着折价和可点的按钮，玩家点了
 * 货不减、钱不加、屏幕毫无反应——那是最坏的一种「数字在骗人」。
 */
/* ───────── 远洋溢价（2026-11-23） ─────────
 *
 * 【它解决什么】实测四档"每航行日净利润"是 近海 3.67 / 中程 1.60 / 远洋 3.00 /
 * 极远 2.06 —— **跑得越远，单位时间赚得越少**，于是最优策略永远是近海倒短，
 * 而《大航海时代》的核心幻想恰恰是远洋。中程那个洼地是价差结构问题（该给中程港
 * 加渴求品），而"远洋越来越不划算"这一条可以用**距离溢价**直接修。
 *
 * 【为什么用起运港】溢价必须对应"这批货真的走了多远"。起运港记在货位上
 * （`CargoItem.fromPortId`），卖的时候用大圆距离算 —— 这是唯一能对得上
 * "我把它从果阿带到了里斯本"的判据。
 *
 * 【曲线】800 海里以内不加（近海倒短不该被奖励）；之后按剩余里程线性上浮，
 * 到 800+4200=5000 海里吃满 +35%。**这条曲线不是拍的**：
 * `npm run sim:economy` 里 A' 门槛800 k=0.35 用的就是 `over/4200`。
 * 代码里的常数必须和模拟脚本里量过的那条一致，否则"量过的"和"发出去的"不是一个东西。
 * 封顶很重要：否则绕半个地球的极端路线会盖过一切其它玩法。
 *
 * 【2026-11-26 复核：实测比值是 0.77×，不是当初的 0.94×】
 * 上线前那次是 0.94，之后数据陆续改过（补渴求品、补象牙需求），可赢利的航线从
 * 626 条涨到 867 条 —— **新进来的多是"加了溢价才勉强为正"的长途**，中位数被拉低。
 * 现在的实测：近海 3.67 / 中程 2.18 / 远洋 2.91 / 极远 2.83 → 0.77×。
 * 这仍然过 R6 的验收线（≥0.75），但**没到 0.90**（"远洋不吃亏"的强目标）。
 * 想拉到 0.99 只需把封顶改成 0.5（近海一分不动、三档全升）—— 但那会让极远
 * 单趟毛利再 +28%，且与"远洋的回报是见闻/图鉴，不是更高单价"这条原则相抵，
 * 所以**先不改**：0.77 是一个"钱略偏近海、内容偏远洋"的取舍，不是 bug。
 */
export const REMOTE_BONUS_FROM_NM = 800
export const REMOTE_BONUS_FULL_NM = 5000
export const REMOTE_BONUS_MAX = 0.35

/** 距离溢价系数（1 = 不加价）。从起运港到卖出港的大圆距离。 */
export function remoteBonusMul(fromPortId: number | undefined, toPortId: number): number {
  if (!fromPortId || fromPortId === toPortId) return 1
  const a = ports.find(p => p.id === fromPortId)
  const b = ports.find(p => p.id === toPortId)
  if (!a || !b) return 1
  const d = haversineNm(a.latitude, a.longitude, b.latitude, b.longitude)
  if (!Number.isFinite(d) || d <= REMOTE_BONUS_FROM_NM) return 1
  const t = Math.min(1, (d - REMOTE_BONUS_FROM_NM) / (REMOTE_BONUS_FULL_NM - REMOTE_BONUS_FROM_NM))
  return 1 + REMOTE_BONUS_MAX * t
}

export function selectSellPrice(state: GameState, portId: number, goodId: number, fromPortIdHint?: number): number | null {
  const good = goods.find(g => g.id === goodId)
  if (!good) return null
  const pg = portGoods.find(p => p.portId === portId && p.goodId === goodId)
  const opts = priceOpts(state, portId)
  if (!pg) {
    /*
     * 本港不收：按全局基准价折价出清。声望/特质系数同样生效
     * （系数 <1 表示对玩家有利，除以它等于折价收得更高）。
     * 比例按商会声望取一档：≥90 是七折（商会替你兜底），否则五折。
     */
    const ratio = offerRatioFor(state.factionRep.guild ?? 0)
    const mk = blackMarketMul(portId, good.category, state.factionRep)
    const origin = fromPortIdHint ?? state.fleet.cargo.find(c => c.goodId === goodId)?.fromPortId
    return Math.round((good.basePrice * ratio * mk * remoteBonusMul(origin, portId)) / priceMultiplier(state.fleet, opts))
  }
  const stock = state.marketStock[`${portId}:${goodId}`] ?? pg.stock
  // 兄弟会地盘上的黑市：武器/奢侈品溢价收购（面板与结算同一个数）
  const mk = blackMarketMul(portId, good.category, state.factionRep)
  /*
   * 溢价只乘在**卖出价**上，且必须走这条唯一出口 —— 面板显示、结算入账、
   * 掮客预览读的都是它（预览传 fromPortIdHint = 买入港，见 recommendDeal）。
   * 少了这条约束，就会出现"面板写 120、入账 100"。
   */
  const origin = fromPortIdHint ?? state.fleet.cargo.find(c => c.goodId === goodId)?.fromPortId
  return Math.round(dynamicSellPrice(pg, stock, pg.stock, state.fleet, opts) * mk * remoteBonusMul(origin, portId))
}

/**
 * 价格档位：给贸易面板上色用。
 *   cheap    —— 该商品在所有经营它的港口里，当前**买价最低**
 *   expensive—— 当前**买价最高**
 *   normal   —— 居中
 */
export type PriceTone = 'cheap' | 'expensive' | 'normal'

/**
 * 某个商品在某个港口的价格档位。
 *
 * 为什么不是「相对全局基准价」：那套语义量过——36 个标绿的条目里只有
 * 9 个（25%）真的是全港最低价，朗姆酒在有的港标绿（6）却还有更便宜的
 * 港（3）。玩家看到绿色就以为「这里买最划算」，实际买贵了一倍。
 * 颜色是玩家用来做决定的信号，必须直接可行动：**绿 = 这里最便宜**。
 *
 * 顶部「本地特产 / 高价收购」提示仍按结构性口径（priceModifier）给，
 * 那是另一种知识（这港产什么、收什么），两者互补不冲突。
 *
 * @returns 该商品在所有港口中的当前买价档位
 */
export function selectPriceTone(state: GameState, portId: number, goodId: number): PriceTone {
  const pg = portGoods.find(p => p.portId === portId && p.goodId === goodId)
  if (!pg) return 'normal'
  const price = selectBuyPrice(state, portId, goodId)
  if (price == null) return 'normal'
  let min = Infinity
  let max = -Infinity
  for (const other of portGoods) {
    if (other.goodId !== goodId) continue
    const q = selectBuyPrice(state, other.portId, goodId)
    if (q == null) continue
    if (q < min) min = q
    if (q > max) max = q
  }
  if (price <= min) return 'cheap'
  if (price >= max) return 'expensive'
  return 'normal'
}

/** 库存回补：与 advanceDay / restAtPort 共用同一套市场节奏 */
function advanceMarketStock(stock: Record<string, number>): Record<string, number> {
  const updated: Record<string, number> = { ...stock }
  for (const pg of portGoods) {
    const key = `${pg.portId}:${pg.goodId}`
    const current = updated[key] ?? pg.stock
    if (current < pg.stock) {
      updated[key] = Math.min(pg.stock, current + GAME_BALANCE.STOCK_RECOVER_PER_DAY)
    }
  }
  return updated
}

/**
 * 生成航线情报：危险等级越高，好天气越少、匪踪与风暴越多。
 * rand 可注入以便测试。
 */
export function generateRouteIntel(route: Route, day: number, rand: () => number = Math.random): RouteIntel {
  const danger = route.dangerLevel
  const jitter = () => (rand() - 0.5) * 0.12
  const clamp01 = (v: number) => Math.max(0.05, Math.min(0.95, v))
  return {
    routeKey: `${route.fromPortId}-${route.toPortId}`,
    fairWeather: clamp01(0.78 - danger * 0.09 + jitter()),
    pirateRisk: clamp01(danger * 0.07 + jitter()),
    stormRisk: clamp01(danger * 0.055 + jitter()),
    boughtDay: day,
  }
}

/**
 * 军官工资结算：够付全扣；不够付则按名单顺序辞退到付得起为止。
 */
export function settleOfficerWages(
  officers: OfficerId[],
  gold: number,
): { officers: OfficerId[]; gold: number; left: OfficerId[] } {
  if (officers.length === 0) return { officers, gold, left: [] }
  const wageOf = (id: OfficerId) => OFFICER_MAP.get(id)?.dailyWage ?? 0
  const totalWage = officers.reduce((sum, id) => sum + wageOf(id), 0)
  if (gold >= totalWage) return { officers, gold: gold - totalWage, left: [] }
  const kept: OfficerId[] = []
  const left: OfficerId[] = []
  let owed = 0
  for (const id of officers) {
    const w = wageOf(id)
    if (owed + w <= gold) {
      kept.push(id)
      owed += w
    } else {
      left.push(id)
    }
  }
  return { officers: kept, gold: Math.max(0, gold - owed), left }
}

/**
 * 竞争船长推进：每 RIVAL_TICK_DAYS 天调用一次。
 * 按性格增长（激进涨钱快、稳健均衡、探险涨声望与发现），
 * 并概率性产生一条见闻——世界在玩家背后继续转动。
 */
export function advanceRivals(rivals: Rival[], day: number): { rivals: Rival[]; news: RivalNews[] } {
  const news: RivalNews[] = []
  const next = rivals.map(r => {
    const rng = Math.random()
    let goldGain = 0
    let fameGain = 0
    let portGain = 0
    if (r.style === 'aggressive') {
      goldGain = 60 + rng * 90
      fameGain = rng < 0.3 ? 1 : 0
      portGain = rng < 0.08 ? 1 : 0
    } else if (r.style === 'steady') {
      goldGain = 35 + rng * 60
      fameGain = rng < 0.4 ? 1 : 0
      portGain = rng < 0.05 ? 1 : 0
    } else {
      goldGain = 10 + rng * 35
      fameGain = 1 + Math.floor(rng * 3)
      portGain = rng < 0.35 ? 1 : 0
    }
    const pool = RIVAL_ACTIONS[r.style]
    /*
     * 【2026-12-15 行动与见闻拆成两次独立掷骰】
     * 原来三件事共用同一个 `rng`：涨钱档位、行动下标 `floor(rng*5)`、以及
     * 「rng < 0.4 才写成见闻」。于是**见闻永远只会抽到 pool[0] / pool[1]**
     * —— 每个对手 5 条行动文案里有 3 条（60%）写了却永远不会出现在「酒馆里传的话」里，
     * 而 player 在册子里读到的传闻永远是同样两句。
     * 现在行动抽签与见闻判定各自掷骰，5 条都进得了传闻。
     */
    const action = pool[Math.floor(Math.random() * pool.length)]
    // 约四成的行动会写成见闻，推送给玩家
    if (Math.random() < 0.4) {
      news.push({
        id: `rival-${r.id}-${day}-${Math.random().toString(36).slice(2, 6)}`,
        day,
        rivalId: r.id,
        text: `${r.name}${action}。`,
      })
    }
    return {
      ...r,
      gold: r.gold + Math.round(goldGain),
      fame: r.fame + fameGain,
      /*
       * 探索数上限 = ports.length。
       * 【为什么不能写 20】港口加到第 21 座（大明广州）之后，这里还写着 20 ——
       * 对手永远差最后一座，座次表上"探索"那一列会永久停在 x/21 的倒数第一格。
       * 玩家看到的是"这些人怎么都到不了"，实际是我们把上限钉死了。
       */
      portsFound: Math.min(ports.length, r.portsFound + portGain),
      lastAction: action,
      lastActionDay: day,
    }
  })
  return { rivals: next, news }
}

/** 一次「被超过」：哪个对手、哪一项、你的数、他的数 */
export interface RivalOvertake {
  rivalId: string
  name: string
  label: string
  mine: number
  theirs: number
}

/**
 * 座次被超过的判据（纯函数，供 advanceDay 与判据共用）。
 *
 * 三项各自比（与 utils/rivalRank 同口径，不合成综合分）：
 * **上一跳之前他不高于你（≤ 你），这一跳之后高于你（> 你）**，才算"被超过"。
 * 之前就已经在你前面的不重复报；从持平到领先算一次（此刻他排到了你前面）。
 * 这是状态转移判据，不存旗标 —— 反复易手就反复报，那正是"座次变了"。
 */
export function rivalOvertakes(
  before: Rival[],
  after: Rival[],
  mine: { gold: number; fame: number; ports: number },
): RivalOvertake[] {
  const metrics: { label: string; mine: number; pick: (r: Rival) => number }[] = [
    { label: '金币', mine: mine.gold, pick: r => r.gold },
    { label: '声望', mine: mine.fame, pick: r => r.fame },
    { label: '探索', mine: mine.ports, pick: r => r.portsFound },
  ]
  const out: RivalOvertake[] = []
  for (const b of before) {
    const a = after.find(r => r.id === b.id)
    if (!a) continue
    for (const m of metrics) {
      if (m.pick(b) <= m.mine && m.pick(a) > m.mine) {
        out.push({ rivalId: a.id, name: a.name, label: m.label, mine: m.mine, theirs: m.pick(a) })
      }
    }
  }
  return out
}

type StoreNotification = GameStore['notifications'][number]
/** 状态补丁：GameState 的局部 + 仅存在于 store 层的字段 */
type StatePatch = Partial<GameState> & Partial<Pick<GameStore, 'notifications' | 'seenHistoricalEvents' | 'lastEventDay' | 'simSpeed' | 'shipPosition' | 'seaOmen' | 'lastOmenDay' | 'debrisSpots' | 'messDay' | 'lastPhenomenonId'>>

/**
 * 成就检查 + 兑现（横幅 + 通知 + 入账）。
 * 在关键动作后调用；返回需要合并进 state 的增量。
 */
function grantAchievements(state: GameState & { notifications?: StoreNotification[] }): StatePatch | null {
  const unlocked = checkAchievements(state)
  if (unlocked.length === 0) return null
  unlocked.forEach(a => {
    useFxStore.getState().fx(
      { kind: 'banner', tone: 'gold', text: `🏆 ${a.title}`, sub: a.description },
      'milestone',
    )
    useFxStore.getState().cue('milestone')
  })
  return {
    achievements: [...state.achievements, ...unlocked.map(a => a.id)],
    notifications: [
      ...(state.notifications ?? []),
      ...unlocked.map(a => ({
        id: `achievement-${a.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'achievement' as const,
        title: `🏆 成就解锁 · ${a.title}`,
        message: a.description,
        timestamp: Date.now(),
      })),
    ],
  }
}

/**
 * 航路里程碑：到港后检查"是不是第一次踏上某个地理节点"。
 *
 * 【为什么挂在 withAchievements 里】
 * discoverPort 有**三个** return 分支（首次发现 / 每 5 港 / 普通到港），
 * 若各写一遍，任何一处漏掉就表现为"某条航路永远不结算"，而且极难发现。
 * 这个函数只看 `discoveredPorts` 的**前后差集**，所以不管补丁从哪个分支来都能算对。
 */
function grantVoyageMilestones(
  state: GameState & { notifications?: StoreNotification[] },
  patch: StatePatch,
): StatePatch | null {
  const after = (patch.discoveredPorts as number[] | undefined) ?? state.discoveredPorts
  const reached = newlyReached(state.discoveredPorts, after)
  if (reached.length === 0) return null
  const gold = reached.reduce((s, m) => s + m.reward.gold, 0)
  const fame = reached.reduce((s, m) => s + m.reward.fame, 0)
  const baseFleet = (patch.fleet as typeof state.fleet | undefined) ?? state.fleet
  reached.forEach(m => {
    useFxStore.getState().fx(
      { kind: 'banner', tone: 'gold', text: `⚓ ${m.title}`, sub: `+${m.reward.gold} 金 · +${m.reward.fame} 声望` },
      'milestone',
    )
    useFxStore.getState().cue('milestone')
  })
  return {
    fleet: { ...baseFleet, gold: baseFleet.gold + gold, fame: baseFleet.fame + fame },
    notifications: [
      ...((patch.notifications as StoreNotification[] | undefined) ?? state.notifications ?? []),
      ...reached.map(m => ({
        id: `voyage-${m.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'achievement' as const,
        title: `⚓ 航路 · ${m.title}`,
        message: `${m.why}（+${m.reward.gold} 金，+${m.reward.fame} 声望）`,
        timestamp: Date.now(),
      })),
    ],
  }
}

/** 检查并返回成就增量（供 set 回调合并） */
function withAchievements(state: GameState & { notifications?: StoreNotification[] }, patch: StatePatch): StatePatch {
  const grant = grantAchievements({ ...state, ...patch })
  const merged = grant ? { ...patch, ...grant } : patch
  const voyage = grantVoyageMilestones(state, merged)
  return voyage ? { ...merged, ...voyage } : merged
}

/**
 * 三条并列阈值 → 三页**称号**。
 *
 * 【为什么不再返回一句结局文案】
 * 原来是 `checkVictory` 命中就把 gamePhase 改成 'gameover'，弹全屏、停 rAF、
 * 玩家只能「重新起航」。可这三条都是单调可加的累积阈值、horizon 无穷，
 * 于是「通关」只是在玩家最想继续开船的那一刻把他踢出去。
 * 现在命中只写一页日志 + 一条横幅，claimedVictories 保证不重领，航行继续。
 *
 * 【为什么返回数组】同一次 advanceDay 可能同时跨过两条阈值（例如直航东方
 * 既点亮全部港口又攒够金币），分两天领完只会让人莫名其妙。
 *
 * "完成全部任务"按任务总数动态判定，随任务线扩充自动生效。
 * 参观模式跳过这一条：只看世界的人不该被"任务做完没"算成就。
 */
function checkVictories(state: GameState): VictoryClaim[] {
  const claimed = new Set(state.claimedVictories)
  const out: VictoryClaim[] = []
  /*
   * 分母取 `ports.length`，不取常量：加了第 21 座（广州）之后，
   * 常量还写着 20 —— 玩家走到第 20 座就领「海图尽头的船长」，
   * 而地图上明明还剩一座没去过。称号写着"都靠过一次"，就不该有一次没靠过。
   */
  if (!claimed.has('all_ports') && state.discoveredPorts.length >= ports.length) {
    out.push({
      key: 'all_ports',
      name: '海图尽头的船长',
      desc: `${ports.length} 座港口都靠过一次，海图上再没有你没见过的岸。`,
    })
  }
  if (!claimed.has('all_tasks') && state.completedTasks.length >= tasks.length && state.gameMode !== 'visitor') {
    out.push({
      key: 'all_tasks',
      name: '传闻写满的人',
      desc: `${tasks.length} 段冒险全写进了册子。酒馆里再没人说"这事儿没人办成过"。`,
    })
  }
  if (!claimed.has('rich') && state.fleet.gold >= GAME_BALANCE.VICTORY_GOLD) {
    out.push({
      key: 'rich',
      name: '两万金币的船队',
      desc: '账房先生换了第三本账簿。珍宝舰队回港那天，码头上看的是你的帆。',
    })
  }
  return out
}

export const useGameStore = create<GameStore>()(
  persist(
    (set, get) => ({
      ...initialGameState,
      activePanel: null,
      tutorialStep: -1,
      showHelp: false,
      notifications: [],
      seenHistoricalEvents: [],
      simSpeed: 3,
      shipPosition: null,
      lastEventDay: 0,
      seaOmen: null,
      lastPhenomenonId: null,
      lastOmenDay: -99,
      debrisSpots: [],
      messDay: -1,

      setWaypoint: (waypoint) => set({ waypoint }),
      setSimSpeed: (speed) => set({ simSpeed: speed }),
      setShipPosition: (pos) => set({ shipPosition: pos }),

      /*
       * 【两段走：先把目的地立起来，再算航线】
       *
       * 原来这里是 `set((state) => {...routeFacts...})` 一路同步做完。
       * 实测（生产构建 1440×900、Intel 核显、CPU ×1）：一次跨洋点击
       * shell 167ms / 长任务 183ms —— 点下去将近 0.2 秒里主线程被占满，
       * 连点击的按下态都画不出来；同一目标几何已缓存时是 46ms / 0ms，
       * 证明这 183ms 就是那一条 A*（utils/seaRoute 两段式搜索）。
       *
       * 所以拆成两段：
       *   ① 本函数立刻写 `{ waypoint, route: null }` —— 出航计划面板当帧就开，
       *      玩家点下去马上有回应；
       *   ② A* 排到"这一帧画完之后"再跑（rAF → setTimeout），算完把 route 填进去。
       *
       * 【为什么不是 setTimeout 而是 rAF→setTimeout】rAF 回调跑在**绘制之前**，
       * 直接在里面算等于没让出绘制；套一层宏任务才会在绘制之后执行。
       * 另有一条 300ms 兜底：后台标签页不跑 rAF，面板不能永远停在「正在测算」。
       *
       * **数字没变**：距离/风向/现象仍是 routeFacts 一次算出来的，
       * 只是从"点击栈里"挪到"这一帧之后"。面板在 route 为 null 时不算任何账。
       */
      sailToWaypoint: (waypoint) => {
        const state = get()
        if (state.fleet.isSailing || state.pendingVoyage) return

        const originLat: number | null = state.fleet.currentPortId
          ? (ports.find(p => p.id === state.fleet.currentPortId))?.latitude ?? null
          : state.shipPosition?.[0] ?? null
        const originLng: number | null = state.fleet.currentPortId
          ? (ports.find(p => p.id === state.fleet.currentPortId))?.longitude ?? null
          : state.shipPosition?.[1] ?? null

        if (originLat == null || originLng == null) return

        // 这一份对象就是"本次计划"的身份：取消或改点别处之后，算完的账不会贴错地方
        const plan: { waypoint: Waypoint; route: Route | null } = { waypoint, route: null }
        set({
          pendingVoyage: plan,
          shipPosition: state.shipPosition ?? [originLat, originLng],
        })

        const compute = () => {
          // 玩家已经取消 / 改点了别处 —— 这次算出来的账不该贴到新目的地上
          if (get().pendingVoyage !== plan) return
          // 航线距离用**实际路径长度**（大圆 + 避让陆地后的弧长），而不是两点直线距离。
          //
          // 为什么：船真正走的就是这条路径。若预估按直线距离算、
          // 实际按路径长度走，抵达时总会比预估多走一点——
          // 玩家看到的「还剩 3 天」和实际差半天，这种偏差日积月累就成了
          // 「数字在骗人」。现在预估与结算同源。
          //
          // 弧长与风向统一走 utils/voyage.routeFacts：主屏常驻的「下一站」
          // 指引报的就是这个数，两处各算一遍必然对不上（实测塞维利亚→埃尔米纳
          // 大圆 1956 海里 / 实际 2917 海里，差 49%）。
          const now = get()
          const { distanceNm, windFavor, phenomenonFactor } = routeFacts(
            [originLat, originLng],
            [waypoint.latitude, waypoint.longitude],
            // 带当前游戏日：印度洋的风半年反向，这一趟顺不顺要看季风
            now.fleet.day,
            // 已识得的航路：拾到迪亚士的石十字之后，风暴带不再拖慢这一趟
            now.knownPassages,
          )
          const customRoute: Route = {
            id: -(Date.now()),
            fromPortId: now.fleet.currentPortId ?? 0,
            toPortId: waypoint.portId ?? 0,
            distance: distanceNm,
            dangerLevel: dangerLevelFromDistance(distanceNm),
            windFavor,
            phenomenonFactor,
          }
          // 只生成计划——真正起航前玩家要评估补给、选航速、（可选）买情报
          set((s) => (s.pendingVoyage === plan ? { pendingVoyage: { waypoint, route: customRoute } } : s))
        }

        let fired = false
        const fire = () => { if (fired) return; fired = true; compute() }
        window.requestAnimationFrame(() => { window.setTimeout(fire, 0) })
        window.setTimeout(fire, 300)
      },

      confirmDeparture: () => set((state) => {
        // 出航是"要用事件表"的那一刻 —— 在这里预取，绝不早于首屏
        void preloadEventPool()
        const pending = state.pendingVoyage
        // route 仍为 null = 那一条 A* 还没算完（见 sailToWaypoint 的两段走）。
        // 此刻升起旗帜，currentRoute 会是一条没有航程的航线 —— 一律等它算完。
        if (!pending || !pending.route || state.fleet.isSailing) return state
        // 航段数按「基准天数」算一次就固定——否则玩家一路抢行，
        // 总天数变了段数跟着变，底栏的「第 N 段」会跳。
        const baselineDays = calculateSailingDays(pending.route, state.fleet, state.officers)
        const total = segmentCountFor(baselineDays)
        // 航段按**距离均分**：距离是确定的，天数会随方针漂移。
        const segmentNm = pending.route.distance / total
        const hazard = hazardLabel(pending.route.dangerLevel, state.weather.kind)
        /*
         * 参观模式：出航不进入航段抉择，直接开船。
         *
         * 「出航即进入第 0 段的抉择」对船长模式是好的（第一件事就是做决定），
         * 但对"只看，不被逼着做任何事"的参观模式来说，第一秒就被拦一次。
         * 这里连同后面的 syncSegmentBoundary 一起分流：
         * 参观模式全程不产生 pendingSegment，也就不弹抉择、不弹操舵。
         */
        const isVisitor = state.gameMode === 'visitor'
        /*
         * 短途免仪式：1 天以内的航程不弹方针、不弹操舵。
         * 塞维利亚⇄加的斯 54 海里、1 天，来回都要走三件套；
         * 空船回程那趟什么都还没发生，却要连按三次。
         *
         * 【之前试过、失败了，现在才敢再试】
         * 上一版加这个直接让船在 47% 处触礁——根因是航线的子步采样擦过岬角一格
         * 陆地掩码（见 utils/sailStep 的说明）。那个 bug 修好之后这条才成立。
         */
        const isShortHop = baselineDays <= 1
        return {
          pendingVoyage: null,
          currentRoute: pending.route,
          routeProgress: 0,
          // 航线起点 = 出航时的船位。地图画整条航线，船沿同一条走。
          routeOrigin: state.shipPosition ? [state.shipPosition[0], state.shipPosition[1]] : null,
          waypoint: pending.waypoint,
          shipPosition: state.shipPosition,
          fleet: { ...state.fleet, isSailing: true, currentPortId: null },
          segmentCount: total,
          segmentIndex: 0,
          // 出航即进入第 0 段的抉择：让玩家第一件事就是做决定，
          // 而不是先看十几秒空转。
          //
          // 【试过的东西，别重做】曾让"≤1 天的短途"跳过这段仪式（少两次弹层），
          // 实测船会在航程 47% 处**触礁搁浅**——塞维利亚在河口，船贴着海岸跑，
          // 稳态速度下的子步采样会踩进陆地掩码；而原来"停下来选方针"恰好把它遮住了。
          // 那是航行几何的问题，不是节奏问题，所以这一项已回退。
          stance: state.stance,
          pendingSegment: isVisitor || isShortHop ? null : {
            index: 0,
            total,
            hazard,
            segmentNm,
            remainingNm: pending.route.distance,
            daysLeft: baselineDays,
          },
          gamePhase: isVisitor || isShortHop ? 'playing' : 'segment',
        }
      }),

      chooseStance: (stanceId) => set((state) => {
        if (!state.pendingSegment) return state
        const profile = STANCES[stanceId]
        // 姿态的士气代价在选定时立刻兑现——
        // 「抢行更累」必须马上疼，不能等到段末才结算。
        /*
         * 折算走 effectiveDelta：总账（SegmentDecision / VoyagePlanModal 的
         * 「士气」一栏）用的是同一个函数，士气 2 时两边都是 −2 而不是 −3。
         */
        const dMorale = effectiveDelta(state.fleet.morale, profile.moraleDelta, { min: 0, max: GAME_BALANCE.MORALE_MAX })
        const newMorale = state.fleet.morale + dMorale
        const nextFleet = { ...state.fleet, morale: newMorale }

        // 段末兑现反馈：让玩家看见自己选了什么
        useFxStore.getState().fx({
          kind: 'banner',
          tone: profile.tone === 'hot' ? 'gold' : profile.tone === 'calm' ? 'safe' : 'plain',
          text: `${profile.icon} ${profile.name}`,
          sub: profile.hint,
        }, 'sail')

        return {
          stance: stanceId,
          pendingSegment: null,
          fleet: nextFleet,
          // 选完方针 → 第一段强制操舵，之后改为船上「亲手掌舵」按钮召唤。
          //
          // 原设计是"每段必弹"：因为操舵曾是可选加分项，而它恰恰是最容易被
          // 跳过的环节。方向没错，但**每段都弹**把一份加分项变成了每段一次的
          // 门槛——2~4 段的航程就是 2~4 次全屏打断。
          //
          // 现在：第 0 段必弹（保证每个玩家都试过这个环节），
          // 之后段不再自动弹，改由船上的按钮随时召唤（requestHelm）。
          // 想玩的人一秒钟就能开，不想玩的人不会被拦。
          //
          // 【参观模式】完全不弹，也不进 helm 阶段。
          pendingHelm: state.gameMode === 'visitor' || state.pendingSegment.index > 0
            ? null
            : { segmentIndex: state.pendingSegment.index },
          gamePhase: state.gameMode === 'visitor' || state.pendingSegment.index > 0 ? 'playing' : 'helm',
        }
      }),

      syncSegmentBoundary: (progress) => set((state) => {
        if (!state.fleet.isSailing || state.pendingSegment) return state
        if (state.segmentCount <= 0) return state
        // **逐段推进**：每次只跨一段。
        //
        // 之前用 segmentIndexFor(progress, count) 直接算出「当前进度落在第几段」，
        // 高速下一帧跨过好几段时会把玩家直接推到第 4 段，
        // 中间两段的抉择被完全跳过——航段抉择的核心机制就废了。
        // 现在每次只推进到「下一段的起点」，弹一次抉择，等玩家选完再走。
        const nextIndex = state.segmentIndex + 1
        if (nextIndex >= state.segmentCount) return state
        const boundary = nextSegmentBoundary(state.segmentIndex, state.segmentCount)
        if (progress < boundary) return state
        const route = state.currentRoute
        if (!route) return state

        /*
         * 参观模式：不做航段抉择，直接推进段号继续走。
         *
         * 一次远航有 2~4 段，每段都会弹「抢行 / 按部就班 / 谨慎」。
         * 对只想沿海岸线看看的人来说，这是每段一次的拦截；而且这个选择
         * 对他没有后果——参观模式不扣粮水、耐久下限 1、不判胜负。
         *
         * 【为什么在 store 里分流，而不是在 UI 里自动点按钮】
         * 先试过在 SegmentDecision 里用 effect + setTimeout 自动 chooseStance，
         * 实测没生效：这个流程的时序由航行循环驱动，UI 层的延时提交
         * 会被帧循环挤掉。而"参观模式没有航段抉择"本来就是状态层的语义，
         * 放在这里既准确又不会和渲染时序打架。
         *
         * 方针保持上一次的选择（初始是 steady），不重置。
         */
        if (state.gameMode === 'visitor') {
          return { segmentIndex: nextIndex }
        }


        const totalNm = route.distance
        // 剩余航程 = 总距离 × (1 − 进度)；本段按距离均分
        const remainingNm = Math.max(0, Math.round(totalNm * (1 - Math.min(1, Math.max(0, progress)))))
        const segmentNm = totalNm / state.segmentCount
        // 剩余天数按**当前方针**估算（方针改变航速，天数会变）
        const stanceMul = STANCES[state.stance].speedMul
        const weatherMul = WEATHER_INFO[state.weather.kind].sailMul * weatherFavorFactor(state.weather.kind)
        const nmPerDay = dailyDistanceNm(state.fleet, state.officers, route.windFavor, stanceMul, weatherMul)
        const daysLeft = nmPerDay > 0 ? Math.max(0, Math.ceil(remainingNm / nmPerDay)) : 0
        /*
         * 【方针只问一次：出航时那一次就是唯一一次】
         *
         * 实测过新玩家的第一分钟：到地图后 12 秒内被 7 个全屏层打断
         * （出航计划 → 方针 1/2 → 操舵 → 方针 2/2 …），75 秒里一分钱没进账。
         * 4399 那一类游戏从不这样——**同一类问题不反复问**。
         *
         * 但也不能一句话不问：玩家需要知道"我现在走到哪了、还剩几天"。
         * 所以**跨段一律不再弹**，只留一条飘字（不打断、不遮挡）；
         * 想知道细节或改主意，船上有常驻的「方针」按钮随时点开。
         *
         * 【为什么不是"跨第一次还问一下"】
         * 第一版写的是 nextIndex > 1 才跳过，结果 2 段航线照样问两次
         * （出航时第 0 段 + 第一次跨段第 1 段）—— 实测弹层数一个没少。
         * 常见的短途本来就是 2 段，"只问一次"必须字面兑现。
         *
         * 决策权没有减少，只是从"你必须回答"变成"你想问就看"。
         */
        if (nextIndex >= 1) {
          useFxStore.getState().fx(
            {
              kind: 'float',
              tone: 'plain',
              text: `第 ${nextIndex + 1} 段`,
              sub: `剩 ${daysLeft} 天 · ${STANCES[state.stance].name}`,
            },
            'sail',
          )
          return { segmentIndex: nextIndex }
        }

        return {
          segmentIndex: nextIndex,
          pendingSegment: {
            index: nextIndex,
            total: state.segmentCount,
            hazard: hazardLabel(route.dangerLevel, state.weather.kind),
            segmentNm,
            remainingNm,
            daysLeft,
          },
          gamePhase: 'segment',
        }
      }),

      cancelVoyage: () => set({ pendingVoyage: null }),

      requestHelm: () => set((state) => {
        if (!state.fleet.isSailing || state.pendingHelm) return state
        if (state.gameMode === 'visitor') return state
        // 只允许在正常航行时召唤：事件 / 抉择 / 出航计划期间不该插队
        if (state.gamePhase !== 'playing') return state
        return { pendingHelm: { segmentIndex: state.segmentIndex }, gamePhase: 'helm' }
      }),

      openStancePicker: () => set((state) => {
        const route = state.currentRoute
        if (!route || !state.fleet.isSailing) return state
        if (state.pendingSegment || state.pendingHelm) return state
        if (state.gameMode === 'visitor') return state
        if (state.gamePhase !== 'playing') return state

        // 与 syncSegmentBoundary 用同一套算法，否则面板里的"剩几天"会是假的
        const progress = Math.min(1, Math.max(0, state.routeProgress))
        const remainingNm = Math.max(0, Math.round(route.distance * (1 - progress)))
        const stanceMul = STANCES[state.stance].speedMul
        const weatherMul = WEATHER_INFO[state.weather.kind].sailMul * weatherFavorFactor(state.weather.kind)
        const nmPerDay = dailyDistanceNm(state.fleet, state.officers, route.windFavor, stanceMul, weatherMul)
        const daysLeft = nmPerDay > 0 ? Math.max(0, Math.ceil(remainingNm / nmPerDay)) : 0

        return {
          pendingSegment: {
            index: state.segmentIndex,
            total: state.segmentCount,
            hazard: hazardLabel(route.dangerLevel, state.weather.kind),
            segmentNm: route.distance / Math.max(1, state.segmentCount),
            remainingNm,
            daysLeft,
          },
          gamePhase: 'segment',
        }
      }),

      buyRouteIntel: () => set((state) => {
        const pending = state.pendingVoyage
        /*
         * 随船学者：「航线情报半价」。perk 的另一半（发现类事件 +20%）
         * 在 utils/eventEngine 里——两半都在，才叫"这条 perk 生效了"。
         */
        const hasScholar = state.crewRoster.some(m => m.id === 'scholar')
        // 显示与结算同源（utils/crewPerks.intelCost）——面板上的价钱就是这里扣的价钱
        const price = intelCost(hasScholar, state.factionRep.scholars ?? 0)
        // route 为 null = 航段还在算（两段走的中间态），此刻没有可卖的情报
        if (!pending || !pending.route || state.fleet.gold < price) return state
        const { route } = pending
        const key = `${route.fromPortId}-${route.toPortId}`
        const existing = state.routeIntel[key]
        // 有效期内的情报无需重复购买
        if (existing && state.fleet.day - existing.boughtDay < GAME_BALANCE.INTEL_VALID_DAYS) return state
        const intel = generateRouteIntel(route, state.fleet.day)
        return {
          fleet: { ...state.fleet, gold: state.fleet.gold - price },
          routeIntel: { ...state.routeIntel, [key]: intel },
          notifications: [...state.notifications, {
            id: `intel-${key}-${Date.now()}`,
            type: 'discovery' as const,
            title: '🗺️ 航线情报已入手',
            message: '老船长在桌上铺开海图，把这一带的风暴与匪踪都指给了你看。',
            timestamp: Date.now(),
          }],
        }
      }),

      recruitOfficer: (id) => set((state) => {
        if (state.officers.includes(id)) return state
        /*
         * 必须靠港才招得到 —— 与 `recruitCrewMember` 同一条规矩：
         * **数据是唯一规则**，不只靠面板的 isAtPort 过滤。
         * 少了这一行，任何新入口（剧情、存档回放、以后的手册页）都能在
         * 大洋中间把酒馆里的领航员叫上船。（2026-11-30 补，此前只有面板挡着。）
         */
        if (!state.fleet.currentPortId || state.fleet.isSailing) return state
        const def = OFFICER_MAP.get(id)
        if (!def || state.fleet.gold < def.hireCost) return state
        return withAchievements(state, {
          fleet: { ...state.fleet, gold: state.fleet.gold - def.hireCost },
          officers: [...state.officers, id],
          notifications: [...state.notifications, {
            id: `officer-${id}-${Date.now()}`,
            type: 'achievement' as const,
            title: `${def.icon} ${def.name}加入舰队`,
            message: `${def.effect}（日薪 ${def.dailyWage} 金币）`,
            timestamp: Date.now(),
          }],
        })
      }),

      recruitCrewMember: (id) => set((state) => {
        if (state.crewRoster.some(m => m.id === id)) return state
        if (!state.fleet.currentPortId || state.fleet.isSailing) return state
        const def = CREW_CHAR_MAP.get(id)
        if (!def || state.fleet.gold < def.hireCost) return state
        /*
         * 有 portId 的人只在那个港口招得到。
         *
         * 面板已经按港口筛过一遍了，这里再挡一次是让**数据成为唯一规则**：
         * 以后无论是剧情、存档回放还是别的入口调这个 action，
         * 都不可能出现"在果阿雇到塞维利亚的丝绸商"。
         */
        if (def.portId !== undefined && def.portId !== state.fleet.currentPortId) return state
        const member: CrewMember = {
          id,
          loyalty: GAME_BALANCE.CREW_LOYALTY_START,
          hiredDay: state.fleet.day,
        }
        return withAchievements(state, {
          fleet: { ...state.fleet, gold: state.fleet.gold - def.hireCost },
          crewRoster: [...state.crewRoster, member],
          notifications: [...state.notifications, {
            id: `crew-${id}-${Date.now()}`,
            type: 'achievement' as const,
            title: `${def.icon} ${def.name}（${def.title}）上了你的船`,
            message: def.origin,
            timestamp: Date.now(),
          }],
        })
      }),

      changeCourse: (waypoint) => set((state) => {
        if (!state.fleet.isSailing) return state

        const currentPos = state.shipPosition
        if (!currentPos) return state

        // 与 sailToWaypoint 同口径：距离取实际路径长度
        const geom = getRouteGeometry(
          [currentPos[0], currentPos[1]],
          [waypoint.latitude, waypoint.longitude],
        )
        const distanceNm = geom.totalNm
        const dangerLevel = dangerLevelFromDistance(distanceNm)
        // 风 × 洋流（不含现象）
        const windFavor = windFavorForRoute(
          [currentPos[0], currentPos[1]], [waypoint.latitude, waypoint.longitude], state.fleet.day, geom.points,
        )
        // 季节现象单独一项：改道是一条新航线，"这一季这片水"要重新算
        const phenomenonFactor = routePhenomenonFactor(geom.points, state.fleet.day, state.knownPassages)

        const customRoute: Route = {
          id: -(Date.now()),
          fromPortId: state.currentRoute?.fromPortId ?? 0,
          toPortId: waypoint.portId ?? 0,
          distance: Math.round(distanceNm),
          dangerLevel,
          windFavor,
          phenomenonFactor,
        }

        return {
          currentRoute: customRoute,
          routeProgress: 0,
          // 中途改道：从船的当前位置重新起算一条新航线
          routeOrigin: [currentPos[0], currentPos[1]],
          waypoint,
        }
      }),

      initGame: (trait, mode = 'captain', nationId) => {
        /*
         * 开局国别：出发港、船名、士气、船员写在 `createStartingFleet(nation)` 里；
         * 这里补两件**只能在这一层做**的事：
         *   ① `discoveredPorts` 必须是你的母港（否则地图上你的家是"未发现"）；
         *   ② 起手声望（`start.faction`）——王室认葡萄牙、兄弟会认英格兰。
         */
        const nation = nationById(nationId ?? DEFAULT_NATION)
        const startPort = ports.find(p => p.id === nation.portId) ?? ports.find(p => p.id === 6)
        set({
          fleet: { ...createStartingFleet(nation.id), trait: trait ?? DEFAULT_TRAIT },
          currentRoute: null,
          routeProgress: 0,
          routeOrigin: null,
          waypoint: null,
          shipPosition: startPort ? [startPort.latitude, startPort.longitude] : null,
          segmentCount: 0,
          segmentIndex: 0,
          stance: 'steady',
          pendingSegment: null,
          pendingHelm: null,
          helmAdvance: null,
          completedTasks: [],
          activeTasks: [],
          eventLog: [],
          discoveredPorts: [nation.portId],
          /*
           * 开局即写一页「启程」。实测过：不加这一页，新档册子是 0 页 ——
           * 而"回来有东西等你"是这个游戏唯一的留存承诺，第一天空着等于没承诺。
           */
          logbook: [makeDepartureEntry(nation.portId)].filter((e): e is NonNullable<typeof e> => e != null),
          currentEvent: null,
          gamePhase: 'playing',
          activePanel: null,
          // 参观模式**不弹教学**：只想看看世界的人，一上来就被 10 步引导
          // 按着走一遍，是本作最劝退的开局。船长模式才需要教。
          tutorialStep: mode === 'visitor' ? -1 : 0,
          showHelp: false,
          notifications: [],
          seenHistoricalEvents: [],
          simSpeed: 3,
          marketStock: createInitialMarketStock(),
          seenMarketTips: [],
          victoryDay: null,
          eventFlags: {},
          recentEvents: [],
          stats: createInitialStats(),
          achievements: [],
          lastEventDay: 0,
          pendingVoyage: null,
          routeIntel: {},
          rivals: RIVALS.map(r => ({ ...r })),
          rivalNews: [],
          officers: [],
          factionRep: { ...createInitialFactionRep(), ...nation.start.faction },
          crewRoster: [],
          notoriety: createInitialNotoriety(),
          weather: createInitialWeather(),
          dialogueSeen: [],
          gameMode: mode,
          nation: nation.id,
          collectedLegends: [],
          storyDone: [],
          lastTributeDay: -99,
          tributes: 0,
        })
        /*
         * 海图的初始视野默认钉在伊比利亚（[34,-9]，见 useMapStore）。
         * 从广州出海的那一局如果不跟着挪，玩家会看到"船在亚洲、镜头在大西洋"——
         * 一开局就看不见自己的船。所以开局把视野直接摆到母港上。
         * 只在这一处设：之后玩家自己拖到哪儿，就留在哪儿（不做跟随）。
         */
        if (startPort) useMapStore.getState().setCenter([startPort.latitude, startPort.longitude])
      },

      setCurrentEvent: (event) => {
        // 事件开场：按事件场景选择环境音效（炮击/雷声等），让画面与声音同源
        const cue = EVENT_SCENE_CUE[event.sceneKey ?? '']
        if (cue) useFxStore.getState().cue(cue)
        set({ currentEvent: event, gamePhase: 'event' })
      },
      clearCurrentEvent: () => set({ currentEvent: null, gamePhase: 'playing' }),

      selectRoute: (route) => set((state) => {
        let actualRoute = route
        if (state.fleet.currentPortId === route.toPortId && state.fleet.currentPortId !== route.fromPortId) {
          actualRoute = { ...route, fromPortId: route.toPortId, toPortId: route.fromPortId }
        }
        const fromPort = ports.find(p => p.id === actualRoute.fromPortId)
        const toPort = ports.find(p => p.id === actualRoute.toPortId)
        // 预定义航线也走真实航路：弧长 / 风 / 季节现象与自定义航线、任务卡同源。
        // 【原来只重算了 windFavor】distance 仍是 routes.ts 的静态值（塞维利亚→哈瓦那
        // 3800，实际 A* 弧长 4121），phenomenonFactor 缺省 1 → 季风与现象不生效，
        // 底栏「剩余 N 天」与出航前的预估对不上。现在整份 facts 一起覆盖。
        const facts = fromPort && toPort
          ? routeFacts([fromPort.latitude, fromPort.longitude], [toPort.latitude, toPort.longitude], state.fleet.day, state.knownPassages)
          : null
        return {
          currentRoute: facts
            ? { ...actualRoute, distance: facts.distanceNm, windFavor: facts.windFavor, phenomenonFactor: facts.phenomenonFactor }
            : { ...actualRoute },
          routeProgress: 0,
          // 航线起点 = 出发港坐标
          routeOrigin: fromPort ? [fromPort.latitude, fromPort.longitude] : null,
          shipPosition: fromPort ? [fromPort.latitude, fromPort.longitude] : state.shipPosition,
          waypoint: toPort ? { latitude: toPort.latitude, longitude: toPort.longitude, name: toPort.nameCn, portId: toPort.id } : null,
          fleet: { ...state.fleet, isSailing: true, currentPortId: null },
        }
      }),

      advanceDay: () => {
        const state = get()
        if (state.gamePhase !== 'playing') return

        const { fleet } = state
        const newDay = fleet.day + 1

        let newFleet = { ...fleet, day: newDay }
        let newGamePhase: GameState['gamePhase'] = 'playing'
        let newCurrentEvent: GameEvent | null = null
        let newNotifications = [...state.notifications]
        let newSeenHistoricalEvents = state.seenHistoricalEvents
        let newMarketStock = state.marketStock
        let newSimSpeed = state.simSpeed
        let newStats = { ...state.stats }
        let newEventFlags = state.eventFlags
        // 最近触发过的事件 id（防重复的滑动窗口，见 eventEngine.RECENT_EVENT_WINDOW）
        let newRecentEvents = state.recentEvents
        // 海上异闻（纯氛围）：这一天有没有"看见点什么"
        let newSeaOmen: GameStore['seaOmen'] = state.seaOmen ?? null
        /** 结算后船所在的现象 id（写回 store，用来判"下一次是不是换了一片水"） */
        let newPhenomenonId: string | null = state.lastPhenomenonId ?? null
        let newLastOmenDay = state.lastOmenDay ?? -99
        // 海面漂流物：每天可能漂来一个、旧的自然漂走（见 utils/seaDebris）
        let newDebris = state.debrisSpots ?? []

        /**
         * 参观模式：**只看，不受苦**。
         *
         * 具体说：不吃不喝（不扣粮水）、不会因为断粮士气崩、
         * 船体不会被啃到报废。这里不是把难度调低，而是把
         * "生存压力"整个拿掉——只想看看这张海图的人，
         * 不该被一根粮草的余量逼着做决定。
         *
         * 事件造成的金币/士气/耐久变化**照常显示**（数字仍然是真的），
         * 只是不再有"归零即结束"的死亡线。
         */
        const isVisitor = state.gameMode === 'visitor'

        // 军官工资结算：付不起全员工资时，按名单顺序辞退到付得起为止
        let newOfficers = state.officers
        if (newOfficers.length > 0) {
          const settled = settleOfficerWages(newOfficers, newFleet.gold)
          newOfficers = settled.officers
          newFleet = { ...newFleet, gold: settled.gold }
          for (const id of settled.left) {
            newNotifications = [...newNotifications, {
              id: `officer-left-${id}-${newDay}`,
              type: 'warning' as const,
              title: `${OFFICER_MAP.get(id)?.name ?? '军官'}离船了`,
              message: '付不起薪水的人才留不住——他在下一个港口放下了行李。',
              timestamp: Date.now(),
            }]
          }
        }

        // 港内：消耗极低但仍存在（船员上岸自给一部分），库存缓慢回补
        if (!fleet.isSailing && !isVisitor) {
          const consumption = calculateDailyConsumption(fleet)
          const newFood = Math.max(0, fleet.food - Math.ceil(consumption.food / 4))
          const newWater = Math.max(0, fleet.water - Math.ceil(consumption.water / 4))
          newFleet = { ...newFleet, food: newFood, water: newWater }
        }

        // 库存回补
        newMarketStock = advanceMarketStock(newMarketStock)

        // 天候推移（环境线的时钟）：位置取航行中的船位，港内取所在港口
        let newWeather = state.weather
        {
          let wLat: number | null = null
          let wLng: number | null = null
          if (fleet.isSailing) {
            wLat = state.shipPosition?.[0] ?? null
            wLng = state.shipPosition?.[1] ?? null
          } else {
            const curPort = ports.find(p => p.id === fleet.currentPortId)
            wLat = curPort?.latitude ?? null
            wLng = curPort?.longitude ?? null
          }
          if (wLat != null && wLng != null) {
            const beforeKind = newWeather.kind
            newWeather = advanceWeather(newWeather, newDay, wLat, wLng, prevailingWindBearing(wLat))
            if (newWeather.kind !== beforeKind && (isNotableWeather(newWeather.kind) || isNotableWeather(beforeKind))) {
              newNotifications = [...newNotifications, {
                id: `weather-${newDay}`,
                type: 'warning' as const,
                title: '天候变化',
                message: weatherChangeMessage(newWeather),
                timestamp: Date.now(),
              }]
              // 声音跟着天况走：暴风雨配雷，浓雾配浪，其余配木船吱呀
              const weatherCue: CueName =
                newWeather.kind === 'storm' ? 'thunder'
                : newWeather.kind === 'fog' ? 'wave'
                : 'creak'
              useFxStore.getState().cue(weatherCue)
            }
          }
        }

        if (fleet.isSailing) {
          // 补给消耗：方针决定这一段的消耗倍率。
          // 注意「谨慎」的补给率是 ×1.0 而不是更低——航速慢意味着
          // 在海上待的天数更多，总消耗反而更高。这正是「稳」的代价。
          const profile = STANCES[state.stance]
          const supplyMul = profile.supplyMul
          const consumption = calculateDailyConsumption(fleet)
          // 取整口径与 segment.forecastSegment 完全一致（dailyFoodUse / dailyWaterUse），
          // 这样"抉择面板预测 32 份粮"与"实际扣 32 份"是同一个数。
          //
          // 参观模式不吃不喝：粮水保持原样，士气也不会因为断粮而崩。
          const newFood = isVisitor
            ? fleet.food
            : Math.max(0, fleet.food - dailyFoodUse(consumption.food, supplyMul))
          const newWater = isVisitor
            ? fleet.water
            : Math.max(0, fleet.water - dailyWaterUse(consumption.water, supplyMul))
          let newMorale = fleet.morale
          if (!isVisitor && (newFood === 0 || newWater === 0)) {
            // 船医与随船神甫让绝望来得慢一些
            const relief = (newOfficers.includes('surgeon') ? 2 : 0) + (state.crewRoster.some(m => m.id === 'chaplain') ? 2 : 0)
            const decay = Math.max(1, GAME_BALANCE.MORALE_DECAY_PER_DAY - relief)
            newMorale = Math.max(0, fleet.morale - decay)
          }
          newFleet = { ...newFleet, food: newFood, water: newWater, morale: newMorale }
          newStats = { ...newStats, daysSailed: newStats.daysSailed + 1 }
          // 航行磨损：方针决定这一段每天啃多少船体。
          //
          // 磨损用「累进余数」而不是每日取整：
          // 取整会让 Math.round(0.3)=0，谨慎方针变成「船永不磨损」；
          // 而且 ×2.2 会被 ×1.7 的天数缩短抵消（抢行 3 天 6 点 vs
          // 按部就班 5 天 5 点，倍率形同虚设）。累进后倍率才真正生效。
          {
            const { points, carry } = settleWear(newFleet.durabilityCarry, dailyWearRate(profile), 1)
            newFleet = { ...newFleet, durabilityCarry: carry }
            if (points > 0) {
              // 参观模式：船体不会被啃到报废（下限 1 点），
              // 但磨损照常显示——玩家仍看得见"这一路花了多少船板"。
              const floor = isVisitor ? 1 : 0
              newFleet = {
                ...newFleet,
                ships: newFleet.ships.map(ship => ({
                  ...ship,
                  durability: Math.max(floor, ship.durability - points),
                })),
              }
            }
          }

          const lastEventDay = state.lastEventDay ?? 0
          // 天气偏置：暴风雨/落雨/浓雾让海面更"有话可说"
          // 姿态再叠一层：抢行遇事更频繁，谨慎遇事更少
          // 参观模式：事件卡是「必须停下来做个选择」的强制打断。
          // 只想看看世界的人被每段一次的抉择拦住，正是本作最劝退的一点。
          // 压到三成而不是归零——世界仍需一点活性，且事件卡本来就带
          // 「站在一边看」的旁观选项，真遇上了也能什么都不做。
          const modeEventMul = isVisitor ? 0.3 : 1
          /*
           * 季节性海上现象：船正漂在哪个"这一季不好走"的水里，那里就更容易出事。
           *
           * 【为什么读 shipPosition 而不是航线端点】风暴带/无风带是一片一片的区域，
           * 船从塞维利亚开往巴达维亚，只有绕好望角那几天在风暴带里。
           * 拿端点判会把整趟都算成"在风暴带"，那是另一件事（也已经在
           * windFavorForRoute 里按航段加权算过航程了）。
           *
           * 位置未知（单测里没有地图）时退回 1：宁可少算，不要凭空加事件。
           */
          const seaPos = state.shipPosition
          const seaEventMul = seaPos ? phenomenonEventBias(seaPos[0], seaPos[1], newFleet.day) : 1
          /*
           * 驶入一片新的坏水时给一次回执。
           *
           * 【为什么要有这一下】那片水会让航程变长、天候事件变多，但两件事都是
           * "慢慢发生"的：玩家看到的只是这两天走得慢。原因藏在天气面板里，
           * 不打开就永远不知道。**因果必须在发生的那一刻说出来一次。**
           *
           * 只在"换了一片"时提示（id 变了），不是每天提示——否则一路穿过风暴带
           * 会连弹五条，通知容器同屏只留两条，剩下三条反而在排队。
           */
          const nowPhenom = seaPos ? phenomenonAt(seaPos[0], seaPos[1], newFleet.day) : null
          newPhenomenonId = nowPhenom?.id ?? null
          if (nowPhenom && nowPhenom.id !== state.lastPhenomenonId) {
            newNotifications = [...newNotifications, {
              id: `phenom-${nowPhenom.id}-${newDay}`,
              type: 'warning' as const,
              title: `驶入 · ${nowPhenom.name}`,
              message: nowPhenom.note,
              timestamp: Date.now(),
            }]
          }
          /*
           * R2：一趟航行的"海况脾气"也乘在这里（唯一入口，没有第二个消费者）。
           * 由 (日, 起点, 终点) 推导 —— 同一趟永远同一条脾气，刷新/读档都不会变。
           */
          const voyageMod = pickVoyageMod(
            newDay,
            state.currentRoute?.fromPortId ?? 0,
            state.currentRoute?.toPortId ?? 0,
          )
          /*
           * 月相：也乘在这一条链上（唯一入口）。月明则夜航看得远、也更容易被看见，
           * 新月夜海面安静 —— 系数 0.85~1.15，由**航程天数**推导（不是实时），
           * 读档/切视图都不会变。见 `utils/moon`。
           */
          const eventBias = WEATHER_INFO[newWeather.kind].eventBias * profile.eventRateMul
            * modeEventMul * seaEventMul * voyageMod.eventMul * moonEventMul(newDay)
          /*
           * 事件表是按需加载的（见文件顶部 `preloadEventPool`）。
           * 还没到货就**这一天不出事件**，并把加载再踢一次 —— 不阻塞推进、不抛错。
           * 玩家从母港起航时通常早就到货了（空闲预取 + 首屏那几秒）。
           */
          let triggeredEvent: GameEvent | null = null
          if (eventPool) {
            triggeredEvent = eventBias !== 1
              ? getRandomEvents({ ...state, fleet: newFleet, routeProgress: state.routeProgress }, eventPool, newDay - lastEventDay, eventBias)
              : getRandomEvents({ ...state, fleet: newFleet, routeProgress: state.routeProgress }, eventPool, newDay - lastEventDay)
          } else {
            void preloadEventPool()
          }
          if (triggeredEvent) {
            newCurrentEvent = triggeredEvent
            newGamePhase = 'event'
            newRecentEvents = [...state.recentEvents, triggeredEvent.id]
              .slice(-RECENT_EVENT_WINDOW)
            // 事件链：requiresFlags 事件触发后消耗旗标（一次性）
            if (triggeredEvent.triggerCondition.requiresFlags) {
              newEventFlags = consumeEventFlags(triggeredEvent, state.eventFlags)
            }
          }
          /*
           * 海上异闻：纯氛围，不改任何数值、不弹窗、不需要选择。
           *
           * 触发条件挂在**日结算**上而不是事件系统里：事件卡是"必须停下来做选择"的打断，
           * 而这一层恰恰是它的反面——玩家可以完全不理，海面自己说一句话。
           * 有事件的那天不再出异闻（`!triggeredEvent`），免得两件事挤在同一屏抢注意力。
           */
          if (!triggeredEvent) {
            const omen = rollSeaOmen({
              day: newDay,
              lastOmenDay: newLastOmenDay,
              weatherKind: newWeather.kind,
              dangerLevel: state.currentRoute?.dangerLevel ?? 1,
              isVisitor,
            })
            if (omen) {
              newSeaOmen = omen
              newLastOmenDay = omen.day
            }
          }
        }

        /*
         * 海面漂流物：只在**航行中**更新。
         *
         * 停泊时不生成（码头边漂着木桶不合理，而且那时玩家在看面板），
         * 但已有的仍会按天数过期 —— 否则回港一趟再出海，会发现早上看见的
         * 那几个木桶还在原地，那是"世界停转了"的错觉。
         */
        newDebris = advanceDebris(
          newDebris,
          newDay,
          newFleet.isSailing ? state.shipPosition : null,
          { sailing: newFleet.isSailing },
        )

        // 竞争船长推进：世界在玩家背后继续转动
        let newRivals = state.rivals
        let newRivalNews = state.rivalNews
        if (newDay % GAME_BALANCE.RIVAL_TICK_DAYS === 0) {
          const tick = advanceRivals(state.rivals, newDay)
          newRivals = tick.rivals
          newRivalNews = [...tick.news, ...state.rivalNews].slice(0, 20)
          for (const n of tick.news) {
            newNotifications = [...newNotifications, {
              id: n.id,
              type: 'discovery' as const,
              title: '航海见闻',
              message: n.text,
              timestamp: Date.now(),
            }]
          }
          /*
           * 【2026-12-15 被追上的那一刻要说出来】
           * 帮助页写着「被追上就加把劲」，可对手超过你的那一刻屏幕上是静的 ——
           * 座次表只有主动翻到「船长」页才看得到。判据在 rivalOvertakes（纯函数，
           * 单测直接钉住三种情形），这里只负责每个对手合并成一条通知。
           */
          const overtakes = rivalOvertakes(state.rivals, tick.rivals, {
            gold: newFleet.gold,
            fame: newFleet.fame,
            ports: state.discoveredPorts.length,
          })
          const byRival = new Map<string, RivalOvertake[]>()
          for (const o of overtakes) {
            const list = byRival.get(o.rivalId) ?? []
            list.push(o)
            byRival.set(o.rivalId, list)
          }
          for (const [rid, list] of byRival) {
            newNotifications = [...newNotifications, {
              id: `rival-overtake-${rid}-${newDay}`,
              type: 'warning' as const,
              title: `${list[0].name}超过了你`,
              message: `${list.map(o => `${o.label}：你 ${o.mine}，他 ${o.theirs}`).join('；')}。`,
              timestamp: Date.now(),
            }]
          }
        }

        // 暴风雨的日常代价：啃船底、压士气（放在航行块之后，避免被断粮士气结算覆盖）
        if (fleet.isSailing && newWeather.kind === 'storm') {
          const wi = WEATHER_INFO.storm
          const floor = isVisitor ? 1 : 0
          if (wi.wearAdd > 0) {
            newFleet = {
              ...newFleet,
              ships: newFleet.ships.map(ship => ({
                ...ship,
                durability: Math.max(floor, ship.durability - wi.wearAdd),
              })),
            }
          }
          if (wi.moraleHit > 0) {
            newFleet = { ...newFleet, morale: Math.max(floor, newFleet.morale - wi.moraleHit) }
          }
        }

        // 第二条线：名船员每日忠诚结算（低士气/高危航段磨忠诚；跌破风险线可能离船或死亡）
        let newCrewRoster = state.crewRoster
        if (state.crewRoster.length > 0) {
          const crewTick = tickCrewLoyalty(state, newFleet, newDay, state.currentRoute?.dangerLevel ?? 0)
          newCrewRoster = crewTick.roster
          for (const id of crewTick.left) {
            const def = CREW_CHAR_MAP.get(id)
            newNotifications = [...newNotifications, {
              id: `crew-desert-${id}-${newDay}`,
              type: 'warning' as const,
              title: `🚪 ${def?.name ?? '船员'}（${def?.title ?? ''}）离船了`,
              message: def
                ? `“${def.quote}” —— 他没有再说第二句话，行李卷得比帆还快。`
                : '忠诚耗尽的人留不住。',
              timestamp: Date.now(),
            }]
          }
          for (const id of crewTick.died) {
            const def = CREW_CHAR_MAP.get(id)
            newNotifications = [...newNotifications, {
              id: `crew-death-${id}-${newDay}`,
              type: 'warning' as const,
              title: `⚰️ ${def?.name ?? '船员'}（${def?.title ?? ''}）没有挺过去`,
              message: '断粮的日子里，坏血病比风暴更耐心。全舰为他把最后一点朗姆酒洒进了海里。',
              timestamp: Date.now(),
            }]
          }
        }

        const allShipsDestroyed = newFleet.ships.every(s => s.durability <= 0)
        // 参观模式没有"输"这回事：船不会报废、士气不会归零，
        // 于是没有什么能终结这一局——想逛多久逛多久。
        if (!isVisitor && (allShipsDestroyed || newFleet.morale <= 0)) {
          newGamePhase = 'gameover'
        }

        const historicalEvent = historicalTimeline.find(e => e.day === newDay)
        if (historicalEvent && !state.seenHistoricalEvents.includes(historicalEvent.day)) {
          newNotifications = [...newNotifications, {
            id: `history-${historicalEvent.day}`,
            type: 'history' as const,
            // 把年份、事件、和真正的历史正文一起抬到台面上——
            // 这段 description 此前只藏在时间轴的悬停提示里，等于没给玩家看
            title: `${historicalEvent.year}年 · ${historicalEvent.title}`,
            message: historicalEvent.description,
            timestamp: Date.now(),
          }]
          newSeenHistoricalEvents = [...newSeenHistoricalEvents, historicalEvent.day]
          newStats = { ...newStats, historySeen: newStats.historySeen + 1 }
          // 一个历史节点横跨十年，值得让玩家真的停下来看一眼；
          // 自动降回 1x，之后玩家若要赶路自己调回去即可（不强制、不打断）。
          if (state.simSpeed > 1) newSimSpeed = 1
        }

        /*
         * 达标 = 往册子里写一页称号，不再弹全屏结局把玩家踢下线。
         *
         * 原来这里有一句 `return`：胜利分支自己 set 了一份**残缺的** patch
         * （漏了 simSpeed / eventFlags / seaOmen / debrisSpots），还顺手把
         * gamePhase 改成 gameover 停掉 rAF。合并进主 set 之后，无论达标与否
         * 每天都走同一条写入路径，不会再有"赢了这一天状态少一半"的分支。
         */
        // 只要不是"翻船当天"就结算：称号是累积状态，不该因为当天恰好弹出
        // 一个事件（newGamePhase === 'event'）而推迟到不知道哪一天才发。
        const claims = newGamePhase === 'gameover'
          ? []
          : checkVictories({ ...state, fleet: newFleet })
        let newLogbook = state.logbook
        for (const claim of claims) {
          newLogbook = appendLogbook(newLogbook, makeTitleEntry(claim, newDay))
        }
        if (claims.length > 0) {
          useFxStore.getState().fx(
            {
              kind: 'banner', tone: 'gold',
              text: `称号 · ${claims[0].name}`,
              sub: claims.length > 1 ? `今天写下了 ${claims.length} 页 · 海还在，明天照常出航` : '航海日志添了新的一页 · 海还在，明天照常出航',
            },
            'milestone',
          )
          newNotifications = [...newNotifications, {
            id: `title-${newDay}-${claims[0].key}`,
            type: 'achievement' as const,
            title: '航海日志添了一页',
            message: `「${claims[0].name}」已经写进册子。没有终点，想开船随时开。`,
            timestamp: Date.now(),
          }]
        }

        /*
         * ---- 传说海域：开进 90 海里就兑现一次 ----
         *
         * 【为什么放在日结算里，而不是"点一下"】传说是**一片海**，不是一个物件：
         * 玩家不会去点"圣布伦丹岛"，他只会朝那个方向开。所以判定的是
         * "这一天结束时，船在不在圈里"，兑现一次就记账（`collectedLegends`）。
         *
         * 【给的是名号与士气，不给金币】与遗物同一条规矩：卖的是航路与见闻。
         *
         * 【只在你自己的国别下存在】`legendPending` 读的是 `state.nation`：
         * 英格兰船长在好望角不会遇见飞行的荷兰人——那是荷兰人的海。
         */
        let newCollectedLegends = state.collectedLegends
        const pendingLegend = legendPending(state.nation, state.collectedLegends)
        const herePos = state.shipPosition
        if (pendingLegend && herePos
          && haversineNm(herePos[0], herePos[1], pendingLegend.lat, pendingLegend.lng) <= pendingLegend.radiusNm) {
          newCollectedLegends = [...state.collectedLegends, pendingLegend.id]
          /*
           * 士气同样走 effectiveDelta：横幅上写「士气 +N」，士气 95 时只能给 5。
           * 这里原来直接加、横幅直接印名义值 —— 与休整/盛宴/操舵同一条规矩。
           */
          const legendMorale = effectiveDelta(newFleet.morale, pendingLegend.gain.morale, { min: 0, max: GAME_BALANCE.MORALE_MAX })
          newFleet = {
            ...newFleet,
            fame: newFleet.fame + pendingLegend.gain.fame,
            morale: newFleet.morale + legendMorale,
          }
          /* 兑现的那一刻写进册子：通知会消失、横幅三秒就走，
             而"这一趟带回了什么"里必须有它（见 makeLegendEntry 的理由） */
          newLogbook = appendLogbook(newLogbook, makeLegendEntry(pendingLegend, state.fleet.day))
          newNotifications = [...newNotifications, {
            id: `legend-${pendingLegend.id}`,
            type: 'discovery' as const,
            title: `传说 · ${pendingLegend.name}`,
            message: pendingLegend.line,
            timestamp: Date.now(),
          }]
          useFxStore.getState().fx(
            {
              kind: 'banner', tone: 'gold',
              text: `传说 · ${pendingLegend.name}`,
              sub: `名号 +${pendingLegend.gain.fame} · 士气 +${legendMorale}`,
            },
            'milestone',
          )
        }

        set(withAchievements({ ...state, fleet: newFleet, stats: newStats }, {
          fleet: newFleet,
          gamePhase: newGamePhase,
          currentEvent: newCurrentEvent,
          notifications: newNotifications,
          seenHistoricalEvents: newSeenHistoricalEvents,
          marketStock: newMarketStock,
          lastEventDay: newCurrentEvent ? newDay : state.lastEventDay,
          simSpeed: newSimSpeed,
          stats: newStats,
          eventFlags: newEventFlags,
          recentEvents: newRecentEvents,
          rivals: newRivals,
          rivalNews: newRivalNews,
          officers: newOfficers,
          crewRoster: newCrewRoster,
          weather: newWeather,
          seaOmen: newSeaOmen,
          lastOmenDay: newLastOmenDay,
          lastPhenomenonId: newPhenomenonId,
          debrisSpots: newDebris,
          logbook: newLogbook,
          claimedVictories: claims.length > 0
            ? [...state.claimedVictories, ...claims.map(c => c.key)]
            : state.claimedVictories,
          victoryDay: claims.length > 0 ? (state.victoryDay ?? newDay) : state.victoryDay,
          collectedLegends: newCollectedLegends,
        }))
      },

      arriveAtPort: (portId) => {
        // 抛锚：铁链哗啦 + 闷撞，与"靠岸"这一动作对应
        useFxStore.getState().cue('anchor')
        set((state) => {
          const port = ports.find(p => p.id === portId)
          const discoveredAfter = state.discoveredPorts.includes(portId)
            ? state.discoveredPorts
            : [...state.discoveredPorts, portId]
          /*
           * 每带回一趟就写一页见闻 —— 这是「这趟结束后，还有东西在等下一趟」。
           * 线索从**到港之后**的已发现列表里挑，否则会指向脚下这座港。
           * id 带 day+portId，同一天反复靠同一港不会刷出重复页。
           */
          const entry = makeArrivalEntry(portId, state.fleet.day, discoveredAfter)
          let logbook = entry && !state.logbook.some(e => e.id === entry.id)
            ? appendLogbook(state.logbook, entry)
            : state.logbook
          /*
           * 线索的回响：第一次靠上某座港、且册子里有旧页指向它时，多写一页。
           * 只在「首次发现」这一刻判 —— 线索本来就是从当时的未发现港里挑的，
           * 之后再回同一港不该再"应验"一次。findClueFor 还会查已有应验页，
           * 两道锁一起挡住导入旧存档 / 同日反复靠岸造成的重复。
           * 不派任务、不设期限、不发奖励：只是一句话有了下文。
           */
          const clue = state.discoveredPorts.includes(portId)
            ? null
            : findClueFor(state.logbook, portId)
          const echo = clue ? makeEchoEntry(clue, portId, state.fleet.day) : null
          if (echo && !logbook.some(e => e.id === echo.id)) {
            logbook = appendLogbook(logbook, echo)
          }
          /*
           * ---- 国别故事线：开到这一段的目的地港，就把它记下来 ----
           *
           * 【为什么判在 `arriveAtPort` 而不是日结算】航线段落是"从港到港"的，
           * 判据就该是"船真的靠上了那个码头"，与传说的"开进一片海"不同。
           * 两件事、两个判据，别混在一个函数里（混了就会出现"路过算不算"的模糊地带）。
           *
           * 【为什么按 id 判而不是看下标】`nextChapter` 找的是"第一段没做过的"，
           * 幂等：同一座港反复靠，第二段不会重复发奖；将来加段也不用改存档结构。
           *
           * 【为什么奖励里没有金币】航路是荣誉与风向，不是账本（用户定的方向）。
           */
          const chapter = nextChapter(state.nation, state.storyDone)
          const chapterGain = chapter && chapter.portId === portId ? chapter : null
          const storyDone = chapterGain ? [...state.storyDone, chapterGain.id] : state.storyDone
          if (chapterGain) {
            const next = nextChapter(state.nation, storyDone)
            useFxStore.getState().fx(
              {
                kind: 'banner', tone: 'gold',
                text: `航路 · ${chapterGain.name}`,
                sub: next
                  ? `名号 +${chapterGain.gain.fame} · 下一段：${next.name}`
                  : `名号 +${chapterGain.gain.fame} · 这条航路走完了`,
              },
              'milestone',
            )
          }

          /*
           * ---- 三段走完：给一个只属于这条航路的名号 ----
           *
           * 【为什么要有这一步】三段如果只留着"走完了"三个字，那条线没有收尾：
           * 玩家记得自己跑过三个港，却记不住"我是谁"。称号是本作一直在用的收尾
           * （见 checkVictories 与航海日志的「称号」页），它不改数值、只决定
           * 后世怎么记载你 —— 而且会真的在册子里多出一页。
           *
           * 【为什么用 claimedVictories 记】与其它称号同一套去重：
           * 重复靠港不会重发，导入旧存档也不会。
           */
          const finale = nationById(state.nation).finale
          const finaleDue = storyDone.length >= 3
            && !state.claimedVictories.includes(finale.key)
          const finaleClaim: VictoryClaim | null = finaleDue
            ? { key: finale.key, name: finale.name, desc: finale.desc }
            : null
          if (finaleClaim) {
            logbook = appendLogbook(logbook, makeTitleEntry(finaleClaim, state.fleet.day))
            useFxStore.getState().fx(
              { kind: 'banner', tone: 'gold', text: `称号 · ${finaleClaim.name}`, sub: '这条航路写进了册子 · 海还在，明天照常出航' },
              'milestone',
            )
          }
          return {
            fleet: {
              ...state.fleet,
              currentPortId: portId,
              isSailing: false,
              ...(chapterGain
                ? {
                    fame: state.fleet.fame + chapterGain.gain.fame,
                    morale: Math.max(0, Math.min(100, state.fleet.morale + chapterGain.gain.morale)),
                  }
                : {}),
            },
            ...(chapterGain
              ? {
                  factionRep: Object.entries(chapterGain.gain.faction).reduce(
                    (acc, [k, v]) => ({ ...acc, [k]: Math.max(-100, Math.min(100, (acc[k as FactionId] ?? 0) + (v ?? 0))) }),
                    { ...state.factionRep },
                  ),
                  notifications: [
                    ...state.notifications,
                    {
                      id: `story-${chapterGain.id}`,
                      type: 'discovery' as const,
                      title: `航路 · ${chapterGain.name}`,
                      message: chapterGain.line,
                      timestamp: Date.now(),
                    },
                  ],
                }
              : {}),
            storyDone,
            ...(finaleClaim
              ? {
                  claimedVictories: [...state.claimedVictories, finaleClaim.key],
                  notifications: [
                    ...state.notifications,
                    {
                      id: `finale-${finaleClaim.key}`,
                      type: 'achievement' as const,
                      title: `称号 · ${finaleClaim.name}`,
                      message: finaleClaim.desc,
                      timestamp: Date.now(),
                    },
                  ],
                }
              : {}),
            // 记下"从哪来"：currentRoute 马上就要清空，回程建议要用它
            lastPortId: state.currentRoute?.fromPortId ?? state.lastPortId,
            currentRoute: null,
            routeProgress: 0,
            routeOrigin: null,
            waypoint: null,
            // 到港即放弃任何未确认的出航计划
            pendingVoyage: null,
            shipPosition: port ? [port.latitude, port.longitude] : state.shipPosition,
            discoveredPorts: discoveredAfter,
            logbook,
          }
        })
      },

      buyGood: (portId, goodId, quantity) => set((state) => {
        if (state.fleet.currentPortId !== portId || state.fleet.isSailing) return state
        const pg = portGoods.find(p => p.portId === portId && p.goodId === goodId)
        if (!pg) return state
        const good = goods.find(g => g.id === goodId)
        if (!good) return state
        const key = `${portId}:${goodId}`
        const stock = state.marketStock[key] ?? pg.stock
        if (stock < quantity) return state
        // 报价走唯一来源：面板显示的就是这里真正扣的钱
        const buyPrice = selectBuyPrice(state, portId, goodId)
        if (buyPrice == null) return state
        if (!canAfford(state.fleet.gold, buyPrice, quantity)) return state
        if (!hasCargoSpace(state.fleet, quantity)) return state
        const newCargo = updateCargo(state.fleet.cargo, goodId, quantity, portId)
        const total = buyPrice * quantity
        // 大额贸易赢得商会好感（第二条线）
        const guildGain = total >= GAME_BALANCE.GUILD_DEAL_MIN ? GAME_BALANCE.GUILD_DEAL_FAME : 0
        return withAchievements(state, {
          fleet: syncUsedCapacity({ ...state.fleet, gold: state.fleet.gold - total, cargo: newCargo }),
          marketStock: { ...state.marketStock, [key]: stock - quantity },
          factionRep: guildGain
            ? { ...state.factionRep, guild: Math.min(100, state.factionRep.guild + guildGain) }
            : state.factionRep,
          stats: {
            ...state.stats,
            trades: state.stats.trades + 1,
            bestDeal: Math.max(state.stats.bestDeal, total),
          },
        })
      }),

      sellGood: (portId, goodId, quantity) => set((state) => {
        if (state.fleet.currentPortId !== portId || state.fleet.isSailing) return state
        const cargoItem = state.fleet.cargo.find(c => c.goodId === goodId)
        if (!cargoItem || cargoItem.quantity < quantity) return state
        const good = goods.find(g => g.id === goodId)
        if (!good) return state
        // 报价走唯一来源：本港不经营时会给折价价，而不是静默拒绝
        // （静默拒绝会让货变成死货，面板却显示着可点的按钮）
        const sellPrice = selectSellPrice(state, portId, goodId)
        if (sellPrice == null) return state
        const pg = portGoods.find(p => p.portId === portId && p.goodId === goodId)
        const key = `${portId}:${goodId}`
        const stock = pg ? (state.marketStock[key] ?? pg.stock) : 0
        const newCargo = updateCargo(state.fleet.cargo, goodId, -quantity)
        const total = sellPrice * quantity
        // 大额贸易赢得商会好感（第二条线）
        const guildGain = total >= GAME_BALANCE.GUILD_DEAL_MIN ? GAME_BALANCE.GUILD_DEAL_FAME : 0
        return withAchievements(state, {
          fleet: syncUsedCapacity({ ...state.fleet, gold: state.fleet.gold + total, cargo: newCargo }),
          // 折价出清时本港没有这个市场，库存不动
          marketStock: pg ? { ...state.marketStock, [key]: stock + quantity } : state.marketStock,
          factionRep: guildGain
            ? { ...state.factionRep, guild: Math.min(100, state.factionRep.guild + guildGain) }
            : state.factionRep,
          stats: {
            ...state.stats,
            trades: state.stats.trades + 1,
            bestDeal: Math.max(state.stats.bestDeal, total),
          },
        })
      }),

      repairShip: (shipId) => set((state) => {
        if (!state.fleet.currentPortId) return state
        const port = ports.find(p => p.id === state.fleet.currentPortId)
        if (!port || !port.services.includes('repair')) return state
        const ship = state.fleet.ships.find(s => s.id === shipId)
        if (!ship || ship.durability >= ship.maxDurability) return state
        // 王室港 + 声望 ≥60 → 九折（倍率只从 crewPerks 出，界面那边调同一个）
        const cost = repairCost(
          ship.maxDurability - ship.durability,
          state.crewRoster.some(m => m.id === 'carpenter'),
          portServiceMul(state.fleet.currentPortId, state.factionRep.crown ?? 0),
        )
        if (state.fleet.gold < cost) return state
        return { fleet: { ...state.fleet, gold: state.fleet.gold - cost, ships: state.fleet.ships.map(s => s.id === shipId ? { ...s, durability: s.maxDurability } : s) } }
      }),

      supplyFleet: () => set((state) => {
        if (!state.fleet.currentPortId) return state
        const port = ports.find(p => p.id === state.fleet.currentPortId)
        if (!port || !port.services.includes('supply')) return state
        const totalCost = supplyCost(
          GAME_BALANCE.SUPPLY_TOTAL_COST,
          state.crewRoster.some(m => m.id === 'navigator'),
          portServiceMul(state.fleet.currentPortId, state.factionRep.crown ?? 0),
        )
        if (state.fleet.gold < totalCost) return state
        // 到手多少：与港口面板上写的数字同一个函数（厨子多给一半粮）
        const got = supplyAmounts(GAME_BALANCE.SUPPLY_AMOUNT, { hasCook: state.crewRoster.some(m => m.id === 'cook') })
        return { fleet: { ...state.fleet, gold: state.fleet.gold - totalCost, food: state.fleet.food + got.food, water: state.fleet.water + got.water } }
      }),

      recruitCrew: (shipId, count) => set((state) => {
        if (!state.fleet.currentPortId) return state
        const port = ports.find(p => p.id === state.fleet.currentPortId)
        if (!port || !port.services.includes('recruit')) return state
        const ship = state.fleet.ships.find(s => s.id === shipId)
        if (!ship) return state
        /*
         * 【扣的是**实际**招到的那几个人】原来先按名义份数查钱（gold < 5×10 就返回），
         * 而真正扣款按 `min(5, 空位)` —— 船只剩 2 个空位时，手里 30 金
         * 明明招得起 2 人（20 金），却被名义价的 50 挡在门外。
         * 折算交给 utils/crewPerks.recruitOffer（港口面板按钮用的是同一个函数）。
         */
        const offer = recruitOffer(ship.crew, ship.maxCrew, GAME_BALANCE.CREW_COST_PER_PERSON, count)
        if (offer.count <= 0) return state
        if (state.fleet.gold < offer.cost) return state
        return { fleet: { ...state.fleet, gold: state.fleet.gold - offer.cost, ships: state.fleet.ships.map(s => s.id === shipId ? { ...s, crew: s.crew + offer.count } : s) } }
      }),

      buyShip: (templateKey) => set((state) => {
        if (!state.fleet.currentPortId) return state
        const port = ports.find(p => p.id === state.fleet.currentPortId)
        if (!port || !port.services.includes('shipyard')) return state
        const template = shipTemplates[templateKey]
        if (!template || template.price <= 0) return state
        if (!template.regions.includes(port.region)) return state
        if (state.fleet.gold < template.price) return state
        const newId = Math.max(...state.fleet.ships.map(s => s.id)) + 1
        const newShip: Ship = { id: newId, ...template, name: template.name }
        return { fleet: { ...state.fleet, gold: state.fleet.gold - template.price, ships: [...state.fleet.ships, newShip] } }
      }),

      sellShip: (shipId) => set((state) => {
        if (!state.fleet.currentPortId) return state
        const port = ports.find(p => p.id === state.fleet.currentPortId)
        if (!port || !port.services.includes('shipyard')) return state
        // 最后一艘船不能卖
        if (state.fleet.ships.length <= 1) return state
        // 旗舰不能卖——须先另立旗舰
        if (shipId === state.fleet.flagshipId) return state
        const ship = state.fleet.ships.find(s => s.id === shipId)
        if (!ship) return state
        // 带着货的船不能卖（防止货物凭空消失）
        if (ship.usedCapacity > 0) return state
        const value = shipResaleValue(ship)
        return {
          fleet: {
            ...state.fleet,
            gold: state.fleet.gold + value,
            ships: state.fleet.ships.filter(s => s.id !== shipId),
          },
        }
      }),

      setFlagship: (shipId) => set((state) => {
        if (!state.fleet.ships.some(s => s.id === shipId)) return state
        return { fleet: { ...state.fleet, flagshipId: shipId } }
      }),

      acceptTask: (taskId) => set((state) => {
        const task = tasks.find(t => t.id === taskId)
        if (!task || state.activeTasks.some(t => t.id === taskId)) return state
        if (task.minDay !== undefined && state.fleet.day < task.minDay) return state
        return { activeTasks: [...state.activeTasks, { ...task, status: 'active' as const }] }
      }),

      completeTask: (taskId) => set((state) => {
        const task = state.activeTasks.find(t => t.id === taskId)
        if (!task) return state
        const targetPort = task.targetPortId ?? task.portId
        if (state.fleet.currentPortId !== targetPort) return state
        if (task.requiredGoods) {
          for (const req of task.requiredGoods) {
            const cargoItem = state.fleet.cargo.find(c => c.goodId === req.goodId)
            if (!cargoItem || cargoItem.quantity < req.quantity) return state
          }
        }
        let newCargo = [...state.fleet.cargo]
        if (task.requiredGoods) {
          for (const req of task.requiredGoods) { newCargo = updateCargo(newCargo, req.goodId, -req.quantity) }
        }
        const fameGain = task.reward.fame ?? 0
        // 商人谈下来的那部分赏金：卡片上写的数字就是这里结算的数字
        const goldGain = taskGold(
          task.reward.gold,
          state.crewRoster.some(m => m.id === 'merchant'),
          escortRewardMul(task.type, state.factionRep.crown ?? 0),
        )
        return withAchievements(state, {
          /*
           * 【这里原来把 newCargo 算完就扔了】`{ ...state.fleet }` 用的是**旧货舱**，
           * 于是交货时"扣除 requiredGoods"只写在任务说明里：赏金到账、任务消失、
           * **货还在船上** —— 同一批蔗糖可以在每座港再交一次单，白拿赏金。
           * 判据在单测与 e2e 里都盯"货舱必须少 N 件"。
           */
          fleet: syncUsedCapacity({
            ...state.fleet,
            cargo: newCargo,
            gold: state.fleet.gold + goldGain,
            fame: state.fleet.fame + fameGain,
          }),
          completedTasks: [...state.completedTasks, taskId],
          activeTasks: state.activeTasks.filter(t => t.id !== taskId),
        })
      }),

      applyEventOutcome: (outcome) => set((state) => {
        // 注意：这里**不再**做姿态缩放/特质修正/大副弹压。
        // 这些已经在 EventCard.resolveOutcome 里完成了——在掷出结果的瞬间
        // 就调整好，结算屏显示的正是这份已生效的数据。
        // 如果在这里再加工一次，数字会被放大两遍，
        // 玩家看到的就会和实际扣减对不上账。
        const quartered = outcome
        // 参观模式：数字照常变（这是真的），但不设"归零即完蛋"的线。
        // 耐久与士气留 1 点底，事件再怎么狠也不会把这一局结束掉。
        const floor = state.gameMode === 'visitor' ? 1 : 0
        const newFleet = {
          ...state.fleet,
          gold: Math.max(0, state.fleet.gold + quartered.goldChange),
          food: Math.max(0, state.fleet.food + quartered.foodChange),
          water: Math.max(0, state.fleet.water + quartered.waterChange),
          morale: Math.max(floor, Math.min(GAME_BALANCE.MORALE_MAX, state.fleet.morale + quartered.moraleChange)),
          fame: Math.max(0, state.fleet.fame + (quartered.fameChange ?? 0)),
          ships: state.fleet.ships.map(ship => ({
            ...ship,
            durability: Math.max(floor, Math.min(ship.maxDurability, ship.durability + quartered.durabilityChange)),
            crew: Math.max(0, Math.min(ship.maxCrew, ship.crew + quartered.crewChange)),
          })),
        }
        const allShipsDestroyed = newFleet.ships.every(s => s.durability <= 0)
        // 事件旗标（事件链）
        const newFlags = quartered.setsFlag
          ? { ...state.eventFlags, [quartered.setsFlag]: (state.eventFlags[quartered.setsFlag] ?? 0) + 1 }
          : state.eventFlags
        // 派系声望结算（第二条线）：走私掉王室、献宝赢王室……
        const newFactionRep = { ...state.factionRep }
        if (quartered.factionChange) {
          /*
           * 这里只剩「夹在 ±100」。
           *
           * 增量本身（击退海盗王室赏识、走私兄弟会引为知己）与翻译官的 +50%
           * 都已经在 `utils/outcomeAdjust` 里做完了 —— 那条流水线是预览芯片、
           * 结算屏、结算三处共用的。翻译官原来写在这里，结果是**账本乘了 1.5、
           * 屏上印的还是原值**（写着 +6，实际 +9）：玩家看的那一侧全是假数字，
           * 而测试直接调这个函数读 factionRep，一直是绿的。
           */
          for (const [fid, delta] of Object.entries(quartered.factionChange)) {
            const key = fid as FactionId
            newFactionRep[key] = Math.max(-100, Math.min(100, newFactionRep[key] + (delta ?? 0)))
          }
        }
        // 身份取向结算（第二条线）：残酷/仁慈/贪婪/鲁猛/守秘
        const newNotoriety = { ...state.notoriety }
        if (quartered.notoriety) {
          for (const [axis, delta] of Object.entries(quartered.notoriety)) {
            const key = axis as NotorietyAxis
            newNotoriety[key] = Math.max(0, newNotoriety[key] + (delta ?? 0))
          }
        }
        /*
         * 【2026-12-15 授予称号的那一刻要有回执】
         * 取向到 3 就授称号（data/titles.ts），但在这之前，「称号」只出现在
         * 舰队面板的一行小字里：结算屏的 `notoriety-unlock` 只报带「门槛选项」的轴
         * （bold / secret 各一条），冷酷 / 仁慈 / 贪婪三条到 3 点时屏幕上什么都没发生，
         * 玩家直到打开舰队面板才发现自己多了一个名字。
         *
         * 判据是前后差分：currentTitle(before) → currentTitle(after)，换了名字就报一次。
         * 与 crossedGates 同规 —— **状态转移本身就是判据**，不存"报过没有"的旗标，
         * 读档、重开、换设备都不会重复报；也不多造一个永远没人清理的事件。
         * 并列时 currentTitle 取表序靠前的那条（titles.ts 注释），所以拿到更高的一条
         * 或反超成另一条时，这里同样只报真正换名的那一次。
         */
        const prevTitle = currentTitle(state.notoriety)
        const nextTitle = currentTitle(newNotoriety)
        const titleNotifs: GameStore['notifications'] = []
        if (nextTitle && nextTitle.id !== prevTitle?.id) {
          useFxStore.getState().fx(
            { kind: 'banner', tone: 'gold', text: `海上人称 · ${nextTitle.name}`, sub: nextTitle.effect },
            'milestone',
          )
          useFxStore.getState().cue('milestone')
          titleNotifs.push({
            id: `title-${nextTitle.id}-${Date.now()}`,
            type: 'achievement',
            title: `海上人称 · ${nextTitle.name}`,
            message: nextTitle.effect,
            timestamp: Date.now(),
          })
        }
        // 名船员个人事件结算：忠诚变化 / 离船 / 死亡
        let newRoster = state.crewRoster
        const crewNotifs: GameStore['notifications'] = []
        if (quartered.crewEvent) {
          const { member, loyaltyChange = 0, leaves = false, dies = false } = quartered.crewEvent
          const def = CREW_CHAR_MAP.get(member)
          if (dies) {
            newRoster = newRoster.filter(m => m.id !== member)
            if (def) crewNotifs.push({
              id: `crew-died-${member}-${Date.now()}`,
              type: 'warning' as const,
              title: `⚰️ ${def.name}（${def.title}）葬身大海`,
              message: '全舰默哀一分钟。他的物品被仔细收进一只木箱，等着有一天带回故乡。',
              timestamp: Date.now(),
            })
          } else if (leaves) {
            newRoster = newRoster.filter(m => m.id !== member)
            if (def) crewNotifs.push({
              id: `crew-left-${member}-${Date.now()}`,
              type: 'warning' as const,
              title: `🚪 ${def.name}（${def.title}）离船了`,
              message: '忠诚耗尽的人留不住。他在下一个港口放下了行李，从此天涯各船。',
              timestamp: Date.now(),
            })
          } else {
            newRoster = newRoster.map(m =>
              m.id === member
                ? { ...m, loyalty: Math.max(0, Math.min(100, m.loyalty + loyaltyChange)) }
                : m,
            )
          }
        }
        return withAchievements({ ...state, eventFlags: newFlags, factionRep: newFactionRep, notoriety: newNotoriety, crewRoster: newRoster }, {
          fleet: newFleet,
          gamePhase: (state.gameMode !== 'visitor' && (allShipsDestroyed || newFleet.morale <= 0)) ? 'gameover' : state.gamePhase,
          eventFlags: newFlags,
          factionRep: newFactionRep,
          notoriety: newNotoriety,
          crewRoster: newRoster,
          stats: { ...state.stats, eventsSurvived: state.stats.eventsSurvived + 1 },
          notifications: [...state.notifications, ...crewNotifs, ...titleNotifs],
        })
      }),

      addEventLog: (entry) => set((state) => {
        /*
         * 瘦身：只留日志要显示的四项 + 每个选项的**文案**（索引要能对上）。
         * 完整事件里最占地方的是 `choices[].outcomes[]`（3 选项 × 2~3 结局 × 100~200 字），
         * 而日志一条只显示"我选了哪句 + 那一条的结果描述"。实测 150 天存档 87% 是这块。
         */
        const slim: EventLogEntry = {
          event: {
            id: entry.event.id,
            type: entry.event.type,
            sceneKey: entry.event.sceneKey,
            title: entry.event.title,
            // miniGame 是唯一保留的结构字段：用来区分"迎战打退"与"掉头跑掉"
            choices: (entry.event.choices ?? []).map(c => ({ text: c.text, miniGame: c.miniGame })),
          },
          choiceIndex: entry.choiceIndex,
          outcome: entry.outcome,
          day: entry.day,
        }
        // 海盗战胜判定：缴获了财物（goldChange > 0）
        // 「击退海盗」的判据只有一处实现（见 utils/eventEngine.isPirateRepelled）
        const chosenChoice = entry.event.choices?.[entry.choiceIndex]
        const pirateWin = isPirateRepelled({
          eventType: slim.event.type,
          choiceMiniGame: chosenChoice?.miniGame,
          goldChange: slim.outcome.goldChange,
        })
        /*
         * 第二条线：击退海盗赢得王室赏识、在兄弟会结下梁子；走私反过来。
         *
         * 【这里不再改声望】规则仍在 `utils/eventEngine.factionShiftForOutcome`，
         * 但**调用点搬到了 `utils/outcomeAdjust` 的流水线里**（`withFactionShift`）。
         * 原来在这里加：一个「记日志」的函数偷偷改声望，而结算屏读的
         * `outcome.factionChange` 里根本没有这两条 —— 屏上「四方态度」整块
         * 不出现，账上王室 −6、兄弟会 +10。写日志的函数不许有副作用。
         */
        return withAchievements(state, {
          eventLog: [...state.eventLog, slim],
          stats: pirateWin
            ? { ...state.stats, pirateWins: state.stats.pirateWins + 1 }
            : state.stats,
        })
      }),

      discoverPort: (portId) => set((state) => {
        if (state.discoveredPorts.includes(portId)) return state
        const port = ports.find(p => p.id === portId)
        if (!port) return state
        const newlyDiscovered = [...state.discoveredPorts, portId]
        const isFirstDiscovery = newlyDiscovered.length === 2
        // 里程碑判据只有 data/ports.portMilestone 一个来源（SailingController 的横幅也调它）
        const isMilestone = portMilestone(newlyDiscovered.length) !== null

        // 到港发现的声望奖励
        //
        // 【见习航海士：发现新港口声望 +50%】perk 原文是
        // 「发现新港口的声望 +50%（贵族的身份让发现更受瞩目）」。
        // 三处（首次发现 / 里程碑 / 普通到港）共用这一个常量，所以一条判断全部覆盖。
        // 用 round 而不是 floor：5×1.5=7.5 → 8，降级成 7 就把"多一半"变成了"多四成"。
        const hasMidshipman = state.crewRoster.some(m => m.id === 'midshipman')
        const fameGain = hasMidshipman ? Math.round(5 * 1.5) : 5

        // 行情速报：告诉玩家此港高价收购什么，让"去哪儿卖"可以规划
        const tipKey = `${portId}`
        const hasSeenTip = state.seenMarketTips.includes(tipKey)
        const demands = localDemands(portId)
        const marketNotif = (!hasSeenTip && demands.length > 0)
          ? [{
              id: `market-${portId}-${Date.now()}`,
              /*
               * 用 'market' 而不是 'warning'：这是**赚钱机会**，不是警告。
               * 之前挂在 warning 上，玩家看到的是红框 + 三角警告图标 +
               * 一个 📜 —— 三条信息都在说"出事了"，而实际内容是"某港高价收货"。
               * 标题里的 📜 也删掉：通知左边本来就有 18px 图标（一套 lucide），
               * 再挂一个彩色 emoji 是两套图标并排。
               */
              type: 'market' as const,
              title: '行情速报',
              message: `${port.nameCn}正高价收购：${demands.slice(0, 2).map(id => goods.find(g => g.id === id)?.nameCn ?? '').filter(Boolean).join('、')}——运来此处出手最划算。`,
              timestamp: Date.now(),
            }]
          : []
        const newSeenMarketTips = hasSeenTip ? state.seenMarketTips : [...state.seenMarketTips, tipKey]

        // 第二条线：新海图交给学者、新疆土报效王室——一次发现，两份人情
        const discoverFaction = {
          factionRep: {
            ...state.factionRep,
            scholars: Math.min(100, state.factionRep.scholars + GAME_BALANCE.SCHOLARS_DISCOVER),
            crown: Math.min(100, state.factionRep.crown + GAME_BALANCE.CROWN_DISCOVER),
          },
        }

        if (isFirstDiscovery) {
          return withAchievements(state, {
            ...discoverFaction,
            discoveredPorts: newlyDiscovered,
            fleet: { ...state.fleet, fame: state.fleet.fame + fameGain },
            seenMarketTips: newSeenMarketTips,
            notifications: [...state.notifications, ...marketNotif, {
              id: `first-discover-${Date.now()}`,
              type: 'achievement' as const,
              title: '✦ 首次发现新港口 ✦',
              message: `${port.nameCn}！船长日志：远方出现了从未见过的陆地轮廓，我们的名字将记入史册。（声望+${fameGain}）`,
              timestamp: Date.now(),
            }],
          })
        }

        if (isMilestone) {
          return withAchievements(state, {
            ...discoverFaction,
            discoveredPorts: newlyDiscovered,
            fleet: { ...state.fleet, fame: state.fleet.fame + fameGain },
            seenMarketTips: newSeenMarketTips,
            notifications: [...state.notifications, ...marketNotif, {
              id: `milestone-discover-${Date.now()}`,
              type: 'achievement' as const,
              title: `已探索 ${newlyDiscovered.length} 座港口`,
              message: `从塞维利亚启航到今天，你已经成为这条航线上最有经验的船长。（声望+${fameGain}）`,
              timestamp: Date.now(),
            }],
          })
        }

        return withAchievements(state, {
          ...discoverFaction,
          discoveredPorts: newlyDiscovered,
          fleet: { ...state.fleet, fame: state.fleet.fame + fameGain },
          seenMarketTips: newSeenMarketTips,
          notifications: [...state.notifications, ...marketNotif, {
            id: `discover-${portId}-${Date.now()}`,
            type: 'discovery' as const,
            title: '发现新港口',
            message: `${port.nameCn}（${port.name}）`,
            timestamp: Date.now(),
          }],
        })
      }),

      restAtPort: () => set((state) => {
        if (!state.fleet.currentPortId || state.fleet.isSailing) return state
        /*
         * 【结算的是**实际**增减，不是名义增减】士气满 100 时这一按一点士气都不给，
         * 却照收 5 粮 5 水与一整天 —— 那是白亏，而卡片上还写着「士气 +10」。
         * 折算交给 utils/effects.effectiveDelta（界面显示用的是同一个函数），
         * gain ≤ 0 直接不放行：界面那边同一个判据把按钮变灰并写「士气已满」。
         */
        const dMorale = effectiveDelta(state.fleet.morale, GAME_BALANCE.REST_MORALE, { max: GAME_BALANCE.MORALE_MAX })
        if (dMorale <= 0) return state
        const dFood = effectiveDelta(state.fleet.food, -GAME_BALANCE.REST_FOOD, { min: 0 })
        const dWater = effectiveDelta(state.fleet.water, -GAME_BALANCE.REST_WATER, { min: 0 })
        const newDay = state.fleet.day + 1
        const newFleet = {
          ...state.fleet,
          day: newDay,
          food: state.fleet.food + dFood,
          water: state.fleet.water + dWater,
          morale: state.fleet.morale + dMorale,
        }
        useFxStore.getState().fx(
          { kind: 'float', tone: 'safe', text: `士气 +${dMorale}`, sub: '港口休整一日' },
          'port',
        )
        return withAchievements(state, {
          fleet: newFleet,
          marketStock: advanceMarketStock(state.marketStock),
          notifications: [...state.notifications, {
            id: `rest-${Date.now()}`,
            type: 'history' as const,
            title: '休整一日',
            message: `水手们上岸休整、晾晒帆布，士气回升至 ${newFleet.morale}。`,
            timestamp: Date.now(),
          }],
        })
      }),

      holdMess: () => set((state) => {
        /*
         * 只在**航行中**可用。
         *
         * 停泊时这个按钮不该存在：港口里有休整（+10 士气，粮水各 5）与盛宴，
         * 再给一个更便宜的加餐，等于把港口那两条作废（2 粮换 10 士气 vs 5 粮换 10 士气）。
         */
        if (!state.fleet.isSailing) return state
        // 每天一次：同一天重复点不会叠加（否则就是"粮→士气"的搬运工）
        if ((state.messDay ?? -1) === state.fleet.day) return state
        if (state.fleet.food < GAME_BALANCE.MESS_FOOD) return state
        if (state.fleet.water < GAME_BALANCE.MESS_WATER) return state
        const before = state.fleet.morale
        // 同上：士气满了这一按只是白亏 2 粮 1 水（按钮那边同一个判据变灰）
        const dMorale = effectiveDelta(before, GAME_BALANCE.MESS_MORALE, { max: GAME_BALANCE.MORALE_MAX })
        if (dMorale <= 0) return state
        const morale = before + dMorale
        useFxStore.getState().fx(
          { kind: 'float', tone: 'safe', text: `士气 +${morale - before}`, sub: '今晚有热的' },
          'port',
        )
        useFxStore.getState().cue('click')
        return withAchievements(state, {
          fleet: {
            ...state.fleet,
            food: state.fleet.food - GAME_BALANCE.MESS_FOOD,
            water: state.fleet.water - GAME_BALANCE.MESS_WATER,
            morale,
          },
          messDay: state.fleet.day,
          notifications: [...state.notifications, {
            id: `mess-${Date.now()}`,
            type: 'history' as const,
            title: '🍲 今天开小灶',
            message: `厨子把腌肉切进豆子里，多放了一勺油。士气 ${before} → ${morale}——在海上，这比金币管用。`,
            timestamp: Date.now(),
          }],
        })
      }),


      holdFeast: () => set((state) => {
        if (!state.fleet.currentPortId || state.fleet.isSailing) return state
        if (state.fleet.gold < GAME_BALANCE.FEAST_COST) return state
        if (state.fleet.food < GAME_BALANCE.FEAST_FOOD || state.fleet.water < GAME_BALANCE.FEAST_WATER) return state
        /*
         * 士气封顶时盛宴仍值得办（声望与两方态度照给），但**横幅上那个数必须是实得的**：
         * 士气 80 时报「士气 +30」实际只给 20，玩家等于被多收了 10 点。
         */
        const dMorale = effectiveDelta(state.fleet.morale, GAME_BALANCE.FEAST_MORALE, { max: GAME_BALANCE.MORALE_MAX })
        const newFleet = {
          ...state.fleet,
          gold: state.fleet.gold - GAME_BALANCE.FEAST_COST,
          food: state.fleet.food - GAME_BALANCE.FEAST_FOOD,
          water: state.fleet.water - GAME_BALANCE.FEAST_WATER,
          morale: state.fleet.morale + dMorale,
          fame: state.fleet.fame + GAME_BALANCE.FEAST_FAME,
        }
        useFxStore.getState().fx(
          { kind: 'banner', tone: 'gold', text: '🍖 甲板盛宴！', sub: `士气 +${dMorale} · 声望 +${GAME_BALANCE.FEAST_FAME}` },
          'sell',
        )
        // 第二条线：宴请行商与官吏——商会与王室都记住了这场宴席
        const feastFaction = {
          factionRep: {
            ...state.factionRep,
            guild: Math.min(100, state.factionRep.guild + GAME_BALANCE.GUILD_FEAST),
            crown: Math.min(100, state.factionRep.crown + GAME_BALANCE.CROWN_FEAST),
          },
        }
        return withAchievements(state, {
          ...feastFaction,
          fleet: newFleet,
          notifications: [...state.notifications, {
            id: `feast-${Date.now()}`,
            type: 'history' as const,
            title: '🍖 甲板盛宴',
            message: `你花 ${GAME_BALANCE.FEAST_COST} 金币办了场露天宴席，全船喝得酣畅淋漓。连港口的猫都蹭到了一块咸鱼。`,
            timestamp: Date.now(),
          }],
        })
      }),

      payTribute: () => set((state) => {
        const st = tributeState(
          state.nation, state.fleet.day, state.lastTributeDay,
          state.fleet.cargo, state.fleet.currentPortId, state.fleet.isSailing,
        )
        if (!st || !st.ready) return state
        let cargo = state.fleet.cargo
        for (const g of st.rule.goods) cargo = updateCargo(cargo, g.goodId, -g.qty)
        /*
         * 士气走 effectiveDelta：面板上「回赐：名号+26 · 士气+8」那一行用的是同一个函数
         * （见 PortDetail 的 tributeMorale）。士气 95 时回赐只能给到 5，
         * 写 +8 就是"屏幕数字 ≠ 实际变化"——休整/盛宴/操舵都已经这么改了，这里漏了。
         */
        const dMorale = effectiveDelta(state.fleet.morale, st.rule.gain.morale, { min: 0, max: GAME_BALANCE.MORALE_MAX })
        const newFleet = syncUsedCapacity({
          ...state.fleet,
          cargo,
          fame: state.fleet.fame + st.rule.gain.fame,
          morale: state.fleet.morale + dMorale,
        })
        const factionRep = Object.entries(st.rule.gain.faction).reduce(
          (acc, [k, v]) => ({ ...acc, [k]: Math.max(-100, Math.min(100, (acc[k as FactionId] ?? 0) + (v ?? 0))) }),
          { ...state.factionRep },
        )
        const tributes = state.tributes + 1
        /*
         * 交够 titleAt 次：给一个专属名号（与航路 finale 同一档——不改数值，
         * 只决定"后世怎么记载你"，而且真的在册子里多一页）。
         * 去重仍走 claimedVictories：导入旧存档、重复结算都不会重发。
         */
        const titleDue = tributes >= st.rule.titleAt && !state.claimedVictories.includes(st.rule.title.key)
        const titleClaim: VictoryClaim | null = titleDue
          ? { key: st.rule.title.key, name: st.rule.title.name, desc: st.rule.title.desc }
          : null
        useFxStore.getState().fx(
          {
            kind: 'banner', tone: 'gold',
            text: titleClaim ? `称号 · ${titleClaim.name}` : `进贡 · ${st.rule.label}`,
            sub: titleClaim
              ? `第 ${tributes} 次朝贡 · 册子里多了一页`
              : `名号 +${st.rule.gain.fame} · 士气 +${dMorale} · 第 ${tributes} 次`,
          },
          'milestone',
        )
        return withAchievements(state, {
          fleet: newFleet,
          factionRep,
          lastTributeDay: state.fleet.day,
          tributes,
          /*
           * 每一次朝贡都写一页（不再只在给名号那次写）：
           * 面板承诺"记下你的船名"，册子里就必须查得到。
           */
          ...(() => {
            let lb = appendLogbook(state.logbook, makeTributeEntry(st.rule, state.fleet.day, tributes))
            if (titleClaim) lb = appendLogbook(lb, makeTitleEntry(titleClaim, state.fleet.day))
            return {
              logbook: lb,
              ...(titleClaim ? { claimedVictories: [...state.claimedVictories, titleClaim.key] } : {}),
            }
          })(),
          notifications: [
            ...state.notifications,
            {
              id: `tribute-${state.fleet.day}`,
              type: 'history' as const,
              title: `进贡 · ${st.rule.label}`,
              message: st.rule.gift,
              timestamp: Date.now(),
            },
            ...(titleClaim
              ? [{
                  id: `tribute-title-${titleClaim.key}`,
                  type: 'achievement' as const,
                  title: `称号 · ${titleClaim.name}`,
                  message: titleClaim.desc,
                  timestamp: Date.now(),
                }]
              : []),
          ],
        })
      }),

      /**
       * 操舵挑战结算（第三条线：实时操作）。
       * 奖励沿当前航线「真实推进」——位置直接朝目标挪一段，
       * 省下的天数是真实的，不是进度条上的数字游戏。
       */
      finishHelmRun: (result) => set((state) => {
        const route = state.currentRoute
        // 只有「本段待操舵」状态才结算—— modal 关闭时调用，天然防重复
        if (!state.fleet.isSailing || !route || !state.pendingHelm) return state

        const reward = helmReward(result)
        /*
         * 士气走 effectiveDelta：与结算屏那一行同一个函数（HelmModal 显示
         * 「士气 +N」用的就是它）。原来两边各写一遍 `Math.min(MORALE_MAX, …)`，
         * 士气满时屏幕报 +10、实际 +0 —— 这一段每趟航程都要看一遍。
         */
        const dMorale = effectiveDelta(state.fleet.morale, reward.morale, { min: 0, max: GAME_BALANCE.MORALE_MAX })
        // 奖励按**本段距离**折算，而不是全程剩余距离：
        // 段段可比——不会出现「第 1 段省 15% 全程、第 4 段只省 3%」
        // 这种越到后面操舵越不值钱的隐性惩罚。
        const segmentNm = state.segmentCount > 0
          ? route.distance / state.segmentCount
          : route.distance
        const advanceNm = Math.round(reward.progressBonus * segmentNm * 10) / 10

        const newFleet = {
          ...state.fleet,
          morale: state.fleet.morale + dMorale,
          fame: Math.max(0, state.fleet.fame + reward.fame),
          ships: reward.wear < 0
            ? state.fleet.ships.map(s => s.id === state.fleet.flagshipId
              ? { ...s, durability: Math.max(0, s.durability + reward.wear) }
              : s)
            : state.fleet.ships,
        }
        useFxStore.getState().fx(
          {
            kind: 'banner',
            tone: reward.grade === 'poor' ? 'danger' : 'gold',
            text: `🧭 ${reward.label}`,
            sub: advanceNm > 0
              ? `${reward.comment}（本段少走 ${advanceNm.toFixed(0)} 海里）`
              : reward.comment,
          },
          'port',
        )
        return withAchievements({ ...state, fleet: newFleet }, {
          fleet: newFleet,
          // 里程交给 SailingController 入账（它唯一权威地持有 traveledNm）。
          // 旧的实现直接在 store 里挪 shipPosition，结果被下一帧的
          // positionAtNm(traveledNm) 覆盖——奖励显示省了 15%，船原地不动。
          helmAdvance: { nm: advanceNm, token: (state.helmAdvance?.token ?? 0) + 1 },
          pendingHelm: null,
          gamePhase: 'playing',
          notifications: [...state.notifications, {
            id: `helm-${state.pendingHelm.segmentIndex}-${Date.now()}`,
            type: 'achievement' as const,
            title: `🧭 操舵挑战 · ${reward.label}`,
            message: `${reward.comment}${advanceNm > 0 ? ` 本段少走约 ${advanceNm.toFixed(0)} 海里。` : ''}`,
            timestamp: Date.now(),
          }],
        })
      }),

      markDialogueSeen: (scriptId) => set((state) => (
        state.dialogueSeen.includes(scriptId)
          ? state
          : { dialogueSeen: [...state.dialogueSeen, scriptId] }
      )),

      /**
       * 把这一段的操舵交给水手（跳过）。
       *
       * 唯一的代价是**没有操舵奖励**——不递交 helmAdvance，
       * 所以船不会因为这一段而少走任何海里（这正是"没玩就没赚"）。
       * 不扣士气、不磨损船体、不影响任何结算。
       */
      skipHelmRun: () => set((state) => {
        if (!state.pendingHelm) return state
        const seg = state.pendingHelm.segmentIndex
        return {
          pendingHelm: null,
          gamePhase: 'playing',
          notifications: [...state.notifications, {
            id: `helm-skip-${seg}-${Date.now()}`,
            type: 'history' as const,
            title: '🧭 舵轮交给水手',
            message: `第 ${seg + 1} 段由水手操舵。没人盯舵，风就白白吹过去了——这一段没有操舵奖励。`,
            timestamp: Date.now(),
          }],
        }
      }),

      /**
       * 面板总开关 —— 也是「记录类面板」的唯一路由点。
       *
       * 【为什么要在这里路由】任务 / 日志 / 成就 / 同代船长早就没有侧板版本了：
       * 它们统一进「航海志」整屏。但打开它们的入口不止侧栏一个 ——
       * 岸上的「上一趟留下的那一页」、主屏的「刚带回」回执、翻船后的「继续」
       * 都在调 setActivePanel('event')。以前每个入口各判一次，漏一处就会出现
       * 「点了日志没反应」（岸上那处就是这样：侧板被整屏的岸上视图盖住，
       * 点了等于什么都没发生）。
       * 路由放在这里，所有入口自动走同一条路，且不用各自 import 地图 store。
       */
      setActivePanel: (panel) => {
        const tab = panel ? RECORD_PANEL_TAB[panel] : undefined
        if (tab) {
          /*
           * 【同一个入口按第二次要能关】
           * 记录类（任务/日志/图鉴/成就/船长）走的是 mapStore 的航海志，
           * 不设 activePanel。于是侧栏/数字键的"再点一次收起"对它们失效：
           * 玩家按 2 打开任务，再按 2 还是任务 —— 读作"这个键卡住了"。
           * 其余面板（港口/贸易/…）在调用方是 toggle 语义，这里补上同样的一手。
           */
          const m = useMapStore.getState()
          if (m.recordsOpen && m.logTab === tab) {
            m.closeRecords()
            return
          }
          m.openLogbook(tab)
          return
        }
        /*
         * `setActivePanel(null)` 在这套代码里到处都当"把界面收起来"用
         * （线索跳转、帮助、能力**等等）。航海志是整屏，只清面板不会关它 ——
         * 于是那些地方会变成"点了没反应"。这里兜住：关面板时若正停在资料页，一并退出。
         * 不去动 harbor：岸上有自己的退出口，不该被这行顺带踢回海图。
         */
        if (panel === null && useMapStore.getState().recordsOpen) {
          useMapStore.getState().closeRecords()
        }
        set({ activePanel: panel })
      },

      /**
       * 打捞漂流物。
       *
       * 【为什么用 id 而不是"最近的一个"】玩家点的是**看见的那个**。
       * 若按"离船最近"结算，点在两个漂流物之间时会捞到另一个 —— 看起来像 bug。
       */
      collectDebris: (id) => set((state) => {
        const spot = state.debrisSpots.find(d => d.id === id)
        if (!spot) return state
        const gain = debrisGain(spot.kind)
        const info = DEBRIS_INFO[spot.kind]
        useFxStore.getState().fx(
          { kind: 'float', tone: gain.gold > 0 ? 'gold' : 'safe', text: info.label, sub: gain.text },
          'port',
        )
        useFxStore.getState().cue('splash')
        return withAchievements(state, {
          debrisSpots: state.debrisSpots.filter(d => d.id !== id),
          // 图鉴里点亮这一格：捞过什么，册子替你记着
          collectedDebris: state.collectedDebris.includes(spot.kind)
            ? state.collectedDebris
            : [...state.collectedDebris, spot.kind],
          fleet: {
            ...state.fleet,
            gold: state.fleet.gold + gain.gold,
            /*
             * 【这里原来夹了 Math.min(100, …)，是个孤立的不一致】
             * 港口补给（`supply` action）本来就不设粮水上限，直接
             * `food: state.fleet.food + got.food`，粮水可以堆过 100。
             * 只有打捞这里自己夹了一次 —— 结果粮水满仓时点木桶，
             * 100+6 又被夹回 100，屏幕上**一个数字都没变**，
             * 玩家只会觉得"点了没反应"。承诺 +6 就得真给 +6。
             * 进度条那边本来就有 `Math.min(100, …)` 的显示夹取，不受影响。
             */
            food: state.fleet.food + gain.food,
            water: state.fleet.water + gain.water,
            fame: state.fleet.fame + gain.fame,
          },
          notifications: [...state.notifications, {
            id: `debris-${id}-${Date.now()}`,
            type: 'discovery' as const,
            title: `打捞 · ${info.label}`,
            message: `${info.hint}（${gain.text}）`,
            timestamp: Date.now(),
          }],
        })
      }),
      /**
       * 拾起一件海上遗物。
       *
       * 【为什么收益里没有金币】2026-11-07 用户定的方向：钱重要，但本作卖的是
       * 航路、名号与见闻，不是账本。遗物给的是**名号**（声望）、补给与士气——
       * 前者是"别人怎么说你"，后两者是"你的船还能撑多久"。
       *
       * 【为什么历史与神话的收益结构不同】史实让人知道自己在哪（名号），
       * 神话让人还敢往前走（士气）。所以神话遗物的士气给得更多、
       * 补给更少——那是两种不同的"带回船上的东西"。
       *
       * 【只拾一次】遗物是永久的世界物件，不是会漂走的漂流物。
       * 重复点击不结算任何东西（否则玩家会站在原地反复点同一件）。
       *
       * 【必须真的开过去】超了 `RELIC_PICKUP_NM` 就**不结算**：
       * 遗物是"半埋在海里的旧物，它一直在那儿等着有人路过"——
       * 在塞维利亚点一下就能捞走亚速尔外海的白骨，这句话就成空话了。
       * 超距时只回一句「还在多少海里外」，并把它**设为目的地**：
       * 与"点地图上的那个点"走同一条链路（sailToWaypoint / changeCourse），
       * 于是玩家点它 = 想过去，系统就给一条真能走过去的航线。
       */
      collectRelic: (id) => {
        const state = get()
        if (state.collectedRelics.includes(id)) return
        const relic = findRelic(id)
        if (!relic) return
        /*
         * 不在此季的遗物，海面上根本没有它。
         *
         * 【为什么闸门要放在这里】2D/3D 层已经按季节过滤了，
         * 但换季的一瞬间 DOM 可能还留着上一个季的标记（还没重渲染），
         * 或者玩家在旧帧上点到了它。**看不见的东西不许被拾走**——
         * 否则"秋天才有海妖的肋骨"这句话就是假的。
         */
        if (!relicInSeason(relic, state.fleet.day)) return

        const pos = state.shipPosition
        const distNm = pos ? relicDistanceNm(pos[0], pos[1], relic) : Infinity

        // ---- 太远：不结算，只回执 + 设为目的地 ----
        if (!pos || distNm > RELIC_PICKUP_NM) {
          const nm = Number.isFinite(distNm) ? Math.round(distNm).toLocaleString('zh-CN') : '—'
          // 手上已经有一份待确认的航程计划：别把两件事搅在一起
          // （真机上这一刻基本到不了——计划弹层盖着地图，点不到遗物），
          // 但话必须说准：不能嘴上说"已把航向对准它"却什么也没做。
          const busy = !!state.pendingVoyage
          set(s => ({
            notifications: [...s.notifications, {
              id: `relic-far-${id}-${Date.now()}`,
              type: 'discovery' as const,
              title: `太远了 · ${relic.name}`,
              message: !pos
                ? '船还没下水，先定个航向。'
                : busy
                  ? `还在 ${nm} 海里外。先把手上的航程计划定下来，再去捞它。`
                  : `还在 ${nm} 海里外。已把航向对准它——开过去就能捞起来。`,
              timestamp: Date.now(),
            }],
          }))
          if (!pos || busy) return
          const waypoint: Waypoint = {
            latitude: relic.lat,
            longitude: relic.lng,
            name: relic.name,
          }
          if (state.fleet.isSailing) {
            state.changeCourse(waypoint)
          } else {
            state.setWaypoint(waypoint)
            state.sailToWaypoint(waypoint)
          }
          return
        }

        const g = relic.gain
        useFxStore.getState().fx(
          { kind: 'float', tone: 'gold', text: relic.name, sub: `名号 +${g.fame} · 士气 +${g.morale}` },
          'port',
        )
        useFxStore.getState().cue('splash')
        /*
         * 有的遗物不只是"一件东西"，它标着一条路。
         *
         * 【为什么要在回执里说清】"风暴带不再拖慢你"是一条**规则**变了，
         * 但玩家手上只多了一个图标。不说，他只会觉得"这局好像顺了一点"，
         * 而不会知道是哪件东西改的——那这条设计等于没做。
         */
        const learnsPassage = !!relic.passage && !state.knownPassages.includes(relic.passage)
        const passageName = relic.passage
          ? SEA_PHENOMENA.find(p => p.id === relic.passage)?.name ?? '那条航路'
          : ''
        set((state) => withAchievements(state, {
          // 图鉴里点亮这一格：拾过什么，册子替你记着
          collectedRelics: [...state.collectedRelics, id],
          knownPassages: learnsPassage
            ? [...state.knownPassages, relic.passage as string]
            : state.knownPassages,
          fleet: {
            ...state.fleet,
            fame: state.fleet.fame + g.fame,
            // 粮水/士气都不夹取：承诺 +6 就得真给 +6（见上面打捞那段注释），
            // 显示层自己有 Math.min(100, …) 的夹取。
            food: state.fleet.food + g.food,
            water: state.fleet.water + g.water,
            morale: state.fleet.morale + g.morale,
          },
          notifications: [...state.notifications,
            {
              id: `relic-${id}-${Date.now()}`,
              type: 'discovery' as const,
              title: `拾起 · ${relic.name}`,
              message: relic.note,
              timestamp: Date.now(),
            },
            ...(learnsPassage ? [{
              id: `passage-${relic.passage}-${Date.now()}`,
              type: 'history' as const,
              title: `识得此路 · ${passageName}`,
              // 说出后果，而不是"你获得了知识"这种空话
              message: `此后穿过${passageName}不再减速——你知道那条贴着岸走的窄水道在哪。`,
              timestamp: Date.now(),
            }] : []),
          ],
        }))
      },
      addNotification: (notification) => set((state) => ({ notifications: [...state.notifications, { ...notification, timestamp: Date.now() }] })),
      removeNotification: (id) => set((state) => ({ notifications: state.notifications.filter(n => n.id !== id) })),
      nextTutorialStep: () => set((state) => ({ tutorialStep: state.tutorialStep + 1 })),
      skipTutorial: () => set({ tutorialStep: -1 }),
      setShowHelp: (show) => set({ showHelp: show }),

      markLogbookRead: () => set((state) => ({ logbook: markAllRead(state.logbook) })),

      /*
       * 翻船之后不清进度、以参观模式继续看海。
       *
       * 【为什么不是"重新起航"一条路】
       * 日志、图鉴、称号都是这一局攒下来的东西，因为一次士气归零全清掉，
       * 等于前面所有"会累积"的承诺一次性作废。参观模式本来就不判胜负、
       * 不扣粮水、耐久有下限，正好接住"我就想再看看这张海图"的人。
       * 资源拉回可航行区间是必要的：否则点完继续，开船第一天又断粮，
       * 「继续」就成了假按钮。
       */
      continueAsVisitor: () => (useMapStore.getState().openLogbook('journal'), set((state) => ({
        gameMode: 'visitor',
        gamePhase: 'playing',
        currentEvent: null,
        tutorialStep: -1,
        showHelp: false,
        // 日志已经搬到「航海志」整屏：翻到那一页（原来设 activePanel:'event'，
        // 而那个侧板版本已经不存在了，点了会静默什么都不发生）
        notifications: [],
        fleet: {
          ...state.fleet,
          isSailing: false,
          morale: Math.max(state.fleet.morale, 60),
          food: Math.max(state.fleet.food, 60),
          water: Math.max(state.fleet.water, 60),
          ships: state.fleet.ships.map(sh => ({
            ...sh,
            durability: Math.max(sh.durability, 40),
          })),
        },
        logbook: appendLogbook(state.logbook, {
          id: `title-continue-${state.fleet.day}`,
          kind: 'title',
          day: state.fleet.day,
          portId: null,
          title: '另外一页 · 船还在',
          text: '那天以后，账本合上了，海图没有。换个走法，接着往外看。',
          aside: '不用重来，也不必交代去了哪儿。',
          hint: null,
          targetPortId: null,
          read: false,
        }),
      }))),

      donateRelic: () => set((state) => {
        const portId = state.fleet.currentPortId
        if (portId == null || state.fleet.isSailing) return state
        if (portFaction(portId) !== 'scholars') return state
        const next = donatableRelics(state.collectedRelics, state.donatedRelics)[0]
        if (!next) return state
        const gain = donateFame(state.factionRep.scholars ?? 0)
        /*
         * 回执走横幅（与朝贡同一档）：报呈是"一次性动作"，它需要一个当场的声音，
         * 而册子里那一页是事后才翻得到的东西 —— 两者都要有。
         */
        useFxStore.getState().fx(
          { kind: 'banner', tone: 'gold', text: `报呈 · ${next.name}`, sub: `名号 +${gain} · 公会抄了一份存档` },
          'milestone',
        )
        return withAchievements(state, {
          fleet: { ...state.fleet, fame: state.fleet.fame + gain },
          // 账记在状态里（册子会被 120 条上限丢页，不能拿它当凭据）
          donatedRelics: [...state.donatedRelics, next.id],
          logbook: appendLogbook(
            state.logbook,
            makeDonationEntry(next, state.fleet.day, gain, portId),
          ),
        })
      }),

      retire: () => set((state) => {
        if (state.fleet.isSailing || state.fleet.currentPortId == null) return state
        if (state.gamePhase === 'retired' || state.gamePhase === 'gameover') return state
        return { gamePhase: 'retired' }
      }),

      resetGame: () => {
        const startPort = ports.find(p => p.id === 6)
        set({
          ...initialGameState,
          activePanel: null, tutorialStep: -1, showHelp: false,
          notifications: [], seenHistoricalEvents: [],
          waypoint: null, simSpeed: 3,
          shipPosition: startPort ? [startPort.latitude, startPort.longitude] : null,
          lastEventDay: 0,
          /*
           * 这几个字段挂在 GameStore 上（不在 initialGameState 里），
           * 展开 initialGameState 不会重置它们：
           *   · messDay 若留着上一局的值，新局跑到同一天会误判「今天已开过小灶」；
           *   · debrisSpots / seaOmen / lastPhenomenonId 会带着上一局的海面残留。
           */
          seaOmen: null, lastPhenomenonId: null, lastOmenDay: -99, debrisSpots: [], messDay: -1,
        })
      },
    }),
    {
      // 存档键与版本号只在 utils/saveFile.ts 定义一份：导出/导入读的是同一把钥匙，
      // 版本校验不该和这里各写一个数字（曾经吃过"两处写死会漂"的亏）。
      name: SAVE_KEY,
      version: SAVE_VERSION,
      /*
       * 【后备存储：localStorage 抛错时不许把整局带走】
       * zustand 5 的 persist 直接 `storage.setItem(...)`，没有 try/catch。
       * 存储被禁（策略/配额/某些无痕）时异常会顺着 set() 冒进动作里 →
       * React 事件里抛出的异常等于白屏。这里换成"永不抛"的包装，
       * 并在第一次失败时告诉玩家一句实话：这一局不会保存。
       */
      /*
       * 【逐帧字段合并写入（2026-12-15）】航行时 SailingController 每帧写两次
       * state（船位 + 航线进度），persist 每次都把整份存档序列化并写盘——
       * 实测 113 次/秒。外层 createCoalescedSaveStorage 只在「除逐帧字段外
       * 全都没变」时把落盘合并成每秒一次；其余状态变化仍然同步写。
       */
      storage: createCoalescedSaveStorage(
        createJSONStorage(() =>
          createSafeStorage(
            typeof localStorage !== 'undefined' ? localStorage : null,
            () => {
              useFxStore.getState().fx(
                { kind: 'float', tone: 'danger', text: '无法写入存档', sub: '浏览器拒绝了本地存储，这一局不会保存' },
                'error',
              )
            },
          ),
        ),
      ),
      onRehydrateStorage: () => (state, error) => {
        if (error) {
          console.warn('存档数据损坏，已重置', error)
          return
        }
        if (!state) return
        if (!state.shipPosition) {
          const portId = state.fleet.currentPortId ?? 6
          const startPort = ports.find(p => p.id === portId)
          if (startPort) {
            state.shipPosition = [startPort.latitude, startPort.longitude]
          }
        }
      },
      migrate: (persistedState, version) => {
        if (!persistedState) return persistedState
        const pState = persistedState as Partial<GameState> & { fleet?: Partial<Fleet>; shipPosition?: [number, number] | null }
        // v1→v2/v3: 补 shipPosition
        if (version < 2 && pState.fleet?.currentPortId && !pState.shipPosition) {
          const startPort = ports.find(p => p.id === (pState.fleet.currentPortId ?? 6))
          if (startPort) {
            pState.shipPosition = [startPort.latitude, startPort.longitude]
          }
        }
        // v1/v2→v3: 补 fame、marketStock、seenMarketTips、victoryDay
        if (version < 3) {
          if (pState.fleet && pState.fleet.fame === undefined) pState.fleet.fame = 0
          if (!pState.marketStock) pState.marketStock = createInitialMarketStock()
          if (!pState.seenMarketTips) pState.seenMarketTips = []
          if (pState.victoryDay === undefined) pState.victoryDay = null
        }
        // v3→v4: 补 flagshipId（老存档没有该字段时，默认第一艘船为旗舰）
        if (version < 4 && pState.fleet) {
          const ships = pState.fleet.ships
          if (pState.fleet.flagshipId === undefined && ships && ships.length > 0) {
            pState.fleet.flagshipId = ships[0].id
          }
        }
        // v4→v5: 补 trait、eventFlags、stats、achievements
        if (version < 5) {
          if (pState.fleet && pState.fleet.trait === undefined) pState.fleet.trait = null
          if (!pState.eventFlags) pState.eventFlags = {}
          if (!pState.stats) pState.stats = createInitialStats()
          if (!pState.achievements) pState.achievements = []
        }
        // v5→v6: 补 pendingVoyage、routeIntel、rivals、rivalNews、officers
        if (version < 6) {
          if (pState.pendingVoyage === undefined) pState.pendingVoyage = null
          if (!pState.routeIntel) pState.routeIntel = {}
          if (!pState.rivals) pState.rivals = RIVALS.map(r => ({ ...r }))
          if (!pState.rivalNews) pState.rivalNews = []
          if (!pState.officers) pState.officers = []
        }
        // v6→v7: 补派系声望、名船员名册、身份取向（第二条线）
        if (version < 7) {
          if (!pState.factionRep) pState.factionRep = createInitialFactionRep()
          if (!pState.crewRoster) pState.crewRoster = []
          if (!pState.notoriety) pState.notoriety = createInitialNotoriety()
        }
        // v7→v8: 补操舵挑战已用航段记录（第三条线；v14 起该字段作废，
        // 由「每段必经」的 pendingHelm 机制取代，见下方迁移）
        if (version < 8) {
          // 旧字段名已从 GameState 移除，这里只做清理，不补默认值
          const stale = pState as Partial<GameState> & { helmDoneRoutes?: string[] }
          delete stale.helmDoneRoutes
        }
        // v8→v9: 补天候系统（环境线）
        if (version < 9) {
          if (!pState.weather) pState.weather = createInitialWeather()
        }
        // v9→v10: 补剧情致辞已播记录（剧情线）
        if (version < 10) {
          if (!pState.dialogueSeen) pState.dialogueSeen = []
        }
        // v10→v11: 航速档位并入航段方针。
        // 老存档里的 speedMode 字段作废（新的唯一旋钮是 stance），
        // 顺便补齐航段系统的初始字段，避免读档后卡在「抉择中」却没有待选内容。
        if (version < 11) {
          const stale = pState as Partial<GameState> & { speedMode?: string }
          delete stale.speedMode
          if (pState.segmentCount === undefined) pState.segmentCount = 0
          if (pState.segmentIndex === undefined) pState.segmentIndex = 0
          if (pState.stance === undefined) pState.stance = 'steady'
          if (pState.pendingSegment === undefined) pState.pendingSegment = null
          // 存档停在「航段抉择」但没有待选内容 → 落回正常航行
          if (pState.gamePhase === 'segment' && !pState.pendingSegment) {
            pState.gamePhase = 'playing'
          }
        }
        // v11→v12: 磨损改为累进余数制（谨慎 ×0.3 不再被取整抹成 0）
        if (version < 12) {
          if (pState.fleet && pState.fleet.durabilityCarry === undefined) {
            pState.fleet.durabilityCarry = 0
          }
        }
        // v12→v13: 航线起点入档。
        // 老存档没有 routeOrigin，读档后地图画不出「整条航线」，
        // 船走的线与图上画的线会对不上。退化处理：用当前船位当起点。
        if (version < 13) {
          if (pState.routeOrigin === undefined) {
            pState.routeOrigin = pState.shipPosition
              ? [pState.shipPosition[0], pState.shipPosition[1]]
              : null
          }
        }
        // v13→v14: 操舵从「可选加分」改为「每段必经的节拍」。
        // 旧的 helmDoneRoutes（每段一次机会的记录）作废——
        // 新机制由 pendingHelm/helmAdvance 驱动，天然不会重复结算。
        // 老存档若停在旧操舵界面（gamePhase 仍是 'helm' 且没有待操舵内容），
        // 落回正常航行，避免卡在打不开的模态里。
        if (version < 14) {
          const stale = pState as Partial<GameState> & { helmDoneRoutes?: string[] }
          delete stale.helmDoneRoutes
          if (pState.pendingHelm === undefined) pState.pendingHelm = null
          if (pState.helmAdvance === undefined) pState.helmAdvance = null
          if (pState.gamePhase === 'helm' && !pState.pendingHelm) {
            pState.gamePhase = 'playing'
          }
        }
        // v14→v15: 玩法模式（captain 完整玩法 / visitor 只逛逛）。
        // 老存档一律按船长模式读入——不要把老玩家突然扔进参观模式。
        if (version < 15) {
          if (pState.gameMode === undefined) pState.gameMode = 'captain'
        }
        // v15→v16: 航海日志 / 称号 / 漂流物图鉴。
        // 老存档不是"丢了几页"，而是那时候还没有这本册子 —— 从空册子开始，
        // 已有的 discoveredPorts / achievements / stats 会在图鉴里立刻显示成已点亮。
        if (version < 16) {
          if (!Array.isArray(pState.logbook)) pState.logbook = []
          if (!Array.isArray(pState.claimedVictories)) pState.claimedVictories = []
          if (!Array.isArray(pState.collectedDebris)) pState.collectedDebris = []
          // 老存档可能已经在「胜利结局」阶段，不能把它留在停机画面里
          if (pState.gamePhase === 'gameover' && pState.victoryDay != null) {
            pState.gamePhase = 'playing'
          }
        }
        /*
         * v16→v17: 开局国别与它那条传说。
         * 老存档**不补成默认国别**：那等于给一个已经跑了三十天的船长
         * 凭空换国籍、白送「起手声望」，还会在海图上多出一个他没听说过的传说点。
         * 补 null = "这一局没有国别故事"，其余一切照旧。
         */
        if (version < 17) {
          if (pState.nation === undefined) pState.nation = null
          if (!Array.isArray(pState.collectedLegends)) pState.collectedLegends = []
        }
        /*
         * v17→v18: 国别故事线（三段航路）。
         * 老存档补空数组 = "一段都没走过"。**不能补成"已走过"**：
         * 那会把三段的名号与势力声望一次性白送出去。
         */
        if (version < 18) {
          if (!Array.isArray(pState.storyDone)) pState.storyDone = []
        }
        /*
         * v18→v19: 朝贡（只有大明用得到）。
         * 补 -99 = "从没交过"，所以第一次进广州就能交；
         * **不能补成 0**：第 0 天交过的话，开局当天就进冷却，玩家会以为坏了。
         */
        if (version < 19) {
          if (pState.lastTributeDay === undefined) pState.lastTributeDay = -99
        }
        /*
         * v19→v20: 朝贡次数（够 3 次给名号）。
         * 老存档补 0 是诚实的：册子上确实没记过你交过几次，不能替玩家虚报。
         */
        if (version < 20) {
          if (pState.tributes === undefined) pState.tributes = 0
        }
        /*
         * v20→v21: 最近触发过的事件 id（防重复的滑动窗口）。
         * 老存档补空数组是诚实的：那一局过去遇到过什么，我们并没有记账，
         * 不能凭空编一串 id 出来——玩家最多再多遇到一次旧事件，不影响任何数值。
         */
        if (version < 21) {
          if (!Array.isArray(pState.recentEvents)) pState.recentEvents = []
        }
        /*
         * v21→v22：已报呈的遗物 id。
         * 老存档补空数组是诚实的：那一局过去报呈过什么我们没记账，
         * 补空最多让玩家能把手上那几件再报一次（名号 +6/+12），不涉及任何金钱与航程。
         * 反过来凭空编一串 id 会让"报呈"这个按钮凭空消失。
         */
        if (version < 22) {
          if (!Array.isArray(pState.donatedRelics)) pState.donatedRelics = []
        }
        /*
         * v23：把老存档里"整条事件对象"的日志压成瘦快照。
         * 不压也能跑（完整对象是 `LoggedEvent` 的超集，渲染照常），
         * 但老档会一直背着 1.5KB/条的日志 —— 而这份数据每次 setState 都要重新序列化。
         */
        if (version < 23 && Array.isArray(pState.eventLog)) {
          pState.eventLog = (pState.eventLog as EventLogEntry[]).map((e) => {
            const ev = e.event as unknown as GameEvent
            if (ev == null || !ev.choices) return e
            return {
              ...e,
              event: {
                id: ev.id,
                type: ev.type,
                sceneKey: ev.sceneKey,
                title: ev.title,
                choices: (ev.choices ?? []).map(c => ({ text: c.text })),
              },
            }
          })
        }
        /*
         * v23→v24：航段状态、上次来港、当日加餐标记开始入档。
         * 之前这几项不在 partialize 里：在「航段抉择」时刷新，读回来停在 segment
         * 却没有待选内容 → 面板不弹、船也不开（整局软锁）；stance / segmentCount
         * 一并丢失，航段节拍也失效。老档没有这些记录 → 补中性缺省；
         * 还在海上的老档由 merge 按同一公式重算 segmentCount。
         */
        if (version < 24) {
          if (pState.segmentCount === undefined) pState.segmentCount = 0
          if (pState.segmentIndex === undefined) pState.segmentIndex = 0
          if (pState.stance === undefined) pState.stance = 'steady'
          if (pState.pendingSegment === undefined) pState.pendingSegment = null
          if (pState.lastPortId === undefined) pState.lastPortId = null
          if ((pState as Partial<GameState> & { messDay?: number }).messDay === undefined) {
            (pState as Partial<GameState> & { messDay?: number }).messDay = -1
          }
          if (pState.gamePhase === 'segment' && !pState.pendingSegment) {
            pState.gamePhase = 'playing'
          }
        }
        return persistedState
      },
      partialize: (state) => ({
        fleet: state.fleet,
        currentRoute: state.currentRoute,
        routeProgress: state.routeProgress,
        routeOrigin: state.routeOrigin,
        waypoint: state.waypoint,
        // V24：航段状态、上次来港、当日加餐标记 —— 刷新后不丢段、不丢方针、不软锁
        segmentCount: state.segmentCount,
        segmentIndex: state.segmentIndex,
        stance: state.stance,
        pendingSegment: state.pendingSegment,
        lastPortId: state.lastPortId,
        messDay: state.messDay,
        shipPosition: state.shipPosition,
        simSpeed: state.simSpeed,
        completedTasks: state.completedTasks,
        activeTasks: state.activeTasks,
        eventLog: state.eventLog,
        discoveredPorts: state.discoveredPorts,
        gamePhase: state.gamePhase,
        tutorialStep: state.tutorialStep,
        seenHistoricalEvents: state.seenHistoricalEvents,
        lastEventDay: state.lastEventDay,
        marketStock: state.marketStock,
        seenMarketTips: state.seenMarketTips,
        victoryDay: state.victoryDay,
        eventFlags: state.eventFlags,
        recentEvents: state.recentEvents,
        stats: state.stats,
        achievements: state.achievements,
        // 只存算完了的计划：null 是本次会话里的中间态，存档不该把它带过去
        // （读档后没有那条排队的 A*，面板会永远停在「正在测算航线」）
        pendingVoyage: state.pendingVoyage?.route ? state.pendingVoyage : null,
        routeIntel: state.routeIntel,
        rivals: state.rivals,
        rivalNews: state.rivalNews,
        officers: state.officers,
        factionRep: state.factionRep,
        crewRoster: state.crewRoster,
        notoriety: state.notoriety,
        pendingHelm: state.pendingHelm,
        helmAdvance: state.helmAdvance,
        weather: state.weather,
        dialogueSeen: state.dialogueSeen,
        gameMode: state.gameMode,
        logbook: state.logbook,
        claimedVictories: state.claimedVictories,
        collectedDebris: state.collectedDebris,
        collectedRelics: state.collectedRelics,
        donatedRelics: state.donatedRelics,
        knownPassages: state.knownPassages,
        nation: state.nation,
        collectedLegends: state.collectedLegends,
        storyDone: state.storyDone,
        lastTributeDay: state.lastTributeDay,
        tributes: state.tributes,
      }),
      // 存档软锁修复：存档里若停在事件阶段但事件未持久化，重开时落回 playing
      merge: (persisted, current) => {
        const merged = { ...current, ...(persisted as object) } as GameState & GameStore
        if (merged.gamePhase === 'event' && !merged.currentEvent) {
          merged.gamePhase = 'playing'
        }
        // 停在操舵阶段但没有待操舵内容 → 落回正常航行（软锁修复）
        if (merged.gamePhase === 'helm' && !merged.pendingHelm) {
          merged.gamePhase = 'playing'
        }
        // 待选内容被改坏（缺 index/total）→ 当作没有，下面的软锁兜底会落回 playing
        if (
          merged.pendingSegment
          && (typeof merged.pendingSegment.index !== 'number' || typeof merged.pendingSegment.total !== 'number')
        ) {
          merged.pendingSegment = null
        }
        // 停在航段抉择但没有待选内容 → 落回正常航行（软锁修复）
        if (merged.gamePhase === 'segment' && !merged.pendingSegment) {
          merged.gamePhase = 'playing'
        }
        /*
         * 船在海上但航段计数丢了（V24 之前不落盘，或老档没有）：
         * 按出航时的同一公式（基准天数 → 段数）重算，航段节拍不至于整趟失效。
         * 进度已越过若干段界也没关系：syncSegmentBoundary 每次只推进一段。
         */
        if (merged.fleet?.isSailing && merged.currentRoute && !(merged.segmentCount > 0)) {
          merged.segmentCount = segmentCountFor(
            calculateSailingDays(merged.currentRoute, merged.fleet, merged.officers),
          )
        }
        // 方针只认三种合法值：存档被改坏或出现旧值 → 回按部就班（不抛错、不白得倍率）
        if (merged.stance !== 'rush' && merged.stance !== 'steady' && merged.stance !== 'careful') {
          merged.stance = 'steady'
        }
        if ((merged as unknown as { messDay?: number }).messDay === undefined) {
          (merged as unknown as { messDay?: number }).messDay = -1
        }
        /*
         * 老存档没有国别（这一层是 2026-11-12 才有的）：
         * 补成 null 而不是默认西班牙——`nation: null` 表示"这一局没有国别故事"，
         * 传说判定那边会直接跳过。**不许**在读取时偷偷把老存档改成西班牙：
         * 那会给一个已经在海上跑了 30 天的玩家凭空换来一份王室声望。
         */
        merged.nation = merged.nation ?? null
        merged.collectedLegends = merged.collectedLegends ?? []
        merged.storyDone = merged.storyDone ?? []
        merged.lastTributeDay = merged.lastTributeDay ?? -99
        merged.tributes = merged.tributes ?? 0
        return merged
      },
    }
  )
)

/**
 * 「掮客推荐」：在当前港口、当前金币、当前空舱下，最值得跑的一趟买卖。
 *
 * 【为什么要这个东西】
 * 量化过新玩家的第一分钟：到地图后 12 秒内被 7 个全屏层打断
 * （出航计划 → 方针 1/2 → 操舵 → 方针 2/2 …），而 75 秒里一分钱没进账、
 * 飘字 0 次。4399 那一类游戏的手感恰恰相反：**手上一直在动，结果立刻回来**。
 * 它们也从不让新手自己找"该干什么"——第一关永远是送上门的一次成功。
 *
 * 这张卡就是那次成功：把"该买什么、卖到哪、几天到、赚多少"一次说完，
 * 点一下直接设航向。
 *
 * 【数字必须与结算完全一致，所以全部走同一个来源】
 *   买价   selectBuyPrice   （与 buyGood 同）
 *   卖价   selectSellPrice  （与 sellGood 同）
 *   可买量 min(空舱, 买得起的数量, 本港库存)
 *   天数   voyageDays(真实航线, 真实风向, 当前天候)  （与出航计划面板同）
 * 少一样都会出现"卡片说赚 1095、实际到账 700"。
 *
 * 【天数为什么必须含天候（第 33 轮）】
 * 原来这里用 `calculateSailingDays`，那个函数**不含天候倍率**；
 * 而出航计划面板的「约 N 天可达」含天候。于是同一趟航，卡片写「3 天」、
 * 点下去的面板写「约 6 天可达」（暴风雨 sailMul 0.55）——玩家点一下就发现
 * 两个数字打架。现在两边都走 utils/voyage.voyageDays。
 *
 * 【排序用直线距离，最终数字用真实航线】
 * 每港每货都算真实航线（要绕开陆地寻路）会让进港明显卡顿；
 * 而排序只需要一个稳定的相对量。命中那一单最后会用真实航程重算距离与天数，
 * 所以**屏幕上显示的数字仍然是准的**——只有"选哪一单"用了近似。
 */
export interface BrokerDeal {
  goodId: number
  goodName: string
  toPortId: number
  toPortName: string
  toLat: number
  toLng: number
  buy: number
  sell: number
  qty: number
  unitProfit: number
  totalProfit: number
  nm: number
  /** 显示用天数：与出航计划面板的「约 N 天可达」同口径（含天候） */
  days: number
}

/**
 * 推荐门槛：**每天**净赚少于这么多就不推。
 *
 * 实测：卖掉第一批货之后，加的斯只剩"丝绸 233→301、35 天、4040 海里、+340 金"
 * 这种单子（约 10 金/天）。把它摆在左下角，等于告诉新手"去跑一个月赚 340"——
 * 4399 绝不会这么干。宁可什么都不显示，也不要推一个不值得跑的单。
 */
const MIN_DEAL_PROFIT_PER_DAY = 45

export function selectBestDeal(state: GameState): BrokerDeal | null {
  const fromPortId = state.fleet.currentPortId
  if (!fromPortId || state.fleet.isSailing) return null
  const fromPort = ports.find(p => p.id === fromPortId)
  if (!fromPort) return null

  const freeSpace = state.fleet.ships.reduce((sum, sh) => sum + Math.max(0, sh.capacity - sh.usedCapacity), 0)
  if (freeSpace < 1) return null
  const gold = state.fleet.gold

  type Cand = { goodId: number; goodName: string; toPortId: number; buy: number; sell: number; qty: number; unit: number; est: number }

  /** 在给定的一圈目的港里挑"每海里最赚"的那一单；挑不出来或不够门槛就返回 null */
  const pickFrom = (ring: Port[]): BrokerDeal | null => {
    let best: Cand | null = null

    for (const pg of portGoods) {
      if (pg.portId !== fromPortId) continue
      const buy = selectBuyPrice(state, fromPortId, pg.goodId)
      if (buy == null || buy < 1) continue
      const stock = state.marketStock[`${fromPortId}:${pg.goodId}`] ?? pg.stock
      const qty = Math.min(freeSpace, Math.floor(gold / buy), stock)
      if (qty < 1) continue
      const good = goods.find(g => g.id === pg.goodId)
      if (!good) continue

      for (const p of ring) {
        /*
         * 预览必须传"买入港"当起运港：这批货是**在 fromPortId 买的**，
         * 卖到 p 时能拿到多远的那一档溢价，要和真跑一趟完全一致。
         * 不传的话预览会用当前货舱里的老票（或什么都不加）→ 面板写 120、入账 100。
         */
        const sell = selectSellPrice(state, p.id, pg.goodId, fromPortId)
        if (sell == null) continue
        const unit = sell - buy
        if (unit <= 0) continue
        // 排序指标：每海里能赚多少
        const straight = haversineNm(fromPort.latitude, fromPort.longitude, p.latitude, p.longitude)
        const est = (unit * qty) / Math.max(1, straight)
        if (!best || est > best.est) {
          best = { goodId: pg.goodId, goodName: good.nameCn, toPortId: p.id, buy, sell, qty, unit, est }
        }
      }
    }
    if (!best) return null

    const toPort = ports.find(p => p.id === best!.toPortId)
    if (!toPort) return null

    // 真实航程 + 真实风向系数（与 sailToWaypoint / confirmDeparture 同一套）
    const geom = getRouteGeometry([fromPort.latitude, fromPort.longitude], [toPort.latitude, toPort.longitude])
    const nm = Math.round(geom.totalNm)
    const windFavor = windFavorForRoute([fromPort.latitude, fromPort.longitude], [toPort.latitude, toPort.longitude], state.fleet.day, geom.points)
    const route: Route = {
      id: -1, fromPortId, toPortId: toPort.id, distance: nm, dangerLevel: 2, windFavor,
    }
    const days = calculateSailingDays(route, state.fleet, state.officers)

    const totalProfit = best.unit * best.qty
    if (totalProfit / Math.max(1, days) < MIN_DEAL_PROFIT_PER_DAY) return null

    return {
      goodId: best.goodId,
      goodName: best.goodName,
      toPortId: toPort.id,
      toPortName: toPort.nameCn,
      toLat: toPort.latitude,
      toLng: toPort.longitude,
      buy: best.buy,
      sell: best.sell,
      qty: best.qty,
      unitProfit: best.unit,
      totalProfit,
      nm,
      // 显示用的天数走 voyageDays（含天候），与出航计划面板的「约 N 天可达」同口径。
      //
      // 【门槛仍用上面那个不含天候的 days】门槛是**平衡参数**
      // （MIN_DEAL_PROFIT_PER_DAY），改它会改变推荐哪些单子——那是设计决定，
      // 不该顺手改。门槛与显示各司其职：门槛管"值不值得推"，显示管"这趟要几天"。
      days: voyageDays({
        distanceNm: nm,
        windFavor,
        phenomenonFactor: routePhenomenonFactor(geom.points, state.fleet.day, state.knownPassages),
        fleet: state.fleet,
        officers: state.officers,
        weather: state.weather,
      }),
    }
  }

  /*
   * 【2026-12-07：先推没去过的地方】
   *
   * 原来的排序指标是「每海里能赚多少」（`unit*qty / 直线海里`）。分母是距离，
   * 所以**离得最近的港永远排第一** —— 这一条当初是故意写的（新手第一单必须赢），
   * 但副作用是：玩家只要照掮客走，就永远在短跳里转。
   * 实测（.workbuddy/probe-broker.mjs，1440×900）：
   *   只去过母港       → 丝绸×5 → 加的斯（1 天）
   *   去过 5 个港      → 丝绸×5 → 加的斯（1 天）
   *   去过 9 个港      → 丝绸×5 → 加的斯（1 天）   ← 加勒比一圈都跑遍了，还在推开局那单
   * 而正戏一趟是 36 天（广州→伦敦），金钱上远洋还只有近海的 0.71×
   * （见 sim:economy）。两边一起作用，玩家没有任何理由离开母港。
   *
   * 【为什么不是"给新港加权"】加权改不了这个：加的斯 est=7.13 金/海里，
   * 一个 1000nm 外的新港 est≈1.0，乘 1.6 也只有 1.6，照样输。指标本身就在惩罚远航。
   *
   * 【为什么分两轮而不是换指标】换成"金/天"会直接推翻"开局第一单必须赢"
   * 这条硬设计，那是平衡改动、得重跑经济模拟。分两轮不动任何数值：
   *   · 第一轮只在**没去过的港**里挑 —— 开局 `discoveredPorts` 只有母港，
   *     20 个候选全是新的，排序与改动前逐条一致，**开局第一单一个数都不变**；
   *   · 挑不出（新港都太远 / 过不了 MIN_DEAL_PROFIT_PER_DAY）→ 退回全量，
   *     所以绝不会出现"以前有推荐、现在没有了"。
   * 地图摊开之后，掮客自然开始把人往外推，而不是在原地教刷。
   */
  const unvisited = ports.filter(p => p.id !== fromPortId && !state.discoveredPorts.includes(p.id))
  return pickFrom(unvisited) ?? pickFrom(ports.filter(p => p.id !== fromPortId))
}

/**
 * 「卸货金额」：船上现有货物在本港全部卖出能拿多少钱。
 *
 * 【为什么需要】
 * 实测第一笔钱的闭环：掮客卡把你送到加的斯只要 2 秒，但到港后船舱是空的
 * ——卡片只设了航向，没帮你买货；到了港也没人提醒你卖。
 * 于是"+670"这个承诺在真实操作里一分钱都落不了地。
 *
 * 这里算的就是"现在卖掉能拿多少"，与 sellGood 用同一个 selectSellPrice，
 * 所以卡片显示的数就是点到账的数（有单测对账）。
 */
export interface CargoSale {
  items: { goodId: number; goodName: string; qty: number; unit: number; total: number }[]
  total: number
  qty: number
}

export function selectCargoSale(state: GameState): CargoSale | null {
  const portId = state.fleet.currentPortId
  if (!portId) return null
  const items: CargoSale['items'] = []
  let total = 0
  let qty = 0
  for (const c of state.fleet.cargo) {
    if (c.quantity <= 0) continue
    const good = goods.find(g => g.id === c.goodId)
    if (!good) continue
    const unit = selectSellPrice(state, portId, c.goodId)
    if (unit == null || unit <= 0) continue
    items.push({ goodId: c.goodId, goodName: good.nameCn, qty: c.quantity, unit, total: unit * c.quantity })
    total += unit * c.quantity
    qty += c.quantity
  }
  if (!items.length) return null
  return { items, total, qty }
}

/**
 * 「这一件货，全图哪里出价最高」—— 贸易面板底部那张比价表。
 *
 * 【和 selectBestDeal 不是同一件事，别合并】
 *   · `selectBestDeal` 回答"现在该买哪一件"：只给**一单**，且带三条平衡规则
 *     （开局第一单必须赢 / 先推没去过的地方 / MIN_DEAL_PROFIT_PER_DAY 门槛）。
 *   · 这个回答"表里每一件，卖到哪最贵"：逐件比价、**无门槛、不排序推荐**。
 * 门槛是平衡参数（改它会改变推荐哪些单子），不该被一张比价表借用；
 * 反过来，比价表也不该受"先推新港"影响 —— 否则同一件货指向的港会随
 * 探索进度自己跳，玩家没法用它规划。
 *
 * 【价格只有一个来源】`here` / `best` 都走 selectBuyPrice / selectSellPrice，
 * 且 `best` 传入起运港（这批货是在本港买的、或此刻就在船上），
 * 与真跑一趟的结算同一个调用形态（第 4 个参数 fromPortIdHint）。
 * 少了这个参数，预览会少掉"从起点港带出去"那档溢价 → 面板写 120、入账 100。
 *
 * 【只给最终那一座港算航程】21 座港各算一次 routeFacts 是白烧 CPU，
 * 而这些数只用来画"约 N 天"。
 */
export interface SaleLead {
  goodId: number
  goodName: string
  /** 本港这一档的钱：买页=买价（花多少），卖页=卖价（在这儿能拿多少） */
  here: number
  bestPortId: number
  bestPortName: string
  /** 那座港的卖出价 */
  best: number
  /** 每件多赚多少（best − here），恒 > 0 */
  gainPerUnit: number
  /** 约 N 天（voyageDays 含天候，与出航计划「约 N 天可达」同口径） */
  days: number
  /** gainPerUnit ÷ days —— 行序就是按它降序，也是"该先跑哪一趟"的答案 */
  perDay: number
}

export interface SaleLeads {
  /** 按"每件每天赚多少"降序，最多 limit 行 */
  leads: SaleLead[]
  /** 运出去也不比本港高的货名（写一句"就在这儿卖"，而不是悄悄消失） */
  flat: string[]
}

/**
 * 「把这件货卖到哪」的候选港——**粗排口径只有这一份**。
 *
 * 【为什么必须是同一份】`selectSaleLeads`（画表）与 `saleLeadLegs`（靠岸后预取航段）
 * 都要回答"哪些港值得算一次真实航线"。若各写一份，粗排一改两处就分叉：
 * 预取算的是 A 三港、表上要的是 B 三港，于是预取白算、表照旧现算，
 * 而且**两边都不报错、谁都发现不了**。多一份口径 = 多一个沉默的 bug 源。
 *
 * 【排序指标是"每件每天赚多少"，不是"差价最大"】
 * 第一版按绝对差价挑港，1440 实测第一行是「丝绸 本港 89 → 哈瓦那 361
 * 每件 +272 约 17 天」—— 而掮客推的是「丝绸 → 加的斯 +77 约 1 天」。
 * 两条都对，但把 +272 排在最前是在骗人：77 金/天对 16 金/天，
 * 真正该跑的是近的那一趟。项目里"值不值得 = 利润 ÷ 天数"写在掮客那条注释里，
 * 这张表不能自己发明一个反向的指标。
 *
 * 【两段式：直线海里粗排，只给前三名算真实航线】
 * 天数必须走 routeFacts（大圆≠航程，绕行最多 +174%），21 座港各算一次
 * 是白烧 CPU、还会拖慢开面板；而直线海里是纯算术、几乎不要钱。
 * 所以粗排一律用 `差价 ÷ 直线海里`，进前三名的才付得起那一次航线计算。
 *
 * 【前 3 名会漏选，量过了】`+174%` 比当初立这条规矩时的 `+49%` 大 3.5 倍，
 * 于是"直线近、实走远"的港会挤进前 3，把真该去的挡在外面。2026-12-11 实测
 * （`.workbuddy/probe_sale_rank.ts`，205 个「起运港 × 商品」，每个候选都算真实天数）：
 *   前 3 名 → 漏 11 个（5.4%），最坏是 火炮：上屏开普敦 5.68 金/天（28 天），
 *             而哈瓦那 7.26 金/天（19 天）连候选都没进；
 *   前 6 名 → 漏 3 个（1.5%）· 前 8 名 → 漏 0。
 * 代价是每行多付 A*：现在平均 2.95 条，前 6 是 5.63 条（一条约 100ms，走 idle 预取）。
 * **这一版没改**：上屏那一行的价与天数本身是准的，不准的是"它是不是最优的那个"；
 * 加 A* 会动开屏热路径，得先量面板耗时 —— 这是取舍，不是 bug 修复。
 *
 * @returns null = 这件货压根不该出现在表上（不在港 / 没这货 / 本港无卖价）
 */
function saleCandidatesFor(
  state: GameState,
  goodId: number,
): { nameCn: string; here: number; from: [number, number]; cands: SaleCandidate[] } | null {
  const fromPortId = state.fleet.currentPortId
  if (!fromPortId) return null
  const fromPort = ports.find(p => p.id === fromPortId)
  if (!fromPort) return null
  const good = goods.find(g => g.id === goodId)
  if (!good) return null
  /* 这张表答的是"船上这几件卖到哪更赚"，所以本港那一格只能是**卖价** */
  const here = selectSellPrice(state, fromPortId, goodId)
  if (here == null || here < 1) return null

  const cands: SaleCandidate[] = []
  for (const p of ports) {
    if (p.id === fromPortId) continue
    const price = selectSellPrice(state, p.id, goodId, fromPortId)
    if (price == null || price <= 0) continue
    const gain = price - here
    if (gain <= 0) continue
    const straight = haversineNm(fromPort.latitude, fromPort.longitude, p.latitude, p.longitude)
    cands.push({ port: p, price, est: gain / Math.max(1, straight) })
  }
  cands.sort((a, b) => b.est - a.est)
  return { nameCn: good.nameCn, here, from: [fromPort.latitude, fromPort.longitude], cands }
}

interface SaleCandidate {
  port: Port
  price: number
  /** 差价 ÷ 直线海里 —— 只用于粗排，不上屏 */
  est: number
}

/**
 * 卖页比价表**会用到**的那几条航段（给 `utils/routePrefetch` 在靠岸空闲里提前算）。
 *
 * 【为什么不改任何数字】航段几何只由 (from, to) 决定，与价格、数量、天数都无关。
 * 提前算就是把同一份 `geomCache` 先填上，表上读到的还是那一条线、那个海里数。
 *
 * 【为什么值得提前】2026-12-09 实测（生产构建、1440×900、CPU ×1）：
 *   贸易「购买 → 出售」首次  shell 168ms  长任务 1×167ms
 *   同一个动作再切一次      shell   1ms  长任务 0
 * 剖析窗口里 A* 未命中 4 条合计 **133ms**（占 167ms 的 79.6%），都是本港出发的跨洋段。
 * 所以卡的不是渲染，是"切到卖页那一下现算 4 条航路"。
 */
export function saleLeadLegs(
  state: GameState,
  goodIds: readonly number[],
): { from: [number, number]; to: [number, number] }[] {
  const out: { from: [number, number]; to: [number, number] }[] = []
  const seen = new Set<string>()
  for (const goodId of goodIds) {
    const cand = saleCandidatesFor(state, goodId)
    if (!cand) continue
    for (const c of cand.cands.slice(0, 3)) {
      const to: [number, number] = [c.port.latitude, c.port.longitude]
      /* 同一件货排在前三的港可能重复出现（多件货同一条航段），只排一次 */
      const key = `${cand.from[0].toFixed(4)},${cand.from[1].toFixed(4)}->${to[0].toFixed(4)},${to[1].toFixed(4)}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ from: cand.from, to })
    }
  }
  return out
}

export function selectSaleLeads(
  state: GameState,
  goodIds: readonly number[],
  limit = 6,
): SaleLeads {
  /* 不在港就没有"卖到哪"这回事。候选与卖价一律由 saleCandidatesFor 查（唯一口径） */
  if (!state.fleet.currentPortId) return { leads: [], flat: [] }

  const out: SaleLead[] = []
  const flat: string[] = []
  for (const goodId of goodIds) {
    const cand = saleCandidatesFor(state, goodId)
    if (!cand) continue
    const { here, from, cands } = cand
    /* 一处都不比本港高 → 不占一行，但**也不许悄悄消失**（见 flat） */
    if (!cands.length) { flat.push(cand.nameCn); continue }

    let pick: { port: Port; price: number; days: number; perDay: number } | null = null
    for (const c of cands.slice(0, 3)) {
      const to: [number, number] = [c.port.latitude, c.port.longitude]
      const geom = getRouteGeometry(from, to)
      const days = voyageDays({
        distanceNm: Math.round(geom.totalNm),
        windFavor: windFavorForRoute(from, to, state.fleet.day, geom.points),
        phenomenonFactor: routePhenomenonFactor(geom.points, state.fleet.day, state.knownPassages),
        fleet: state.fleet,
        officers: state.officers,
        weather: state.weather,
      })
      /* 排序键就是屏上那两格数字相除（每件 +N ÷ 约 N 天），没有藏在背后的第四个数 */
      const perDay = (c.price - here) / Math.max(1, days)
      if (!pick || perDay > pick.perDay) pick = { port: c.port, price: c.price, days, perDay }
    }
    if (!pick) continue

    out.push({
      goodId,
      goodName: cand.nameCn,
      here,
      bestPortId: pick.port.id,
      bestPortName: pick.port.nameCn,
      best: pick.price,
      gainPerUnit: pick.price - here,
      days: pick.days,
      perDay: pick.perDay,
    })
  }
  /* 每天赚得多的排前面：这张表是"先跑哪一趟"，不是按货号排、更不是按差价排 */
  out.sort((a, b) => b.perDay - a.perDay)
  return { leads: out.slice(0, limit), flat }
}

/**
 * 「回程」：本港已经没有值得跑的货时，指一条回去补货的路。
 *
 * 实测：在加的斯卖完丝绸后，本港唯一有正向差价的货是"丝绸→哈瓦那"，
 * 22 天、4035 海里。对一个刚赚到 1170 金的新手来说，那不是建议，是劝退。
 * 贸易本来就是往返——卖完就该回去进货。
 *
 * 【只指"从哪来"这一个地方，不猜】
 * 不写死塞维利亚，也不去算"哪个港口货最便宜"（那要遍历全图找航线，很慢）。
 * 记的是玩家自己刚走过的上一条航线起点，所以这条建议永远是"回到你熟悉的地方"。
 */
export interface ReturnLeg {
  toPortId: number
  toPortName: string
  toLat: number
  toLng: number
  nm: number
  days: number
}

/**
 * 商界血脉这一单具体多赚了多少（反事实：把特质摘掉，用同一个 selectBuyPrice /
 * selectSellPrice 再算一遍，取两边差价之和）。
 *
 * 【为什么必须显示】天赋效果全靠 priceMultiplier 里的一行 `m -= 0.05` 生效，
 * 而价格本来就是动态的（库存/声望/名船员都在改系数），玩家**永远不可能**
 * 从 85→219 这种数字里看出"这 5% 是我选的天赋带来的"。
 * 于是开局那次选择，在整局里一次都没有被验证过。
 *
 * 只算买卖两侧的价差，不含数量与天数 —— 那是 deal 自己的事。
 * @returns null = 不是商界血脉，或者这一单没有因为特质而变好
 */
export function selectDealTalentBonus(
  state: GameState,
  deal: { goodId: number; toPortId: number; buy: number; sell: number; qty: number },
): number | null {
  if (state.fleet.trait !== 'merchant') return null
  const from = state.fleet.currentPortId
  if (!from) return null
  const bare: GameState = { ...state, fleet: { ...state.fleet, trait: null } }
  const buy0 = selectBuyPrice(bare, from, deal.goodId)
  const sell0 = selectSellPrice(bare, deal.toPortId, deal.goodId)
  if (buy0 == null || sell0 == null) return null
  // 没有特质时买得更贵、卖得更便宜，两项都算进去
  const perUnit = (buy0 - deal.buy) + (deal.sell - sell0)
  const total = perUnit * deal.qty
  return total > 0 ? total : null
}

export function selectReturnLeg(state: GameState): ReturnLeg | null {
  const here = state.fleet.currentPortId
  const back = state.lastPortId
  if (!here || !back || back === here || state.fleet.isSailing) return null
  const a = ports.find(p => p.id === here)
  const b = ports.find(p => p.id === back)
  if (!a || !b) return null

  const geom = getRouteGeometry([a.latitude, a.longitude], [b.latitude, b.longitude])
  const nm = Math.round(geom.totalNm)
  const windFavor = windFavorForRoute([a.latitude, a.longitude], [b.latitude, b.longitude], state.fleet.day, geom.points)
  // 与出航计划面板同口径（含天候）——回程提示的「N 天」和点开后的面板必须一样
  const days = voyageDays({
    distanceNm: nm,
    windFavor,
    phenomenonFactor: routePhenomenonFactor(geom.points, state.fleet.day, state.knownPassages),
    fleet: state.fleet,
    officers: state.officers,
    weather: state.weather,
  })
  return { toPortId: b.id, toPortName: b.nameCn, toLat: b.latitude, toLng: b.longitude, nm, days }
}

/*
 * 这里原本有一个 getPriceFor(portId, goodId, state, mode) 的辅助函数。
 * 它自己拼了一份价格公式：`dynamicSellPrice(pg, stock, pg.stock, state.fleet)`
 * ——**漏了最后一个 opts 参数**（名船员账房 −2%、商会 −1~3%、王室 −3%、称号）。
 * 也就是说它算出来的价与面板/结算能差到 10%。它当时恰好在全项目无人调用
 * （grep src/ 与 test/ 都只有定义处），所以没造成事故，但留着就是一个
 * 「以后谁顺手 import 它，玩家就会发现屏幕数字和实际到账不一致」的定时炸弹。
 * 已删除。要读价格一律用 selectBuyPrice / selectSellPrice，那是唯一来源。
 */

export { effectiveFleetSpeed }

/** 开发调试钩子：仅在 dev 构建下暴露 store，便于自动化验证（生产构建会被 tree-shake 掉） */
if (
  typeof import.meta !== 'undefined' && typeof window !== 'undefined' &&
  /* VITE_PROBE=1 只用于本地"像生产一样"的性能剖析（DEV 里 checkShaderErrors 还开着，数字不准） */
  (import.meta.env?.DEV || import.meta.env?.VITE_PROBE === '1')
) {
  ;(window as unknown as { __gameStore: typeof useGameStore }).__gameStore = useGameStore
  /*
   * 事件池也挂出来：它是懒加载的，"加载失败后能不能重试"只能从外面观测
   * （`test/e2e/event-pool-retry.mjs` 把那条请求打掉再放开）。
   * 与 store 同一个闸门，生产构建一并 tree-shake 掉。
   */
  ;(window as unknown as { __eventPool: typeof __eventPool }).__eventPool = __eventPool
  /*
   * 价格函数也挂出来，**专给 e2e 用**。
   *
   * 【为什么不能让它自己 import 这个模块】2026-12-07 实测：页面里
   * `import('/Age-of-Discovery/src/store/useGameStore.ts')` 拿到的是**第二份模块实例**
   * ——与 app 自己那条 import 链不是同一个 URL。模块体上面那行
   * `window.__gameStore = useGameStore` 会跟着再跑一次，于是 window 上的钩子
   * 被换成那份**孤儿 store**：脚本之后所有的 `setState` 都写进空气，
   * 页面不报错、看着还在，数字却再也不动（实测：塞了 3 件货，卡上「现有」一直是 0，
   * 连页头「第 N 天」都冻住）。
   * 所以要让脚本量"屏幕上的价 = selectBuyPrice"这类判据，就把函数挂在这里，
   * 让脚本从页面里拿现成的，而不是再 import 一遍。
   */
  ;(window as unknown as { __prices: { buy: typeof selectBuyPrice; sell: typeof selectSellPrice } }).__prices = {
    buy: selectBuyPrice,
    sell: selectSellPrice,
  }
  /* 同一个理由：事件池预取那一支要从外面真的调一次，改用这个钩子而不是 import */
  ;(window as unknown as { __preloadEventPool: typeof preloadEventPool }).__preloadEventPool = preloadEventPool
}

/*
 * 【为什么**不**在这里挂 requestIdleCallback 预取】
 * 试过：空闲预取会在主线程一闲下来就发那 33KB，而首屏此刻正在下 land.pack（LCP 的闸门）
 * 与 boot 字体 —— 慢 4G 上实测 LCP 反而从 5.9s 退到 7.1s（同一台机器、同档网络）。
 * 事件表只在**出航**时才用得上，所以改成在 `confirmDeparture` 里踢一次：
 * 那一刻地图早就画完了，不会抢任何首屏资源。
 */