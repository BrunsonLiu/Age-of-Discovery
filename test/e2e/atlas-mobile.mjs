// 图鉴页在手机上的排版与「点一格之后」的回执。
// 之前 atlas-gallery 只跑 1440 / 1920 / 1024；panel-audit 只量到「文字没被裁」这一层。
// 这里量三件玩家真会遇到的事：
//   ① 格子的副标题（「史迹 · 此季不在」）在 320 两列里会不会被 truncate 成「此季不…」
//      —— 那正好把「在 / 不在」这个事实说反
//   ② 点没拾到的遗物 / 没应验的传说：册子必须留着、回执条贴底出现
//   ③ 回执条不许压住刚点的那一格、也不许被册子底部脚注吃掉
let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const SHOTS = process.env.SHOTS_DIR ?? '.workbuddy/shots'
const sleep = ms => new Promise(r => setTimeout(r, ms))
let pass = 0, fail = 0
const check = (ok, label) => {
  if (ok) { pass++; console.log('  ✓', label) }
  else { fail++; console.log('  ✗ FAIL:', label) }
}

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push(e.message))

const VIEWPORTS = [
  { width: 320, height: 720, name: '320x720', mobile: true },
  { width: 390, height: 844, name: '390x844', mobile: true },
  { width: 844, height: 390, name: '844x390', mobile: true },
]

async function openAtlas(vp) {
  await page.setViewport({
    width: vp.width, height: vp.height,
    isMobile: vp.mobile, hasTouch: vp.mobile, deviceScaleFactor: 1,
  })
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 90000 })
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
  await page.reload({ waitUntil: 'networkidle2', timeout: 90000 })
  await page.waitForFunction(() => !!(window.__gameStore && window.__mapStore), { timeout: 30000 })
  await page.evaluate(async () => {
    const { DIALOGUE_SCRIPTS } = await import('/Age-of-Discovery/src/utils/dialogue.ts')
    const s = window.__gameStore.getState()
    window.__gameStore.setState({
      dialogueSeen: DIALOGUE_SCRIPTS.map(x => x.id),
      gamePhase: 'playing', gameMode: 'captain', tutorialStep: -1, nation: 'ming',
      currentEvent: null, activePanel: null, showHelp: false,
      pendingVoyage: null, pendingHelm: null, pendingSegment: null,
      fleet: { ...s.fleet, gold: 500, currentPortId: 1, isSailing: false, day: 40 },
    })
    window.__mapStore.setState({ viewMode: 'chart', renderMode: '2d', recordsOpen: false })
    for (let i = 0; i < 20 && window.__dialogueStore?.getState?.().scriptId; i++) {
      window.__dialogueStore.getState().skip()
    }
    window.__mapStore.getState().openLogbook('atlas')
  })
  await page.waitForSelector('[data-testid="logbook-page-atlas"]', { visible: true, timeout: 20000 })
  await sleep(600)
}

