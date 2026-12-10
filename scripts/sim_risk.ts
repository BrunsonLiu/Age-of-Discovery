/*
 * 护送这一单：320 金买的是"多出来的那几次海盗"，值不值？
 *   npm run sim:risk
 *
 * 【为什么要单独量】`sim:tasks` 只回答了"赏金 vs 就地卖货"，护送/寻宝没有货，
 * 所以它给出的 80 金/天 是**只看收入**的。护送与别的委托唯一的区别是
 * `eventEngine.pirateDrawTries`（护送的航程里海盗事件多掷一次，实测遭遇率 ×1.93），
 * 那么这一单的真实收益 = 赏金 − **多出来的遭遇的期望代价**。
 * 期望代价必须用真数据算：
 *   · 概率来自 `data/events` 里三条 pirate 事件的 `triggerCondition.probability` 与
 *     每条选项的 `outcomes[].probability`；
 *   · 单价来自 `GAME_BALANCE`（耐久 5 金/点、补员 10 金/人、粮 2 金/份、水 1 金/份）。
 * 两边任何一个抄成常数，这条账明天就会失真。
 *
 * 【口径：按"最优选项"算】玩家不是必输的 NPC。逃跑那一支的期望损失最小，
 * 战斗那支赌缴获但耐久/船员代价最大。两条都打印出来 —— 结论不依赖某一支。
 */
import { events } from '../src/data/events'
import { tasks } from '../src/data/tasks'
import { GAME_BALANCE } from '../src/data/gameConfig'
import { ports } from '../src/data/ports'
import { routeFacts, voyageDays } from '../src/utils/voyage'
import { taskGold, escortRewardMul } from '../src/utils/crewPerks'

const B = GAME_BALANCE
/** 把一次遭遇折算成金币：耐久按修船价、船员按补员价、粮水按补给单价 */
const toGold = (d: { gold: number; dur: number; crew: number; food: number; water: number }) =>
  d.gold
  + d.dur * B.REPAIR_COST_PER_DURABILITY
  + d.crew * B.CREW_COST_PER_PERSON
  + d.food * B.FOOD_PRICE
  + d.water * B.WATER_PRICE

type ChoiceEV = { text: string; gold: number; dur: number; crew: number; food: number; water: number; morale: number; /** 正的"代价"，单位金 */ cost: number }

const pirateEvents = events.filter(e => e.type === 'pirate')

