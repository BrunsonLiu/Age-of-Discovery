// 阵营特权：舰队面板上写的档位、点数、百分比，必须与代码里实际生效的一致
//
// 跑法：先起 dev server，再 `node test/e2e/faction-perks.mjs`
//
// 【为什么要这一套】
// `factions.ts` 里每个阵营写着三档特权，`nextPerk()` 这个 helper 也早就写好了，
// 但界面从来没调用过它们 —— 玩家看到「友善 (+55)」，不知道友善有什么用。
// 2026-11-14 把已实现的那几条接进面板；同一轮发现另有 8 条是纯设计稿
// （其中 2 条数值与代码不符），已经移进注释、perks 只留真的。
//
// 所以这里守三件事：
//   1. 四个阵营都有小字（至少一条真特权，否则界面上这个阵营等于没有承诺）
//   2. 「再 +X 点」的 X = 下一档阈值 − 当前声望（写死一个数就会红）
//   3. 已达成的档位显示 ✓，且与下一档同时出现时不互相顶掉

let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

import { mkdirSync } from 'node:fs'
const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const SHOTS = process.env.SHOTS_DIR ?? '.workbuddy/shots'
mkdirSync(SHOTS, { recursive: true })

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message))
page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text().slice(0, 140)) })
await page.setViewport({ width: 1440, height: 900 })

let pass = 0, fail = 0
const check = (ok, msg) => {
  if (ok) { pass++; console.log('  ✓', msg) }
  else { fail++; console.log('  ✗ FAIL:', msg) }
}
const until = async (fn, ms = 8000) => {
  try { await page.waitForFunction(fn, { timeout: ms }); return true } catch { return false }
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'networkidle2', timeout: 60000 })
check(await until(() => !!window.__gameStore), 'dev 状态钩子可用')

const openFleet = async (rep) => {
  await page.evaluate((rep) => {
    const s = window.__gameStore.getState()
    window.__gameStore.setState({
      gamePhase: 'playing', tutorialStep: -1, showHelp: false,
      dialogueSeen: ['opening_pilot'], activePanel: null,
      logbook: [], claimedVictories: [], collectedDebris: [],
      factionRep: rep,
      fleet: { ...s.fleet, currentPortId: 21, isSailing: false, day: 10, gold: 800 },
    })
    const d = window.__dialogueStore
    for (let i = 0; i < 8 && d?.getState?.().scriptId; i++) d.getState().skip()
  }, rep)
  await until(() => !document.body.innerText.includes('选择你的船长天赋'), 20000)
  await page.evaluate(() => window.__gameStore.setState({ activePanel: 'fleet' }))
  return until(() => /四方态度/.test(document.body.innerText), 10000)
}

/** 读四个阵营下面那几行小字 */
const readPerks = () => page.evaluate(() => {
  const out = {}
  for (const f of ['crown', 'guild', 'scholars', 'brethren']) {
    const own = document.querySelector(`[data-testid="faction-owned-${f}"]`)
    const next = document.querySelector(`[data-testid="faction-next-${f}"]`)
    out[f] = {
      owned: own ? own.textContent.replace(/\s+/g, ' ').trim() : null,
      next: next ? next.textContent.replace(/\s+/g, ' ').trim() : null,
    }
  }
  return out
})

const IDS = ['crown', 'guild', 'scholars', 'brethren']

console.log('\n【1】声望全 0：每个阵营都该写着"还差多少"')
check(await openFleet({ crown: 0, guild: 0, scholars: 0, brethren: 0 }), '舰队面板打开')
const zero = await readPerks()
for (const f of IDS) {
  check(!!zero[f]?.next, `${f} 显示下一档（${zero[f]?.next ?? '没有'}）`)
  check(!zero[f]?.owned, `${f} 声望 0 时没有"已生效"标记`)
}

