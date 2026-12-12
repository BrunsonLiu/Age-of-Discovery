/*
 * 护送 / 寻宝 / 委托：赏金到底值不值这个航程？跑法：
 *   esbuild scripts/sim_tasks.ts --bundle --platform=node --format=esm --outfile=node_modules/.cache/sim-tasks.mjs --log-level=warning && node node_modules/.cache/sim-tasks.mjs
 *
 * 【这一轮要回答的问题】
 * 记忆里挂着的旧账是「护送/寻宝收益未量」。要量的不是"赏金够不够多"（那是拍脑袋），
 * 而是**同一条航程下、同一批货，交给任务和就地卖掉哪个给的钱多** ——
 * 玩家真正的二选一就在这里：
 *   A. 接单：把 requiredGoods 送到 targetPort，货被收走，拿 reward.gold；
 *   B. 不接：把同一批货在 targetPort 的市场卖掉，拿 sell × qty。
 * 两条路的**航程完全一样**，所以只要 A 的净收益低于 B，这条委托就是一个陷阱：
 * 玩家白跑一趟还少赚。这在"卖的是航路与见闻"的本作里也不成立 ——
 * 任务至少要**不比自由卖差**，否则它卖的是"少赚"。
 *
 * 【口径】与 sim_economy / probe_economy 同一个夹具、同一个 DAY、
 * 同一条 `selectBuyPrice / selectSellPrice`（带起运港，含距离溢价）。
 * 赏金用**基础值**（不带商人/王室的加成）——量的是委托自己的定价，
 * 加成是玩家的特权，不该拿来给任务兜底。
 *
 * 【"差额"这一列就是单测守的那条】`差额 = 赏金 − 到岸卖价`。
 * test/logic.test.ts 的「送货合约：接单不亏、也不比就地卖货差」算的是同一笔账
 * （差额 < 0 或 赏金 ≤ 进货 就红）。这里是给人看逐条明细的，判据在单测里。
 * 2026-12-07 第一次跑出来：18 条贸易委托里 12 条差额为负，最惨 #18 赏金 300 < 到岸 1480。
 */
import { ports } from '../src/data/ports'
import { goods } from '../src/data/goods'
import { tasks } from '../src/data/tasks'
import { routeFacts, voyageDays } from '../src/utils/voyage'
import { selectBuyPrice, selectSellPrice } from '../src/store/useGameStore'
import { invalidateRouteGeometryCache } from '../src/utils/routePath'
import { installNodeSeaMask } from './lib/seaMaskNode'
/* 这一列曾经不存在，于是同一张护送单在这里是 80 金/天、在 sim:risk 是 50 金/天。
   公式只有一份（lib/eventRisk），两个工具 import 同一个函数 —— 口径不许再分叉。 */
import { mandatoryCostFor } from './lib/eventRisk'

