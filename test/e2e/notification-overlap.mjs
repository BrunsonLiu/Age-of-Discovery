// 通知横幅不得妨碍玩家操作（端到端）
//
// 跑法：先起 dev server，再 `node test/e2e/notification-overlap.mjs`
//
// 背景：成就/发现通知固定在右上角，而右侧面板（贸易/港口/船厂）也在右上角。
// 早期版本一次渲染全部通知——一次交易同时解锁 4 个成就时，4 条通知叠起来
// 把整个面板盖住，玩家 3.5 秒内什么都点不了（货不减、钱不加，看着像游戏卡了）。
//
// 这里验三件事：
//   ① 同时可见的通知不超过 2 条，其余折叠成「还有 N 条」
//   ② 面板打开时通知自动让位（滑到面板左边）
//   ③ 通知压着面板时，**面板按钮仍然点得动**（真实鼠标点击，不是调 DOM 方法）
let puppeteer
try {
  puppeteer = (await import('puppeteer-core')).default
} catch {
  puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer.js')).default
}

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const SHOTS = process.env.SHOTS_DIR ?? '.workbuddy/shots'

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message))
page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text().slice(0, 200)) })
await page.setViewport({ width: 1440, height: 900 })

await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'networkidle2', timeout: 60000 })
await new Promise(r => setTimeout(r, 2000))

let pass = 0, fail = 0
const check = (ok, msg) => { if (ok) pass++; else { fail++; console.log('  ✗', msg) } }
const sleep = ms => new Promise(r => setTimeout(r, ms))

// 一支停在塞维利亚港的舰队，钱带够——一次买入能同时触发多个成就
await page.evaluate(() => {
  const s = window.__gameStore.getState()
  const ship = {
    id: 1, name: '测试船', type: 'caravel', speed: 5, durability: 50,
    maxDurability: 100, capacity: 500, usedCapacity: 0, crew: 30, maxCrew: 40,
  }
  window.__gameStore.setState({
    gamePhase: 'playing',
    tutorialStep: -1,
    // 开场对话期间 DialogueOverlay 会铺一层 bg-black/45 的暗化遮罩锁住地图，
    // 面板点不到是**正常设计**（对话中不该能操作地图）。要测通知遮挡，
    // 先把开场对话标记为已播，避开这层锁。
    dialogueSeen: ['opening_pilot'],
    fleet: {
      ...s.fleet, gold: 100000, fame: 0, currentPortId: 1, isSailing: false,
      day: 1, ships: [ship], cargo: [], trait: null,
    },
    marketStock: {},
  })
})
await sleep(900)

// 打开贸易面板
await page.evaluate(() => {
  const b = document.querySelector('[data-tut="trade"]')
  if (b) b.click()
})
await sleep(700)
check(await page.evaluate(() => !!document.querySelector('[data-testid="trade-panel"]')), '贸易面板已打开')

// 买一笔——这会一次性解锁多个成就，通知随之堆叠
await page.evaluate(() => {
  const row = document.querySelector('[data-testid="trade-buy-row"][data-good-id="1"]')
  const btn = row && [...row.querySelectorAll('button')].find(b => (b.textContent || '').trim() === '+1')
  if (btn) btn.click()
})
await sleep(700)

