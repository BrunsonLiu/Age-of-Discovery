// 货物图形标记：账本第一列不能只有一行字
//
// 跑法：先起 dev server，再 `node test/e2e/goods-mark.mjs`
//
// 【这条判据守的是什么】
// 2026-12-06 量过全项目每屏的「文字重量」（`.workbuddy/_probe-textweight.mjs`）：
// 贸易面板 219 个可见中文字、文字墨迹只占屏幕 1.9%；常态主界面 130 字 / 1.1%。
// 也就是说「文字太多」在体积上不成立 —— 90% 以上的屏幕是空的。真正的问题是
// **通道单一**：十件货、五个价格全部走文字这一条通道，眼睛必须逐条解码；
// 形状可以并行扫（前注意加工）。这里守的就是「每件货在字之外还有一条通道」。
//
// 【判据能测什么、不能测什么】
// 能测：有没有、在不在名字左边、够不够大、垂不垂直居中、**十件货是不是同一个符号**、
// 有没有把名字挤掉、换成真图后图有没有真的加载出来。
// 不能测：这个符号画得像不像一门炮。美观不进判据 —— 但「六行长得一样」能测，
// 而那恰好是最容易失败的退化（复制粘贴时忘了改 path）。
//
// 【为什么 320 上要求它必须是隐形的】
// 320 首列只有 64px（按钮列 7.5rem + 单价列 4rem），28px 标记 + 6px 间距会把
// 「朗姆酒」挤成两行，一行从 60px 涨到 90px —— 一屏少看见两件货。
// 所以组件里写了 `hidden min-[380px]:block`；判据在 320 上反过来要求"别出来"，
// 并且要求名字没有被截断（否则"省空间"就成了"切字"）。

let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const sleep = ms => new Promise(r => setTimeout(r, ms))

const EXPECT_SIZE = 28
const SIZE_TOL = 1
const CENTER_TOL = 3      // 标记中心与**它标注的那个词**中心的竖直差
const GAP_MIN = 4         // 标记右缘到名字左缘
const MIN_DISTINCT = 5    // 本港可见行里至少几种不同符号（一港 5~6 件货）

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message))
page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text().slice(0, 160)) })

let pass = 0, fail = 0
const check = (ok, msg) => {
  if (ok) { pass++; console.log('  ✓', msg) }
  else { fail++; console.log('  ✗ FAIL:', msg) }
}
const until = async (fn, ms = 8000, ...a) => {
  try { await page.waitForFunction(fn, { timeout: ms }, ...a); return true } catch { return false }
}
const dismiss = async () => {
  for (let i = 0; i < 3; i++) {
    if (!(await page.evaluate(() => document.body.textContent.includes('Esc 跳过致辞')))) return
    await page.keyboard.press('Escape')
    await sleep(250)
  }
}

/**
 * 页面内采集。`rowSel` 是行；行内第一个 `[data-good-mark]` 是标记，
 * 它的 `nextElementSibling` 是名字（BuyRow / SellRow 里两者是同一个 flex 的子节点）。
 * 不用 `closest('span')` 之类去猜 —— 名字可能是嵌套的，但兄弟关系是结构保证的。
 */