/*
 * 四派不能贴成一段。2026-12-04 实测：原来是 `space-y-1` + `pt-1` = 8px，
 * 每派"名字 + ✓已生效 + 再 +N 点"三行，四派一共 11 行 12px 小字挤在 150px 里，
 * 1440 截图读成一堵墙 —— 分不清哪行属于哪一派。
 * 现在 `space-y-2` + `pt-2`（席间 16px），且「下一档条件」改用淡墨，
 * 让派系名（金）与条件（灰）分层。
 */
const sep = await page.evaluate(() => {
  const ids = ['crown', 'guild', 'scholars', 'brethren']
  const boxes = ids.map(id => document.querySelector(`[data-testid="faction-next-${id}"]`)?.parentElement?.getBoundingClientRect() ?? null)
  /*
   * 【旧的量法在 2×2 之后读出 -39，是"同行两格"被当成"上下邻"】
   * 原来四派单列上下排，`boxes[i+1].top - boxes[i].bottom` 就是席间。
   * 1440（≥1024）改 2×2 之后，boxes[1] 与 boxes[0] 在同一行、top 相同，
   * 这个差值是 **-高度**（实测 -39），判据恒红 —— 而屏幕上四派明明分得开。
   * 现在按几何关系找真正的相邻对：top 相同（±4px）的归一行，
   * 行内量左右间距、行间量上下间距，两种都要 ≥8。
   */
  const rows = []
  for (const b of boxes) {
    if (!b) continue
    const r = rows.find(x => Math.abs(x.top - b.top) < 4)
    if (r) r.items.push(b)
    else rows.push({ top: b.top, items: [b] })
  }
  rows.sort((a, b) => a.top - b.top)
  const gaps = []
  rows.forEach((r, i) => {
    const items = [...r.items].sort((a, b) => a.left - b.left)
    for (let k = 1; k < items.length; k++) gaps.push(Math.round(items[k].left - items[k - 1].right))
    if (i > 0) {
      const prevBottom = Math.max(...rows[i - 1].items.map(x => x.bottom))
      gaps.push(Math.round(r.top - prevBottom))
    }
  })
  const layout = rows.map(r => r.items.length).join('+')
  const next = document.querySelector('[data-testid="faction-next-crown"]')
  const name = next?.parentElement?.querySelector('span')
  return {
    gaps,
    layout,
    nextColor: next ? getComputedStyle(next).color : null,
    nameColor: name ? getComputedStyle(name).color : null,
  }
})
check(sep.gaps.length >= 3 && sep.gaps.every(g => g !== null && g >= 8),
  `四派之间留出间距、不贴成一段（布局 ${sep.layout}，间距 ${sep.gaps.join(' / ')}px ≥ 8）`)
check(sep.nextColor === 'rgba(244, 228, 193, 0.6)',
  `「再 +N 点」用淡墨、不与派系名争亮度（${sep.nextColor}）`)
check(sep.nameColor !== sep.nextColor,
  `派系名与条件的颜色不同（名 ${sep.nameColor} / 条件 ${sep.nextColor}）`)
// 阈值从数据里算（写死就会像上一轮那样过期：王室加了 30 档之后，"
// "声望 0 时下一档就是 30，不再是 90）
const perkData = await page.evaluate(async () => {
  const f = await import('/Age-of-Discovery/src/data/factions.ts').catch(() => import('/src/data/factions.ts'))
  return Object.fromEntries(f.FACTIONS.map(x => [x.id, x.perks.map(pk => pk.at)]))
})
const expectAt = Object.fromEntries(Object.entries(perkData).map(([id, ats]) => [id, ats.length ? Math.min(...ats) : null]))
for (const f of IDS) {
  const m = /再 \+(\d+) 点/.exec(zero[f]?.next ?? '')
  check(!!m && Number(m[1]) === expectAt[f], `${f} 的"再 +X 点"= ${expectAt[f]}（实际 ${m?.[1] ?? '无'}）`)
}

