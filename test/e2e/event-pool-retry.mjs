/**
 * 事件表懒加载失败后，必须能重试。
 *
 * 【为什么要有这一条】事件表是动态 import 的（首屏省 35KB）。原来 catch 里只
 * warn 一句、promise 仍然被缓存 —— 断一次网，这一整局就永久没有随机事件，
 * 界面上毫无异常，只是"海上格外安静"。
 * 这里真的把那条请求打掉，再放开，看它会不会自己回来。
 */
let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const sleep = ms => new Promise(r => setTimeout(r, ms))
let pass = 0, fail = 0
const check = (ok, label) => { if (ok) { pass++; console.log(`  ✓ ${label}`) } else { fail++; console.log(`  ✗ ${label}`) } }

const b = await puppeteer.launch({ // 默认用本机 Edge：这三个脚本原来只读 env，没设变量时 puppeteer-core
// 直接抛 `An executablePath or channel must be specified` —— 整条 seg3 链在这里断掉。
  executablePath: process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--no-sandbox'] })
const page = await b.newPage()
await page.setViewport({ width: 1280, height: 800 })
const errs = []
page.on('pageerror', e => errs.push(e.message))

// 先断开事件表的请求
let blockEvents = true
let blockedHits = 0
let allowedHits = 0
await page.setRequestInterception(true)
page.on('request', req => {
  const u = req.url()
  if (/data\/events\.(ts|js)|assets\/events-/.test(u)) {
    if (blockEvents) { blockedHits++; req.abort('failed'); return }
    allowedHits++
  }
  req.continue()
})

await page.goto('http://127.0.0.1:5174/Age-of-Discovery/', { waitUntil: 'networkidle2', timeout: 90000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'networkidle2', timeout: 90000 })
await sleep(1800)
await page.evaluate(() => {
  window.__gameStore.getState().initGame?.('navigator', 'voyage', 'spain')
  window.__gameStore.setState({ gamePhase: 'playing', currentEvent: null })
  window.__gameStore.getState().skipTutorial?.()
})
await sleep(500)
for (let i = 0; i < 10; i++) {
  if (!(await page.evaluate(() => !!window.__dialogueStore?.getState?.().scriptId))) break
  await page.evaluate(() => window.__dialogueStore?.getState?.().skip?.())
  await sleep(140)
}
await sleep(900)

const readPool = () => page.evaluate(() => {
  const v = window.__eventPool ? window.__eventPool() : 'no-hook'
  return v === null ? null : Array.isArray(v) ? v.length : v
})
const pool0 = await readPool()
check(pool0 === null, `事件池此刻还没到货（实际 ${pool0}）`)

// 真的调一次预取（被我们打掉）
const callPreload = () => page.evaluate(async () => {
  const m = await import('/Age-of-Discovery/src/store/useGameStore.ts').catch(() => import('/src/store/useGameStore.ts'))
  await m.preloadEventPool()
  return true
})
await callPreload()
await sleep(700)
const pool1 = await readPool()
check(pool1 === null, `加载失败后池子仍是空（实际 ${pool1}）`)
check(blockedHits >= 1, `确实尝试过加载并被挡掉（${blockedHits} 次）`)
check(errs.length === 0, `加载失败没有把游戏带崩（页面错误 ${errs.length} 条）`)

// 放开网络，再调一次 —— 必须重新发请求并成功（这是修的那一条）
blockEvents = false
await callPreload()
await sleep(1200)
const pool2 = await readPool()
check(typeof pool2 === 'number' && pool2 > 30, `网络恢复后事件表自己回来了（${pool2} 条）`)
check(allowedHits >= 1, `放开后确实发出了请求（${allowedHits} 次）`)

// 一局还能正常出事件（把日期推后、概率放开不好造，这里只验池子可用）
const canPick = await page.evaluate(async () => {
  try {
    const m = await import('/Age-of-Discovery/src/utils/eventEngine.ts').catch(() => import('/src/utils/eventEngine.ts'))
    const fn = m.getRandomEvents ?? m.default?.getRandomEvents
    if (!fn) return { ok: false, why: 'getRandomEvents 没导出来' }
    const st = window.__gameStore.getState()
    const pool = window.__eventPool()
    const evs = fn({ ...st, fleet: { ...st.fleet, day: 30 } }, pool, 20)
    /* 返回 null 是正常结果（这一天没有符合条件的事件）；这里只验它不抛 */
    return { ok: true, got: evs === null ? 'null（这一天没有符合条件的事件）' : (evs.id ?? 'event') }
  } catch (e) { return { ok: false, why: String(e).slice(0, 160) } }
})
check(canPick.ok, `池子恢复后抽事件的接口能正常调用（${canPick.got ?? canPick.why}）`)

console.log(`\n结论：${pass} 通过 / ${fail} 失败`)
await b.close()
process.exitCode = fail === 0 ? 0 : 1
