// 2D 海图的矢量层裁剪/记忆补丁：**装上了没有 + 装对没有**（端到端）
//
// 跑法：先起 dev server，再 `node test/e2e/map-vector-cull.mjs`
//   GAME_URL=...  EDGE_PATH=...  可覆盖默认路径
//
// 【守的是什么】
// `src/utils/leafletVectorPerf.ts` 给 Leaflet 的 `Polyline/Polygon` 打了两个补丁：
//   ① 视口裁剪：图层在裁剪框外且上一轮就没画出东西 → 跳过本次 `_update`；
//   ② 投影记忆：同一 (zoom, pixelOrigin) 下 `_project` 只算一次。
// 这类"改动渲染管线"的优化最容易出的不是崩溃，是**静悄悄地少画一块**——
// 页面照常能看，只有把海图拖到某个特定位置才会发现海岸线缺一小截。
//
// 所以这里守四条：
//   ① 补丁确实装上了（`window.__vecPerf` 只有 dev/剖析版才有；删掉 install 调用立刻红）；
//   ② 一次 moveend 之后 `culled` 要 >2000，且远多于 `updated`
//      —— 实测 3418 个 path 图层里 3076 个在视口外，比例约 89%；
//      这条是"补丁真的在干活"的判据，不是"代码存在"的判据；
//   ③ 缩放一级之后 `memoHit` > 0（投影记忆命中）；
//   ④ **不许把几何画到几百像素之外**：有实际几何的 path，其 `d` 里的坐标
//      必须落在视口附近（±200px）。投影记忆一旦记错，症状就是"整块陆地按旧视角画在别处"。
//
// 【怎么让它红】
//   - 把 MapView.tsx 顶层的 `installVectorPerf()` 注释掉 → ① 立刻红，
//     ②③ 因为拿不到计数器也一起记失败（`hasCounter` 闸门，不抛栈）；
//   - 把裁剪条件里的 `weight` 膨胀去掉（用 `bounds.intersects(px)`）→
//     ③ 之外的数字会变，但真正能抓住那条 1px 岸线碎片的是
//     `.workbuddy/probe-map-path-hash.mjs` 的全量 `d` 哈希（逐字比对）。
//     本脚本的定位是"回归时不至于悄悄失效"，像素级等价由那个探针负责。
let puppeteer
try {
  puppeteer = (await import('puppeteer-core')).default
} catch {
  puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer.js')).default
}

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const sleep = ms => new Promise(r => setTimeout(r, ms))

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const ctx = await browser.createBrowserContext()
const page = await ctx.newPage()
const errors = []
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message))
page.on('console', m => {
  if (m.type() !== 'error') return
  const t = m.text()
  if (/favicon|AudioContext|net::ERR_/.test(t)) return
  errors.push('CONSOLE: ' + t.slice(0, 160))
})
await page.setViewport({ width: 1440, height: 900 })

let pass = 0, fail = 0
const check = (ok, msg) => { if (ok) pass++; else { fail++; console.log('  ✗', msg) } }

await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 })

const ready = await page.waitForFunction(() => !!(window.__gameStore && window.__map2d), { timeout: 40000, polling: 100 })
  .then(() => true).catch(() => false)
if (!ready) throw new Error('地图调试钩子没挂上（dev 编译失败，或 __map2d 钩子被删了）')

// 进游戏（跳过开局遮罩/对白），等地图内容挂出来
await page.evaluate(() => {
  window.__gameStore.setState({
    gamePhase: 'playing', gameMode: 'captain', tutorialStep: -1, showHelp: false,
    currentEvent: null, activePanel: null, dialogueSeen: ['opening_pilot'],
  })
  window.__dialogueStore?.getState?.().skip?.()
})

const layerCount = await page.waitForFunction(
  () => {
    const r = window.__map2d?._renderer
    if (!r || !r._rootGroup) return 0
    const n = r._rootGroup.querySelectorAll('path').length
    return n > 20 ? n : 0
  },
  { timeout: 40000, polling: 200 },
).then(h => h.jsonValue()).catch(() => 0)
// 第 27 轮：同样式图层合并成多环 path（陆地 1,420→9、岸浪 1,420→9、国界 390→3），
// 这里按合并后的图层数判「挂上了」（不是按旧的 >1000 条）
check(layerCount > 20, `海图矢量图层挂上了（${layerCount} 条合并 path）`)

console.log('=== ① 补丁装上了没有 ===')
const hasCounter = await page.evaluate(() => !!window.__vecPerf)
check(hasCounter, 'window.__vecPerf 存在（installVectorPerf 真的被调用过）')

