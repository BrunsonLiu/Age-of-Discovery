/**
 * 上岸入场：点「上岸走走」之后，屏幕会不会先空一块再出现岸上
 *
 * 【为什么要盯这一跳】
 * 全仓 138 张截图全部是「动画已经静止」之后的（layout-audit 里那个 waitSettled 就是
 * 为此写的）。于是有一类缺陷从来没被任何判据看过：**切换那一刻画面空了**。
 *
 * 机制（读代码确认，不是猜）：
 *   1. 点「上岸走走」→ `activePanel=null` + `viewMode='harbor'`
 *   2. MainMap 立刻提交岸上包装层（`backgroundColor:#140d06`, z=12）
 *   3. 里面是 `Suspense fallback={null}` + `lazy(HarborView)`：
 *      chunk 没到 / 组件还没渲染完时，它什么都不画 → 屏幕上只剩那块写死的底色
 *   4. HarborView 挂上后还有 `opacity: 0 → 1` 的入场淡入 → 继续露同一块底色
 *
 * 修前实测（1440×900，dev）：点击后 370~737ms `harbor-view` 才出现在 DOM 里，
 * 中心带 stdev 连续 233~400ms 是 0（整块纯色），到真的看得见要 500~984ms。
 *
 * 【为什么不在这里全程连拍】
 * 一开始用 CDP screencast 逐帧量 stdev，结果**量具在量自己**：screencast 每帧要
 * JPEG 编码，抢主线程，把挂载从 43~100ms 拖到 238ms，于是"修好了"也报 200ms 纯色。
 * 现在改成三件各自的机制层判据 + 一次定点像素抽查，量具开销只在那一瞬间。
 *
 * 跑法：先起 dev server，再 `node test/e2e/harbor-enter-frames.mjs`
 */
let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const sleep = ms => new Promise(r => setTimeout(r, ms))

/* 阈值来源（都是实测两端之间的中点，不是拍的）：
 * · 挂载 ≤250ms —— 修前 370~737ms（要现拉 6 个模块）；修后热启 42~50ms、
 *   冷启（组件第一次渲染要现建码头 SVG、算两组星图）161ms。250 取在中间。
 * · 完全可见 ≤620ms —— 入场位移动画本身就是 DURATION.grand(620)，超过就是它拖长了
 * · 定点抽查在 +200ms —— 修后那一瞬 opacity≈0.85、stdev≈35；修前还是纯色 stdev 0 */
const T_MOUNT_MS = 250
const T_FULL_MS = 620
const SPOT_MS = 200
const SPOT_STD = 8

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message))
page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text().slice(0, 160)) })
await page.setViewport({ width: 1440, height: 900 })

let pass = 0, fail = 0
const check = (ok, msg) => { if (ok) { pass++; console.log('  ✓', msg) } else { fail++; console.log('  ✗ FAIL:', msg) } }

await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'networkidle2', timeout: 60000 })
check(await page.waitForFunction(() => !!window.__gameStore, { timeout: 20000 }).then(() => true).catch(() => false), 'dev 状态钩子可用')

/** 回到「港口面板开着」这个起点 */
async function resetToPortPanel() {
  /*
   * 【每次都要 reload】这个缺陷是"**本次会话第一次上岸**"的性质：
   * 模块一旦加载过，浏览器就留着，第二次点击直接 37ms 挂上、什么都不缺。
   * 不 reload 的话第 2/3 次是热的，判据只能靠第 1 次红 —— 那不是判据在验代码，
   * 是判据在赌运气。reload 之后三次都是冷启，也就是玩家真实遇到的那个场景。
   */
  await page.reload({ waitUntil: 'networkidle2', timeout: 60000 })
  await page.waitForFunction(() => !!window.__gameStore, { timeout: 20000 })
  await page.evaluate(() => {
    const m = window.__mapStore.getState()
    m.setViewMode('chart')
    m.setDeckView(false)
    m.setRenderMode('2d')
    /*
     * 【dialogueSeen 不能省】少了它，开局的「致辞」会挂一张整屏遮罩上来，
     * 于是点击落点被吃掉、viewMode 永远不变，而 DOM 一条错都没有 ——
     * 表现是"三次都 0ms 纯色、但也没到岸上"。mobile-prod.mjs 里踩过同一个坑。
     */
    window.__gameStore.setState({
      activePanel: 'port', gamePhase: 'playing', tutorialStep: -1, showHelp: false,
      dialogueSeen: ['opening_pilot'], logbook: [], claimedVictories: [], collectedDebris: [],
    })
  })
  await page.waitForFunction(() => !!document.querySelector('[data-testid="harbor-enter"]'), { timeout: 15000 }).catch(() => {})
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 5000 }).catch(() => {})
  await sleep(1200)
}

