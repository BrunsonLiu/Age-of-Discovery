// 岸上底图加载失败时的降级画面：不许变成"码头浮在虚空里"
//
// 跑法：先起 dev server，再 `node test/e2e/harbor-fallback.mjs`
//
// 【为什么单开一条】`harbor-backdrop.mjs` 验的是"图里的像素"（空白图、纯色图、
// 取景位置），可图**根本加载不出来**时那个判据连样本都取不到 —— 而这是只要
// 网络抖一下就撞上的路径。原来 `img.onError` 只做 `display:none`，于是露出根节点
// 的 `#140d06`。实测（1440×900，拦掉 harbor_seville.webp）：
//   天空 sd 0.079 / 中景 0.038 / **水面 sd 0.004** / 码头 0.086
// 水面带 sd 0.004 就是一块纯色，截图上是"码头和五个按钮浮在虚空里"，
// 比空屏更像渲染坏了。
//
// 【判据为什么落在水面】改前改后天空的 sd 几乎没变（0.079→0.069，因为星与色相层
// 一直在），中景只从 0.038 到 0.046 —— 拿它们当判据等于没判据。真正变的是水面：
// sd 0.004 → 0.016、亮度 0.052 → 0.126。**判据必须落在变化发生的那一带。**
//
// 【两个场景】404 与"文件在但字节是坏的"走的是同一条 onError，但触发时机不同
// （404 在响应头就失败，坏字节要等解码），所以都跑。
let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

/* 阈值都是实测两端之间的中点（改前 / 改后）：
 * · WATER_MEAN 0.085 —— 0.052 / 0.126，中点 0.089，取略低（不同港的天光会漂）
 * · WATER_SD   0.010 —— 0.004 / 0.016
 * · DIP_MIN    0.030 —— 「对岸暗带」的 V 形深度。改前是单调下降 → 0；
 *                        改后有带 → 0.07 上下。0.030 取在中间。
 * · QUAY_SD    0.030 —— 石砌码头本身 sd 0.086，这条是守卫：降级不许把前景弄丢
 */
const WATER_MEAN_MIN = 0.085
const WATER_SD_MIN = 0.010
const DIP_MIN = 0.030
const QUAY_SD_MIN = 0.030

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message))
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 })

let mode = 'off'          // 'off' | '404' | 'garbage'
const hit = new Set()
await page.setRequestInterception(true)
page.on('request', req => {
  const u = req.url()
  if (mode !== 'off' && /\/ports\/harbor_[^/]*\.webp/.test(u)) {
    hit.add(u.split('/').pop())
    if (mode === '404') return req.respond({ status: 404, contentType: 'text/plain', body: 'gone' })
    // 声称是一张 webp、内容却是乱码 —— 解码阶段才失败
    return req.respond({ status: 200, contentType: 'image/webp', body: 'not-a-webp-at-all' })
  }
  req.continue()
})

let pass = 0
const fails = []
const check = (ok, label) => { if (ok) { pass++; console.log('  ✓', label) } else { fails.push(label); console.log('  ✗ FAIL:', label) } }

async function enterHarbor() {
  await page.evaluate(() => window.__gameStore.setState({
    gamePhase: 'playing', tutorialStep: -1, showHelp: false, dialogueSeen: ['opening_pilot'],
    activePanel: 'port', logbook: [], claimedVictories: [], collectedDebris: [],
  }))
  await page.waitForFunction(() => !!document.querySelector('[data-testid="harbor-enter"]'), { timeout: 10000 })
  await page.click('[data-testid="harbor-enter"]')
  await page.waitForFunction(() => !!document.querySelector('[data-testid="harbor-view"]'), { timeout: 10000 })
  /* 【必须把港口面板关掉再采样】留着面板的话，左侧 1/3 是半透明面板 + 它的投影，
   * 逐行平均亮度被这块压暗，对岸暗带的对比度被稀释到 1/8 —— 实测同一帧：
   * 整宽平均算出的 V 形深度 0.0099，右侧干净区 0.076。**画面没变，是取样窗口错了。**
   * 岸上视角本该独占整屏（玩家点「上岸走走」后面板就该收），所以关掉面板才是真实画面。 */
  await page.evaluate(() => window.__gameStore.setState({ activePanel: null }))
  await page.waitForFunction(() => !document.querySelector('[data-testid="port-panel"]'), { timeout: 5000 }).catch(() => {})
  await sleep(1700)
}

