// 贸易报价一致性（端到端）：面板上写的价，必须等于真正结算的钱
//
// 跑法：先起 dev server，再 `node test/e2e/trade-quote.mjs`
//   GAME_URL=...  EDGE_PATH=...  SHOTS_DIR=...  可覆盖默认路径
//
// 走的是真实玩家路径：在塞维利亚港（1 号港）买入 → 换港 → 折价卖出，
// 每一步都读屏幕上的数字，再核对钱包实际变化。
// 这条测试守的是项目最核心的规矩：**屏幕上显示的数字 = 实际发生的变化**。
let puppeteer
try {
  puppeteer = (await import('puppeteer-core')).default
} catch {
  puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer.js')).default
}

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const SHOTS = process.env.SHOTS_DIR ?? '.workbuddy/shots'

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message))
page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text().slice(0, 200)) })
await page.setViewport({ width: 1440, height: 900 })

await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'networkidle2', timeout: 60000 })
await new Promise(r => setTimeout(r, 2000))

let pass = 0, fail = 0
const check = (ok, msg) => { if (ok) pass++; else { fail++; console.log('  ✗', msg) } }
const sleep = ms => new Promise(r => setTimeout(r, ms))

// 直接进地图：给一支停在塞维利亚港（1 号港）的舰队，钱带够
await page.evaluate(() => {
  const s = window.__gameStore.getState()
  const ship = {
    id: 1, name: '测试船', type: 'caravel', speed: 5, durability: 50,
    maxDurability: 100, capacity: 500, usedCapacity: 0, crew: 30, maxCrew: 40,
  }
  window.__gameStore.setState({
    gamePhase: 'playing',
    tutorialStep: -1,
    fleet: {
      ...s.fleet,
      gold: 100000,
      // 声望拉满：价格系数（声望/特质）此时不为 1，
      // 「显示价 ≠ 结算价」这类分叉才测得出来。系数为 1 时两者必然相等，
      // 那样的测试是永远通过的假测试。
      fame: 100,
      currentPortId: 1,
      isSailing: false,
      day: 1,
      ships: [ship],
      cargo: [],
      trait: null,
    },
    marketStock: {},
  })
})
await sleep(900)

// 打开贸易面板
await page.evaluate(() => {
  const b = document.querySelector('[data-tut="trade"]')
  if (b) b.click()
})
await sleep(700)
const panelOpen = await page.evaluate(() => !!document.querySelector('[data-testid="trade-panel"]'))
check(panelOpen, '贸易面板已打开')

// —— A) 买入：屏幕写的价 == 实际扣掉的金币 ——
// 雪茄（goodId 8）只在 1 号港经营，正好用来验证「本港不收」的折价路径
const buyResult = await page.evaluate(() => {
  const row = document.querySelector('[data-testid="trade-buy-row"][data-good-id="8"]')
  if (!row) return null
  const shown = Number(row.querySelector('[data-price]')?.getAttribute('data-price'))
  const btn = [...row.querySelectorAll('button')].find(b => (b.textContent || '').trim() === '+1')
  const before = window.__gameStore.getState().fleet.gold
  if (btn) btn.click()
  const after = window.__gameStore.getState().fleet.gold
  return { shown, spent: before - after, qty: window.__gameStore.getState().fleet.cargo.find(c => c.goodId === 8)?.quantity ?? 0 }
})
check(!!buyResult, '买入列表里有雪茄')
if (buyResult) {
  check(buyResult.spent === buyResult.shown,
    `买入：屏幕写 ${buyResult.shown}，实际扣 ${buyResult.spent}`)
  check(buyResult.qty === 1, `买入 1 件后货舱里有 1 份（实际 ${buyResult.qty}）`)
}
await sleep(400)

