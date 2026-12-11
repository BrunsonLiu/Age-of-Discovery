// 界面完成度巡检：逐个打开侧栏面板，量"点开之后多了多少东西"。
//
// 判据（都是可证伪的数字，不是"看着挺满"）。四项都量**面板自己那一块**：
// 以可见的关闭按钮为锚点往上找 `[role="dialog"]`，不看 document.body ——
// 整屏面板一开侧栏就卸载，全局计数会把"侧栏少了 8 枚按钮"算成面板的账。
//   · 屏内文字字符数 —— 0 = 没打开（本次作废，退出码 1）；< 60 基本是空壳
//   · 屏内可点元素数 —— 0 就是死界面
//   · 屏内文字出现 undefined / NaN / null / [object / Infinity —— 数据没兜住
//   · 容器高度利用率 —— 内容 < 容器 35% 说明大片空白
// 另附"比地图多几行"作交叉核对（面板外还画了东西时会露出来）。
//
// 跑法：先起 dev server，再 node test/e2e/probe-panel-sweep.mjs
//      SHOT=1 时每个面板截图落 .workbuddy/shots/panel-<type>.png

let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

import { mkdirSync, readFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const SHOTS = process.env.SHOTS_DIR ?? '.workbuddy/shots'
const SHOT = process.env.SHOT === '1'
mkdirSync(SHOTS, { recursive: true })

const PANELS = ['fleet', 'task', 'event', 'achievement', 'rival', 'port', 'trade', 'shipyard']
const BAD = /undefined|NaN|Infinity|\[object |: null|>null</

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message))
page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text().slice(0, 140)) })
await page.setViewport({ width: 1440, height: 900 })

await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'networkidle2', timeout: 60000 })
await page.waitForFunction(() => !!window.__gameStore, { timeout: 30000 })
// 造一个"有内容"的存档：靠岸、有日志、有发现、有遗物，面板才不是空态
await page.evaluate(() => {
  const s = window.__gameStore.getState()
  window.__gameStore.setState({
    gamePhase: 'playing', tutorialStep: -1, showHelp: false,
    dialogueSeen: ['opening_pilot'], activePanel: null,
    collectedDebris: [],
    discoveredPorts: [21, 12, 18, 11, 10, 6],
    // 四方声望各给一档，一张截图里能同时看到"已达成"与"还没到"
    factionRep: { crown: 95, guild: 55, scholars: 10, brethren: 35 },
    logbook: [
      { id: 'p1', day: 1, kind: 'port', title: '广州', text: '大明广东的市舶司所在。' },
      { id: 'p2', day: 4, kind: 'event', title: '海峡里的灯', text: '马六甲的水面上有灯在动。' },
    ],
    fleet: {
      ...s.fleet,
      currentPortId: 21, isSailing: false, day: 12,
      gold: 1500, fame: 42, durability: 78, food: 60, water: 55, morale: 70,
    },
  })
})
await page.waitForFunction(() => !document.body.innerText.includes('选择你的船长天赋'), { timeout: 30000 })

/*
 * 先关掉剧情对白层。
 * 第一次跑出来 6 个面板「零可点」，截图一看是大副立绘整屏盖着演台词
 * （"船坞就在那儿……"）—— 不是面板坏了，是探针没收拾场景。
 * 对白在独立 store（window.__dialogueStore），skip 是它自己的 API。
 */
const clearDialogue = () => page.evaluate(() => {
  const d = window.__dialogueStore
  for (let i = 0; i < 8 && d?.getState?.().scriptId; i++) d.getState().skip()
})
await clearDialogue()
await new Promise(r => setTimeout(r, 300))

const snap = () => page.evaluate(() => {
  const text = document.body.innerText
  const clickable = [...document.querySelectorAll('button, a, [role="button"], input, select')]
    .filter(el => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'
    }).length
  return { text, clickable }
})

