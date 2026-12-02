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

  await page.evaluate(() => window.__mapStore.setState({ deckView: false }))
  await sleep(400)
}

check(errors.length === 0, `全程运行时错误 0 条${errors.length ? ' → ' + errors.slice(0, 3).join(' | ') : ''}`)
console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
await browser.close()
if (fail) process.exit(1)
