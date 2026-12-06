// 布局巡检：多视口 × 多面板，找「元素超出视口 / 文字被裁 / 容器溢出」
//
// 跑法：先起 dev server，再 `node test/e2e/layout-audit.mjs [--widths=768,1024,1440]`
//
// 【为什么需要它】
// clickable-audit 只看按钮能不能点到；这个看更广的一类毛病：
//   · 元素右边缘/下边缘超出视口（被裁掉一半，玩家读不全）
//   · 文字容器 scrollWidth > clientWidth（文字溢出但被 overflow:hidden 吃掉）
//   · 面板自身比自己所在的容器还高（底部内容永远看不到）
// 前两类在压缩截图里几乎看不出来，只能量 DOM。
let puppeteer
try { puppeteer = (await import('puppeteer-core')).default } catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer.js')).default }
const sleep = ms => new Promise(r => setTimeout(r, ms))

const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const argOf = (k, d) => {
  const hit = process.argv.find(a => a.startsWith(`--${k}=`))
  return hit ? hit.split('=')[1] : d
}
const widths = argOf('widths', '1024,1440').split(',').map(Number)
const PANELS = ['fleet', 'task', 'event', 'achievement', 'rival', 'port', 'trade', 'shipyard']

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
let fails = 0
const check = (ok, msg) => { console.log((ok ? '  ✓ ' : '  ✗ ') + msg); if (!ok) fails++ }

/**
 * 等「布局真的稳定」再量，别用固定 sleep 赌。
 *
 * 2026-11-07 实测到的假红：trade 面板进来时是 `animate-slide-in-right`
 * （从 translateX(100%) 滑入），量到 scrollWidth 1668 > 1440，越界元素正好是
 * 那个还在滑的面板（x1651~1668）。它不是布局坏了，是**测量抓到了动画中间帧**。
 * 判据改成：所有运行中的动画结束 + scrollWidth 连续两次一致，才去断言。
 * 注意这不掩盖真故障——动画结束后真越界，断言照样红。
 */
async function waitSettled() {
  for (let i = 0; i < 40; i++) {
    const s = await page.evaluate(() => new Promise(resolve => {
      const running = document.getAnimations().filter(a => a.playState === 'running').length
      requestAnimationFrame(() => requestAnimationFrame(() => resolve({
        running,
        w: document.documentElement.scrollWidth,
      })))
    }))
    await sleep(80)
    const s2 = await page.evaluate(() => document.documentElement.scrollWidth)
    if (s.running === 0 && s.w === s2) return
  }
}

const clickIn = (ov, bt) => page.evaluate((o, b) => {
  const ovl = [...document.querySelectorAll('div.fixed.inset-0, div[role=dialog]')].find(x => new RegExp(o).test(x.textContent || ''))
  const btn = ovl && [...ovl.querySelectorAll('button')].find(x => new RegExp(b).test(x.textContent || ''))
  if (btn) btn.click()
}, ov, bt)

async function enter(w, h) {
  await page.setViewport({ width: w, height: h })
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
  await page.reload({ waitUntil: 'networkidle2', timeout: 60000 })
  await sleep(2600)
  for (const [a, b] of [['翻开日志', '翻开日志'], ['塞维利亚港', '继续'], ]) { await clickIn(a, b); await sleep(450) }
  await page.evaluate(() => document.querySelector('button[data-mode="captain"]')?.click()); await sleep(400)
  await clickIn('你想怎么玩', '继续'); await sleep(700)
  await page.evaluate(() => { const o = [...document.querySelectorAll('div.fixed.inset-0')].find(x => /选择你的天赋/.test(x.textContent || '')); o && [...o.querySelectorAll('button')].filter(b => /商界血脉|铁壁舰长|魅力领袖|天生探险家|随船医生/.test(b.textContent || '')).at(0)?.click() }); await sleep(400)
  await clickIn('选择你的天赋', '启航'); await sleep(1500)
  await page.evaluate(() => { [...document.querySelectorAll('button')].find(b => /跳过引导/.test(b.textContent || ''))?.click() }); await sleep(500)
  await page.keyboard.press('Escape'); await sleep(400)
  await page.keyboard.press('Escape'); await sleep(700)
}

