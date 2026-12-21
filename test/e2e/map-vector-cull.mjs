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
    // 第 42 轮：陆地 + 国界从 overlay SVG 搬进分块 canvas（overlay pane 里插在 SVG 之下），
    // SVG 里只剩经纬/洋流等小图层（实测 16 条）—— 挂上判据改成「陆地 canvas 翻面 + SVG 有 path」
    const landReady = !!document.querySelector('.leaflet-overlay-pane canvas.land-canvas[data-ready="1"]')
    return landReady && n >= 5 ? n : 0
  },
  { timeout: 40000, polling: 200 },
).then(h => h.jsonValue()).catch(() => 0)
// 第 27 轮：同样式图层合并成多环 path（陆地 1,420→9、岸浪 1,420→9、国界 390→3）；
// 第 42 轮陆地/国界/岸浪再搬进 canvas —— 这里判「挂上了」：陆地 canvas 翻面且 overlay SVG 仍有 path
check(layerCount >= 5, `海图矢量图层挂上了（overlay SVG ${layerCount} 条 path，陆地 canvas 已翻面）`)

console.log('=== ① 补丁装上了没有 ===')
const hasCounter = await page.evaluate(() => !!window.__vecPerf)
check(hasCounter, 'window.__vecPerf 存在（installVectorPerf 真的被调用过）')

console.log('=== ② moveend：padding 边距内整轮跳过／超出边距照旧重裁 ===')
// 等空闲分片挂出来的图层（候选航线 / 商船腿等）全部到齐并静置 1.5s：
// 新 path 一挂上就自己 project + update，混进小步平移的账里会虚增 30~40 条（实测 37）。
// 用 setTimeout 轮询 path 总数而不是 rAF —— headless 下 rAF 会谎报"已静默"。
await page.waitForFunction(() => {
  const n = window.__map2d.getPanes().mapPane.querySelectorAll('path').length
  const w = window
  if (w.__vecStableN !== n) { w.__vecStableN = n; w.__vecStableAt = performance.now(); return false }
  return performance.now() - w.__vecStableAt > 1500
}, { timeout: 20000, polling: 250 }).catch(() => {})
// 【为什么要 `hasCounter ?` 而不是直接 evaluate】
// 演练"删掉 install 调用会不会红"时，`window.__vecPerf` 不存在 → `p.culled` 直接
// 抛 TypeError 崩栈，报表一条不出、只剩一段 Node 栈。判据红了但不是"检查失败"。
// 缺前置条件就该记一次失败然后继续，这样红的时候还看得见后面几条的量。
//
// 【第 39 轮补丁八改了什么】以前任何 moveend 都会把所有 path 重裁一遍；现在
// 纯平移只要新视口还落在「上一次裁剪用的框」（视口 ± 20% padding = 1440×900 下
// 288×180px）里，就整轮跳过（`SVG._update` 直接 return：`viewSkip`++，一个 `d`、
// 一次 viewBox 都不重写）。所以这里分两档量：
//   ① 小步（60,40，在 padding 边距内）→ pathsSkip 跳、几乎不更新图层；
//   ② 大步（360,240，两个方向都明显超出 288×180 边距）→ 必须重裁，culled 与 updated 都要跳
//      （守旧语义仍在；原来的 260,180 正好卡在 y 方向 -1px 的取整余量上，判据不稳）。
const move = !hasCounter ? null : await page.evaluate(async () => {
  const m = window.__map2d
  const frame = () => new Promise(r => requestAnimationFrame(r))
  const delta = (a, b) => {
    const out = {}
    for (const k of Object.keys(a)) {
      if (typeof a[k] === 'number' && typeof b[k] === 'number') out[k] = b[k] - a[k]
    }
    return out
  }
  const panEnd = async (x, y) => {
    m._rawPanBy({ x, y })
    m.fire('move')
    for (let i = 0; i < 2; i++) await frame()
    m.fire('moveend')
    for (let i = 0; i < 3; i++) await frame()
  }
  for (let i = 0; i < 4; i++) await frame()
  const p = window.__vecPerf
  // 等空闲分片的几何（候选航线 / 商船腿）都挂完：新图层 onAdd 会自己 project/update，
  // 不等到 `updated` 连续 8 帧不动就把它们算进小步平移的账里（实测虚增 36 条）。
  let lastU = -1
  for (let i = 0, stable = 0; i < 120 && stable < 8; i++) {
    await frame()
    if (p.updated === lastU) stable++
    else { stable = 0; lastU = p.updated }
  }
  const b0 = { ...p }
  await panEnd(60, 40)
  const small = delta(b0, p)
  const b1 = { ...p }
  await panEnd(360, 240)
  const big = delta(b1, p)
  // 回到原视角（不回到原处的话，后面的哈希对照会在另一个视野上取景，语义不变但不干净）
  await panEnd(-420, -280)
  return { small, big }
})
console.log(`  小步平移：viewSkip +${move?.small.viewSkip ?? '—'} ／ pathsSkip +${move?.small.pathsSkip ?? '—'} ／ updated +${move?.small.updated ?? '—'} ／ culled +${move?.small.culled ?? '—'}`)
console.log(`  大步平移：culled +${move?.big.culled ?? '—'} ／ updated +${move?.big.updated ?? '—'} ／ sameState +${move?.big.sameState ?? '—'}`)
// 【为什么 updated 不是 0】moveend 时经纬网等组件会用新 key 重建自己的 Polyline
// （实测每次小步平移新挂约 37 条：projected/updated +37、culled +3），那是新图层
// 自带的 onAdd 开销，不是旧图层被重裁 —— 旧图层的重裁由 culled 暴露：
// 小步 culled +3、大步 culled +13（第 41 轮浅滩 180 条 path 改 canvas 前是 +145）。
// 所以判据看 viewSkip（7 个 SVG 渲染器全部整步跳过）
// + culled 远小于大步 + updated 明显小于大步，而不是死卡 updated<=2。
check(!!move && move.small.viewSkip >= 1 && move.small.culled <= 5
  && move.big.updated > 0 && move.small.updated < move.big.updated / 2,
  `padding 边距内的小步平移整轮跳过 path 重算（viewSkip ${move ? move.small.viewSkip : '无计数器'}，updated ${move ? move.small.updated : '—'}，culled ${move ? move.small.culled : '—'}）`)
