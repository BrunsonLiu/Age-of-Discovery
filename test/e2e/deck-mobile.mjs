// 甲板（船上视角）在手机上的 HUD：320 / 390 / 844×390。
// 桌面那套 deck-view.mjs 只跑 1440 —— 而这一屏在手机上换了输入方式
// （右下方向键盘、触屏提示文案），HUD 的位置却没跟着变：
// 左上「DECK VIEW」牌子与右上「上甲板 / 回海图」两枚胶囊是**两套绝对定位**，
// 窄屏上会撞在一起。这里量的是：谁压着谁、按钮够不够大、提示是否出屏。
let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const SHOTS = process.env.SHOTS_DIR ?? '.workbuddy/shots'
const sleep = ms => new Promise(r => setTimeout(r, ms))
let pass = 0, fail = 0
const check = (ok, label) => {
  if (ok) { pass++; console.log('  ✓', label) }
  else { fail++; console.log('  ✗ FAIL:', label) }
}

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push(e.message))

const VIEWPORTS = [
  { width: 320, height: 720, name: '320x720', mobile: true },
  { width: 390, height: 844, name: '390x844', mobile: true },
  { width: 844, height: 390, name: '844x390', mobile: true },
]

async function enterDeck(vp) {
  await page.setViewport({
    width: vp.width, height: vp.height,
    isMobile: vp.mobile, hasTouch: vp.mobile, deviceScaleFactor: 1,
  })
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 90000 })
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
  await page.reload({ waitUntil: 'networkidle2', timeout: 90000 })
  await page.waitForFunction(() => !!(window.__gameStore && window.__mapStore), { timeout: 30000 })
  await page.evaluate(async () => {
    const { DIALOGUE_SCRIPTS } = await import('/Age-of-Discovery/src/utils/dialogue.ts')
    const s = window.__gameStore.getState()
    window.__gameStore.setState({
      dialogueSeen: DIALOGUE_SCRIPTS.map(x => x.id),
      gamePhase: 'playing', gameMode: 'captain', tutorialStep: -1,
      currentEvent: null, activePanel: null, showHelp: false,
      pendingVoyage: null, pendingHelm: null, pendingSegment: null,
      fleet: { ...s.fleet, gold: 500, isSailing: false, currentPortId: 1 },
    })
    window.__mapStore.setState({ viewMode: 'chart', renderMode: '2d', recordsOpen: false, deckView: true })
    for (let i = 0; i < 20 && window.__dialogueStore?.getState?.().scriptId; i++) {
      window.__dialogueStore.getState().skip()
    }
  })
  await page.waitForSelector('[data-testid="deck-view"]', { visible: true, timeout: 60000 })
  // 等加载层真的消失（3D 首帧）
  await page.waitForFunction(() => !document.querySelector('[data-testid="deck-booting"]'), { timeout: 120000 })
  await sleep(1200)
  // 走上甲板：方向键盘与走动提示只在 walking 时出现
  const tog = await page.evaluate(() => {
    const b = document.querySelector('[data-testid="deck-walk-toggle"]')
    if (!b) return null
    const r = b.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })
  if (tog) await page.touchscreen.tap(tog.x, tog.y)
  await sleep(1500)
}