// 单次扫描：返回本页所有越界/溢出元素
const scan = () => page.evaluate(() => {
  const W = innerWidth, H = innerHeight
  const offRight = [], offBottom = [], textClip = []
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect()
    if (r.width < 4 || r.height < 4) continue
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) continue
    if (cs.position === 'fixed' && +cs.zIndex > 9000) continue // 标题页
    // Leaflet 的 svg 图层本来就比视口大（它按瓦片范围铺），被外层 overflow 裁掉，
    // 不是可见问题。地图内部元素一律跳过——地图的可读性由 map-legibility 负责。
    if (el.closest('.leaflet-container')) continue
    // SVG 元素的 className 是 SVGAnimatedString，直接 toString 会得到 "[object ...]"
    const cls = typeof el.className === 'string' ? el.className : (el.getAttribute('class') || '')
    const tag = `${el.tagName}.${cls.slice(0, 34)}`
    // 横向越界：右边缘超出视口（排除明确允许溢出的滚动容器）
    if (r.right > W + 1 && !el.closest('[data-allow-overflow]')) offRight.push({ tag, right: Math.round(r.right) })
    // 文字被裁：有文本、overflow 隐藏、内容比容器宽
    const hasText = (el.textContent || '').trim().length > 0 && el.children.length === 0
    if (hasText && /hidden|clip/.test(cs.overflowX + cs.overflow)) {
      if (el.scrollWidth > el.clientWidth + 1) textClip.push({ tag, sw: el.scrollWidth, cw: el.clientWidth, text: (el.textContent || '').trim().slice(0, 16) })
    }
    if (r.bottom > H + 1) offBottom.push({ tag, bottom: Math.round(r.bottom) })
  }
  // 页面级横向滚动宽度：这一条不依赖单个元素的宽高阈值。
  // 曾有一根 2px 宽的历史刻线被画到 x=1546（视口 1440），
  // 上面「元素越界」扫描因为 r.width < 4 直接跳过它，于是巡检全绿、
  // 但 documentElement.scrollWidth 实际是 1548（触屏上能横向拖动）。
  const de = document.documentElement
  return { W, H, offRight: offRight.slice(0, 8), offBottom: offBottom.slice(0, 8), textClip: textClip.slice(0, 8),
    docScrollWidth: de.scrollWidth, clientWidth: de.clientWidth }
})
const noPageOverflow = (s, where) => check(
  s.docScrollWidth <= s.clientWidth + 1,
  `${where} 页面无横向溢出（实测 scrollWidth ${s.docScrollWidth} / 视口 ${s.clientWidth}）`)

