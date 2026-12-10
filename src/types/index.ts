import type { LucideIcon } from 'lucide-react'

export interface Ship {
  id: number
  name: string
  type: 'caravel' | 'galleon' | 'sloop' | 'frigate'
  speed: number
  durability: number
  maxDurability: number
  capacity: number
  usedCapacity: number
  crew: number
  maxCrew: number
}

export interface Fleet {
  id: number
  name: string
  gold: number
  fame: number
  morale: number
  food: number
  water: number
  currentPortId: number | null
  isSailing: boolean
  day: number
  ships: Ship[]
  cargo: CargoItem[]
  /** 旗舰的船只 id，玩家视角的"座舰" */
  flagshipId: number
  /** 船长特质 id（开局选择，见 data/traits.ts），null 为老存档兜底 */
  trait: string | null
  /**
   * 耐久磨损的**累计余数**（0 ≤ x < 1）。
   *
   * 为什么需要它：磨损倍率是 ×0.3 / ×1.0 / ×2.2 这种小数，
   * 若每天取整，Math.round(0.3) = 0 —— 谨慎方针就变成「船永不磨损」，
   * 而 ×2.2 也会被 ×1.7 的天数缩短抵消掉（抢行 3 天磨 6 点，
   * 按部就班 5 天磨 5 点，几乎没差别）。磨损轴就此失去意义。
   *
   * 现在每天把倍率累加进来，满 1 点才真正扣船：
   *   谨慎 8 天 ×0.3 = 2.4 → 磨 2 点
   *   按部就班 5 天 ×1.0 = 5 点
   *   抢行 3 天 ×2.2 = 6.6 → 磨 6 点
   * 全程比值 0.5 : 1.0 : 1.29 —— 倍率终于按设计生效了。
   */
  durabilityCarry: number
}

/** 生涯统计：成就判定与结局总结的数据源 */
export interface GameStats {
  /** 累计航行天数（在海上度过的天数） */
  daysSailed: number
  /** 交易笔数（买+卖） */
  trades: number
  /** 单笔最大成交额 */
  bestDeal: number
  /*
   * 这里原本有一个 `tradeProfit`（"累计贸易毛利"）。删掉了，原因有三：
   *
   *   ① 它算的不是毛利：买入时减成交额、卖出时加成交额 —— 那是**现金净额**。
   *      买了一船货还没出手时它是大负数，读起来像"这一局亏了三千"，其实钱变成了货。
   *   ② 它没有任何消费者：在 src 的 tsx 里搜 `stats.tradeProfit` 零命中，
   *      算了不知多少轮，没上过一次界面。
   *   ③ 想算真毛利，缺的不是一个公式，而是**成本价**：`CargoItem` 里只有
   *      `{ goodId, quantity, fromPortId }`，货舱不记购入价，卖的那一刻无从判断赚没赚。
   *
   * 将来真要做，正确的顺序是：先给 `CargoItem` 加 `avgCost`（同 goodId 合并时
   * 按数量加权平均），再在 `sellGood` 里记 `(卖价 - avgCost) × 数量`，
   * 然后才谈界面。别反过来 —— 先摆一个"贸易毛利"的数字，再让它慢慢对上账。
   */
  /** 击退/战胜海盗次数 */
  pirateWins: number
  /** 经历并结算的事件总数 */
  eventsSurvived: number
  /** 历史节点目击数 */
  historySeen: number
}

export interface Achievement {
  id: string
  title: string
  description: string
  /** 图标组件（lucide）。原先存 emoji，会渲染成彩色，与界面材质冲突 */
  icon: LucideIcon
  /**
   * 归在哪一面墙。册子的成就页按它分组上墙 ——
   * 17 枚勋章平铺成一片网格，玩家看不出"我还差哪一类"。
   */
  group: AchievementGroup
  /** 达成判定；传入完整 GameState */
  check: (state: GameState) => boolean
}

/** 成就的三个门类（顺序即册子里上墙的顺序，见 data/achievements 的 ACHIEVEMENT_GROUPS） */
export type AchievementGroup = 'trade' | 'voyage' | 'lore'

