/*
 * 护送这一单：320 金买的是什么，值不值？
 *   npm run sim:risk
 *
 * 【为什么要单独量】`sim:tasks` 只回答了"赏金 vs 就地卖货"，护送/寻宝没有货，
 * 所以它给出的 80 金/天 是**只看收入**的。护送与别的委托的区别全在风险上，
 * 而风险有两笔，来源完全不同，必须分开算：
 *   ① **必然的一场**：事件 #254「黑旗跟上了商队」，航程过 30% 一定被追一次
 *      （`triggerCondition.mandatory`，不看骰子、绕过两道节奏闸）；
 *   ② **多出来的随机遭遇**：`eventEngine.pirateDrawTries` 让海盗事件多掷一次
 *      （实测遭遇率 ×1.93）。
 *
 * 期望代价必须用真数据算：
 *   · 概率来自 `data/events` 里每条 pirate 事件的 `probability` 与各选项的 `outcomes[].probability`；
 *   · 单价来自 `GAME_BALANCE`（耐久 5 金/点、补员 10 金/人、粮 2 金/份、水 1 金/份）。
 * 两边任何一个抄成常数，这条账明天就会失真。
 *
 * 【口径：按"最优选项"算】玩家不是必输的 NPC。逃跑那一支的期望损失最小，
 * 战斗那支赌缴获但耐久/船员代价最大。每支都打印出来 —— 结论不依赖某一支。
 *
 * 【2026-12-10 修过一个量尺】加了 mandatory 事件之后，它的 `probability: 1`
 * 会被当成"抽签池里的一条"，把 Σp 从 4 条海盗的 0.20 抬到 1.20、把份额算成
 * 天量。所以抽签池必须先摘掉 mandatory（`drawPool`）—— 量尺要量**发出去的那一套**。
 *
 * 【2026-12-11 修第二个量尺：海陆掩码】没有掩码时 `routePath` 退化成大圆直线，
 * 这段航程只剩 751 海里（实走 771，绕伊斯帕尼奥拉南岸）。差 2.7% 看着像噪声，
 * 但它连着"金/天"和"风险占赏金几成"两个结论 —— 一并装上真掩码再量。
 */
import { events } from '../src/data/events'
import { tasks } from '../src/data/tasks'
import { GAME_BALANCE } from '../src/data/gameConfig'
import { ports } from '../src/data/ports'
import { routeFacts, voyageDays } from '../src/utils/voyage'
import { taskGold, escortRewardMul } from '../src/utils/crewPerks'
import { invalidateRouteGeometryCache } from '../src/utils/routePath'
import { installNodeSeaMask } from './lib/seaMaskNode'

const B = GAME_BALANCE
/** 把一次遭遇折算成金币：耐久按修船价、船员按补员价、粮水按补给单价 */
const toGold = (d: { gold: number; dur: number; crew: number; food: number; water: number }) =>
  d.gold
  + d.dur * B.REPAIR_COST_PER_DURABILITY
  + d.crew * B.CREW_COST_PER_PERSON
  + d.food * B.FOOD_PRICE
  + d.water * B.WATER_PRICE

type ChoiceEV = { text: string; gold: number; dur: number; crew: number; food: number; water: number; morale: number; /** 正的"代价"，单位金 */ cost: number }

/** 全部海盗事件（含必然发生的那条）——表格逐条打印 */
const pirateEvents = events.filter(e => e.type === 'pirate')
/** 抽签池 = 去掉 mandatory（它们不走抽签，见 eventEngine.getRandomEvents 第一段） */
const drawPool = events.filter(e => !e.triggerCondition?.mandatory)
const drawPirate = drawPool.filter(e => e.type === 'pirate')
const mandatoryPirate = pirateEvents.filter(e => e.triggerCondition?.mandatory)

/** 一条事件的最优支代价（正数） */
const bestCostOf = (ev: typeof events[number]) =>
  Math.min(...ev.choices.map(ch => {
    let acc = 0
    for (const o of ch.outcomes) {
      acc += o.probability * toGold({
        gold: o.goldChange ?? 0, dur: o.durabilityChange ?? 0, crew: o.crewChange ?? 0,
        food: o.foodChange ?? 0, water: o.waterChange ?? 0,
      })
    }
    return -acc
  }))

