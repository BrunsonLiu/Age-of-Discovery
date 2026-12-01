// 地图失败态恢复：贴图失败、3D chunk 下载失败、WebGL 上下文丢失。
//
// 这三条走的是不同代码路径：
//  ① 贴图失败由 Map3DView 自己的 boot().catch 接住；
//  ② chunk 下载失败发生在组件外部，只能由 MapView 的 ErrorBoundary 接住；
//  ③ 上下文丢失不是异常，而是 WebGL 的独立状态机。
// 每条都必须给玩家真实可点的退路，且不能把 URL / WebGL 原文抛到脸上。
let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const SHOTS = process.env.SHOTS_DIR ?? '.workbuddy/shots'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

let pass = 0
const fails = []
const check = (ok, label) => {
  if (ok) { pass++; console.log('  ✓', label) }
  else { fails.push(label); console.log('  ✗ FAIL:', label) }
}

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: true,
  args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
})
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push(e.message))

// 关掉后台预取，保证「chunk 失败」场景里模块此前真的没被下载过。
await page.evaluateOnNewDocument(() => {
  Object.defineProperty(navigator, 'connection', {
    configurable: true,
    value: { saveData: true, effectiveType: '4g' },
  })
})

let blockTexture = false
let blockChunk = false
await page.setRequestInterception(true)
page.on('request', req => {
  const url = req.url()
  if (blockTexture && url.includes('/data/painted-sea.webp')) return req.abort()
  if (blockChunk && url.includes('/src/components/map3d/Map3DView.tsx')) return req.abort()
  return req.continue()
})

async function resetToPlaying() {
  await page.setViewport({ width: 1280, height: 800 })
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 90000 })
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
  await page.reload({ waitUntil: 'networkidle2', timeout: 90000 })
  await page.waitForSelector('[data-testid="map-mode-toggle"]', { visible: true, timeout: 30000 })
  await page.evaluate(async () => {
    const { DIALOGUE_SCRIPTS } = await import('/Age-of-Discovery/src/utils/dialogue.ts')
    window.__gameStore.setState({ dialogueSeen: DIALOGUE_SCRIPTS.map(s => s.id) })
    window.__gameStore.getState().initGame?.('navigator', 'voyage', 'spain')
    window.__gameStore.setState({ gamePhase: 'playing', currentEvent: null })
    window.__gameStore.getState().skipTutorial?.()
  })
  for (let i = 0; i < 10; i++) {
    if (!(await page.evaluate(() => !!window.__dialogueStore?.getState?.().scriptId))) break
    await page.evaluate(() => window.__dialogueStore?.getState?.().skip?.())
    await sleep(140)
  }
  await page.waitForFunction(() => !!document.querySelector('.leaflet-container'), { timeout: 30000 })
  await sleep(500)
}

async function waitForTestId(id, timeout = 60000) {
  await page.waitForFunction(
    testId => !!document.querySelector(`[data-testid="${testId}"]`),
    { timeout },
    id,
  )
}

async function inspectButton(id) {
  return page.evaluate(testId => {
    const el = document.querySelector(`[data-testid="${testId}"]`)
    if (!el) return null
    const r = el.getBoundingClientRect()
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    return {
      text: (el.textContent || '').replace(/\s+/g, ' ').trim(),
      width: Math.round(r.width),
      height: Math.round(r.height),
      hitsSelf: !!hit && (hit === el || el.contains(hit)),
    }
  }, id)
}

async function clickTestId(id) {
  const info = await inspectButton(id)
  if (!info || !info.hitsSelf) {
    throw new Error(`按钮不可点：${id} → ${JSON.stringify(info)}`)
  }
  const point = await page.evaluate(testId => {
    const r = document.querySelector(`[data-testid="${testId}"]`).getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }, id)
  await page.mouse.click(point.x, point.y)
  return info
}

async function waitFor3dReady() {
  await page.waitForFunction(() => {
    const text = document.body.innerText || ''
    return !text.includes('装配立体海图')
      && !document.querySelector('[data-testid="map3d-load-error"]')
      && !document.querySelector('[data-testid="map3d-context-lost"]')
      && !document.querySelector('[data-testid="map-error"]')
      && /转视角/.test(text)
      && document.querySelectorAll('canvas').length >= 1
  }, { timeout: 90000 })
  await sleep(500)
}

async function waitFor2dReady() {
  await page.waitForFunction(() => {
    const mode = window.__mapStore?.getState?.().renderMode
    return mode === '2d'
      && !!document.querySelector('.leaflet-container')
      && !document.querySelector('[data-testid="map-error"]')
      && !document.querySelector('[data-testid="map3d-load-error"]')
      && !document.querySelector('[data-testid="map3d-context-lost"]')
  }, { timeout: 60000 })
  await sleep(500)
}

await resetToPlaying()

