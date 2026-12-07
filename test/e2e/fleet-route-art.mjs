/**
 * 舰队面板「推荐航线」：每一行要有一张目的港的画。
 *
 * 【为什么要这一套】这两行原来只有一枚 9~11px 的线性图标 + 港名 —— 而项目里
 * 21 个港一港一张画（`portImages`，缩略图 400×225，全部 512KB）。图鉴那边早把
 * 这条写进注释了：「只写「⚓ 马六甲 / 东方」，21 个格子排下来就是一本通讯录」。
 * 舰队面板是同一个问题：玩家在这一屏做的决定就是"往哪儿开"。
 *
 * 守四件事（都是"看起来加了图但其实没加"的常见死法）：
 *   ① 每条航线行里都有图，且 `naturalWidth > 0`（真解码出来了，不是 404）；
 *   ② 取的是**缩略图**（`/ports/thumb/`）而不是 150~390KB 的大图；
 *   ③ 两条航线不是同一张（一港一图，共用一张等于没画）；
 *   ④ 图不是 1px 占位、可见，且没有把右边的字挤出这一行（不横向溢出）。
 *
 * 运行：node test/e2e/fleet-route-art.mjs（BASE / EDGE_PATH 可覆盖）
 */
import puppeteer from 'puppeteer-core'

const BASE = process.env.BASE ?? process.env.GAME_URL ?? 'http://127.0.0.1:5174/Age-of-Discovery/'
const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const SHOTS = '.workbuddy/shots/panels'

let pass = 0
let fail = 0
const check = (ok, label) => {
  if (ok) { pass += 1; console.log(`  ✓ ${label}`) } else { fail += 1; console.log(`  ✗ ${label}`) }
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })

