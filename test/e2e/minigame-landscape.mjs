// 横屏小游戏可见性：844×390 下，主要操作与退出入口必须在首屏内。
//
// 为什么单开一套：MiniGameOverlay 只负责容器，七款小游戏各自决定高度。
// 实测 2026-12-01：逃脱 455px、对赌 455px、议价 459px、瞭望出方向键后 461px，
// 都是 390px 高的手机横屏放不下的；按钮掉到屏外，玩家以为“这游戏没有操作”。
let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const sleep = ms => new Promise(r => setTimeout(r, ms))
let pass = 0
const fails = []
const check = (ok, label) => {
  if (ok) { pass++; console.log('  ✓', label) }
  else { fails.push(label); console.log('  ✗ FAIL:', label) }
}

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push(e.message))
// 尺寸可覆盖：MINI_VW=320 MINI_VH=720 node test/e2e/minigame-landscape.mjs
// 七个迷你游戏各写各的高度，任何一档都要量（844×390 是最紧的，320 是最窄的）
const VW = Number(process.env.MINI_VW ?? 844)
const VH = Number(process.env.MINI_VH ?? 390)
await page.setViewport({ width: VW, height: VH, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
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
await sleep(700)

async function run(id, startSelector, label, extra) {
  await page.evaluate(({ gameId }) => {
    window.__gameStore.setState({ currentEvent: null, gamePhase: 'playing' })
    setTimeout(() => {
      window.__gameStore.getState().setCurrentEvent({
        id: 9300 + gameId.length,
        type: 'crew', sceneKey: 'pirate', title: `横屏巡检 · ${gameId}`, description: '只验操作区是否在屏内。',
        choices: [{
          text: '开始挑战', miniGame: gameId,
          outcomes: [{
            probability: 1, goldChange: 0, foodChange: 0, waterChange: 0,
            moraleChange: 0, durabilityChange: 0, crewChange: 0, description: '结束。',
          }],
        }],
      })
    }, 100)
  }, { gameId: id })
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => /开始挑战/.test(b.textContent || '')), { timeout: 8000 })
  await page.evaluate(() => [...document.querySelectorAll('button')].find(b => /开始挑战/.test(b.textContent || ''))?.click())
  await page.waitForSelector('[data-testid="minigame-panel"]', { timeout: 8000 })
  await sleep(300)
  await page.evaluate(() => document.querySelector('[data-testid="minigame-start"]')?.click())
  await page.waitForSelector(startSelector, { timeout: 10000 })
  await sleep(150)
  const r = await page.evaluate(({ selector, label }) => {
    const inView = el => {
      if (!el) return false
      const b = el.getBoundingClientRect()
      return b.width > 0 && b.height > 0 && b.top >= 0 && b.bottom <= innerHeight + 1
    }
    const key = document.querySelector(selector)
    const exit = document.querySelector('[data-testid="minigame-exit"]')
    const cancel = document.querySelector('[data-testid="minigame-cancel"]')
    const text = document.querySelector('[data-testid="minigame-panel"]')?.textContent || ''
    return {
      key: inView(key), exit: inView(exit), cancel: inView(cancel),
      keyBottom: key ? Math.round(key.getBoundingClientRect().bottom) : null,
      exitBottom: exit ? Math.round(exit.getBoundingClientRect().bottom) : null,
      keyboardCopy: /方向键或 WASD|空格/.test(text),
      vh: innerHeight,
    }
  }, { selector: startSelector, label })
  check(r.key, `${label}：主操作在首屏内（底边 ${r.keyBottom} ≤ ${r.vh}）`)
  check(r.exit, `${label}：文字退出在首屏内（底边 ${r.exitBottom} ≤ ${r.vh}）`)
  check(r.cancel, `${label}：标题栏取消在首屏内`)
  check(!r.keyboardCopy, `${label}：触屏文案不含键盘键位（空格 / 方向键 / WASD）`)
  if (extra) extra(r)
  await page.evaluate(() => document.querySelector('[data-testid="minigame-cancel"]')?.click())
  await page.waitForFunction(() => !document.querySelector('[data-testid="minigame-panel"]'), { timeout: 5000 })
  await page.evaluate(() => window.__gameStore.setState({ currentEvent: null, gamePhase: 'playing' }))
  await sleep(200)
}

console.log(`=== ${VW}×${VH} 小游戏首屏 ===`)
await run('storm', '[data-testid="storm-reef"]', '收帆')
await run('boarding', '.plank', '跳板')
await run('escape', '[data-testid="escape-dir-up"]', '方向格挡')
await run('lookout', '[data-testid="touch-keypad"]', '瞭望方向键')
await run('cannon', '[data-testid="cannon-fire"]', '舷炮')
await run('gamble', '[data-testid="gamble-bet-high"]', '对赌')
await run('haggle', '[data-testid="haggle-raise"]', '议价')

check(errors.length === 0, `全程运行时错误 0 条${errors.length ? ' → ' + errors.slice(0, 3).join(' | ') : ''}`)
console.log(`\n结果：${pass} 通过 / ${fails.length} 失败`)
await browser.close()
if (fails.length) process.exit(1)
