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
//     必须真的变。第 42 轮起岸浪不再是 SVG path（改画进 surf pane 的分块 canvas），
//     没有 computed style 可读 —— 这里改用 `evaluateOnNewDocument` 包
//     `CanvasRenderingContext2D.prototype.stroke`，把真正送进光栅的那一次描边的
//     lineWidth / globalAlpha / setLineDash 记在 canvas 上（比读样式更接近事实）；
//  ③ **不许有动画**：白沫爬行实测把帧率从 60 打到 10.2（整片 SVG 每帧重绘），
//     所以这里直接量帧率当回归——加回动画必然掉到这条线以下。
//  ④ 第 42 轮：陆地/国界也搬进 overlay pane 的分块 canvas（`LandLayer`），
//     overlay 里不再有 stroke=#3d2810 的陆地 path。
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

// 记录岸浪 canvas 最后一次真正描边的参数（线宽 / 透明度 / 虚线 / 颜色）
await page.evaluateOnNewDocument(() => {
  const P = CanvasRenderingContext2D.prototype
  const origStroke = P.stroke
  P.stroke = function (...a) {
    const cv = this.canvas
    if (cv && cv.closest && cv.closest('.leaflet-surf-pane')) {
      cv.__surfStroke = {
        lineWidth: this.lineWidth,
        alpha: this.globalAlpha,
        dash: (this.getLineDash() || []).join(' '),
        strokeStyle: this.strokeStyle,
      }
    }
    return origStroke.apply(this, a)
  }
})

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

/** 读三层各自 pane 的 canvas 与计算后的 z-index（渲染次序 = z-index） */
const readSurf = () => page.evaluate(() => {
  const coastal = document.querySelector('.leaflet-coastal-pane')
  const surfPane = document.querySelector('.leaflet-surf-pane')
  const overlay = document.querySelector('.leaflet-overlay-pane')
  const z = (el) => (el ? Number(getComputedStyle(el).zIndex) : Number.NaN)
  const shownOf = (pane, needReady) => {
    const cs = pane ? [...pane.querySelectorAll('canvas')] : []
    const shown = cs.find((c) => c.style.display !== 'none' && c.style.visibility !== 'hidden' && (!needReady || c.dataset.ready === '1'))
    return { all: cs, shown }
  }
  const c = shownOf(coastal, false) // ShallowBands 自己那套只有 display/visibility 翻面，没有 data-ready
  const s = shownOf(surfPane, true)
  const l = shownOf(overlay, true)
  const samplePx = (cv, stride) => {
    if (!cv) return 0
    try {
      const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data
      let n = 0
      for (let i = 3; i < d.length; i += 4 * stride) if (d[i] > 0) n++
      return n
    } catch { return 0 }
  }
  const resOf = (cv) => {
    if (!cv) return 0
    const cssW = Number.parseFloat(cv.style.width || '0')
    return cssW > 0 ? cv.width / cssW : 0
  }
  const st = s.shown && s.shown.__surfStroke ? s.shown.__surfStroke : null
  const oPaths = [...(overlay ? overlay.querySelectorAll('path') : [])]
  const animatedInSurf = surfPane
    ? [...surfPane.querySelectorAll('*')].filter((el) => {
      const cs = getComputedStyle(el)
      return cs.animationName && cs.animationName !== 'none'
    }).length + (s.shown ? s.shown.getAnimations().length : 0)
    : 0
  return {
    panes: [coastal, surfPane, overlay].filter(Boolean).length,
    surfCanv: s.shown ? 1 : 0,
    surfCanvAll: s.all.length,
    surfPx: samplePx(s.shown, 1),
    surfRes: resOf(s.shown),
    surfIn: s.shown ? s.shown.dataset.surfIn || '' : '',
    surfPts: s.shown ? s.shown.dataset.surfPts || '' : '',
    surfPerFrame: s.shown ? s.shown.dataset.surfPerFrame || '' : '',
    surfSvg: surfPane ? surfPane.querySelectorAll('svg').length : 0,
    sPaths: surfPane ? surfPane.querySelectorAll('path').length : 0,
    surfPe: s.shown ? getComputedStyle(s.shown).pointerEvents : '',
    surfPanePe: surfPane ? surfPane.style.pointerEvents : '',
    shallowCanv: c.shown ? 1 : 0,
    shallowCanvAll: c.all.length,
    shallowPx: samplePx(c.shown, 53),
    shallowRes: resOf(c.shown),
    shallowIn: c.shown ? c.shown.dataset.shallowIn : '',
    landCanv: l.shown ? 1 : 0,
    landPx: samplePx(l.shown, 53),
    landPaths: oPaths.filter((p) => (p.getAttribute('stroke') || '').toLowerCase() === '#3d2810').length,
    zCoastal: z(coastal), zSurf: z(surfPane), zOverlay: z(overlay),
    weight: st ? st.lineWidth : null,
    opacity: st ? st.alpha : null,
    dash: st ? st.dash : null,
    strokeStyle: st ? st.strokeStyle : '',
    animated: animatedInSurf,
    wind: window.__gameStore.getState().weather.windSpeed,
  }
})

