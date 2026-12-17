/**
 * 小游戏插图（第七批 A 组，2026-12-17）：开场横幅 / 进行中压暗底图。
 *
 * 守四件事：
 *   ① 7 张横幅都真的能取到（200 / image/webp），不是只在映射里写了个死地址；
 *   ② 开场屏横幅在文档流里 —— 横幅底边 ≤ 说明块顶边（横幅不压正文），
 *      且横幅按 1200:420 比例铺满面板内宽；
 *   ③ 短视口（844×390 横屏）开场屏放不下时能滚：外层可滚、滚到底开始按钮在屏内；
 *   ④ 进行中的底图是绝对定位、不接指针 —— 加了它之后整张卡仍在 390 屏内，
 *      退出按钮中心命中自己、不是命中底图。
 */
let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://127.0.0.1:5174/Age-of-Discovery/'
const sleep = ms => new Promise(r => setTimeout(r, ms))
let pass = 0, fail = 0
const check = (ok, label) => {
  if (ok) { pass++; console.log(`  ✓ ${label}`) }
  else { fail++; console.log(`  ✗ FAIL: ${label}`) }
}

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push(e.message))

async function boot(vw, vh, mobile) {
  await page.setViewport({ width: vw, height: vh, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1 })
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 90000 })
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
  await page.reload({ waitUntil: 'networkidle2', timeout: 90000 })
  await page.waitForFunction(() => !!(window.__gameStore && window.__mapStore), { timeout: 30000 })
  await page.evaluate(async () => {
    const d = await import('/Age-of-Discovery/src/utils/dialogue.ts')
    const s = window.__gameStore.getState()
    window.__gameStore.setState({
      gamePhase: 'playing', gameMode: 'captain', tutorialStep: -1,
      activePanel: null, currentEvent: null,
      dialogueSeen: d.DIALOGUE_SCRIPTS.map(x => x.id),
      fleet: { ...s.fleet, gold: 500, currentPortId: 1, isSailing: false },
    })
    window.__mapStore.setState({ viewMode: 'chart', renderMode: '2d', recordsOpen: false })
  })
  await sleep(500)
}

/** 塞一条带收帆小游戏的事件并点进开场屏 */
async function openIntro() {
  await page.evaluate(() => {
    window.__gameStore.setState({ currentEvent: null, gamePhase: 'playing' })
    setTimeout(() => {
      window.__gameStore.getState().setCurrentEvent({
        id: 9400, type: 'weather', sceneKey: 'storm', title: '横幅巡检',
        description: '只验小游戏横幅与底图。',
        choices: [{
          text: '开始挑战', miniGame: 'storm',
          outcomes: [{
            probability: 1, goldChange: 0, foodChange: 0, waterChange: 0,
            moraleChange: 0, durabilityChange: 0, crewChange: 0, description: '结束。',
          }],
        }],
      })
    }, 100)
  })
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => /开始挑战/.test(b.textContent || '')), { timeout: 8000 })
  await page.evaluate(() => [...document.querySelectorAll('button')].find(b => /开始挑战/.test(b.textContent || ''))?.click())
  await page.waitForSelector('[data-testid="minigame-panel"]', { timeout: 8000 })
  await sleep(400)
}

const measureIntro = () => page.evaluate(() => {
  const q = s => document.querySelector(s)
  const r = el => { const b = el?.getBoundingClientRect(); return b ? { t: Math.round(b.top), b: Math.round(b.bottom), l: Math.round(b.left), r: Math.round(b.right), w: Math.round(b.width), h: Math.round(b.height) } : null }
  const banner = q('[data-testid="minigame-banner"]')
  const img = banner?.querySelector('img')
  const brief = q('[data-testid="minigame-brief"]')
  const start = q('[data-testid="minigame-start"]')
  const panel = q('[data-testid="minigame-panel"]')
  const dialog = panel?.closest('[role="dialog"]')
  const pb = r(panel)
  const bb = r(banner)
  const br = r(brief)
  return {
    hasBanner: !!banner,
    loaded: img ? img.complete && img.naturalWidth > 0 : false,
    natural: img ? [img.naturalWidth, img.naturalHeight] : null,
    banner: bb, brief: br, start: r(start), panel: pb,
    ratio: bb && bb.h ? bb.w / bb.h : 0,
    dialogScroll: dialog ? { sh: dialog.scrollHeight, ch: dialog.clientHeight } : null,
    vh: innerHeight,
  }
})