console.log('\n【2】跨档位：已生效的档位与下一档要同时出现')
check(await openFleet({ crown: 95, guild: 55, scholars: 10, brethren: 35 }), '舰队面板打开')
const mid = await readPerks()
check(/✓/.test(mid.crown?.owned ?? '') && !mid.crown?.next,
  `王室 95（最高档）：只有 ✓，没有下一档 —— ${mid.crown?.owned}`)
check(/✓/.test(mid.guild?.owned ?? '') && /再 \+5 点/.test(mid.guild?.next ?? ''),
  `商会 55：已生效 1% 与"再 +5 点"同时显示 —— ${mid.guild?.owned} / ${mid.guild?.next}`)
check(!mid.scholars?.owned && /再 \+20 点/.test(mid.scholars?.next ?? ''),
  `学者 10：只有下一档 —— ${mid.scholars?.next}`)
/*
 * 兄弟会 35：30 档已生效，60 档还没到。
 * 2026-11-15 接了 60/90 档（海盗遭遇率），所以这里**应该有一段"再 +25 点"** ——
 * 原来断言"没有下一档"是因为当时 30 档就是最高档。
 */
check(/✓/.test(mid.brethren?.owned ?? '') && /再 \+25 点/.test(mid.brethren?.next ?? ''),
  `兄弟会 35：已生效 4% 与"再 +25 点 → 海盗遭遇率 -20%"同时显示 —— ${mid.brethren?.owned} / ${mid.brethren?.next}`)
await page.screenshot({ path: `${SHOTS}/faction-perks.png` })

console.log('\n【3】界面上出现的百分比 = 代码里实际生效的折扣')
/*
 * 面板文字里有"1%""3%""4%"，用 store 自己的报价函数量一遍实际折扣。
 * 这里不重复实现公式：拿 selectBuyPrice 在"声望 0"与"声望达标"两种状态下各取一次价，
 * 差价比例就是真折扣。兄弟会那条只在自家港口生效，所以用皇家港（id 2）。
 */
const measure = async (fid, rep, portId, goodId) => {
  await page.evaluate(({ fid, rep, portId }) => {
    const s = window.__gameStore.getState()
    window.__gameStore.setState({
      factionRep: { crown: 0, guild: 0, scholars: 0, brethren: 0, [fid]: rep },
      fleet: { ...s.fleet, currentPortId: portId, isSailing: false },
    })
  }, { fid, rep, portId })
  return page.evaluate(async ({ portId, goodId }) => {
    /* 价格函数从页面钩子取：dev 下 import 这个模块会拿到第二份实例，
       模块体把 window.__gameStore 换成孤儿 store，之后的 setState 全写进空气 */
    const goods = await import('/Age-of-Discovery/src/data/ports.ts')
    const st = window.__gameStore.getState()
    /*
     * 不给 goodId 时挑**该港最贵的那件**。
     * 第一版拿的是"该港第一个商品"，结果兄弟会在皇家港实测 0.0% ——
     * 那件货只有十几金，4% 折扣不到 0.5 金，四舍五入之后价格一模一样。
     * 百分比折扣要在足够大的基数上量，否则量的是取整噪声。
     */
    if (goodId != null) return { goodId, price: window.__prices.buy(st, portId, goodId) }
    let best = null
    for (const pg of goods.portGoods.filter(p => p.portId === portId)) {
      const price = window.__prices.buy(st, portId, pg.goodId)
      if (price == null) continue
      if (!best || price > best.price) best = { goodId: pg.goodId, price }
    }
    return best
  }, { portId, goodId })
}

const ratio = async (fid, rep, portId) => {
  const base = await measure(fid, 0, portId)          // 先定位"最贵的那件"
  if (!base) return null
  const after = await measure(fid, rep, portId, base.goodId)  // 同一件货再看一次
  if (after?.price == null) return null
  return +(1 - after.price / base.price).toFixed(4)
}

