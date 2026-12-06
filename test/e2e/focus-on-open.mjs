// 整屏面板的键盘焦点：开面板要"跟进去"，关掉要"还回去"
//
// 跑法：先起 dev server，再 `node test/e2e/focus-on-open.mjs`
//
// 【为什么单开一条】全站原来没有任何 focus 管理（`grep -rn "\.focus()" src/` 一条都没有）。
// 键盘玩家按 7 打开「贸易」，焦点还留在被面板盖住的海图上，按 Tab 走的是
// **面板背后**的侧栏按钮 —— 看得见的控件一个也到不了。而帮助里那整节「键盘操作」
// 承诺的正是"能不用鼠标"。这条从屏幕上量三件事：
//   ① 开面板后 activeElement 在面板里；
//   ② Tab 之后仍在面板里（第一站是面板自己的页签）；
//   ③ Esc 关掉之后焦点回到打开前那个元素（键盘不失联）。
let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

let pass = 0
const fails = []
const check = (ok, label) => { if (ok) { pass++; console.log('  ✓', label) } else { fails.push(label); console.log('  ✗ FAIL:', label) } }

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push(e.message))
await page.setViewport({ width: 1280, height: 800 })
await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 90000 })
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
await sleep(1400)

// 模拟"鼠标点过地图按钮之后改用键盘"
await page.evaluate(() => document.querySelector('[data-testid="map-mode-toggle"]')?.focus())
const before = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') || document.activeElement?.tagName)
check(before === 'map-mode-toggle', `先把焦点放在地图按钮上（${before}）`)

// ① 按 7 开贸易
// 固定 sleep(700) 在负载高时会漏（2026-12-03 在 seg3 链里偶发：面板还没挂上，
// 后面那句 root.querySelectorAll 直接抛 null）。改成等选择器出现，再兜 200ms。
await page.keyboard.press('7')
await page.waitForSelector('[data-testid="trade-panel"]', { visible: true, timeout: 5000 }).catch(() => {})
await sleep(200)
const inTrade = await page.evaluate(() => {
  const root = document.querySelector('[data-testid="trade-panel"]')
  const ae = document.activeElement
  return { root: !!root, active: ae?.getAttribute('data-testid') || ae?.tagName, inside: !!root && (root === ae || root.contains(ae)) }
})
check(inTrade.root, '按 7 打开了贸易面板')
check(inTrade.inside, `焦点进了面板（activeElement = ${inTrade.active}）`)

// ② Tab 仍然在面板里
await page.keyboard.press('Tab')
await sleep(200)
const afterTab = await page.evaluate(() => {
  const root = document.querySelector('[data-testid="trade-panel"]')
  const ae = document.activeElement
  return { inside: !!root && (root === ae || root.contains(ae)), text: (ae?.textContent || '').trim().slice(0, 10) }
})
check(afterTab.inside, `Tab 的第一站在面板里（${afterTab.text || '空'}），不是背后的海图`)

// ②b Tab 循环：连按一整圈也不许跑回被盖住的海图
//
// 只把焦点搬进来是不够的：Tab 到最后一个控件之后，焦点会继续走到
// **面板背后**的海图按钮（还在 DOM 里、只是被盖住），键盘玩家于是
// "看得见的都不响应、响应的都看不见"。
const loop = await page.evaluate(async () => {
  const root = document.querySelector('[data-testid="trade-panel"]')
  // 面板没挂上时不要把 null 当元素用（会在链里整段崩掉，看起来像应用崩了）
  if (!root) return { focusables: 0, missing: true }
  const focusables = [...root.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])')]
    .filter(el => el.offsetParent !== null || el.getClientRects().length > 0).length
  return { focusables }
})
let leaked = 0
for (let i = 0; i < Math.min(loop.focusables + 3, 40); i++) {
  await page.keyboard.press('Tab')
  await sleep(60)
  const inside = await page.evaluate(() => {
    const root = document.querySelector('[data-testid="trade-panel"]')
    const ae = document.activeElement
    return !!root && !!ae && (root === ae || root.contains(ae))
  })
  if (!inside) leaked++
}
check(leaked === 0, `连按 ${loop.focusables + 3} 次 Tab，焦点一次都没跑出面板（泄漏 ${leaked} 次）`)

// 反向：Shift+Tab 从第一个控件往回走，也要留在面板里
let leakedBack = 0
for (let i = 0; i < 6; i++) {
  await page.keyboard.down('Shift'); await page.keyboard.press('Tab'); await page.keyboard.up('Shift')
  await sleep(60)
  const inside = await page.evaluate(() => {
    const root = document.querySelector('[data-testid="trade-panel"]')
    const ae = document.activeElement
    return !!root && !!ae && (root === ae || root.contains(ae))
  })
  if (!inside) leakedBack++
}
check(leakedBack === 0, `Shift+Tab 往回 6 次也没跑出面板（泄漏 ${leakedBack} 次）`)