const rows = []
for (const type of PANELS) {
  const btn = await page.$(`[data-tut="${type}"]`)
  if (!btn) { rows.push({ type, err: '没有入口按钮' }); continue }
  await clearDialogue()
  const before = await snap()
  await btn.click()
  await new Promise(r => setTimeout(r, 700)) // 懒加载块 + 滑入动画
  const after = await snap()

  // 新增行 = 面板自己画上去的那些
  const beforeLines = new Set(before.text.split('\n').map(s => s.trim()).filter(Boolean))
  const added = after.text.split('\n').map(s => s.trim()).filter(Boolean).filter(l => !beforeLines.has(l))
  const addedChars = added.join('').length
  const bad = added.filter(l => BAD.test(l))
  const clickDelta = after.clickable - before.clickable

  // 面板容器：左侧板（left-[5.75rem]）或右侧板
  /*
   * 【量面板，就量面板那一块，别量全屏】
   * 原来这段找 `left-[5.75rem]` / `right-[5.75rem]` —— 那是旧「侧板」的类名，
   * 六块整屏面板早就改成 `FullScreenPanel` 了。结果 8 行「容器(高/内容)」
   * 全部打印 `—`：一个恒为空的字段，看不出错，也不会有人去查。
   *
   * 现在以**可见的关闭按钮**为锚点，往上找它所在的 `[role="dialog"]`
   * （`FullScreenPanel` 与 `LogbookScreen` 的根节点都带这个 role）：
   * 拿到的是"此刻玩家正看着的那一屏"，不再是 document.body。
   * 顺带把「可点」也从全局差改成面板内计数 —— 原来的 `clickDelta <= 0`
   * 会把 task / event / achievement / rival 四块判成"死界面"，
   * 真相是**整屏面板一开、侧栏就卸载**，全局按钮数必然掉（8 枚侧栏没了），
   * 面板自己加得再多也是负的。这是探针的假红，不是界面的问题。
   */
  const panel = await page.evaluate(() => {
    const btn = [...document.querySelectorAll('[data-testid$="-close"]')].filter(b => {
      const r = b.getBoundingClientRect()
      return r.width > 0 && r.height > 0 && getComputedStyle(b).visibility !== 'hidden'
    }).pop()
    const root = btn?.closest('[role="dialog"]')
    if (!root) return null
    const vis = el => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'
    }
    const clickable = [...root.querySelectorAll('button, a, [role="button"], input, select')].filter(vis)
    const rr = root.getBoundingClientRect()
    /*
     * 【「内容占容器多少」不能量根节点】
     * 第一版取「所有后代里最靠下的 bottom」，八行打印出来全是一模一样的
     * `900/900/100%` —— 因为面板根是 `h-full`、底部还有一条脚注条，
     * 最靠下的子元素永远贴底。恒等于 100% 的字段等于没有字段。
     * 有意义的问法是：**脚注条以上那块地方，正文的墨迹用掉了多少**
     * （脚注条在 `FullScreenPanel` 里带 `data-testid={`${testId}-footer`}`）。
     * 于是：avail = 脚注条顶 − 面板顶；ink = 正文叶子里最靠下的 bottom − 面板顶。
     */
    /*
     * 【量范围收到滚动容器里】
     * 第二版把范围定成整个 `[role="dialog"]`，八行又基本全 100%。
     * 拿 `panel-event.png` 一看就穿：那一屏是航海志「日志」页，
     * 下面七成是空的，可探针报 99% —— 因为**脚注条上那行字**
     * （`1-8 切换面板 · Esc 关闭地图`）在右下角，被当成"墨迹"算到了底。
     * 航海志的脚注条不走 FullScreenPanel，没有 `-footer` 这个 testId，
     * 靠 testId 排除是不可靠的。
     * 现在改成找正文自己的纵向滚动容器（`overflow-y: auto|scroll` 且高 > 200px），
     * 量"这个容器底部还剩多少没写完"—— 脚注条、顶栏天然被排除在外。
     */
    const scroller = [...root.querySelectorAll('*')].find(el => {
      const cs = getComputedStyle(el)
      return /auto|scroll/.test(cs.overflowY) && el.clientHeight > 200 && vis(el)
    })
    const scope = scroller || root
    const sr = scope.getBoundingClientRect()
    const inked = el => {
      if (!vis(el) || !scope.contains(el)) return false
      if (![...el.children].some(vis)) {
        if (el.matches('img, canvas, svg, picture')) return true
        for (const n of el.childNodes) if (n.nodeType === 3 && n.textContent.trim()) return true
      }
      return false
    }
    const leaves = [...scope.querySelectorAll('*')].filter(inked)
    const inkBottom = leaves.length ? Math.max(...leaves.map(el => el.getBoundingClientRect().bottom)) : sr.top
    const gap = Math.round(sr.bottom - inkBottom)
    return {
      testid: root.getAttribute('data-testid') || '(无)',
      chars: (root.innerText || '').replace(/\s+/g, '').length,
      clickable: clickable.length,
      w: Math.round(rr.width),
      h: Math.round(rr.height),
      avail: Math.round(sr.height),
      gap,
      scrolled: !!scroller,
    }
  })

  rows.push({ type, addedChars, addedLines: added.length, bad, clickDelta, panel })
  if (SHOT) await page.screenshot({ path: `${SHOTS}/panel-${type}.png` })
  /*
   * 【关掉这一个，但不能再点侧栏那一枚】
   * 原来这里又 `btn.click()` 关一次。可整屏面板打开时**侧栏是卸载的**
   * （MainMap 里 `chartUiVisible` 为假），那个按钮已经不在 DOM 里 ——
   * 第二次 click 什么也没发生，面板一直挂着。
   * 于是后面 7 个面板的「新增字数」全是 0，探针一路报「空壳」，
   * 8 张截图 md5 还完全一样（实测同一个哈希 b04892a…），退出码却是 0。
   *
   * 关闭按钮的 testId 来自 `FullScreenPanel`：`testId={`${testId}-close`}`，
   * 也就是 `fleet-panel-close` / `trade-panel-close` / …；
   * 而 `achievement` / `rival` 走的是整屏航海志，按钮是 `logbook-close`。
   * 所以选择器写 `[data-testid$="-close"]` 一个就够，不再猜 `panel-close`。
   * 一次点掉当前所有**可见**的关闭按钮（同一时刻最多挂一块整屏）；
   * 是否真的关掉不靠"点到了"，靠**侧栏按钮回来**——那是侧栏重新挂载的证据。
   */
  const closeHits = await page.evaluate(() => {
    const btns = [...document.querySelectorAll('[data-testid$="-close"]')]
      .filter(b => {
        const r = b.getBoundingClientRect()
        return r.width > 0 && r.height > 0 && getComputedStyle(b).visibility !== 'hidden'
      })
    for (const b of btns) b.click()
    return btns.map(b => b.getAttribute('data-testid'))
  })
  await new Promise(r => setTimeout(r, 600))
  const backToMap = await page.$(`[data-tut="${type}"]`)
  if (!backToMap) {
    rows[rows.length - 1].err = `关不掉：点了 ${closeHits.join(',') || '（无可点关闭按钮）'}，侧栏按钮仍没回来`
  }
  await new Promise(r => setTimeout(r, 200))
}