console.log('=== 一场海盗遭遇的期望代价（按真实概率与真实单价）===')
const perChoice: Record<string, ChoiceEV[]> = {}
for (const ev of pirateEvents) {
  console.log(`\n· ${ev.title}  触发 ${ev.triggerCondition?.probability ?? '?'}${
    ev.triggerCondition?.region ? ` / ${ev.triggerCondition.region}` : ''}${
    ev.triggerCondition?.minDay ? ` / ≥${ev.triggerCondition.minDay} 天` : ''}`)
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
 */
const pOf = (e: typeof events[number]) => e.triggerCondition?.probability ?? 0
const sumAll = events.reduce((a, e) => a + pOf(e), 0)
const sumPirate = pirateEvents.reduce((a, e) => a + pOf(e), 0)
const sumPirate2 = pirateEvents.reduce((a, e) => a + (1 - (1 - pOf(e)) ** 2), 0)
const shareBase = sumPirate / sumAll
const shareEscort = sumPirate2 / sumAll

/* 代价是正数 → "最优支"= 最小代价 */
const bestPerEvent = pirateEvents.map(ev => Math.min(...perChoice[ev.title].map(r => r.cost)))
const expectedCost = bestPerEvent.reduce((a, b) => a + b, 0) / bestPerEvent.length
const worstCost = Math.max(...bestPerEvent)

console.log('\n=== 护送额外招来的风险 ===')
console.log(`事件池 ${events.length} 条 · 其中海盗 ${pirateEvents.length} 条（Σp = ${sumPirate.toFixed(2)} / 全池 ${sumAll.toFixed(2)}）`)
console.log(`一次事件判定抽到海盗：不护送 ${(shareBase * 100).toFixed(2)}% → 护送 ${(shareEscort * 100).toFixed(2)}%（×${(shareEscort / shareBase).toFixed(2)}）`)
console.log(`多出来的那部分 = ${((shareEscort - shareBase) * 100).toFixed(2)} 个百分点 / 每次判定`)
console.log(`一场遭遇的期望代价（各条取最优支）：平均 ${expectedCost.toFixed(0)} 金，最坏一条 ${worstCost.toFixed(0)} 金`)

const escortTask = tasks.find(t => t.type === 'escort')
if (escortTask) {
  const from = ports.find(p => p.id === escortTask.portId)!
  const to = ports.find(p => p.id === escortTask.targetPortId)!
  const DAY = 120
  const facts = routeFacts([from.latitude, from.longitude], [to.latitude, to.longitude], DAY)
  /* 与 sim:tasks 同一个夹具：单船 40 人、7 节、晴好天——只为了让"天数"有个可比的锚 */
  const days = voyageDays({
    distanceNm: facts.distanceNm, windFavor: facts.windFavor,
    phenomenonFactor: facts.phenomenonFactor,
    fleet: {
      id: 1, name: 't', gold: 10000, fame: 0, morale: 80, food: 200, water: 200,
      currentPortId: null, isSailing: true, day: DAY,
      ships: [{ id: 1, name: 'x', type: 'caravel', capacity: 100, usedCapacity: 0, durability: 100, crew: 40, speed: 7, maxCrew: 40 }],
      cargo: [], flagshipId: 1, trait: null,
    } as never,
    officers: [], weather: { kind: 'clear', windDir: 0, windSpeed: 12, duration: 6 } as never,
  })
  const reward = taskGold(escortTask.reward.gold, false, escortRewardMul('escort', 0))
  const riskPerRoll = (shareEscort - shareBase) * expectedCost
  /*
   * 【为什么用"每次判定"当分母，不乘成"每趟"】
   * 每日判定率（GLOBAL_EVENT_CHANCE 0.25、最小间隔 5 天）是 eventEngine 的内部量，
   * 抄进这里就是第二个会过期的常数。改用最保守的上界：**把每一次判定都算成一趟航程**，
   * 也就是"这趟一定会掷一次"。真实值只会更小 —— 这样结论不会因口径而偏乐观。
   */
  console.log(`\n· ${escortTask.title}（#${escortTask.id}）${from.nameCn}→${to.nameCn}  ${facts.distanceNm} 海里 / ${days} 天`)
  console.log(`  赏金 ${reward} 金（基础值，不含商人/王室加成）· 收入 ${(reward / days).toFixed(0)} 金/天`)
  console.log(`  多出来的期望风险 ≈ ${riskPerRoll.toFixed(1)} 金 / 每次判定 —— 赏金是它的 ${(reward / riskPerRoll).toFixed(0)} 倍`)
  console.log(`  上界口径（每次判定都算一趟）：风险占赏金 ${((riskPerRoll / reward) * 100).toFixed(2)}%`)
  const seenOne = 1 - (1 - shareBase)
  console.log(`  不护送时这趟撞上海盗的概率 ${(shareBase * 100).toFixed(2)}% · 护送 ${(shareEscort * 100).toFixed(2)}%`
    + ` → 约 ${(100 - shareEscort * 100).toFixed(1)}% 的护送航程里，文案承诺的"黑旗"一次都不会出现`)
  void seenOne
}

console.log('\n=== 读法 ===')
console.log('- 这条账只回答"赏金够不够抵风险"。它不回答"这条委托该给多少钱"（那是设计判断）。')
console.log('- 风险在数值上远小于赏金 = 文案承诺的"黑旗会顺着旗找过来"在 96% 的航程里不会发生。')
console.log('- 要让它真疼，要改的不是赏金，是**遭遇率**（或改成"这一趟必然遭遇一次"）。')