// ③ Esc 关掉 → 焦点还回去
await page.keyboard.press('Escape')
await sleep(500)
const afterEsc = await page.evaluate(() => ({
  open: !!document.querySelector('[data-testid="trade-panel"]'),
  active: document.activeElement?.getAttribute('data-testid') || document.activeElement?.tagName,
}))
check(!afterEsc.open, 'Esc 关掉了面板')
check(afterEsc.active === 'map-mode-toggle', `焦点回到打开前那个按钮（${afterEsc.active}）`)

// ④ 航海志（按 2 开任务页）同样要跟进去
//
// 【等选择器，不要固定 sleep】第 ②步（按 7）2026-12-03 就踩过一次：负载高时
// sleep(700) 之后面板还没挂上，紧接着的 querySelector 拿到 null → 报"焦点没进去"，
// 而实现是好的。这里第 ④ 步当时漏改，同样的坑又埋了半个月。
await page.keyboard.press('2')
await page.waitForSelector('[data-testid="logbook-screen"]', { visible: true, timeout: 5000 }).catch(() => {})
await sleep(250)
const inBook = await page.evaluate(() => {
  const root = document.querySelector('[data-testid="logbook-screen"]')
  const ae = document.activeElement
  return { root: !!root, inside: !!root && (root === ae || root.contains(ae)), active: ae?.getAttribute('data-testid') || ae?.tagName }
})
check(inBook.root, '按 2 打开了航海志')
check(inBook.inside, `航海志的焦点也在里面（activeElement = ${inBook.active}）`)
await page.keyboard.press('Escape')
await sleep(400)

// ⑤ 焦点环只该出现在控件上：容器自己不许画一圈
//
// 【判据是"看不看得见"，不是 outline-style】Tailwind 的 `outline-none` 写的是
// `outline: 2px solid transparent` —— computed 的 outline-style 仍是 solid，
// 只是颜色全透明。按 style 判会把自己判红（第一版就这么假红了一次）。
await page.keyboard.press('7')
await sleep(600)
const ring = await page.evaluate(() => {
  const root = document.querySelector('[data-testid="trade-panel"]')
  if (!root) return { none: false, why: 'no-panel' }
  const cs = getComputedStyle(root)
  const w = parseFloat(cs.outlineWidth) || 0
  const c = cs.outlineColor
  const style = cs.outlineStyle
  let matchesFV = false
  try { matchesFV = root.matches(':focus-visible') } catch {}
  const transparent = /rgba\(.*,\s*0\)$/.test(c) || c === 'transparent'
  return { none: w === 0 || transparent || style === 'none', w, c, style, matchesFV }
})
check(ring.none, `整屏容器不画可见焦点环（outline-style=${ring.style}，focus-visible=${ring.matchesFV}）`)

/*
 * ⑥ 事件卡（出现频率最高的模态）：语义 + 焦点。
 * 原来只有 MiniGameOverlay / HelmModal / DialogueOverlay 三个是 role="dialog"，
 * 而每几分钟弹一次、盖住整屏的事件卡反而不是；焦点也留在背后的海图上。
 */
await page.keyboard.press('Escape')   // 先关掉贸易
await sleep(500)
const ev = await page.evaluate(async () => {
  const mod = await import('/Age-of-Discovery/src/data/events.ts').catch(() => import('/src/data/events.ts'))
  const list = mod.events.filter(e => (e.choices?.length ?? 0) >= 2 && e.description)
  const e = list[Math.floor(list.length / 2)]
  window.__gameStore.setState({ gamePhase: 'event', currentEvent: e })
  return e.id
})
await sleep(900)
const card = await page.evaluate(() => {
  const dlg = document.querySelector('[role="dialog"][aria-modal="true"]')
  const ae = document.activeElement
  const cardRoot = [...document.querySelectorAll('[role="dialog"]')].find(d => /事件/.test(d.getAttribute('aria-label') || ''))
  return {
    hasDialog: !!cardRoot,
    ariaModal: cardRoot?.getAttribute('aria-modal'),
    focusInside: !!cardRoot && (cardRoot === ae || cardRoot.contains(ae)),
    activeTag: ae?.tagName,
    // 失败时得知道焦点落在**谁**身上：只说"不在卡里"没法判断是时序还是实现
    activeHtml: (ae?.outerHTML || '').slice(0, 120),
    dialogs: [...document.querySelectorAll('[role="dialog"]')].map(d => d.getAttribute('aria-label') || '(无)'),
  }
})
check(card.hasDialog, `事件卡声明了 role="dialog" + aria-label（事件 ${ev}）`)
check(card.ariaModal === 'true', '事件卡是 aria-modal（底下的海图不可操作）')
check(card.focusInside, `事件卡打开后焦点在卡里（activeElement = ${card.activeTag} · ${card.activeHtml} · 同屏 dialog: ${card.dialogs.join(',')}）`)
await page.evaluate(() => window.__gameStore.setState({ gamePhase: 'playing', currentEvent: null }))
await sleep(400)

check(errors.length === 0, `全程运行时错误 0 条${errors.length ? ' → ' + errors.slice(0, 2).join(' | ') : ''}`)

console.log(`\n结果：${pass} 通过 / ${fails.length} 失败`)
await browser.close()
if (fails.length) process.exit(1)
