// 航海志（整屏）：入口路由 / 关闭 / 交付领赏 / 移动端
//
// 这一套盯的是"整屏界面本身"，与 logbook.mjs（册子里的内容与线索流转）分工不同：
//   · 四个侧栏按钮是否真的把**对应那一页**翻出来（不是打开了一个默认页）
//   · 同一个按钮再点一次是否合上（整屏没有"点别处关闭"的手感）
//   · 合上之后主屏 UI 是否回来（不是一次性入口）
//   · 任务页的「交付领赏」是否真的结算（金币/货/完成数三样都要动）
//   · 移动端：页签横排能滚、关闭可点、正文不被挤没
let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

import { mkdirSync } from 'node:fs'
const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
// AOD_BASE / GAME_URL 可指向别的端口：dev server 换端口时不用改脚本
const BASE = process.env.GAME_URL || process.env.AOD_BASE || process.env.GAME_URL || 'http://localhost:5174/Age-of-Discovery/'
const SHOTS = '.workbuddy/shots'
mkdirSync(SHOTS, { recursive: true })

let pass = 0
const fails = []
const check = (ok, label) => {
  if (ok) { pass++; console.log('  ✓', label) }
  else { fails.push(label); console.log('  ✗ FAIL:', label) }
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
/*
 * 关掉册子 / 面板之后，彩蛋对白可能"补弹"（MainMap 的 effect 依赖里带了
 * activePanel / recordsOpen，关掉时重跑，把刚才让掉的那条补上）。
 * 对白层是 z-75 全屏遮罩，会把接下来的点击全部吃掉 —— 每一步动作前先清掉。
 */
const clearDialogue = async (page) => {
  await page.evaluate(() => { window.__dialogueStore?.getState?.().skip?.() })
  await page.evaluate(() => {
    // skip() 一次只推一句；连续调用几次确保整段退场
    for (let i = 0; i < 6; i++) window.__dialogueStore?.getState?.().skip?.()
  })
  await sleep(120)
}

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })

const boot = async (page) => {
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
  await page.reload({ waitUntil: 'networkidle2', timeout: 60000 })
  await page.waitForFunction(() => !!window.__gameStore && !!window.__mapStore, { timeout: 30000 })
  await page.evaluate(() => {
    window.__gameStore.setState({
      gamePhase: 'playing', tutorialStep: -1, showHelp: false,
      dialogueSeen: ['opening_pilot'], activePanel: null,
      logbook: [], claimedVictories: [], collectedDebris: [],
    })
    const s = window.__gameStore.getState()
    window.__gameStore.setState({
      fleet: { ...s.fleet, currentPortId: 6, isSailing: false, day: 20, gold: 1000, fame: 30 },
      discoveredPorts: [6, 1, 2],
    })
    window.__mapStore.getState().setViewMode('chart')
  })
  await sleep(700)
  // 开局致辞 / 大副立绘：用玩家自己的退路（Esc）收掉
  for (let i = 0; i < 3; i++) {
    const on = await page.evaluate(() => document.body.innerText.includes('Esc 跳过致辞'))
    if (!on) break
    await page.keyboard.press('Escape')
    await sleep(300)
  }
  await page.evaluate(() => {
    const d = window.__dialogueStore
    for (let i = 0; i < 8 && d?.getState?.().scriptId; i++) d.getState().skip()
  })
  await sleep(300)
}

const state = (page) => page.evaluate(() => ({
  records: window.__mapStore.getState().recordsOpen,
  tab: window.__mapStore.getState().logTab,
  view: window.__mapStore.getState().viewMode,
}))

/* ───────────────────── 桌面 1440×900 ───────────────────── */
console.log('=== 桌面：四个记录类入口 ===')
const page = await browser.newPage()
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 })
/* 页面级异常：原来结尾那条「无页面错误」写的是 `() => true`，恒绿 —— 换成真的收集 */
const pageErrors = []
page.on('pageerror', (e) => pageErrors.push(e.message))
await boot(page)

/*
 * 四个按钮各翻到**对应那一页**。
 * 关闭不用"再点一次"：册子一开，侧栏整列就不在 DOM 里（整屏），
 * 那条路走不到 —— 关闭只认册子自己的「回海图」与 Esc。
 */
for (const [label, tab] of [['任务', 'task'], ['日志', 'journal'], ['成就', 'achievement'], ['船长', 'rival']]) {
  const box = await page.evaluate((l) => {
    const b = document.querySelector(`button[aria-label="${l}"]`)
    if (!b) return null
    const r = b.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }, label)
  if (!box) { check(false, `侧栏有「${label}」按钮`); continue }
  await clearDialogue(page)
  await page.mouse.click(box.x, box.y)
  await sleep(450)
  const s = await state(page)
  check(s.records && s.tab === tab, `点「${label}」→ 航海志翻到 ${tab} 页`)
  check(await page.evaluate(() => !document.querySelector('button[aria-label="舰队"]')),
    `打开 ${tab} 后侧栏收走（整屏不是"盖一层"）`)
  await page.keyboard.press('Escape')
  await sleep(400)
  check(!(await state(page)).records, `Esc 合上（${tab}）`)
  await clearDialogue(page)
}

/* 合上之后主屏 UI 必须回来 */
check(await page.evaluate(() => !!document.querySelector('button[aria-label="舰队"]')), '合上后侧栏回来（不是一次性入口）')
check(await page.evaluate(() => !!document.querySelector('[data-testid="compass"]') || !!document.querySelector('[data-testid="next-port-hint"]')),
  '合上后主屏浮层回来')

/* ───────────────── 整屏就是整屏：主屏 UI 全不在 DOM ───────────────── */
console.log('=== 整屏：主屏控件让位 ===')
await page.evaluate(() => window.__mapStore.getState().openLogbook('task'))
await sleep(450)
{
  const gone = await page.evaluate(() => ({
    sidebar: !document.querySelector('button[aria-label="舰队"]'),
    bottom: !document.querySelector('[data-testid="bottom-bar"]'),
    deck: !document.querySelector('[data-testid="deck-enter"]'),
    threeD: !document.querySelector('[data-testid="map3d-enter"]'),
    hint: !document.querySelector('[data-testid="next-port-hint"]'),
  }))
  check(gone.sidebar, '侧栏不挂（不是被盖住）')
  check(gone.bottom, '底栏不挂')
  check(gone.deck, '「船上」入口不挂（它 z-900，会浮在资料页头上）')
  check(gone.threeD, '「3D 海图」入口不挂')
  check(gone.hint, '「下一站」常驻条不挂')
  check(await page.evaluate(() => !!document.querySelector('[data-testid="logbook-screen"]')),
    '航海志自己挂出来了')
}