/* ================= 桌面 1280×800 ================= */
console.log('=== 桌面 1280×800：横幅不压正文 ===')
await boot(1280, 800, false)

// ① 7 张横幅都取得到（dev server 下按 BASE 取，200 + image/webp）
{
  const all = await page.evaluate(async () => {
    const mod = await import('/Age-of-Discovery/src/data/miniGameArt.ts')
    const out = []
    for (const [id, u] of Object.entries(mod.MINI_GAME_ART)) {
      try {
        const res = await fetch(u)
        out.push({ id, ok: res.ok, ct: res.headers.get('content-type') || '', bytes: (await res.arrayBuffer()).byteLength })
      } catch (e) {
        out.push({ id, ok: false, ct: String(e), bytes: 0 })
      }
    }
    return out
  })
  check(all.length === 7, `映射里有 7 张横幅（实际 ${all.length}）`)
  check(all.every(x => x.ok), `7 张横幅都取得到（失败：${all.filter(x => !x.ok).map(x => x.id).join(',') || '无'}）`)
  check(all.every(x => /image\/webp/.test(x.ct)), `7 张横幅都是 image/webp（${[...new Set(all.map(x => x.ct))].join('/')}）`)
  check(all.every(x => x.bytes > 20000 && x.bytes < 62000),
    `7 张横幅体积在 20~62KB（实测 ${all.map(x => Math.round(x.bytes / 1024)).join('/')}KB）`)
}

await openIntro()
{
  const m = await measureIntro()
  check(m.hasBanner, '开场屏有横幅（minigame-banner）')
  check(m.loaded, `横幅图真的加载出来（natural ${m.natural?.join('×')}）`)
  check(m.natural && m.natural[0] === 960 && m.natural[1] === 336, `横幅发给浏览器的是 960×336（实际 ${m.natural?.join('×')}）`)
  check(Math.abs(m.ratio - 1200 / 420) < 0.02, `横幅按 1200:420 显示（${m.ratio.toFixed(3)}，期望 ${(1200 / 420).toFixed(3)}）`)
  check(!!m.banner && !!m.brief && m.banner.b <= m.brief.t + 1,
    `横幅不压正文（横幅底 ${m.banner?.b} ≤ 说明块顶 ${m.brief?.t}）`)
  check(!!m.banner && !!m.panel && m.banner.t >= m.panel.t && m.banner.r <= m.panel.r + 1,
    `横幅落在面板内、没撑出边框（横幅 ${m.banner?.l}~${m.banner?.r} / 面板 ${m.panel?.l}~${m.panel?.r}）`)
  check(!!m.start && m.start.b <= m.vh, `桌面 800 高：开始按钮在首屏内（底 ${m.start?.b} ≤ ${m.vh}）`)
}

console.log('=== 进行中：压暗底图不涨高度、不抢点击 ===')
await page.evaluate(() => document.querySelector('[data-testid="minigame-start"]')?.click())
await page.waitForSelector('[data-testid="minigame-bg"]', { timeout: 5000 })
await sleep(300)
{
  const r = await page.evaluate(() => {
    const bg = document.querySelector('[data-testid="minigame-bg"]')
    const img = bg
    const panel = document.querySelector('[data-testid="minigame-panel"]')
    const key = document.querySelector('[data-testid="storm-reef"]')
    const pb = panel.getBoundingClientRect()
    const br = bg.getBoundingClientRect()
    const kb = key?.getBoundingClientRect()
    const hit = kb ? document.elementFromPoint(kb.left + kb.width / 2, kb.top + kb.height / 2) : null
    return {
      bgLoaded: img ? img.complete && img.naturalWidth > 0 : false,
      pe: bg ? getComputedStyle(bg).pointerEvents : null,
      pos: bg ? getComputedStyle(bg).position : null,
      bgH: Math.round(br.height),
      panelH: Math.round(pb.height),
      keyHit: !!key && !!hit && (hit === key || key.contains(hit)),
      keyTag: hit?.tagName,
      keyTid: hit?.getAttribute?.('data-testid') || null,
    }
  })
  check(r.bgLoaded, '进行中底图加载成功')
  check(r.pos === 'absolute' && r.pe === 'none', `底图绝对定位且不接指针（position=${r.pos} pointer-events=${r.pe}）`)
  check(r.keyHit, `主操作中心命中的是控件自己而不是底图（命中 ${r.keyTid ?? r.keyTag}）`)
  check(r.panelH <= 800, `面板高度没被底图撑爆（${r.panelH} ≤ 800）`)
}
await page.evaluate(() => document.querySelector('[data-testid="minigame-cancel"]')?.click())
await page.waitForFunction(() => !document.querySelector('[data-testid="minigame-panel"]'), { timeout: 5000 })