export interface CargoItem {
  goodId: number
  quantity: number
  /**
   * 这一票货**第一次装船的那个港**（可选：老存档没有这个字段）。
   *
   * 【为什么要它】远洋贸易的收益原来比近海还差（实测 近海 3.67 / 中程 1.60 /
   * 远洋 3.00 / 极远 2.06 —— 单位是"每航行日的净利润"）。想给远洋补一个
   * 合理溢价，就必须知道"这批货走了多远"；而货舱原来只有 { goodId, quantity }，
   * 果阿来的胡椒与里斯本近郊来的在数据上一模一样，卖的那一刻无从判断。
   *
   * 【为什么"第一次装船"就算数】同一种货**按 goodId 合并成一堆**（updateCargo），
   * 分票会让面板、库存、任务交付全部要改成按票处理。合并时保留最早那一票的起运港，
   * 是一条**看得懂、可复现**的规则：玩家在同一趟里补货不会让溢价凭空变化。
   */
  fromPortId?: number
}

export interface Port {
  id: number
  name: string
  nameCn: string
  latitude: number
  longitude: number
  region: 'caribbean' | 'europe' | 'africa' | 'asia'
  description: string
  services: ('repair' | 'supply' | 'recruit' | 'trade' | 'shipyard')[]
}

export interface Good {
  id: number
  name: string
  nameCn: string
  basePrice: number
  category: 'food' | 'luxury' | 'material' | 'weapon' | 'spice'
}

export interface PortGood {
  portId: number
  goodId: number
  price: number
  stock: number
  priceModifier: number
}

/**
 * 右上角通知的四类语义。
 *
 * `market` 是 2026-11-16 加的：行情速报（"某港高价收购某商品"）原来挂在
 * `warning` 上，玩家看到的是红框 + 三角警告图标 —— 一条纯赚钱机会被渲染成
 * 出事了的样子。坏消息才用 warning。
 */
export type NotificationKind = 'discovery' | 'history' | 'achievement' | 'market' | 'warning'

/** 玩家视角的港口行情速报：某港正高价收购某商品 */
/**
 * 酒馆里的行情传闻：某港高价收某种货。
 *
 * 【2026-11-29 修】这里原来还有一个 `multiplier: number` —— **数据里从来没有过这个字段，
 * 代码里也没有任何地方读它**（`data/ports` 的 `marketTips` 只有 portId/goodId）。
 * 一个永远为 undefined 的必填字段比没有更糟：读 types 的人会以为传闻自带倍率，
 * 而去改它的代码又什么都拿不到。倍率本身在显示时由 `portGoods.priceModifier` 现算
 * （库存会浮动），所以"存一份快照"从一开始就是错的方向。
 */
export interface MarketTip {
  portId: number
  goodId: number
}

export interface Route {
  id: number
  fromPortId: number
  toPortId: number
  distance: number
  dangerLevel: 1 | 2 | 3 | 4 | 5
  /** 风 × 洋流（**不含**季节现象，见 utils/voyage.RouteFacts） */
  windFavor: number
  /**
   * 季节现象的整条等效乘数（≤1）。
   *
   * 为什么放在 Route 上而不是每次现算：出航时算过一次，之后玩家在面板里
   * 来回看天数不该再算一遍（航线没变，现象只按航季变）。
   * 可选是为了兼容 data/routes.ts 那批静态演示航线；建航线时必须填。
   */
  phenomenonFactor?: number
}

/** 天候种类：晴 / 阴 / 雨 / 暴风雨 / 浓雾（见 utils/weather.ts 属性表） */
export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'storm' | 'fog'

/** 当前天气状态：种类 + 风向风速 + 本轮持续天数 */
export interface WeatherState {
  kind: WeatherKind
  /** 风向：风吹去的罗盘方位 */
  windDir: number
  /** 风速（节） */
  windSpeed: number
  /** 本轮天气开始的第几天 */
  startedDay: number
  /** 本轮天气持续天数（1-3） */
  duration: number
}

/**
 * 派系：王室 / 商人商会 / 学者公会 / 海盗兄弟会。
 * 同一种行为在不同派系眼里意义相反——这是第二条线的核心张力。
 */
export type FactionId = 'crown' | 'guild' | 'scholars' | 'brethren'

