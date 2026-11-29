/*
 * 触屏命中尺寸（390 宽）：**< 32px 判红，32~40 只报警**。
 *
 * 【为什么是 32 而不是 44】iOS HIG 给的是 44、Android 48，本作是密集布局的桌面式界面，
 * 全量抬到 44 会改变视觉（相邻按钮还会互相抢命中区，比现在更糟）。
 * 但**小于 32** 已经不是风格问题：手指落在上面必然误触。这条守住这个硬底线，
 * 并把 32~40 的现状打成一行统计，方便以后专门做一轮触控尺寸。
 *
 * 判据只认"真的可点、且在视口内"的元素：Leaflet 的离屏 pane、装饰性 marker（已
 * keyboard=false 的那些）都不算 —— 否则满屏都是噪声。
 */
let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const HARD = 32
const SOFT = 40
/*
 * 【白名单：两枚"整行宽"的行内链接】
 * 「航路 · 下一站」与「看航路」在 390 上受**一行硬约束**（extra 一行就顶掉海面视野，
 * `arrival-receipt` / `next-port-hint` 都钉着 46px 上限）。它们纵向只有 ~24px，
 * 但**横向铺满整张卡片**（259px / 68px），纵向点偏了仍然落在卡片上，
 * 不会误触别的控件 —— 风险与"27×27 的独立按钮"不同量级。
 * 这是**明确接受的例外**，不是漏改：写在这里，改一次就要重新讨论这条约束。
 */
const ALLOW = ['next-port-locate', 'next-port-detail']

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
await page.waitForFunction(() => !!window.__gameStore, { timeout: 30000 })
await page.evaluate(() => {
  window.__gameStore.setState({ gamePhase: 'playing', tutorialStep: -1, showHelp: false, activePanel: null, dialogueSeen: ['opening_pilot'] })
  const d = window.__dialogueStore
  for (let k = 0; k < 30 && d?.getState?.().scriptId; k++) d.getState().skip()
})
await new Promise(r => setTimeout(r, 800))

const scan = () => page.evaluate(({ HARD, SOFT, ALLOW }) => {
  const out = { hard: [], soft: 0, total: 0 }
  for (const el of document.querySelectorAll('button, a, [role="button"]')) {
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue
    const r = el.getBoundingClientRect()
    if (r.width === 0 || r.height === 0) continue
    if (r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth || r.top >= innerHeight) continue
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') continue
    if (el.closest('[aria-hidden="true"]')) continue
    if (ALLOW.some(id => el.getAttribute('data-testid') === id)) continue
    out.total++
    const m = Math.min(r.width, r.height)
    if (m < HARD) out.hard.push({ w: Math.round(r.width), h: Math.round(r.height), label: (el.innerText || el.getAttribute('aria-label') || el.title || '').replace(/\s+/g, ' ').trim().slice(0, 16), x: Math.round(r.x), y: Math.round(r.y) })
    else if (m < SOFT) out.soft++
  }
  return out
}, { HARD, SOFT, ALLOW })

let pass = 0, fail = 0
const check = (ok, msg) => { if (ok) { pass++; console.log('  ✓', msg) } else { fail++; console.log('  ✗ FAIL:', msg) } }

const report = async (where) => {
  const r = await scan()
  const ok = r.hard.length === 0
  check(ok, `${where}：${r.total} 个可点元素都 ≥${HARD}px（32~${SOFT}px 的 ${r.soft} 个）`
    + (ok ? '' : `；过小：${r.hard.slice(0, 4).map(b => `${b.w}×${b.h}「${b.label}」`).join('、')}`))
}

await report('海图')
for (const [mode, name] of [['port', '港口'], ['trade', '贸易'], ['shipyard', '造船'], ['fleet', '舰队']]) {
  await page.evaluate((m) => window.__gameStore.getState().setActivePanel(m), mode)
  await new Promise(r => setTimeout(r, 500))
  await report(name)
  await page.evaluate(() => window.__gameStore.getState().setActivePanel(null))
  await new Promise(r => setTimeout(r, 250))
}
for (const tab of ['task', 'journal', 'atlas', 'achievement', 'rival']) {
  await page.evaluate((t) => window.__mapStore.getState().openLogbook(t), tab)
  await new Promise(r => setTimeout(r, 500))
  await report(`册子·${tab}`)
  await page.evaluate(() => window.__mapStore.getState().closeRecords())
  await new Promise(r => setTimeout(r, 200))
}
await page.evaluate(() => window.__mapStore.setState({ viewMode: 'harbor' }))
await new Promise(r => setTimeout(r, 1100))
await report('岸上')

console.log(`\n最终结果：${pass} 通过 / ${fail} 失败`)
await browser.close()
if (fail > 0) process.exit(1)
