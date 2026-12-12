// 贸易面板两张比价表：屏上每一格数字，都要能对上同一个价格函数
//
// 跑法：先起 dev server，再 `node test/e2e/trade-leads.mjs`
//   GAME_URL=...  EDGE_PATH=...  SHOTS_DIR=...  可覆盖默认路径
//
// 【守的是什么】
// `trade-leads`「卖到哪最赚」是贸易面板底部**唯一**一张比价表，只在
// "卖页 + 舱里有货"时出现。它印着"每件 +N / 每天 +P / 约 N 天"，
// 玩家会照着它决定跑哪一趟 —— 所以每条判据都落在**同一个价格函数**上
// （`window.__prices.sell`，就是结算用的那一个），而不是"看起来对"。
//
// 【宁缺毋滥：多余的那张已经删了，这条也要守住】
// 上一版为了填满底部空白，在买页也放了一张（"这一港的货运到哪最值"）、
// 在空舱卖页又放了一张（「这一港缺什么」）。前者是把掮客卡 + 单价绿红 +
// "最多能买 N 件"这三处已经说过的话再说五遍；后者和面板顶部那三枚
// 「收购 丝绸 火炮 火枪」芯片是同一件事，还长在了错误的页签上。
// 两张都删。判据：「这张表只在卖页且有货时出现」，买页/空舱一律不许有。
//
// 【为什么行序也要判】
// 第一版按"绝对差价"排，实测第一行是「丝绸 本港 89 → 哈瓦那 361 每件 +272
// 约 17 天」，而掮客推的是「丝绸 → 加的斯 +77 约 1 天」—— 77 金/天 对
// 16 金/天。排序在骗人时，每一格数字都是对的，只有顺序错。这条只能靠
// 「读 data-per-day 比大小」抓出来。
//
// 【价格函数必须从页面上拿，不许再 import store】
// 2026-12-07 已实测（本轮又踩了一次）：页面里 `import` 那个 store 模块
// （src/store 目录下的 useGameStore.ts）拿到的是**第二份模块实例**，
// 模块体里那行 `window.__gameStore = useGameStore` 会把钩子换成孤儿
// store —— 之后脚本所有 setState 都写进空气，页面不报错，数字却再也不动
// （这一轮塞了 3 件货，「货舱」一直是 0/40，比价表也就"没出现"）。
// 所以一律用 `window.__prices.buy / .sell`（dev 构建里专为 e2e 挂的）。
//
// 【能测什么、不能测什么】
// 能测：行数、每格数字的来源、行序、"每件÷天数≈每天"自洽、两张表互斥出现。
// 不能测：这张表好不好看。也不能测"买 40 件会不会把买入价推高"——
// 那是单笔结算的口径（面板价=入账价）由 `trade-quote.mjs` 守。

let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const sleep = ms => new Promise(r => setTimeout(r, ms))

const PORT = 1          // 哈瓦那：本地出产 1 件、收购 3 件
const PORT6 = 6         // 货最多的一港，用来让"按差价排"和"按每天排"真的分叉

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message))
page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text().slice(0, 160)) })

let pass = 0, fail = 0
const check = (ok, msg) => {
  if (ok) { pass++; console.log('  ✓', msg) }
  else { fail++; console.log('  ✗ FAIL:', msg) }
}

await page.setViewport({ width: 1440, height: 900 })
await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 90000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'networkidle2', timeout: 90000 })
await page.waitForFunction(() => !!(window.__gameStore && window.__prices), { timeout: 30000 })

// 直接进地图：停在 PORT、钱够、货舱空
await page.evaluate(async (portId) => {
  const { DIALOGUE_SCRIPTS } = await import('/Age-of-Discovery/src/utils/dialogue.ts')
  window.__gameStore.setState({
    dialogueSeen: DIALOGUE_SCRIPTS.map(x => x.id),
    gamePhase: 'playing', gameMode: 'captain', tutorialStep: -1,
    showHelp: false, currentEvent: null, activePanel: null,
  })
  for (let i = 0; i < 20 && window.__dialogueStore?.getState?.().scriptId; i++) window.__dialogueStore.getState().skip()
  const s = window.__gameStore.getState()
  window.__gameStore.setState({
    fleet: { ...s.fleet, isSailing: false, currentPortId: portId, gold: 5000, cargo: [], day: 12 },
  })
}, PORT)
await sleep(600)
await page.evaluate(() => window.__gameStore.getState().setActivePanel('trade'))
await page.waitForFunction(() => !!document.querySelector('[data-testid="trade-panel"]'), { timeout: 8000 })
await sleep(900)

const clickTab = async (label) => {
  await page.evaluate((t) => {
    const el = [...document.querySelectorAll('[role=dialog] button, button')]
      .find(b => b.textContent.trim() === t && b.offsetParent !== null)
    el?.click()
  }, label)
  await sleep(500)
}