for (const vp of VIEWPORTS) {
  console.log(`\n===== ${vp.name} =====`)
  await enterDeck(vp)

  const r = await page.evaluate(() => {
    const W = innerWidth, H = innerHeight
    const rect = sel => {
      const el = document.querySelector(sel)
      if (!el) return null
      const b = el.getBoundingClientRect()
      return { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) }
    }
    const overlap = (a, b) => a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b
    // 左上 DECK VIEW 牌：deck-view 内第一个 pointer-events-none 的 left-4 top-4
    const hud = [...document.querySelectorAll('[data-testid="deck-view"] > div')]
      .map(el => ({ el, b: el.getBoundingClientRect() }))
      .find(x => /DECK VIEW/.test(x.el.textContent || ''))
    const hudRect = hud ? { l: Math.round(hud.b.left), t: Math.round(hud.b.top), r: Math.round(hud.b.right), b: Math.round(hud.b.bottom) } : null
    const topRight = rect('[data-testid="deck-walk-toggle"]') && (() => {
      const btn = document.querySelector('[data-testid="deck-walk-toggle"]')
      const box = btn.parentElement.getBoundingClientRect()
      return { l: Math.round(box.left), t: Math.round(box.top), r: Math.round(box.right), b: Math.round(box.bottom) }
    })()
    const coast = rect('[data-testid="deck-coast-hud"]')
    const hint = rect('[data-testid="deck-walk-hint"]')
    const keys = [...document.querySelectorAll('[data-testid="deck-view"] button[aria-label]')].map(b => {
      const br = b.getBoundingClientRect()
      return { dir: b.getAttribute('aria-label'), w: Math.round(br.width), h: Math.round(br.height), l: Math.round(br.left), t: Math.round(br.top), r: Math.round(br.right), b: Math.round(br.bottom) }
    })
    const keypad = keys.length ? keys.reduce((a, k) => ({
      l: Math.min(a.l, k.l), t: Math.min(a.t, k.t), r: Math.max(a.r, k.r), b: Math.max(a.b, k.b),
    }), { l: 1e4, t: 1e4, r: -1, b: -1 }) : null
    const buttons = [...document.querySelectorAll('[data-testid="deck-view"] button')].map(b => {
      const br = b.getBoundingClientRect()
      return { label: (b.innerText || b.getAttribute('aria-label') || '').trim().slice(0, 8), w: Math.round(br.width), h: Math.round(br.height) }
    })
    const smallBtns = buttons.filter(b => Math.min(b.w, b.h) < 32)
    const outOfView = keys.filter(k => k.l < 0 || k.r > W + 1 || k.t < 0 || k.b > H + 1)
    return {
      W, H, docWidth: document.documentElement.scrollWidth,
      hud: hudRect, topRight, coast, hint, keys: keys.length, keypad, outOfView: outOfView.map(k => `${k.dir}@${k.l},${k.t}`),
      smallBtns,
      hudVsButtons: overlap(hudRect, topRight),
      hudVsCoast: overlap(hudRect, coast),
      hintVsKeypad: overlap(hint, keypad),
      hintInscreen: hint ? hint.l >= 0 && hint.r <= W + 1 && hint.b <= H + 1 : false,
      hintClip: (() => {
        const el = document.querySelector('[data-testid="deck-walk-hint"]')
        return el ? el.scrollWidth > el.clientWidth + 1 : false
      })(),
      hintText: document.querySelector('[data-testid="deck-walk-hint"]')?.innerText.trim() || '',
    }
  })

  check(!r.hudVsButtons, `${vp.name}：左上 DECK VIEW 牌不与「上甲板/回海图」重叠（牌到 ${r.hud?.r}，按钮从 ${r.topRight?.l}）`)
  check(!r.hudVsCoast, `${vp.name}：DECK VIEW 牌不压「远洋」条（牌底 ${r.hud?.b}，条顶 ${r.coast?.t}）`)
  check(r.smallBtns.length === 0, `${vp.name}：甲板按钮均 ≥32px${r.smallBtns.length ? ' → ' + r.smallBtns.map(b => `${b.label}${b.w}×${b.h}`).join('、') : ''}`)
  check(r.keys === 4, `${vp.name}：四个方向键都在（${r.keys}）`)
  check(r.outOfView.length === 0, `${vp.name}：方向键不出屏${r.outOfView.length ? ' → ' + r.outOfView.join('、') : ''}`)
  check(!r.keypad || (r.keypad.r <= r.W + 1 && r.keypad.b <= r.H + 1), `${vp.name}：方向键整块在屏内（${r.keypad?.l}~${r.keypad?.r} × ${r.keypad?.t}~${r.keypad?.b}）`)
  check(r.hintInscreen, `${vp.name}：走动提示在屏内（${r.hint?.l}~${r.hint?.r} × ${r.hint?.b}）`)
  check(!r.hintClip, `${vp.name}：走动提示不被截断（「${r.hintText}」）`)
  check(!r.hintVsKeypad, `${vp.name}：走动提示不压方向键`)
  check(r.docWidth <= r.W + 1, `${vp.name}：无横向溢出（${r.docWidth}/${r.W}）`)
  if (vp.mobile) {
    check(!/WASD|拖拽转头 ｜ F/.test(r.hintText), `${vp.name}：触屏提示里没有 WASD / F 键位（「${r.hintText}」）`)
  }
  console.log('   · 读数', JSON.stringify({ hud: r.hud, topRight: r.topRight, coast: r.coast, hint: r.hint, keypad: r.keypad }))
  await page.screenshot({ path: `${SHOTS}/deck-mobile-${vp.name}.png` })

  /*
   * ---- 打开热点面板（舱口）----
   * 【为什么量这一条】第 35 轮实测 320：面板占 y 485~624、方向键占 500~656，
   * 四枚箭头直接画在「载重 / 粮 / 水 / 士气」上；而「收起」只有 40×16，
   * 它的点击中心还被方向键里**空格子**（那四个占位 span，48×48）吃掉。
   * 三条判据：面板不被压 → 面板读得清；出口 ≥32 → 关得掉；中心命中自己 → 真的点得到。
   */
  await page.evaluate(() => window.__deckWalk?.set({ x: 0, z: -5.2, yaw: 0, pitch: -0.05 }))
  await sleep(900)
  const hatchPt = await page.evaluate(() => {
    const THREE = window.__THREE, o = window.__deckScene?.getObjectByName('ship-hatch')
    if (!o) return null
    const v = new THREE.Vector3(); o.getWorldPosition(v)
    window.__deckCam.updateMatrixWorld(true); v.project(window.__deckCam)
    return { x: Math.round(((v.x + 1) / 2) * innerWidth), y: Math.round(((-v.y + 1) / 2) * innerHeight) }
  })
  check(!!hatchPt && hatchPt.x > 0 && hatchPt.y > 0 && hatchPt.x < vp.width && hatchPt.y < vp.height,
    `${vp.name}：舱口在屏内可点（${hatchPt ? hatchPt.x + ',' + hatchPt.y : '未投影出来'}）`)
  if (hatchPt) await page.mouse.click(hatchPt.x, hatchPt.y)
  await sleep(900)
  const panel = await page.evaluate(() => {
    const el = document.querySelector('[data-testid=deck-spot-hatch]')
    if (!el) return null
    const b = el.getBoundingClientRect()
    const box = { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom) }
    const pad = [...document.querySelectorAll('[data-testid="deck-view"] button[aria-label]')].map(k => k.getBoundingClientRect())
    const keypadVisible = pad.length > 0 && pad[0].width > 1
    const keypad = keypadVisible ? { l: Math.round(Math.min(...pad.map(r => r.left))), t: Math.round(Math.min(...pad.map(r => r.top))), r: Math.round(Math.max(...pad.map(r => r.right))), b: Math.round(Math.max(...pad.map(r => r.bottom))) } : null
    const overlap = (a, c) => a && c && Math.min(a.r, c.r) - Math.max(a.l, c.l) > 0 && Math.min(a.b, c.b) - Math.max(a.t, c.t) > 0
    const close = [...el.querySelectorAll('button')].find(x => /收起/.test(x.textContent || ''))
    const cb = close.getBoundingClientRect()
    const hit = document.elementFromPoint(cb.left + cb.width / 2, cb.top + cb.height / 2)
    return {
      box, keypadVisible, keypad, overlap: overlap(box, keypad),
      closeW: Math.round(cb.width), closeH: Math.round(cb.height),
      closeHitSelf: hit === close || close.contains(hit),
      inScreen: box.l >= 0 && box.r <= innerWidth + 1 && box.t >= 0 && box.b <= innerHeight + 1,
      clip: el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1,
      hint: document.querySelector('[data-testid=deck-walk-hint]')?.innerText.trim() || '',
      docW: document.documentElement.scrollWidth,
    }
  })
  check(!!panel, `${vp.name}：点舱口能打开货舱面板`)
  if (panel) {
    check(!panel.overlap, `${vp.name}：面板不与方向键相交（面板 ${panel.box.t}~${panel.box.b}，键盘 ${panel.keypadVisible ? panel.keypad.t + '~' + panel.keypad.b : '已收起'}）`)
    check(!panel.keypadVisible, `${vp.name}：读面板时方向键收起（避免箭头压在数字上）`)
    check(panel.closeW >= 32 && panel.closeH >= 32, `${vp.name}：「收起」热区 ≥32（${panel.closeW}×${panel.closeH}）`)
    check(panel.closeHitSelf, `${vp.name}：「收起」中心点命中自己（空格子不能吃点击）`)
    check(panel.inScreen && !panel.clip, `${vp.name}：面板完整在屏内、内容不被截断（${panel.box.t}~${panel.box.b} / ${vp.height}）`)
    check(/收起/.test(panel.hint), `${vp.name}：面板开着时提示改口教「收起」，不再教方向键（「${panel.hint}」）`)
    check(panel.docW <= vp.width + 1, `${vp.name}：面板打开后无横向溢出（${panel.docW}/${vp.width}）`)
  }
  await page.screenshot({ path: `${SHOTS}/deck-mobile-panel-${vp.name}.png` })

  await page.evaluate(() => window.__mapStore.setState({ deckView: false }))
  await sleep(400)
}

check(errors.length === 0, `全程运行时错误 0 条${errors.length ? ' → ' + errors.slice(0, 3).join(' | ') : ''}`)
console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
await browser.close()
if (fail) process.exit(1)
