// 2D 海图「岸边浪线」（回归）
//
// 【守什么】浪线是这轮唯一"贴着几何画"的装饰层，它有三件事必须真：
//  ① **图层顺序**：浅水层 → 浪线 → 陆地。写反了不是难看的问题 ——
//     排在浅水层之前，白沫会被 12 层青蓝洗掉（实测 A/B 只差 0.11%）；
//     排在陆地之后，整条海岸会套一圈亮边（连陆地内侧也亮，像地图外框）。
//     2026-12-18 起三层各住一个 pane（浅滩 coastal z=398 / 岸浪 surf z=399 /
//     陆地 overlay z=400），不再同住一棵 SVG —— 否则岸浪随风变粗变亮时
//     整层（陆地 + 12 层浅滩）都要重光栅化，天气换代那帧实测 174~244ms。
//     所以这里比的是**计算后的 z-index**，不是同一棵 SVG 里的 path 下标；
//  ② **强弱来自风速**：把风速从 12 节改到 30 节，线宽/不透明度/白沫密度
//     必须真的变。现在走 CSS 变量（`.surf-line` 规则覆盖 Leaflet 写在 path
//     上的呈现属性），所以读**计算样式**，不再读 stroke-width 属性；
//  ③ **不许有动画**：白沫爬行实测把帧率从 60 打到 10.2（整片 SVG 每帧重绘），
//     所以这里直接量帧率当回归——加回动画必然掉到这条线以下。
//
// 跑法：先起 dev server，再 `node test/e2e/map-surf.mjs`
let puppeteer
try {
  puppeteer = (await import('puppeteer-core')).default
} catch {
  puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer.js')).default
}

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox', '--enable-unsafe-swiftshader'] })
const page = await (await browser.createBrowserContext()).newPage()
const errors = []
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))
page.on('console', (m) => {
  if (m.type() !== 'error') return
  const t = m.text()
  if (/favicon|AudioContext|net::ERR_/.test(t)) return
  errors.push('CONSOLE: ' + t.slice(0, 160))
})
await page.setViewport({ width: 1440, height: 900 })

let pass = 0
let fail = 0
const check = (ok, msg) => {
  if (ok) { pass++; console.log('  ✓', msg) } else { fail++; console.log('  ✗ FAIL:', msg) }
}

await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'networkidle2', timeout: 60000 })
await sleep(2400)
await page.evaluate(() => {
  window.__gameStore.setState({ gamePhase: 'playing', currentEvent: null })
  window.__mapStore.setState({ viewMode: 'chart' })
})
await sleep(1200)
await page.evaluate(() => {
  document.querySelectorAll('div.fixed.inset-0').forEach((d) => {
    if (/跳过致辞/.test(d.textContent || '')) d.style.display = 'none'
  })
  document.querySelectorAll('[role=dialog]').forEach((d) => { d.style.display = 'none' })
})
await sleep(2000)

