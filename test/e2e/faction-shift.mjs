/**
 * 阵营好感的两个来源：击退海盗 / 走私赚钱。
 *
 * 【为什么要端到端】帮助页写着「同一个行为，两副面孔：击退海盗，王室赏识你、
 * 兄弟会记恨你；走私赚钱，兄弟会引为知己、王室贴出通缉」。
 * 前半句一直在结算；后半句**从来没实现过** —— 走私事件的结局只有 fameChange，
 * 一条 factionChange 都没有，而 BRETHREN_SMUGGLE / CROWN_SMUGGLE 两个常量
 * 定义了没人读。2026-12-01 把规则收进 `utils/eventEngine.factionShiftForOutcome`。
 *
 * 【2026-12-08 改量法】上一版直接调 `addEventLog` 读 factionRep ——
 * 而那时增量正藏在 addEventLog 里，所以它一直在量"账本那一侧"：
 * **结算屏读的是 `outcome.factionChange`，这两条根本没进去，
 * 屏上「四方态度」整块不出现**。现在两侧都走
 * `adjustOutcome → clampOutcomeToFleet`（EventCard.resolveOutcome 的同一套），
 * 判据是「屏上的数 === 账上真变的数」，中间不许有任何别的记账点。
 */
let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const sleep = ms => new Promise(r => setTimeout(r, ms))
let pass = 0, fail = 0
const check = (ok, label) => { if (ok) { pass++; console.log(`  ✓ ${label}`) } else { fail++; console.log(`  ✗ ${label}`) } }