// 再买 1 件（此时库存变了，报价也应随之变化——显示价要跟着变）
const buy2 = await page.evaluate(() => {
  const row = document.querySelector('[data-testid="trade-buy-row"][data-good-id="8"]')
  if (!row) return null
  const shown = Number(row.querySelector('[data-price]')?.getAttribute('data-price'))
  const btn = [...row.querySelectorAll('button')].find(b => (b.textContent || '').trim() === '+1')
  const before = window.__gameStore.getState().fleet.gold
  if (btn) btn.click()
  const after = window.__gameStore.getState().fleet.gold
  return { shown, spent: before - after }
})
check(!!buy2, '第二次买入仍能定位到雪茄行')
if (buy2) {
  check(buy2.spent === buy2.shown, `再次买入：屏幕写 ${buy2.shown}，实际扣 ${buy2.spent}`)
}
await sleep(300)
// 关掉右上角的成就横幅——它们会盖住贸易面板，截图和点击都要让开
await page.evaluate(() => {
  document.querySelectorAll('button[aria-label="关闭通知"]').forEach(b => b.click())
})
await sleep(300)
await page.screenshot({ path: `${SHOTS}/trade-buy.png` })

// —— B) 换到不收雪茄的港口，走「本港不收 → 折价出清」路径 ——
await page.evaluate(() => {
  const s = window.__gameStore.getState()
  window.__gameStore.setState({ fleet: { ...s.fleet, currentPortId: 2 } })
})
await sleep(600)

// 关掉右上角的成就横幅——它们会盖住贸易面板，截图和点击都要让开
await page.evaluate(() => {
  document.querySelectorAll('button[aria-label="关闭通知"]').forEach(b => b.click())
})
await sleep(300)

// 切到出售页
await page.evaluate(() => {
  const panel = document.querySelector('[data-testid="trade-panel"]')
  const btn = panel && [...panel.querySelectorAll('button')].find(b => (b.textContent || '').trim() === '出售')
  if (btn) btn.click()
})
await sleep(600)

const sellRow = await page.evaluate(() => {
  const row = document.querySelector('[data-testid="trade-sell-row"][data-good-id="8"]')
  if (!row) return null
  return {
    shown: Number(row.querySelector('[data-price]')?.getAttribute('data-price')),
    text: (row.textContent || '').replace(/\s+/g, ' ').trim(),
    hasOfferTag: (row.textContent || '').includes('本港不收'),
  }
})
check(!!sellRow, '出售列表里有雪茄')
if (sellRow) {
  check(sellRow.hasOfferTag, '本港不经营的商品标出「本港不收」')
  await page.screenshot({ path: `${SHOTS}/trade-sell-offer.png` })

  const sellResult = await page.evaluate(() => {
    const row = document.querySelector('[data-testid="trade-sell-row"][data-good-id="8"]')
    if (!row) return null
    const shown = Number(row.querySelector('[data-price]')?.getAttribute('data-price'))
    const btn = [...row.querySelectorAll('button')].find(b => (b.textContent || '').trim() === '-1')
    const before = window.__gameStore.getState().fleet.gold
    if (btn) btn.click()
    const st = window.__gameStore.getState()
    return {
      shown,
      earned: st.fleet.gold - before,
      left: st.fleet.cargo.find(c => c.goodId === 8)?.quantity ?? 0,
    }
  })
  check(!!sellResult, '折价行的卖出按钮可点')
  if (sellResult) {
    check(sellResult.earned === sellResult.shown,
      `折价卖出：屏幕写 ${sellResult.shown}，实际到手 ${sellResult.earned}`)
    check(sellResult.left === 1, `卖出 1 件后货舱剩 1 份（实际 ${sellResult.left}）`)
  }
}

