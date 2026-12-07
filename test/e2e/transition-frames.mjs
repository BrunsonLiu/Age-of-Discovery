// 过渡帧：从「点下去」到「停下来」之间，屏幕上有没有一段时间什么都没有。
//
// 【为什么需要这一支】test/e2e 下 140 多个探针，全部在「动画已经静止」之后测量
// （各支里的 sleep(300~800) 就是这个意思）。也就是说：面板打开、上岸、切视图时
// 那 100~300ms 里会不会露出一块空底/纯色，至今**没有任何判据**。
// 而这是玩家每次点击都会遇到的事。
//
// 【与 harbor-enter-frames.mjs 的分工（重要）】
// 那一支管**时长**（挂载 ≤250ms / 完全可见 ≤620ms / +200ms 定点 stdev），
// 走的是机制层计时，故意不用 screencast —— 因为 screencast 每帧都要 JPEG 编码，
// 抢主线程，会把挂载从 43~100ms 拖到 238ms，**量具在量自己**。
// 所以本支**只判内容，不判时长**：那段空窗里的底是"死黑一块"还是"岸上黄昏渐变"，
// 是像素之间 sd 的差别（7.3 vs 12.9），与帧率无关。
// 本支多出来的独立覆盖是 **a 段（海图→港口面板的整屏替换）**，那一支完全没碰过。
//
// 【怎么量】CDP 的 Page.startScreencast（浏览器有绘制才推帧，20~60fps），
// 逐帧在页面内用 canvas 算：全屏平均亮度 L、标准差 sd、R−B。
// 不用 page.screenshot —— 一次要 80~150ms，根本拍不到 20ms 级的空窗。
//
// 【判据怎么来的（2026-12-07 基线，1440×900）】
//   纯色空壳（修前上岸）：L 16.1 / sd 7.3   ← 就是 #140d06 一层，sd 只有 JPEG 噪声
//   氛围底渐变（修后同一位置）：L 40.1 / sd 12.9
//   真实画面：sd 47~57
// 所以 sd 的门槛取 9：比空壳高 24%，比氛围底低 30%，两边都留余量。
// ⚠ sd 是内容量，与帧率无关；但**帧数不是时长**（screencast 自己会拖长挂载），
//   真实空窗长度看 harbor-enter-frames.mjs 的 mount 值（实测 61~199ms）。
//
// 【两类动作不能用同一把尺】第一版把「不许回头」套到两段上，结果 a 段假红 ——
// 海图→港口面板是整屏面板替换，L 102 → 31 就是一次硬切，那是设计。
//   a 硬切（面板）：判「跳变只发生一次」（≥2 次才是闪）
//   b 过渡（上岸）：判「不许回头」（亮到过的峰值不许回落 4 以上）
//
// 跑法：先起 dev server（端口 5174），再 node test/e2e/transition-frames.mjs
let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

import { mkdirSync } from 'node:fs'
const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://127.0.0.1:5174/Age-of-Discovery/'
const SHOTS = '.workbuddy/shots'
mkdirSync(SHOTS, { recursive: true })
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

let pass = 0
const fails = []
const check = (ok, label) => {
  if (ok) { pass++; console.log('  ✓', label) }
  else { fails.push(label); console.log('  ✗ FAIL:', label) }
}

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
const errs = []
page.on('pageerror', e => errs.push(e.message))
await page.setViewport({ width: 1440, height: 900 })

await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'networkidle2', timeout: 60000 })
await page.waitForFunction(() => !!window.__gameStore, { timeout: 30000 })
await page.evaluate(() => window.__gameStore.setState({
  gamePhase: 'playing', tutorialStep: -1, showHelp: false,
  dialogueSeen: ['opening_pilot'], activePanel: null,
  logbook: [], claimedVictories: [], collectedDebris: [],
}))
await sleep(1500)

const client = await page.createCDPSession()
let frames = []
client.on('Page.screencastFrame', (f) => {
  /* Edge 上 metadata.timestamp 恒为 undefined，只能记到达时刻（IPC 延迟 1~3ms，够用） */
  frames.push({ t: Date.now(), data: f.data })
  client.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {})
})

/* 一帧的统计量：在页面里用 canvas 算（node 侧没有解码器，也不该为此引一个） */
const statsOf = (list) => page.evaluate(async (urls) => {
  const cv = document.createElement('canvas')
  cv.width = 360; cv.height = 225
  const ctx = cv.getContext('2d', { willReadFrequently: true })
  const out = []
  for (const u of urls) {
    const im = new Image()
    await new Promise(r => { im.onload = r; im.onerror = r; im.src = u })
    ctx.drawImage(im, 0, 0, 360, 225)
    const d = ctx.getImageData(0, 0, 360, 225).data
    let s = 0, s2 = 0, sr = 0, sb = 0
    const n = d.length / 4
    for (let i = 0; i < d.length; i += 4) {
      const L = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
      s += L; s2 += L * L; sr += d[i]; sb += d[i + 2]
    }
    const mean = s / n
    out.push({ L: +mean.toFixed(1), sd: +Math.sqrt(Math.max(0, s2 / n - mean * mean)).toFixed(1), rb: +((sr - sb) / n).toFixed(1) })
  }
  return out
}, list)

