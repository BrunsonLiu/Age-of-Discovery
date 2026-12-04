// 四选项事件卡的可见性：最坏的一条事件（王室的密令 · 4 个选项，其中一条要求隐秘≥3）。
//
// 为什么单开一条：`narrow-overlay-audit` 只开过那一条带炮战的 3 选项事件；
// 2026-12-04 实测 4 选项的「王室的密令」在 844×390 上**一个选项都露不全**
// （首选项 321~409，屏幕 390），320×640 第三个被齐腰切开。
// 卡片是可滚的（overlay overflow-y-auto），滚是合法的 —— 但决策屏第一眼
// 连一个完整选项都没有，玩家会以为这屏坏了。
//
// 守三件：
//   ① 844×390：第一个选项必须完整在首屏（插图在这一档压到 400/50，给选项让位）；
//   ② 320×720：前三个选项完整可见（第 4 个允许在折叠线下，但必须有底部渐隐）；
//   ③ 内容超出时必须出现底部渐隐（fixed 的黑色渐变条），且它不吃点击。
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

for (const vp of [
  { width: 844, height: 390, name: '844x390', needFirst: 1 },
  { width: 320, height: 720, name: '320x720', needFirst: 3 },
  { width: 320, height: 640, name: '320x640', needFirst: 2 },
]) {
  await page.setViewport({ width: vp.width, height: vp.height, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 120000 })
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
  await page.reload({ waitUntil: 'networkidle2', timeout: 120000 })
  await page.waitForFunction(() => !!(window.__gameStore && window.__mapStore), { timeout: 30000 })
  await page.addStyleTag({ content: '[aria-label$="的致辞"]{display:none!important}' })
  await page.evaluate(async () => {
    const { DIALOGUE_SCRIPTS } = await import('/Age-of-Discovery/src/utils/dialogue.ts')
    const { events } = await import('/Age-of-Discovery/src/data/events.ts')
    const s = window.__gameStore.getState()
    const ev = events.find(e => e.choices.length === 4) ?? events[0]
    window.__gameStore.setState({
      dialogueSeen: DIALOGUE_SCRIPTS.map(x => x.id), gamePhase: 'playing', gameMode: 'captain', tutorialStep: -1,
      currentEvent: null, activePanel: null, showHelp: false, nation: 'ming',
      pendingVoyage: null, pendingHelm: null, pendingSegment: null,
      // 隐秘 3：把那条「以惯犯的口吻谈价」也放出来，这是这条事件的完整形态
      notoriety: { bold: 3, secret: 3 },
      fleet: { ...s.fleet, gold: 3000, currentPortId: 21, isSailing: false, day: 40, morale: 65 },
      factionRep: { crown: 42, guild: 12, brotherhood: -8, scholars: 3 },
    })
    window.__mapStore.setState({ viewMode: 'chart', renderMode: '2d', recordsOpen: false })
    for (let i = 0; i < 20 && window.__dialogueStore?.getState?.().scriptId; i++) window.__dialogueStore.getState().skip()
    await new Promise(r => setTimeout(r, 150))
    window.__gameStore.setState({ currentEvent: ev, gamePhase: 'event' })
  })
  await page.waitForSelector('[role="dialog"][aria-label^="事件："]', { visible: true, timeout: 20000 })
  await sleep(700)

  const r = await page.evaluate(() => {
    const dlg = document.querySelector('[role="dialog"][aria-label^="事件："]')
    const opts = [...dlg.querySelectorAll('button')]
      .filter(b => !/继续|关闭|返回|摊开|查看|小游戏/.test(b.textContent || ''))
      .filter(b => b.getBoundingClientRect().height > 40)
      .map(b => { const q = b.getBoundingClientRect(); return { t: (b.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 12), top: Math.round(q.top), bot: Math.round(q.bottom) } })
    const fade = [...dlg.querySelectorAll('div')].find(d => /fixed/.test(d.className) && /gradient-to-t/.test(d.className) && /bottom-0/.test(d.className))
    const fr = fade?.getBoundingClientRect()
    const hit = fade ? document.elementFromPoint(innerWidth / 2, innerHeight - 30) : null
    return {
      H: innerHeight, opts,
      full: opts.filter(o => o.top >= 0 && o.bot <= innerHeight + 1).length,
      fade: !!fade,
      fadeH: fr ? Math.round(fr.height) : 0,
      fadePointer: fade ? getComputedStyle(fade).pointerEvents : null,
      fadeBlocksClick: !!fade && !!hit && (hit === fade || fade.contains(hit)),
    }
  })
  console.log(`\n===== ${vp.name}（${r.opts.length} 个选项）=====`)
  r.opts.forEach(o => console.log(`   · ${o.t} @${o.top}~${o.bot}`))
  check(r.full >= vp.needFirst, `${vp.name}：首屏至少 ${vp.needFirst} 个选项完整可见（实际 ${r.full}）`)
  const overflow = r.opts.some(o => o.bot > r.H + 1)
  check(!overflow || (r.fade && r.fadeH >= 40),
    `${vp.name}：有选项在折叠线下时给底部渐隐${overflow ? `（${r.fadeH}px）` : '（无需）'}`)
  if (r.fade) {
    check(r.fadePointer === 'none' && !r.fadeBlocksClick,
      `${vp.name}：渐隐不吃点击（pointer-events=${r.fadePointer}）`)
  }
  await page.screenshot({ path: `.workbuddy/shots/event-fit-${vp.name}.png` })
}
check(errors.length === 0, `全程运行时错误 0 条${errors.length ? ' → ' + errors[0] : ''}`)
console.log(`\n结果：${pass} 通过 / ${fails.length} 失败`)
await browser.close()
if (fails.length) process.exit(1)