/** 名船员角色 id（有名字、有来历、有忠诚度的"人"，不是 crew 数字） */
export type CrewCharId =
  | 'boatswain' | 'gunner' | 'purser' | 'chaplain'
  | 'scholar' | 'cook' | 'midshipman' | 'corsair'
  // 第二批：美术在 e01–e14 里按 14 个岗位做齐了立绘，玩法只实现了前 8 个。
  // 这 7 个是那批立绘里此前从没接入过的岗位（E8 炮术军官与已有炮手重复，不重加）。
  | 'navigator' | 'medic' | 'carpenter' | 'interpreter'
  | 'guide' | 'merchant' | 'pathfinder'

/** 已招募的名船员 */
export interface CrewMember {
  id: CrewCharId
  /** 忠诚度 0-100，低士气/危险航行/付不起承诺会掉，归零即离船 */
  loyalty: number
  /** 上船那天的日程 */
  hiredDay: number
}

/** 身份取向轴：玩家的选择累积成"你是哪种船长" */
export type NotorietyAxis = 'cruel' | 'mercy' | 'greed' | 'bold' | 'secret'

export interface GameEvent {
  id: number
  type: 'storm' | 'pirate' | 'disease' | 'accident' | 'discovery' | 'historical'
    | 'kraken' | 'ghost' | 'festival' | 'smuggle' | 'siren' | 'volcano' | 'fog' | 'treasure'
    | 'faction' | 'crew' | 'reckoning'
  /**
   * 运行时标记：这场遭遇是「天生探险家」多带来的。
   *
   * 由 getRandomEvents 写入（用同一个掷值再跑一遍"没有天赋"的判定来确认），
   * 不会出现在事件数据里。用途只有一个：让开局那一次点击在局内被看见一次。
   */
  viaExplorer?: boolean
  /** 场景插图键（见 components/events/EventScene.tsx 注册表） */
  sceneKey?: string
  title: string
  description: string
  triggerCondition: {
    minDay?: number
    region?: string
    dangerLevelMin?: number
    /** 士气高于该值不触发（哗变等低士气事件） */
    maxMorale?: number
    /** 需要持有的事件旗标（全部满足才触发；触发后不自动消耗） */
    requiresFlags?: string[]
    /** 持有任一旗标则不触发（防止收集类事件重复出现） */
    conflictsWithFlags?: string[]
    /** 派系声望门槛：全部满足才触发（如王室密令要求 crown ≥ 30） */
    factionMin?: Partial<Record<FactionId, number>>
    /** 派系声望上限：任一满足即不触发（如通缉令要求 crown ≤ -30） */
    factionMax?: Partial<Record<FactionId, number>>
    /** 需要某名船员在船（个人事件） */
    requiresCrew?: CrewCharId[]
    /** 身份取向门槛：全部满足才触发（如"铁腕"路线需要 cruel ≥ 2） */
    notorietyMin?: Partial<Record<NotorietyAxis, number>>
    /**
     * 航程进度门槛（0~1）：走到这条线之后才可能触发。
     *
     * 【为什么需要它】其它条件都是"世界此刻是什么样"（哪片海、多少天、谁在船），
     * 而有些事情只由**这一趟走到哪了**决定：护送伏击必须发生在航程中段，
     * 不能在离港第一海里就跳出来，也不能等到望见目的港的灯塔。
     * 判据取 `routeProgress`（与进度条、太阳高度同一个数），不另算一份。
     */
    minRouteProgress?: number
    /**
     * 只在**这类委托在航**时才可能触发（取值同 `Task['type']`）。
     *
     * 与 `requiresFlags` 的区别：旗标是"你做过什么"，这个问的是"你眼下在替谁办事"。
     * 护送伏击靠它把事件锁在"身上有一份 escort 在航委托"这个状态上——
     * 不锁的话，同样的海面、同样的天数，没护送的人也会被伏击，那就不叫伏击了。
     */
    requiresTaskType?: Task['type']
    /**
     * 不受骰子控制：条件满足就**一定**发生，跳过两道节奏闸
     * （`MIN_DAYS_BETWEEN_EVENTS` 与 `GLOBAL_EVENT_CHANCE`）。
     *
     * 【什么事件配得上这一条】只有"玩家在接单那一刻就已经买下的后果"。
     * 护送赏金 320 的前提是路上真会被抢一次；如果这一条也要掷 25%，
     * 那么大部分护送根本不发生伏击，320 就退化成白拿——牌面上写的风险是假的。
     * 判定仍然走 `checkEventTrigger`，所以 `probability` 必须写 1，
     * 其余门槛（海域/委托/进度/兄弟会豁免）照旧生效。
     */
    mandatory?: boolean
    probability: number
  }
  choices: EventChoice[]
}