const rGuild30 = await ratio('guild', 30, 21)
const rGuild60 = await ratio('guild', 60, 21)
const rCrown90 = await ratio('crown', 90, 21)
const rBrethrenHome = await ratio('brethren', 30, 2)   // 皇家港 = 兄弟会地盘
const rBrethrenOther = await ratio('brethren', 30, 6)  // 塞维利亚 = 王室地盘

check(rGuild30 != null && Math.abs(rGuild30 - 0.01) < 0.012,
  `商会 30 档实测折扣 ${(rGuild30 * 100).toFixed(1)}%（文案写 1%）`)
check(rGuild60 != null && Math.abs(rGuild60 - 0.03) < 0.012,
  `商会 60 档实测折扣 ${(rGuild60 * 100).toFixed(1)}%（文案写 3%）`)
check(rCrown90 != null && Math.abs(rCrown90 - 0.03) < 0.012,
  `王室 90 档实测折扣 ${(rCrown90 * 100).toFixed(1)}%（文案写 3%）`)
check(rBrethrenHome != null && Math.abs(rBrethrenHome - 0.04) < 0.012,
  `兄弟会 30 档在皇家港实测折扣 ${(rBrethrenHome * 100).toFixed(1)}%（文案写 4%）`)
check(rBrethrenOther != null && rBrethrenOther <= 0.012,
  `兄弟会 30 档在塞维利亚没有折扣（实测 ${(rBrethrenOther * 100).toFixed(1)}%）`)


check(errors.length === 0, `无页面错误（${errors.slice(0, 2).join(' | ') || '0'}）`)

/*
 * ---- 打开「舰队」第一眼要看见船 ----
 * 内容顺序原来是 总览 → 声望 → 四方态度（190px）→ 军官 → 资源 → 船卡，
 * 900 高下内容 849px 而正文区 60vh=540 —— 船卡整段在折叠线以下。
 * 这里量的是"船卡是否落在面板可视区内"，不是查源码顺序。
 */
{
  const shipView = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="fleet-panel"]')
    if (!panel) return null
    // 船卡 = 含「耐久」那条 ResourceBar 的最小容器
    const bars = [...panel.querySelectorAll('*')].filter(el =>
      /耐久/.test(el.textContent || '') && el.children.length && el.textContent.length < 80)
    const card = bars.length ? bars[bars.length - 1].closest('div[class*="rounded"]') : null
    const pr = panel.getBoundingClientRect()
    const cr = card?.getBoundingClientRect()
    // 滚动容器的可视下缘
    const sc = [...panel.querySelectorAll('*')].find(el => {
      const cs = getComputedStyle(el)
      return /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 4
    })
    const sr = sc?.getBoundingClientRect()
    return {
      found: !!card,
      cardTop: cr ? Math.round(cr.top) : null,
      cardBottom: cr ? Math.round(cr.bottom) : null,
      viewBottom: sr ? Math.round(sr.bottom) : Math.round(pr.bottom),
      hasPanel: true,
    }
  })
  check(!!shipView && shipView.hasPanel, '舰队面板有 fleet-panel 锚点')
  check(!!shipView && shipView.found, '找到船卡（含「耐久」那一块）')
  check(!!shipView && shipView.cardTop !== null && shipView.cardTop < shipView.viewBottom,
    `船卡的开头在可视区内（卡顶 ${shipView?.cardTop} < 可视下缘 ${shipView?.viewBottom}）`)
  // 不要求整张卡都在里面（多船时会滚），但"开头可见"是底线
  const factionBelow = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="fleet-panel"]')
    const t = panel?.innerText || ''
    return t.indexOf('耐久') < t.indexOf('四方态度')
  })
  check(factionBelow, '船卡排在「四方态度」之前')
}

console.log(`\n最终结果：${pass} 通过 / ${fail} 失败`)
await browser.close()
process.exit(fail ? 1 : 0)