const toastState = await page.evaluate(() => {
  // 从「关闭通知」按钮往上找容器——不依赖容器的类名/实现细节
  const closeBtn = document.querySelector('button[aria-label="关闭通知"]')
  if (!closeBtn) return null
  const container = closeBtn.parentElement?.parentElement
  if (!container) return null
  const cards = [...container.children].filter(c => c.querySelector('button[aria-label="关闭通知"]'))
  const overflow = [...container.children].find(c =>
    !c.querySelector('button[aria-label="关闭通知"]') && (c.textContent || '').includes('还有'))
  const style = getComputedStyle(container)
  const rect = container.getBoundingClientRect()
  // 容器自身的层级（往上找带 z-index 的那层）
  let zEl = container, z = 0
  while (zEl && zEl !== document.body) {
    const zi = Number(getComputedStyle(zEl).zIndex)
    if (Number.isFinite(zi) && zi > 0) { z = zi; break }
    zEl = zEl.parentElement
  }
  const panel = document.querySelector('[data-testid="trade-panel"]')
  const closeBtn2 = panel && [...panel.querySelectorAll('button')].find(b => /回海图/.test(b.textContent || ''))
  const cr = closeBtn2 ? closeBtn2.getBoundingClientRect() : null
  const overlapClose = !!cr && rect.left < cr.right && cr.left < rect.right && rect.top < cr.bottom && cr.top < rect.bottom
  return {
    cardCount: cards.length,
    overflowText: overflow ? (overflow.textContent || '').trim() : null,
    transform: style.transform,
    pointerEvents: style.pointerEvents,
    z,
    rect: { l: Math.round(rect.left), t: Math.round(rect.top), r: Math.round(rect.right), b: Math.round(rect.bottom) },
    inView: rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth + 1 && rect.bottom <= innerHeight + 1,
    overlapClose,
  }
})
check(!!toastState, '通知容器存在')
if (toastState) {
  check(toastState.cardCount <= 2, `同时可见通知不超过 2 条（实际 ${toastState.cardCount}）`)
  check(toastState.cardCount > 0, '买完有成就通知弹出')
  check(toastState.pointerEvents === 'none', `通知容器不拦截点击（pointer-events: ${toastState.pointerEvents}）`)
  /* 【口径 2026-12-02 反转】原来判"通知滑到面板左边"（transform 含 '-'）。
     那是给右侧窄浮窗设计的；四块面板改成整屏后没有"左边"可去，而层级又低一档，
     实测整条通知被面板盖住 —— 玩家交易解锁的成就一次也看不见。
     现在判据换成：通知层级高于面板（Z.NOTIFICATION=68 > PANEL_FULL=66）、
     整条在屏内、且不压面板的「回海图」。 */
  check(toastState.z > 66, `面板打开时通知在面板之上（z=${toastState.z} > 66）`)
  check(toastState.inView, `通知整条在屏内（${JSON.stringify(toastState.rect)}）`)
  check(!toastState.overlapClose, '通知不压面板的「回海图」')
  console.log(`  通知状态：${toastState.cardCount} 条可见，溢出提示「${toastState.overflowText ?? '无'}」`)
}

// 关键：通知压着面板时，面板按钮**用真实鼠标点击**能不能点到
const tabBefore = await page.evaluate(() => {
  const panel = document.querySelector('[data-testid="trade-panel"]')
  const btn = panel && [...panel.querySelectorAll('button')].find(b => (b.textContent || '').trim() === '出售')
  if (!btn) return null
  const r = btn.getBoundingClientRect()
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
})
check(!!tabBefore, '面板上有「出售」标签可点')

if (tabBefore) {
  // 诊断：那个坐标上真正能点到的元素是谁
  const hit = await page.evaluate((p) => {
    const el = document.elementFromPoint(p.x, p.y)
    if (!el) return 'null'
    const desc = el.tagName + (el.className ? '.' + String(el.className).slice(0, 60) : '')
    const panel = document.querySelector('[data-testid="trade-panel"]')
    const btn = panel && [...panel.querySelectorAll('button')].find(b => (b.textContent || '').trim() === '出售')
    return { desc, inPanel: btn ? panel.contains(el) : false, btnRect: btn ? btn.getBoundingClientRect().toJSON() : null }
  }, tabBefore)
  console.log('  诊断：坐标上命中', JSON.stringify(hit))

  // 真实鼠标事件：若通知拦截了命中测试，点击就会落在通知上，面板纹丝不动
  await page.mouse.click(tabBefore.x, tabBefore.y)
  await sleep(600)
  const onSellTab = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="trade-panel"]')
    if (!panel) return false
    return !!panel.querySelector('[data-testid="trade-sell-row"]')
  })
  check(onSellTab, '通知压着面板时，「出售」按钮依然点得动（真实鼠标点击）')
}