/**
 * 事件内嵌小游戏。
 *
 * 挂在选项（而非事件）上：同一个事件里，「绕开风暴」可以稳稳过关，
 * 「硬闯风暴」就要真的上手操作一次。是否动手，由玩家自己选。
 *
 * 六种原型各自对应一种操作方式，覆盖不同的能力维度：
 *   storm    收帆时机条 —— 时机把握（反应）
 *   boarding 拦跳板     —— 多目标注意力（手速）
 *   escape   方向键闪避 —— 危机反应（QTE）
 *   lookout  灯号复现   —— 观察记忆（记性）
 *   gamble   押注对赌   —— 风险判断（胆量）
 *   haggle   价格拉锯   —— 谈判时机（分寸）
 */
export type MiniGameId = 'storm' | 'boarding' | 'escape' | 'lookout' | 'gamble' | 'haggle' | 'cannon'

export interface EventChoice {
  text: string
  outcomes: EventOutcome[]
  /** 该选项附带的小游戏：选完先玩，表现再回头修正结局概率 */
  miniGame?: MiniGameId
  /**
   * 炮战时对面是谁（只对 `miniGame: 'cannon'` 有意义）。
   *
   * 【为什么必须显式声明】原来炮战只有一种敌舰 —— 一张海军战舰的图。
   * 而当时**唯一**的炮战事件是「独眼玛格的仇人」，对手是海盗船长：
   * 玩家跟海盗开炮，画面上却是一艘皇家战舰。素材表里明明有 `pirate`。
   * 所以不是"少一张图"，是"图用错了"。声明它，顺带逼着以后加炮战事件时
   * 想清楚"对面是谁"（不写就默认海军，单测会盯）。
   */
  enemyShip?: 'pirate' | 'navy'
  /**
   * 这条选项**只在某个取向达到阈值时出现**（R3）。
   *
   * 【为什么要它】五轴取向（残忍/仁慈/贪婪/胆识/隐秘）从第 29 轮起就在累积，
   * 但全项目只有 `currentTitle()` 与册子的「正在成为」读它 —— 玩家做了三十次
   * 道德选择，换来的只是一个称号。同类游戏（太吾、鬼谷）里，"你是哪种人"
   * 会**改变你能选什么**：这才是选择有重量的证据。
   *
   * 判据写在这里而不是散在各事件里：`visibleChoices()`（utils/eventChoices）
   * 是唯一过滤入口，单测与 e2e 都盯它，不会出现"某处漏过滤"。
   */
  requireAxis?: { axis: NotorietyAxis; min: number }
}

export interface EventOutcome {
  probability: number
  goldChange: number
  foodChange: number
  waterChange: number
  moraleChange: number
  durabilityChange: number
  crewChange: number
  /** 声望变化（可正可负） */
  fameChange?: number
  /** 本结果达成后写入的事件旗标（用于事件链） */
  setsFlag?: string
  /** 派系态度变化（可正可负，正=赢得该派系好感） */
  factionChange?: Partial<Record<FactionId, number>>
  /** 身份取向累积（塑造"你是哪种船长"） */
  notoriety?: Partial<Record<NotorietyAxis, number>>
  /** 名船员个人事件结算：忠诚变化 / 离船 / 死亡 */
  crewEvent?: {
    member: CrewCharId
    loyaltyChange?: number
    leaves?: boolean
    dies?: boolean
  }
  description: string
  historicalNote?: string
}