console.log('=== 一场海盗遭遇的期望代价（按真实概率与真实单价）===')
const perChoice: Record<string, ChoiceEV[]> = {}
for (const ev of pirateEvents) {
  const tc = ev.triggerCondition
  console.log(`\n· ${ev.title}  ${tc?.mandatory ? '**必触发**（mandatory）' : `触发 ${tc?.probability ?? '?'}`}${
    tc?.region ? ` / ${tc.region}` : ''}${
    tc?.minDay ? ` / ≥${tc.minDay} 天` : ''}${
    tc?.requiresTaskType ? ` / 需 ${tc.requiresTaskType} 在航` : ''}`)
  perChoice[ev.title] = []
  for (const ch of ev.choices) {
    const ev0 = { gold: 0, dur: 0, crew: 0, food: 0, water: 0, morale: 0 }
    for (const o of ch.outcomes) {
      const p = o.probability
      ev0.gold += p * (o.goldChange ?? 0)
      ev0.dur += p * (o.durabilityChange ?? 0)
      ev0.crew += p * (o.crewChange ?? 0)
      ev0.food += p * (o.foodChange ?? 0)
      ev0.water += p * (o.waterChange ?? 0)
      ev0.morale += p * (o.moraleChange ?? 0)
    }
    /* 注意符号：outcome 里的数是"变化量"（负=损失），这里统一翻成**正的代价**，
       否则"最优支"会变成"最负的那一支"，结论正好反过来（第一版就是这么错的） */
    const row: ChoiceEV = { text: ch.text.slice(0, 12), ...ev0, cost: -toGold(ev0) }
    perChoice[ev.title].push(row)
    console.log(
      `    ${row.text.padEnd(14)} 金 ${row.gold.toFixed(1).padStart(7)}`
      + `  耐久 ${row.dur.toFixed(1).padStart(6)}  船员 ${row.crew.toFixed(2).padStart(5)}`
      + `  粮水 ${(row.food * B.FOOD_PRICE + row.water * B.WATER_PRICE).toFixed(1).padStart(5)}`
      + `  士气 ${row.morale.toFixed(1).padStart(6)}   ⇒ 代价 ${row.cost.toFixed(0).padStart(4)} 金`,
    )
  }
}

/*
 * 【抽到海盗的概率怎么算】事件是按随机顺序逐条试触发的、**第一条命中的就返回**，
 * 所以事件 i 被选中的概率 ≈ p_i / Σp（独立小概率下的标准近似）。
 * 护送把 pirate 这一类的 p 翻倍（多掷一次：1−(1−p)² ≈ 2p），于是
 *   P(海盗 | 一次事件判定) 从 Σp_pirate/Σp 抬到 Σ(1−(1−p)²)/Σp。
 * 打印的是**比值**，不是"每天几次"—— 每日判定次数是 eventEngine 自己的事，
 * 这里乘进去只会多一个会过期的常数。
 *
 * 分母分母都只算 `drawPool`：mandatory 的那条不进抽签，它的 p=1 混进来
 * 会把份额算高一个数量级（2026-12-10 的实际事故）。
 */
const pOf = (e: typeof events[number]) => e.triggerCondition?.probability ?? 0
const sumAll = drawPool.reduce((a, e) => a + pOf(e), 0)
const sumPirate = drawPirate.reduce((a, e) => a + pOf(e), 0)
const sumPirate2 = drawPirate.reduce((a, e) => a + (1 - (1 - pOf(e)) ** 2), 0)
const shareBase = sumPirate / sumAll
const shareEscort = sumPirate2 / sumAll

/* 代价是正数 → "最优支"= 最小代价 */
const bestPerEvent = drawPirate.map(ev => bestCostOf(ev))
const expectedCost = bestPerEvent.reduce((a, b) => a + b, 0) / bestPerEvent.length
const worstCost = Math.max(...bestPerEvent)
/** 必然的那一场：每条取最优支相加（今天只有一条） */
const mandatoryCost = mandatoryPirate.reduce((a, ev) => a + bestCostOf(ev), 0)

console.log('\n=== 护送额外招来的风险 ===')
console.log(`抽签池 ${drawPool.length} 条（另 ${events.length - drawPool.length} 条 mandatory 不抽签）`
  + ` · 其中海盗 ${drawPirate.length} 条（Σp = ${sumPirate.toFixed(2)} / 全池 ${sumAll.toFixed(2)}）`)
console.log(`一次事件判定抽到海盗：不护送 ${(shareBase * 100).toFixed(2)}% → 护送 ${(shareEscort * 100).toFixed(2)}%（×${(shareEscort / shareBase).toFixed(2)}）`)
console.log(`多出来的那部分 = ${((shareEscort - shareBase) * 100).toFixed(2)} 个百分点 / 每次判定`)
console.log(`一场随机遭遇的期望代价（各条取最优支）：平均 ${expectedCost.toFixed(0)} 金，最坏一条 ${worstCost.toFixed(0)} 金`)

