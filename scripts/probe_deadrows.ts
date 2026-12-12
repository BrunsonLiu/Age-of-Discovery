/*
 * 一次性探针：贸易面板里有多少行是"没有决定的格子"。
 *
 * 判据：一个 (港口, 货) 行，如果**从这里买、去任何别的港卖都不赚**，
 * 那这一行在界面上只提供"看"，不提供"选" —— 按项目原则
 * 「决策界面只显示此刻要做的决定」它没有意义。
 *
 * 同时算反方向：一个 (港口, 货) 行，如果**从任何地方买来在这里卖都不赚**，
 * 那"出售"那一列对它也是没有决定的。
 *
 * 只打印，不改任何东西。
 */
import { ports, portGoods } from '../src/data/ports'
import { goods } from '../src/data/goods'
import { selectBuyPrice, selectSellPrice } from '../src/store/useGameStore'
import { routeFacts, voyageDays } from '../src/utils/voyage'
import { invalidateRouteGeometryCache } from '../src/utils/routePath'
import { installNodeSeaMask } from './lib/seaMaskNode'

installNodeSeaMask()
invalidateRouteGeometryCache()

const fleet = {
  id: 1, name: 't', gold: 10000, fame: 0, morale: 80, food: 200, water: 200,
  currentPortId: null, isSailing: false, day: 120,
  ships: [{ id: 1, name: 'x', type: 'caravel', capacity: 100, usedCapacity: 0, durability: 100, crew: 40, speed: 7, maxCrew: 40 }],
  cargo: [], flagshipId: 1, trait: null,
}
const state = {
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

const byId = new Map(ports.map(p => [p.id, p]))
const weather = { kind: 'clear', windDir: 0, windSpeed: 12, duration: 6 } as never
const days = (a: number, b: number) => {
  const pa = byId.get(a)!
  const pb = byId.get(b)!
  const f = routeFacts([pa.latitude, pa.longitude], [pb.latitude, pb.longitude], 120)
  return Math.max(1, voyageDays({
    distanceNm: f.distanceNm, windFavor: f.windFavor, phenomenonFactor: f.phenomenonFactor,
    fleet: fleet as never, officers: [], weather,
  }))
}

type Row = { portId: number; goodId: number; buy: number | null; bestSell: number; bestPort: number; perDay: number; sellBest: number; sellFrom: number }
const rows: Row[] = []
for (const pg of portGoods) {
  const buy = selectBuyPrice(state, pg.portId, pg.goodId)
  let bestSell = -Infinity
  let bestPort = -1
  for (const p of ports) {
    if (p.id === pg.portId) continue
    const s = selectSellPrice(state, p.id, pg.goodId, pg.portId)
    if (s == null) continue
    if (s > bestSell) { bestSell = s; bestPort = p.id }
  }
  const perDay = buy == null || bestPort < 0 ? -Infinity : (bestSell - buy) / days(pg.portId, bestPort)
  // 反向：从任何别的港买来、在这里卖，最好的一笔
  const here = selectSellPrice(state, pg.portId, pg.goodId) ?? 0
  let sellBest = -Infinity
  let sellFrom = -1
  for (const p of ports) {
    if (p.id === pg.portId) continue
    const b = selectBuyPrice(state, p.id, pg.goodId)
    if (b == null) continue
    const prof = (here - b) / days(p.id, pg.portId)
    if (prof > sellBest) { sellBest = prof; sellFrom = p.id }
  }
  rows.push({ portId: pg.portId, goodId: pg.goodId, buy, bestSell, bestPort, perDay, sellBest, sellFrom })
}

const goodName = (id: number) => goods.find(g => g.id === id)?.nameCn ?? `#${id}`
const portName = (id: number) => byId.get(id)?.nameCn ?? `#${id}`

const deadBuy = rows.filter(r => !(r.perDay > 0))
const deadSell = rows.filter(r => !(r.sellBest > 0))
const thinBuy = rows.filter(r => r.perDay > 0 && r.perDay < 1)
/*
 * 真正"没有决定"的行 = 两个方向都死：
 * 从这港买走赚不到，从别处买来在这港卖也赚不到。
 * 只死一个方向不算 —— 同一个格子同时是"买"和"卖"两栏，
 * 卖那一栏还活着，它就仍然是玩家要做决定的地方。
 */
const deadBoth = rows.filter(r => !(r.perDay > 0) && !(r.sellBest > 0))

console.log(`港口经营行共 ${rows.length} 行（${ports.length} 港 × 平均 ${(rows.length / ports.length).toFixed(1)} 货）\n`)
console.log(`【买了没处赚】${deadBuy.length} 行（${((deadBuy.length / rows.length) * 100).toFixed(0)}%）—— 从这港买走，去任何港卖都不赚`)
console.log(`【没处买来卖】${deadSell.length} 行 —— 从任何港买来在这港卖，都不赚`)
console.log(`【两个方向都死】${deadBoth.length} 行 —— 这才叫"没有决定的格子"`)
console.log(`【赚但一天不到 1 金】${thinBuy.length} 行`)
for (const r of deadBoth) {
  console.log(`  ${portName(r.portId)} · ${goodName(r.goodId)}  买 ${r.buy} 最好卖 ${Math.round(r.bestSell)} @ ${portName(r.bestPort)}`)
}

const byGood = new Map<number, { total: number; deadBuy: number; deadSell: number }>()
for (const r of rows) {
  const e = byGood.get(r.goodId) ?? { total: 0, deadBuy: 0, deadSell: 0 }
  e.total++
  if (!(r.perDay > 0)) e.deadBuy++
  if (!(r.sellBest > 0)) e.deadSell++
  byGood.set(r.goodId, e)
}
console.log('\n按货看（只列有死行的）：')
console.log('货        行  买了没处赚  没处买来卖')
for (const [gid, e] of [...byGood].sort((a, b) => b[1].deadBuy - a[1].deadBuy)) {
  if (!e.deadBuy && !e.deadSell) continue
  console.log(`${goodName(gid).padEnd(8)} ${String(e.total).padStart(3)} ${String(e.deadBuy).padStart(9)} ${String(e.deadSell).padStart(10)}`)
}

console.log('\n【买了没处赚】逐行（前 20）：')
for (const r of deadBuy.slice(0, 20)) {
  console.log(`  ${portName(r.portId)} · ${goodName(r.goodId).padEnd(4)}  买 ${String(r.buy).padStart(4)}  最好卖价 ${String(Math.round(r.bestSell)).padStart(4)} @ ${portName(r.bestPort)}`)
}

/*
 * 单看一个货的每一行（验"补完买主之后它真的成了一条路"）。
 * 用法：`CIGAR=8 node …` 换货号；默认看雪茄（2026-12-12 补了塞维利亚买主的那条）。
 */
const which = Number(process.env.PROBE_GOOD ?? 8)
const focus = rows.filter(r => r.goodId === which)
if (focus.length) {
  console.log(`\n【货 #${which} ${goodName(which)} 的每一行】`)
  for (const r of focus) {
    const d = r.bestPort > 0 ? days(r.portId, r.bestPort) : 0
    console.log(
      `  ${portName(r.portId).padEnd(6)} 买 ${String(r.buy ?? '—').padStart(4)}` +
        `  最好卖 ${String(Math.round(r.bestSell)).padStart(4)} @ ${portName(r.bestPort).padEnd(6)}` +
        ` ${d} 天  ${r.perDay === -Infinity ? '—' : r.perDay.toFixed(2)} 金/件/日`,
    )
  }
}