export interface Task {
  id: number
  title: string
  description: string
  /*
   * 只有这四种。原来还有 'rescue'（救援）—— 类型里声明了、日志面板给了「救援」标签，
   * 但 23 条任务里**一条都没用过**（2026-11-30 全表核过）。这就是"半成品留在发布目录里"：
   * 玩家永远不会看到它，读代码的人却以为有救援玩法。删掉，真要做再加。
   */
  type: 'main' | 'trade' | 'escort' | 'treasure'
  status: 'available' | 'active' | 'completed' | 'failed'
  reward: { gold: number; fame?: number }
  portId: number
  targetPortId?: number
  requiredGoods?: { goodId: number; quantity: number }[]
  /** 达到该天数后任务才出现在列表（用于让任务随航行逐步浮现） */
  minDay?: number
}

/**
 * 日志里的事件**快照**：只留"读日志时要显示的四项"。
 *
 * 【为什么不是整个 GameEvent】日志每接一条事件就把**整个事件对象**（含 3 个选项、
 * 每项 2~3 条结局、每条 100~200 字的描述与史实注）塞进 `eventLog`，而 `eventLog`
 * 是要进存档的。实测 150 天：存档 35.8KB，其中 **eventLog 31.2KB（87%）**，
 * 平均 1.5KB/条 —— 一条事件在日志里其实只显示「类型图标 · 标题 · 我选了哪句 · 结果描述」。
 * 保留 `choices` 的**文案**是因为日志按 `choiceIndex` 取，索引必须还能对上。
 *
 * 旧存档里是完整事件对象（是这个形状的超集），所以读旧档不用转换也能渲染；
 * v23 的 migrate 会把它压成这个形状。
 */
export interface LoggedEvent {
  id: number
  type: GameEvent['type']
  /** 场景插图用；原字段就是可选的 */
  sceneKey?: string
  title: string
  /**
   * 只留文案：日志按 choiceIndex 取其中一条。
   *
   * `miniGame` 是**唯一被保留的结构字段**，理由只有一个：判断"这一场海盗是
   * 迎战打退的，还是掉头跑掉的"。pirate 事件的三个选项分别挂着 boarding 小游戏
   * （迎战/设伏）、以及不带小游戏的逃跑与谈判；只靠 `outcome.goldChange` 分不出来
   * —— 逃跑成功的结局也是 gold 0。它是一个 7 个短字符串之一的枚举，存档增量可忽略。
   */
  choices: { text: string; miniGame?: MiniGameId }[]
}

export interface EventLogEntry {
  event: LoggedEvent
  choiceIndex: number
  outcome: EventOutcome
  day: number
}

export interface Waypoint {
  latitude: number
  longitude: number
  name?: string
  portId?: number
}

/**
 * 航段方针（见 utils/segment.ts 的 STANCES）。
 *
 * 这是**唯一**的速度/风险旋钮。此前游戏里有两个语义重叠的旋钮
 * （航速档位 full/cruise/economy 与航段方针），两者叠乘后玩家
 * 无法推演因果——而且航速档位实际上根本没改变航程天数（每日航程
 * 没有乘它的倍率），只有 UI 上的数字在变。
 *
 * 现在合并成一个：每段开始前必须选定，后果全是确定乘数，
 * 选之前就能看见「几天 / 多少粮 / 多少水 / 遇几次事 / 伤多少」。
 */
export type StanceId = 'rush' | 'steady' | 'careful'

/** 待玩家抉择的航段 */
export interface PendingSegment {
  /** 航段序号（0 起） */
  index: number
  /** 航段总数 */
  total: number
  /** 下一段的态势预告（玩家在选之前就知道在赌什么） */
  hazard: string
  /**
   * 本段航程（海里）——整条航线按航段数**均分**。
   *
   * 用距离均分而不是天数均分，是因为距离是确定的：
   * 若按天数切段，玩家一路抢行后每天走的海里数变了，段界就会漂移，
   * 进度条与「第 N 段」的指示会跟着抖。距离均分则永远对齐。
   */
  segmentNm: number
  /** 剩余航程（海里，含本段） */
  remainingNm: number
  /** 距离目的港还有多少天（按当前方针估算） */
  daysLeft: number
}

/** 航线情报：花钱在港口购买的航线风险构成（按 from-to 港口对缓存） */
export interface RouteIntel {
  /** `${fromPortId}-${toPortId}` */
  routeKey: string
  /** 天气展望：好天气概率 */
  fairWeather: number
  /** 遭遇海盗的概率 */
  pirateRisk: number
  /** 风暴/恶劣天气概率 */
  stormRisk: number
  /** 购买时的天数 */
  boughtDay: number
}