/* ───────────────────── 交付领赏：三样都要动 ───────────────────── */
console.log('=== 交付领赏 ===')
const deliver = await page.evaluate(async () => {
  const m = await import('/Age-of-Discovery/src/data/tasks.ts').catch(() => import('/src/data/tasks.ts'))
  const task = m.tasks.find(t => t.id === 4)   // 蔗糖订单：哈瓦那买 → 塞维利亚交，需 6 件蔗糖
  const s = window.__gameStore.getState()
  window.__gameStore.setState({
    activeTasks: [{ ...task, status: 'active' }],
    completedTasks: [],
    // 已经到目标港（塞维利亚 6），货也带够了
    fleet: { ...s.fleet, currentPortId: 6, isSailing: false, gold: 1000, cargo: [{ goodId: 5, quantity: 6 }] },
  })
  window.__mapStore.getState().openLogbook('task')
  return { goodId: task.requiredGoods[0].goodId, need: task.requiredGoods[0].quantity, reward: task.reward.gold }
})
await sleep(600)
check(await page.evaluate(() => !!document.querySelector('[data-testid="task-deliver-4"]')),
  '到了目标港、货也够 → 「交付领赏」出现')

const before = await page.evaluate(() => {
  const s = window.__gameStore.getState()
  return {
    gold: s.fleet.gold,
    done: s.completedTasks.length,
    cargo: s.fleet.cargo.find(c => c.goodId === 5)?.quantity ?? 0,
  }
})
await page.click('[data-testid="task-deliver-4"]')
await sleep(600)
const after = await page.evaluate(() => {
  const s = window.__gameStore.getState()
  return {
    gold: s.fleet.gold,
    done: s.completedTasks.length,
    cargo: s.fleet.cargo.find(c => c.goodId === 5)?.quantity ?? 0,
    doneIds: s.completedTasks,
    active: s.activeTasks.length,
    stillOpen: window.__mapStore.getState().recordsOpen,
  }
})
check(after.gold === before.gold + deliver.reward, `金币按赏金到账（${before.gold} → ${after.gold}，应 +${deliver.reward}）`)
check(after.done === before.done + 1 && after.doneIds.includes(4), '完成数 +1，且记在这次任务上')
check(after.cargo === before.cargo - deliver.need, `交货扣货（${before.cargo} 件 → ${after.cargo} 件）`)
check(after.active === 0, '任务从「手上这单」移走')
check(after.stillOpen, '交付后册子还开着（不是交完就被弹走）')
check(await page.evaluate(() => document.body.innerText.includes('已经交差')), '落到「已经交差」一节')

/* ─────────── 「还没到火候」拆成两段：怎么读都是升序 ─────────── */
/*
 * 【这一节的判据为什么落在 data-bucket 与「第 N 天」】
 * 原来这张单子只有一段，顺序 = 任务表声明顺序 = id 顺序。2026-12-06 实测开局 22 条：
 * 第一行是「东方的诱惑」第 10 天，**最后一行是「送一船生丝去满剌加」第 3 天**——
 * 全表最早能接的一单排在最末尾，最晚的「第 40 天」夹在中间。
 * 拆成「一趟航程就能接」/「还要等些天」之后，判据必须能抓住三件事：
 *   ① 两段不许交错（DOM 顺序 = 阅读顺序，grid 行优先）；
 *   ② 第二段的「第 N 天」必须单调不减 —— id 序一回来立刻红；
 *   ③ 第一段不写「第 N 天」（天数已经够了，写了等于叫玩家再去数）。
 * 不判"像素 left"：两列时 left 只有两个值，看不出顺序。
 */
console.log('=== 锁定清单的两段与顺序 ===')
await page.evaluate(() => {
  const s = window.__gameStore.getState()
  window.__gameStore.setState({
    activeTasks: [], completedTasks: [],
    fleet: { ...s.fleet, day: 1, currentPortId: 6, isSailing: false },
  })
  window.__mapStore.getState().openLogbook('task')
})
await sleep(500)
{
  const seg = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('[data-testid^="task-locked-"]')]
    const dayOf = el => {
      const m = /第\s*(\d+)\s*天/.exec(el.textContent || '')
      return m ? +m[1] : null
    }
    return {
      n: rows.length,
      buckets: rows.map(r => r.dataset.bucket),
      days: rows.map(dayOf),
      head: document.querySelector('[data-testid="logbook-page-task"]')?.innerText || '',
    }
  })
  const firstWait = seg.buckets.indexOf('wait')
  const lastSail = seg.buckets.lastIndexOf('sail')
  check(seg.n > 10, `锁定清单够多（${seg.n} 条）`)
  check(seg.buckets.every(b => b === 'sail' || b === 'wait'), '每行都标了所属段（sail / wait）')
  check(seg.head.includes('一趟航程就能接') && seg.head.includes('还要等些天'),
    '两段的段头都在（不是一段「还没到火候」）')
  check(firstWait === -1 || lastSail < firstWait,
    `「只差航程」全排在「还要等些天」之前（sail 末位 ${lastSail} < wait 首位 ${firstWait}）`)
  const waitDays = seg.days.filter((d, i) => seg.buckets[i] === 'wait' && d !== null)
  check(waitDays.length >= 10, `第二段量到 ≥10 个天数门槛（实际 ${waitDays.length}）`)
  check(waitDays.every((d, i) => i === 0 || waitDays[i - 1] <= d),
    `第二段按第 N 天升序（${waitDays.join(',')}）`)
  check(waitDays[0] === 3, `最早能接的是第 3 天，且排在第一行（实际 ${waitDays[0]}）`)
  check(seg.days.every((d, i) => seg.buckets[i] !== 'sail' || d === null),
    '第一段不写「第 N 天」（天数已经够了）')
}