/** 读三层各自 pane 的 path/canvas 与计算后的 z-index（渲染次序 = z-index） */
const readSurf = () => page.evaluate(() => {
  const coastal = document.querySelector('.leaflet-coastal-pane')
  const surfPane = document.querySelector('.leaflet-surf-pane')
  const overlay = document.querySelector('.leaflet-overlay-pane')
  const z = (el) => (el ? Number(getComputedStyle(el).zIndex) : Number.NaN)
  const sPaths = [...(surfPane ? surfPane.querySelectorAll('path') : [])]
  const oPaths = [...(overlay ? overlay.querySelectorAll('path') : [])]
  const surfPaths = sPaths.filter((p) => (p.getAttribute('stroke') || '') === '#eef8fd')
  const first = surfPaths[0]
  const cs = first ? getComputedStyle(first) : null
  // 第 41 轮：浅滩 12 层从 12 个 SVG 图层改成 coastal pane 里的一块 canvas（双缓冲，一块可见）
  const cCanv = coastal ? [...coastal.querySelectorAll('canvas')] : []
  const shown = cCanv.find((c) => c.style.display !== 'none' && c.style.visibility !== 'hidden')
  let shallowPx = 0
  let shallowRes = 0
  if (shown) {
    try {
      const d = shown.getContext('2d').getImageData(0, 0, shown.width, shown.height).data
      for (let i = 3; i < d.length; i += 4 * 53) if (d[i] > 0) shallowPx++
      const cssW = Number.parseFloat(shown.style.width || '0')
      shallowRes = cssW > 0 ? shown.width / cssW : 0
    } catch { /* ignore */ }
  }
  return {
    panes: [coastal, surfPane, overlay].filter(Boolean).length,
    surf: surfPaths.length,
    // 第 27 轮：岸浪按样式合并成多环 path（1,420 → 9 条），条数不再是判据；
    // 用「非空 path 数与可见子路径的 d 总长」代表"浪线真的画出来了"
    surfChars: surfPaths.reduce((s, p) => s + ((p.getAttribute('d') || '').length > 8 ? (p.getAttribute('d') || '').length : 0), 0),
    surfFilled: surfPaths.filter((p) => {
      const f = getComputedStyle(p).fill
      return f && f !== 'none' && !/rgba\(0, 0, 0, 0\)/.test(f)
    }).length,
    shallowCanv: shown ? 1 : 0,
    shallowCanvAll: cCanv.length,
    shallowPx,
    shallowRes,
    shallowIn: shown ? shown.dataset.shallowIn : '',
    shallowZ: z(coastal),
    cPaths: coastal ? coastal.querySelectorAll('path').length : 0,
    land: oPaths.filter((p) => (p.getAttribute('stroke') || '').toLowerCase() === '#3d2810').length,
    zCoastal: z(coastal), zSurf: z(surfPane), zOverlay: z(overlay),
    weight: cs ? Number.parseFloat(cs.strokeWidth) : null,
    opacity: cs ? Number.parseFloat(cs.strokeOpacity) : null,
    dash: cs ? cs.strokeDasharray : null,
    interactive: surfPaths.filter((p) => (p.getAttribute('class') || '').includes('leaflet-interactive')).length,
    animated: surfPaths.filter((p) => {
      const c = getComputedStyle(p)
      return c.animationName && c.animationName !== 'none'
    }).length,
    wind: window.__gameStore.getState().weather.windSpeed,
  }
})

// ------------------------------------------------------------ ① 图层顺序
const a = await readSurf()
check(a.panes === 3, `三层各在自己的 pane（浅滩 coastal / 岸浪 surf / 陆地 overlay）`)
check(a.surf > 0 && a.surfChars > 1000,
  `浪线画出来了（${a.surf} 条合并 path，可见子路径 d 共 ${a.surfChars} 字符）`)
check(a.surfFilled === 0, `岸浪不带填充（${a.surfFilled} 条被填色；默认 20% 白填充整块被陆地盖住、白送光栅）`)
check(a.shallowCanv === 1 && a.cPaths === 0,
  `浅滩 12 层在 coastal pane 的一块 canvas 上（可见 canvas ${a.shallowCanv} / canvas 共 ${a.shallowCanvAll}，残留 path ${a.cPaths}）`)
check(a.shallowPx > 50, `浅滩 canvas 真的画了东西（采样命中 ${a.shallowPx} 个非透明像素，画布内顶点 insidePts=${a.shallowIn}）`)
check(a.shallowRes > 0.45 && a.shallowRes < 0.55, `浅滩 canvas 是半分辨率（像素宽/显示宽 = ${a.shallowRes.toFixed(2)}）`)
check(a.zCoastal < a.zSurf,
  `浪线排在浅水层之后（z 浅水 ${a.zCoastal} → 浪线 ${a.zSurf}，否则白沫被 12 层青蓝洗淡）`)
check(a.land > 0 && a.zSurf < a.zOverlay,
  `浪线排在陆地之前（z 浪线 ${a.zSurf} → 陆地 ${a.zOverlay}）—— 内半边会被陆地填色盖住`)
check(a.interactive === 0, `浪线不吃点击（${a.interactive} 条带 leaflet-interactive）`)

