// 港口面板的五个铜牌（修理 / 补给 / 招募 / 贸易 / 造船厂）在手机上是不是真的"跳到位"。
// 这五个按钮的行为是 scrollIntoView({ block:'center' }) 到对应栏，
// 而港口面板在手机上是一整屏滚动容器 —— 桌面量过（port-services 跑 1440），
// 窄屏与横屏的滚动容器高度不同，跳转很容易落空或把标题顶出屏。
let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const SHOTS = process.env.SHOTS_DIR ?? '.workbuddy/shots'
const sleep = ms => new Promise(r => setTimeout(r, ms))
let pass = 0, fail = 0
const check = (ok, label) => {
  if (ok) { pass++; console.log('  ✓', label) }
  else { fail++; console.log('  ✗ FAIL:', label) }
}

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push(e.message))

const VIEWPORTS = [
  { width: 320, height: 720, name: '320x720', mobile: true },
  { width: 390, height: 844, name: '390x844', mobile: true },
  { width: 844, height: 390, name: '844x390', mobile: true },
]

async function openPort(vp) {
  await page.setViewport({
    width: vp.width, height: vp.height,
    isMobile: vp.mobile, hasTouch: vp.mobile, deviceScaleFactor: 1,
  })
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
      gamePhase: 'playing', gameMode: 'captain', tutorialStep: -1, nation: 'spain',
      currentEvent: null, activePanel: 'port', showHelp: false,
      pendingVoyage: null, pendingHelm: null, pendingSegment: null,
      fleet: {
        ...s.fleet, gold: 500, currentPortId: 1, isSailing: false, day: 40,
        // 让旗舰带伤出发：修理栏才会渲染价格按钮（船体完好时那一栏只有「完好」两个字）
        ships: s.fleet.ships.map((sh, i) => i === 0 ? { ...sh, durability: Math.max(1, Math.round(sh.maxDurability * 0.5)) } : sh),
      },
    })
    window.__mapStore.setState({ viewMode: 'chart', renderMode: '2d', recordsOpen: false })
    for (let i = 0; i < 20 && window.__dialogueStore?.getState?.().scriptId; i++) {
      window.__dialogueStore.getState().skip()
    }
  })
  await page.waitForSelector('[data-testid$="-panel"]', { visible: true, timeout: 20000 })
  await sleep(700)
}

for (const vp of VIEWPORTS) {
  console.log(`\n===== ${vp.name} =====`)
  await openPort(vp)

  const hasPanel = await page.evaluate(() => !!document.querySelector('[data-service="supply"]'))
  check(hasPanel, `${vp.name}：港口面板有五个铜牌`)
  if (!hasPanel) continue

  /*
   * ---- 归属行与脚注：两个"字面上的小口子" ----
   * 实测（2026-12-03）：320 上「本港由王室话事」右侧只有一个「中立（0）」，
   * 0 是什么没说；脚注折行后第二行以「· 军官与船员在下面」开头 ——
   * 一个没有前项的间隔号。两处都已改，这里量文字本身，不量颜色。
   */
  const copy = await page.evaluate(() => {
    const nameEl = [...document.querySelectorAll('span')].filter(el => /本港由.+话事/.test(el.textContent || '')).pop()
    const row = nameEl?.parentElement
    const rr = row?.getBoundingClientRect()
    const footer = document.querySelector('[data-testid="port-panel-footer"]')
    const lines = footer ? footer.innerText.split('\n').map(s => s.trim()).filter(Boolean) : []
    return {
      rowText: (row?.innerText || '').replace(/\s+/g, ' ').trim(),
      rowH: rr ? Math.round(rr.height) : null,
      rowW: rr ? Math.round(rr.width) : null,
      lines, orphanDot: lines.some(l => l.startsWith('·')),
    }
  })
  check(/声望\s*[+-]?\d+/.test(copy.rowText),
    `${vp.name}：归属行写着「声望 + 数字」，不是光一个括号数字（「${copy.rowText}」）`)
  check(!!copy.rowH && copy.rowH <= 40,
    `${vp.name}：归属行仍是单行（高 ${copy.rowH}px ≤ 40，宽 ${copy.rowW}）`)
  check(!copy.orphanDot,
    `${vp.name}：页脚换行后没有以「·」开头的孤行（${copy.lines.map(l => `「${l}」`).join(' / ')}）`)

  for (const svc of ['repair', 'supply', 'recruit']) {
    // 滚回顶部，再点铜牌（真实触摸）
    await page.evaluate(() => {
      const scroller = [...document.querySelectorAll('*')].find(el => el.scrollHeight > el.clientHeight + 40 && getComputedStyle(el).overflowY === 'auto')
      scroller?.scrollTo({ top: 0 })
    })
    await sleep(250)
    const pt = await page.evaluate((s) => {
      const b = document.querySelector(`[data-service="${s}"]`)
      const r = b.getBoundingClientRect()
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, hit: !!hit && (hit === b || b.contains(hit)), w: Math.round(r.width), h: Math.round(r.height) }
    }, svc)
    check(pt.hit && Math.min(pt.w, pt.h) >= 32, `${vp.name}：铜牌「${svc}」可点且 ≥32px（${pt.w}×${pt.h}）`)
    if (!pt.hit) continue
    await page.touchscreen.tap(pt.x, pt.y)
    await sleep(700) // smooth scroll
    const land = await page.evaluate((s) => {
      const a = document.querySelector(`[data-service-anchor="${s}"]`)
      if (!a) return { exists: false }
      const r = a.getBoundingClientRect()
      return {
        exists: true,
        top: Math.round(r.top), bottom: Math.round(r.bottom),
        h: Math.round(r.height),
        inView: r.top >= 0 && r.top < innerHeight,
        // 这一栏里真正的动作按钮（确认/购买/雇佣）是否也在视口内
        action: (() => {
          const btn = [...a.querySelectorAll('button')].find(b => b.getBoundingClientRect().height > 0)
          if (!btn) return null
          const br = btn.getBoundingClientRect()
          return { label: (btn.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 12), top: Math.round(br.top), bottom: Math.round(br.bottom), inView: br.top >= 0 && br.bottom <= innerHeight + 1 }
        })(),
      }
    }, svc)
    check(land.exists && land.inView, `${vp.name}：「${svc}」跳转后该栏顶部在屏内（top ${land.top}）`)
    check(!!land.action && land.action.inView, `${vp.name}：「${svc}」栏里的操作按钮也在屏内（${land.action?.label ?? '无'} @${land.action?.top}）`)
  }

  await page.screenshot({ path: `${SHOTS}/port-jump-${vp.name}.png` })
  await page.evaluate(() => window.__gameStore.setState({ activePanel: null }))
  await sleep(300)
}

check(errors.length === 0, `全程运行时错误 0 条${errors.slice(0, 3).join(' | ')}`)
console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
await browser.close()
if (fail) process.exit(1)
