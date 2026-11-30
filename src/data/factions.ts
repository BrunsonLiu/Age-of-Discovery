import type { FactionId } from '@/types'

export interface FactionPerk {
  /** 声望阈值 */
  at: number
  /** 效果描述 */
  text: string
}

export interface Faction {
  id: FactionId
  name: string
  /** 代表人物/旗帜描述 */
  motto: string
  /**
   * 兜底字符（**不再是 emoji**）。
   *
   * 界面一律通过 `<Badge kind="faction" id={...} fallback={icon}>` 渲染，
   * 正常路径用的是 `assets` 里的矢量徽记，这个字段只在素材缺失时显示。
   * 原来存的是 👑⚖️📜🏴‍☠️ —— 一旦素材缺一张，玩家就会看到一枚彩色 emoji
   * 混在线性图标里（翻船屏就是这么露出来的）。换成单字：即使回退，风格也不跳。
   */
  icon: string
  desc: string
  /** 正面效果（按阈值递进） */
  perks: FactionPerk[]
  /**
   * 敌对（≤ -30）的代价。
   *
   * 【2026-11-16 改口径】真正生效的只有一条：声望低于阈值时该派系的交易折扣
   * 失效（priceMultiplier 里按阈值判）。"王室港拒绝服务""被俘可赎金免战"
   * "海盗遭遇率 +20%" 都还没实现 —— 所以**那些半句直接删掉**，不写进字符串。
   *
   * 上一版写的是"留下来但注明（尚未实装）"。那是把开发进度写进玩家界面：
   * 舰队面板上出现一句"尚未实装"，玩家读到的不是"这个派系恨你"，而是
   * "这游戏还没做完"。没做的事就不写，真做了再加。
   *
   * 现在这一条会真的显示（FleetPanel 四方态度里 rep < 0 时）。
   */
  hostility: string
}

/**
 * 四方势力。核心设计：同一种行为在不同派系眼里意义相反——
 * 击退海盗赢得王室赏识，却在兄弟会结下梁子；走私让兄弟会引为知己，王室则视为通缉犯。
 */
