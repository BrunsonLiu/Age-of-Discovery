// ScrollFade 的边界与颜色：滚到底它退场了吗、不足一屏时它是不是挂着假暗示、
// 那条带子的颜色和面板底色是不是同一个色。
//
// 跑法：先起 dev server，再 `node test/e2e/scroll-fade.mjs`
//
// 【为什么单开一条】`ScrollFade` 有五处调用（六块整屏面板 / 航海志 / 舰队船只列表 /
// 出航计划 / 首屏），判据一直是零。`harbor-view` 只量过"滚动区贴住底栏上沿"，
// 没人量过「滚到底渐隐该退场」「不足一屏该恒 0」「那条雾的颜色对不对」。
// 三件事都是玩家能直接看到的：
//   · 滚到底还挂着雾 → 玩家以为下面还有，反复滚；
//   · 不足一屏也挂雾 → 假暗示，而且雾会盖住最后一行；
//   · 雾色不是底色 → 底部出现一条偏褐的亮带（本轮实测就是这个）。
//
// 【本轮实测（1440×900，像素取样）】
//   港口/帮助（显式传 #14100b）：带内 rgb(20,16,11) vs 带外 rgb(20,16,11) → 1.00:1 ✓
//   航海志（没传，用组件默认 #30241a）：带内 rgb(44.8,33.7,24.5) vs rgb(21,17,12)
//     → **1.21:1 而且变亮**。在近黑面板上读作一条偏褐的亮带，而航海志几乎一直在滚。
//   根因：默认值是"侧边浮窗"时代的纸色 #30241a，整屏化之后底色成了 #14100b，
//   默认值没跟着改。`VoyagePlanModal` 早有人显式传过 #14100b 并留下注释，
//   只修了一个调用点 —— 航海志与舰队船只列表漏了。已把默认值改成 #14100b。
//
// 【判据为什么不读 fadeColor 这个 prop】读 prop 等于把实现抄一遍：
// 换个人传 `rgba(...)`、传 `var(--panel-bg)`（会拼成非法的 `var(...)b3`）、
// 或者面板底色被改掉，prop 断言全都还是绿的。这里读**像素**。
const FIT_TOL = 2        // 渐隐层与滚动区的贴合容差
const HIDE_MAX = 0.02    // 「退场」= 完全看不见
const SHOW_MIN = 0.90    // 「在提示」= 基本不透明
const COLOR_RATIO_MAX = 1.10 // 带内/带外底色亮度比上限

let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

let pass = 0
const fails = []
const check = (ok, label) => { if (ok) { pass++; console.log('  ✓', label) } else { fails.push(label); console.log('  ✗ FAIL:', label) } }

/* 页内：找出某容器下所有渐隐层，并给出它们与滚动区的贴合度 */
const LIST = (rootSel) => {
  const root = document.querySelector(rootSel)
  if (!root) return []
  const out = []
  for (const f of root.querySelectorAll('div')) {
    const cs = getComputedStyle(f)
    if (cs.position !== 'absolute') continue
    if (!cs.backgroundImage.includes('to top')) continue
    const sc = f.previousElementSibling
    if (!sc) continue
    const fr = f.getBoundingClientRect(), sr = sc.getBoundingClientRect()
    if (sr.width < 40 || sr.height < 40) continue
    out.push({
      i: out.length,
      fadeH: Math.round(fr.height),
      dL: Math.round(fr.left - sr.left), dR: Math.round(fr.right - sr.right),
      dT: Math.round(fr.top - sr.top), dB: Math.round(fr.bottom - sr.bottom),
      sh: sc.scrollHeight, ch: sc.clientHeight,
      canScroll: sc.scrollHeight > sc.clientHeight + 2,
    })
  }
  return out
}

/* 页内：把第 i 个渐隐层对应的滚动区滚到某处，返回真实 scrollTop/max */
const SCROLL_TO = (rootSel, i, where) => {
  const root = document.querySelector(rootSel)
  const fades = [...root.querySelectorAll('div')].filter(f => getComputedStyle(f).position === 'absolute' && getComputedStyle(f).backgroundImage.includes('to top'))
  const f = fades[i]
  if (!f) return null
  const sc = f.previousElementSibling
  const max = sc.scrollHeight - sc.clientHeight
  sc.scrollTop = where === 'top' ? 0 : where === 'mid' ? Math.round(max / 2) : max
  sc.dispatchEvent(new Event('scroll'))
  return { st: Math.round(sc.scrollTop), max: Math.round(max) }
}

const OPACITY = (rootSel, i) => {
  const root = document.querySelector(rootSel)
  const fades = [...root.querySelectorAll('div')].filter(f => getComputedStyle(f).position === 'absolute' && getComputedStyle(f).backgroundImage.includes('to top'))
  const f = fades[i]
  return f ? +getComputedStyle(f).opacity : null
}

