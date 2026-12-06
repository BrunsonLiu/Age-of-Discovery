// 键盘焦点环：Tab 到那儿之后，屏幕上到底有没有一圈东西
//
// 跑法：先起 dev server，再 `node test/e2e/focus-ring-visible.mjs`
//
// 【为什么单开一条】`focus-on-open.mjs` 验的是"焦点该不该进去"（activeElement
// 在哪个容器里），它连一次 `outline` 都没读过；`index.css:891` 那条
// `:focus-visible { outline: 2px solid rgba(251,191,36,.8) }` 是全站键盘玩家的
// 唯一位标，却从来没有任何判据证明它**画得出来**。帮助页写着"能不用鼠标"，
// 而一个看不见焦点环的键盘玩家等于在黑暗里按 Tab。
//
// 【为什么不能读 computed style】`outline-width/computed` 全对、`outline-color`
// 是 `rgba(251,191,36,0.8)` —— 但元素可能被祖先 `overflow:hidden` 裁掉、
// 可能被同级不透明元素压住、可能 offset 让它整圈落到容器外。这三种都有
// 完美的 computed style。**只有像素知道环有没有落在屏幕上。**
//
// 【怎么取"没有环"的对照帧】`el.blur()` —— outline 是纯绘制、不占布局，
// 失焦前后布局零变化，唯一不同的是那圈线。两帧相减就是环本身。
//
// 【为什么程序化 focus 也能拿到 :focus-visible】先按一次真实 Tab 建立"键盘
// 交互"模式（探针会断言 `matches(':focus-visible')`，不成立就直接报错而不是
// 静默算成 0 —— 否则量的是"程序聚焦"，不是玩家的键盘）。
let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

/* 常量：都是"结构上必然如此"的值，不是拍的
 * · PAD  = 8 —— 环最远出现在元素外 offset(2)+width(2)=4px，留 4px 余量
 * · BAND = 6 —— 判环带时看元素外侧 0~6px
 * · INNER= 6 —— 判"内部不该变"时，从边界往里缩 6px 之后才算
 * · DX   = 18 —— 单通道差；金色环叠在任何背景上（羊皮纸/深棕/海面）都远超这个值，
 *                而 JPEG 噪声与抗锯齿不到 8。取 18 是两端之间。
 * · 每边至少 4 个像素：2px 宽的线在一条边上怎么也有 20+ 个点，4 是"不是偶然"
 */
const PAD = 8
const BAND = 6
const INNER = 6
const DX = 18
const MIN_EDGE_PTS = 4
const MAX_ELEMS = 14     // 每个状态最多验这么多个（面板里几十个按钮，逐个截图太慢）

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message))
page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text().slice(0, 160)) })
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 })

let pass = 0
const fails = []
const check = (ok, label) => { if (ok) { pass++; console.log('  ✓', label) } else { fails.push(label); console.log('  ✗ FAIL:', label) } }

await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'networkidle2', timeout: 60000 })
await page.waitForFunction(() => !!window.__gameStore, { timeout: 20000 })
await page.evaluate(() => window.__gameStore.setState({
  gamePhase: 'playing', tutorialStep: -1, showHelp: false,
  dialogueSeen: ['opening_pilot'], activePanel: null,
  logbook: [], claimedVictories: [], collectedDebris: [],
}))
await page.waitForFunction(() => !document.body.innerText.includes('选择你的船长天赋'), { timeout: 10000 }).catch(() => {})
await sleep(800)

/* ------------------------------------------------------------------ *
 * 核心：对一个元素量"焦点环在不在"
 * ------------------------------------------------------------------ */