console.log('面板'.padEnd(14), '屏内字数  可点  正文区高   底空     占比  比地图多  异常')
for (const r of rows) {
  if (r.err) { console.log(r.type.padEnd(14), r.err); continue }
  const p = r.panel
  const box = p ? `${p.avail}px 正文区` : '未找到容器'
  // 底空占正文区的比例；负值 = 内容比一屏还长（要滚）
  const voidPct = p ? Math.round((p.gap / p.avail) * 100) : 0
  console.log(
    r.type.padEnd(14),
    String(p?.chars ?? 0).padStart(8),
    String(p?.clickable ?? 0).padStart(5),
    box.padStart(12),
    (p ? `${p.gap >= 0 ? '底空' : '溢出'}${Math.abs(p.gap)}px` : '—').padStart(10),
    (p ? `${voidPct}%` : '—').padStart(5),
    String(r.addedChars).padStart(7),
    r.bad.length ? '⚠ ' + r.bad.slice(0, 2).join(' | ').slice(0, 40) : '',
  )
}

/*
 * 【底空是"告示牌"，不进退出码】
 * 这一行只用来指路，不许当成"要填内容"的理由。
 * 实测：任务 / 日志 / 成就 / 对手 四页都停在 477px（同一块航海志、同一套骨架），
 * 港口屏反过来溢出 203px（内容比一屏长）。60% 的空白可能是真缺陷
 * （内容被挤在别处、本该渲染的没渲染），也可能**这里确实没事可做**
 * （日志只有 2 页）。按项目原则「加内容的唯一理由是这里有一个决定没人回答，
 * 不是这里空着」，所以只报不判死 —— 要不要动，人看了再说。
 */