console.log('=== 锁定清单的行里有什么：价码进来、类型签出去 ===')
/*
 * 【这一段的立论】那 21 行原来只有「在哪接 / 第几天」，一个钱数都没有；
 * 而同一页上方「眼下能接」的卡把「200 金 +10 声望」写全了 —— 同一批委托，
 * 站在本港是四要素、站在别处只剩一要素，而玩家对别处那 21 单要做的唯一决策
 * 就是「值不值得为它跑一趟」。反过来，类型签 18 行都写「送货」，
 * 占 86% 的值区分不了任何东西却每行吃 48px —— 实测留在 3 行上也会把
 * 「东方的诱惑」挤成「东方的诱 / 惑」，所以整组撤掉。
 *
 * 判据分三类，都不看文案好不好看：
 *   ① 数出得来（每行 data-pay > 0，屏幕上的字与 data-pay 逐字相同）；
 *   ② 形状对（价码右缘齐平成一个列；标题不换行 —— DOM 文字断言看不出这两个）；
 *   ③ 一个类型签都没有。
 */
await page.evaluate(() => {
  const s = window.__gameStore.getState()
  window.__gameStore.setState({
    activeTasks: [], completedTasks: [],
    fleet: { ...s.fleet, day: 20, currentPortId: 6, isSailing: false },
  })
  window.__mapStore.getState().openLogbook('task')
})
await sleep(500)
{
  const seg = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('[data-bucket]')]
    return rows.map(r => {
      const pay = r.querySelector('[data-testid^="task-pay-"]')
      const tagEl = [...r.querySelectorAll('span')].find(s => /border-gold-700\/30/.test(s.className || ''))
      const h3 = r.querySelector('h3')
      const rr = r.getBoundingClientRect()
      const pr = pay?.getBoundingClientRect()
      const cs = pay ? getComputedStyle(pay) : null
      return {
        title: h3?.textContent?.trim() || '',
        payAttr: r.dataset.pay || '',
        payText: pay?.textContent?.trim() || '',
        payShown: !!cs && cs.display !== 'none',
        payRightGap: pr ? Math.round(rr.right - pr.right) : null,
        tag: tagEl && cs && getComputedStyle(tagEl).display !== 'none' ? tagEl.textContent.trim() : '',
        clipped: h3 ? h3.scrollWidth - h3.clientWidth : 0,
        // 标题占几行：h3 高度 / 行高（舍入）—— 换行是可接受的降级，但要看得见
        lines: h3 ? Math.round(h3.getBoundingClientRect().height / parseFloat(getComputedStyle(h3).lineHeight)) : 0,
      }
    })
  })
  check(seg.length === 21, `第 20 天塞维利亚：别处能接 21 单（实际 ${seg.length}）`)
  check(seg.every(x => +x.payAttr > 0), '每行都带 data-pay（屏幕上的数有出处）')
  check(seg.every(x => x.payShown), '价码在 1440 全部显示')
  check(seg.every(x => x.payText === `${x.payAttr} 金`),
    `屏幕上写的与 data-pay 逐字一致（例：${seg[0]?.payText}）`)
  const tagged = seg.filter(x => x.tag)
  check(tagged.length === 0, `21 行都不挂类型签（挂了的：${tagged.map(x => x.tag).join(',') || '无'}）`)
  check(seg.every(x => x.lines === 1), `标题全部压在 1 行内（换行的：${seg.filter(x => x.lines > 1).map(x => x.title).join('、') || '无'}）`)
  /* 13 = 行右内距 12（px-3）+ 边框 1。齐平才是重点，数字只是它的地址 */
  const gaps = [...new Set(seg.map(x => x.payRightGap))]
  check(gaps.length === 1 && gaps[0] === 13,
    `价码右缘齐平成一个列（各行到行外缘的距离 ${gaps.join(' / ')}px，应全为 13 = 12 内距 + 1 边框）`)
  check(seg.every(x => x.clipped <= 1), '加了价码之后标题仍然不截字')
}

/* 不在目标港时不许交付 —— 按钮不该出现 */
await page.evaluate(() => {
  const s = window.__gameStore.getState()
  window.__gameStore.setState({
    activeTasks: [], completedTasks: [],
    fleet: { ...s.fleet, currentPortId: 1 },
  })
  window.__mapStore.getState().closeRecords()
})
await sleep(300)
{
  const s = await page.evaluate(async () => {
    const m = await import('/Age-of-Discovery/src/data/tasks.ts').catch(() => import('/src/data/tasks.ts'))
    const task = m.tasks.find(t => t.id === 4)
    const st = window.__gameStore.getState()
    window.__gameStore.setState({
      activeTasks: [{ ...task, status: 'active' }],
      fleet: { ...st.fleet, currentPortId: 1, cargo: [{ goodId: 5, quantity: 6 }] },
    })
    window.__mapStore.getState().openLogbook('task')
    return task.id
  })
  await sleep(500)
  check(!(await page.$(`[data-testid="task-deliver-${s}"]`)), '在别的港：不出现「交付领赏」')
  check(await page.evaluate(() => document.body.innerText.includes('到港')), '而是写清"到港再交付"')
}
await page.screenshot({ path: `${SHOTS}/logbook-screen-task.png` })

/* ───────── 可接的委托卡：要自带的货，和它的价 ───────── */
console.log('=== 可接的委托卡：要自带的货 + 它的价 ===')
/*
 * 【为什么量这个数】2026-12-07 把赏金按「这批货自己运到目的港能卖多少」重定之后，
 * 站在港口那一刻的决策就变成："买这批货再交差，比我自己拉去卖划算吗"。
 * 卡上只有赏金、没有货与货价，这个比较就做不成 —— 玩家得自己开贸易页数一遍。
 * 判据不看文案好不好看，落四个数：
 *   ① data-quote = 贸易面板同一个货的单价 × 还差件数（同一个 selectBuyPrice、同一个库存键）；
 *   ② 屏幕上那串数 = data-quote（一个数不许有两个来源）；
 *   ③ 舱里已有一部分时按「还差几件」报价，不是整批；
 *   ④ 本港库存 0 → 不报价，写「此港暂缺」（买不到的东西没有价）。
 */