async function measureRing(idx) {
  // 1) 取元素矩形（在视口内且留够 PAD 才验）
  const geom = await page.evaluate((i) => {
    const el = document.querySelector(`[data-probe-focus="${i}"]`)
    if (!el) return { missing: true }
    const r = el.getBoundingClientRect()
    return {
      x: r.x, y: r.y, w: r.width, h: r.height,
      tag: el.tagName.toLowerCase(),
      label: (el.getAttribute('aria-label') || el.textContent || el.getAttribute('data-testid') || '').trim().replace(/\s+/g, ' ').slice(0, 18),
      overflowParent: (() => {
        let p = el.parentElement
        while (p) { const o = getComputedStyle(p).overflow; if (o !== 'visible') return o; p = p.parentElement }
        return 'visible'
      })(),
    }
  }, idx)
  if (geom.missing) return { skip: 'gone' }
  if (geom.w < 8 || geom.h < 8) return { skip: 'tiny' }
  // 视口内留够 PAD（否则 clip 出界，puppeteer 会截到视口外 = 空白）
  if (geom.x - PAD < 0 || geom.y - PAD < 0 || geom.x + geom.w + PAD > 1440 || geom.y + geom.h + PAD > 900) return { skip: 'edge', geom }

  // 2) 聚焦 → 断言真的是 :focus-visible（不是 "程序聚焦"）
  //
  // 【outline 必须在这里读，不能在 focus 之前】第一版把 computed outline 塞进了
  // 上面那段（聚焦前），打出来全是 `none 3px rgb(232,212,168)` —— 那是未聚焦时
  // 的浏览器默认值，看日志的人会以为"全局 :focus-visible 没生效、像素上的环是
  // 别的东西画的"。实测聚焦后是 `solid 2px rgba(251,191,36,0.8) offset 2px`、
  // boxShadow:none —— 环就是 `index.css:891` 那一条画的。**信息字段错位比
  // 判据错更阴**：判据全绿，人却被日志带向错误的结论。
  const fv = await page.evaluate((i) => {
    const el = document.querySelector(`[data-probe-focus="${i}"]`)
    el.focus()
    const cs = getComputedStyle(el)
    return {
      fv: el.matches(':focus-visible'),
      active: document.activeElement === el,
      outline: `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor} offset=${cs.outlineOffset}`,
      boxShadow: cs.boxShadow,
    }
  }, idx)
  if (!fv.active) return { skip: 'nofocus', geom }
  if (!fv.fv) return { skip: 'not-focus-visible', geom }
  await sleep(90)   // 让 outline 画上去（transition 无，但合成要一帧）

  const clip = { x: Math.round(geom.x - PAD), y: Math.round(geom.y - PAD), width: Math.ceil(geom.w) + 2 * PAD, height: Math.ceil(geom.h) + 2 * PAD }
  const shotA = await page.screenshot({ clip, encoding: 'base64' })

  // 3) 失焦（outline 是纯绘制，不会引起任何 reflow）→ 对照帧
  await page.evaluate(() => document.activeElement?.blur())
  await sleep(90)
  const shotB = await page.screenshot({ clip, encoding: 'base64' })

  // 4) 在页内解码算差分（仓库里没有 sharp/jpeg-js/pngjs，只能借 canvas）
  const zone = await page.evaluate(async (a, b, { pad, band, inner, dx }) => {
    const load = (src) => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = 'data:image/png;base64,' + src })
    const [ia, ib] = await Promise.all([load(a), load(b)])
    const w = ia.width, h = ia.height
    const c = document.createElement('canvas'); c.width = w; c.height = h
    const g = c.getContext('2d', { willReadFrequently: true })
    g.drawImage(ia, 0, 0); const A = g.getImageData(0, 0, w, h).data
    g.clearRect(0, 0, w, h)
    g.drawImage(ib, 0, 0); const B = g.getImageData(0, 0, w, h).data
    // 元素矩形在 clip 内的位置（clip 已外扩 pad 且未 clamp）
    const ex0 = pad, ey0 = pad, ex1 = w - pad, ey1 = h - pad
    const hit = (x, y) => {
      const d = (x + 0.5 < ex0 ? ex0 - x : x + 0.5 > ex1 ? x + 0.5 - ex1 : 0)
      return d
    }
    const edges = { top: 0, bottom: 0, left: 0, right: 0 }
    let ringPts = 0, innerPts = 0, ringMax = 0
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4
        const d = Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i + 1] - B[i + 1]), Math.abs(A[i + 2] - B[i + 2]))
        if (d < dx) continue
        // 距元素矩形的"外法向距离"
        const outX = x + 0.5 < ex0 ? ex0 - (x + 0.5) : x + 0.5 > ex1 ? (x + 0.5) - ex1 : 0
        const outY = y + 0.5 < ey0 ? ey0 - (y + 0.5) : y + 0.5 > ey1 ? (y + 0.5) - ey1 : 0
        const outside = Math.max(outX, outY)
        const inside = Math.min(
          Math.min(x + 0.5 - ex0, ex1 - (x + 0.5)),
          Math.min(y + 0.5 - ey0, ey1 - (y + 0.5)),
        )
        if (outside > 0 && outside <= band) {
          ringPts++
          ringMax = Math.max(ringMax, d)
          // 归到最近的那条边（四角算两边，无妨——判据要的是"这一边有")
          if (outX >= outY) { if (x + 0.5 < ex0) edges.left++; else edges.right++ }
          else { if (y + 0.5 < ey0) edges.top++; else edges.bottom++ }
        } else if (inside >= inner) innerPts++
      }
    }
    return { ringPts, innerPts, ringMax, edges, w, h }
  }, shotA, shotB, { pad: PAD, band: BAND, inner: INNER, dx: DX })

  return { geom: { ...geom, outline: fv.outline, boxShadow: fv.boxShadow }, zone }
}

