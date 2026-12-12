/*
 * 贸易航线巡检：每个港口对的最优货，按**整船口径**排出来。跑法 `npm run audit:lanes`。
 *
 * 【为什么需要它】
 * `probe:economy` 量的是**单件**每航行日净利，判据线也是按单件定的（≤90）。
 * 但玩家看的是一船：`单件毛利 × 能装多少件 ÷ 天数`。
 * 2026-12-01 用整船口径一扫就看见两条刺眼的：
 *   · 澳门 → 广州  丝绸  单件 +25 × 60 件 / **1 天** = 1500 金/天
 *   · 塞维利亚 → 加的斯  丝绸  单件 +77 × 60 件 / 1 天
 * 单件口径下它们分别是 25 和 77，都在 90 的红线之内 ——
 * **量尺量的是单件，玩家看的是整船，于是印钞机从判据底下走过去了。**
 *
 * 这个脚本不做判定（数值合不合适要人拍板），只把排序摆出来：
 * 改价格、改库存、加港口之后跑一次，谁变刺眼了一眼就看见。
 *
 * 口径说明：
 *   · 买价 = selectBuyPrice（含 priceModifier 与热度）
 *   · 卖价 = selectSellPrice(到达港, 货, **起运港**)（本港同货买价 × 0.85 × 距离溢价）
 *     第四参数不许省：省了距离溢价就按 ×1 算，远洋卖价被压低最多 35%。
 *   · 件数 = min(起点库存, 一艘卡拉维尔 100 件)
 *   · 天数 = voyageDays（含风带与季节现象，与航程面板同一个函数）
 */

import { ports, portGoods } from '../src/data/ports'
import { goods } from '../src/data/goods'
import { selectBuyPrice, selectSellPrice } from '../src/store/useGameStore'
import { routeFacts, voyageDays } from '../src/utils/voyage'
import { invalidateRouteGeometryCache } from '../src/utils/routePath'
import { installNodeSeaMask } from './lib/seaMaskNode'

const fleet = {
  id: 1, name: 't', gold: 500, fame: 0, morale: 80, food: 200, water: 200,
  currentPortId: null, isSailing: false, day: 1,
  ships: [{ id: 1, name: 'x', type: 'caravel', capacity: 100, usedCapacity: 0, durability: 100, crew: 40, speed: 7, maxCrew: 40 }],
  cargo: [], flagshipId: 1, trait: null,
}
const baseState = {
  fleet,
  currentRoute: null, routeProgress: 0, waypoint: null,
  completedTasks: [], activeTasks: [], eventLog: [], discoveredPorts: [],
  currentEvent: null, gamePhase: 'playing', marketStock: {}, seenMarketTips: [],
  victoryDay: null, eventFlags: {},
  stats: { daysSailed: 0, trades: 0, bestDeal: 0, pirateWins: 0, eventsSurvived: 0, historySeen: 0 },
  achievements: [], pendingVoyage: null, stance: 'steady', routeIntel: {},
  rivals: [], rivalNews: [], officers: [],
  factionRep: { crown: 0, guild: 0, scholars: 0, brethren: 0 },
  crewRoster: [], notoriety: { cruel: 0, mercy: 0, greed: 0, bold: 0, secret: 0 },
} as never

const CAP = 100
const weather = { kind: 'clear', windDir: 0, windSpeed: 12, duration: 6 } as never

interface Lane {
  from: string
  to: string
  nm: number
  days: number
  good: string
  buy: number
  sell: number
  qty: number
  /** 整船毛利 */
  gain: number
  /** 整船毛利 / 航行日 */
  perDay: number
  /** 起始资金回报率：毛利率（毛利 ÷ 成本） */
  marginPct: number
}

const lanes: Lane[] = []
/*
 * 【2026-12-11：先装海陆掩码，再算天数】
 * 这张表的两列判据都是"每航行日"（`perDay`、印钞机那条线），天数一虚，判据就跟着虚。
 * 不带掩码时 `routePath` 退化成大圆直线：388 条港口对里里程中位少报 20.3%、
 * 最坏（欧洲→东亚）少报 173.7% —— 于是"9 条整船日毛利 ≥1000 金"里有一批是假的。
 * 装掩码后同一批航线的天数会变长、perDay 会降；**这才是玩家真正过的那一关**。
 */