await page.evaluate(() => {
  const s = window.__gameStore.getState()
  window.__gameStore.setState({
    activeTasks: [], completedTasks: [],
    marketStock: {},
    fleet: { ...s.fleet, currentPortId: 21, isSailing: false, day: 120, cargo: [] },
  })
  window.__mapStore.getState().openLogbook('task')
})
await sleep(600)
{
  const r = await page.evaluate(async () => {
    const el = document.querySelector('[data-testid="task-need-10"]')
    return {
      price: window.__prices.buy(window.__gameStore.getState(), 21, 10),
      need: +(el?.dataset.need ?? -1),
      have: +(el?.dataset.have ?? -1),
      quote: el?.dataset.quote ?? '',
      text: el?.textContent?.trim() ?? '',
    }
  })
  check(r.need === 8 && r.have === 0, `广州的生丝委托写清要 8 件、舱里 0 件（实测 ${r.need}/${r.have}）`)
  check(Number(r.quote) === r.price * 8,
    `卡上的货价 = 单价 ${r.price} × 8 = ${r.price * 8}（卡上 ${r.quote}）`)
  check(r.text.includes(String(r.price * 8)), `屏幕上那串数就是 ${r.price * 8}（原文「${r.text}」）`)
}
await page.evaluate(() => {
  const s = window.__gameStore.getState()
  window.__gameStore.setState({ fleet: { ...s.fleet, cargo: [{ goodId: 10, quantity: 3, fromPortId: 21 }] } })
})
await sleep(400)
{
  const r = await page.evaluate(async () => {
    const el = document.querySelector('[data-testid="task-need-10"]')
    return {
      price: window.__prices.buy(window.__gameStore.getState(), 21, 10),
      have: +(el?.dataset.have ?? -1),
      quote: el?.dataset.quote ?? '',
      text: el?.textContent?.trim() ?? '',
    }
  })
  check(r.have === 3, `舱里 3 件时「现有」跟着变（实测 ${r.have}）`)
  check(Number(r.quote) === r.price * 5, `报价只算还差的 5 件 = ${r.price * 5}（卡上 ${r.quote}）`)
  check(r.text.includes('补 5 件'), `写清"补 5 件"，不是整批（原文「${r.text}」）`)
}
await page.evaluate(() => {
  const s = window.__gameStore.getState()
  window.__gameStore.setState({ fleet: { ...s.fleet, cargo: [] }, marketStock: { '21:10': 0 } })
})
await sleep(400)
{
  const r = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="task-need-10"]')
    return { quote: el?.dataset.quote ?? '', text: el?.textContent?.trim() ?? '' }
  })
  check(r.quote === '', '本港库存 0：不给价（买不到的东西没有价）')
  check(r.text.includes('暂缺'), `而是写「此港暂缺」（原文「${r.text}」）`)
}
// 这一段改过全局状态，后面几页要干净
await page.evaluate(() => {
  const s = window.__gameStore.getState()
  window.__gameStore.setState({ marketStock: {}, fleet: { ...s.fleet, cargo: [] } })
})
await sleep(200)

