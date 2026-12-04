// 底栏宽度自适应：**装不下时必须折行，不许把右侧控件切掉**。
//
// 为什么单开一条：这一条 `flex-wrap` 曾是 `min-[1360px]:flex-nowrap`。
// 1360 是个猜出来的数，而底栏的自然宽度随**游戏状态**变：
// 停泊时只有"船名 · 点击地图设定航向"，一航行就多出目的港、进度、剩余天数、
// 方针与「差 N 天」提示。2026-12-04 实测（第 61 天 / 航行中 / 补给紧张）：
//   · 1366 → 内容 1410，nowrap 生效 → 右端最后一个控件被窗口切掉一半
//   · 1536 与 1680（金币 999999 / 第 999 天）→ 同样溢出
// 而所有"元素越界"类巡检都抓不到它：祖先有 overflow:hidden，
// documentElement.scrollWidth 不增长，只有底栏自己知道自己被切了。
//
// 判据只有两条，但都直接量"有没有被切"：
//   ① `bar.scrollWidth <= bar.clientWidth + 1`（底栏内部不溢出）
//   ② 每个子项右缘 ≤ 视口（不是"文档宽度没涨"，而是真的在屏内）
// 另外钉一条：1440 常见数据下必须仍是**一行**（否则就是"到处折行"的过度反应）。
let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const sleep = ms => new Promise(r => setTimeout(r, ms))
let pass = 0
const fails = []
const check = (ok, label) => { if (ok) { pass++; console.log('  ✓', label) } else { fails.push(label); console.log('  ✗ FAIL:', label) } }

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push(e.message))

const measure = () => page.evaluate(() => {
  const bar = document.querySelector('.wood-beam--foot')
  if (!bar) return null
  const br = bar.getBoundingClientRect()
  const kids = [...bar.children].map(k => {
    const b = k.getBoundingClientRect()
    return { t: (k.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 8), left: Math.round(b.left), right: Math.round(b.right), top: Math.round(b.top) }
  })
  return {
    barW: Math.round(br.width), scrollW: bar.scrollWidth, clientW: bar.clientWidth, h: Math.round(br.height),
    /* 子项各自高度不同，top 天然差几个像素 —— 按 12px 聚成"行"再数 */
    rows: kids.reduce((acc, k) => {
      if (!acc.some(t => Math.abs(t - k.top) < 12)) acc.push(k.top)
      return acc
    }, []).length,
    maxRight: Math.max(...kids.map(k => k.right)), minLeft: Math.min(...kids.map(k => k.left)),
    vw: innerWidth,
    worst: kids.slice().sort((a, b) => b.right - a.right)[0],
  }
})