/** 把一张表的每一行连"屏上印的字"一起读出来 */
const readRows = (scope) => page.evaluate((sc) => {
  const host = document.querySelector(`[data-testid="${sc}"]`)
  if (!host) return null
  const rows = [...host.querySelectorAll('li')].map((li) => {
    const txt = (li.innerText || '').replace(/\s+/g, ' ').trim()
    const num = (re) => { const m = txt.match(re); return m ? Number(m[1]) : null }
    return {
      testid: li.getAttribute('data-testid'),
      portId: Number(li.getAttribute('data-port-id')),
      gain: Number(li.getAttribute('data-gain')),
      perDay: Number(li.getAttribute('data-per-day')),
      days: Number(li.getAttribute('data-days')),
      // 屏上真的印出来的三个数（不是属性）
      shownGain: num(/每件 \+(\d+)/),
      shownPerDay: num(/每天 \+(\d+)/),
      shownDays: num(/约 (\d+) 天/),
      name: txt.split(' ')[0],
    }
  })
  return { rows }
}, scope)

/** 用与结算同一个函数，把"这一行该是多少"独立算一遍（四种调用形态都给） */
const truth = (portId, pairs) => page.evaluate(({ here, items }) => {
  const { buy, sell } = window.__prices
  const st = window.__gameStore.getState()
  return items.map(({ goodId, portId: p }) => ({
    goodId,
    buyHere: buy(st, here, goodId),                  // 本港买价
    sellHere: sell(st, here, goodId),                // 本港卖价（不带 hint）
    buyThere: buy(st, p, goodId),                    // 那座港买价
    sellThereHintHere: sell(st, p, goodId, here),    // 卖到那边：这批货在本港买的
    sellHereHintThere: sell(st, here, goodId, p),    // 拉到本港卖：这批货在那边买的
  }))
}, { here: portId, items: pairs })

check(await page.evaluate(() => !!(window.__prices && window.__prices.buy)),
  '价格函数来自页面钩子 __prices（不 import store，避免孤儿实例）')

console.log('\n===== 卖页有货：卖到哪更划算 =====')
await page.evaluate((portId) => {
  const st = window.__gameStore.getState()
  const cargo = [1, 2, 3].map(g => ({ goodId: g, quantity: 6, fromPortId: portId }))
  window.__gameStore.setState({ fleet: { ...st.fleet, gold: 5000, cargo } })
}, PORT)
await sleep(700)
await clickTab('购买')
await clickTab('出售')

check(await page.evaluate(() => window.__gameStore.getState().fleet.cargo.length === 3),
  '货舱里那 3 件还在（确认脚本写的是真 store，不是孤儿实例）')

const sale = await readRows('trade-leads')
check(!!sale, '有货的卖页出现了「卖到哪更划算」表')
if (sale) {
  check(sale.rows.every(r => r.portId !== PORT), '没有一行指向本港（自己卖给自己没有意义）')
  check(sale.rows.every(r => r.gain > 0), '每一行都是正的差价')
  check(new Set(sale.rows.map(r => r.name)).size === sale.rows.length, '同一件货只出现一次')

  const t = await truth(PORT, sale.rows.map(r => ({ goodId: Number(r.testid.replace('sale-lead-', '')), portId: r.portId })))
  check(t.every((x, i) => x.sellThereHintHere - x.sellHere === sale.rows[i].gain),
    '每行 data-gain === 那座港的卖出价（带起运港 hint）− 本港卖价')
  check(t.every((x, i) => sale.rows[i].shownGain === sale.rows[i].gain),
    '屏上印出的「每件 +N」= data-gain')
  check(sale.rows.every(r =>
    Math.abs(Math.round(r.gain / Math.max(1, r.days)) - r.perDay) <= 1 &&
    r.shownPerDay === r.perDay && r.shownDays === r.days),
  '三格数字自洽：每件 ÷ 约 N 天 ≈ 每天 +P（且字=属性）')
  check(sale.rows.every((r, i) => i === 0 || sale.rows[i - 1].perDay >= r.perDay),
    `行序按「每天 +」降序（实得 ${sale.rows.map(r => r.perDay).join(' / ')}）`)
}

console.log('\n===== 宁缺毋滥：买页与空舱卖页都不许有这张表 =====')
await clickTab('购买')
check(await page.evaluate(() => !document.querySelector('[data-testid="trade-leads"]')),
  '买页没有这张表（"买什么"已由掮客卡 + 单价绿红 + 最多能买 N 件回答完，不再复述五遍）')
check(await page.evaluate(() => document.querySelectorAll('[data-testid^="sale-lead-"]').length === 0),
  '买页一行都没有（不是靠 CSS 藏起来）')