/* ───────── 可接的委托卡：这一趟多远、要几天 ───────── */
console.log('=== 可接的委托卡：目的地 + 航程 + 天数 ===')
/*
 * 【为什么要立这条】赏金 900 金去满剌加是 12 天，赏金 900 金去澳门是 27 天 ——
 * 旧卡上这两张**长得一模一样**：标题、说明、赏金、接下。
 * 而玩家此刻唯一的决策就是"值不值得为它跑一趟"，卡上没有一个数字能回答。
 *
 * 【判据落在"两个地方同一个数"上】卡上的里程与天数必须与出航计划面板逐字相等，
 * 因为两处都走 utils/voyage 的 routeFacts + voyageDays（全项目唯一算法）。
 * 各算一遍的后果第 33 轮已经踩过：掮客卡写 13 天、面板写 28 天。
 * 所以这里不看卡上有没有字，而是把卡上的数与面板上的数**并排比**。
 */
{
  const card = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="task-leg-23"]')
    return {
      nm: el?.dataset.nm ?? '',
      days: el?.dataset.days ?? '',
      text: el?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    }
  })
  check(Number(card.nm) > 0 && Number(card.days) > 0,
    `卡上报出航程与天数（${card.nm} 海里 / 约 ${card.days} 天）`)
  check(card.text.includes('目的地 马六甲'),
    `卡上写明目的地（原文「${card.text}」）`)
  /*
   * 这一条守的是 JSX 的空白陷阱，不是排版洁癖：`目的地 {名字}` 与后面那个 `{leg && …}`
   * 之间只有换行与缩进，JSX 会把跨表达式边界的空白**整段 trim**。
   * 实测第一版渲染出来是「目的地 马六甲· 1691 海里」—— 名字和数字粘在一起。
   * 空一格读起来才是两段话，且这条能反向变红（把模板字符串换回 `· {n} 海里` 就红）。
   */
  check(/马六甲\s+\d/.test(card.text),
    `港口名与数字之间有分隔（原文「${card.text}」）`)
  /* 320 宽下这一行会折成两行：第二行不许以分隔点开头（「· 1691」看着像断了半句） */
  check(!/·\s*1691/.test(card.text.replace(/马六甲\s+/, '')),
    '数字前面没有多余的「·」（折行后第二行从数字起头）')
  check(card.text.includes(`${card.nm} 海里`) && card.text.includes(`${card.days} 天`),
    '屏幕上那串数就是 data 里那两个（一个数不许有两个来源）')

  /*
   * 第三处：港口面板「可接任务」。
   *
   * 【为什么要第三处】册子是"翻资料"的地方，港口面板才是**真正接单**的地方。
   * 那张卡原来只有「送一船生丝去满剌加 · 接受 · 奖励 900 金 +14声望 · 马六甲」——
   * 里程、天数、要自带的货全在另一页。同一个决定被拆成两半，玩家得自己在脑子里拼。
   * 现在两个面板都走 `hooks/useTaskLeg` 与 `selectBuyPrice`（同一份口径、同一个价函数）。
   *
   * 判据同样落"并排比"，不看有没有字：港口卡上的 data 必须与册子卡**逐字相等**。
   * 各算一遍的后果第 33 轮已踩过（卡写 13 天、面板写 28 天）。
   */
  await page.evaluate(() => window.__mapStore.getState().closeRecords())
  await sleep(400)
  await page.evaluate(() => window.__gameStore.setState({ activePanel: 'port' }))
  const portShown = await page.waitForFunction(
    () => !!document.querySelector('[data-testid="port-task-23"]'),
    { timeout: 12000, polling: 100 },
  ).then(() => true).catch(() => false)
  check(portShown, '港口面板的任务卡出现了（否则下面两条没有对照）')
  const portCard = await page.evaluate(() => {
    const cardEl = document.querySelector('[data-testid="port-task-23"]')
    const leg = cardEl?.querySelector('[data-testid="task-leg-23"]')
    const need = cardEl?.querySelector('[data-testid="task-need-10"]')
    return {
      nm: leg?.dataset.nm ?? '',
      days: leg?.dataset.days ?? '',
      need: need?.dataset.need ?? '',
      quote: need?.dataset.quote ?? '',
      /*
       * 货价必须与贸易面板同一个函数：册子那份已经这样判过，港口面板这份**另判一次** ——
       * 两处各自 import selectBuyPrice，哪天有人在这里换成「均价」或者忘乘件数，
       * 只有这条会红。
       */
      price: window.__prices.buy(window.__gameStore.getState(), 21, 10),
      card: (cardEl?.textContent ?? '').replace(/\s+/g, ' ').trim(),
    }
  })
  check(portCard.nm === card.nm && portCard.days === card.days,
    `港口面板与册子同一个里程/天数（港口 ${portCard.nm} 海里/${portCard.days} 天 · 册子 ${card.nm}/${card.days}）`)
  check(portCard.need === '8' && Number(portCard.quote) === portCard.price * 8,
    `港口面板的货价 = 单价 ${portCard.price} × 8 = ${portCard.price * 8}（卡上 ${portCard.quote}，原文「${portCard.card}」）`)

  /*
   * 接单本身也要有回执。
   *
   * 21 个港里 **20 个只有一条可接委托**（只有 6 号港有 3 条）。于是「接受」最常见的形态
   * 不是"少一张卡"，而是**整个「可接任务」小节消失**：标题、目的地、奖励一起没了，
   * 面板当场缩 150px。玩家看到的是一次删除，不是一次成功 —— 接下来他手里只有
   * 航海志那一页能证明自己接过单。
   *
   * 判据三条：① 真的进了 activeTasks；② 小节还在（换成一枚回执）而不是整块消失；
   * ③ 回执里的里程/天数与刚才那张卡**逐字相等**（同一个 useTaskLeg，不是另算一遍）。
   */
  const accepted = await page.evaluate(() => {
    const b = document.querySelector('[data-testid="port-task-23"] button')
    if (!b) return false
    b.click()
    return true
  })
  await sleep(700)
  const receipt = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="port-task-accepted"]')
    const leg = el?.querySelector('[data-testid="task-leg-23"]')
    return {
      exists: !!el,
      text: (el?.textContent ?? '').replace(/\s+/g, ' ').trim(),
      nm: leg?.dataset.nm ?? '',
      days: leg?.dataset.days ?? '',
      heading: [...document.querySelectorAll('[data-testid="port-panel"] h4')]
        .some(h => /可接任务/.test(h.textContent || '')),
      active: window.__gameStore.getState().activeTasks.map(t => t.id),
    }
  })
  check(accepted && receipt.active.includes(23),
    `点「接受」真的接下了（activeTasks = ${receipt.active.join(',') || '空'}）`)
  check(receipt.exists && receipt.heading,
    `接单后「可接任务」变成回执，不是整节消失（原文「${receipt.text}」）`)
  check(receipt.nm === card.nm && receipt.days === card.days,
    `回执里还是同一组数（回执 ${receipt.nm} 海里/${receipt.days} 天 · 卡 ${card.nm}/${card.days}）`)

  await page.evaluate(() => window.__gameStore.setState({ activePanel: null }))
  await sleep(300)
  await page.evaluate(() => window.__mapStore.getState().openLogbook('task'))
  await sleep(400)

  // 关册子 → 真的打开出航计划到同一个港 → 读面板上的两个数
  await page.evaluate(() => window.__mapStore.getState().closeRecords())
  await sleep(400)
  await page.evaluate(async () => {
    const { ports } = await import('/Age-of-Discovery/src/data/ports.ts')
    const p = ports.find(x => x.id === 12)
    window.__gameStore.getState().sailToWaypoint({ portId: 12, latitude: p.latitude, longitude: p.longitude })
  })
  const shown = await page.waitForFunction(
    () => !!document.querySelector('[data-testid="voyage-route-distance"]'),
    { timeout: 12000, polling: 100 },
  ).then(() => true).catch(() => false)
  check(shown, '出航计划面板打开了（否则下一条没有对照）')
  const plan = await page.evaluate(() => {
    const dist = (document.querySelector('[data-testid="voyage-route-distance"]')?.textContent || '').replace(/\s+/g, ' ')
    const vd = (document.querySelector('[data-testid="voyage-verdict-text"]')?.textContent || '').replace(/\s+/g, ' ')
    const nm = dist.match(/(\d+) 海里/)
    // 结论句两种形态：够「补给充足 · 约 N 天可达」／不够「按部就班只够 N 天，这趟要 N 天」
    const dy = vd.match(/约 (\d+) 天/) || vd.match(/这趟要 (\d+) 天/)
    return { nm: nm ? Number(nm[1]) : null, dy: dy ? Number(dy[1]) : null, verdict: vd.trim() }
  })
  check(plan.nm === Number(card.nm), `卡与面板同一个里程（卡 ${card.nm} / 面板 ${plan.nm}）`)
  check(plan.dy === Number(card.days), `卡与面板同一个天数（卡 ${card.days} / 面板 ${plan.dy}）—— 结论句「${plan.verdict}」`)
  await page.evaluate(() => window.__gameStore.getState().cancelVoyage())
  await sleep(300)
  await page.evaluate(() => window.__mapStore.getState().openLogbook('task'))
  await sleep(500)
}

/*
 * ───── 「手上这单」：接单之后还差多远 ─────
 *
 * 接单之后册子原来只写「目的地：马六甲」。玩家跑到一半想看"还差几天、补给够不够撑到"，
 * 得自己开一遍出航计划。现在与可接的卡共用同一行（同一个 routeFacts + voyageDays）。
 * 两个判据：在**别的港**报真值；到了目的港**不报** ——
 * 同港到同港会算出「0 海里 / 约 1 天」，那个"1 天"是取整下限，会让人以为还要再走一天。
 */
