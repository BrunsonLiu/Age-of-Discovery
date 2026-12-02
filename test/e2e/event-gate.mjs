// 取向门槛（R3）的**可发现性**：被挡掉的选项原来完全不可见，
// 同一事件别人四个选项、你三个，看起来像内容缺失。
// 现在事件卡底部会写一行「另有 N 条路，要「胆识 3」才看得见」。
//
// 判据：不够门槛 → 提示在、选项数少一条；够门槛 → 提示消失、选项多一条（带徽章）。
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
  { width: 844, height: 390, name: '844x390', mobile: true },
]

/** 北海巨妖第 4 个选项要 bold≥3（data/events.ts） */
const EVENT_TITLE = '北海巨妖'


// 先落到站点，后面才能在页面里清 storage（about:blank 上访问 localStorage 会被拒）
await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 90000 })

for (const vp of VIEWPORTS) {
  for (const bold of [2, 3]) {
    console.log(`\n===== ${vp.name} · 胆识 ${bold} =====`)
    await page.setViewport({ width: vp.width, height: vp.height, isMobile: vp.mobile, hasTouch: vp.mobile, deviceScaleFactor: 1 })
    await page.evaluate(() => { localStorage.clear() })
    await page.reload({ waitUntil: 'networkidle2', timeout: 90000 })
    await page.waitForFunction(() => !!(window.__gameStore && window.__mapStore), { timeout: 30000 })
    await page.addStyleTag({ content: '[aria-label$="的致辞"]{display:none!important}' })
    await page.evaluate(async ({ title, bold }) => {
      const mod = await import('/Age-of-Discovery/src/data/events.ts')
      const ev = mod.events.find(e => e.title === title)
      const s = window.__gameStore.getState()
      window.__gameStore.setState({
        gamePhase: 'event', gameMode: 'captain', tutorialStep: -1,
        currentEvent: ev, activePanel: null, showHelp: false,
        pendingVoyage: null, pendingHelm: null, pendingSegment: null,
        notoriety: { bold },
        fleet: { ...s.fleet, gold: 500, currentPortId: 1, isSailing: false },
      })
      window.__mapStore.setState({ viewMode: 'chart', renderMode: '2d', recordsOpen: false })
    }, { title: EVENT_TITLE, bold })
    await page.waitForSelector('[role="dialog"][aria-label^="事件："]', { visible: true, timeout: 20000 })
    await sleep(600)

    const r = await page.evaluate(() => {
      const dlg = document.querySelector('[role="dialog"][aria-label^="事件："]')
      // 选项按钮都是 .plate-btn（不含「站在一边看」那种次级按钮）
      const btns = [...dlg.querySelectorAll('button.plate-btn')]
        .filter(b => !/站在一边看/.test(b.innerText || ''))
      const hint = dlg.querySelector('[data-testid="event-gated-hint"]')
      const hr = hint?.getBoundingClientRect()
      return {
        choices: btns.length,
        badge: !!dlg.querySelector('[data-axis="bold"]'),
        hint: hint ? { text: (hint.textContent || '').replace(/\s+/g, ' ').trim(), top: Math.round(hr.top), bottom: Math.round(hr.bottom) } : null,
        vh: innerHeight,
        docWidth: document.documentElement.scrollWidth, W: innerWidth,
      }
    })

    if (bold < 3) {
      check(r.choices === 3, `${vp.name}·胆识${bold}：门槛未达时只有 3 个选项（${r.choices}）`)
      check(!!r.hint, `${vp.name}·胆识${bold}：给出了「另有几路」的提示（「${r.hint?.text ?? '无'}」）`)
      // 轴的中文名以 NOTORIETY_LABELS 为准（胆识那条轴在 UI 里叫「鲁猛」）
      check(!!r.hint && /另有 1 条路/.test(r.hint.text) && /3/.test(r.hint.text), `${vp.name}·胆识${bold}：提示写清门槛（${r.hint?.text}）`)
      check(!!r.hint && r.hint.bottom <= r.vh + 1, `${vp.name}·胆识${bold}：提示在首屏内（底 ${r.hint?.bottom} ≤ ${r.vh}）`)
      check(!r.badge, `${vp.name}·胆识${bold}：够不到门槛时不该出现徽章`)
    } else {
      check(r.choices === 4, `${vp.name}·胆识${bold}：够门槛后多出第 4 个选项（${r.choices}）`)
      check(r.badge, `${vp.name}·胆识${bold}：第 4 个选项带门槛徽章`)
      check(!r.hint, `${vp.name}·胆识${bold}：已经够门槛，不再提示「另有几路」`)
    }
    check(r.docWidth <= r.W + 1, `${vp.name}·胆识${bold}：无横向溢出（${r.docWidth}/${r.W}）`)
    await page.screenshot({ path: `${SHOTS}/event-gate-${vp.name}-bold${bold}.png` })
  }
}

check(errors.length === 0, `全程运行时错误 0 条${errors.slice(0, 3).join(' | ')}`)
console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
await browser.close()
if (fail) process.exit(1)