await page.evaluate(() => {
  const st = window.__gameStore.getState()
  window.__gameStore.setState({ fleet: { ...st.fleet, cargo: [] } })
})
await sleep(600)
await clickTab('出售')
check(await page.evaluate(() => !document.querySelector('[data-testid="trade-leads"]')),
  '空舱卖页没有这张表（没货可卖时，该做的是切到"购买"，不是一个空壳表头）')
check(await page.evaluate(() => !document.querySelector('[data-testid="trade-imports"]')),
  '空舱卖页也没有「这一港缺什么」（那是把顶部"收购"芯片换个位置再说一遍；已删）')
check(await page.evaluate(() => /货舱空空如也/.test(document.querySelector('[data-testid="trade-panel"]').innerText)),
  '空舱卖页就一句话 —— 页面短就短，不拿表格凑')

console.log('\n===== 排序判据的区分力：差价最大 ≠ 每天最多 =====')
/*
 * 上一段那 3 件货太少，"按差价排"和"按每天排"恰好得到同一个顺序 —— 那条判据
 * 就退化成恒真。这一段换到货多的 6 号港，让两种排法真的分叉：
 * 实测这里差价最大的是「火炮 +149 约 25 天」，而该先跑的是「丝绸 +77 约 1 天」。
 * 第一组判据若红，说明这个 fixture 不再分叉（换港口/货品），不是实现坏了。
 */
await page.evaluate((portId) => {
  const st = window.__gameStore.getState()
  const cargo = [1, 2, 3, 4, 5, 6].map(g => ({ goodId: g, quantity: 8, fromPortId: portId }))
  window.__gameStore.setState({ fleet: { ...st.fleet, currentPortId: portId, gold: 5000, cargo } })
}, PORT6)
await sleep(900)
await clickTab('购买')
await clickTab('出售')
const split = await readRows('trade-leads')
check(!!split && split.rows.length >= 3, `6 号港卖页有比价表（${split ? split.rows.length : 0} 行）`)
if (split && split.rows.length >= 3) {
  const byGain = [...split.rows].sort((a, b) => b.gain - a.gain)
  check(byGain[0].testid !== split.rows[0].testid,
    `【区分力】这一局"差价最大"那行不是第一行（差价第一 +${byGain[0].gain} / 每天 +${byGain[0].perDay}；第一行 +${split.rows[0].gain} / 每天 +${split.rows[0].perDay}）`)
  check(split.rows.every((r, i) => i === 0 || split.rows[i - 1].perDay >= r.perDay),
    `行序仍按「每天 +」降序（实得 ${split.rows.map(r => r.perDay).join(' / ')}）`)
  check(split.rows[0].perDay >= byGain[0].perDay,
    `第一行的"每天 +"不低于差价那一行（${split.rows[0].perDay} ≥ ${byGain[0].perDay}）`)

  const t = await truth(PORT6, split.rows.map(r => ({ goodId: Number(r.testid.replace('sale-lead-', '')), portId: r.portId })))
  check(t.every((x, i) => x.sellThereHintHere - x.sellHere === split.rows[i].gain),
    '6 号港每一行的 +N 也是"那座港卖价 − 本港卖价"')
}

console.log('\n===== 390 手机：两张表都得活着 =====')
await page.setViewport({ width: 390, height: 844 })
await sleep(800)
const mob = await page.evaluate(() => {
  const host = document.querySelector('[data-testid="trade-panel"]')
  const sc = host.querySelector('.scroll-parchment') || host.querySelector('.overflow-y-auto')
  const block = document.querySelector('[data-testid="trade-leads"]')
  const rows = [...document.querySelectorAll('[data-testid^="sale-lead-"]')]
  const r0 = rows[0]?.getBoundingClientRect()
  return {
    blockExists: !!block,
    n: rows.length,
    // 横向溢出：行有没有把正文撑宽（truncate 允许，撑破容器不许）
    overflowX: sc.scrollWidth - sc.clientWidth,
    firstRowH: r0 ? Math.round(r0.height) : 0,
    firstRowW: r0 ? Math.round(r0.width) : 0,
  }
})
check(mob.blockExists && mob.n > 0, `390 上比价表仍在（不是被 hidden 掉；${mob.n} 行）`)
check(mob.overflowX <= 1, `390 上正文没有横向溢出（实得 ${mob.overflowX}px）`)
check(mob.firstRowH > 0 && mob.firstRowH <= 80, `390 上一行最多折到两行高（实得 ${mob.firstRowH}px）`)
check(mob.firstRowW > 300, `390 上一行吃满可用宽（实得 ${mob.firstRowW}px）`)

const realErrors = errors.filter(e => !/favicon|Download the React DevTools/i.test(e))
check(realErrors.length === 0, `控制台无报错（${realErrors.slice(0, 3).join(' | ') || '0 条'}）`)

await page.screenshot({ path: '.workbuddy/shots/trade-leads-mobile.png' })
await browser.close()

console.log(`\n通过 ${pass} · 失败 ${fail}`)
if (fail > 0) process.exit(1)