const escortTask = tasks.find(t => t.type === 'escort')
if (escortTask) {
  const from = ports.find(p => p.id === escortTask.portId)!
  const to = ports.find(p => p.id === escortTask.targetPortId)!
  const DAY = 120
  /* 与 sim:tasks 同一个夹具：单船 40 人、7 节、晴好天——只为了让"天数"有个可比的锚 */
  const cruiseFleet = {
    id: 1, name: 't', gold: 10000, fame: 0, morale: 80, food: 200, water: 200,
    currentPortId: null, isSailing: true, day: DAY,
    ships: [{ id: 1, name: 'x', type: 'caravel', capacity: 100, usedCapacity: 0, durability: 100, crew: 40, speed: 7, maxCrew: 40 }],
    cargo: [], flagshipId: 1, trait: null,
  }
  const calmWeather = { kind: 'clear', windDir: 0, windSpeed: 12, duration: 6 }
  const measure = () => {
    const facts = routeFacts([from.latitude, from.longitude], [to.latitude, to.longitude], DAY)
    const days = voyageDays({
      distanceNm: facts.distanceNm, windFavor: facts.windFavor,
      phenomenonFactor: facts.phenomenonFactor,
      fleet: cruiseFleet as never, officers: [], weather: calmWeather as never,
    })
    return { nm: facts.distanceNm, days }
  }

  /*
   * 【量尺：同一条航线先量两次再下结论】
   * 旧口径（无掩码）= 大圆直线；装好真掩码后再量一遍，把差打在表头。
   * 这一段如果不打出来，"751 海里 / 4 天 / 80 金每天"会被当成真的照抄进报告。
   */
  const before = measure()
  const maskOk = await installNodeSeaMask()
  invalidateRouteGeometryCache()
  const after = measure()
  console.log(`\n=== 量尺：海陆掩码 ${maskOk ? '已装上' : '没装上（下面的数仍是旧口径！）'} ===`)
  const pct = before.nm > 0 ? ((after.nm - before.nm) / before.nm) * 100 : 0
  console.log(`  ${from.nameCn}→${to.nameCn}  ${before.nm} → ${after.nm} 海里（${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%）· ${before.days} → ${after.days} 天`)

  const factNm = after.nm
  const days = after.days
  const reward = taskGold(escortTask.reward.gold, false, escortRewardMul('escort', 0))
  const riskPerRoll = (shareEscort - shareBase) * expectedCost
  /*
   * 【为什么随机那一笔用"每次判定"当分母，不乘成"每趟"】
   * 每日判定率（GLOBAL_EVENT_CHANCE 0.25、最小间隔 5 天）是 eventEngine 的内部量，
   * 抄进这里就是第二个会过期的常数。改用最保守的上界：**把每一次判定都算成一趟航程**，
   * 也就是"这趟一定会掷一次"。真实值只会更小 —— 这样结论不会因口径而偏乐观。
   * 必然那一笔不用估计：它的次数就是 1（`mandatory` 的定义）。
   */
  const total = mandatoryCost + riskPerRoll
  console.log(`\n· ${escortTask.title}（#${escortTask.id}）${from.nameCn}→${to.nameCn}  ${factNm} 海里 / ${days} 天`)
  console.log(`  赏金 ${reward} 金（基础值，不含商人/王室加成）· 收入 ${(reward / days).toFixed(0)} 金/天`)
  console.log(`  ① 必然的一场（${mandatoryPirate.map(e => '#' + e.id).join('、') || '无'}）最优支 ≈ ${mandatoryCost.toFixed(0)} 金`)
  console.log(`  ② 多出来的随机遭遇 ≈ ${riskPerRoll.toFixed(1)} 金 / 每次判定（上界口径）`)
  console.log(`  合计风险 ≈ ${total.toFixed(0)} 金 —— 占赏金 ${((total / reward) * 100).toFixed(0)}%（赏金是风险的 ${(reward / total).toFixed(1)} 倍）`)
  console.log(`  不护送时这趟撞上随机海盗的概率 ${(shareBase * 100).toFixed(2)}% · 护送 ${(shareEscort * 100).toFixed(2)}%`)
}

console.log('\n=== 读法 ===')
console.log('- 这条账只回答"赏金够不够抵风险"。它不回答"这条委托该给多少钱"（那是设计判断）。')
console.log('- ①是牌面上写死的：航程过 30% 一定被追一次，不看骰子；②才是概率。')
console.log('- 合计风险约占赏金三分之一 = 这一单是笔真买卖：接，赌的是"我打得过 / 我赔得起"。')
console.log('- 若要把风险压到零，路只有一条：兄弟会 90 档「海盗不再拦你的船」（伏击同样被豁免）。')