const COLLECT = (rowSel) => {
  const rows = [...document.querySelectorAll(rowSel)]
  return rows.map(row => {
    const mark = row.querySelector('[data-good-mark]')
    const name = mark ? mark.nextElementSibling : row.querySelector('span')
    if (!mark) return { id: row.dataset.goodId, mark: null, nameW: name ? name.getBoundingClientRect().width : 0 }
    const mb = mark.getBoundingClientRect()
    const nb = name ? name.getBoundingClientRect() : null
    const cs = getComputedStyle(mark)
    // 只算可见：display:none 的标记 rect 全 0
    const visible = mb.width > 0.5 && mb.height > 0.5 && cs.display !== 'none' && cs.visibility !== 'hidden'
    return {
      id: row.dataset.goodId,
      mark: {
        kind: mark.dataset.goodMark,
        glyph: mark.dataset.glyph ?? null,
        visible,
        w: +mb.width.toFixed(1),
        h: +mb.height.toFixed(1),
        // 对齐基准是「名字」不是「整行」：手机行在名字下面多一行「库存 60」，
        // 符号本该贴着第一行，跟整行居中反而会掉到两行之间（实测 -9.5px）。
        centerDY: nb ? +(((mb.top + mb.bottom) / 2) - ((nb.top + nb.bottom) / 2)).toFixed(1) : null,
        gap: nb ? +(nb.left - mb.right).toFixed(1) : null,
        paths: mark.tagName.toLowerCase() === 'svg' ? mark.querySelectorAll('path,circle,rect,line').length : 0,
        loaded: mark.tagName.toLowerCase() === 'img' ? mark.complete && mark.naturalWidth > 0 : null,
      },
      nameW: nb ? +nb.width.toFixed(1) : 0,
      // 名字被静默截断：容器自身的 scrollWidth > clientWidth
      nameClipped: name ? name.scrollWidth > name.clientWidth + 1 : false,
    }
  })
}

const SCENE = async () => {
  await page.evaluate(() => window.__gameStore.setState({
    gamePhase: 'playing', tutorialStep: -1, showHelp: false,
    dialogueSeen: ['opening_pilot'], activePanel: 'trade', currentEvent: null,
  }))
  return until(() => !!document.querySelector('[data-testid="trade-buy-row"]'), 6000, )
}

await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'networkidle2', timeout: 60000 })
check(await until(() => !!window.__gameStore), 'dev 状态钩子可用')

// ---------------- 宽屏 1440 / 手机 390：标记必须都在 ----------------
for (const [w, h] of [[1440, 900], [390, 844]]) {
  await page.setViewport({ width: w, height: h })
  await dismiss()
  const arrived = await SCENE()
  await sleep(700)
  check(arrived, `${w}：贸易账本已打开`)

  const rows = await page.evaluate(COLLECT, '[data-testid="trade-buy-row"]')
  check(rows.length >= 5, `${w}：本港有 ${rows.length} 件货（≥5，够比）`)

  const withMark = rows.filter(r => r.mark)
  /*
   * 【空数组恒真】反向验证时（把 <GoodMark> 从 BuyRow 删掉）只有"每件货都有标记"
   * 这一条会红，其余五条在 withMark 为空时全部**恒真**：`filter` 出 0 个坏的就
   * 叫"全过"。这正是历史上放过假绿的那种形态。
   * 所以下面每一条都先过 `enough`，缺标记时统一给出一个占位坏样本，红得明白。
   */
  const enough = withMark.length === rows.length && rows.length >= 5
  const bad = fn => enough ? withMark.filter(fn) : [{ id: '(缺标记)', mark: { kind: '?', glyph: null, w: 0, h: 0, centerDY: null, gap: null, paths: 0, loaded: false } }]
  check(withMark.length === rows.length,
    `${w}：每件货都有图形标记（${withMark.length}/${rows.length}）${rows.length - withMark.length ? ' → 缺：' + rows.filter(r => !r.mark).map(r => r.id).join(',') : ''}`)

  const vis = enough ? withMark.filter(r => r.mark.visible) : []
  check(enough && vis.length === withMark.length,
    `${w}：标记都可见（${vis.length}/${withMark.length}）`)

  // 符号非空：svg 至少 2 笔；换成真图后要求 naturalWidth>0（404 会读成 0）
  const empty = bad(r => r.mark.kind === 'glyph' ? r.mark.paths < 2 : r.mark.loaded !== true)
  check(empty.length === 0,
    `${w}：标记不是空壳（线稿 ≥2 笔 / 真图已加载）${empty.length ? ' → ' + empty.map(r => `${r.id}:${r.mark.kind}${r.mark.loaded === false ? '(404)' : ''}`).join(',') : ''}`)

  const badSize = bad(r => Math.abs(r.mark.w - EXPECT_SIZE) > SIZE_TOL || Math.abs(r.mark.h - EXPECT_SIZE) > SIZE_TOL)
  check(badSize.length === 0,
    `${w}：标记 ${EXPECT_SIZE}px（±${SIZE_TOL}）${badSize.length ? ' → ' + badSize.map(r => `${r.id}:${r.mark.w}×${r.mark.h}`).join(',') : ''}`)

  const badCenter = bad(r => r.mark.centerDY == null || Math.abs(r.mark.centerDY) > CENTER_TOL)
  check(badCenter.length === 0,
    `${w}：标记与它标注的词在同一条水平线（差 ≤${CENTER_TOL}px）${badCenter.length ? ' → ' + badCenter.map(r => `${r.id}:${r.mark.centerDY}px`).join(',') : ''}`)

  const badGap = bad(r => r.mark.gap == null || r.mark.gap < GAP_MIN)
  check(badGap.length === 0,
    `${w}：标记在名字左边且留 ≥${GAP_MIN}px${badGap.length ? ' → ' + badGap.map(r => `${r.id}:gap ${r.mark.gap}`).join(',') : ''}`)

  // 退化的最可能形态：抄了一行忘了改 path，六件货同一个符号
  const distinct = new Set(withMark.map(r => r.mark.kind === 'glyph' ? 'g' + r.mark.glyph : 'a' + r.id))
  check(enough && distinct.size >= MIN_DISTINCT,
    `${w}：${withMark.length} 件货有 ${distinct.size} 种不同符号（≥${MIN_DISTINCT}）`)

  const clipped = rows.filter(r => r.nameClipped)
  check(clipped.length === 0,
    `${w}：货名没被标记挤到截断${clipped.length ? ' → ' + clipped.map(r => r.id).join(',') : ''}`)
}