/** 竞争船长（AI 对手）实时状态 */
export interface Rival {
  id: string
  name: string
  title: string
  style: 'aggressive' | 'steady' | 'explorer'
  gold: number
  fame: number
  portsFound: number
  /** 最近一次行动描述（叙事） */
  lastAction: string
  lastActionDay: number
}

/** 竞争船长的动态见闻（按天归档） */
export interface RivalNews {
  id: string
  day: number
  rivalId: string
  text: string
}

/** 已招募军官 id 列表 */
export type OfficerId = 'pilot' | 'quartermaster' | 'surgeon'

/** 航海日志的一页（见数据层 data/logbook.ts） */
export interface LogbookEntry {
  id: string
  /**
   * 页的类型。'legend' 是"开进传说海域"那一页：
   * 它不属于哪座港（`portId` 为 null），所以没有配图，也不参与"到港/应验"的任何统计。
   */
  kind: 'arrival' | 'title' | 'echo' | 'legend' | 'tribute'
  day: number
  portId: number | null
  title: string
  text: string
  /** 页边小注：一句氛围，不记账 */
  aside: string
  /** 下一趟的线索：不过期、不惩罚 */
  hint: string | null
  /** 线索指向的港口；点条目只把地图移过去，不替玩家出航 */
  targetPortId: number | null
  read: boolean
}

/** 达标写进日志的称号（不再停机弹结局） */
export interface VictoryClaim {
  key: string
  name: string
  desc: string
}