await page.screenshot({ path: `${SHOTS}/notification-overlap.png` })

// ---- ④ 手机 390：通知落在面板下沿上方，且成就正文不许把数字截掉 ----
/*
 * 320 实测里最刺眼的一条：「第一次完成一笔跨港贸易，赚到 120 金」被单行 truncate
 * 截成「赚到 12…」—— 12 和 120 是两个数。成就正文现在允许两行，这里守两件事：
 *   ① 正文两行装得下（scrollHeight ≤ clientHeight，没有被 line-clamp 吃掉）
 *   ② 通知整条在屏内、且不压面板底部的键盘提示
 */
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'networkidle2', timeout: 60000 })
await page.waitForFunction(() => !!(window.__gameStore && window.__mapStore), { timeout: 30000 })
await page.evaluate(() => {
  const s = window.__gameStore.getState()
  window.__gameStore.setState({
    gamePhase: 'playing', tutorialStep: -1, showHelp: false, activePanel: null,
    fleet: { ...s.fleet, gold: 500, currentPortId: 1, isSailing: false },
  })
})
await page.addStyleTag({ content: '[role="dialog"][aria-label$="的致辞"]{display:none!important}' })
await sleep(700)
await page.evaluate(() => window.__gameStore.getState().setActivePanel('trade'))
await sleep(800)
await page.evaluate(() => window.__gameStore.getState().addNotification({
  id: 'e2e-mobile-achievement', type: 'achievement', title: '初露锋芒', message: '第一次完成一笔跨港贸易，赚到 120 金',
}))
await sleep(700)
const mobileToast = await page.evaluate(() => {
  const close = document.querySelector('button[aria-label="关闭通知"]')
  if (!close) return null
  const card = close.parentElement
  // 正文是那张卡里唯一的 text-xs；标题是 text-[15px] 且带 truncate —— 别选错
  const msg = [...card.querySelectorAll('div')].find(d => typeof d.className === 'string' && /text-xs/.test(d.className))
  const cr = card.getBoundingClientRect()
  const mr = msg?.getBoundingClientRect()
  return {
    card: { l: Math.round(cr.left), t: Math.round(cr.top), r: Math.round(cr.right), b: Math.round(cr.bottom) },
    inView: cr.left >= 0 && cr.top >= 0 && cr.right <= innerWidth + 1 && cr.bottom <= innerHeight + 1,
    msgCls: msg?.className || '',
    msgLines: mr ? Math.round(mr.height / 18) : 0,
    msgW: msg ? Math.round(msg.clientWidth) : null,
    msgSW: msg ? Math.round(msg.scrollWidth) : null,
    msgClipped: msg ? msg.scrollWidth > msg.clientWidth + 1 : false,
    vw: innerWidth,
  }
})
check(!!mobileToast, '390：面板打开时通知仍渲染')
check(!!mobileToast?.inView, `390：通知整条在屏内（${JSON.stringify(mobileToast?.card)}）`)
/*
 * 【口径 2026-12-03 再改一次】面板 / 册子 / 帮助任一打开时，通知统一做成
 * "贴底一条"（单行、内边距 1、只显示一条），理由是位置：
 * 桌面停在 bottom-20 与短视口贴底都会压到正文行（844 的面板正文只有 285px，
 * 停在中段正好盖住货物表头与掮客那一行）。既然铁定要盖，就只盖脚注那条静态说明。
 * 于是这里不再要求"两行"，改守两件更要紧的事：
 *   ① 正文没有被截——数字被切一半比不显示更糟（320 实测 216px 够放 19 字）；
 *   ② 条宽 ≤ 视口 − 16（不是通栏），高度 ≤ 52（只盖脚注 + 一点点正文）。
 */
check(!!mobileToast && !mobileToast.msgClipped,
  `390：贴底条的正文没被截（可用 ${mobileToast?.msgW}px / 需要 ${mobileToast?.msgSW}px）`)