// —— C) 旧 bug 的对照：面板价与实际结算价曾差到 67 金 ——
// 这里再核一遍所有买入行，确保没有一行是「显示一个价、扣另一个价」
const allRows = await page.evaluate(() => {
  const panel = document.querySelector('[data-testid="trade-panel"]')
  if (!panel) return []
  const tab = [...panel.querySelectorAll('button')].find(b => (b.textContent || '').trim() === '购买')
  if (tab) tab.click()
  return []
})
await sleep(500)
const sweep = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('[data-testid="trade-buy-row"]')]
  const out = []
  for (const row of rows) {
    const goodId = Number(row.getAttribute('data-good-id'))
    const shown = Number(row.querySelector('[data-price]')?.getAttribute('data-price'))
    const btn = [...row.querySelectorAll('button')].find(b => (b.textContent || '').trim() === '+1')
    const before = window.__gameStore.getState().fleet.gold
    if (!btn || btn.disabled) { out.push({ goodId, shown, spent: null }); continue }
    btn.click()
    const spent = before - window.__gameStore.getState().fleet.gold
    out.push({ goodId, shown, spent })
  }
  return out
})
const mismatched = sweep.filter(r => r.spent !== null && r.spent !== r.shown)
check(sweep.length >= 5, `逐行核对覆盖了足够多的商品（${sweep.length} 行）`)
check(mismatched.length === 0,
  `逐行核对：显示价 = 实扣金（不一致 ${mismatched.length} 行${mismatched.length ? '：' + JSON.stringify(mismatched.slice(0, 3)) : ''}）`)

/*
 * ---- 面板版式：一屏看全 5 个商品，且只有一层滚动 ----
 *
 * 320px 宽时每行挤成两截（名字/库存一行、价格/按钮一行），列表还套着
 * max-h-60 的内滚动区；外面 ParchmentCard 自己又是滚动容器 —— 两层滚动条，
 * 滚轮到一半发现滚的是内层，外面永远不动。
 * 现在：面板 26rem（416px）、去掉内层滚动、正文区放到 76vh。
 */
// 先滚到正文底部：整屏面板允许纵向滚动，判据应是「最后一行可达且完整」，
// 而不是要求所有商品在任何视口高度下都不滚动。
await page.evaluate(() => {
  const panel = document.querySelector('[data-testid="trade-panel"]')
  const scroller = panel && [...panel.querySelectorAll('*')].find(el => {
    const cs = getComputedStyle(el)
    return /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 4
  })
  if (scroller) scroller.scrollTop = scroller.scrollHeight
})
await sleep(150)
const layout = await page.evaluate(() => {
  const panel = document.querySelector('[data-testid="trade-panel"]')
  const rows = [...document.querySelectorAll('[data-testid="trade-buy-row"]')]
  const pr = panel?.getBoundingClientRect()
  // 统计"可滚动"的容器（scrollHeight 明显大于 clientHeight 且 overflow-y 是 auto/scroll）
  const scrollers = [...panel.querySelectorAll('*')].filter(el => {
    const cs = getComputedStyle(el)
    if (!/(auto|scroll)/.test(cs.overflowY)) return false
    return el.scrollHeight > el.clientHeight + 4
  })
  const last = rows[rows.length - 1]
  const lr = last?.getBoundingClientRect()
  return {
    panelW: Math.round(pr?.width || 0),
    rows: rows.length,
    rowHeight: Math.round(rows[0]?.getBoundingClientRect().height || 0),
    scrollers: scrollers.length,
    // 最后一行是否整行落在面板内（不贴着裁切线）
    lastInside: !!lr && !!pr && lr.bottom <= pr.bottom + 1 && lr.top >= pr.top,
    lastBottom: lr ? Math.round(lr.bottom) : null,
    panelBottom: pr ? Math.round(pr.bottom) : null,
  }
})
check(layout.panelW >= 400, `贸易面板加宽到 ≥400px（实际 ${layout.panelW}）`)
check(layout.rows >= 5, `买入行至少 5 个（${layout.rows}）`)
check(layout.rowHeight > 0 && layout.rowHeight <= 90,
  `买入行保持账本密度（行高 ${layout.rowHeight}px ≤ 90px；数量按钮横排，不再把行撑成三倍高）`)
check(layout.lastInside,
  `滚动到底后最后一行整行在面板内（行底 ${layout.lastBottom} ≤ 面板底 ${layout.panelBottom}）`)
check(layout.scrollers <= 1, `最多一层滚动容器（实际 ${layout.scrollers} 层 —— 两层会让滚轮失灵）`)

