// 3D 海图回归（2026-12-15「优化 3D」）：
//   ① 3D 渲染模式下不叠 2D 的 DOM 天气层（WeatherFx）—— 2D 仍照常渲染
//   ② 底栏画质按钮在 3D 里真的生效：写进后处理 uniform，并改 renderer 的 pixelRatio
//
// 【为什么①必须两向验】
//   只验「3D 下没有 .wx-gust」可能是把整层删了；只验「2D 下有」可能是 3D 懒得挂。
//   所以先 2D（航行 + 暴风雨）看见它，再切 3D（同一状态）看见它消失，最后切回 2D 它又回来。
//   实测代价：3D 航行 + 暴风雨时本层把帧率从 59.9 拖到 37.4（Intel UHD 630 / 1440×900）。
// 【为什么②读实际 uniform 而不是预设表】
//   读预设只能证明表里写了数，证明不了画质按钮写进去了（这一项之前正是漏的）。
let puppeteer
try { puppeteer = (await import('puppeteer-core')).default } catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer.js')).default }
const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const sleep = ms => new Promise(r => setTimeout(r, ms))

let pass = 0, fail = 0
const ok = (cond, msg) => { if (cond) { pass++; console.log(`  ✓ ${msg}`) } else { fail++; console.log(`  ✗ FAIL: ${msg}`) } }

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push(e.message))
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 })
await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 90000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem('aod.quality', 'mid') })
await page.reload({ waitUntil: 'networkidle2', timeout: 90000 })
await sleep(2600)

const clickIn = (o, t) => page.evaluate((o, t) => {
  const ov = [...document.querySelectorAll('div.fixed.inset-0, div[role=dialog]')].find(x => new RegExp(o).test(x.textContent || ''))
  const btn = ov && [...ov.querySelectorAll('button')].find(x => new RegExp(t).test(x.textContent || ''))
  if (btn) btn.click()
}, o, t)
for (const [a, c] of [['翻开日志', '翻开日志'], ['塞维利亚港', '继续']]) { await clickIn(a, c); await sleep(450) }
await page.evaluate(() => document.querySelector('button[data-mode="captain"]')?.click()); await sleep(400)
await clickIn('你想怎么玩', '继续'); await sleep(700)
await page.evaluate(() => {
  const o = [...document.querySelectorAll('div.fixed.inset-0')].find(x => /选择你的天赋/.test(x.textContent || ''))
  o && [...o.querySelectorAll('button')].filter(b => /商界血脉|铁壁舰长|魅力领袖|天生探险家|随船医生/.test(b.textContent || '')).at(0)?.click()
}); await sleep(400)
await clickIn('选择你的天赋', '启航'); await sleep(1500)
await page.evaluate(() => [...document.querySelectorAll('button')].find(x => /跳过引导/.test(x.textContent || ''))?.click()); await sleep(450)
await page.keyboard.press('Escape'); await sleep(350)
await page.keyboard.press('Escape'); await sleep(800)

// 置「航行中 + 暴风雨」：WeatherFx 只在 isSailing && kind !== 'clear' 时渲染
const setStorm = () => page.evaluate(() => {
  const s = window.__gameStore
  const st = s.getState()
  s.setState({
    fleet: { ...st.fleet, isSailing: true },
    weather: { ...st.weather, kind: 'storm', windDir: 70, windSpeed: 22, duration: 9999 },
  })
})
const wxPresent = () => page.evaluate(() => ({
  gust: !!document.querySelector('.wx-gust'),
  kind: window.__gameStore.getState().weather.kind,
  renderMode: window.__mapStore.getState().renderMode,
}))

/* ---- ① 2D 下天气层必须在 ---- */
await setStorm(); await sleep(1500)
let s = await wxPresent()
ok(s.renderMode === '2d' && s.kind === 'storm', `前置：2D + 暴风雨（mode=${s.renderMode}, kind=${s.kind}）`)
ok(s.gust, '2D 航行 + 暴风雨：DOM 天气层存在（.wx-gust 命中）')