/* 页内：在渐隐带内/带外各取一条"没有文字的边"的像素均值 */
const SAMPLE = (rootSel, i, b64) => {
  const root = document.querySelector(rootSel)
  const fades = [...root.querySelectorAll('div')].filter(f => getComputedStyle(f).position === 'absolute' && getComputedStyle(f).backgroundImage.includes('to top'))
  const f = fades[i]
  const sc = f.previousElementSibling
  const sr = sc.getBoundingClientRect(), fr = f.getBoundingClientRect()
  return { x: Math.round(sr.left + 6), w: 10, yIn: Math.round(sr.bottom - Math.min(6, fr.height / 2)), yOut: Math.round(sr.bottom - Math.round(fr.height) - 60) }
}

async function pixels(page, b64, geom) {
  return page.evaluate(async ({ b64, geom }) => {
    const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob())
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height
    const g = c.getContext('2d'); g.drawImage(img, 0, 0)
    const dpr = img.width / innerWidth
    const strip = (y) => {
      const d = g.getImageData(Math.round(geom.x * dpr), Math.round(y * dpr), Math.round(geom.w * dpr), Math.max(1, Math.round(3 * dpr))).data
      let r = 0, gg = 0, bb = 0, n = 0
      for (let k = 0; k < d.length; k += 4) { r += d[k]; gg += d[k + 1]; bb += d[k + 2]; n++ }
      return { r: r / n, g: gg / n, b: bb / n }
    }
    return { in: strip(geom.yIn), out: strip(geom.yOut) }
  }, { b64, geom })
}

const lum = (c) => {
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b)
}

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })

