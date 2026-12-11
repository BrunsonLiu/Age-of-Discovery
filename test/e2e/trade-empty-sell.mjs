// 卖页空舱：不许留一个「只有列名、没有行」的表头
//
// 跑法：先起 dev server(5174)，再 `node test/e2e/trade-empty-sell.mjs`
//
// 【这条判据守的是什么】
// 卖页在货舱为空时只有一句空态话（"货舱空空如也 —— 先回到「购买」进一批货"），
// 但表头「货物 / 持有 / 单价（金）/ 卖出」一直还在，底下一行数据都没有。
// 实测 1440×900：表头 h-9 = 36px、空态 py-10、整个账本框 96px，
// 框下面还有 460px 面板底色 —— 玩家看到的是"一个只有列名的空表"占着半屏黑，
// 读起来像表格没渲染出来，而不是"这页今天没东西可卖"。
//
// 判据两侧都要有：
//   · 空舱 + 卖页  → 「持有 / 卖出 / 单价（金）」**一个都不能在 DOM 里**
//   · 有货 + 卖页  → 四个列名**必须都在**（否则删过头了，把正常的表头也删了）
// 只测空态那一侧是恒真的假判据：把表头整个删掉也能过。
//
// 【为什么用 textContent 而不是 querySelector】
// 表头没有 testid，列名就是它唯一的标识；而列名是**两个字**（持有、卖出），
// 用 textContent 找不会误伤行里的「全卖可得 N 金」这类句子。
// 「单价（金）」是全角括号，直接按字符串比。

let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const W = Number(process.env.W ?? 1440)
const sleep = ms => new Promise(r => setTimeout(r, ms))

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
await page.setViewport({ width: W, height: 900 })
const errors = []
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message))
page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text().slice(0, 160)) })

let pass = 0, fail = 0
const check = (ok, msg) => { if (ok) { pass++; console.log('  ✓', msg) } else { fail++; console.log('  ✗ FAIL:', msg) } }
const until = async (fn, ms = 15000) => { try { await page.waitForFunction(fn, { timeout: ms }); return true } catch { return false } }

await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'networkidle2', timeout: 60000 })
await until(() => !!window.__gameStore)
await page.evaluate(() => window.__gameStore.setState({
  gamePhase: 'playing', tutorialStep: -1, showHelp: false,
  dialogueSeen: ['opening_pilot'], activePanel: null, logbook: [],
}))
await until(() => !document.body.innerText.includes('选择你的船长天赋'))
await until(() => !!document.querySelector('.leaflet-overlay-pane path'), 20000)
await sleep(1200)

/* 停在哈瓦那、开贸易页 */
await page.evaluate(async () => {
  const { ports } = await import('/Age-of-Discovery/src/data/ports.ts')
  const p = ports.find(x => x.id === 1)
  window.__gameStore.getState().arriveAtPort(p.id)
  window.__gameStore.setState({ shipPosition: [p.latitude, p.longitude], activePanel: 'trade', fleet: { ...window.__gameStore.getState().fleet, cargo: [] } })
})
await until(() => !!document.querySelector('[data-testid="trade-panel"]'))
await sleep(700)

const toSell = async () => {
  await page.evaluate(() => [...document.querySelectorAll('button')].find(x => (x.textContent ?? '').trim() === '出售')?.click())
  await sleep(500)
}
const headerTexts = () => page.evaluate(() => {
  const box = document.querySelector('[data-testid="trade-panel"]')
  const names = ['货物', '持有', '单价（金）', '卖出']
  // 只认"渲染出来且看得见"的：display:none 的 sm:grid 在 320 上不该算
  return names.filter(n => [...box.querySelectorAll('span,div')].some(el =>
    (el.textContent ?? '').trim() === n && el.getBoundingClientRect().height > 0 && el.children.length === 0))
})

console.log(`\n=== ${W}px · 空舱 ===`)
await toSell()
const emptyHdr = await headerTexts()
check(!emptyHdr.includes('持有'), '空舱卖页没有「持有」列名')
check(!emptyHdr.includes('卖出'), '空舱卖页没有「卖出」列名')
check(!emptyHdr.includes('单价（金）'), '空舱卖页没有「单价（金）」列名')
const emptyMsg = await page.evaluate(() => document.body.innerText.includes('货舱空空如也'))
check(emptyMsg, '空舱卖页仍然给出那句空态话')

/* 给两件货，回到卖页：表头必须完整回来 */
console.log(`\n=== ${W}px · 有货 ===`)
await page.evaluate(() => {
  const s = window.__gameStore.getState()
  window.__gameStore.setState({ fleet: { ...s.fleet, cargo: [{ goodId: 1, quantity: 2, fromPortId: 1 }] } })
})
await sleep(600)
const fullHdr = await headerTexts()
for (const n of ['货物', '持有', '单价（金）', '卖出']) check(fullHdr.includes(n), `有货卖页有「${n}」列名`)

check(errors.length === 0, `没有页面报错${errors.length ? '：' + errors[0] : ''}`)

console.log(`\n${fail === 0 ? 'PASS' : 'FAIL'} — ${pass} 过 / ${fail} 败`)
await browser.close()
process.exit(fail === 0 ? 0 : 1)