/* ================= 短视口 844×390（横屏）：开场屏能滚 ================= */
console.log('=== 短视口 844×390：开场屏横幅不压正文、放不下能滚到开始按钮 ===')
await boot(844, 390, true)
await openIntro()
{
  const m = await measureIntro()
  check(m.hasBanner && m.loaded, '短视口开场屏横幅也加载出来')
  check(!!m.banner && !!m.brief && m.banner.b <= m.brief.t + 1,
    `短视口横幅不压正文（横幅底 ${m.banner?.b} ≤ 说明顶 ${m.brief?.t}）`)
  const scrollable = !!m.dialogScroll && m.dialogScroll.sh > m.dialogScroll.ch + 1
  check(scrollable, `开场屏比 390 高时外层可滚（scrollHeight ${m.dialogScroll?.sh} > clientHeight ${m.dialogScroll?.ch}）`)
  // 滚到底：开始按钮必须完整进入视口
  const after = await page.evaluate(() => {
    const dialog = document.querySelector('[data-testid="minigame-panel"]')?.closest('[role="dialog"]')
    if (dialog) dialog.scrollTop = dialog.scrollHeight
    const b = document.querySelector('[data-testid="minigame-start"]')?.getBoundingClientRect()
    return { top: b ? Math.round(b.top) : null, bottom: b ? Math.round(b.bottom) : null, vh: innerHeight }
  })
  await sleep(150)
  check(after.top != null && after.top >= 0 && after.bottom <= after.vh + 1,
    `短视口能滚到开始按钮（按钮 ${after.top}~${after.bottom} / 视口 ${after.vh}）`)
  // 点开始：进行中仍保持「整张卡在 390 屏内」（底图不涨高度）
  await page.evaluate(() => document.querySelector('[data-testid="minigame-start"]')?.click())
  await page.waitForSelector('[data-testid="minigame-bg"]', { timeout: 5000 })
  await sleep(250)
  const run = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="minigame-panel"]')
    const exit = document.querySelector('[data-testid="minigame-exit"]')
    const pb = panel.getBoundingClientRect()
    const er = exit.getBoundingClientRect()
    const hit = document.elementFromPoint(er.left + er.width / 2, er.top + er.height / 2)
    return {
      panelT: Math.round(pb.top), panelB: Math.round(pb.bottom),
      exitHit: hit === exit || exit.contains(hit),
      exitHitTid: hit?.getAttribute?.('data-testid') || hit?.tagName,
      vh: innerHeight,
    }
  })
  check(run.panelT >= -1 && run.panelB <= run.vh + 1,
    `844×390 进行中整张卡仍在屏内（${run.panelT}~${run.panelB} ≤ ${run.vh}）`)
  check(run.exitHit, `短视口退出按钮中心命中自己（命中 ${run.exitHitTid}）`)
}

check(errors.length === 0, `全程运行时错误 0 条${errors.length ? ' → ' + errors.slice(0, 3).join(' | ') : ''}`)
await browser.close()
console.log(`\n结论：${pass} 通过 / ${fail} 失败`)
process.exitCode = fail === 0 ? 0 : 1
