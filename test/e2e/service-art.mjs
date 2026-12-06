// 岸上门牌：五块牌子上的图标是不是"能认出来的东西"
//
// 跑法：先起 dev server，再 `node test/e2e/service-art.mjs`
//
// 【这条判据守的是什么】
// 门牌原来全是 14px 的 lucide 线稿（天平、锚、锤子、卷轴、书）—— 清晰、统一，
// 但五块牌子读起来像五个符号，不像"这条街上真开着这五家铺子"。
// 2026-12-06 第一批交付 4 张手绘图（商行=天平与砝码、港务=补给桶、
// 造船厂=船体肋骨+锯斧、酒馆=三角帽+钱袋+绳圈），**航海日志仍用线稿书**；
// 第二批补到了 `logbook.png`（摊开的书 + 羽毛笔 + 蜡烛），五块门牌终于齐了。
//
// 【判据的写法：有图的集合必须正好等于这五块】
// 不是"至少五块"。这条判据上一版写的是"正好四块"，并留了一句
// 「以后补到第五张会直接红，提醒把这条一起改」—— 它真的红了，所以这一版
// 把 ART_KEYS 补成五块、`scripts/service_icons_to_webp.mjs` 的 MAP 同步补上。
// 保留下来的意义是：**再想悄悄加/删一块，它会拦住你**。
// 与 `harbor-backdrop.mjs` 里"伦敦回落"那条同一套写法。
//
// 【测不出来的】画得像不像一杆天平 —— 美观不进判据。能测的是：
// 有没有、是不是真加载了、大小是否一致、重心是否一条线、有没有压到文字。

let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const sleep = ms => new Promise(r => setTimeout(r, ms))

/** 当前有手绘图的五块门牌（第二批补齐了航海日志，见文件头） */
const ART_KEYS = ['trade', 'port', 'shipyard', 'tavern', 'logbook']
const SIZE_DESKTOP = 24
const SIZE_MOBILE = 22
const SIZE_TOL = 1
const TOP_TOL = 1   // 图标相对招牌的顶端偏移必须一致（不是绝对 top：手机 2 列 3 行）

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

/**
 * 采集一块牌子里的标记。`ServiceMark` 给两种图标都留了定位属性，
 * 所以这里不按标签名找 —— 换成 webp 之后 img 才是常态，svg 只剩第五块。
 */
const MARKS = () => {
  const vis = el => {
    const r = el.getBoundingClientRect()
    const cs = getComputedStyle(el)
    return r.width > 0.5 && r.height > 0.5 && cs.display !== 'none' && cs.visibility !== 'hidden'
  }
  return [...document.querySelectorAll('[data-testid^="harbor-service-"]')].map(btn => {
    const el = btn.querySelector('[data-service-art],[data-service-glyph]')
    const label = btn.querySelector('span span')
    if (!el) return { key: btn.dataset.testid.replace('harbor-service-', ''), mark: null }
    const b = el.getBoundingClientRect()
    const bb = btn.getBoundingClientRect()
    const lb = label ? label.getBoundingClientRect() : null
    const isArt = !!el.dataset.serviceArt
    return {
      key: el.dataset.serviceArt || el.dataset.serviceGlyph,
      mark: {
        kind: isArt ? 'art' : 'glyph',
        visible: vis(el),
        w: +b.width.toFixed(1),
        h: +b.height.toFixed(1),
        // 相对招牌的顶端偏移：手机是 2 列 3 行，绝对 top 天然不同（实测极差 139.5px）
        top: +(b.top - bb.top).toFixed(1),
        gap: lb ? +(lb.left - b.right).toFixed(1) : null,
        // 404 的 <img> 读成 naturalWidth=0；svg 没有这个概念
        loaded: isArt ? (el.complete && el.naturalWidth > 0) : null,
      },
    }
  })
}

await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'networkidle2', timeout: 60000 })
check(await until(() => !!window.__gameStore), 'dev 状态钩子可用')