for (const vp of VIEWPORTS) {
  console.log(`\n===== ${vp.name} =====`)
  await openAtlas(vp)

  // ① 格子副标题是否被截断（truncate 掉「此季不在」= 事实说反）
  const cells = await page.evaluate(() => {
    const root = document.querySelector('[data-testid="logbook-page-atlas"]')
    const cells = [...root.querySelectorAll('button[data-found]')]
    const bad = []
    const small = []
    for (const c of cells) {
      const r = c.getBoundingClientRect()
      if (Math.min(r.width, r.height) < 32) small.push(`${Math.round(r.width)}×${Math.round(r.height)}「${(c.innerText || '').replace(/\s+/g, ' ').slice(0, 10)}」`)
      // 副标题是格子里的第二个 span（第一行是图标+名字）
      const subs = [...c.querySelectorAll('span')].filter(s => /此季|史迹|传说|漂|港|成就|已/.test(s.textContent || '') && s.children.length === 0)
      for (const s of subs) {
        if (s.scrollWidth > s.clientWidth + 1) {
          bad.push(`「${(s.textContent || '').trim()}」${s.scrollWidth}>${s.clientWidth}`)
        }
      }
    }
    const pageEl = root
    return {
      count: cells.length, bad: [...new Set(bad)].slice(0, 6), small: [...new Set(small)].slice(0, 6),
      docWidth: document.documentElement.scrollWidth, W: innerWidth,
      pageScrollW: pageEl.scrollWidth, pageClientW: pageEl.clientWidth,
    }
  })
  check(cells.count > 20, `${vp.name}：图鉴格子都在（${cells.count} 格）`)
  check(cells.bad.length === 0, `${vp.name}：格子副标题没被截断${cells.bad.length ? ' → ' + cells.bad.join('、') : ''}`)
  check(cells.small.length === 0, `${vp.name}：格子热区均 ≥32px${cells.small.length ? ' → ' + cells.small.join('、') : ''}`)
  check(cells.docWidth <= cells.W + 1, `${vp.name}：无横向溢出（${cells.docWidth}/${cells.W}）`)

  // ①b 底栏不许出现键盘提示（844×390 宽度过 md，旧实现会把「1–8 换面板 · Esc」写出来）
  /*
   * 【2026-12-15 改判：底栏断言只剩「框在、且不写键位」】
   * 原来还有一条 `!!foot.text`（底栏必须有文字）。2026-12-08 的 1bfe2bd 把底栏那句
   * 通用说明整条删了（"每靠一次岸就多一页"——它挂在成就/对手页签上是错的，
   * 删后只留随状态变的「⏸ 海面暂停」），而本用例造的状态是**靠岸中**（isSailing: false），
   * 触屏又不显示右侧键盘提示 → 底栏按设计就是空的（那条框留着，让"空"读作留白）。
   * 这条断言从此永远红，红的是测试不是界面（假红）。现在改为量**框还在**（有高度），
   * 键位那条照旧。
   */
  const foot = await page.evaluate(() => {
    const bar = document.querySelector('[data-testid="logbook-screen"] > div:last-child')
    const t = (bar?.innerText || '').replace(/\s+/g, ' ').trim()
    const r = bar?.getBoundingClientRect()
    return { text: t, hasKeys: /1–8 换面板|Esc/.test(t), h: r ? Math.round(r.height) : 0 }
  })
  check(foot.h >= 32, `${vp.name}：册子底栏的框还在（高 ${foot.h}px，靠岸时按设计为空）`)
  check(!foot.hasKeys, `${vp.name}：触屏底栏不写 1–8 / Esc 键位（「${foot.text.slice(0, 30)}」）`)

  // ② 点一个「没拾到」的遗物：册子留着、回执贴底出现
  const target = await page.evaluate(() => {
    const root = document.querySelector('[data-testid="logbook-page-atlas"]')
    const cell = [...root.querySelectorAll('button[data-testid^="atlas-relic-"]')].find(c => c.getAttribute('data-found') === '0')
    if (!cell) return null
    cell.scrollIntoView({ block: 'center' })
    const r = cell.getBoundingClientRect()
    return { id: cell.getAttribute('data-testid'), x: r.x + r.width / 2, y: r.y + r.height / 2, top: Math.round(r.top), bottom: Math.round(r.bottom) }
  })
  check(!!target, `${vp.name}：找得到一个没拾到的遗物格`)
  if (target) {
    await page.touchscreen.tap(target.x, target.y)
    await sleep(500)
    // 点完之后量三件事：册子还在、回执贴底、回执不压刚点的格子
    const info = await page.evaluate((tid) => {
      const screen = document.querySelector('[data-testid="logbook-screen"]')
      const detail = [...document.querySelectorAll('p')].find(p => /它还在原处|这一季的海面上没有它/.test(p.textContent || ''))
      const dr = detail ? detail.getBoundingClientRect() : null
      const cell = document.querySelector(`[data-testid="${tid}"]`)
      const cr = cell ? cell.getBoundingClientRect() : null
      return {
        bookOpen: !!screen,
        pageOpen: !!document.querySelector('[data-testid="logbook-page-atlas"]'),
        detail: detail ? { text: (detail.textContent || '').trim().slice(0, 48), l: Math.round(dr.left), t: Math.round(dr.top), r: Math.round(dr.right), b: Math.round(dr.bottom) } : null,
        vh: innerHeight, vw: innerWidth,
        cell: cr ? { top: Math.round(cr.top), bottom: Math.round(cr.bottom), l: Math.round(cr.left), r: Math.round(cr.right) } : null,
        recordsOpen: window.__mapStore.getState().recordsOpen,
      }
    }, target.id)
    check(info.bookOpen && info.pageOpen, `${vp.name}：点没拾到的遗物不关册子（recordsOpen=${info.recordsOpen}）`)
    check(!!info.detail, `${vp.name}：回执条出现了（「${info.detail?.text ?? '无'}」）`)
    check(!!info.detail && info.detail.t >= 0 && info.detail.b <= info.vh + 1,
      `${vp.name}：回执条在屏内（${info.detail?.t}~${info.detail?.b}/${info.vh}）`)
    // 回执条是 sticky：它允许压住页面内容，但不许压住「刚点的那一格」（否则看不到自己点了什么）
    const covers = !!info.detail && !!info.cell &&
      info.cell.top < info.detail.b && info.detail.t < info.cell.bottom
    check(!covers, `${vp.name}：回执条不压刚点的格子（格 ${info.cell?.top}~${info.cell?.bottom} / 条 ${info.detail?.t}~${info.detail?.b}）`)
    await page.screenshot({ path: `${SHOTS}/atlas-${vp.name}-detail.png` })
  }

  // ③ 传说格：点未应验的，同样不关册子
  const legend = await page.evaluate(() => {
    const c = document.querySelector('[data-testid^="atlas-legend-"]')
    if (!c) return null
    c.scrollIntoView({ block: 'center' })
    const r = c.getBoundingClientRect()
    return {
      id: c.getAttribute('data-testid'), found: c.getAttribute('data-found'),
      x: r.x + r.width / 2, y: r.y + r.height / 2,
      // 名字在卡上是什么（未应验也必须写着名字，不能是「？」）
      text: (c.textContent || '').trim(),
    }
  })
  check(!!legend, `${vp.name}：传说格存在`)
  // 未应验也要把名字写出来：源码守卫守的是实现，这条守的是**屏上真的写着**
  check(
    !!legend && !/[？?]/.test(legend.text) && legend.text.length > 2,
    `${vp.name}：传说格写着名字（「${legend?.text?.slice(0, 12) ?? '无'}」）`,
  )
  if (legend && legend.found === '0') {
    await page.touchscreen.tap(legend.x, legend.y)
    await sleep(500)
    const st = await page.evaluate(() => ({
      open: !!document.querySelector('[data-testid="logbook-page-atlas"]'),
      msg: [...document.querySelectorAll('p')].map(p => (p.textContent || '').trim()).find(t => /传说还在那片海上/.test(t)) || null,
    }))
    check(st.open, `${vp.name}：点未应验传说不关册子`)
    check(!!st.msg, `${vp.name}：给了真实距离（「${st.msg?.slice(0, 34) ?? '无'}」）`)
    await page.screenshot({ path: `${SHOTS}/atlas-${vp.name}-legend.png` })
  }

  await page.evaluate(() => window.__mapStore.getState().closeRecords())
  await sleep(300)
}

check(errors.length === 0, `全程运行时错误 0 条${errors.length ? ' → ' + errors.slice(0, 3).join(' | ') : ''}`)
console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
await browser.close()
if (fail) process.exit(1)