// ---------------- 卖出页：同一个组件，别只修了买 ----------------
await page.setViewport({ width: 1440, height: 900 })
await page.evaluate(() => {
  const f = window.__gameStore.getState().fleet
  window.__gameStore.setState({ fleet: { ...f, cargo: [{ goodId: 3, quantity: 6 }, { goodId: 10, quantity: 4 }] } })
})
await sleep(200)
await page.evaluate(() => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === '出售')?.click())
const sellArrived = await until(() => !!document.querySelector('[data-testid="trade-sell-row"]'), 5000)
await sleep(400)
check(sellArrived, '卖出页已打开')
const sells = await page.evaluate(COLLECT, '[data-testid="trade-sell-row"]')
check(sells.length === 2, `卖出页有 ${sells.length} 行（造了 2 件货的舱）`)
check(sells.length > 0 && sells.every(r => r.mark && r.mark.visible),
  '卖出页每行也有标记且可见' + (sells.every(r => r.mark && r.mark.visible) ? '' : ' → ' + sells.map(r => `${r.id}:${r.mark ? r.mark.visible : 'none'}`).join(',')))

// ---------------- 320：标记必须让位，但名字不许被切 ----------------
await page.setViewport({ width: 320, height: 720 })
await sleep(500)
await page.evaluate(() => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === '购买')?.click())
await sleep(500)
const narrow = await page.evaluate(COLLECT, '[data-testid="trade-buy-row"]')
check(narrow.length >= 5, `320：仍有 ${narrow.length} 行`)
const leaked = narrow.filter(r => r.mark && r.mark.visible)
check(leaked.length === 0,
  `320：首列只有 64px，标记整体让位（可见 ${leaked.length} 个，应为 0）`)
const narrowClip = narrow.filter(r => r.nameClipped)
check(narrowClip.length === 0,
  `320：让位之后货名没被截断${narrowClip.length ? ' → ' + narrowClip.map(r => r.id).join(',') : ''}`)

check(errors.length === 0, `0 页面错误${errors.length ? ' → ' + errors.slice(0, 2).join(' | ') : ''}`)

console.log(`\n货物图形标记 e2e：${pass} 通过 / ${fail} 失败`)
await browser.close()
process.exit(fail === 0 ? 0 : 1)