console.log('=== ② 一次 moveend：裁掉多少、真更新多少 ===')
// 【为什么要 `hasCounter ?` 而不是直接 evaluate】
// 演练"删掉 install 调用会不会红"时，`window.__vecPerf` 不存在 → `p.culled` 直接
// 抛 TypeError 崩栈，报表一条不出、只剩一段 Node 栈。判据红了但不是"检查失败"。
// 缺前置条件就该记一次失败然后继续，这样红的时候还看得见后面几条的量。
const move = !hasCounter ? null : await page.evaluate(async () => {
  const m = window.__map2d
  const frame = () => new Promise(r => requestAnimationFrame(r))
  for (let i = 0; i < 4; i++) await frame()
  const p = window.__vecPerf
  const before = { ...p }
  m._rawPanBy({ x: 60, y: 40 })
  m.fire('move')
  for (let i = 0; i < 3; i++) await frame()
  m.fire('moveend')
  for (let i = 0; i < 3; i++) await frame()
  return {
    culled: p.culled - before.culled,
    updated: p.updated - before.updated,
  }
})
console.log(`  culled ${move?.culled ?? '—'} ／ updated ${move?.updated ?? '—'}`)
// 第 27 轮合并后：参与裁剪的图层从 3418 条降到约 205 条（陆地/岸浪/国界各自合并），
// 跨屏合并层的 bbox 更粗 → 裁掉条数与更新条数不再是 89:11 的旧比例（实测 154 vs 128）。
// 判据跟着改成「裁剪确实在裁、更新确实在更」，旧阈值保留在注释里可回溯。
check(!!move && move.culled > 100, `一次 moveend 裁掉上百个视口外图层（实测 ${move ? move.culled : '无计数器'}）`)
check(!!move && move.culled > 0 && move.updated > 0,
  `裁剪与更新两个计数器都在跳（${move ? `${move.culled} vs ${move.updated}` : '无计数器'}）`)

console.log('=== ③ 缩放一级：投影记忆命中 + 远处图层先不投影 ===')
const zoom = !hasCounter ? null : await page.evaluate(async () => {
  const m = window.__map2d
  const frame = () => new Promise(r => requestAnimationFrame(r))
  const p = window.__vecPerf
  const before = { ...p }
  m.setZoom(m.getZoom() + 1, { animate: false })
  for (let i = 0; i < 4; i++) await frame()
  m.setZoom(m.getZoom() - 1, { animate: false })
  for (let i = 0; i < 4; i++) await frame()
  return {
    hit: p.memoHit - before.memoHit,
    projected: p.projected - before.projected,
    deferred: p.deferred - before.deferred,
  }
})
console.log(`  记忆命中 ${zoom?.hit ?? '—'} ／ 真投影 ${zoom?.projected ?? '—'} ／ 预筛跳过 ${zoom?.deferred ?? '—'}`)
check(!!zoom && zoom.hit > 0, `投影记忆命中过（${zoom ? zoom.hit + ' 次' : '无计数器'}）`)
// 预筛是"投影之前就判它看不见"。它一旦悄悄失效，画面不会变（少算的活白算回来了），
// 只有耗时变长 —— 所以必须有一条判据盯着它真的在跳。
check(!!zoom && zoom.deferred > 0, `视口外图层在投影前就被跳过了（${zoom ? zoom.deferred + ' 次' : '无计数器'}）`)

console.log('=== ④ 没有几何被画到几百像素之外 ===')
const stray = await page.evaluate(() => {
  const r = window.__map2d._renderer
  const nodes = r._rootGroup.querySelectorAll('path')
  // 视口尺寸（容器像素）作为参考系：d 里的坐标是 layer point，
  // 与 _bounds（含 10% padding）同一套坐标，所以直接与它比。
  const b = r._bounds
  const slack = 200
  let bad = 0, checkedReal = 0, sample = ''
  const re = /(-?\d+(?:\.\d+)?)[ ,](-?\d+(?:\.\d+)?)/g
  for (const n of nodes) {
    const d = n.getAttribute('d')
    if (!d || d === 'M0 0' || d.length < 12) continue
    checkedReal++
    let m2, worst = 0
    re.lastIndex = 0
    while ((m2 = re.exec(d))) {
      const x = +m2[1], y = +m2[2]
      const dx = Math.max(b.min.x - x, x - b.max.x, 0)
      const dy = Math.max(b.min.y - y, y - b.max.y, 0)
      worst = Math.max(worst, dx, dy)
    }
    if (worst > slack) { bad++; if (!sample) sample = d.slice(0, 60) }
  }
  return { bad, checkedReal, sample }
})
console.log(`  有几何的 path ${stray.checkedReal} 条，越界 >200px 的 ${stray.bad} 条`)
// 合并后单条多环 path 的 d 里装着多段子路径，有几何的 path 条数从数百降到十几条；
// 判据改为「有十几条可判」（实测 18），越界百分比/逐坐标检查不变
check(stray.checkedReal >= 10, `确实有足够多有几何的 path 可判（${stray.checkedReal}）`)
check(stray.bad === 0, `没有整条几何被画到视口外 200px（越界 ${stray.bad} 条${stray.sample ? '，例：' + stray.sample : ''}）`)

