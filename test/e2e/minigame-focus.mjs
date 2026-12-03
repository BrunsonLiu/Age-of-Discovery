/**
 * 小游戏模态：焦点、Tab 循环、失败回执。
 *
 * 【为什么要这一套】小游戏是第五个整屏模态（z=200 压过一切），也是**唯一**
 * 纯键盘玩法的一个。它有两处只有真跑起来才看得见的毛病（2026-12-01 修）：
 *   ① 焦点没跟进来、Tab 会一路漏到被盖住的事件卡/海图上（连按 10 次漏 10 次）；
 *   ② 收帆与拦跳板的"失败提示"条件是 `else if (s.cooldown <= 0)`，而
 *      tryReef / pushPlank 在调用里就把 cooldown 设上了 —— 那个分支恒为假，
 *      玩家收早了、推空了，界面一个字都不说。
 */
let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const sleep = ms => new Promise(r => setTimeout(r, ms))
const SHOTS = process.env.SHOTS_DIR || '.workbuddy/shots'
let pass = 0, fail = 0
const check = (ok, label) => {
  if (ok) { pass++; console.log(`  ✓ ${label}`) } else { fail++; console.log(`  ✗ ${label}`) }
}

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
await sleep(400)
for (let i = 0; i < 10; i++) {
  if (!(await page.evaluate(() => !!window.__dialogueStore?.getState?.().scriptId))) break
  await page.evaluate(() => window.__dialogueStore?.getState?.().skip?.())
  await sleep(140)
}
await sleep(1300)

// 把带 storm 小游戏的事件塞进去（收帆是纯键盘玩法，最能说明问题）
await page.evaluate(async () => {
  const mod = await import('/Age-of-Discovery/src/data/events.ts').catch(() => import('/src/data/events.ts'))
  const ev = mod.events.find(e => e.choices.some(c => c.miniGame === 'storm'))
  window.__gameStore.setState({ gamePhase: 'event', currentEvent: ev })
})
await sleep(900)
const box = await page.evaluate(() => {
  const el = [...document.querySelectorAll('button')].find(b => /收帆|抢风|帆/.test(b.textContent || ''))
  if (!el) return null
  const r = el.getBoundingClientRect()
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
})
check(!!box, '事件卡上找到带小游戏的选项')
if (box) await page.mouse.click(box.x, box.y)
await sleep(1000)
await page.evaluate(() => document.querySelector('[data-testid="minigame-start"]')?.click())
await sleep(900)

// ---- ① 焦点与语义 ----
const s1 = await page.evaluate(() => {
  const panel = document.querySelector('[data-testid="minigame-panel"]')
  const root = panel?.closest('[role="dialog"]')
  const ae = document.activeElement
  return {
    hasPanel: !!panel,
    role: root?.getAttribute('role'),
    ariaModal: root?.getAttribute('aria-modal'),
    focusInside: !!root && (root === ae || root.contains(ae)),
    activeTag: ae?.tagName,
  }
})
check(s1.hasPanel, '小游戏面板挂出来了')
check(s1.role === 'dialog', `小游戏声明 role="dialog"（实际 ${s1.role}）`)
check(s1.ariaModal === 'true', `小游戏是 aria-modal（实际 ${s1.ariaModal}）`)
check(s1.focusInside, `焦点跟着进了小游戏（activeElement = ${s1.activeTag}）`)

// ---- ② Tab 循环：连按一整圈都不许漏到被盖住的事件卡 ----
let leaked = 0
for (let i = 0; i < 10; i++) {
  await page.keyboard.press('Tab')
  await sleep(70)
  const inside = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="minigame-panel"]')
    const root = panel?.closest('[role="dialog"]')
    const ae = document.activeElement
    return !!root && !!ae && (root === ae || root.contains(ae))
  })
  if (!inside) leaked++
}
check(leaked === 0, `连按 10 次 Tab，焦点一次都没漏出小游戏（泄漏 ${leaked} 次）`)

// ---- ③ 失败回执：收早了要说"收得太早或太晚" ----
const hint = await page.evaluate(() => {
  const panel = document.querySelector('[data-testid="minigame-panel"]')
  const p = panel?.querySelector('p.h-4')
  return (p?.textContent || '').trim()
})
check(hint === '', '开局还没有任何提示（否则下面的断言分不清是新的还是旧的）')
await page.keyboard.press('Space')
await sleep(350)
const afterHint = await page.evaluate(() => {
  const panel = document.querySelector('[data-testid="minigame-panel"]')
  const p = panel?.querySelector('p.h-4')
  return (p?.textContent || '').trim()
})
check(/收帆成功|收得太早或太晚/.test(afterHint),
  `按空格之后界面有回执（"${afterHint}"）—— 原来那条失败提示被 cooldown 条件挡死，一个字都没有`)

check(errs.length === 0, `全程运行时错误 0 条（实际 ${errs.length} 条）`)
await page.screenshot({ path: `${SHOTS}/minigame-focus.png` })
await b.close()
console.log(`\n结论：${pass} 通过 / ${fail} 失败`)
process.exitCode = fail === 0 ? 0 : 1