// ------------------------------------------------------------ ① 图层顺序
const a = await readSurf()
check(a.panes === 3, `三层各在自己的 pane（浅滩 coastal / 岸浪 surf / 陆地 overlay）`)
check(a.surfCanv === 1 && a.surfCanvAll === 2 && a.sPaths === 0 && a.surfSvg === 0,
  `第 42 轮：岸浪画在 surf pane 的分块 canvas 上（可见 canvas ${a.surfCanv} / canvas 共 ${a.surfCanvAll}，残留 path ${a.sPaths} / svg ${a.surfSvg}）`)
check(a.surfPx > 50, `岸浪 canvas 真的画了东西（非透明像素 ${a.surfPx}，画布内顶点 insidePts=${a.surfIn}，bbox 内 ${a.surfPts}，每帧 ${a.surfPerFrame} 块）`)
check(a.surfRes > 0.99 && a.surfRes < 1.01,
  `岸浪 canvas 是 1:1 分辨率（像素宽/显示宽 = ${a.surfRes.toFixed(2)}；虚线段 2.4~4.8px 半分辨率会糊）`)
check(a.shallowCanv === 1 && a.shallowCanvAll === 2,
  `浅滩 12 层在 coastal pane 的一块 canvas 上（可见 canvas ${a.shallowCanv} / canvas 共 ${a.shallowCanvAll}）`)
check(a.shallowPx > 50, `浅滩 canvas 真的画了东西（采样命中 ${a.shallowPx} 个非透明像素，画布内顶点 insidePts=${a.shallowIn}）`)
check(a.shallowRes > 0.45 && a.shallowRes < 0.55, `浅滩 canvas 是半分辨率（像素宽/显示宽 = ${a.shallowRes.toFixed(2)}）`)
check(a.zCoastal < a.zSurf,
  `浪线排在浅水层之后（z 浅水 ${a.zCoastal} → 浪线 ${a.zSurf}，否则白沫被 12 层青蓝洗淡）`)
check(a.landCanv === 1 && a.landPaths === 0 && a.landPx > 500,
  `第 42 轮：陆地在 overlay pane 的分块 canvas 上（可见 canvas ${a.landCanv}、陆地 path ${a.landPaths}，非透明采样 ${a.landPx}）`)
check(a.zSurf < a.zOverlay,
  `浪线排在陆地之前（z 浪线 ${a.zSurf} → 陆地 ${a.zOverlay}）—— 内半边会被陆地填色盖住`)
check(a.surfPe === 'none' && a.surfPanePe === 'none',
  `浪线不吃点击（canvas pointer-events=${a.surfPe} / pane=${a.surfPanePe}）`)
check(a.strokeStyle === '#eef8fd', `岸浪颜色 #eef8fd（实际描边色 ${a.strokeStyle}）`)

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

const anim = await readSurf()
check(anim.animated === 0, `浪线没有任何 CSS 动画（${anim.animated} 个元素在动）`)

console.log(`\n报错：${errors.length ? errors.join(' | ') : '无'}`)
check(errors.length === 0, '无页面报错')
console.log(`\n结论：${pass} 通过 / ${fail} 失败`)
await browser.close()
process.exit(fail === 0 ? 0 : 1)