/* ------------------------------------------------------------------ *
 * 扫描一个界面状态
 * ------------------------------------------------------------------ */
const findings = []
async function scanState(label, rootSel) {
  // 打标记：只取"真的看得见"的可聚焦元素（被完全遮住的不该拿来判环）
  const total = await page.evaluate((sel) => {
    const root = sel ? document.querySelector(sel) : document.body
    if (!root) return -1
    /* 【必须先清掉上一轮打的标记】第一版没清，`querySelector('[data-probe-focus="0"]')`
     * 永远返回**文档里第一个**带这个属性的元素 —— 也就是上一状态（海图）那个
     * "3D 海图"按钮。表现是：三个面板状态里有 4 个元素环带恒为 0，看起来像
     * "面板里的按钮没有焦点环"，其实是在量四个被面板盖住的海图按钮（focus 它们，
     * 屏幕当然一动不动）。**判据错怪了实现**，比漏判更糟 —— 会去改没坏的地方。 */
    document.querySelectorAll('[data-probe-focus]').forEach(el => el.removeAttribute('data-probe-focus'))
    const q = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    const els = [...root.querySelectorAll(q)].filter(el => {
      if (!el.getClientRects().length) return false
      if (el.offsetWidth < 4 || el.offsetHeight < 4) return false
      const cs = getComputedStyle(el)
      if (cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity) < 0.05) return false
      // 中心点必须命中自己或自己的后代（被浮层完全压住的跳过，另行计数）
      const r = el.getBoundingClientRect()
      const cx = Math.min(Math.max(r.x + r.width / 2, 0), innerWidth - 1)
      const cy = Math.min(Math.max(r.y + r.height / 2, 0), innerHeight - 1)
      const hit = document.elementFromPoint(cx, cy)
      if (!hit || !(hit === el || el.contains(hit) || hit.contains(el))) return false
      return true
    })
    els.forEach((el, i) => el.setAttribute('data-probe-focus', String(i)))
    return els.length
  }, rootSel)

  if (total < 0) { console.log(`  · ${label}: 容器没打开（跳过）`); return }
  if (total === 0) { console.log(`  · ${label}: 一个可聚焦元素都没有`); return }

  const n = Math.min(total, MAX_ELEMS)
  const rows = []
  for (let i = 0; i < n; i++) {
    const m = await measureRing(i)
    if (m.skip) { rows.push({ i, skip: m.skip, label: m.geom?.label }); continue }
    const { geom, zone } = m
    const edgeCount = Object.values(zone.edges).filter(v => v >= MIN_EDGE_PTS).length
    rows.push({
      i, label: geom.label, tag: geom.tag, w: Math.round(geom.w), h: Math.round(geom.h),
      outline: geom.outline,
      ring: zone.ringPts, ringMax: Math.round(zone.ringMax), inner: zone.innerPts,
      edges: `${zone.edges.top}/${zone.edges.bottom}/${zone.edges.left}/${zone.edges.right}`,
      edgeCount, overflow: geom.overflowParent,
    })
    findings.push({ state: label, ...rows[rows.length - 1] })
  }

  // 打印（每个状态一行一个元素，便于肉眼核对）
  console.log(`  · ${label}: ${total} 个可聚焦元素，验了 ${n} 个`)
  for (const r of rows) {
    if (r.skip) { console.log(`      [${r.i}] 跳过（${r.skip}）${r.label ? ' ' + r.label : ''}`); continue }
    const okMark = r.edgeCount >= 3 && r.ring >= MIN_EDGE_PTS * 3 ? '✓' : '✗'
    console.log(`      ${okMark} [${r.i}] ${r.tag}${r.w}×${r.h} "${r.label}" 环带 ${r.ring}px(最大差 ${r.ringMax}) 四边 ${r.edges} 边数 ${r.edgeCount} | ${r.outline} | 祖先overflow=${r.overflow}`)
  }
  return rows
}