export const FACTIONS: Faction[] = [
  {
    id: 'crown',
    name: '王室',
    motto: '奉王命而行，持王之特许',
    icon: '王',
    desc: '西班牙与葡萄牙的王室。他们掌握特许状、王家合约与珍宝舰队的护航权——也掌握绞索。',
    perks: [
      /*
       * 前两条是 2026-11-15 新接的：给 crewPerks 的 taskGold / repairCost / supplyCost
       * 各加一个倍率参数，倍率只从 `portServiceMul` / `escortRewardMul` 出 ——
       * 港口面板（显示）与 store（扣款）调同一个函数，屏幕价 = 实际扣款。
       */
      { at: 30, text: '护送委托赏金 +25%' },
      { at: 60, text: '王室港修理与补给九折' },
      { at: 90, text: '全港交易额外优惠 3%' },
    ],
    /*
     * 【"王室港"具体是哪几座】按 data/factions 的 PORT_FACTION：归 crown 的 9 座
     * （哈瓦那、圣胡安、塞维利亚、埃尔米纳、开普敦、果阿、卡塔赫纳、韦拉克鲁斯、加的斯）。
     * 文案不逐一列举：将来加港口只需改 PORT_FACTION，界面上的句子不用跟着改。
     */
    hostility: '被王室通缉：王室相关折扣全部失效',
  },
  {
    id: 'guild',
    name: '商人商会',
    motto: '信用即通货，合约即海图',
    icon: '商',
    desc: '阿姆斯特丹与伦敦的行商联合会。他们控制大宗商品的定价权与信贷——商会的朋友从不缺买主。',
    perks: [
      // 30 档没有"大宗 ≥50 件"条件：代码是 m -= 0.01，没有件数判定（见下方说明）
      { at: 30, text: '所有买卖价优惠 1%' },
      // 60 档是 else-if：达成后是 3%，不是 1%+3%
      { at: 60, text: '所有买卖价优惠 3%' },
      // 实现在 store.selectSellPrice 的 offerRatioFor：本港不收的货按底价 70% 收（原 50%）
      { at: 90, text: '滞销货按底价七折回收' },
    ],
    /*
     * 【为什么 30 档从"大宗≥50 件额外 2%"改成"1%"】原文档写的是批量条件 + 2%，
     * 而 traits.ts 的 priceMultiplier 里是 `guild >= 30 → m -= 0.01`，没有件数判定。
     * 界面照着原文写就是在承诺一件不会发生的事。要么给买卖加件数参数
     * （dynamicBuyPrice/selectSellPrice 的签名全要动，且"多少件算大宗"要玩家自己数），
     * 要么照实写 1%。选了后者：一个准数胜过一句好听的。
     * 60 档原文"再降 3%"也不准 —— 代码是 else if，≥60 时只减 3%，不是 1%+3%。
     */
    hostility: '被商会除名：商会折扣失效',
  },
  {
    id: 'scholars',
    name: '学者公会',
    motto: '未知的海角，比已知的黄金更珍贵',
    icon: '学',
    desc: '里斯本与塞维利亚的制图师、博物学者与星算家。他们用羊皮纸和星盘换你带回的每一份新见闻。',
    perks: [
      // 实现在 utils/crewPerks.intelCost：显示价与结算价同源
      { at: 30, text: '航线情报半价' },
      /*
       * 实现在 store.donateRelic + utils/donation：在学者港（里斯本/广州）
       * 把已拾到、未报呈的遗物报呈公会，换名号；声望 ≥60 时名号翻倍（+6 → +12）。
       *
       * 【文案为什么不是原文那句"献…换双倍报酬"】两个词都换了，意思没变小：
       *   · "献" → 报呈：实物还在你手上（图鉴那一格不会空），公会抄一份存档；
       *     那个年代学者要的是记录，不是占有。
       *   · "报酬" → 名号：这是一作"不再扩展金钱玩法"的游戏，卖的是航路、名号、见闻。
       */
      { at: 60, text: '报呈发现物：名号翻倍' },
      /*
       * 实现在 utils/oldChart.oldChartMarks + components/map/OldChartMarks。
       * 这是唯一一条**不落在数值上**的特权：它不给你折扣，给你一张更完整的图。
       * 原文写"标注两处未标记的潜在地点"——真实做法是"离船最近的 2 处未至之地"，
       * 文案按真实行为写：随机抽两处会变成满世界散布的诱饵，与"一张旧图"的语义对不上。
       */
      { at: 90, text: '古海图：标出近处与远处的未至之地' },
    ],
    /*
     * 设计稿（未实现）：
     *   { at: 30, ……'学者港可免费查询一条航线风险' } —— 情报是整条航线的三项风险，
     *        没有"单查一条"的粒度
     * 【2026-11-15 更新】学者 60 档已经落地（报呈发现物），这条设计稿注释删掉。
     * 12 条势力特权现在**全部**有实现，没有一条只活在注释里。
     */
    hostility: '被学界嗤笑：学者公会的情报半价失效',
  },
  {
    id: 'brethren',
    name: '海盗兄弟会',
    motto: '陆地上没有我们的位置',
    icon: '盗',
    desc: '皇家港、拿骚与托尔图加的法外之徒。他们不问你的旗帜只问你的胆子——黑旗向导能让追兵变成顺风。',
    perks: [
      /*
       * 实现在 data/traits.ts priceMultiplier：走 portFaction。
       * "自家港口"= 皇家港/拿骚/托尔图加（PORT_FACTION 里归 brethren 的三座）；
       * 别的港口不给折扣，单测钉住了这一点。
       */
      { at: 30, text: '自家港口买卖价优惠 4%' },
      // 实现在 store.selectSellPrice 的 blackMarketMul：兄弟会港口，武器/奢侈品卖价 +15%
      { at: 30, text: '黑市：武器与奢侈品卖价 +15%' },
      // 实现在 utils/eventEngine.pirateEncounterSuppressed（抽事件时整类筛掉）
      { at: 60, text: '海盗遭遇率 -20%' },
      { at: 90, text: '海盗不再拦你的船' },
    ],
    /*
     * 【60/90 档为什么只留"遭遇率"这一半】原文还写着「被俘时可赎金免战」——
     * 这游戏没有"被俘"状态（打输了是掉耐久/货，不是被俘），也没有赎金界面。
     * 那句是设计稿里的想象，删掉比留着诚实。
     */
    /*
     * 敌对状态：只有这一句是真的 —— 折扣要求 brethren >= 30（见 data/traits.priceMultiplier），
     * 声望跌到负数自然拿不到。原文后半句「海盗遭遇率 +20%」没有实现，删掉比留着诚实
     * （同文件 perks 里「被俘可赎金免战」的处理方式）。
     */
    hostility: '被兄弟会追猎：自家港口折扣失效',
  },
]