console.log('=== 手上这单：还差多远 ===')
{
  await page.evaluate(async () => {
    const { tasks } = await import('/Age-of-Discovery/src/data/tasks.ts')
    const t23 = tasks.find(t => t.id === 23)
    const s = window.__gameStore.getState()
    // 澳门（18）不是接单港（广州 21）也不是目的地（马六甲 12）—— 正是"跑到半路"那一档。
    // 注意 id：9 是**埃尔米纳**（西非），不是澳门 —— 写错成 9 时这里报出 8443 海里 / 32 天，
    // 那是埃尔米纳绕好望角到马六甲的真值，判据照样绿，但注释在撒谎。
    window.__gameStore.setState({
      activeTasks: [{ ...t23, status: 'active' }],
      fleet: { ...s.fleet, currentPortId: 18, isSailing: false },
    })
  })
  await sleep(700)
  {
    const r = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="task-leg-23"]')
      return {
        nm: el?.dataset.nm ?? '',
        days: el?.dataset.days ?? '',
        text: el?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      }
    })
    check(Number(r.nm) > 0 && Number(r.days) > 0,
      `在别港：报出到目的地的航程与天数（澳门→马六甲 ${r.nm} 海里 / 约 ${r.days} 天）`)
    check(r.text.includes('马六甲'), `并写明目的地（原文「${r.text}」）`)
  }
  await page.evaluate(() => {
    const s = window.__gameStore.getState()
    window.__gameStore.setState({ fleet: { ...s.fleet, currentPortId: 12, isSailing: false } })
  })
  await sleep(600)
  {
    const r = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="task-leg-23"]')
      return {
        exists: !!el,
        nm: el?.dataset.nm ?? '',
        text: el?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      }
    })
    check(r.exists, '到了目的港：这一行还在（少的是数字，不是整行）')
    check(r.nm === '' && !/海里/.test(r.text) && !/\d+\s*天/.test(r.text),
      `到了目的港：不报「0 海里 / 约 1 天」（原文「${r.text}」）`)
  }
  // 这一段改了 activeTasks，后面几页要干净
  await page.evaluate(() => {
    const s = window.__gameStore.getState()
    window.__gameStore.setState({ activeTasks: [], fleet: { ...s.fleet, currentPortId: 21 } })
  })
  await sleep(400)
}

/*
 * ───── 海陆掩码没到位时，卡上一个数都不许报 ─────
 *
 * 【为什么非守不可】掩码是异步加载的，它到位之前 `getRouteGeometry` 退化成大圆直线：
 * 广州 → 满剌加 会直接横穿中南半岛腹地，报出来的里程比绕海路的真值小一截。
 * 玩家照着它备粮，到海上才发现要多走几天 —— 这正是掮客卡当年的 bug（2157 vs 2903）。
 * 现在三处同一条规则：几何没就绪，宁可只剩「目的地 满剌加」。
 *
 * 【为什么掐请求而不是 sleep 赌一发】这个窗口只有一两秒，缓存命中时根本不出现。
 * 把 sea-mask.bin 掐掉，这一档就是确定性可复现的。
 * 只掐掩码，不掐 land.geojson —— 那是地图渲染要的，掐了整页报错、册子都打不开。
 */
{
  /* 两次 reload 之后都要回到同一个局面（广州 / 第 120 天 / 册子任务页） */
  const resetToGuangzhou = async () => {
    await page.evaluate(() => {
      window.__gameStore.setState({
        gamePhase: 'playing', tutorialStep: -1, showHelp: false,
        dialogueSeen: ['opening_pilot'], activePanel: null,
        activeTasks: [], completedTasks: [], marketStock: {},
      })
      const s = window.__gameStore.getState()
      window.__gameStore.setState({
        fleet: { ...s.fleet, currentPortId: 21, isSailing: false, day: 120, cargo: [] },
      })
      window.__mapStore.getState().openLogbook('task')
    })
    await sleep(900)
  }
  const blockMask = (req) => {
    if (/sea-mask\.bin/.test(req.url())) req.abort().catch(() => {})
    else req.continue().catch(() => {})
  }
  await page.setRequestInterception(true)
  page.on('request', blockMask)
  await page.reload({ waitUntil: 'networkidle2', timeout: 60000 })
  await page.waitForFunction(() => !!window.__gameStore && !!window.__mapStore, { timeout: 30000 })
  await resetToGuangzhou()
  {
    const r = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="task-leg-23"]')
      return {
        exists: !!el,
        nm: el?.dataset.nm ?? '',
        days: el?.dataset.days ?? '',
        text: el?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
        ready: window.__mapStore.getState().landDataReady,
      }
    })
    check(r.exists, '掩码没到位：卡的这一行还在（少的是数字，不是整行）')
    check(r.ready === false, `掩码确实没到位（landDataReady=${r.ready}）—— 否则下面两条没有区分力`)
    check(r.nm === '' && r.days === '', `掩码没到位：不报里程与天数（data 全空）`)
    check(!/海里/.test(r.text) && !/\d+\s*天/.test(r.text),
      `掩码没到位：屏幕上也没有那个数（原文「${r.text}」）`)
  }
  // 恢复：不拦了，reload 回正常页面，后面的段落还要用
  page.off('request', blockMask)
  await page.setRequestInterception(false)
  await page.reload({ waitUntil: 'networkidle2', timeout: 60000 })
  await page.waitForFunction(() => !!window.__gameStore && !!window.__mapStore, { timeout: 30000 })
  await resetToGuangzhou()
}

/* ───────────────── 每页都有内容（不是空壳） ───────────────── */
console.log('=== 五个页签都有内容 ===')
/*
 * 每页的"这不是空壳"标记。
 * 船长页原来写的是「你的座次」，2026-11-15 改成了整张座次表（你 + 三位对手、
 * 三项各自算名次），那一块标题就叫「座次」—— 断言跟着改，别留一条永远红的。
 */