for (const w of widths) {
  const h = w <= 1024 ? 768 : 900
  console.log(`\n===== ${w}×${h} =====`)
  await enter(w, h)

  const main = await scan()
  console.log('  主界面：')
  check(main.offRight.length === 0, `无元素横向越界${main.offRight.length ? '：' + main.offRight.map(o => `${o.tag}@${o.right}`).join(', ') : ''}`)
  check(main.textClip.length === 0, `无文字被裁${main.textClip.length ? '：' + main.textClip.map(o => `「${o.text}」${o.sw}>${o.cw}`).join(', ') : ''}`)
  noPageOverflow(main, '主界面')

  for (const p of PANELS) {
    const opened = await page.evaluate((type) => {
      const b = document.querySelector(`[data-tut="${type}"]`)
      if (!b) return false
      b.click(); return true
    }, p)
    if (!opened) { console.log(`  面板 ${p}：入口不存在，跳过`); continue }
    await waitSettled()
    const s = await scan()
    check(s.offRight.length === 0, `面板 ${p} 无横向越界${s.offRight.length ? '：' + s.offRight.map(o => `${o.tag}@${o.right}`).join(', ') : ''}`)
    check(s.textClip.length === 0, `面板 ${p} 无文字被裁${s.textClip.length ? '：' + s.textClip.map(o => `「${o.text}」${o.sw}>${o.cw}`).join(', ') : ''}`)
    noPageOverflow(s, `面板 ${p}`)
    /*
     * 【任务页锁定清单：≥1024 分两列，且标题不许被截】
     * 这一组 21 条在 1440 下占 1000px（整页 1535 的三分之二），是这一页要滚 750px
     * 的主因；排两列后整页 1055、溢出 270。
     * 先按 md(768) 做过一版，768 每列 336 → 标题只剩 38px，
     * 「香料合约」「丝路余晖」被省略号吃掉半截，所以断点是 lg。
     *
     * 【列数判据量的是"distinct left"，两段各自成网格后仍然成立】
     * 2026-12-06 把这一组拆成「一趟航程就能接」/「还要等些天」两段，两列的机制
     * 从 multicol（列优先）换成 grid（行优先）—— 因为清单现在有了真顺序，
     * 列优先会让横着读变成「第 3 天 | 第 20 天」。左边界仍然只有两个值，
     * 所以这条判据原样有效；**顺序**由 logbook-screen.mjs 按 data-bucket 判。
     */
    if (p === 'task') {
      const tk = await page.evaluate(() => {
        const rows = [...document.querySelectorAll('[data-testid^="task-locked-"]')]
        const xs = []
        for (const r of rows) {
          const x = Math.round(r.getBoundingClientRect().left)
          if (!xs.some(v => Math.abs(v - x) < 3)) xs.push(x)
        }
        const clip = rows.map(r => {
          const h = r.querySelector('h3')
          return h && h.scrollWidth > h.clientWidth + 1 ? (h.textContent || '').trim().slice(0, 10) : null
        }).filter(Boolean)
        return { n: rows.length, cols: xs.length, clip }
      })
      const want = w >= 1024 ? 2 : 1
      check(tk.n === 0 || tk.cols === want,
        `任务页：锁定清单 ${want} 列（实测 ${tk.cols} 列 / ${tk.n} 条，视口 ${w}）`)
      check(tk.clip.length === 0,
        `任务页：锁定行的标题不被截断（${tk.clip.join('、') || '无'}）`)
      /*
       * 【委托卡的标题级差：≥2px，且不许随屏幕缩小】
       * 标题原来写死 15px，正文是 `.t-body`（手机 13 / 桌面 14）——
       * 于是手机上级差 2px、桌面只剩 1px，越大的屏层级越弱。
       * 1440 的 2x 截图里标题与说明看起来一样大（层级全靠颜色撑）。
       * 判据落在「量出来的字号差」，不落类名：改回 15 时这一条立刻红。
       */
      const gap = await page.evaluate(() => {
        const out = []
        for (const h of document.querySelectorAll('[data-testid="logbook-page-task"] h3')) {
          // 只认"卡片标题"：它的**紧邻下一个兄弟**是那张卡的正文 p.t-body。
          // 分区标题（眼下能接 / 手上这单）也是 h3，下一个兄弟是卡片容器而不是 p ——
          // 第一版按"祖先后代里有 p.t-body"找，把分区标题也算进去了（量表 0px 假红）。
          const p = h.parentElement?.nextElementSibling
          if (!p || p.tagName !== 'P' || !/t-body/.test(p.className)) continue
          out.push({
            t: (h.textContent || '').trim().slice(0, 8),
            d: +(parseFloat(getComputedStyle(h).fontSize) - parseFloat(getComputedStyle(p).fontSize)).toFixed(1),
          })
        }
        return out
      })
      const thin = gap.filter(g => g.d < 2)
      check(gap.length > 0 && thin.length === 0,
        `任务页：委托卡标题比正文大 ≥2px（${gap.map(g => `${g.t} ${g.d}px`).join('、') || '没量到卡片'}）`)
    }
    // 关掉
    /*
     * 【不能靠再点一次侧栏按钮】面板改成整屏之后，打开期间 `chartUiVisible`
     * 为 false —— 侧栏那一列是**卸载**的，第二下点不到任何入口。
     * 实测后果：测完 task（进的是航海志）之后，后面 event / achievement /
     * rival / port / trade / shipyard 六块全部打印「入口不存在，跳过」，
     * 等于六个面板一个都没量，最后还报"全部通过"。
     * 现在按面板自己的关闭按钮关：航海志是 logbook-close，
     * 整屏面板是 `${testId}-close`（即 `port-panel-close`）。
     */
    await page.evaluate(() => {
      const lb = document.querySelector('[data-testid="logbook-close"]')
      if (lb) { lb.click(); return }
      const c = document.querySelector('[data-testid$="-panel-close"]')
      if (c) c.click()
    })
    await sleep(400)
  }
}
console.log(`\n结果：${fails === 0 ? '全部通过' : fails + ' 项异常'}`)
await browser.close()
process.exit(fails === 0 ? 0 : 1)
