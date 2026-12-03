/**
 * 阵营好感的两个来源：击退海盗 / 走私赚钱。
 *
 * 【为什么要端到端】帮助页写着「同一个行为，两副面孔：击退海盗，王室赏识你、
 * 兄弟会记恨你；走私赚钱，兄弟会引为知己、王室贴出通缉」。
 * 前半句一直在结算；后半句**从来没实现过** —— 走私事件的结局只有 fameChange，
 * 一条 factionChange 都没有，而 BRETHREN_SMUGGLE / CROWN_SMUGGLE 两个常量
 * 定义了没人读。2026-12-01 把规则收进 `utils/eventEngine.factionShiftForOutcome`。
 *
 * 单测能验纯函数与接线；这里验的是"真的写进了 state"——
 * 这个项目反复吃过"纯函数写好了、没人调"的亏。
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
  const mod = await import('/Age-of-Discovery/src/data/events.ts').catch(() => import('/src/data/events.ts'))
  const smuggle = mod.events.find(e => e.type === 'smuggle')
  const pirate = mod.events.find(e => e.type === 'pirate')
  const g = () => window.__gameStore.getState()
  const snap = () => ({ ...g().factionRep })

  const before = snap()
  // 走私：取第一条赚钱的结局
  const sc = smuggle.choices.find(c => (c.outcomes ?? []).some(o => o.goldChange > 0))
  const so = sc.outcomes.find(o => o.goldChange > 0)
  g().addEventLog({ event: smuggle, choiceIndex: smuggle.choices.indexOf(sc), outcome: so, day: 10 })
  const afterSmuggle = snap()

  // 走私：赔钱的那一条（同一事件里找 gold < 0 的）
  const scLoss = smuggle.choices.find(c => (c.outcomes ?? []).some(o => o.goldChange < 0))
  if (scLoss) {
    const lo = scLoss.outcomes.find(o => o.goldChange < 0)
    g().addEventLog({ event: smuggle, choiceIndex: smuggle.choices.indexOf(scLoss), outcome: lo, day: 11 })
  }
  const afterSmuggleLoss = snap()

  // 海盗：迎战 + 缴获
  const pc = pirate.choices.find(c => c.miniGame === 'boarding')
  const po = pc.outcomes.find(o => o.goldChange > 0)
  g().addEventLog({ event: pirate, choiceIndex: pirate.choices.indexOf(pc), outcome: po, day: 12 })
  const afterPirate = snap()

  return { before, afterSmuggle, afterSmuggleLoss, afterPirate, stats: { ...g().stats } }
})

const d = (a, b) => b - a
check(d(r.before.brethren, r.afterSmuggle.brethren) === 10,
  `走私赚到钱：兄弟会 +10（${r.before.brethren} → ${r.afterSmuggle.brethren}）`)
check(d(r.before.crown, r.afterSmuggle.crown) === -6,
  `走私赚到钱：王室 -6（${r.before.crown} → ${r.afterSmuggle.crown}）`)
check(r.afterSmuggleLoss.brethren === r.afterSmuggle.brethren && r.afterSmuggleLoss.crown === r.afterSmuggle.crown,
  '走私赔钱：两边都不动（谁也不会把亏本算作入伙）')
check(d(r.afterSmuggle.crown, r.afterPirate.crown) === 6,
  `击退海盗：王室 +6（${r.afterSmuggle.crown} → ${r.afterPirate.crown}）`)
check(d(r.afterSmuggle.brethren, r.afterPirate.brethren) === -8,
  `击退海盗：兄弟会 -8（${r.afterSmuggle.brethren} → ${r.afterPirate.brethren}）`)
check(r.stats.pirateWins === 1, `海盗胜场计数 +1（实际 ${r.stats.pirateWins}）`)
check(errs.length === 0, `全程运行时错误 0 条（实际 ${errs.length} 条）`)

await b.close()
console.log(`\n结论：${pass} 通过 / ${fail} 失败`)
process.exitCode = fail === 0 ? 0 : 1
