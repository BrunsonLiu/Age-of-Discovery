/**
 * 触屏小游戏：说明文案、开始/退出热区、取消不结算。
 *
 * 守的是 2026-12-01 触屏适配的四件事：
 *   ① 开场与运行说明不再出现空格 / 方向键 / Enter；
 *   ② 开始、标题栏取消、游戏中退出都有真实可点的热区；
 *   ③ 取消回到原事件选项，不掷结果、不扣资源、不写日志；
 *   ④ 触屏没有 Esc，但键盘退路仍然保留。
 */
let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://127.0.0.1:5174/Age-of-Discovery/'
const SHOTS = process.env.SHOTS_DIR ?? '.workbuddy/shots'
const sleep = ms => new Promise(r => setTimeout(r, ms))
let pass = 0, fail = 0
const check = (ok, label) => {
  if (ok) { pass++; console.log(`  ✓ ${label}`) }
  else { fail++; console.log(`  ✗ ${label}`) }
}

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push(e.message))
page.on('console', m => {
  if (m.type() !== 'error') return
  const t = m.text()
  if (/favicon|AudioContext|net::ERR_/.test(t)) return
  errors.push(t.slice(0, 160))
})
// 尺寸可覆盖：MINI_VW=320 MINI_VH=720 node test/e2e/minigame-touch.mjs
// （320 是最窄的一档：七个迷你游戏的主操作都在这一个宽度里挤）
const VW = Number(process.env.MINI_VW ?? 390)
const VH = Number(process.env.MINI_VH ?? 844)
await page.setViewport({ width: VW, height: VH, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => !!(window.__gameStore && window.__mapStore), { timeout: 30000, polling: 100 })
await page.evaluate(async () => {
  const dialogue = await import('/Age-of-Discovery/src/utils/dialogue.ts').catch(() => import('/src/utils/dialogue.ts'))
  const events = await import('/Age-of-Discovery/src/data/events.ts').catch(() => import('/src/data/events.ts'))
  const ev = events.events.find(e => e.choices.some(c => c.miniGame === 'storm'))
  const s = window.__gameStore.getState()
  window.__gameStore.setState({
    gamePhase: 'event', gameMode: 'captain', tutorialStep: -1, currentEvent: ev,
    activePanel: null, showHelp: false, pendingVoyage: null, pendingHelm: null, pendingSegment: null,
    dialogueSeen: dialogue.DIALOGUE_SCRIPTS.map(x => x.id), logbook: [],
    fleet: { ...s.fleet, gold: 1200, day: 1, currentPortId: 1, isSailing: false, food: 100, water: 150, morale: 70 },
  })
  window.__mapStore.setState({ viewMode: 'chart', renderMode: '2d', recordsOpen: false })
  const d = window.__dialogueStore
  for (let i = 0; i < 20 && d?.getState?.().scriptId; i++) d.getState().skip()
})
await sleep(800)

const choiceText = await page.evaluate(() => {
  const ev = window.__gameStore.getState().currentEvent
  return ev?.choices.find(c => c.miniGame === 'storm')?.text ?? ''
})
check(!!choiceText, '注入的事件里真的有风暴小游戏选项')

async function tapChoice() {
  await page.waitForFunction((text) =>
    [...document.querySelectorAll('button')].some(x => (x.textContent || '').includes(text)),
  { timeout: 10000, polling: 100 }, choiceText)
  const pt = await page.evaluate((text) => {
    const b = [...document.querySelectorAll('button')].find(x => (x.textContent || '').includes(text))
    if (!b) return null
    const r = b.getBoundingClientRect()
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, hit: !!hit && (hit === b || b.contains(hit)) }
  }, choiceText)
  check(!!pt?.hit, '事件选项真实可点')
  if (pt?.hit) await page.touchscreen.tap(pt.x, pt.y)
  await page.waitForSelector('[data-testid="minigame-panel"]', { timeout: 8000 })
  await sleep(350)
}

async function tapSelector(selector) {
  const pt = await page.evaluate((sel) => {
    const b = document.querySelector(sel)
    if (!b) return null
    const r = b.getBoundingClientRect()
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height, hit: !!hit && (hit === b || b.contains(hit)) }
  }, selector)
  check(!!pt?.hit, `${selector} 中心真实命中自己`)
  if (pt?.hit) await page.touchscreen.tap(pt.x, pt.y)
  return pt
}