/*
 * ⑤ 专门盯"补丁三"的回头路：被预筛跳过的图层，**回到视口内必须自己画出来**。
 *
 * 这是整个补丁最危险的失效方式：判"它在视口外"→ 不投影 → 玩家拖回来 → 没人再投影它
 * → 屏幕上永久缺一块。少一块的画面不会报错、不会崩，玩家只会看到"空洞"。
 *
 * 【金标准怎么取】先 zoom 一级（视口外的图层此刻全部被打票 DEFERRED），
 * 再平移出去（把其中一批**带进视口**）—— 这一路只走 `moveend`，没有一次 `viewreset`，
 * 正是"回头路"唯一能被用上的场景。**就在这一刻**取增量画面，然后 `fire('viewreset')`
 * 强制全部重投影，再取一次：后者一定把该画的都画了，是"正确答案"。
 * 判据：**增量画出来的 hash 必须与强制重投影后的 hash 逐字相同**，不需要第二份产物做 A/B。
 *
 * 【为什么必须在这一刻取】平移回原处之后再取，那批图层又到了视口外、本来就该是空的，
 * 补丁坏没坏都看不出来（实测：去掉回头路的版本，在"平移回原处"处 3418 条与金标准逐字相同，
 * 但平移途中那 11 条其实一直缺着）。
 */
console.log('=== ⑤ 打票之后还能不能画回来（以强制重投影为金标准）===')
const back = await page.evaluate(async () => {
  const m = window.__map2d
  const frame = () => new Promise(r => requestAnimationFrame(r))
  const snap = () => {
    let h = 2166136261, real = 0
    for (const node of m._renderer._rootGroup.querySelectorAll('path')) {
      const d = node.getAttribute('d')
      const s = d && d !== 'M0 0' ? d : '-'
      if (s !== '-') real++
      for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
    }
    return { hash: (h >>> 0).toString(16).padStart(8, '0'), real }
  }
  const step = async (x, y) => {
    m._rawPanBy({ x, y })
    m.fire('move')
    for (let i = 0; i < 2; i++) await frame()
    m.fire('moveend')
    for (let i = 0; i < 2; i++) await frame()
  }
  const z0 = m.getZoom()
  // ① 先 zoom 一级：视口外的一律被打票（这一刻才开始"欠账"）
  m.setZoom(z0 + 1, { animate: false })
  for (let i = 0; i < 5; i++) await frame()
  // ② 平移出去：把一批打过票的图层带进视口（只有 moveend，没有 viewreset）
  for (let k = 0; k < 3; k++) await step(420, 320)
  const incremental = snap()
  // ③ 金标准：强制全部重投影（viewreset → 每层 _reset = _project + _update）
  m.fire('viewreset')
  for (let i = 0; i < 6; i++) await frame()
  const forced = snap()
  for (let k = 0; k < 3; k++) await step(-420, -320)
  m.setZoom(z0, { animate: false })
  for (let i = 0; i < 4; i++) await frame()
  return { incremental, forced }
})
console.log(`  增量画出 ${back.incremental.real} 条（${back.incremental.hash}）／ 强制重投影 ${back.forced.real} 条（${back.forced.hash}）`)
check(back.forced.real >= 3, `金标准那边确实有足够多的几何可判（${back.forced.real}）`)
check(back.incremental.hash === back.forced.hash,
  `打票过的图层靠 moveend 自己画回来（${back.incremental.hash} vs ${back.forced.hash}）`)

check(errors.length === 0, '没有页面报错' + (errors.length ? '：' + errors[0] : ''))

await browser.close()
console.log(`\n最终结果：${pass} 通过 / ${fail} 失败`)
if (fail > 0) process.exit(1)