const b = await puppeteer.launch({ // 默认用本机 Edge：这三个脚本原来只读 env，没设变量时 puppeteer-core
// 直接抛 `An executablePath or channel must be specified` —— 整条 seg3 链在这里断掉。
  executablePath: process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--no-sandbox'] })
const page = await b.newPage()
const errs = []
page.on('pageerror', e => errs.push(e.message))
await page.setViewport({ width: 1280, height: 800 })
await page.goto('http://127.0.0.1:5174/Age-of-Discovery/', { waitUntil: 'networkidle2', timeout: 90000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'networkidle2', timeout: 90000 })
await sleep(1800)
await page.evaluate(() => {
  window.__gameStore.getState().initGame?.('navigator', 'voyage', 'spain')
  window.__gameStore.setState({ gamePhase: 'playing', currentEvent: null })
  window.__gameStore.getState().skipTutorial?.()
})
await sleep(600)
for (let i = 0; i < 10; i++) {
  if (!(await page.evaluate(() => !!window.__dialogueStore?.getState?.().scriptId))) break
  await page.evaluate(() => window.__dialogueStore?.getState?.().skip?.())
  await sleep(140)
}
await sleep(900)

const r = await page.evaluate(async () => {
  const ev = await import('/Age-of-Discovery/src/data/events.ts').catch(() => import('/src/data/events.ts'))
  const adj = await import('/Age-of-Discovery/src/utils/outcomeAdjust.ts').catch(() => import('/src/utils/outcomeAdjust.ts'))
  const GAME_BALANCE = (await import('/Age-of-Discovery/src/data/gameConfig.ts').catch(() => import('/src/data/gameConfig.ts'))).GAME_BALANCE
  const g = () => window.__gameStore.getState()
  const snap = () => ({ ...g().factionRep })

  /**
   * 一次完整的结算：屏上（shown）与账上（applyEventOutcome 之后的 state）各取一份。
   * 中间没有任何"再算一遍"的地方 —— 这正是要验的。
   */
  const settle = (event, choice, raw, day) => {
    const ctx = {
      stanceMagnitudeMul: 1, trait: null, hasQuartermaster: false,
      crewIds: g().crewRoster.map(m => m.id),
      eventType: event.type,
      choiceMiniGame: choice.miniGame,
    }
    const shown = adj.clampOutcomeToFleet(adj.adjustOutcome(raw, ctx), g().fleet, GAME_BALANCE.MORALE_MAX, g().factionRep)
    const before = snap()
    g().applyEventOutcome(shown)
    g().addEventLog({ event, choiceIndex: event.choices.indexOf(choice), outcome: shown, day })
    const after = snap()
    return { shown: { ...(shown.factionChange ?? {}) }, before, after }
  }

  const smuggle = ev.events.find(e => e.type === 'smuggle')
  const pirate = ev.events.find(e => e.type === 'pirate')

  const sc = smuggle.choices.find(c => (c.outcomes ?? []).some(o => o.goldChange > 0))
  const smuggleWin = settle(smuggle, sc, sc.outcomes.find(o => o.goldChange > 0), 10)

  const scLoss = smuggle.choices.find(c => (c.outcomes ?? []).some(o => o.goldChange < 0))
  const smuggleLoss = scLoss
    ? settle(smuggle, scLoss, scLoss.outcomes.find(o => o.goldChange < 0), 11)
    : null

  const pc = pirate.choices.find(c => c.miniGame === 'boarding')
  const pirateWin = settle(pirate, pc, pc.outcomes.find(o => o.goldChange > 0), 12)

  return { smuggleWin, smuggleLoss, pirateWin, stats: { ...g().stats } }
})

const d = (a, b) => b - a
/* ① 屏上：走私赚钱必须把「四方态度」写出来（原来整块不出现） */
check(r.smuggleWin.shown.brethren === 10,
  `走私赚到钱：结算屏上写 兄弟会 +10（实得 ${r.smuggleWin.shown.brethren}）`)
check(r.smuggleWin.shown.crown === -6,
  `走私赚到钱：结算屏上写 王室 -6（实得 ${r.smuggleWin.shown.crown}）`)
/* ② 账上：与屏上同一个数 */
check(d(r.smuggleWin.before.brethren, r.smuggleWin.after.brethren) === r.smuggleWin.shown.brethren,
  `兄弟会：屏上 ${r.smuggleWin.shown.brethren} === 账上 ${d(r.smuggleWin.before.brethren, r.smuggleWin.after.brethren)}`)
check(d(r.smuggleWin.before.crown, r.smuggleWin.after.crown) === r.smuggleWin.shown.crown,
  `王室：屏上 ${r.smuggleWin.shown.crown} === 账上 ${d(r.smuggleWin.before.crown, r.smuggleWin.after.crown)}`)

if (r.smuggleLoss) {
  check((r.smuggleLoss.shown.brethren ?? 0) === 0 && (r.smuggleLoss.shown.crown ?? 0) === 0,
    '走私赔钱：屏上不写派系变化')
  check(r.smuggleLoss.after.brethren === r.smuggleLoss.before.brethren
    && r.smuggleLoss.after.crown === r.smuggleLoss.before.crown,
    '走私赔钱：两边都不动（谁也不会把亏本算作入伙）')
}

check(r.pirateWin.shown.crown === 6, `击退海盗：结算屏上写 王室 +6（实得 ${r.pirateWin.shown.crown}）`)
check(r.pirateWin.shown.brethren === -8, `击退海盗：结算屏上写 兄弟会 -8（实得 ${r.pirateWin.shown.brethren}）`)
check(d(r.pirateWin.before.crown, r.pirateWin.after.crown) === r.pirateWin.shown.crown,
  `王室：屏上 ${r.pirateWin.shown.crown} === 账上 ${d(r.pirateWin.before.crown, r.pirateWin.after.crown)}`)
check(d(r.pirateWin.before.brethren, r.pirateWin.after.brethren) === r.pirateWin.shown.brethren,
  `兄弟会：屏上 ${r.pirateWin.shown.brethren} === 账上 ${d(r.pirateWin.before.brethren, r.pirateWin.after.brethren)}`)
check(r.stats.pirateWins === 1, `海盗胜场计数 +1（实际 ${r.stats.pirateWins}）`)
check(errs.length === 0, `全程运行时错误 0 条（实际 ${errs.length} 条）`)

await b.close()
console.log(`\n结论：${pass} 通过 / ${fail} 失败`)
process.exitCode = fail === 0 ? 0 : 1