for (const [tab, marker] of [['task', '眼下能接'], ['journal', '记事'], ['atlas', '已点亮'], ['achievement', '已得'], ['rival', '座次']]) {
  await page.evaluate((t) => window.__mapStore.getState().setLogTab(t), tab)
  await sleep(350)
  const n = await page.evaluate(() => (document.querySelector('[data-testid^="logbook-page-"]')?.textContent || '').replace(/\s+/g, '').length)
  check(n > 20, `${tab} 页有内容（${n} 字）`)
  check(await page.evaluate((m) => document.body.innerText.includes(m), marker), `${tab} 页出现「${marker}」`)
  /* 第七批 D 组：任务/日志/图鉴/船长四页的页头静物（成就页没有，仍是三张段头图） */
  if (tab !== 'achievement') {
    const plate = await page.evaluate((t) => {
      const el = document.querySelector(`[data-testid="logbook-plate-${t}"]`)
      if (!el) return null
      const r = el.getBoundingClientRect()
      return {
        src: el.getAttribute('src') || '',
        nw: el.naturalWidth, nh: el.naturalHeight,
        w: Math.round(r.width), h: Math.round(r.height),
      }
    }, tab)
    check(!!plate && plate.src.endsWith(`/assets/logbook/${tab}.webp`),
      `${tab} 页头静物指向 assets/logbook/${tab}.webp（实际 ${plate?.src || '缺'}）`)
    check(!!plate && plate.nw === 240 && plate.nh === 150,
      `${tab} 页头静物按 240×150 解码（${plate?.nw}×${plate?.nh}）`)
    check(!!plate && Math.abs(plate.w - 96) <= 1 && Math.abs(plate.h - 60) <= 1,
      `${tab} 页头静物桌面显示 96×60（${plate?.w}×${plate?.h}）`)
  } else {
    const none = await page.evaluate(() => !document.querySelector('[data-testid^="logbook-plate-"]'))
    check(none, '成就页不挂页头静物（它用三张段头图）')
  }
}

/*
 * ───────── 图鉴：侧栏徽标与页头必须是同一个数 ─────────
 *
 * 【2026-12-01】侧栏徽标原来只数港口（1/21），点进去页头写「已点亮 1 / 51 格」
 * —— 同一页、并排两个分母。数值口径现在只有一个（utils/atlasProgress），
 * 这条从**屏幕上**把两边读出来对比，而不是读源码里的公式。
 */
{
  await page.evaluate(() => window.__mapStore.getState().setLogTab('atlas'))
  await sleep(400)
  const pair = await page.evaluate(() => {
    const page1 = document.querySelector('[data-testid^="logbook-page-"]')
    const head = page1?.textContent?.match(/(\d+)\s*\/\s*(\d+)\s*格/)
    const tabBtn = [...document.querySelectorAll('[data-testid^="logbook-tab-"]')]
      .find(b => /图鉴/.test(b.textContent || ''))
    const badge = (tabBtn?.textContent || '').match(/(\d+)\s*\/\s*(\d+)/)
    return {
      head: head ? `${head[1]}/${head[2]}` : null,
      badge: badge ? `${badge[1]}/${badge[2]}` : null,
    }
  })
  check(!!pair.head && !!pair.badge && pair.head === pair.badge,
    `图鉴徽标与页头同一个数（徽标 ${pair.badge ?? '无'} / 页头 ${pair.head ?? '无'}）`)
}

/*
 * 关闭按钮：先清掉可能还在的**剧情对白**与横幅。
 * 对白层是 fixed inset-0 + 半黑遮罩（它会压住页头，这是对的：那一刻正在演台词），
 * 判"按钮可点"之前必须把场景收拾干净，否则测的是"被台词盖住"而不是按钮本身。
 */
await page.evaluate(() => {
  const d = window.__dialogueStore
  for (let i = 0; i < 8 && d?.getState?.().scriptId; i++) d.getState().skip()
})
await sleep(400)
await page.evaluate(() => {
  const s = window.__mapStore.getState()
  window.__mapStore.getState().setViewMode('chart')
  window.__gameStore.setState({ activeTasks: [] })
  s.openLogbook('atlas')
})
await sleep(500)
{
  const hit = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="logbook-close"]')
    if (!el) return null
    const r = el.getBoundingClientRect()
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    const chain = []
    for (let n = top, k = 0; n && k < 5; n = n.parentElement, k++) {
      chain.push(`${n.tagName}.${(n.getAttribute('class') || '').slice(0, 34)}`)
    }
    return { self: top === el || el.contains(top), tid: top?.getAttribute?.('data-testid') ?? top?.tagName, chain }
  })
  check(hit?.self === true, `「回海图」按钮没被压住（命中 ${hit?.tid}）${hit?.self ? '' : ' ← ' + (hit?.chain || []).join(' < ')}`)
}
await page.click('[data-testid="logbook-close"]')
await sleep(450)
check(!(await state(page)).records, '右上「回海图」按钮能合上册子')
check((await state(page)).view === 'chart', '合上后回到原来的空间（这里是海图）')

await page.close()

/* ───────────────────── 移动端 390×844 ───────────────────── */
console.log('=== 移动端 ===')
const m = await browser.newPage()
await m.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
await boot(m)
await m.evaluate(() => window.__mapStore.getState().openLogbook('task'))
await sleep(700)
{
  const nav = await m.evaluate(() => {
    const tabs = [...document.querySelectorAll('[role=tab]')]
    const nav = tabs[0]?.closest('nav')
    const r = nav?.getBoundingClientRect()
    return {
      count: tabs.length,
      // 2026-11-17 起移动端是 grid-cols-5 等分（不再是 flex + 横滚）
      grid: nav ? getComputedStyle(nav).display === 'grid' : false,
      cols: nav ? getComputedStyle(nav).gridTemplateColumns.split(' ').length : 0,
      width: r ? Math.round(r.width) : 0,
      overflow: nav ? nav.scrollWidth > nav.clientWidth + 1 : false,
      // 每个页签的右边界都必须在视口内
      rects: tabs.map(t => {
        const b = t.getBoundingClientRect()
        return { label: (t.textContent || '').trim().slice(0, 4), right: Math.round(b.right), w: Math.round(b.width) }
      }),
    }
  })
  check(nav.count === 5, '移动端五个页签都在')
  check(nav.grid && nav.cols === 5, `五等分（display=${nav.grid ? 'grid' : '?'} / ${nav.cols} 列）`)
  check(nav.width >= 380, `页签栏铺满屏宽（${nav.width}px）`)
  /*
   * 【这条断言在 2026-11-17 反过来了】
   * 原来守的是"放不下时可横滚"。实测横滚的代价是：
   * 五个页签总宽 577 > 视口 390，「成就 0/17」被切一半、「船长」rect.x=487
   * 整个在屏幕外，而横滚没有任何视觉提示 —— 手机上玩家不知道还有第五页。
   * 改成五等分之后要守的是**不溢出**：每个页签的右边界都在视口内。
   */
  check(!nav.overflow, `不横向溢出（scrollWidth=clientWidth）`)
  const outside = nav.rects.filter(r => r.right > 390 + 1)
  check(outside.length === 0,
    `五个页签全部在视口内（越界：${outside.map(o => o.label).join(',') || '无'}）`)
}
{
  const body = await m.evaluate(() => {
    const el = document.querySelector('[data-testid^="logbook-page-"]')
    return el ? Math.round(el.getBoundingClientRect().width) : 0
  })
  check(body >= 300, `正文有可用宽度（${body}px）`)
}