for (const [w, h, gold, day, mustOneRow] of [
  [1366, 768, 5200, 61, false],
  [1400, 800, 5200, 61, false],
  [1440, 900, 5200, 61, true],
  [1536, 864, 5200, 61, false],
  [1680, 900, 999999, 999, false],
]) {
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 })
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 120000 })
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
  await page.reload({ waitUntil: 'networkidle2', timeout: 120000 })
  await page.waitForFunction(() => !!(window.__gameStore && window.__mapStore), { timeout: 30000 })
  await page.addStyleTag({ content: '[aria-label$="的致辞"]{display:none!important}' })
  await page.evaluate(async (cfg) => {
    const { DIALOGUE_SCRIPTS } = await import('/Age-of-Discovery/src/utils/dialogue.ts')
    const s = window.__gameStore.getState()
    window.__gameStore.setState({
      dialogueSeen: DIALOGUE_SCRIPTS.map(x => x.id), gamePhase: 'playing', gameMode: 'captain', tutorialStep: -1,
      currentEvent: null, activePanel: null, showHelp: false, nation: 'ming', stance: 'steady',
      // 航行中 + 粮水都紧：三条资源条都带「差 N 天」提示，是底栏最宽的状态
      fleet: { ...s.fleet, gold: cfg.gold, currentPortId: 21, isSailing: true, day: cfg.day, fame: 64, morale: 72, food: 120, water: 140 },
      currentRoute: { id: -1, fromPortId: 21, toPortId: 20, distance: 3400, dangerLevel: 1, windFavor: 0.9, phenomenonFactor: 1 },
      routeProgress: 0.2, shipPosition: [10, 110],
      pendingVoyage: null, pendingHelm: null, pendingSegment: null,
    })
    window.__mapStore.setState({ viewMode: 'chart', renderMode: '2d', recordsOpen: false })
    for (let i = 0; i < 20 && window.__dialogueStore?.getState?.().scriptId; i++) window.__dialogueStore.getState().skip()
  }, { gold, day })
  await sleep(1400)

  const r = await measure()
  const tag = `${w}×${h}${gold > 1e5 ? '（后期数据）' : ''}`
  check(!!r, `${tag}：底栏存在`)
  if (!r) continue
  check(r.scrollW <= r.clientW + 1,
    `${tag}：底栏内部不溢出（scrollW ${r.scrollW} ≤ clientW ${r.clientW}）`)
  check(r.maxRight <= r.vw + 1,
    `${tag}：每个子项都在屏内（最右 ${r.maxRight} ≤ ${r.vw}，最右那块「${r.worst?.t}」）`)
  if (mustOneRow) {
    check(r.rows === 1 && r.h <= 62,
      `${tag}：常见数据下仍是紧凑一行（${r.rows} 行 / 高 ${r.h}px）`)
  }
  await page.screenshot({ path: `.workbuddy/shots/barfit-${w}.png`, clip: { x: w - 400, y: h - 110, width: 400, height: 110 } })
}
/*
 * ---- 对白浮层：折行的底栏也不能压住它 ----
 * 1024×768 实测（改前）：台词框底边 708，而底栏从 **670** 起（这条梁折成两行、98px），
 * 框的下半截铺在木纹上，「Esc 跳过致辞」那行字直接压在木梁里。
 * 原来写死 `bottom-[60px]`，是"木梁 58px"时代的读数。
 * 判据两条：框底 ≤ 栏顶；「Esc 跳过致辞」那行字自身也在栏顶之上。
 */
{
  await page.setViewport({ width: 1024, height: 768 })
  await sleep(600)
  await page.evaluate(() => {
    // 这一段开头为了别的判据把「…的致辞」整块 display:none 了，
    // 而那正是这个对白浮层的 aria-label —— 不撤掉的话量到的全是 0（实测 h=0）。
    document.querySelectorAll('style').forEach(x => { if (/的致辞/.test(x.textContent || '')) x.remove() })
    const st = window.__dialogueStore?.getState?.()
    st?.open?.('opening_pilot')
  })
  await sleep(700)
  const dlg = await page.evaluate(() => {
    const bar = document.querySelector('[data-tut="bottombar"]') || document.querySelector('[data-testid="mobile-bottom-bar"]')
    const barR = bar?.getBoundingClientRect()
    const box = document.querySelector('.dlg-box-in')
    const b = box?.getBoundingClientRect()
    const esc = [...document.querySelectorAll('*')].find(el => el.children.length === 0 && /Esc 跳过致辞/.test(el.textContent || ''))
    const er = esc?.getBoundingClientRect()
    return {
      barTop: barR ? Math.round(barR.top) : null,
      barH: barR ? Math.round(barR.height) : null,
      boxBottom: b ? Math.round(b.bottom) : null,
      escBottom: er ? Math.round(er.bottom) : null,
    }
  })
  check(dlg.boxBottom !== null && dlg.boxBottom > 0 && dlg.barTop !== null && dlg.boxBottom <= dlg.barTop,
    `1024：台词框停在底栏之上（框底 ${dlg.boxBottom} ≤ 栏顶 ${dlg.barTop}，栏高 ${dlg.barH}）`)
  check(dlg.escBottom === null || dlg.escBottom <= dlg.barTop,
    `1024：「Esc 跳过致辞」不压在木梁上（底 ${dlg.escBottom} ≤ ${dlg.barTop}）`)
  await page.evaluate(() => window.__dialogueStore?.getState?.().skip?.())
}

check(errors.length === 0, `全程运行时错误 0 条${errors.length ? ' → ' + errors[0] : ''}`)
console.log(`\n结果：${pass} 通过 / ${fails.length} 失败`)
await browser.close()
if (fails.length) process.exit(1)