/* ---- 切 3D，同一状态 ---- */
await page.evaluate(() => document.querySelector('[data-testid="map-mode-toggle"]')?.click())
let ready = false
for (let i = 0; i < 160; i++) {
  ready = await page.evaluate(() =>
    window.__mapStore?.getState?.().renderMode === '3d'
    && !!window.__map3d
    && !document.querySelector('[data-testid="map3d-booting"]'))
  if (ready) break
  await sleep(250)
}
ok(ready, '3D 海图就绪（__map3d 可读、加载层已撤）')
await setStorm(); await sleep(1500)
s = await wxPresent()
ok(s.renderMode === '3d' && s.kind === 'storm', `3D 下仍是暴风雨（kind=${s.kind}）`)
ok(!s.gust, '3D 航行 + 暴风雨：不再叠 2D 的 DOM 天气层（.wx-gust 为 null）')
const wxAny = await page.evaluate(() => document.querySelectorAll('[style*="z-index: 450"]').length)
ok(wxAny === 0, `3D 的 chart-layer 里没有任何 z-index:450 的天气容器（实测 ${wxAny} 个）`)

/* ---- ② 画质按钮：三档逐项落进 uniform 与 pixelRatio ---- */
const readQ = () => page.evaluate(() => {
  const btn = document.querySelector('[data-testid="quality-toggle"]')
  const m = window.__map3d
  return {
    q: btn?.getAttribute('data-quality') ?? null,
    pr: m?.renderer.getPixelRatio() ?? null,
    set: m?.post.debugSettings?.() ?? null,
    dpr: window.devicePixelRatio,
  }
})
const clickQ = async () => {
  await page.evaluate(() => document.querySelector('[data-testid="quality-toggle"]')?.click())
  await sleep(350)
  return readQ()
}
const EXPECT = {
  low: { fxaa: false, grain: 0, bloomScale: 0.55, cap: 0.85 },
  mid: { fxaa: true, grain: 0.016, bloomScale: 1, cap: 1.15 },
  high: { fxaa: true, grain: 0.022, bloomScale: 1, cap: 1.5 },
}
let q = await readQ()
ok(q.q === 'mid', `初始档位 mid（实得 ${q.q}）`)
const checkQ = (label, st, level) => {
  const e = EXPECT[level]
  const prOk = Math.abs(st.pr - Math.min(st.dpr, e.cap)) < 1e-6
  ok(st.q === level && st.set && st.set.fxaa === e.fxaa && Math.abs(st.set.grain - e.grain) < 1e-6
    && Math.abs(st.set.bloomScale - e.bloomScale) < 1e-6 && prOk,
    `${label}：uniform 与 pixelRatio 落到 ${level} 档（fxaa=${st.set?.fxaa} grain=${st.set?.grain} bloom×${st.set?.bloomScale} pr=${st.pr}）`)
}
checkQ('初始', q, 'mid')
q = await clickQ(); checkQ('点一次', q, 'high')
q = await clickQ(); checkQ('点两次', q, 'low')
ok(q.pr < 1, `low 档真的降了内部渲染分辨率（pr=${q.pr} < 1）`)
q = await clickQ(); checkQ('点三次（回 mid）', q, 'mid')

/* ---- 切回 2D：天气层回来（证明没把 2D 一起关掉）---- */
await page.evaluate(() => document.querySelector('[data-testid="map-mode-toggle"]')?.click())
let back2d = false
for (let i = 0; i < 40; i++) {
  back2d = await page.evaluate(() => window.__mapStore?.getState?.().renderMode === '2d')
  if (back2d) break
  await sleep(250)
}
await setStorm(); await sleep(1300)
s = await wxPresent()
ok(back2d && s.gust, '切回 2D 后同一状态下 DOM 天气层仍在（.wx-gust 命中）')

ok(errors.length === 0, `无运行时错误（${errors.length}${errors.length ? '：' + errors.slice(0, 2).join(' | ') : ''}）`)
console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
await browser.close()
process.exit(fail === 0 ? 0 : 1)