/*
 * 320：价码让位给标题。
 * 这一行在 320 只有 256px 内宽。实测把价码强制显示时，21 行里只有一行截字
 * ——「东印度的账本」，标题框只剩 65px（要 78）。所以门槛卡在 360，
 * 320 上价码整组隐藏。**这条退让必须有判据**：它是这一屏唯一"少给"的地方，
 * 哪天有人顺手把 hidden 删掉，用户看到的会是截断的标题而不是报错。
 */
await m.setViewport({ width: 320, height: 640, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
await m.evaluate(() => window.__mapStore.getState().openLogbook('task'))
await sleep(600)
{
  const r = await m.evaluate(() => {
    const rows = [...document.querySelectorAll('[data-bucket]')]
    const titleOf = x => x.querySelector('h3')?.textContent?.trim() || ''
    return {
      n: rows.length,
      shown: rows.filter(x => {
        const p = x.querySelector('[data-testid^="task-pay-"]')
        return p && getComputedStyle(p).display !== 'none'
      }).length,
      clipped: rows.filter(x => {
        const h = x.querySelector('h3')
        return h && h.scrollWidth - h.clientWidth > 1
      }).map(titleOf),
      /* 只看册子内部：主屏的海图在 320 上本来就有一堆隐藏的溢出，
         量全文档会把这个数变成噪声（实测 90 个，与任务页无关） */
      over: [...(document.querySelector('[role="dialog"]') ?? document.body).querySelectorAll('*')]
        .filter(e => e.scrollWidth - e.clientWidth > 2).length,
    }
  })
  check(r.n === 21, `320：锁定清单 21 行（实际 ${r.n}）`)
  check(r.shown === 0, `320：价码整组让位（显示 ${r.shown} 个）`)
  check(r.clipped.length === 0, `320：标题一行不截（截字：${r.clipped.join('、') || '无'}）`)
  check(r.over === 0, `320：没有横向溢出元素（${r.over}）`)
}
await m.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
await sleep(300)
check(!!(await m.$('[data-testid="logbook-close"]')), '移动端关闭按钮在')
await m.click('[data-testid="logbook-close"]')
await sleep(400)
check(!(await m.evaluate(() => window.__mapStore.getState().recordsOpen)), '移动端点关闭能合上')
check(await m.evaluate(() => !!document.querySelector('[data-testid="mobile-tab-bar"]')), '合上后底栏回来')
await m.screenshot({ path: `${SHOTS}/logbook-screen-mobile.png` })

/* 移动端：底栏「任务」进册子（真鼠标） */
{
  /* 上一步「点关闭能合上」之后，被让掉的彩蛋可能补弹，遮罩会吃掉这次点击 */
  await clearDialogue(m)
  const box = await m.evaluate(() => {
    const b = [...document.querySelectorAll('[data-testid="mobile-tab-bar"] button')]
      .find(e => e.getAttribute('aria-label') === '任务')
    if (!b) return null
    const r = b.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  })
  if (box) {
    await m.touchscreen.tap(box.x, box.y)
    await sleep(600)
    const s = await m.evaluate(() => ({
      records: window.__mapStore.getState().recordsOpen,
      tab: window.__mapStore.getState().logTab,
    }))
    check(s.records && s.tab === 'task', '移动端底栏「任务」→ 航海志任务页')
  } else {
    check(false, '移动端底栏有「任务」入口')
  }
}

/* ── 航行中打开册子：脚注必须交代"海面暂停" ── */
/*
 * SailingController 的 uiOpen 含 recordsOpen —— 翻册子时主循环是停的。
 * 四块操作面板的脚注一直挂着「⏸ 海面暂停」，册子这一条原来没有：
 * 同一件事两处说法，玩家边翻边以为天数还在涨。
 */
{
  await m.evaluate(() => {
    const s = window.__gameStore.getState()
    window.__gameStore.setState({ fleet: { ...s.fleet, isSailing: true, currentPortId: null } })
  })
  await sleep(400)
  const badge = await m.evaluate(() => {
    /* 按 title 找那一枚小签：/海面暂停/ 会先命中它的父级（整条脚注左半，241px 宽） */
    const b = document.querySelector('[title="打开册子时主循环暂停"]')
    if (!b) return null
    const r = b.getBoundingClientRect()
    return { w: Math.round(r.width), h: Math.round(r.height), title: b.getAttribute('title') }
  })
  check(!!badge, '航行中翻册子：脚注挂出「⏸ 海面暂停」')
  check(!!badge && badge.w > 40 && badge.w < 140, `暂停徽标是一枚小签（${badge?.w}×${badge?.h}），不是整条脚注`)
  check(!!badge && /暂停/.test(badge.title || ''), '徽标有 title 说明（主循环暂停）')

  await m.evaluate(() => {
    const s = window.__gameStore.getState()
    window.__gameStore.setState({ fleet: { ...s.fleet, isSailing: false, currentPortId: 1 } })
  })
  await sleep(400)
  check(await m.evaluate(() => ![...document.querySelectorAll('span')].some(x => /海面暂停/.test(x.textContent || ''))),
    '靠港（未航行）时徽标消失')
}

check(pageErrors.length === 0, `桌面页没有未捕获异常（${pageErrors.slice(0, 2).join(' / ') || '无'}）`)
await m.close()
await browser.close()

console.log(`\n航海志整屏 e2e：${pass} 通过 / ${fails.length} 失败`)
if (fails.length) {
  for (const f of fails) console.log('   ✗', f)
  process.exitCode = 1
}
