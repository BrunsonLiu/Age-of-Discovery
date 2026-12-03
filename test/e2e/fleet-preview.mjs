/**
 * 舰队面板「查看 3D」：展开后预览块必须真的看得见，收起按钮也还得在。
 *
 * 【为什么单列一套】844×390 实测（修复前）：面板正文只有 285px，
 * 180px 的预览块挂在按钮下方 —— 只有 66px 露在屏内，玩家看到一条船的顶棚，
 * 会以为模型没加载出来。修好之后又踩到第二个坑：把预览**居中**，
 * 「收起 3D」那颗按钮被顶到正文顶之上（按钮底 49 < 正文顶 65），想收起时没处点。
 * 现在按整张船卡对齐（短视口预览降到 150），并守住四件事：
 *   ① 点开：画布完整落在正文可视区内（不是"露出一点"）；
 *   ② 「收起 3D」按钮仍在正文可视区内且 ≥32px（否则收起不了）；
 *   ③ 短视口画布高度降一档（150），竖屏仍是 180；
 *   ④ 再点一次能收起（画布消失、按钮文案回到「查看 3D」）。
 *
 * 运行：node test/e2e/fleet-preview.mjs（BASE / EDGE_PATH 可覆盖）
 */
import puppeteer from 'puppeteer-core'

const BASE = process.env.BASE ?? 'http://localhost:5174/Age-of-Discovery/'
const SHOTS = '.workbuddy/shots'
const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'

let pass = 0
let fail = 0
const check = (ok, label) => {
  if (ok) { pass += 1; console.log(`  ✓ ${label}`) } else { fail += 1; console.log(`  ✗ ${label}`) }
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })

const VIEWPORTS = [
  { width: 320, height: 720, name: '320x720', touch: true, canvas: 180 },
  { width: 390, height: 844, name: '390x844', touch: true, canvas: 180 },
  { width: 844, height: 390, name: '844x390', touch: true, canvas: 150 },
]