/* 分带采样 + "地平线"梯度：都在页内解码算，仓库里没有 sharp/jpeg-js/pngjs */
async function sample() {
  const shot = await page.screenshot({ encoding: 'base64' })
  const data = await page.evaluate(async (src) => {
    const im = new Image()
    await new Promise((res, rej) => { im.onload = res; im.onerror = rej; im.src = 'data:image/png;base64,' + src })
    const c = document.createElement('canvas'); c.width = im.width; c.height = im.height
    const g = c.getContext('2d', { willReadFrequently: true })
    g.drawImage(im, 0, 0)
    const band = (y0, y1, x0 = 0.10, x1 = 0.90) => {
      const px = g.getImageData(Math.round(im.width * x0), Math.round(im.height * y0), Math.round(im.width * (x1 - x0)), Math.round(im.height * (y1 - y0))).data
      let n = 0, s = 0, s2 = 0
      for (let i = 0; i < px.length; i += 4) {
        const l = (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255
        s += l; s2 += l * l; n++
      }
      const mean = s / n
      return { mean: +mean.toFixed(4), sd: +Math.sqrt(Math.max(0, s2 / n - mean * mean)).toFixed(4) }
    }
    // 逐行平均亮度（只取中间 80% 宽，避开左右两侧的面板/暗角）
    const rowMean = []
    const x0 = Math.round(im.width * 0.10), w = Math.round(im.width * 0.80)
    for (let y = Math.round(im.height * 0.34); y < Math.round(im.height * 0.62); y++) {
      const px = g.getImageData(x0, y, w, 1).data
      let s = 0
      for (let i = 0; i < px.length; i += 4) s += (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255
      rowMean.push(s / (px.length / 4))
    }
    // 相邻 4px 行的最大亮度台阶
    let grad = 0
    for (let i = 4; i < rowMean.length; i++) grad = Math.max(grad, Math.abs(rowMean[i] - rowMean[i - 4]))

    /* 「对岸暗带」= 中间这一带比它上方、下方都暗。
     *
     * 【为什么不用逐行 V 形】第一版是 `min(rowMean[i-8], rowMean[i+8]) - rowMean[i]`，
     * 报 0.0099 恒不上阈值。原因很蠢也很典型：**这条谷有 30px 宽**，
     * `i±8` 两个采样点都还在谷里，减出来自然接近 0。改成 `i±40` 能过，
     * 但那说明判据对窗口大小极其敏感 —— 换个港的构图就得重调，不是判据。
     * 三段带的平均值只依赖"上/中/下三段谁更暗"，与谷的宽度、边缘软硬都无关。
     *
     * 实测（1440×900，拦 404）：
     *   改前 上 0.19 / 中 0.05 / 下 0.05  → 深度 0.00（一片平滑的暗）
     *   改后 上 0.22 / 中 0.09 / 下 0.155 → 深度 0.065
     */
    const above = band(0.38, 0.44)
    const onBand = band(0.45, 0.51)
    const below = band(0.55, 0.62)
    const dip = +(Math.min(above.mean, below.mean) - onBand.mean).toFixed(4)
    return {
      sky: band(0.10, 0.26), water: band(0.62, 0.74), quay: band(0.84, 0.97),
      above, onBand, below, dip,
      horizonGrad: +grad.toFixed(4),
    }
  }, shot)
  return { ...data, shot }
}

async function runScenario(label, m) {
  console.log(`\n--- ${label} ---`)
  mode = m
  hit.clear()
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
  await page.reload({ waitUntil: 'networkidle2', timeout: 60000 })
  await page.waitForFunction(() => !!window.__gameStore, { timeout: 20000 })
  await enterHarbor()

  const st = await page.evaluate(() => {
    const img = document.querySelector('[data-testid="harbor-backdrop"]')
    const cs = img ? getComputedStyle(img) : null
    const fb = document.querySelector('[data-testid="harbor-backdrop-fallback"]')
    const fr = fb?.getBoundingClientRect()
    return {
      imgExists: !!img,
      display: cs?.display ?? null,
      naturalW: img?.naturalWidth ?? null,
      fallback: !!fb,
      fallbackRect: fr ? { w: Math.round(fr.width), h: Math.round(fr.height) } : null,
    }
  })
  check(st.imgExists && st.display === 'none' && st.naturalW === 0,
    `底图真的退场了（display=${st.display}，naturalWidth=${st.naturalW}，拦到 ${[...hit].join(',') || '无'}）`)
  check(st.fallback && st.fallbackRect && st.fallbackRect.w >= 1400 && st.fallbackRect.h >= 880,
    `降级层铺满视口（${st.fallbackRect?.w}×${st.fallbackRect?.h}）`)

  const s = await sample()
  console.log(`    天空 ${s.sky.mean}/${s.sky.sd} · 水面 ${s.water.mean}/${s.water.sd} · 码头 ${s.quay.mean}/${s.quay.sd} · 对岸 上${s.above.mean} 中${s.onBand.mean} 下${s.below.mean} → 深度 ${s.dip}`)
  check(s.water.mean >= WATER_MEAN_MIN, `水面不是"虚空"（平均亮度 ${s.water.mean} ≥ ${WATER_MEAN_MIN}）`)
  check(s.water.sd >= WATER_SD_MIN, `水面有层次不是纯色（sd ${s.water.sd} ≥ ${WATER_SD_MIN}）`)
  check(s.dip >= DIP_MIN, `读得出一条"对岸"（上${s.above.mean} 中${s.onBand.mean} 下${s.below.mean}，深度 ${s.dip} ≥ ${DIP_MIN}）`)
  check(s.quay.sd >= QUAY_SD_MIN, `石砌码头还在（sd ${s.quay.sd} ≥ ${QUAY_SD_MIN}）`)
  check(s.sky.mean >= 0.05, `天空不是纯黑（${s.sky.mean}）`)

  const fs = await import('node:fs')
  fs.writeFileSync(`.workbuddy/_fallback-${m}.png`, Buffer.from(s.shot, 'base64'))
  return s
}

const r404 = await runScenario('底图 404', '404')
const rBad = await runScenario('底图字节损坏', 'garbage')

// 两个场景的画面必须基本一致（同一条降级路径 -> 同一个画面）
console.log('\n--- 两次场景是否走到同一个画面 ---')
const close = (a, b, tol) => Math.abs(a - b) <= tol
check(close(r404.water.mean, rBad.water.mean, 0.02) && close(r404.horizonGrad, rBad.horizonGrad, 0.02),
  `404 与坏字节的画面一致（水面 ${r404.water.mean}/${rBad.water.mean}，台阶 ${r404.horizonGrad}/${rBad.horizonGrad}）`)
check(errors.length === 0, `全程运行时错误 0 条${errors.length ? ' → ' + errors.slice(0, 2).join(' | ') : ''}`)

console.log(`\n岸上底图降级 e2e：${pass} 通过 / ${fails.length} 失败`)
await browser.close()
if (fails.length) process.exit(1)
