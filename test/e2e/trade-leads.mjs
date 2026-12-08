// 贸易面板两张比价表：屏上每一格数字，都要能对上同一个价格函数
//
// 跑法：先起 dev server，再 `node test/e2e/trade-leads.mjs`
//   GAME_URL=...  EDGE_PATH=...  SHOTS_DIR=...  可覆盖默认路径
//
// 【守的是什么】
// 卖页在 1440×900 下曾经空着 459px（空舱）／344px（有货），整页只剩一句
// 「货舱空空如也」。补了两张表之后，风险从"空"变成"算错"：
//   · `trade-leads`  「卖到哪最赚」——本页这批货，全图谁出价最高
//   · `trade-imports`「这一港缺什么」——空舱时，本地肯收的货去哪儿买最便宜
// 两张表都印着"每件 +N / 每天 +P / 约 N 天"，玩家会照着它决定跑哪一趟。
// 所以每一条判据都落在**同一个价格函数**上（`selectBuyPrice` /
// `selectSellPrice`，就是结算用的那一个），而不是"看起来对"。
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

const PORT = 1          // 哈瓦那：本地出产 1 件、收购 3 件，两张表都不会空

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

console.log('\n===== 卖页空舱：这一港缺什么 =====')
await clickTab('出售')

const imp = await readRows('trade-imports')
check(!!imp, '空舱卖页出现了「这一港缺什么」表')
if (imp) {
  check(imp.rows.length > 0 && imp.rows.length <= 5, `行数在 1~5 之间（实得 ${imp.rows.length}）`)
  check(imp.rows.every(r => r.portId !== PORT), '每一行的买入港都不是本港（不会推荐"就地进货"）')
  check(imp.rows.every(r => r.gain > 0), '每一行都是正的差价')
  check(new Set(imp.rows.map(r => r.name)).size === imp.rows.length, '同一件货只出现一次')

  const t = await truth(PORT, imp.rows.map(r => ({ goodId: Number(r.testid.replace('import-lead-', '')), portId: r.portId })))
  check(t.every(x => x.sellHereHintThere != null && x.buyThere != null), '每一行的两个价都算得出来（不是 null）')
  check(t.every((x, i) => x.sellHereHintThere - x.buyThere === imp.rows[i].gain),
    '每行 data-gain === 本港收价（带起运港 hint）− 买入港买价')
  check(t.every((x, i) => imp.rows[i].shownGain === imp.rows[i].gain),
    '屏上印出的「每件 +N」= data-gain（属性与字没有分叉）')
  /*
   * 「每件 ÷ 天数 ≈ 每天」——玩家会自己拿这两个数相除，屏上三格必须自洽。
   * 允许 1 的误差：每天是 Math.round 过的。
   */
  check(imp.rows.every(r =>
    Math.abs(Math.round(r.gain / Math.max(1, r.days)) - r.perDay) <= 1 &&
    r.shownPerDay === r.perDay && r.shownDays === r.days),
  '三格数字自洽：每件 ÷ 约 N 天 ≈ 每天 +P（且字=属性）')
  check(imp.rows.every((r, i) => i === 0 || imp.rows[i - 1].perDay >= r.perDay),
    `行序按「每天 +」降序（实得 ${imp.rows.map(r => r.perDay).join(' / ')}）`)
}

console.log('\n===== 有货的卖页：卖到哪最赚 =====')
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
check(!!sale, '有货的卖页出现了「卖到哪最赚」表')
check(await page.evaluate(() => !document.querySelector('[data-testid="trade-imports"]')),
  '有货时「这一港缺什么」不出现（两张表互斥，不叠着抢同一个位置）')
