// 关闭按钮一致性：8 个容器是不是同一个控件
//
// 跑法：先起 dev server，再 `node test/e2e/close-consistency.mjs`
//
// 【为什么单开一条】`V4 一致性矩阵` 在清单里挂了半个多月没有判据：
// `borderRadius` 在 test/ 下 0 命中，`visual-audit-2026-12-04` 的 P1 #5
// 「圆角与间距没有节奏」只有形容词。而关闭按钮是**玩家切换整屏时唯一
// 每次都会看到的控件**，它长什么样最能说明"这是不是一个应用"。
//
// 【改之前实测（.workbuddy/_probe-close.mjs，1440×900）】
//   5 个面板   88×38  圆角 2px  边框 rgb(163,127,52) 实金 + 金属牌底
//   航海志     88×42  圆角 2px  边框 rgba(138,108,42,.4) 半透明、无底
//   甲板       82×34  圆角 9999px  黑底 60%
//   邀请卡     32×32  圆角 4px  图标 13px（其余 14）
// 玩家看到的是：从港口切到航海志，右上角「回海图」高 4px、往下 12px（移动端）、
// 边框从实金变淡线。同一功能、同一位置、两副面孔。
//
// 【改法】抽成 `PanelCloseButton`（plate / pill / icon 三个变体），
// 四份手写全部换成它。变体只允许"材质随场景"（压在海面上的胶囊必须自带黑底），
// 尺寸档、圆角档、图标尺寸不放松 —— 那三条就是本文件的判据。
//
// 【判据为什么不含"距右/上内衬必须相同"】面板页头 `px-4`、航海志页头 `px-6`
// （手机），两者页边距本来就不同，按钮跟着自己的页头走。强行拉平要么改航海志
// 的整页页边距（标题、页签、页脚一起动），要么让按钮脱离页头单独定位 ——
// 两者都比"差 8px"更糟。这里只守"不许越界、不许贴边"。
const EXPECT_RADIUS = 2
const EXPECT_ICON = 14
const SIZE_TOL = 2
const EDGE_MIN = 4

let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

let pass = 0
const fails = []
const check = (ok, label) => { if (ok) { pass++; console.log('  ✓', label) } else { fails.push(label); console.log('  ✗ FAIL:', label) } }

const measure = (el, rootSel) => {
  if (!el) return null
  const root = document.querySelector(rootSel)
  const r = el.getBoundingClientRect()
  const rr = root ? root.getBoundingClientRect() : null
  const cs = getComputedStyle(el)
  const svg = el.querySelector('svg')
  const sr = svg ? svg.getBoundingClientRect() : null
  return {
    w: Math.round(r.width), h: Math.round(r.height),
    radius: parseFloat(cs.borderTopLeftRadius) || 0,
    radiusRaw: cs.borderTopLeftRadius,
    border: cs.borderTopColor,
    icon: sr ? Math.round(sr.width) : 0,
    text: (el.textContent || '').trim(),
    // 越界：按钮矩形必须落在容器内；贴边：距右/上至少有 EDGE_MIN
    inside: rr ? (r.left >= rr.left - 1 && r.right <= rr.right + 1 && r.top >= rr.top - 1 && r.bottom <= rr.bottom + 1) : false,
    insetR: rr ? Math.round(rr.right - r.right) : null,
    insetT: rr ? Math.round(r.top - rr.top) : null,
  }
}

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })

async function boot(page) {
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
}

async function reset(page) {
  await page.evaluate(() => {
    window.__gameStore.setState({ activePanel: null, showHelp: false })
    window.__mapStore.setState({ deckView: false, recordsOpen: false })
  })
  await sleep(450)
}

const CASES = [
  ['港口',   'window.__gameStore.setState({activePanel:"port"})',     '[data-testid="port-panel-close"]',     '[data-testid="port-panel"]'],
  ['贸易',   'window.__gameStore.setState({activePanel:"trade"})',    '[data-testid="trade-panel-close"]',    '[data-testid="trade-panel"]'],
  ['造船',   'window.__gameStore.setState({activePanel:"shipyard"})', '[data-testid="shipyard-panel-close"]', '[data-testid="shipyard-panel"]'],
  ['舰队',   'window.__gameStore.setState({activePanel:"fleet"})',    '[data-testid="fleet-panel-close"]',    '[data-testid="fleet-panel"]'],
  ['帮助',   'window.__gameStore.setState({showHelp:true})',          '[data-testid="help-panel-close"]',     '[data-testid="help-panel"]'],
  ['航海志', 'window.__mapStore.getState().openLogbook("task")',      '[data-testid="logbook-close"]',        '[data-testid="logbook-screen"]'],
]