const maskOk = await installNodeSeaMask()
invalidateRouteGeometryCache()
console.log(`（海陆掩码${maskOk ? '已装上' : '**没装上**：下面的天数仍是大圆直线口径'}）`)
for (const a of ports) {
  for (const b of ports) {
    if (a.id === b.id) continue
    const facts = routeFacts([a.latitude, a.longitude], [b.latitude, b.longitude], 1)
    if (facts.distanceNm <= 0) continue
    const days = voyageDays({
      distanceNm: facts.distanceNm, windFavor: facts.windFavor,
      phenomenonFactor: facts.phenomenonFactor,
      fleet: fleet as never, officers: [], weather,
    })
    if (!Number.isFinite(days) || days <= 0) continue
    let best: Lane | null = null
    for (const g of goods) {
      const buy = selectBuyPrice(baseState, a.id, g.id)
      /*
       * 【2026-12-12：必须传起运港，否则整张表都少算远洋】
       * `selectSellPrice(state, 到达港, 货, 起运港)` 的第四个参数决定
       * 距离溢价（`remoteBonusMul`：800nm 以内 ×1，5000nm 吃满 ×1.35）。
       * 原来只传三个参数，溢价一律按 ×1 算 —— 于是这张表把远洋的卖价压低最多 35%，
       * 排在前面的永远是近海短线。玩家真正结算时是带着 `CargoItem.fromPortId` 的，
       * 量尺必须量"发出去的那一套"。同一处漏参数在 `probe_economy.ts` 里也修了。
       */
      const sell = selectSellPrice(baseState, b.id, g.id, a.id)
      if (buy == null || sell == null) continue
      const margin = sell - buy
      if (margin <= 0) continue
      const pg = portGoods.find(p => p.portId === a.id && p.goodId === g.id)
      const qty = Math.min(pg?.stock ?? 0, CAP)
      if (qty <= 0) continue
      const gain = margin * qty
      const lane: Lane = {
        from: a.nameCn, to: b.nameCn, nm: Math.round(facts.distanceNm), days,
        good: g.nameCn, buy, sell, qty, gain,
        perDay: gain / days,
        marginPct: gain / (buy * qty),
      }
      if (!best || lane.perDay > best.perDay) best = lane
    }
    if (best) lanes.push(best)
  }
}

lanes.sort((x, y) => y.perDay - x.perDay)

const fmt = (n: number) => Math.round(n).toLocaleString('zh-CN')
console.log(`港口 ${ports.length} 座 · 有向航线 ${lanes.length} 条（每对港只取最赚的那一样货）\n`)
console.log('整船口径最赚的 12 条：')
console.log('  #  出发 → 到达              货    单件      件数   天   整船/天   毛利%')
for (const [i, l] of lanes.slice(0, 12).entries()) {
  const name = `${l.from} → ${l.to}`.padEnd(22, ' ')
  console.log(
    `  ${String(i + 1).padStart(2)}  ${name}${l.good.padEnd(4, '　')}  ` +
    `${String(l.buy).padStart(3)}→${String(l.sell).padStart(3)}  ` +
    `${String(l.qty).padStart(3)}    ${String(l.days).padStart(2)}   ` +
    `${fmt(l.perDay).padStart(6)}    ${Math.round(l.marginPct * 100)}%`,
  )
}

/*
 * 提示线：**不是判据，是观察窗**。
 *
 * 为什么不定成失败：数值合适不合适要人拍板（改一个价会顺着掮客推荐、
 * 里程碑收益、存档旧价一起漂），这里的职责只是"每次跑都能看见谁最扎眼"。
 */
const hot = lanes.filter(l => l.perDay >= 1000)
console.log(`\n整船日毛利 ≥ 1000 金的航线：${hot.length} 条`)
for (const l of hot.slice(0, 8)) {
  console.log(`  · ${l.from}→${l.to} ${l.good}  ${l.days} 天  ${fmt(l.perDay)} 金/天（毛利 ${Math.round(l.marginPct * 100)}%）`)
}
const fast = lanes.filter(l => l.marginPct >= 0.8 && l.days <= 2)
console.log(`\n两天内、毛利率 ≥80% 的短线：${fast.length} 条`)
for (const l of fast.slice(0, 8)) {
  console.log(`  · ${l.from}→${l.to} ${l.good}  ${l.nm}nm ${l.days} 天  毛利 ${Math.round(l.marginPct * 100)}%`)
}
/*
 * 【2026-12-12 撤掉"印钞机"这个词】
 *
 * 上一版这里写「本金一天翻倍的"印钞机"候选」。复查发现那是**单趟快照**：
 * 表里所有数字都是"库存满、价格没动过"的那一瞬间。真跑第二趟时，
 * 卖港的库存被你砸高（dynamicSellPrice 的 surge）、买港的库存被你抽低，
 * 价差自己就塌了 —— 同一条线跑不了几趟。
 *
 * 量过的口径（`npm run sim:economy`，888 条「港口对×商品」样本）：
 * 每件每航行日毛利中位数 近海 4.00 / 极远 2.52 = **0.63×**，
 * 也就是说近海整体比远洋高 6 成，不是"一天翻倍"那种量级。
 *
 * 所以这张表只回答"哪些航线值得跑一趟"，不回答"能不能反复跑"。
 * 判据不能替一个没量过的结论起名 —— 数字留着，形容词删掉。
 */
console.log('  （单趟口径：库存满、价格未动。反复跑的衰减不在这张表里，看 `npm run sim:economy`）')