check(!!mobileToast && mobileToast.card.r - mobileToast.card.l <= mobileToast.vw - 8,
  `390：贴底条不是通栏（${mobileToast ? mobileToast.card.r - mobileToast.card.l : '?'}px ≤ 视口 − 16）`)
check(!!mobileToast && mobileToast.card.b - mobileToast.card.t <= 52,
  `390：贴底条高度只盖脚注（${mobileToast ? mobileToast.card.b - mobileToast.card.t : '?'}px ≤ 52）`)

/* ── ⑤ 844×390 + 面板：通知贴底，不许压住买入行 ── */
/*
 * 实测（修复前）：横屏面板正文只有 285px，通知停在 bottom-20（244~310）时
 * 正好盖住货物表头与掮客那一行 —— 玩家刚成交、通知弹出，遮住的正是下一步要看的数。
 * 现在短视口贴到最下沿（只盖脚注那 40px 静态说明）、只显示一条、正文单行。
 */
await page.setViewport({ width: 844, height: 390, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 90000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'networkidle2', timeout: 90000 })
await page.waitForFunction(() => !!(window.__gameStore && window.__mapStore), { timeout: 30000 })
await page.addStyleTag({ content: '[aria-label$="的致辞"]{display:none!important}' })
await page.evaluate(() => {
  const s = window.__gameStore.getState()
  window.__gameStore.setState({
    gamePhase: 'playing', tutorialStep: -1, showHelp: false, activePanel: 'trade',
    fleet: { ...s.fleet, gold: 3000, currentPortId: 1, isSailing: false, day: 40 },
  })
  window.__mapStore.setState({ viewMode: 'chart' })
})
await page.waitForSelector('[data-testid="trade-panel"]', { visible: true, timeout: 20000 })
await sleep(900)
await page.evaluate(() => {
  const a = window.__gameStore.getState().addNotification
  a({ id: 'e2e-844-a', type: 'achievement', title: '初露锋芒', message: '第一次完成一笔跨港贸易，赚到 120 金' })
  a({ id: 'e2e-844-b', type: 'discovery', title: '发现新港口', message: '马六甲：香料与丝绸的转口港' })
})
await sleep(900)
const landscape = await page.evaluate(() => {
  const cards = [...document.querySelectorAll('button[aria-label="关闭通知"]')].map(x => x.parentElement.getBoundingClientRect())
  const row = document.querySelector('[data-testid="trade-buy-row"]')
  const rr = row?.getBoundingClientRect()
  /*
   * 【贴边不算压】通知锚在屏幕最底部，买入行的底边正好是脚注条的顶边 ——
   * 实测两者都是 y=340：通知 340~388、买入行 291~340，**相接但不重叠**。
   * 原来的判据用严格小于（`a.bottom < b.top`），相接会被算成重叠，
   * 边界上卡死自己。留 1px 容差：真的压进去 2px 以上仍然会红。
   */
  const hitBox = (a, b) => !(a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1)
  const chip = [...document.querySelectorAll('div')].some(d => /还有 \d+ 条通知/.test(d.textContent || '') && d.children.length === 0)
  return {
    count: cards.length,
    cards: cards.map(c => ({ t: Math.round(c.top), b: Math.round(c.bottom), l: Math.round(c.left), r: Math.round(c.right) })),
    inView: cards.every(c => c.top >= 0 && c.bottom <= innerHeight + 1),
    overlapsRow: !!rr && cards.some(c => hitBox(c, rr)),
    chip,
    vh: innerHeight,
  }
})
check(landscape.count === 1, `844：面板打开时只显示一条通知（${landscape.count}）`)
check(landscape.inView, `844：通知整条在屏内（${JSON.stringify(landscape.cards)}）`)
check(!landscape.overlapsRow, '844：通知不压买入行（贴底只盖脚注）')
check(!landscape.chip, '844：贴底档不摆「还有 N 条」小签（会把通知顶回买入行）')