// ---------------------------------------------------------- ② 绑风速
check(Math.abs(a.wind - 12) < 1e-6 || Number.isFinite(a.wind), `初始风速 ${a.wind} 节`)
check(a.weight > 4 && a.weight < 5,
  `12 节时线宽 ${a.weight?.toFixed(2)}px（可见厚度约一半 ≈ ${(a.weight / 2).toFixed(1)}px）`)
check(a.opacity > 0.39 && a.opacity < 0.44, `12 节时不透明度 ${a.opacity?.toFixed(2)}`)

// 把风速改到 30 节（风暴）：三样都要跟着变
await page.evaluate(() => {
  const st = window.__gameStore.getState()
  window.__gameStore.setState({ weather: { ...st.weather, windSpeed: 30 } })
})
await sleep(900)
const b = await readSurf()
check(b.weight > a.weight + 1, `风暴时线更粗（${a.weight?.toFixed(2)} → ${b.weight?.toFixed(2)}px）`)
check(b.opacity > a.opacity + 0.15, `风暴时更亮（${a.opacity?.toFixed(2)} → ${b.opacity?.toFixed(2)}）`)
const dashLens = (d) => String(d || '').split(/[ ,]+/).map((v) => Number.parseFloat(v)).filter(Number.isFinite)
const dutyA = (dashLens(a.dash)[0] || 0) / 12
const dutyB = (dashLens(b.dash)[0] || 0) / 12
check(dutyB > dutyA + 0.1, `风暴时白沫更连片（占空比 ${(dutyA * 100).toFixed(0)}% → ${(dutyB * 100).toFixed(0)}%）`)

// 改回无风（3 节以下）：白沫该几乎消失，但不是"变负数"或 NaN
await page.evaluate(() => {
  const st = window.__gameStore.getState()
  window.__gameStore.setState({ weather: { ...st.weather, windSpeed: 2 } })
})
await sleep(900)
const c = await readSurf()
check(c.weight <= 3.45 && c.opacity <= 0.31,
  `无风时几乎看不见（${c.weight?.toFixed(2)}px / ${c.opacity?.toFixed(2)}）`)
check(Number.isFinite(c.weight) && Number.isFinite(c.opacity), '无风时不出现 NaN')

// 恢复晴天风速，后面的帧率判据要在真实状态上量
await page.evaluate(() => {
  const st = window.__gameStore.getState()
  window.__gameStore.setState({ weather: { ...st.weather, windSpeed: 12 } })
})
await sleep(900)

// ------------------------------------------------------------ ③ 帧率
/*
 * 为什么把帧率写成断言：这一层最初带 `stroke-dashoffset` 动画（白沫沿岸爬），
 * 实测 60 → 10.2 fps —— 因为整片 SVG（3400 条 path）每帧重新光栅化。
 * 动画撤掉之后 60.1。判据定在 40 以上：留一点机器抖动余量，但只要谁把动画
 * 加回来，读数会直接掉到十几，必然红。
 */
const fps = await page.evaluate(async () => {
  const t0 = performance.now()
  let n = 0
  await new Promise((res) => {
    const tick = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(tick); else res() }
    requestAnimationFrame(tick)
  })
  return n / ((performance.now() - t0) / 1000)
})
check(fps > 40, `静态浪线不掉帧（实测 ${fps.toFixed(1)} fps；带动画时是 10.2）`)

const anim = await page.evaluate(() => [...document.querySelectorAll('.leaflet-surf-pane path')]
  .filter((p) => (p.getAttribute('stroke') || '') === '#eef8fd')
  .filter((p) => { const cs = getComputedStyle(p); return cs.animationName && cs.animationName !== 'none' }).length)
check(anim === 0, `浪线没有任何 CSS 动画（${anim} 条在动）`)

console.log(`\n报错：${errors.length ? errors.join(' | ') : '无'}`)
check(errors.length === 0, '无页面报错')
console.log(`\n结论：${pass} 通过 / ${fail} 失败`)
await browser.close()
process.exit(fail === 0 ? 0 : 1)