export interface GameState {
  fleet: Fleet
  currentRoute: Route | null
  routeProgress: number
  /**
   * 本次远航的**航线起点**（出航时的坐标）。
   *
   * 为什么必须单独存：地图上画的航线是「起点 → 目的地」这一整条，
   * 而船在其中的某个位置上。若地图每次都用「当前船位 → 目的地」重画，
   * 画出来的线每帧都在变，玩家看到的就不是船真正在走的那条路——
   * 这正是「船和路线没对齐」的根源。
   *
   * 存了起点之后：地图画整条航线，船沿着同一条航线走，
   * 玩家能看见自己在航线的哪一段上。
   */
  routeOrigin: [number, number] | null
  waypoint: Waypoint | null
  /**
   * 待确认的出航计划（点击地图后先计划、后起航）。
   *
   * `route` 允许为 null，这是**两段走**留下的中间态：
   * 点下去先把目的地立起来（面板当帧就开），A* 航段留到这一帧画完之后再算。
   * 理由是一条跨洋航段的 A* 要 ~100ms，压在点击处理里就是"点下去 170ms 没反应"，
   * 而这 170ms 里连按下态都画不出来。面板见到 null 就画「正在测算航线」。
   * 见 `store/useGameStore.sailToWaypoint`。
   */
  pendingVoyage: { waypoint: Waypoint; route: Route | null } | null
  /**
   * 航段抉择系统（见 utils/segment.ts）。
   *
   * 一次远航被切成若干航段，每段开始前玩家必须选定一个「航段方针」，
   * 方针的全部效果都是确定乘数——这是把「连续决策 + 可见因果」
   * 引入航海循环的核心。
   *
   * 它同时承担了原「航速档位」的全部职责（速度 / 补给 / 磨损 / 事件率），
   * 因此游戏里**只有这一个速度旋钮**，不存在两套语义重叠的乘数叠乘。
   */
  /** 本次远航的航段总数（按基准天数算出，出航时固定） */
  segmentCount: number
  /** 当前航段序号（0 起） */
  segmentIndex: number
  /** 当前生效的航段方针 */
  stance: StanceId
  /** 待玩家抉择的航段（null 表示不在抉择中） */
  pendingSegment: PendingSegment | null
  /**
   * 第三条线·航行节拍器：待进行的本段操舵（null 表示不在操舵中）。
   *
   * 选完航段方针后立刻进入——船停住（gamePhase: 'helm'），
   * 玩家实时掌舵一段，评级决定本段能少走多少海里。
   * 这是「每段都有事做」的节拍：决策不再是等出来的，是敲出来的。
   */
  pendingHelm: { segmentIndex: number } | null
  /**
   * 操舵省下的里程（海里），由 SailingController 消费一次。
   *
   * 为什么不由 store 直接改船位：船位每帧都由权威几何
   * （positionAtNm(traveledNm)）重新推导，store 里直接挪船位
   * 会被下一帧覆盖——旧的 progressBonus 就是这么被抹掉的
   * （显示省了 15%，船原地不动）。现在只递交「里程」，
   * 由唯一拥有 traveledNm 的控制器入账。
   */
  helmAdvance: { nm: number; token: number } | null
  /** 已购买的航线情报（routeKey -> 情报） */
  routeIntel: Record<string, RouteIntel>
  completedTasks: number[]
  activeTasks: Task[]
  eventLog: EventLogEntry[]
  /**
   * 上一次停靠的港口（到港时由来时航线的起点写入）。
   *
   * 【为什么要记】
   * 到港会把 currentRoute 清空，于是"我在哪、从哪来"就断了。
   * 而贸易是往返的：在销售港卖完货之后，本港往往已经没有值得跑的货
   * （实测加的斯卖完丝绸后，唯一正向差价是"丝绸→哈瓦那 22 天"），
   * 正确的下一步是回采购地补货，而不是横渡大西洋。
   * 没有这个字段，卡片就只能在"无推荐"和"推一个烂单"之间二选一。
   */
  lastPortId: number | null
  discoveredPorts: number[]
  currentEvent: GameEvent | null
  /**
   * `retired` = 玩家主动退休（金盆洗手）。
   *
   * 【为什么单列一个相位，不和 gameover 合并】两者在终局屏上要显示**完全不同的
   * 结论**：gameover 是"你失败了"，retired 是"你在最好的时候收了手"。
   * 合并靠一个布尔标记也能做，但那样"失败"与"退休"在类型层面就没有区别，
   * 以后任何按相位分支的代码都要额外记住那个标记 —— 一条迟早会漏的隐式约定。
   */
  gamePhase: 'start' | 'playing' | 'event' | 'segment' | 'helm' | 'gameover' | 'retired'
  /** 港口动态库存与每日价格波动，随天数演进 */
  marketStock: Record<string, number>
  /** 本局已看过的行情速报（portId:goodId），避免重复弹 */
  seenMarketTips: string[]
  /** 触发胜利结局的天数（null 表示未达成） */
  victoryDay: number | null
  /** 事件链旗标（如海图残片、幽灵船遭遇），来自事件结果的 setsFlag */
  eventFlags: Record<string, number>
  /**
   * 最近触发过的**事件 id**（滑动窗口，见 utils/eventEngine 的 RECENT_EVENT_WINDOW）。
   *
   * 【为什么需要】全 64 条事件里只有 5 条带 requiresFlags/conflictsWithFlags 的"一次性"保护，
   * 其余 59 条可以无限重复。一局大约走 11~17 条事件，撞上同一条两次时，
   * 连选项的结果描述都一字不差 —— 玩家立刻看出这是台机器。
   * 窗口 25 条：短局内完全不重复，长局也能循环回来，不会把内容抽干。
   */
  recentEvents: number[]
  /** 生涯统计 */
  stats: GameStats
  /** 已解锁成就 id */
  achievements: string[]
  /** 竞争船长实时状态 */
  rivals: Rival[]
  /** 竞争船长动态见闻流 */
  rivalNews: RivalNews[]
  /** 已招募军官 */
  officers: OfficerId[]
  /** 派系声望 -100..100：王室/商会/学者/兄弟会各自对你的态度 */
  factionRep: Record<FactionId, number>
  /** 名船员名册（有名字、忠诚度与个人事件的人） */
  crewRoster: CrewMember[]
  /** 身份取向累积： cruel 冷酷 / mercy 仁慈 / greed 贪婪 / bold 鲁猛 / secret 守秘 */
  notoriety: Record<NotorietyAxis, number>
  /** 当前天候（动态环境：影响航速/事件/耐久/士气/能见度） */
  weather: WeatherState
  /** 剧情线：已播过的致辞 id（防刷新重播；新开局清空） */
  dialogueSeen: string[]
  /**
   * 玩法模式。
   *
   * - `captain` 船长模式：完整玩法。有教学、有失败、有硬核的实时操舵。
   * - `visitor` 参观模式：**只为看看世界**。不做任务、不会输、操舵可以交给水手、
   *   遇事可以袖手旁观。给那些只想看看这张大航海时代海图的人。
   *
   * 为什么要分模式而不是「全都可选」：全都可选等于没有玩法——
   * 事件不参与、操舵不玩、任务不做，那航行就只剩一个进度条。
   * 分成两个模式，玩家在**开局那一秒**就知道自己会经历什么，
   * 而不是玩到一半才发现"原来这一整段是强制的"。
   */
  gameMode: GameMode
  /**
   * 航海日志的页：到港带回一页见闻，达标写一页称号。
   * 这是「跨趟」的累积资产，所以必须进 partialize 存档（见 saveFile.ts 的导出）。
   */
  logbook: LogbookEntry[]
  /** 已领取的称号 key：保证三条阈值各只庆祝一次，之后继续航行 */
  claimedVictories: string[]
  /** 图鉴：已打捞过的漂流物种类 */
  collectedDebris: string[]
  /**
   * 图鉴：已拾起的海上遗物（id，见 data/relics.ts）。
   *
   * 遗物是**永久**的世界物件（不像漂流物会漂走），
   * 所以这里记的是"这一局捡到过哪些"，刷新后还在。
   */
  collectedRelics: string[]
  /**
   * 已"识得"的航路：这些海上现象从此不再拖慢你的船（见 data/seaPhenomena）。
   *
   * 来源是实物而不是数值：迪亚士的石十字钉在夸伊胡克外海的礁石上，
   * 拾到它 = 知道那条贴着岸走的窄水道。**知识是这一局最耐久的奖励**，
   * 所以它进存档（与遗物同一档），刷新之后仍然算数。
   */
  knownPassages: string[]
  /**
   * 已向学者公会**报呈**过的遗物 id（学者 60 档「报呈发现物」）。
   *
   * 【为什么单独记一份，不靠册子里那几页反推】
   * 报呈会写一页「公会档案」，看起来可以从 logbook 里数出来。
   * 但 `appendLogbook` 到 120 条会开始丢页（先丢到港页，其余按最旧丢）——
   * 一旦那一页被丢，"这件已经报呈过"这件事就消失了，玩家可以反复报呈同一件、白拿名号。
   * 数不清的东西不要从展示层反推：册子是叙事，这里才是账。
   */
  donatedRelics: string[]
  /**
   * 开局国别（见 data/nations）：决定了出发港、船上的人、以及追哪一个传说。
   *
   * 【为什么进存档】它不是"开场选完之后就没用的标签"：
   * 传说海域只在你的国别下存在于海面上，靠它判定；
   * 刷新之后若丢了，那条传说会重新变成"没兑现"，玩家会以为自己白跑一趟。
   */
  nation: NationId | null
  /**
   * 已兑现的传说（id，见 data/nations 的 legend.id）。
   *
   * 每国一条、一次性：开进 90 海里内就兑现，之后海图上不再显示那个点。
   * 与 `collectedRelics` 同一档——都是"这一局真的发生过"。
   */
  collectedLegends: string[]
  /**
   * 已走完的国别航路段落（id，见 data/nations 的 story[].id）。
   *
   * 与遗物/传说同一档：都是"这一局真的做过的事"。
   * 按 id 记而不是记下标——下标在老存档里是 0，会让人重走一遍。
   */
  storyDone: string[]
  /** 上一次朝贡是第几天（-99 = 从没交过）。只有大明的「交勘合」会写它 */
  lastTributeDay: number
  /** 一共交过几次朝贡（不设期限，够 titleAt 次给名号） */
  tributes: number
}

/**
 * 开局国别 id（与 data/nations 的 NationId 是同一个联合类型）。
 *
 * 放在 types 里而不是直接从 data 引，是为了不让 types 反过来依赖 data（会成环）。
 */
export type NationId = 'portugal' | 'spain' | 'england' | 'netherlands' | 'china'

/**
 * 玩法模式（见 GameState.gameMode）。
 */
export type GameMode = 'captain' | 'visitor'

export type PanelType = 'fleet' | 'port' | 'event' | 'task' | 'trade' | 'shipyard' | 'achievement' | 'rival' | null
