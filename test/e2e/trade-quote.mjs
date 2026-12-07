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
    /* 横幅已经说了"货舱已满"，行尾一个字都不该再写（实测 1440 是五行红字） */
    rowRepeats: rows.filter(r => /货舱已满/.test(r.textContent || '')).length,
    caps: rows.filter(r => r.querySelector('[data-testid="trade-row-cap"]')).length,
    third: document.querySelector('[data-testid="trade-third-value"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
    banner: document.querySelector('[data-testid="trade-recommend"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
  }
})
check(!!full.hint && /货舱已满/.test(full.hint) && full.hint.includes(`${edge}/`),
  `满舱时界面说明原因（${full.hint ?? '没有提示'}）`)
check(full.allDisabled, `满舱时 ${full.rows} 行的买入按钮全部禁用（不是点了没反应）`)
check(full.rowRepeats === 0 && full.caps === 0,
  `满舱时行尾不再逐行重复"货舱已满"（横幅已说明；重复 ${full.rowRepeats} 行 / 行尾提示 ${full.caps} 条）`)
/*
 * 【第三格不再重复掮客条同一组数字】
 * 原来第三格写「1480 金 / 4 天」，而下方 60px 的掮客条写着同一组数（还更全：
 * 货名、目的地、两地单价）。同一屏说两遍，第二遍不增加信息。
 * 现在掮客条给**总量**、第三格给**速率**（1480 ÷ 4 = 370 金/天）——
 * 而"值不值得跑"正是后者，项目的基本原则是不让玩家自己做除法。
 *
 * 判据不落"标签叫什么"，落**三个数能不能互相复现**：
 * 屏幕上掮客条有「P 金 / N 天」，第三格就必须是 round(P / N)。
 * 换成任何一个别的数（比如又写一遍利润）都会红。
 */
check(full.label === '每天能赚', `有掮客单时第三格叫「每天能赚」—— 标签自己说清单位（实际 ${full.label}）`)
{
  const pn = (full.banner || '').match(/(\d+) 金 \/ (\d+) 天/)
  const got = Number((full.third || '').match(/(\d+)/)?.[1] ?? NaN)
  check(!!pn, `掮客条上写着总量与天数（原文「${(full.banner || '').slice(0, 48)}…」）`)
  if (pn) {
    const want = Math.round(Number(pn[1]) / Number(pn[2]))
    check(got === want,
      `第三格是掮客条那两个数相除：${pn[1]} ÷ ${pn[2]} = ${want}（第三格 ${got}）`)
  }
  check(!!full.third && /金\/天/.test(full.third || ''),
    `第三格标了单位（原文「${full.third}」）—— 裸数字在屏幕上不知道该读成什么`)
}

await page.evaluate(() => {
  const s = window.__gameStore.getState()
  window.__gameStore.setState({ fleet: { ...s.fleet, gold: 500, cargo: [] } })
})
await sleep(500)
/*
 * ---- 行尾不再逐行重复同一句话，而是逐行报「这一件最多能买几件」 ----
 *
 * 上一版：金币 500 时六件货的行尾各写一遍「10 件：金币不足」——
 * 一整屏红字读作"全坏了"，而玩家要的那个数（我现在能下多大一单）一个都没有。
 * 现在每行报自己的天花板，六个数字互不相同。
 *
 * 判据落在"这个数必须真的买得起、且和按钮状态对齐"：
 *   ① 声称的 N 件 × 单价 ≤ 金币（买不起的数字比没有更糟）
 *   ② +N 那一档按钮是亮的、再上一档是灰的（屏幕数字 = 按钮判据）
 *   ③ 六行不全写同一句（否则就是又退回到重复）
 *   ④ 面板上再也找不到「N 件：金币不足」这个模板
 */