const ENTER_HARBOR = async () => {
  await page.evaluate(() => {
    const f = window.__gameStore.getState().fleet
    window.__gameStore.setState({
      gamePhase: 'playing', tutorialStep: -1, showHelp: false,
      dialogueSeen: ['opening_pilot'], activePanel: null, currentEvent: null,
      fleet: { ...f, currentPortId: 6, position: [37.4, -5.98] },
    })
    window.__mapStore.getState().setViewMode?.('harbor')
    window.__mapStore.setState({ viewMode: 'harbor' })
  })
  return until(() => !!document.querySelector('[data-testid^="harbor-service-"]'), 6000)
}

for (const [w, h, expectSize] of [[1440, 900, SIZE_DESKTOP], [390, 844, SIZE_MOBILE]]) {
  await page.setViewport({ width: w, height: h })
  for (let i = 0; i < 3; i++) {
    if (!(await page.evaluate(() => document.body.textContent.includes('Esc 跳过致辞')))) break
    await page.keyboard.press('Escape'); await sleep(250)
  }
  const arrived = await ENTER_HARBOR()
  await sleep(1200)
  check(arrived, `${w}：岸上视图已进入（门牌带在）`)

  const rows = await page.evaluate(MARKS)
  check(rows.length >= 5, `${w}：本港有 ${rows.length} 块门牌（≥5）`)
  check(rows.every(r => r.mark), `${w}：每块门牌都有标记（${rows.filter(r => r.mark).length}/${rows.length}）`)

  const arts = rows.filter(r => r.mark && r.mark.kind === 'art').map(r => r.key).sort()
  check(JSON.stringify(arts) === JSON.stringify([...ART_KEYS].sort()),
    `${w}：有手绘图的正好是这五块（实际 ${arts.join(',') || '无'}）`)

  const notLoaded = rows.filter(r => r.mark && r.mark.kind === 'art' && !r.mark.loaded)
  check(notLoaded.length === 0,
    `${w}：手绘图都真的加载了（naturalWidth>0）${notLoaded.length ? ' → ' + notLoaded.map(r => r.key).join(',') : ''}`)

  const badSize = rows.filter(r => r.mark && (Math.abs(r.mark.w - expectSize) > SIZE_TOL || Math.abs(r.mark.h - expectSize) > SIZE_TOL))
  check(badSize.length === 0,
    `${w}：标记 ${expectSize}px（±${SIZE_TOL}）${badSize.length ? ' → ' + badSize.map(r => `${r.key}:${r.mark.w}×${r.mark.h}`).join(',') : ''}`)

  const tops = rows.filter(r => r.mark).map(r => r.mark.top)
  check(tops.length > 1 && Math.max(...tops) - Math.min(...tops) <= TOP_TOL,
    `${w}：图标在招牌里的位置一致（顶端偏移极差 ${tops.length > 1 ? (Math.max(...tops) - Math.min(...tops)).toFixed(1) : '—'}px）`)

  const badGap = rows.filter(r => r.mark && (r.mark.gap == null || r.mark.gap < 4))
  check(badGap.length === 0,
    `${w}：标记在门牌名左边且留 ≥4px${badGap.length ? ' → ' + badGap.map(r => `${r.key}:${r.mark.gap}`).join(',') : ''}`)

  // 图标不能把门牌撑高到压住说明文字：说明那行的底边不许超出按钮底边
  const overflow = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="harbor-service-"]')]
    .filter(b => {
      const sub = b.querySelector('span span span:last-child')
      if (!sub) return false
      return sub.getBoundingClientRect().bottom > b.getBoundingClientRect().bottom + 1
    }).map(b => b.dataset.testid))
  check(overflow.length === 0, `${w}：说明文字没有溢出招牌（${overflow.length ? overflow.join(',') : '0 块'}）`)
}

check(errors.length === 0, `0 页面错误${errors.length ? ' → ' + errors.slice(0, 2).join(' | ') : ''}`)

console.log(`\n门牌手绘图 e2e：${pass} 通过 / ${fail} 失败`)
await browser.close()
process.exit(fail === 0 ? 0 : 1)