/*
 * ---- 边界状态：满舱要说"为什么不能买"，标签要跟着数值走 ----
 *
 * ① 三个买入按钮的 disabled 判据有**三条**（钱不够 / 舱满 / 库存不足），
 *    全折成一个灰按钮；而"点了才弹无法买入"的 toast 在 disabled 之后永远触发不到。
 *    满舱是航行里最常见的一种，界面上必须有一句话。
 * ② 第三格的标签原来跟着**页签**走（买=掮客这一单），数值却跟着**有没有单**走
 *    —— 没有掮客单时标签写"掮客这一单"、数字是船舱件数。
 */
const edge = await page.evaluate(() => {
  const s = window.__gameStore.getState()
  const cap = s.fleet.ships.reduce((n, sh) => n + sh.capacity, 0)
  window.__gameStore.setState({
    fleet: { ...s.fleet, gold: 500, cargo: [{ goodId: 3, quantity: cap, buyPrice: 80, fromPortId: 6 }] },
  })
  return cap
})
await sleep(500)
const full = await page.evaluate(() => {
  const hint = document.querySelector('[data-testid="trade-hold-full"]')
  const rows = [...document.querySelectorAll('[data-testid="trade-buy-row"]')]
  const btnDisabled = rows.map(r => [...r.querySelectorAll('button')].every(b => b.disabled))
  return {
    hint: hint?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
    rows: rows.length,
    allDisabled: btnDisabled.length > 0 && btnDisabled.every(Boolean),
    label: document.querySelector('[data-testid="trade-third-label"]')?.textContent?.trim() ?? null,
    /* 横幅已经说了"货舱已满"，行尾不该再逐行重复（实测 1440 是五行红字） */
    rowRepeats: rows.filter(r => /件：货舱已满/.test(r.textContent || '')).length,
  }
})
check(!!full.hint && /货舱已满/.test(full.hint) && full.hint.includes(`${edge}/`),
  `满舱时界面说明原因（${full.hint ?? '没有提示'}）`)
check(full.allDisabled, `满舱时 ${full.rows} 行的买入按钮全部禁用（不是点了没反应）`)
check(full.rowRepeats === 0,
  `满舱时行尾不再逐行重复"货舱已满"（横幅已说明；重复 ${full.rowRepeats} 行）`)
check(full.label === '掮客这一单', `有掮客单时第三格叫「掮客这一单」（实际 ${full.label}）`)

await page.evaluate(() => {
  const s = window.__gameStore.getState()
  window.__gameStore.setState({ fleet: { ...s.fleet, gold: 0, cargo: [] } })
})
await sleep(500)
const noDeal = await page.evaluate(() => ({
  label: document.querySelector('[data-testid="trade-third-label"]')?.textContent?.trim() ?? null,
  hint: !!document.querySelector('[data-testid="trade-hold-full"]'),
  // 只省"横幅覆盖的那一种"：金币不足这种行内原因照旧要写出来
  rowHints: [...document.querySelectorAll('[data-testid="trade-buy-row"]')]
    .map(r => (r.textContent || '').match(/\d+ 件：[^\s]+/)?.[0] ?? null).filter(Boolean),
}))
check(noDeal.label === '船舱件数', `没有掮客单时第三格改叫「船舱件数」（实际 ${noDeal.label}）`)
check(noDeal.hint === false, '不满舱时不显示"货舱已满"')
check(noDeal.rowHints.length > 0 && noDeal.rowHints.every(h => /金币不足/.test(h)),
  `不满舱但没钱时，行尾仍逐行说明原因（${noDeal.rowHints.slice(0, 3).join(' / ') || '一条都没有'}）`)

await page.screenshot({ path: `${SHOTS}/trade-quote-final.png` })

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
if (errors.length) {
  console.log('\n运行时错误：')
  errors.forEach(e => console.log('  ', e))
  fail += errors.length
}
await browser.close()
process.exit(fail > 0 ? 1 : 0)