export const FACTION_MAP = new Map(FACTIONS.map(f => [f.id, f]))

/** 港口归属势力：决定当地"谁说话算数" */
const PORT_FACTION: Record<number, FactionId> = {
  1: 'crown',    // 哈瓦那：西班牙殖民港
  2: 'brethren', // 皇家港：海盗之都
  3: 'brethren', // 拿骚：海盗共和国
  4: 'brethren', // 托尔图加：法外之地
  5: 'crown',    // 圣胡安：军事要塞
  6: 'crown',    // 塞维利亚：贸易总管
  7: 'scholars', // 里斯本：大航海起点，学者云集
  8: 'guild',    // 伦敦：商会中心
  9: 'crown',    // 埃尔米纳：葡萄牙城堡
  10: 'crown',   // 开普敦：王室补给站
  11: 'crown',   // 果阿：葡萄牙殖民首府
  12: 'guild',   // 马六甲：商业十字路口
  13: 'crown',   // 卡塔赫纳：军事要塞
  14: 'crown',   // 韦拉克鲁斯：财富集散地
  15: 'guild',   // 阿姆斯特丹：东印度公司
  16: 'guild',   // 蒙巴萨：贸易枢纽
  17: 'guild',   // 桑给巴尔：贸易中转
  18: 'guild',   // 澳门：商业据点
  19: 'guild',   // 巴达维亚：荷属总部
  20: 'crown',   // 加的斯：珍宝舰队终点
  21: 'scholars', // 广州：市舶司与钦天监，见闻换船引的地方
}

export function portFaction(portId: number): FactionId {
  return PORT_FACTION[portId] ?? 'guild'
}

/** 态度分档：崇敬 / 友善 / 中立 / 冷淡 / 敌对 */
export interface FactionAttitude {
  label: string
  /** 语气色：good/neutral/bad */
  tone: 'good' | 'neutral' | 'bad'
  /** 0-4 档位，用于星标显示 */
  level: number
}

export function factionAttitude(rep: number): FactionAttitude {
  if (rep >= 60) return { label: '崇敬', tone: 'good', level: 4 }
  if (rep >= 30) return { label: '友善', tone: 'good', level: 3 }
  if (rep >= -30) return { label: '中立', tone: 'neutral', level: 2 }
  if (rep >= -60) return { label: '冷淡', tone: 'bad', level: 1 }
  return { label: '敌对', tone: 'bad', level: 0 }
}

/**
 * 下一档的**全部**特权（同一阈值可以有多条）。
 *
 * 【为什么返回数组】兄弟会 30 档写着两条：自家港口买卖价 4% + 黑市溢价 15%。
 * 上一版这里是 `perks.find(p => rep < p.at)` —— 只取第一条，于是黑市那条
 * **从来没有进过界面**（它在 `store.selectSellPrice` 里是真的生效的）。
 * 玩家升到 30 之后看到的是"✓ 自家港口 4%"，黑市那 15% 只能自己撞见，
 * 而"生效了但界面不说"和"界面说了但没生效"是同一种病。
 *
 * 返回 `{ at, perks }` 而不是扁平数组：界面要写"再 +N 点 →"，N 需要阈值。
 */
export function nextPerks(faction: Faction, rep: number): { at: number; perks: FactionPerk[] } | null {
  let at = Infinity
  for (const p of faction.perks) if (rep < p.at && p.at < at) at = p.at
  if (!Number.isFinite(at)) return null
  return { at, perks: faction.perks.filter(p => p.at === at) }
}

/**
 * 已经生效的**全部**特权。
 *
 * 【为什么不是"最高那一档"】上一版在面板里用 `[...perks].reverse().find(pk => rep >= pk.at)`
 * 取最后一条：王室 60 时只显示"九折"，30 档那条"护送赏金 +25%"（仍在生效）消失；
 * 兄弟会 30 档更糟 —— 两条里只能显示落表靠后的那一条，另一条永远不出现。
 * 已生效的每一档都要写出来，玩家才知道自己攒的声望都换到了什么。
 */
export function ownedPerks(faction: Faction, rep: number): FactionPerk[] {
  return faction.perks.filter(p => rep >= p.at)
}

/* 这里原本有个 `factionOfPort(port)`：`portFaction(port.id)` + 查表的包装。
 * 调用方一律直接写 `portFaction(port.id)`，这层包装全项目零引用，已删。 */