const missing = rows.filter(r => !r.err && !r.panel)
/*
 * 【「没打开」不能算「空壳」】
 * 一行 0 字 0 可点，可能有两个原因：面板真是空的，或者**它根本没打开**。
 * 这两件事的处置完全相反（前者要填内容，后者要修探针），混在一起就会
 * 拿着"7 个空壳"去给已经有 400 字的界面加东西。所以分开报，并且——
 * 只要有一个面板没打开，本次巡检就作废，退出码 1。
 */
const unopened = rows.filter(r => !r.err && r.panel && r.panel.chars === 0)
const thin = rows.filter(r => !r.err && r.panel && r.panel.chars > 0 && r.panel.chars < 60)
const dead = rows.filter(r => !r.err && r.panel && r.panel.chars > 0 && r.panel.clickable === 0)
const shallow = rows.filter(r => !r.err && r.panel && r.panel.gap / r.panel.avail > 0.35)
const dirty = rows.filter(r => !r.err && r.bad.length)
console.log(`\n空壳(<60 字): ${thin.map(r => r.type).join(' ') || '无'}`)
console.log(`零可点: ${dead.map(r => r.type).join(' ') || '无'}`)
console.log(`底部空白 >正文区 35%: ${shallow.map(r => `${r.type}(${Math.round((r.panel.gap / r.panel.avail) * 100)}%)`).join(' ') || '无'}`)
console.log(`异常串: ${dirty.map(r => r.type).join(' ') || '无'}`)
if (missing.length) console.log(`✗ 找不到面板容器（[role="dialog"] 不在）：${missing.map(r => r.type).join(' ')}`)
if (unopened.length) console.log(`✗ 没打开（本次结论作废）: ${unopened.map(r => r.type).join(' ')}`)
if (errors.length) console.log('页面错误:', errors.slice(0, 3).join(' | '))

/*
 * 【截图必须逐张自检 md5】
 * 这一支长期是"8 张图、同一个哈希"却看不出来：文件大小完全一样
 * （225500 字节 × 8），内容是同一张地图。截图相同 = 这些"目检"是假的。
 */
let dupShots = 0
if (SHOT) {
  const hashes = new Map()
  for (const r of rows) {
    if (r.err) continue
    const p = `${SHOTS}/panel-${r.type}.png`
    if (!existsSync(p)) continue
    const h = createHash('md5').update(readFileSync(p)).digest('hex')
    if (hashes.has(h)) { dupShots++; console.log(`  ⚠ 截图撞车：${hashes.get(h)} 与 ${r.type} 字节相同（md5 ${h.slice(0, 8)}）`) }
    else hashes.set(h, r.type)
  }
}
await browser.close()
if (unopened.length || missing.length || dupShots) process.exit(1)