if (sale) {
  check(sale.rows.every(r => r.portId !== PORT), '没有一行指向本港（自己卖给自己没有意义）')
  check(sale.rows.every(r => r.gain > 0), '每一行都是正的差价')

  const t = await truth(PORT, sale.rows.map(r => ({ goodId: Number(r.testid.replace('sale-lead-', '')), portId: r.portId })))
  check(t.every((x, i) => x.sellThereHintHere - x.sellHere === sale.rows[i].gain),
    '每行 data-gain === 那座港的卖出价 − 本港卖价（卖页口径，不是买入价）')
  check(t.every((x, i) => sale.rows[i].shownGain === sale.rows[i].gain),
    '屏上印出的「每件 +N」= data-gain')
  check(sale.rows.every(r =>
    Math.abs(Math.round(r.gain / Math.max(1, r.days)) - r.perDay) <= 1 &&
    r.shownPerDay === r.perDay && r.shownDays === r.days),
  '三格数字自洽：每件 ÷ 约 N 天 ≈ 每天 +P')
  check(sale.rows.every((r, i) => i === 0 || sale.rows[i - 1].perDay >= r.perDay),
    `行序按「每天 +」降序（实得 ${sale.rows.map(r => r.perDay).join(' / ')}）`)

  /*
   * 【排序不能按差价】差价最大的那行走在最前面 = 骗人（见文件头）。
   * 判据只在"两种排法真的不同"的那一局里成立 —— 否则它是恒真的假判据。
   */
  const byGain = [...sale.rows].sort((a, b) => b.gain - a.gain)
  const splitOrder = byGain[0].testid !== sale.rows[0].testid
  check(!splitOrder || byGain[0].gain > sale.rows[0].gain,
    `两种排法不一致时，排第一的仍是"每天最多"那行（差价第一 +${byGain[0].gain} / 每天 +${byGain[0].perDay}）`)
  console.log(`  · 这一局两种排法${splitOrder ? '不同（判据有区分力）' : '相同（此判据本局无区分力）'}`)
}

console.log('\n===== 买页：差价最大 ≠ 每天最多（这一局排序判据才有区分力） =====')
/*
 * 上一段那局货太少，"按差价排"和"按每天排"恰好得到同一个顺序 —— 那条判据
 * 就退化成恒真。这一段专门换到一个货多的港（6 号），让两种排法真的分叉：
 * 实测这里差价最大的是「火炮 +149 约 25 天」，而该先跑的是「丝绸 +77 约 1 天」。
 * 第一组判据若红，说明这个 fixture 不再分叉（换港口/货品），不是实现坏了。
 */
await page.evaluate(() => {
  const st = window.__gameStore.getState()
  window.__gameStore.setState({ fleet: { ...st.fleet, currentPortId: 6, gold: 5000, cargo: [] } })
})
await sleep(700)
await clickTab('购买')
const buy = await readRows('trade-leads')
check(!!buy && buy.rows.length >= 3, `6 号港买页有比价表（${buy ? buy.rows.length : 0} 行）`)
if (buy && buy.rows.length >= 3) {
  const byGain = [...buy.rows].sort((a, b) => b.gain - a.gain)
  const split = byGain[0].testid !== buy.rows[0].testid
  check(split, `【区分力】这一局"差价最大"那行不是第一行（差价第一 +${byGain[0].gain}/${byGain[0].perDay} 天·每天，第一行 +${buy.rows[0].gain}/${buy.rows[0].perDay}）`)
  check(buy.rows.every((r, i) => i === 0 || buy.rows[i - 1].perDay >= r.perDay),
    `买页行序同样按「每天 +」降序（实得 ${buy.rows.map(r => r.perDay).join(' / ')}）`)
  check(buy.rows[0].perDay >= byGain[0].perDay,
    `第一行的"每天 +"不低于差价那一行（${buy.rows[0].perDay} ≥ ${byGain[0].perDay}）`)

  const t = await truth(6, buy.rows.map(r => ({ goodId: Number(r.testid.replace('sale-lead-', '')), portId: r.portId })))
  check(t.every((x, i) => x.sellThereHintHere - x.buyHere === buy.rows[i].gain),
    '买页每一行的 +N 也等于"那座港卖价 − 本港单价"（与买入表同一列数字）')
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