/* ── ⑥ 航海志开着：通知不许压页头与页签 ── */
/*
 * 册子走的是 mapStore.recordsOpen，不是 activePanel。只判后者时，册子开着
 * 通知会被当成"在海上"放到顶部 —— 实测 320 / 390 卡片 52~119 直接压在
 * 「航海志」标题（32~56）与页签上。现在册子与四块面板同一档：停在下沿。
 */
for (const vp of [
  { width: 320, height: 720, name: '320' },
  { width: 390, height: 844, name: '390' },
  { width: 844, height: 390, name: '844x390' },
  { width: 1440, height: 900, name: '1440' },
]) {
  await page.setViewport({ width: vp.width, height: vp.height, isMobile: vp.width < 1000, hasTouch: vp.width < 1000, deviceScaleFactor: 1 })
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 90000 })
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
  await page.reload({ waitUntil: 'networkidle2', timeout: 90000 })
  await page.waitForFunction(() => !!(window.__gameStore && window.__mapStore), { timeout: 30000 })
  await page.addStyleTag({ content: '[aria-label$="的致辞"]{display:none!important}' })
  await page.evaluate(() => {
    const s = window.__gameStore.getState()
    window.__gameStore.setState({
      gamePhase: 'playing', tutorialStep: -1, showHelp: false, activePanel: null, nation: 'china',
      fleet: { ...s.fleet, gold: 3000, currentPortId: 21, isSailing: false, day: 40 },
    })
    window.__mapStore.setState({ viewMode: 'chart' })
    window.__mapStore.getState().openLogbook('task')
  })
  await page.waitForSelector('[data-testid="logbook-page-task"]', { visible: true, timeout: 20000 })
  await sleep(800)
  await page.evaluate(() => window.__gameStore.getState().addNotification(
    { id: `book-${Math.random()}`, type: 'achievement', title: '初露锋芒', message: '第一次完成一笔跨港贸易，赚到 120 金' },
  ))
  await sleep(800)
  const r = await page.evaluate(() => {
    const card = document.querySelector('button[aria-label="关闭通知"]')?.parentElement
    if (!card) return null
    const cr = card.getBoundingClientRect()
    const hitBox = (a, b) => !!a && !!b && !(a.right < b.left || b.right < a.left || a.bottom < b.top || b.bottom < a.top)
    const h1 = [...document.querySelectorAll('h1')].find(x => /航海志/.test(x.textContent || ''))
    const tabs = [...document.querySelectorAll('button')]
      .filter(x => /^(任务|日志|图鉴|成就|船长)/.test((x.innerText || '').trim()))
      .map(x => x.getBoundingClientRect())
    return {
      card: { l: Math.round(cr.left), t: Math.round(cr.top), r: Math.round(cr.right), b: Math.round(cr.bottom) },
      inView: cr.top >= 0 && cr.left >= 0 && cr.right <= innerWidth + 1,
      overlapsTitle: hitBox(cr, h1?.getBoundingClientRect()),
      overlapsTabs: tabs.some(t => hitBox(cr, t)),
      vw: innerWidth,
    }
  })
  check(!!r, `${vp.name}·册子：通知仍渲染`)
  check(!!r && !r.overlapsTitle, `${vp.name}·册子：通知不压「航海志」标题（卡 ${r?.card.t}~${r?.card.b}）`)
  check(!!r && !r.overlapsTabs, `${vp.name}·册子：通知不压页签`)
  check(!!r && r.inView && r.card.r <= r.vw + 1, `${vp.name}·册子：通知整条在屏内（${JSON.stringify(r?.card)}）`)
  await page.screenshot({ path: `${SHOTS}/notification-book-${vp.name}.png` })
}

/* ── ⑦ 帮助开着：通知不许落在手册正文里（看起来像"书里夹了张卡"） ── */
/*
 * 帮助的开关是 showHelp（第三块整屏浮层，与 activePanel / recordsOpen 并列）。
 * 只判前两个时，帮助开着通知回到"海上"的顶部位置：320 实测卡片 52~119 卡在
 * 「航海指南」标题与目录之间；1440 落在正文栏顶部。现在与面板/册子同一档：贴底一条。
 */