const snapshot = () => page.evaluate(() => {
  const s = window.__gameStore.getState()
  return {
    eventId: s.currentEvent?.id ?? null,
    phase: s.gamePhase,
    gold: s.fleet.gold,
    food: s.fleet.food,
    water: s.fleet.water,
    morale: s.fleet.morale,
    durability: s.fleet.ships.find(sh => sh.id === s.fleet.flagshipId)?.durability ?? null,
    logs: s.logbook.length,
  }
})

console.log('=== 触屏开场 ===')
await tapChoice()
const intro = await page.evaluate(() => {
  const root = document.querySelector('[data-testid="minigame-panel"]')
  const cancel = document.querySelector('[data-testid="minigame-cancel"]')
  const r = cancel?.getBoundingClientRect()
  return {
    touch: matchMedia('(pointer: coarse)').matches,
    text: (root?.textContent || '').replace(/\s+/g, ' ').trim(),
    start: document.querySelector('[data-testid="minigame-start"]')?.textContent?.trim() ?? '',
    cancel: r ? { w: r.width, h: r.height } : null,
  }
})
check(intro.touch, '浏览器确实命中触屏主输入（pointer: coarse）')
check(!/空格|方向键|Enter|↑|↓|←|→/.test(intro.text), `触屏开场不含键盘按键提示（${intro.text.slice(0, 90)}）`)
check(intro.start === '起帆迎风', `触屏开始按钮使用触屏文案（${intro.start}）`)
check(!!intro.cancel && intro.cancel.w >= 32 && intro.cancel.h >= 32, '标题栏取消按钮热区 ≥32×32')
await page.screenshot({ path: `${SHOTS}/minigame-touch-intro.png` })

console.log('=== 取消不结算 ===')
const beforeCancel = await snapshot()
await tapSelector('[data-testid="minigame-cancel"]')
await page.waitForFunction(() => !document.querySelector('[data-testid="minigame-panel"]'), { timeout: 4000 })
const afterCancel = await snapshot()
check(afterCancel.eventId === beforeCancel.eventId && afterCancel.phase === 'event', '取消后回到原事件选项')
check(afterCancel.gold === beforeCancel.gold
  && afterCancel.food === beforeCancel.food
  && afterCancel.water === beforeCancel.water
  && afterCancel.morale === beforeCancel.morale
  && afterCancel.durability === beforeCancel.durability
  && afterCancel.logs === beforeCancel.logs,
  '取消没有扣资源、没有写日志、没有掷结果')

console.log('=== 运行中的触屏说明与退出 ===')
await tapChoice()
await tapSelector('[data-testid="minigame-start"]')
await page.waitForSelector('[data-testid="minigame-exit"]', { timeout: 4000 })
await sleep(350)
const running = await page.evaluate(() => {
  const root = document.querySelector('[data-testid="minigame-panel"]')
  const exit = document.querySelector('[data-testid="minigame-exit"]')
  const r = exit?.getBoundingClientRect()
  return {
    text: (root?.textContent || '').replace(/\s+/g, ' ').trim(),
    exit: r ? { w: r.width, h: r.height } : null,
  }
})
check(!/空格|方向键|Enter|↑|↓|←|→/.test(running.text), `运行说明不含键盘按键提示（${running.text.slice(0, 90)}）`)
check(!!running.exit && running.exit.w >= 32 && running.exit.h >= 32, '游戏中文字退出入口热区 ≥32px')
const beforeExit = await snapshot()
await tapSelector('[data-testid="minigame-exit"]')
await page.waitForFunction(() => !document.querySelector('[data-testid="minigame-panel"]'), { timeout: 4000 })
const afterExit = await snapshot()
check(afterExit.eventId === beforeExit.eventId
  && afterExit.gold === beforeExit.gold
  && afterExit.food === beforeExit.food
  && afterExit.water === beforeExit.water
  && afterExit.morale === beforeExit.morale
  && afterExit.logs === beforeExit.logs,
  '文字退出同样不结算、不扣资源')

console.log('=== Esc 退路 ===')
await tapChoice()
await page.keyboard.press('Escape')
await page.waitForFunction(() => !document.querySelector('[data-testid="minigame-panel"]'), { timeout: 4000 })
check((await snapshot()).phase === 'event', 'Esc 仍能返回事件选项')

check(errors.length === 0, `全程运行时错误 0 条（实际 ${errors.length} 条）`)
await browser.close()
console.log(`\n结论：${pass} 通过 / ${fail} 失败`)
process.exitCode = fail === 0 ? 0 : 1