async function runViewport(vw, vh) {
  console.log(`\n=== ${vw}×${vh} ===`)
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message))
  await page.setViewport({ width: vw, height: vh, deviceScaleFactor: 1 })
  await boot(page)

  const rows = {}
  const missing = []
  for (const [name, js, sel, root] of CASES) {
    await reset(page)
    await page.evaluate(js)
    await sleep(600)
    const m = await page.evaluate(measure, await page.$(sel), root)
    rows[name] = m
    if (!m) missing.push(name)
  }

  // ① 六个整屏容器都得有这个按钮
  check(missing.length === 0,
    `六个整屏容器都有关闭按钮${missing.length ? ' → 缺 ' + missing.join(' / ') : ''}`)

  const six = CASES.map(([n]) => rows[n]).filter(Boolean)
  const ws = six.map(r => r.w), hs = six.map(r => r.h)
  const dW = Math.max(...ws) - Math.min(...ws)
  const dH = Math.max(...hs) - Math.min(...hs)

  // ② 尺寸：宽/高极差 ≤2px（"同一控件"最直接的判据）
  check(six.length === 6 && dW <= SIZE_TOL && dH <= SIZE_TOL,
    `六处尺寸一致（宽 ${Math.min(...ws)}~${Math.max(...ws)} 极差 ${dW}、高 ${Math.min(...hs)}~${Math.max(...hs)} 极差 ${dH}，容差 ${SIZE_TOL}）${dW > SIZE_TOL || dH > SIZE_TOL ? ' → ' + six.map((r, i) => `${CASES[i][0]} ${r.w}×${r.h}`).join(' / ') : ''}`)

  // ③ 圆角：全都 2px（方角牌），不许出现 4px/6px 的中间档
  const badR = six.filter(r => Math.abs(r.radius - EXPECT_RADIUS) > 0.5)
  check(badR.length === 0,
    `圆角全部 ${EXPECT_RADIUS}px${badR.length ? ' → ' + badR.map(r => r.radiusRaw).join(' / ') : ''}`)

  // ④ 图标：只有一档 14px（之前邀请卡是 13）
  const badI = six.filter(r => r.icon !== EXPECT_ICON)
  check(badI.length === 0,
    `图标全部 ${EXPECT_ICON}px${badI.length ? ' → ' + badI.map(r => `${r.icon}px`).join(' / ') : ''}`)

  // ⑤ 材质：边框色相同（改前是 rgb(163,127,52) vs rgba(138,108,42,.4)）
  const borders = [...new Set(six.map(r => r.border))]
  check(borders.length === 1,
    `边框同色（${borders[0] ?? '无'}）${borders.length > 1 ? ' → ' + borders.join(' | ') : ''}`)

  // ⑥ 不许越界、不许贴边
  const outside = six.filter(r => !r.inside || r.insetR < EDGE_MIN || r.insetT < EDGE_MIN)
  check(outside.length === 0,
    `六处都在容器内且不贴边（最小内衬 ${Math.min(...six.map(r => Math.min(r.insetR ?? 0, r.insetT ?? 0)))}px）${outside.length ? ' → ' + outside.map(r => `${r.insetR}/${r.insetT}`).join(' / ') : ''}`)

  // ⑦ 甲板胶囊：材质必须不同（压在海面上），但图标与圆角档数不放松
  await reset(page)
  await page.evaluate(() => window.__mapStore.setState({ deckView: true }))
  await sleep(1400)
  const deck = await page.evaluate(measure, await page.$('[data-testid="deck-view-close"]'), '[data-testid="deck-view"]')
  check(!!deck && deck.radius > 100 && deck.icon === EXPECT_ICON && /回海图/.test(deck.text),
    `甲板是胶囊但共用图标（${deck ? `${deck.w}×${deck.h} 圆角 ${deck.radiusRaw} 图标 ${deck.icon} 「${deck.text}」` : '找不到'}）`)

  // ⑧ 邀请卡：32×32 的图标按钮，同一档圆角与图标
  await reset(page)
  await page.evaluate(() => {
    // 邀请条只在「刚靠岸」那一刻出现：先置 isSailing 再落回 false
    const g = window.__gameStore
    g.setState({ fleet: { ...g.getState().fleet, isSailing: true } })
    setTimeout(() => g.setState({ fleet: { ...g.getState().fleet, isSailing: false } }), 120)
  })
  await sleep(1200)
  const card = await page.evaluate(measure, await page.$('[data-testid="harbor-invite-close"]'), '[data-testid="harbor-invite"]')
  check(!!card && card.w === 32 && card.h === 32 && Math.abs(card.radius - EXPECT_RADIUS) < 0.6 && card.icon === EXPECT_ICON,
    `靠岸邀请卡是 32×32 图标按钮（${card ? `${card.w}×${card.h} 圆角 ${card.radiusRaw} 图标 ${card.icon}` : '本状态没出现 → 找不到'}）`)

  check(errors.length === 0,
    `${vw} 宽下运行时错误 0 条${errors.length ? ' → ' + errors.slice(0, 2).join(' | ') : ''}`)

  console.log('  实测：' + six.map((r, i) => `${CASES[i][0]} ${r.w}×${r.h}`).join(' / ') +
    (deck ? ` / 甲板 ${deck.w}×${deck.h}` : '') + (card ? ` / 邀请卡 ${card.w}×${card.h}` : ''))
  await page.close()
}

await runViewport(1440, 900)
await runViewport(390, 844)

console.log(`\n关闭按钮一致性 e2e：${pass} 通过 / ${fails.length} 失败`)
await browser.close()
if (fails.length) process.exit(1)