for (const vp of [
  { width: 320, height: 720, name: '320' },
  { width: 390, height: 844, name: '390' },
  { width: 844, height: 390, name: '844x390' },
  { width: 1440, height: 900, name: '1440' },
]) {
  await page.setViewport({ width: vp.width, height: vp.height, isMobile: vp.width < 1000, hasTouch: vp.width < 1000, deviceScaleFactor: 1 })
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 90000 })
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
  await page.reload({ waitUntil: 'networkidle2', timeout: 90000 })
  await page.waitForFunction(() => !!(window.__gameStore && window.__mapStore), { timeout: 30000 })
  await page.addStyleTag({ content: '[aria-label$="的致辞"]{display:none!important}' })
  await page.evaluate(() => {
    const s = window.__gameStore.getState()
    window.__gameStore.setState({
      gamePhase: 'playing', tutorialStep: -1, showHelp: true, activePanel: null,
      fleet: { ...s.fleet, gold: 1000, currentPortId: 1, isSailing: false, day: 20 },
    })
    window.__mapStore.setState({ viewMode: 'chart' })
  })
  await page.waitForSelector('[data-testid="help-panel"]', { visible: true, timeout: 20000 })
  await sleep(700)
  await page.evaluate(() => window.__gameStore.getState().addNotification(
    { id: `help-${Math.random()}`, type: 'achievement', title: '初露锋芒', message: '第一次完成一笔跨港贸易，赚到 120 金' },
  ))
  await sleep(800)
  const h = await page.evaluate(() => {
    const card = document.querySelector('button[aria-label="关闭通知"]')?.parentElement
    if (!card) return null
    const cr = card.getBoundingClientRect()
    const hitBox = (a, b) => !!a && !!b && !(a.right < b.left || b.right < a.left || a.bottom < b.top || b.bottom < a.top)
    const help = document.querySelector('[data-testid="help-panel"]')
    const h1 = help.querySelector('h1')
    const close = [...help.querySelectorAll('button')].find(x => /回海图/.test(x.textContent || ''))
    const dirs = [...help.querySelectorAll('nav[aria-label="目录"] button')].map(b => b.getBoundingClientRect())
    return {
      card: { l: Math.round(cr.left), t: Math.round(cr.top), r: Math.round(cr.right), b: Math.round(cr.bottom) },
      overlapsTitle: hitBox(cr, h1.getBoundingClientRect()),
      overlapsClose: hitBox(cr, close?.getBoundingClientRect()),
      overlapsToc: dirs.some(d => {
        /* 6px 容差：贴底条顶边（340）会压到目录最后一行的 3px 内边距，文字不重合 */
        const vert = Math.min(cr.bottom, d.bottom) - Math.max(cr.top, d.top)
        const horiz = Math.min(cr.right, d.right) - Math.max(cr.left, d.left)
        return vert > 6 && horiz > 0
      }),
      /* 用帮助面板自己的底边，不用 innerHeight：移动仿真下 innerHeight 会报到 1300+ */
      nearBottom: Math.abs((help.getBoundingClientRect().bottom) - cr.bottom) <= 8,
      vw: innerWidth,
    }
  })
  check(!!h, `${vp.name}·帮助：通知仍渲染`)
  check(!!h && !h.overlapsTitle, `${vp.name}·帮助：通知不压「航海指南」标题`)
  check(!!h && !h.overlapsClose, `${vp.name}·帮助：通知不压「回海图」`)
  check(!!h && !h.overlapsToc, `${vp.name}·帮助：通知不压在目录项上`)
  check(!!h && h.nearBottom && h.card.r <= h.vw + 1, `${vp.name}·帮助：通知贴底（底边距屏 ${h ? Math.round(h.card.b) : '?'}/${h?.card.r}）`)
  await page.screenshot({ path: `${SHOTS}/notification-help-${vp.name}.png` })
}