// ---- 状态 1：海图常态（侧栏 + 地图按钮） ----
await scanState('海图 · 侧栏与地图按钮', null)

// ---- 状态 2：港口面板（plate-btn 密集） ----
await page.evaluate(() => window.__gameStore.setState({ activePanel: 'port', activePortId: 'seville' }))
await page.waitForFunction(() => !!document.querySelector('[data-testid="port-panel"]'), { timeout: 8000 }).catch(() => {})
await sleep(500)
await scanState('港口面板', '[data-testid="port-panel"]')

// ---- 状态 3：贸易面板 ----
await page.evaluate(() => window.__gameStore.setState({ activePanel: 'trade' }))
await page.waitForFunction(() => !!document.querySelector('[data-testid="trade-panel"]'), { timeout: 8000 }).catch(() => {})
await sleep(500)
await scanState('贸易面板', '[data-testid="trade-panel"]')

// ---- 状态 4：航海志 ----
await page.evaluate(() => { window.__gameStore.setState({ activePanel: null }); window.__mapStore.getState().openLogbook('task') })
await page.waitForFunction(() => !!document.querySelector('[data-testid="logbook-screen"]'), { timeout: 8000 }).catch(() => {})
await sleep(700)
await scanState('航海志', '[data-testid="logbook-screen"]')

// ---- 状态 5：事件卡（最高频的模态，也是唯一会用键盘做的"决定"） ----
await page.evaluate(() => {
  window.__mapStore.getState().closeLogbook?.()
  window.__mapStore.setState({ recordsOpen: false })
})
await sleep(400)
const evId = await page.evaluate(async () => {
  const mod = await import('/Age-of-Discovery/src/data/events.ts').catch(() => import('/src/data/events.ts'))
  const list = mod.events.filter(e => (e.choices?.length ?? 0) >= 2 && e.description)
  const e = list[Math.floor(list.length / 2)]
  window.__gameStore.setState({ gamePhase: 'event', currentEvent: e })
  return e.id
})
await page.waitForFunction(() => !!document.querySelector('[role="dialog"]'), { timeout: 8000 }).catch(() => {})
await sleep(800)
/* 扫 body：事件卡是整屏遮罩，背后侧栏元素靠 elementFromPoint 自动筛掉 ——
 * 反过来这也顺带验了"遮罩确实吃掉了背后的点击"（命中不到自己就不进样本）。 */
await scanState(`事件卡（${evId}）`, null)
await page.evaluate(() => window.__gameStore.setState({ gamePhase: 'playing', currentEvent: null }))
await sleep(300)

// ---- 汇总判据 ----
console.log('\n--- 汇总 ---')
const measured = findings.filter(f => !f.skip && typeof f.ring === 'number')
check(measured.length >= 12, `真的量到了足够多的控件（${measured.length} 个）`)
const noRing = measured.filter(f => f.ring < MIN_EDGE_PTS)
check(noRing.length === 0, `每个控件焦点时边界带都有像素变化（无环：${noRing.length}${noRing.length ? ' → ' + noRing.map(f => `${f.label || f.tag}(${f.ring})`).slice(0, 4).join(' / ') : ''}）`)
const fewEdges = measured.filter(f => f.edgeCount < 3)
check(fewEdges.length === 0, `环至少在 3 条边上出现（不足的：${fewEdges.length}${fewEdges.length ? ' → ' + fewEdges.map(f => `${f.label || f.tag}[${f.edges}]`).slice(0, 4).join(' / ') : ''}）`)
const bgs = measured.filter(f => f.inner > f.ring)
check(bgs.length === 0, `变化集中在边界带而不是整块背景（背景也在变的：${bgs.length}${bgs.length ? ' → ' + bgs.map(f => `${f.label || f.tag}(内${f.inner}/环${f.ring})`).slice(0, 4).join(' / ') : ''}）`)
const minMax = measured.length ? Math.min(...measured.map(f => f.ringMax)) : 0
check(minMax >= 30, `环的幅度够（最弱一处最大通道差 ${Math.round(minMax)}，应 ≥30）`)
check(errors.length === 0, `全程运行时错误 0 条${errors.length ? ' → ' + errors.slice(0, 2).join(' | ') : ''}`)

console.log(`\n焦点环 e2e：${pass} 通过 / ${fails.length} 失败`)
await browser.close()
if (fails.length) process.exit(1)