// 第 27 轮合并后：参与裁剪的图层从 3418 条降到约 205 条（陆地/岸浪/国界各自合并），
// 跨屏合并层的 bbox 更粗 → 裁掉条数与更新条数不再是 89:11 的旧比例（实测 154 vs 128）。
// 判据跟着改成「裁剪确实在裁、更新确实在更」，旧阈值保留在注释里可回溯。
// 第 41 轮：浅滩 12 层 × 15 块的 180 条 SVG path 改画在 coastal pane 一块 canvas 上，
// 矢量图层只剩陆地/岸浪/国界等 —— 大步平移 culled 基线由 145 降到 ~13（updated 仍 ~98）
check(!!move && move.big.culled > 8, `超出 padding 边距的平移仍会裁掉视口外矢量图层（实测 ${move ? move.big.culled : '无计数器'}；第 41 轮浅滩改 canvas 前是 145）`)
check(!!move && move.big.culled > 0 && move.big.updated > 20,
  `裁剪与更新两个计数器都在跳（${move ? `${move.big.culled} vs ${move.big.updated}` : '无计数器'}）`)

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
// 合并后单条多环 path 的 d 里装着多段子路径，有几何的 path 条数从数百降到十几条（实测 18）；
// 第 42 轮陆地 9 条 + 国界 3 条也搬进 canvas，overlay SVG 里有几何的 path 只剩 9 条 ——
// 判据下限跟着降到 5，越界必须为 0 / 逐坐标检查不变
check(stray.checkedReal >= 5, `确实有足够多有几何的 path 可判（${stray.checkedReal}）`)
check(stray.bad === 0, `没有整条几何被画到视口外 200px（越界 ${stray.bad} 条${stray.sample ? '，例：' + stray.sample : ''}）`)

/*
 * ⑤ 专门盯"补丁三"的回头路：被预筛跳过的图层，**回到视口内必须自己画出来**。
 *
 * 这是整个补丁最危险的失效方式：判"它在视口外"→ 不投影 → 玩家拖回来 → 没人再投影它
 * → 屏幕上永久缺一块。少一块的画面不会报错、不会崩，玩家只会看到"空洞"。
 *
 * 【金标准怎么取】先 zoom 一级（视口外的图层此刻全部被打票 DEFERRED），
 * 再平移出去（把其中一批**带进视口**）—— 这一路只走 `moveend`，没有一次 `viewreset`，
 * 正是"回头路"唯一能被用上的场景。**就在这一刻**取增量画面，然后抹掉补丁的记忆
 * （渲染器 `_vp*` + path `_pkZ/_upZ/_ubx0`）再 `fire('viewreset')` 强制全部重投影，
 * 再取一次：后者一定把该画的都画了，是"正确答案"。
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
  // ③ 金标准：强制全部重投影。
  // 【第 39 轮】补丁八之后，同视角状态的 `viewreset` 会被整步跳过（`viewSkip`），
  // 直接 `m.fire('viewreset')` 不再能逼出重算。这里先把补丁的记忆全部抹掉
  // （渲染器的 `_vp*` + 每个 path 的投影/更新记忆 `_pkZ/_upZ/_ubx0`）再 `viewreset`：
  // 每层都会按**当前**视野（含 panePos → 同一裁剪框）从零 `_project` + 裁剪 + 写 `d`。
  // 不能用「zoom 出去再回来」当金标准：`setZoom` 会把 panePos 归零、裁剪框跟着变，
  // 两个状态切出来的 `d` 本来就不该逐字相同（实测 6 条 vs 19 条，全是这个差）。
  const forceFresh = async () => {
    for (const r of [m._renderer, ...Object.values(m._paneRenderers || {})]) {
      if (!r) continue
      r._vpZ = undefined
      r._vpCx0 = undefined
    }
    m.eachLayer(l => {
      if (l && l._path) {
        l._pkZ = undefined
        l._upZ = undefined
        l._ubx0 = undefined
      }
    })
    m.fire('viewreset')
    for (let i = 0; i < 5; i++) await frame()
  }
  await forceFresh()
  const forced = snap()
  for (let k = 0; k < 3; k++) await step(-420, -320)
  m.setZoom(z0, { animate: false })
  for (let i = 0; i < 4; i++) await frame()
  return { incremental, forced }
})
console.log(`  增量画出 ${back.incremental.real} 条（${back.incremental.hash}）／ 强制重投影 ${back.forced.real} 条（${back.forced.hash}）`)
// 第 42 轮 overlay SVG 删掉陆地/国界后，zoom+1 平移后仍在屏内的矢量 path 实测只剩 1 条；
// hash 逐字比对仍覆盖它（不足 1 条才是测试失效）
check(back.forced.real >= 1, `金标准那边确实有足够多的几何可判（${back.forced.real}）`)
check(back.incremental.hash === back.forced.hash,
  `打票过的图层靠 moveend 自己画回来（${back.incremental.hash} vs ${back.forced.hash}）`)

check(errors.length === 0, '没有页面报错' + (errors.length ? '：' + errors[0] : ''))

await browser.close()
console.log(`\n最终结果：${pass} 通过 / ${fail} 失败`)
if (fail > 0) process.exit(1)