// ① 组件内部失败：阻断 3D 必需贴图，验证友好说明 + 重试真的重建场景。
blockTexture = true
await page.evaluate(() => window.__mapStore.getState().setRenderMode('3d'))
await waitForTestId('map3d-load-error')
const textureError = await page.evaluate(() => {
  const el = document.querySelector('[data-testid="map3d-load-error"]')
  return { text: (el?.textContent || '').replace(/\s+/g, ' ').trim() }
})
check(/立体海图暂时无法装配/.test(textureError.text), '贴图失败时显示玩家能看懂的标题')
check(/航程与存档不会丢失/.test(textureError.text), '贴图失败时明确承诺进度安全')
check(!/painted-sea|https?:|WebGL|Failed to fetch/i.test(textureError.text), '贴图失败不暴露 URL / 技术错误原文')
const textureRetry = await inspectButton('map3d-retry')
const textureFallback = await inspectButton('map3d-use-2d')
check(!!textureRetry && textureRetry.width >= 32 && textureRetry.height >= 32 && textureRetry.hitsSelf,
  `内部失败「重试」热区真实可点（${textureRetry?.width}×${textureRetry?.height}）`)
check(!!textureFallback && textureFallback.width >= 32 && textureFallback.height >= 32 && textureFallback.hitsSelf,
  `内部失败「切回 2D」热区真实可点（${textureFallback?.width}×${textureFallback?.height}）`)
await page.screenshot({ path: `${SHOTS}/map3d-load-error.png` })

blockTexture = false
await clickTestId('map3d-retry')
await waitFor3dReady()
check(true, '解除贴图故障后，点重试确实重新装配出 3D 场景')
await page.screenshot({ path: `${SHOTS}/map3d-load-error-recovered.png` })

// ③ 上下文丢失：新加的 2D 退路必须真的把玩家送回 Leaflet。
const lostOk = await page.evaluate(() => {
  const c = document.querySelector('canvas')
  const gl = c?.getContext('webgl2') || c?.getContext('webgl')
  const ext = gl?.getExtension('WEBGL_lose_context')
  if (!ext) return false
  ext.loseContext()
  return true
})
check(lostOk, '能真的丢掉 WebGL 上下文（这条不会假绿）')
await waitForTestId('map3d-context-lost')
const lostFallback = await inspectButton('map3d-use-2d')
check(!!lostFallback && lostFallback.width >= 32 && lostFallback.height >= 32 && lostFallback.hitsSelf,
  `上下文丢失层「切回 2D」热区真实可点（${lostFallback?.width}×${lostFallback?.height}）`)
await clickTestId('map3d-use-2d')
await waitFor2dReady()
check(true, '上下文丢失后切回 2D，Leaflet 海图恢复可用')

// ② 懒加载失败：阻断 Map3DView 模块本身，验证外层边界 + 2D 退路。
await resetToPlaying()
blockChunk = true
await page.evaluate(() => window.__mapStore.getState().setRenderMode('3d'))
await waitForTestId('map-error')
const chunkError = await page.evaluate(() => {
  const el = document.querySelector('[data-testid="map-error"]')
  return { text: (el?.textContent || '').replace(/\s+/g, ' ').trim() }
})
check(/海图暂时没能展开/.test(chunkError.text), 'chunk 下载失败时显示友好标题')
check(/航程与存档不会丢失/.test(chunkError.text), 'chunk 失败时明确承诺进度安全')
check(!/Failed to fetch|https?:|Map3DView\.tsx/i.test(chunkError.text), 'chunk 失败不暴露模块 URL / 技术错误原文')
const chunkRetry = await inspectButton('map-error-retry')
const chunkFallback = await inspectButton('map-error-use-2d')
check(!!chunkRetry && chunkRetry.width >= 32 && chunkRetry.height >= 32 && chunkRetry.hitsSelf,
  `外层失败「重新装载」热区真实可点（${chunkRetry?.width}×${chunkRetry?.height}）`)
check(!!chunkFallback && chunkFallback.width >= 32 && chunkFallback.height >= 32 && chunkFallback.hitsSelf,
  `外层失败「切回 2D」热区真实可点（${chunkFallback?.width}×${chunkFallback?.height}）`)
await page.screenshot({ path: `${SHOTS}/map-chunk-error.png` })
await clickTestId('map-error-use-2d')
await waitFor2dReady()
check(true, 'chunk 失败后切回 2D，游戏继续可玩')

// 再失败一次，验证「重新装载」会创建新的 lazy 实例，而不是反复命中缓存的 rejected promise。
await resetToPlaying()
blockChunk = true
await page.evaluate(() => window.__mapStore.getState().setRenderMode('3d'))
await waitForTestId('map-error')
blockChunk = false
await clickTestId('map-error-retry')
await waitFor3dReady()
check(true, '解除 chunk 故障后，点重新装载确实重新 import 并进入 3D')
await page.screenshot({ path: `${SHOTS}/map-chunk-error-recovered.png` })

const expectedChunkErrors = errors.filter(e => /Failed to fetch dynamically imported module/.test(e))
const unexpectedErrors = errors.filter(e => !/Failed to fetch dynamically imported module/.test(e))
check(expectedChunkErrors.length >= 2, `chunk 故障确实击中了动态 import（${expectedChunkErrors.length} 条预期错误）`)
check(unexpectedErrors.length === 0, `非预期运行时错误 0 条${unexpectedErrors.length ? ' → ' + unexpectedErrors.slice(0, 3).join(' | ') : ''}`)

console.log(`\n结果：${pass} 通过 / ${fails.length} 失败`)
await browser.close()
if (fails.length) process.exit(1)