const caps = await page.evaluate(() => {
  const gold = window.__gameStore.getState().fleet.gold
  return [...document.querySelectorAll('[data-testid="trade-buy-row"]')].map(r => {
    const price = Number(r.querySelector('[data-price]')?.getAttribute('data-price'))
    const text = r.querySelector('[data-testid="trade-row-cap"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? null
    const m = text?.match(/最多能买 (\d+) 件/)
    const btn = q => [...r.querySelectorAll('button')].find(b => b.textContent.trim() === `+${q}`)
    return {
      price, text, gold,
      claimed: m ? Number(m[1]) : null,
      plus5On: btn(5) ? !btn(5).disabled : null,
      plus10On: btn(10) ? !btn(10).disabled : null,
      plus1On: btn(1) ? !btn(1).disabled : null,
    }
  })
})
const capped = caps.filter(c => c.claimed != null)
check(caps.every(c => c.claimed != null || c.plus10On === true),
  `买不起大单的每一行都报出"最多能买 N 件"，买得起 10 件的行不啰嗦（${capped.length}/${caps.length} 行有；其余 ${caps.filter(c => c.claimed == null).map(c => `${c.price}金/+10亮=${c.plus10On}`).join(' | ') || '无'}）`)
check(capped.every(c => c.claimed * c.price <= c.gold),
  `报出的件数真的买得起（${capped.map(c => `${c.claimed}×${c.price}=${c.claimed * c.price}`).join(' / ')} ≤ ${capped[0]?.gold}）`)
check(capped.every(c => c.claimed >= 1 && c.claimed < 10),
  `报出的都是按钮给不出的中间值（1..9）：${capped.map(c => c.claimed).join(',')}`)
check(capped.every(c => (c.claimed >= 5 ? c.plus5On && !c.plus10On : c.plus1On && !c.plus5On)),
  '声称的件数与按钮亮/灰一致（+N 亮着、再上一档是灰的）')
check(new Set(capped.map(c => c.text)).size > 1,
  `六行报的不是同一个数（否则又是"逐行重复同一句"）：${capped.map(c => c.claimed).join(',')}`)
const noBanner = await page.evaluate(() => document.querySelector('[data-testid="trade-gold-short"]')?.textContent ?? null)
check(noBanner === null,
  `买得起最便宜那一件时不该挂"金币不足"横幅（横幅只在"全港都买不起"时出现；实际 ${noBanner}）`)

const noTemplate = await page.evaluate(() => {
  const t = document.querySelector('[data-testid="trade-panel"]')?.textContent ?? ''
  return { hit: /\d+ 件：(金币不足|库存不足|货舱已满)/.test(t), tail: t.slice(0, 0) }
})
check(noTemplate.hit === false, '面板上不再有「N 件：金币不足」这种逐行模板')

await page.evaluate(() => {
  const s = window.__gameStore.getState()
  window.__gameStore.setState({ fleet: { ...s.fleet, gold: 0, cargo: [] } })
})
await sleep(500)
/*
 * ---- 金币连最便宜的一件都买不起：提到表头说一次，行内不再逐行重复 ----
 *
 * 这是「货舱已满」那条规矩的另一半：三个 disabled 判据里，货舱满与"全港都买不起"
 * 都是**全局**的，只有"这一行买不起、别行买得起"才是行内信息。
 * 上一版金币 0 时六行各写一遍「金币不足」——和满舱那次一模一样的错。
 */
const noDeal = await page.evaluate(() => ({
  label: document.querySelector('[data-testid="trade-third-label"]')?.textContent?.trim() ?? null,
  hint: !!document.querySelector('[data-testid="trade-hold-full"]'),
  goldHint: document.querySelector('[data-testid="trade-gold-short"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
  rowHints: [...document.querySelectorAll('[data-testid="trade-buy-row"] [data-testid="trade-row-cap"]')]
    .map(el => (el.textContent || '').trim()).filter(Boolean),
}))
check(noDeal.label === '船舱件数', `没有掮客单时第三格改叫「船舱件数」（实际 ${noDeal.label}）`)
check(noDeal.hint === false, '不满舱时不显示"货舱已满"')
check(!!noDeal.goldHint && /金币不足/.test(noDeal.goldHint) && /0 金/.test(noDeal.goldHint),
  `一件都买不起时表头挂一条横幅（${noDeal.goldHint ?? '没有'}）`)
check(noDeal.rowHints.length === 0,
  `此时行尾不再逐行重复"金币不足"（重复 ${noDeal.rowHints.length} 行：${noDeal.rowHints.slice(0, 3).join(' / ')}）`)

/*
 * ---- 卖出行尾报「全卖可得多少金」：屏幕上的数 = 真按足量卖出后的到账 ----
 *
 * 那一行原来写「船上只有 N 件」—— 持有量在左边那一列已经写着（同一组数字说两遍），
 * 而玩家真正要算的是"这一票能换多少钱"（单价 × 件数 = 玩家不该做的乘法）。
 * 判据两条：① 每行总额 = 单价 × 持有；② 件数 > 1 时总额**不等于**单价
 * （把 total 写成单价，或者干脆没乘，第二条会红）。
 * 用自己塞的两件货（3 件 / 7 件），不依赖前面买卖留下的状态。
 */
await page.evaluate(() => {
  const s = window.__gameStore.getState()
  window.__gameStore.setState({
    fleet: {
      ...s.fleet, gold: 500,
      cargo: [
        { goodId: 8, quantity: 3, buyPrice: 80, fromPortId: 1 },
        { goodId: 4, quantity: 7, buyPrice: 80, fromPortId: 1 },
      ],
    },
  })
  const panel = document.querySelector('[data-testid="trade-panel"]')
  const btn = panel && [...panel.querySelectorAll('button')].find(b => (b.textContent || '').trim() === '出售')
  if (btn) btn.click()
})
await sleep(600)
const totals = await page.evaluate(() => {
  const st = window.__gameStore.getState()
  return [...document.querySelectorAll('[data-testid="trade-sell-row"]')].map(r => {
    const goodId = Number(r.getAttribute('data-good-id'))
    const price = Number(r.querySelector('[data-price]')?.getAttribute('data-price'))
    const qty = st.fleet.cargo.find(c => c.goodId === goodId)?.quantity ?? 0
    const text = r.querySelector('[data-testid="trade-sell-total"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? null
    const m = text?.match(/全卖可得 (\d+) 金/)
    return { goodId, price, qty, text, claimed: m ? Number(m[1]) : null }
  })
})
check(totals.length >= 2, `出售页有 ${totals.length} 行货`)
check(totals.every(t => t.claimed === t.price * t.qty),
  `每行「全卖可得」= 单价 × 持有（${totals.map(t => `${t.price}×${t.qty}=${t.claimed}`).join(' / ')}）`)
check(totals.every(t => t.qty < 2 || t.claimed !== t.price),
  `件数 > 1 的行报的是总额、不是单价（${totals.map(t => `${t.qty}件→${t.claimed}`).join(' / ')}）`)

await page.screenshot({ path: `${SHOTS}/trade-quote-final.png` })

/* ── 「船上已有」与「单价颜色图例」 (2026-12-08) ──
 *
 * 两件事同一个病根：**屏幕上的那个数/那个颜色，缺了它的上下文**。
 *  ① 卖出页有「持有」一列，买入页没有 —— 同一件货切到「购买」就只剩本港库存，
 *     而买入页要回答的恰恰是"要不要再买"。
 *  ② 单价那一列的颜色是全表最抢眼的信号，含义却只写在 `title` 里，
 *     触屏上根本没有 title。
 *
 * 判据不查"有没有这几个字"，查三件更硬的事：
 *  ① 只有**真的持有**的货才出现「船上 N」，且 N === store 里的件数；
 *  ② 多出这个数之后**行高不变**（第一版把它放在名字那一行 flex 外面，
 *     直接掉到第二行，那两行比别人高 20px —— 截图一眼就看得出来）；
 *  ③ 图例里「绿」「红」两个字的**实际颜色**，必须等于行内 cheap / expensive 的色值。
 *     这条守的是"图例不能自己另说一套颜色"，比对比文字可靠。
 */
console.log('\n=== 「船上已有」与价格图例 ===')
/*
 * 【A/B：只改"船上有几件"，看行高变不变】
 * 第一版把「船上 N」放在名字那一行 flex 的**外面**，它直接掉到第二行，
 * 那两行比别人高 20px —— 截图一眼看得出来，而"查文字在不在"的判据全绿。
 * 所以这里不猜，直接同一批行量两次：有货 → 无货，逐行比高度。
 */
const heldSeed = await page.evaluate(() => {
  // 先回「购买」页（上一段停在出售页）。**点击与读 DOM 必须分两次 evaluate**：
  // React 的 setState 不会在同一个任务里重渲染，同一次 evaluate 里读完拿到的是旧表。
  const buy = [...document.querySelectorAll('[data-testid="trade-panel"] button')]
    .find(b => (b.textContent || '').trim() === '购买')
  if (buy) buy.click()
  return null
})
await sleep(500)
const seedIds = (await page.evaluate(() => [...document.querySelectorAll('[data-testid="trade-buy-row"]')]
  .map(r => Number(r.getAttribute('data-good-id'))))).slice(0, 2)
check(seedIds.length >= 2, `购买页读到 ${seedIds.length} 件货可用作"船上已有"（${seedIds.join('/')}）`)
await page.evaluate((ids) => {
  const st = window.__gameStore.getState()
  window.__gameStore.setState({
    fleet: { ...st.fleet, cargo: ids.map((id, i) => ({ goodId: id, quantity: i + 2 })) },
  })
}, seedIds)
await sleep(400)

const withCargo = await page.evaluate(() => {
  const st = window.__gameStore.getState()
  return {
    cargo: st.fleet.cargo.map(c => ({ id: c.goodId, n: c.quantity })),
    rows: [...document.querySelectorAll('[data-testid="trade-buy-row"]')].map(r => {
      const id = Number(r.getAttribute('data-good-id'))
      const t = (r.querySelector('[data-testid="trade-held"]')?.textContent || '').replace(/\s+/g, ' ').trim()
      const m = t.match(/船上 (\d+)/)
      return { id, heldShown: m ? Number(m[1]) : null, rowH: Math.round(r.getBoundingClientRect().height) }
    }),
  }
})
const byId = new Map(withCargo.cargo.map(c => [c.id, c.n]))
const heldRows = withCargo.rows.filter(r => byId.has(r.id))
const freeRows = withCargo.rows.filter(r => !byId.has(r.id))
check(heldRows.length >= 2, `有 ${heldRows.length} 行货被认定"船上已有"（货舱 ${withCargo.cargo.map(c => `${c.id}×${c.n}`).join(' ')}）`)
check(heldRows.every(r => r.heldShown === byId.get(r.id)),
  `每行「船上 N」= 货舱里的件数（${heldRows.map(r => `${r.id}:${r.heldShown}/${byId.get(r.id)}`).join(' ')}）`)
check(freeRows.every(r => r.heldShown == null),
  `船上没有的货不写「船上 0」（${freeRows.length} 行干净）`)

await page.evaluate(() => {
  const st = window.__gameStore.getState()
  window.__gameStore.setState({ fleet: { ...st.fleet, cargo: [] } })
})
await sleep(400)
const withoutCargo = await page.evaluate(() => [...document.querySelectorAll('[data-testid="trade-buy-row"]')]
  .map(r => ({ id: Number(r.getAttribute('data-good-id')), rowH: Math.round(r.getBoundingClientRect().height) })))
const hBefore = new Map(withCargo.rows.map(r => [r.id, r.rowH]))
const grew = withoutCargo.filter(r => hBefore.get(r.id) !== r.rowH)
check(grew.length === 0,
  `多一个「船上 N」不改变任何一行的行高（变化 ${grew.length} 行：${grew.map(r => `${r.id} ${hBefore.get(r.id)}→${r.rowH}`).join(' ') || '无'}）`)

const legend = await page.evaluate(() => {
  const el = document.querySelector('[data-testid="trade-price-legend"]')
  if (!el) return null
  const rgb = (n) => {
    const c = getComputedStyle(n).color.match(/\d+/g).slice(0, 3).map(Number)
    return c.join(',')
  }
  // 「绿」「红」是图例里唯一的两个单字 span
  const green = [...el.querySelectorAll('span')].find(s => (s.textContent || '').trim() === '绿')
  const red = [...el.querySelectorAll('span')].find(s => (s.textContent || '').trim() === '红')
  const rows = [...document.querySelectorAll('[data-testid="trade-buy-row"]')]
  const cheapRow = rows.find(r => r.querySelector('[data-tone="cheap"]'))
  const expRow = rows.find(r => r.querySelector('[data-tone="expensive"]'))
  return {
    text: (el.textContent || '').replace(/\s+/g, ' ').trim(),
    green: green ? rgb(green) : null,
    red: red ? rgb(red) : null,
    cheapInRow: cheapRow ? rgb(cheapRow.querySelector('[data-tone="cheap"]')) : null,
    expInRow: expRow ? rgb(expRow.querySelector('[data-tone="expensive"]')) : null,
  }
})

check(legend != null && /最低/.test(legend.text) && /最高/.test(legend.text),
  `表下有价格颜色图例（「${(legend?.text || '').slice(0, 40)}…」）`)
check(legend?.green != null && legend.green === legend.cheapInRow,
  `图例的「绿」与行内最低价的颜色同一个值（${legend?.green} vs ${legend?.cheapInRow}）`)
check(legend?.red != null && legend.red === legend.expInRow,
  `图例的「红」与行内最高价的颜色同一个值（${legend?.red} vs ${legend?.expInRow}）`)

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
if (errors.length) {
  console.log('\n运行时错误：')
  errors.forEach(e => console.log('  ', e))
  fail += errors.length
}
await browser.close()
process.exit(fail > 0 ? 1 : 0)