const fleet = {
  id: 1, name: 't', gold: 10000, fame: 0, morale: 80, food: 200, water: 200,
  currentPortId: null, isSailing: false, day: 120,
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
const weather = { kind: 'clear', windDir: 0, windSpeed: 12, duration: 6 } as never
const DAY = 120

const nameOf = (id: number) => goods.find(g => g.id === id)?.nameCn ?? `货${id}`
const portName = (id: number) => ports.find(p => p.id === id)?.nameCn ?? `港${id}`

type Row = {
  id: number; title: string; type: string
  from: string; to: string; nm: number; days: number
  reward: number; fame: number
  qty: number; buyTotal: number | null; marketTotal: number | null
  risk: number            // 这类委托"必然要付的那笔账"（正数 = 金），见 lib/eventRisk
  net: number             // 赏金 − 进货成本 − 必然风险（一定有值：赏金是常数表里的数）
  alt: number | null      // 就地卖掉拿到的钱 − 进货成本
  gap: number | null      // net − alt（负数 = 交给任务比卖掉少赚）
  perDay: number | null
}

/* 同一类委托的"必然风险"是常量，逐条算 N 次没意义，先算一次 */
const riskOfType: Record<string, ReturnType<typeof mandatoryCostFor>> = {}
for (const type of ['trade', 'treasure', 'escort'] as const) riskOfType[type] = mandatoryCostFor(type)

/*
 * 【量尺：同一条航线先量两次】
 * 没有海陆掩码时 routePath 会退化成大圆直线（"宁可穿陆也不要卡死玩家"），
 * 于是 sim 报的"海里"比玩家实走的短 —— 天数跟着短、金/天跟着虚高。
 * 这里先把旧口径记下来，装好真掩码后再量一次，把差打在表头：
 * 那个差不是噪声，是"以前所有结论虚高了多少"。
 */
const legOf = (from: typeof ports[number], to: typeof ports[number]) => {
  const facts = from.id === to.id
    ? { distanceNm: 0, windFavor: 1, phenomenonFactor: 1 }
    : routeFacts([from.latitude, from.longitude], [to.latitude, to.longitude], DAY)
  const days = from.id === to.id ? 1 : voyageDays({
    distanceNm: facts.distanceNm, windFavor: facts.windFavor,
    phenomenonFactor: facts.phenomenonFactor,
    fleet: fleet as never, officers: [], weather,
  })
  return { ...facts, days }
}

type Pair = { id: number; from: typeof ports[number]; to: typeof ports[number] }
const pairs = tasks
  .map(t => ({ id: t.id, from: ports.find(p => p.id === t.portId), to: ports.find(p => p.id === (t.targetPortId ?? t.portId)) }))
  .filter((x): x is Pair => !!x.from && !!x.to)

const beforeMask = pairs.map(x => ({ id: x.id, ...legOf(x.from, x.to) }))
const maskOk = await installNodeSeaMask()
invalidateRouteGeometryCache()
const afterMask = pairs.map(x => ({ id: x.id, ...legOf(x.from, x.to) }))

const rows: Row[] = []
for (const t of tasks) {
  const pair = pairs.find(p => p.id === t.id)
  if (!pair) continue
  const { from, to } = pair
  const facts = legOf(from, to)
  const days = facts.days
  const req = t.requiredGoods?.[0]
  let qty = 0, buyTotal: number | null = null, marketTotal: number | null = null
  if (req) {
    qty = req.quantity
    const pBuy = selectBuyPrice(baseState, t.portId, req.goodId)
    const pSell = selectSellPrice(baseState, to.id, req.goodId, t.portId)
    buyTotal = pBuy == null ? null : pBuy * qty
    marketTotal = pSell == null ? null : pSell * qty
  }
  /*
   * 净收益要扣掉"这类委托必然要付的那笔账"，否则护送这一行会凭空多出 117 金。
   * 那一笔不是概率：事件 #254 声明了 `mandatory` + `requiresTaskType: 'escort'`，
   * 航程过 30% 一定被追一次，不看骰子。不扣 = 把成本当成了不存在。
   */
  const risk = riskOfType[t.type]?.total ?? 0
  const net = (buyTotal == null ? t.reward.gold : t.reward.gold - buyTotal) - risk
  const alt = marketTotal == null ? null : marketTotal - (buyTotal ?? 0)
  rows.push({
    id: t.id, title: t.title, type: t.type,
    from: portName(t.portId), to: portName(to.id),
    nm: facts.distanceNm, days,
    reward: t.reward.gold, fame: t.reward.fame ?? 0,
    qty, buyTotal, marketTotal,
    risk, net, alt,
    gap: alt == null ? null : net - alt,
    perDay: days > 0 ? Math.round(net / days) : null,
  })
}

const pad = (s: string | number, n: number) => String(s).padStart(n)

/* --- 量尺：旧口径（无掩码大圆）vs 真航路 --- */
{
  console.log(`\n=== 量尺：海陆掩码 ${maskOk ? '已装上' : '没装上（下面的表仍是旧口径！）'} ===`)
  const deltas = afterMask.map((a, i) => {
    const b = beforeMask[i]
    return { id: a.id, title: tasks.find(t => t.id === a.id)?.title ?? '', nm0: b.distanceNm, nm1: a.distanceNm, d0: b.days, d1: a.days }
  })
  for (const d of deltas) {
    const pct = d.nm0 > 0 ? ((d.nm1 - d.nm0) / d.nm0) * 100 : 0
    if (Math.abs(pct) < 0.5) continue
    console.log(`  #${pad(d.id, 2)} ${d.title.padEnd(12)} ${pad(d.nm0, 5)} → ${pad(d.nm1, 5)} 海里（${pct > 0 ? '+' : ''}${pct.toFixed(1)}%）· ${pad(d.d0, 2)} → ${pad(d.d1, 2)} 天`)
  }
  const pcts = deltas.filter(d => d.nm0 > 0).map(d => ((d.nm1 - d.nm0) / d.nm0) * 100)
  const worst = Math.max(...pcts), med = [...pcts].sort((a, b) => a - b)[Math.floor(pcts.length / 2)]
  console.log(`  共 ${pcts.length} 条 · 中位 ${med.toFixed(1)}% · 最坏 +${worst.toFixed(1)}%`
    + ` —— 旧口径把这些委托的里程报短了同样的比例（金/天因此虚高）`)
}

console.log('\n=== 委托：赏金 vs 就地卖货（同一批货、同一条航程）===')
console.log('净 = 赏金 − 进货 − 必然风险；金/天 用的是净。')
console.log('编号 类型     路线                    海里  天   货      赏金  进货  卖掉  风险  净  差额  金/天')
for (const r of [...rows].sort((a, b) => (a.gap ?? 1e9) - (b.gap ?? 1e9))) {
  const req = r.qty ? `${nameOf(tasks.find(t => t.id === r.id)!.requiredGoods![0].goodId)}×${r.qty}` : '—'
  console.log(
    `${pad(r.id, 4)} ${r.type.padEnd(8)} ${(r.from + '→' + r.to).padEnd(22)} ${pad(r.nm, 5)} ${pad(r.days, 3)}  ` +
    `${req.padEnd(8)} ${pad(r.reward, 5)} ${pad(r.buyTotal ?? '—', 5)} ${pad(r.marketTotal ?? '—', 5)} ` +
    `${pad(r.risk ? -Math.round(r.risk) : '—', 5)} ${pad(Math.round(r.net), 5)} ${pad(r.gap ?? '—', 5)} ${pad(r.perDay ?? '—', 5)}`,
  )
}

console.log('\n=== 按类型汇总 ===')
for (const type of ['trade', 'treasure', 'escort']) {
  const set = rows.filter(r => r.type === type)
  if (!set.length) continue
  const neg = set.filter(r => (r.gap ?? 0) < 0)
  const avg = Math.round(set.reduce((s, r) => s + (r.perDay ?? 0), 0) / set.length)
  const rk = riskOfType[type]
  console.log(`${type.padEnd(9)} ${set.length} 条 · 平均 ${avg} 金/天 · 低于就地卖货 ${neg.length} 条` +
    (neg.length ? `（${neg.map(r => `${r.id} ${r.title} ${r.gap}`).join(' / ')}）` : '')
    + (rk && rk.events.length
      ? `\n${' '.repeat(9)} └ 已扣必然风险 ${rk.total.toFixed(0)} 金（${rk.events.map(e => '#' + e.id + ' ' + e.title).join('、')}）：` +
        `不扣则 ${Math.round(set.reduce((s, r) => s + (r.net + r.risk) / r.days, 0) / set.length)} 金/天`
      : `\n${' '.repeat(9)} └ 无必然风险项（没有 mandatory + requiresTaskType 指向 ${type}）`))
}

console.log('\n=== 读法 ===')
console.log('- 「风险」只装**必然**的那一笔：`mandatory` + `requiresTaskType` 同时成立，航程过点就一定触发。')
console.log('- 护送还会把海盗类事件的抽取概率翻倍（多掷一次 ≈ ×1.93），那是**概率成本**，')
console.log('  量法与它一起算才完整，见 npm run sim:risk（上界口径，折进"金/天"约半个金）。')
console.log('- 「差额」只对带 requiredGoods 的委托有值：没货可卖时，赏金没得比。')