const capture = async (name, action, hardCut) => {
  frames = []
  await client.send('Page.startScreencast', { format: 'jpeg', quality: 80, maxWidth: 1440, maxHeight: 900, everyNthFrame: 1 })
  await sleep(240)
  const tAction = Date.now()
  await action()
  await sleep(1000)
  await client.send('Page.stopScreencast').catch(() => {})
  const urls = frames.map(f => 'data:image/jpeg;base64,' + f.data)
  const st = await statsOf(urls)
  return { name, st, hardCut, times: frames.map(f => f.t - tAction) }
}

console.log('=== 1. 海图 → 港口面板（整屏替换，允许一次硬切）===')
const a = await capture('a-port-panel', async () => {
  await page.evaluate(() => window.__gameStore.setState({ activePanel: 'port' }))
}, true)
await page.evaluate(() => window.__gameStore.setState({ activePanel: null }))
await sleep(900)

console.log('=== 2. 港口面板 → 岸上（这里最容易露空壳）===')
await page.evaluate(() => window.__gameStore.setState({ activePanel: 'port' }))
await page.waitForFunction(() => !!document.querySelector('[data-testid="harbor-enter"]'), { timeout: 8000 })
await sleep(800)
const b = await capture('b-harbor-enter', async () => {
  await page.click('[data-testid="harbor-enter"]')
}, false)

// 两类动作的判据口径必须分开（这是第一版判错的根源）：
//   a 班轮面板 / 整屏面板 = **硬切**。海图 L100 一刀切到面板 L31，是设计。
//     能判的只有两件事：不许出现空壳帧；这种跳变**只许发生一次**（跳两下就是闪）。
//   b 上岸 = **有过渡**（280ms 淡入）。所以能判「不许回头」：亮到过的地方不许再暗下去。
for (const run of [a, b]) {
  const st = run.st
  check(st.length >= 5, `${run.name}：采到 ${st.length} 帧（≥5，否则是空跑）`)
  const minSd = Math.min(...st.map(f => f.sd))
  const minL = Math.min(...st.map(f => f.L))
  const maxL = Math.max(...st.map(f => f.L))
  check(minSd >= 9, `${run.name}：没有空壳帧（最平一帧 sd=${minSd}，门槛 9；纯色空壳是 7.3）`)

  if (run.hardCut) {
    /* 硬切：只数「大跳变」（相邻两帧 |ΔL|≥20）的次数，跳两次以上就是闪 */
    let jumps = 0
    for (let i = 1; i < st.length; i++) if (Math.abs(st[i].L - st[i - 1].L) >= 20) jumps++
    check(jumps <= 1, `${run.name}：硬切只发生一次（实际 ${jumps} 次 |ΔL|≥20 的跳变；≥2 次就是闪）`)
  } else {
    /* 过渡：后面的帧不许比"曾经到过的最高点"低 4 以上又爬回去 */
    let peak = st[0].L
    let dip = 0
    for (const f of st) {
      if (f.L > peak) peak = f.L
      else dip = Math.max(dip, peak - f.L)
    }
    check(dip <= 4, `${run.name}：亮度过冲 ≤4（实际回撤 ${dip.toFixed(1)}；修前那版曾从 135.9 掉到 86.9）`)
  }
  console.log(`     L 区间 ${minL}~${maxL} · 最平 sd ${minSd}`)
}

/* 岸上这一段多记一行：点下去之后、画面还没亮起来的那几帧，底必须是**渐变**不是**平涂**。
   第一版这里判的是 R−B（冷暖），验过是假判据 —— 旧空壳 #140d06 的 R−B 是 +14（偏暖），
   拿旧实现跑照样绿。平涂/渐变才是本质差别，而这件事全程 minSd 已经判了（空窗就是最平的那几帧），
   所以这里不再单开一条 check，只把窗口内的数据打出来，红的时候能一眼看出是不是空窗出的问题。 */
const shellish = b.st.map((f, i) => ({ ...f, t: b.times[i] })).filter(f => f.t >= 0 && f.L < 55)
console.log(`     空窗段（点击后 L<55）：${shellish.length} 帧 · 最平 sd=${Math.min(...shellish.map(f => f.sd))} · L ${shellish.map(f => f.L).join('/')}`)
console.log(`        R−B：${shellish.map(f => f.rb).join('/')}（仅记录不判 —— 旧空壳也是暖的）`)
await page.screenshot({ path: `${SHOTS}/transition-harbor.png` })

check(errs.length === 0, `无 pageerror（${errs.slice(0, 2).join(' | ')}）`)

console.log(`\n过渡帧 e2e：${pass} 通过 / ${fails.length} 失败`)
if (fails.length) { console.log('失败项：'); fails.forEach(f => console.log('  -', f)) }
await browser.close()
process.exit(fails.length ? 1 : 0)