async function runViewport(vw, vh) {
  console.log(`\n=== ${vw}×${vh} ===`)
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message))
  await page.setViewport({ width: vw, height: vh, deviceScaleFactor: 1 })
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
  await page.reload({ waitUntil: 'networkidle2', timeout: 60000 })
  await page.waitForFunction(() => !!window.__gameStore, { timeout: 20000 })
  await page.evaluate(() => window.__gameStore.setState({
    gamePhase: 'playing', tutorialStep: -1, showHelp: false,
    dialogueSeen: ['opening_pilot'], activePanel: null, logbook: [],
    claimedVictories: [], collectedDebris: [],
  }))
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 8000 }).catch(() => {})
  await sleep(400)

  const screens = [
    ['港口', 'window.__gameStore.setState({activePanel:"port"})', '[data-testid="port-panel"]', true],
    ['贸易', 'window.__gameStore.setState({activePanel:"trade"})', '[data-testid="trade-panel"]', true],
    ['帮助', 'window.__gameStore.setState({showHelp:true})', '[data-testid="help-panel"]', true],
    ['舰队', 'window.__gameStore.setState({activePanel:"fleet"})', '[data-testid="fleet-panel"]', true],
    ['航海志', 'window.__mapStore.getState().openLogbook("task")', '[data-testid="logbook-screen"]', true],
  ]

  const cases = []
  const missing = []
  for (const [name, js, sel, wantColor] of screens) {
    await page.evaluate(() => { window.__gameStore.setState({ activePanel: null, showHelp: false }); window.__mapStore.setState({ recordsOpen: false }) })
    await sleep(400)
    await page.evaluate(js)
    const found = await page.waitForSelector(sel, { timeout: 8000 }).then(() => true).catch(() => false)
    await sleep(900)
    if (!found) { missing.push(name); continue }
    const list = await page.evaluate(LIST, sel)
    if (!list.length) { missing.push(name + '(无渐隐层)'); continue }

    for (const c of list) {
      const top = await page.evaluate(SCROLL_TO, sel, c.i, 'top')
      await sleep(300)
      const opTop = await page.evaluate(OPACITY, sel, c.i)
      const mid = await page.evaluate(SCROLL_TO, sel, c.i, 'mid')
      await sleep(300)
      const opMid = await page.evaluate(OPACITY, sel, c.i)
      const max = await page.evaluate(SCROLL_TO, sel, c.i, 'max')
      await sleep(300)
      const opMax = await page.evaluate(OPACITY, sel, c.i)

      let ratio = null
      // 颜色只在"雾真的亮着"时才有意义。
      // 滚动区必须够高：SAMPLE 在雾顶上方 60px 取样，滚动区还不到 160px 时
      // 那个点落在第一行内容（高亮/图片底）上，读到的不是面板底色，会误报成偏色。
      if (wantColor && c.canScroll && c.ch >= 160) {
        await page.evaluate(SCROLL_TO, sel, c.i, 'top')
        await sleep(320)
        const b64 = await page.screenshot({ encoding: 'base64' })
        const geom = await page.evaluate(SAMPLE, sel, c.i)
        const px = await pixels(page, b64, geom)
        const a = lum(px.in), b = lum(px.out)
        ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
        c.px = `${Math.round(px.in.r)},${Math.round(px.in.g)},${Math.round(px.in.b)} vs ${Math.round(px.out.r)},${Math.round(px.out.g)},${Math.round(px.out.b)}`
      }
      cases.push({ name, ...c, opTop, opMid, opMax, top: top?.st, mid: mid?.st, max: max?.st, maxTop: max?.max, ratio })
    }
  }

  // ① 五个界面都找得到渐隐层
  check(missing.length === 0, `五个界面都有渐隐层${missing.length ? ' → 缺 ' + missing.join(' / ') : ''}`)
  // ② 反"空数组恒真"：可滚与不可滚都必须有样本
  // （390 宽下单栏套版只有舰队推荐航线一块不足一屏，不可滚样本 ≥1 即可；
  //   1440 宽下仍要求 ≥2，避免把"只剩一块"当成布局健康）
  const scrollables = cases.filter(c => c.canScroll)
  const statics = cases.filter(c => !c.canScroll)
  const staticsMin = vw >= 1024 ? 2 : 1
  check(scrollables.length >= 2 && statics.length >= staticsMin,
    `样本够（可滚 ${scrollables.length} 处 / 不可滚 ${statics.length} 处，至少要 ≥2 / ≥${staticsMin}）`)
  // ③ 贴合：渐隐层必须和滚动区四边对齐（错位就是"雾画在别的层上"）
  const badFit = cases.filter(c => Math.abs(c.dL) > FIT_TOL || Math.abs(c.dR) > FIT_TOL || Math.abs(c.dB) > FIT_TOL)
  check(badFit.length === 0,
    `渐隐层贴合滚动区（左右底都 ≤${FIT_TOL}px）${badFit.length ? ' → ' + badFit.map(c => `${c.name} dL${c.dL}/dR${c.dR}/dB${c.dB}`).join(' / ') : ''}`)
  // ④ 可滚：顶/中亮着，到底必须退场
  const badTop = scrollables.filter(c => !(c.opTop >= SHOW_MIN))
  check(badTop.length === 0,
    `可滚列表在顶部亮着雾（${scrollables.map(c => c.opTop.toFixed(2)).join('/')}）${badTop.length ? ' → ' + badTop.map(c => `${c.name} ${c.opTop}`).join(' / ') : ''}`)
  const notAtTop = scrollables.filter(c => c.top !== 0)
  check(notAtTop.length === 0, `确实滚回了顶部（${notAtTop.map(c => c.name + ' st=' + c.top).join(' / ') || '全部 0'}）`)
  const badMax = scrollables.filter(c => !(c.opMax <= HIDE_MAX))
  check(badMax.length === 0,
    `滚到底雾退场（${scrollables.map(c => c.opMax.toFixed(2)).join('/')}）${badMax.length ? ' → ' + badMax.map(c => `${c.name} ${c.opMax}`).join(' / ') : ''}`)
  // ⑤ 不可滚：三档都必须恒 0（否则是假暗示，而且雾会盖住最后一行）
  const badStatic = statics.filter(c => !(c.opTop <= HIDE_MAX && c.opMid <= HIDE_MAX && c.opMax <= HIDE_MAX))
  check(badStatic.length === 0,
    `不足一屏时雾恒 0（${statics.map(c => c.opTop.toFixed(2)).join('/') || '无'}）${badStatic.length ? ' → ' + badStatic.map(c => `${c.name} ${c.opTop}/${c.opMid}/${c.opMax}`).join(' / ') : ''}`)
  // ⑥ 雾色 = 底色（像素，不读 prop）
  const colored = cases.filter(c => c.ratio != null)
  const badColor = colored.filter(c => c.ratio > COLOR_RATIO_MAX)
  check(colored.length >= 2 && badColor.length === 0,
    `雾色与底色一致（${colored.map(c => c.ratio.toFixed(2)).join('/')} ≤${COLOR_RATIO_MAX}）${badColor.length ? ' → ' + badColor.map(c => `${c.name} ${c.ratio.toFixed(2)}:1（${c.px}）`).join(' / ') : ''}`)

  check(errors.length === 0, `${vw} 宽下运行时错误 0 条${errors.length ? ' → ' + errors.slice(0, 2).join(' | ') : ''}`)

  console.log('  明细：' + cases.map(c => `${c.name}[${c.i}] ${c.canScroll ? '滚' : '静'} ${c.sh}/${c.ch} op ${c.opTop.toFixed(2)}→${c.opMid.toFixed(2)}→${c.opMax.toFixed(2)}`).join(' | '))
  await page.close()
}

await runViewport(1440, 900)
await runViewport(390, 844)

console.log(`\n滚动渐隐 e2e：${pass} 通过 / ${fails.length} 失败`)
await browser.close()
if (fails.length) process.exit(1)