for (const vp of VIEWPORTS) {
  console.log(`\n=== ${vp.name} ===`)
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.setViewport({ width: vp.width, height: vp.height, isMobile: vp.touch, hasTouch: vp.touch, deviceScaleFactor: 1 })
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 90000 })
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
  await page.reload({ waitUntil: 'networkidle2', timeout: 90000 })
  await page.waitForFunction(() => !!(window.__gameStore && window.__mapStore), { timeout: 30000 })
  await page.addStyleTag({ content: '[aria-label$="的致辞"]{display:none!important}' })
  await page.evaluate(() => {
    const s = window.__gameStore.getState()
    window.__gameStore.setState({
      gamePhase: 'playing', tutorialStep: -1, showHelp: false, activePanel: 'fleet', nation: 'spain',
      fleet: { ...s.fleet, gold: 3000, currentPortId: 1, isSailing: false, day: 40 },
    })
    window.__mapStore.setState({ viewMode: 'chart' })
  })
  await page.waitForSelector('[data-testid="fleet-panel"]', { visible: true, timeout: 20000 })
  await sleep(1200)

  /*
   * ---- 资源条不许挤出卡片 ----
   * 2026-12-03 在 320 实测：四列定宽（标签 32 + 提示 88 + 数值 72）+ 最小轨道 48
   * 合计 287 > 正文 280 ——「100/200」右缘到 306，而卡片右缘在 300，
   * 数字直接压在边框上（舰船卡的「60/60」更远，超出 22px）。
   * 窄屏把提示/数值两列各收一档后，这里守三件事：行不横向溢出、数值右缘不超行右缘、
   * 提示与数值都没被截成省略号。
   */
  const bars = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="fleet-panel"]')
    const rows = [...panel.querySelectorAll('div')]
      .filter(d => /flex items-center gap-2/.test(String(d.className)) && d.children.length === 5)
    return rows.map(d => {
      const kids = [...d.children]
      const val = kids[kids.length - 1]
      const hint = kids[kids.length - 2]
      const db = d.getBoundingClientRect()
      const vb = val.getBoundingClientRect()
      return {
        row: [Math.round(db.left), Math.round(db.right)],
        overflow: d.scrollWidth > d.clientWidth + 1,
        valRight: Math.round(vb.right), rowRight: Math.round(db.right),
        hintClip: hint.scrollWidth > hint.clientWidth + 1,
        valClip: val.scrollWidth > val.clientWidth + 1,
      }
    })
  })
  check(bars.length >= 4, `${vp.name}：舰队里有 ${bars.length} 条资源行`)
  check(bars.length >= 4 && bars.every(b => !b.overflow && b.valRight <= b.rowRight + 1),
    `${vp.name}：资源条不溢出卡片（${bars.map(b => `${b.valRight}/${b.rowRight}`).join(' ')}）`)
  check(bars.length >= 4 && bars.every(b => !b.hintClip && !b.valClip),
    `${vp.name}：资源条的提示与数值都没被截成省略号`)

  // 把「查看 3D」滚进来，用真实命中确认可点
  const hit = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="fleet-panel"]')
    const btn = [...panel.querySelectorAll('button')].find(x => /查看 3D/.test(x.textContent || ''))
    if (!btn) return null
    btn.scrollIntoView({ block: 'center' })
    const r = btn.getBoundingClientRect()
    const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
    return { ok: !!el && (el === btn || btn.contains(el)), h: Math.round(r.height), label: btn.innerText.trim() }
  })
  check(!!hit, `${vp.name}：舰队里有「查看 3D」按钮`)
  check(!!hit && hit.h >= 32, `${vp.name}：「查看 3D」热区 ${hit?.h}px ≥ 32`)
  check(!!hit && hit.ok, `${vp.name}：「查看 3D」真实命中（不被别的层盖住）`)

  await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="fleet-panel"]')
    const btn = [...panel.querySelectorAll('button')].find(x => /查看 3D/.test(x.textContent || ''))
    btn?.click()
  })
  // 3D chunk 是懒加载的，等画布真的挂上来
  await page.waitForFunction(() => !!document.querySelector('[data-testid="fleet-panel"] canvas'), { timeout: 30000 })
  await sleep(900)

  const opened = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="fleet-panel"]')
    const body = panel.querySelector('.overflow-y-auto')
    const br = body.getBoundingClientRect()
    const canvas = panel.querySelector('canvas')
    const cr = canvas?.getBoundingClientRect()
    const collapse = [...panel.querySelectorAll('button')].find(x => /收起 3D/.test(x.textContent || ''))
    const xr = collapse?.getBoundingClientRect()
    const visible = cr ? Math.max(0, Math.min(cr.bottom, br.bottom) - Math.max(cr.top, br.top)) : 0
    return {
      body: { top: Math.round(br.top), bottom: Math.round(br.bottom) },
      canvas: cr ? { top: Math.round(cr.top), bottom: Math.round(cr.bottom), h: Math.round(cr.height), w: Math.round(cr.width) } : null,
      visible, visibleRatio: cr && cr.height ? visible / cr.height : 0,
      collapse: xr ? { top: Math.round(xr.top), bottom: Math.round(xr.bottom), h: Math.round(xr.height) } : null,
      collapseInBody: xr ? xr.top >= br.top - 1 && xr.bottom <= br.bottom + 1 : null,
      docWidth: document.documentElement.scrollWidth, W: innerWidth,
    }
  })
  check(!!opened.canvas, `${vp.name}：展开后画布挂上了`)
  check(opened.visibleRatio >= 0.99,
    `${vp.name}：画布整块在正文可视区（${opened.visibleRatio ? Math.round(opened.visibleRatio * 100) : 0}%，${opened.canvas?.top}~${opened.canvas?.bottom} / ${opened.body.top}~${opened.body.bottom}）`)
  check(opened.canvas && Math.abs(opened.canvas.h - vp.canvas) <= 2,
    `${vp.name}：画布高度按视口分档 ${vp.canvas}（实际 ${opened.canvas?.h}）`)
  check(!!opened.collapseInBody && opened.collapse.h >= 32,
    `${vp.name}：「收起 3D」仍在可视区内（${opened.collapse?.top}~${opened.collapse?.bottom}，高 ${opened.collapse?.h}）`)
  check(opened.docWidth <= opened.W + 1, `${vp.name}：无横向溢出（${opened.docWidth}/${opened.W}）`)

  await page.screenshot({ path: `${SHOTS}/fleet-preview-${vp.name}.png` })

  // 再点一次：收起
  await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="fleet-panel"]')
    const btn = [...panel.querySelectorAll('button')].find(x => /收起 3D/.test(x.textContent || ''))
    btn?.click()
  })
  await sleep(600)
  const closed = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="fleet-panel"]')
    return {
      canvas: !!panel.querySelector('canvas'),
      backLabel: [...panel.querySelectorAll('button')].some(x => /查看 3D/.test(x.textContent || '')),
    }
  })
  check(!closed.canvas, `${vp.name}：再点一次画布被移除`)
  check(closed.backLabel, `${vp.name}：按钮文案回到「查看 3D」`)

  check(errors.length === 0, `${vp.name}：无页面错误${errors.length ? ' → ' + errors[0] : ''}`)
  await page.close()
}

await browser.close()
console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
process.exit(fail === 0 ? 0 : 1)