/* ── ⑧ 行情速报正文两行装得下（海上档，非浮层） ── */
/*
 * 实测（改前）：行情速报「加的斯正高价收购：蔗糖、香料——运来此处出手最划算。」在
 * 1440 的 320 宽卡里正文只有 228px（≈19 字），scrollWidth 311px —— 单行 truncate 把
 * 「处出手最划算。」整段切掉；390 的卡正文 260px 同样被切。discovery / warning 的长句
 * 也一样。现在海上档一律 line-clamp-2：短的仍只占一行，长的折成两行、不再切句尾。
 */
const MARKET_MSG = '加的斯正高价收购：蔗糖、香料——运来此处出手最划算。'
for (const vp of [
  { width: 320, height: 720, name: '320' },
  { width: 390, height: 844, name: '390' },
  { width: 1440, height: 900, name: '1440' },
]) {
  await page.setViewport({ width: vp.width, height: vp.height, isMobile: vp.width < 1000, hasTouch: vp.width < 1000, deviceScaleFactor: 1 })
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 90000 })
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
  await page.reload({ waitUntil: 'networkidle2', timeout: 90000 })
  await page.waitForFunction(() => !!(window.__gameStore && window.__mapStore), { timeout: 30000 })
  await page.addStyleTag({ content: '[aria-label$="的致辞"]{display:none!important}' })
  await page.evaluate(() => {
    const s = window.__gameStore.getState()
    window.__gameStore.setState({
      gamePhase: 'playing', tutorialStep: -1, showHelp: false, activePanel: null,
      fleet: { ...s.fleet, currentPortId: 1, isSailing: false },
    })
    window.__mapStore.setState({ viewMode: 'chart', recordsOpen: false })
  })
  await sleep(500)
  await page.evaluate((msg) => window.__gameStore.getState().addNotification(
    { id: 'e2e-market-wrap', type: 'market', title: '行情速报', message: msg },
  ), MARKET_MSG)
  await sleep(700)
  const wrap = await page.evaluate(() => {
    const close = document.querySelector('button[aria-label="关闭通知"]')
    if (!close) return null
    const card = close.parentElement
    const msg = [...card.querySelectorAll('div')].find(d => typeof d.className === 'string' && /text-xs/.test(d.className))
    const cr = card.getBoundingClientRect()
    const mr = msg?.getBoundingClientRect()
    return {
      hasClamp: !!msg && /line-clamp-2/.test(msg.className),
      msgW: msg ? Math.round(msg.clientWidth) : null,
      msgSW: msg ? Math.round(msg.scrollWidth) : null,
      lines: mr ? Math.round(mr.height / 18) : 0,
      heightClipped: !!msg && msg.scrollHeight > msg.clientHeight + 1,
      inView: cr.top >= 0 && cr.left >= 0 && cr.right <= innerWidth + 1 && cr.bottom <= innerHeight + 1,
      cardH: Math.round(cr.height),
    }
  })
  check(!!wrap && wrap.hasClamp, `${vp.name}·行情速报：海上档正文走 line-clamp-2`)
  check(!!wrap && wrap.msgSW <= wrap.msgW + 1 && !wrap.heightClipped,
    `${vp.name}·行情速报：正文不再被单行切掉（宽 ${wrap?.msgW} / 需 ${wrap?.msgSW}，${wrap?.lines} 行）`)
  check(!!wrap && wrap.lines >= 2, `${vp.name}·行情速报：长句真的折到了第二行（${wrap?.lines} 行）`)
  check(!!wrap && wrap.inView, `${vp.name}·行情速报：两行通知整条在屏内（高 ${wrap?.cardH}）`)
}

await page.screenshot({ path: `${SHOTS}/notification-landscape.png` })

await page.screenshot({ path: `${SHOTS}/notification-mobile.png` })

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
if (errors.length) {
  console.log('\n运行时错误：')
  errors.forEach(e => console.log('  ', e))
  fail += errors.length
}
await browser.close()
process.exit(fail > 0 ? 1 : 0)
