// WebGL 上下文丢失（Android 切后台、iOS 回收显存、桌面显卡重置都会发生）
//
// 跑法：先起 dev server，再 `node test/e2e/map3d-context-loss.mjs`
//
// 为什么单开一套：three.js 在上下文丢掉之后**不报错** —— 后续 render 全是空操作，
// 画面停在第 N 帧，而 HUD / 按钮 / 标签全都还在正常响应。玩家看到的是
// "3D 海图卡死了"，找不出哪儿坏了。这条用 `WEBGL_lose_context` 扩展**真的**把
// 上下文丢掉（不是派假事件），再验两件事：
//   ① 必须出现「画面被系统收走了」+ 重建按钮（而不是一帧不动的假画面）；
//   ② 点「重建画面」之后场景真的回来了（转视角提示重新挂上、overlay 消失）。
let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const SHOTS = process.env.SHOTS_DIR ?? '.workbuddy/shots'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

let pass = 0
const fails = []
const check = (ok, label) => { if (ok) { pass++; console.log('  ✓', label) } else { fails.push(label); console.log('  ✗ FAIL:', label) } }

const browser = await puppeteer.launch({
  executablePath: EDGE, headless: true,
  args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
})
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
await sleep(1200)

await page.evaluate(() => window.__mapStore.getState().setRenderMode('3d'))
for (let i = 0; i < 300; i++) {
  const loading = await page.evaluate(() => (document.body.innerText || '').includes('装配立体海图'))
  if (!loading) break
  await sleep(100)
}
await sleep(1200)

const before = await page.evaluate(() => ({
  canvases: document.querySelectorAll('canvas').length,
  hint: [...document.querySelectorAll('div')].some(d => d.children.length === 0 && /转视角/.test(d.textContent || '')),
}))
check(before.canvases >= 1, `3D 画面已就绪（canvas ${before.canvases} 个）`)
check(before.hint, '操作提示在（说明真的进了 ready，不是还在加载层）')

// 真的丢掉上下文
const lostOk = await page.evaluate(() => {
  const c = document.querySelector('canvas')
  const gl = c?.getContext('webgl2') || c?.getContext('webgl')
  const ext = gl?.getExtension('WEBGL_lose_context')
  if (!ext) return false
  ext.loseContext()
  return true
})
check(lostOk, '能拿到 WEBGL_lose_context 并丢掉上下文（这条测试不会假绿）')
await sleep(900)

const afterLoss = await page.evaluate(() => {
  const el = document.querySelector('[data-testid="map3d-context-lost"]')
  return { overlay: !!el, text: (el?.textContent || '').replace(/\s+/g, ' ').trim() }
})
check(afterLoss.overlay, '上下文丢失后出现说明层（不是一帧不动的假画面）')
check(/画面被系统收走/.test(afterLoss.text), `说明层写清了原因：「${afterLoss.text.slice(0, 40)}」`)
check(/2D/.test(afterLoss.text), '说明层给了另一条退路（切回 2D）')
await page.screenshot({ path: `${SHOTS}/map3d-ctx-lost.png` })

const rebuilt = await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find(b => (b.textContent || '').includes('重建画面'))
  if (!btn) return null
  const r = btn.getBoundingClientRect()
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
  btn.click()
  return { w: Math.round(r.width), h: Math.round(r.height), hitsSelf: !!(hit && (hit === btn || btn.contains(hit))) }
})
check(!!rebuilt, '有「重建画面」按钮')
check(rebuilt && rebuilt.hitsSelf, `按钮中心真的命中自己（${rebuilt?.w}×${rebuilt?.h}）`)

for (let i = 0; i < 400; i++) {
  const loading = await page.evaluate(() =>
    (document.body.innerText || '').includes('装配立体海图')
    || !!document.querySelector('[data-testid="map3d-context-lost"]'))
  if (!loading) break
  await sleep(100)
}
await sleep(1500)
const afterRebuild = await page.evaluate(() => ({
  overlay: !!document.querySelector('[data-testid="map3d-context-lost"]'),
  hint: [...document.querySelectorAll('div')].some(d => d.children.length === 0 && /转视角/.test(d.textContent || '')),
  canvases: document.querySelectorAll('canvas').length,
}))
check(!afterRebuild.overlay, '重建之后说明层撤掉了')
check(afterRebuild.hint, '重建之后场景真的回来了（操作提示重新挂上）')
check(afterRebuild.canvases <= before.canvases + 1, `没有堆叠出新画布（${before.canvases} → ${afterRebuild.canvases}）`)
await page.screenshot({ path: `${SHOTS}/map3d-ctx-rebuilt.png` })

check(errors.length === 0, `全程运行时错误 0 条${errors.length ? ' → ' + errors.slice(0, 2).join(' | ') : ''}`)

console.log(`\n结果：${pass} 通过 / ${fails.length} 失败`)
await browser.close()
if (fails.length) process.exit(1)