/** 点一次，量三样：挂载、完全可见、+200ms 的像素 */
async function measureOnce() {
  await resetToPortPanel()

  // 页内开表：点下去 + 盯 mount / 完全可见
  const started = await page.evaluate(() => {
    const btn = document.querySelector('[data-testid="harbor-enter"]')
    if (!btn) return false
    window.__t = { t0: performance.now(), mount: null, full: null }
    btn.click()
    const loop = () => {
      const e = document.querySelector('[data-testid="harbor-view"]')
      const now = performance.now() - window.__t.t0
      if (e && window.__t.mount === null) window.__t.mount = now
      if (e && window.__t.full === null && +getComputedStyle(e).opacity >= 0.9) { window.__t.full = now; return }
      if (now > 5000) return
      requestAnimationFrame(loop)
    }
    requestAnimationFrame(loop)
    return true
  })
  if (!started) return { err: '没有 harbor-enter' }

  /* 【定点抓拍必须在固定时刻，不能在"完全可见之后"】第一版把等待写成了
   * `SPOT_MS - 已经过去的ms`，可那时候循环已经跑到 full（241~282ms），
   * 差值是负的 → 抓的是"完全可见之后"的画面 → 这条判据恒真、没有区分力。
   * 现在无条件等 SPOT_MS，抓拍时刻单独量出来打在日志里。 */
  await sleep(SPOT_MS)
  const spotAt = await page.evaluate(() => Math.round(performance.now() - window.__t.t0))
  const shot = await page.screenshot({ encoding: 'base64' })

  const stat = await page.evaluate(async (b64) => {
    const img = new Image()
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = 'data:image/png;base64,' + b64 })
    const cv = document.createElement('canvas')
    cv.width = img.width; cv.height = img.height
    const ctx = cv.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(img, 0, 0)
    const y0 = Math.round(img.height * 0.22), hh = Math.round(img.height * 0.56)
    const px = ctx.getImageData(0, y0, img.width, hh).data
    let s = 0, q = 0, n = 0
    for (let i = 0; i < px.length; i += 4) {
      const L = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]
      s += L; q += L * L; n++
    }
    const m = s / n
    return { mean: +m.toFixed(1), std: +Math.sqrt(Math.max(0, q / n - m * m)).toFixed(1) }
  }, shot)

  await sleep(500)
  const t = await page.evaluate(() => window.__t)
  const landed = await page.evaluate(() => {
    const hv = document.querySelector('[data-testid="harbor-view"]')
    const img = document.querySelector('[data-testid="harbor-backdrop"]')
    return { hv: !!hv, op: hv ? +getComputedStyle(hv).opacity : null, nw: img ? img.naturalWidth : 0 }
  })
  return {
    mount: t.mount === null ? null : Math.round(t.mount),
    full: t.full === null ? null : Math.round(t.full),
    spotAt, ...stat, landed,
  }
}

const runs = []
for (let i = 1; i <= 3; i++) {
  const r = await measureOnce()
  runs.push(r)
  console.log(`  第 ${i} 次：挂载 ${r.mount ?? '—'}ms · 完全可见 ${r.full ?? '—'}ms · +${r.spotAt}ms 取样 ${r.mean}/${r.std}`)
  await sleep(300)
}

/*
 * 【三次都必须达标，不取最优】
 * 一开始写的是取三次最小值，结果修前的 400/317/233ms 靠"233"那一次混过去了 ——
 * 判据自己把缺陷洗掉了。玩家不会挑"跑得最好的那一次"。
 */
check(runs.every(r => r.mount !== null && r.mount <= T_MOUNT_MS),
  `每次都在 ${T_MOUNT_MS}ms 内挂上岸上视图（${runs.map(r => r.mount ?? '—').join('/')}ms）`)
check(runs.every(r => r.full !== null && r.full <= T_FULL_MS),
  `每次都在 ${T_FULL_MS}ms 内完全可见（${runs.map(r => r.full ?? '—').join('/')}ms）`)
check(runs.every(r => r.std >= SPOT_STD),
  `点击后 ${SPOT_MS}ms 那一刻画面已经有内容（stdev ${runs.map(r => r.std).join('/')}，阈值 ≥${SPOT_STD}）`)
check(runs.every(r => r.landed.hv && r.landed.op > 0.98 && r.landed.nw > 1600),
  `确实到了岸上（opacity ${runs.map(r => r.landed.op).join('/')}，底图原生宽 ${runs.map(r => r.landed.nw).join('/')}）`)
check(errors.length === 0, `无页面错误（${errors.length}）`)
if (errors.length) console.log('    ' + errors.slice(0, 3).join('\n    '))

console.log(`\n上岸入场 e2e：${pass} 通过 / ${fail} 失败`)
await browser.close()
process.exit(fail ? 1 : 0)
