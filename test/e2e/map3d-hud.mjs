// 3D 海图的 HUD 在手机横屏（844×390）里会不会互相压住。
//
// map3d-check 跑 1440 与 390 竖屏；而 844×390 是一个**混合档**：
// 应用按高度判成移动端（紧凑底栏），组件里的 `sm:` / `md:` 却按宽度生效（桌面变体）。
// 之前"手势提示被船上按钮压住"就是这么来的（320 上 top-14 → 10.5rem）。
// 这里量：提示胶囊 vs 右上按钮、提示文字是否触屏版、按钮是否 ≥32。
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

const browser = await puppeteer.launch({
  executablePath: EDGE, headless: true,
  args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
})
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push(e.message))

const VIEWPORTS = [
  { width: 844, height: 390, name: '844x390', mobile: true },
  { width: 390, height: 844, name: '390x844', mobile: true },
]

for (const vp of VIEWPORTS) {
  console.log(`\n===== ${vp.name} =====`)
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
      fleet: { ...s.fleet, gold: 500, currentPortId: 1, isSailing: false },
    })
    window.__mapStore.setState({ viewMode: 'chart', renderMode: '2d', recordsOpen: false })
    for (let i = 0; i < 20 && window.__dialogueStore?.getState?.().scriptId; i++) {
      window.__dialogueStore.getState().skip()
    }
  })
  await page.waitForSelector('[data-testid="map-mode-toggle"]', { visible: true, timeout: 30000 })
  await sleep(500)
  await page.evaluate(() => window.__mapStore.setState({ renderMode: '3d' }))
  await page.waitForSelector('canvas', { timeout: 60000 })
  // 等提示真的挂上（3D 首帧要编译着色器，别赌固定 sleep）
  await page.waitForFunction(
    () => [...document.querySelectorAll('div')].some(d => /转视角/.test(d.textContent || '') && d.children.length === 0),
    { timeout: 40000 },
  ).catch(() => {})
  await sleep(400)

  const r = await page.evaluate(() => {
    const W = innerWidth, H = innerHeight
    const rectOf = el => {
      const b = el.getBoundingClientRect()
      return { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) }
    }
    const overlap = (a, b) => a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b
    const hintEl = [...document.querySelectorAll('div')].find(d => /转视角/.test(d.textContent || '') && d.children.length === 0)
    const hint = hintEl ? rectOf(hintEl) : null
    // 顶栏附近所有可见按钮（船上 / 3D 海图 / 罗盘等）
    const btns = [...document.querySelectorAll('button')].filter(b => {
      const cs = getComputedStyle(b)
      if (cs.display === 'none' || cs.visibility === 'hidden') return false
      const rr = b.getBoundingClientRect()
      if (rr.width < 1 || rr.height < 1) return false
      if (rr.bottom < 0 || rr.top > H) return false
      if (b.closest('.leaflet-container')) return false
      return true
    }).map(b => ({ label: (b.innerText || b.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 12), ...rectOf(b) }))
    const small = btns.filter(b => Math.min(b.w, b.h) < 32)
    const hits = hint ? btns.filter(b => overlap(hint, b)) : []
    // 拇指区（底部 96px）内不该压着关键操作
    return {
      W, H, docWidth: document.documentElement.scrollWidth,
      hint, hintText: hintEl?.textContent?.trim() || '',
      btns, small, hits: hits.map(h => h.label),
      canvas: !!document.querySelector('canvas'),
    }
  })

  check(r.canvas, `${vp.name}：3D canvas 已挂载`)
  check(!!r.hint, `${vp.name}：操作提示在（「${r.hintText}」${JSON.stringify(r.hint)}）`)
  check(r.hintText.includes('单指') || r.hintText.includes('拖拽'), `${vp.name}：提示是可用手势版（「${r.hintText}」）`)
  check(r.hits.length === 0, `${vp.name}：提示胶囊不被按钮压住${r.hits.length ? ' → ' + r.hits.join('、') : ''}`)
  check(!!r.hint && r.hint.l >= 0 && r.hint.r <= r.W + 1, `${vp.name}：提示胶囊在屏宽内（${r.hint?.l}~${r.hint?.r}/${r.W}）`)
  check(r.small.length === 0, `${vp.name}：可见按钮均 ≥32px${r.small.length ? ' → ' + r.small.map(b => `${b.label}${b.w}×${b.h}`).join('、') : ''}`)
  check(r.docWidth <= r.W + 1, `${vp.name}：无横向溢出（${r.docWidth}/${r.W}）`)
  console.log('   · 按钮', JSON.stringify(r.btns.filter(b => b.t < 140).map(b => `${b.label}@${b.l},${b.t}`)))
  await page.screenshot({ path: `${SHOTS}/map3d-hud-${vp.name}.png` })

  await page.evaluate(() => window.__mapStore.setState({ renderMode: '2d' }))
  await sleep(600)
}

check(errors.length === 0, `全程运行时错误 0 条${errors.length ? ' → ' + errors.slice(0, 3).join(' | ') : ''}`)
console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
await browser.close()
if (fail) process.exit(1)