const VIEWPORTS = [
  { width: 1440, height: 900, name: '1440x900', touch: false },
  { width: 390, height: 844, name: '390x844', touch: true },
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
  await page.evaluate(async () => {
    const { DIALOGUE_SCRIPTS } = await import('/Age-of-Discovery/src/utils/dialogue.ts')
    const s = window.__gameStore.getState()
    window.__gameStore.setState({
      dialogueSeen: DIALOGUE_SCRIPTS.map(x => x.id),
      gamePhase: 'playing', gameMode: 'captain', tutorialStep: -1, showHelp: false,
      activePanel: 'fleet', nation: 'spain',
      fleet: { ...s.fleet, gold: 3000, currentPortId: 6, isSailing: false, day: 42, food: 42, water: 38, morale: 74, fame: 36 },
    })
    for (let i = 0; i < 20 && window.__dialogueStore?.getState?.().scriptId; i++) window.__dialogueStore.getState().skip()
    window.__mapStore.setState({ viewMode: 'chart' })
  })
  await page.waitForSelector('[data-testid="fleet-panel"]', { visible: true, timeout: 20000 })
  await sleep(1500)

  /* 图片是 loading="lazy"，滚到可见处再等一帧解码 */
  await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="fleet-panel"]')
    const scroller = panel.querySelector('.scroll-parchment')
    if (scroller) scroller.scrollTop = scroller.scrollHeight
  })
  await sleep(600)
  await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="fleet-panel"]')
    const scroller = panel.querySelector('.scroll-parchment')
    if (scroller) scroller.scrollTop = 0
  })
  await sleep(500)

  const m = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="fleet-panel"]')
    const imgs = [...panel.querySelectorAll('[data-testid^="route-thumb-"]')].map(img => {
      const r = img.getBoundingClientRect()
      const cs = getComputedStyle(img)
      const row = img.closest('button')
      return {
        routeId: img.dataset.routeId,
        src: img.getAttribute('src'),
        natural: [img.naturalWidth, img.naturalHeight],
        box: [Math.round(r.width), Math.round(r.height)],
        display: cs.display,
        visibility: cs.visibility,
        opacity: +cs.opacity,
        complete: img.complete,
        rowOverflow: row ? row.scrollWidth > row.clientWidth + 1 : null,
        rowH: row ? Math.round(row.getBoundingClientRect().height) : null,
        rowText: row ? (row.innerText || '').replace(/\s+/g, ' ').trim() : '',
      }
    })
    const routeBtns = [...panel.querySelectorAll('button')].filter(b => b.querySelector('[data-testid^="route-thumb-"]'))
    return { imgs, routeCount: routeBtns.length, panelHasRoutes: /推荐航线/.test(panel.innerText || '') }
  })

  /* 真值从数据表取：routeId → toPortId → 港名 → portThumb 的文件名 */
  const truth = await page.evaluate(async () => {
    const { routes } = await import('/Age-of-Discovery/src/data/routes.ts')
    const { ports } = await import('/Age-of-Discovery/src/data/ports.ts')
    const { portThumb } = await import('/Age-of-Discovery/src/data/portImages.ts')
    const out = {}
    for (const r of routes) {
      const p = ports.find(x => x.id === r.toPortId)
      out[r.id] = { nameCn: p?.nameCn ?? null, thumb: portThumb(r.toPortId) ?? null }
    }
    return out
  })

  check(m.panelHasRoutes, '舰队面板有「推荐航线」这一段')
  check(m.routeCount >= 2, `这一港渲染出 ≥2 条航线（实测 ${m.routeCount} 条）`)
  check(m.imgs.length === m.routeCount, `每条航线一行一张图（${m.imgs.length}/${m.routeCount}）`)
  check(m.imgs.every(i => i.natural[0] > 0 && i.natural[1] > 0),
    `每张都真的解码出来了（naturalWidth ${m.imgs.map(i => i.natural[0]).join('/')}）`)
  check(m.imgs.every(i => /\/assets\/ports\/thumb\//.test(i.src ?? '')),
    '取的是缩略图（/ports/thumb/），不是 150~390KB 的大图')
  check(new Set(m.imgs.map(i => i.src)).size === m.imgs.length,
    '两条航线不是同一张图（一港一图，共用一张等于没画）')
  check(m.imgs.every(i => i.box[0] >= 60 && i.box[1] >= 34),
    `图不是占位小块（实测 ${m.imgs.map(i => i.box.join('×')).join(', ')}）`)
  check(m.imgs.every(i => i.visibility === 'visible' && i.display !== 'none' && i.opacity >= 0.99),
    '图可见（visibility/display/opacity 三项都过）')
  check(m.imgs.every(i => i.rowOverflow === false),
    '加了图之后右边的字没被挤出这一行（不横向溢出）')
  check(m.imgs.every(i => (i.rowH ?? 0) >= 56),
    `航线行连着图一起变高（实测 ${m.imgs.map(i => i.rowH).join('/')}px）`)
  check(m.imgs.every(i => /海里/.test(i.rowText) && /天/.test(i.rowText)),
    '每一行仍带着「海里」与「约 N 天」（图不该挤掉决定用的数）')
  /*
   * 图文对位：这一行的图必须就是**这一行的目的港**。
   * 反向验证时会故意把两行的图对调 —— 只要图片和文字各自都"正常"，上面所有判据
   * 都照样绿，所以必须有一条判 src 与 rowText 的对应关系。
   */
  const wrong = m.imgs.filter((i) => {
    const t = truth[i.routeId]
    if (!t?.nameCn || !t.thumb) return true
    return !i.rowText.includes(t.nameCn) || i.src !== t.thumb
  })
  check(wrong.length === 0,
    `图与这一行的港对得上（错位 ${wrong.length} 条：${wrong.map(w => `${w.routeId}=${w.rowText.slice(0, 6)}`).join(' / ')}）`)
  check(errors.length === 0, `无运行时报错（${errors.slice(0, 2).join(' | ')}）`)

  if (vp.width === 1440) await page.screenshot({ path: `${SHOTS}/fleet-route-art.png` })
  await page.close()
}

await browser.close()
console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
process.exit(fail === 0 ? 0 : 1)
