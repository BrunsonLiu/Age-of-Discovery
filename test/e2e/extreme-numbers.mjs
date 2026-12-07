// 极端数值：金币八位数、天数四位数、粮水四位数、耐久 0 —— 版面会不会被撑破
//
// 跑法：先起 dev server，再 `node test/e2e/extreme-numbers.mjs`
//
// 【为什么单开一条】`dense-flows.mjs` 只量"流程密度"，`small-text-audit` 量字号，
// 没有人往 store 里灌过极端数值。而复盘这一轮：**文本本来就不是风险**
// （最长的 description 57 字、historicalNote 64 字、选项 20 字），
// 真正会随窗口大小漂的是**数字位数** —— 金币从 4 位变成 8 位、
// 年份从「1492年」变成「12023年」。
//
// 【本轮的结论是"健壮"】先人工探针（`.workbuddy/_probe-extreme.mjs`）灌了极端值扫
// 海图/港口/贸易/舰队/航海志五个界面；本脚本自动化其中的海图 + 港口面板，跑三个视口：
// 注入 98765432 金 / 99999 声望 / 9999 天 / 9999 粮水 / 耐久 0，
// **没有一处静默截断，也没有一处容器被撑破**。原因是三条：
//   ① 数字全走 `tabular-nums` 等宽（位数变化不改字宽）
//   ② 顶栏年份 `min-w-[56px]`、底栏每一项 `shrink-0` + `min-w-[24px]`
//   ③ 面板正文是 flex + 栅格，超宽只增列不增行长
// 唯一的代价：`12023年` 实测 58px，比 min-width 多 2px，时间轴少 2px ——
// 实测时间轴 1440 是 1000px、390 是 180px、320 是 126px，都离红线很远。
//
// 所以这条判据的作用不是"现在有 bug"，而是**别让以后的人把这三条拆掉**：
// 给金币加个 `truncate`、给年份写死 `w-[56px]`，键盘/窄屏玩家就先丢数字。
let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

/* 注入值：取"现实上限的 100 倍"而不是 2^31 —— 太大就变成测 JS 数字格式化，
 * 与版面无关。金币一局能到十万（6 位），这里给 8 位。 */
const EXTREME = { gold: 98765432, fame: 99999, food: 9999, water: 9999, day: 9999 }

/* 时间轴最小宽度：实测 1440 是 1000px、390 是 180px、320 是 126px。
 * 取 200 / 60 是"再窄就真的读不出进度"的红线（16 个历史刻度只剩 4px 间隔 ≈ 68px）。 */
const AXIS_MIN_MOBILE = 60
const AXIS_MIN_DESKTOP = 200

let pass = 0
const fails = []
const check = (ok, label) => { if (ok) { pass++; console.log('  ✓', label) } else { fails.push(label); console.log('  ✗ FAIL:', label) } }

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })

async function runViewport(vw, vh) {
  console.log(`\n=== ${vw}×${vh} ===`)
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message))
  await page.setViewport({ width: vw, height: vh, deviceScaleFactor: 1 })
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
  await page.reload({ waitUntil: 'networkidle2', timeout: 60000 })
  await page.waitForFunction(() => !!window.__gameStore, { timeout: 20000 })
  await page.evaluate(() => window.__gameStore.setState({
    gamePhase: 'playing', tutorialStep: -1, showHelp: false,
    dialogueSeen: ['opening_pilot'], activePanel: null,
    logbook: [], claimedVictories: [], collectedDebris: [],
  }))
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 8000 }).catch(() => {})
  await page.evaluate((E) => {
    const s = window.__gameStore.getState()
    window.__gameStore.setState({
      fleet: {
        ...s.fleet,
        gold: E.gold, fame: E.fame, food: E.food, water: E.water, day: E.day,
        ships: s.fleet.ships.map(sh => ({ ...sh, durability: 0 })),
      },
    })
  }, EXTREME)
  await sleep(700)

  // 1) 注入真的生效（否则后面全是在量正常值）
  const applied = await page.evaluate(() => {
    const f = window.__gameStore.getState().fleet
    return { gold: f.gold, fame: f.fame, day: f.day, food: f.food, water: f.water, dur: f.ships[0].durability }
  })
  check(applied.gold === EXTREME.gold && applied.day === EXTREME.day && applied.dur === 0,
    `极端值注入生效（金 ${applied.gold} / 天 ${applied.day} / 耐久 ${applied.dur}）`)

  // 2) 金币那几个数字必须完整：文本里能找到全部 8 位，且没有被 overflow 裁掉
  const gold = await page.evaluate((want) => {
    const out = []
    for (const el of document.querySelectorAll('span, div')) {
      const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('')
      if (!own.includes(want)) continue
      if (!el.getClientRects().length) continue
      const cs = getComputedStyle(el)
      if (cs.visibility === 'hidden' || cs.display === 'none') continue
      out.push({
        text: own.trim().slice(0, 24),
        cls: (el.className || '').toString().slice(0, 80),
        tag: el.tagName.toLowerCase(),
        cut: el.scrollWidth - el.clientWidth,
        clipped: cs.overflow !== 'visible' && el.scrollWidth > el.clientWidth + 1,
        // 右侧越界：元素本身跑出视口
        right: Math.round(el.getBoundingClientRect().right),
        /* 【溢出父容器】`ResourceBar` 那个数字格是**固定宽**
         * （`w-[4.5rem]`，320 宽下退到 `w-[3.5rem]` = 56px），而 overflow 是可见的。
         * 也就是说数字一超出，它不会截断、不会换行，而是**压到右边那一位身上** ——
         * 版面看起来像两个数粘在一起。这条判据就是为它写的：
         * 8 位金币在 13px mono 下约 55px，正好卡在 56px 的边上，必须实测。 */
        spill: Math.round(el.getBoundingClientRect().right - (el.parentElement?.getBoundingClientRect().right ?? 0)),
      })
    }
    return out
  }, String(EXTREME.gold))
  check(gold.length > 0, `页面上找得到完整金币数字（${gold.length} 处）`)
  const goldBad = gold.filter(g => g.cut > 1 || g.clipped || g.right > vw + 1 || g.spill > 1)
  check(goldBad.length === 0,
    `金币数字没被截断/挤出/压到邻居${goldBad.length ? ' → ' + goldBad.map(g => `"${g.text}"(cut ${g.cut}, right ${g.right}, spill ${g.spill})`).slice(0, 3).join(' / ') : `（${gold.map(g => g.tag + '.' + g.cls).slice(0, 3).join(' | ')}）`}`)

  // 3) 底栏/顶栏容器不许被内容撑破
  const bars = await page.evaluate(() => {
    const pick = (sel) => {
      const el = document.querySelector(sel)
      if (!el) return null
      return { sw: el.scrollWidth, cw: el.clientWidth }
    }
    const axis = [...document.querySelectorAll('div')].find(d => {
      const cs = getComputedStyle(d)
      return cs.position === 'relative' && cs.flexGrow === '1' && Math.round(d.getBoundingClientRect().height) === 24
    })
    return {
      timeline: pick('.wood-beam'),
      mobile: pick('[data-testid="mobile-bottom-bar"]'),
      bottom: pick('[data-testid="bottom-bar"]') ?? pick('.wood-beam ~ *'),
      axisW: axis ? Math.round(axis.getBoundingClientRect().width) : null,
    }
  })
  const overflowBars = [['时间轴顶栏', bars.timeline], ['移动底栏', bars.mobile]].filter(([, b]) => b && b.sw > b.cw + 2)
  check(overflowBars.length === 0,
    `顶栏/底栏没有被内容撑破${overflowBars.length ? ' → ' + overflowBars.map(([n, b]) => `${n} ${b.sw}>${b.cw}`).join(' / ') : ''}`)

  const axisMin = vw <= 480 ? AXIS_MIN_MOBILE : AXIS_MIN_DESKTOP
  check(bars.axisW !== null && bars.axisW >= axisMin,
    `时间轴还有足够宽度（${bars.axisW}px ≥ ${axisMin}）`)

  // 4) 面板里同样检查：四个整屏面板各读一遍数字的完整性
  /*
   * 【为什么从"只验港口"扩到四个面板】
   * 原来只进口岸面板 —— 而金币 8 位数会挤的恰恰不是港口：贸易面板三格数据条
   * （金币 / 货舱 / 掮客这一单的利润）、舰队面板的补给读数、造船面板的差价栏，
   * 全是"数字塞在等分格里"的形态。判据本身没变（有自己文本 + overflow 不是 visible
   * + 真的滚出内容 = 静默截断），只是把同一个量尺套到另外三屏上。
   * 允许 `text-overflow: ellipsis`：那是**说出来**的省略，玩家看得见"…"；
   * 不许的是"数字被切掉一半却没有任何标记"。
   */
  const PANELS = [
    ['port', 'port-panel', '港口面板'],
    ['trade', 'trade-panel', '贸易面板'],
    ['fleet', 'fleet-panel', '舰队面板'],
    ['shipyard', 'shipyard-panel', '造船面板'],
  ]
  /*
   * 量尺抽成页面函数后放进 window：下面「量尺自检」（4b）要再调一次同一个函数，
   * 抄第二份就会出现"改了一处忘了另一处"，而这两处必须是同一把尺。
   */
  await page.evaluate(() => {
    window.__scanNums = (root) => {
      const out = []
      let nums = 0      // 页面上带数字的文本节点（判据"量到了东西"看这个）
      let clipped = 0   // 其中 overflow 真会切的容器（这些才是可能截断的）
      for (const el of root.querySelectorAll('*')) {
        if (!el.getClientRects().length) continue
        const cs = getComputedStyle(el)
        if (cs.visibility === 'hidden' || cs.display === 'none') continue
        const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim()
        if (!own || !/\d/.test(own)) continue
        nums++
        if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue
        clipped++
        if (el.scrollWidth > el.clientWidth + 1 && cs.textOverflow !== 'ellipsis') {
          out.push({ text: own.slice(0, 20), sw: el.scrollWidth, cw: el.clientWidth })
        }
      }
      return { bad: out, nums, clipped }
    }
  })
  for (const [key, testid, name] of PANELS) {
    await page.evaluate(k => window.__gameStore.setState({ activePanel: k }), key)
    const opened = await page.waitForFunction(
      t => !!document.querySelector(`[data-testid="${t}"]`), { timeout: 8000 }, testid,
    ).then(() => true).catch(() => false)
    if (!opened) { check(false, `${name}能打开（${testid} 没出现）`); continue }
    await sleep(650)
    const res = await page.evaluate(t => window.__scanNums(document.querySelector(`[data-testid="${t}"]`)), testid)
    /*
     * 【先验"量到了东西"】只写 `bad.length === 0` 是不够的：这个循环如果因为
     * 选择器写错一个元素都没扫到，结论同样是 0 —— 那就是一条恒真的假判据。
     * 所以先要求真的扫到了**带数字的文本**（各面板最少 8 个），再谈"有没有被截断"。
     * 注意门槛不能落在 `clipped`（overflow 真会切的容器）上：数字全在
     * `overflow: visible` 的元素里时它是 0 —— 那是"版面本来就容得下"，
     * 不是"没量到"。第一次把门槛写在这个数上，四屏全红（实测 0/0/2/0）。
     */
    check(res.nums >= 8, `${name}里真的量到了数字（${res.nums} 个带数字的文本节点 ≥ 8；其中会切的容器 ${res.clipped} 个）`)
    check(res.bad.length === 0,
      `${name}里的数字没有被静默截断（${res.bad.length} 处${res.bad.length ? ' → ' + JSON.stringify(res.bad.slice(0, 2)) : ''}）`)
  }

  /* 4b) 量尺自检：往贸易面板里塞一个必定被切的数字，同一把尺必须当场抓到 */
  await page.evaluate(() => window.__gameStore.setState({ activePanel: 'trade' }))
  await page.waitForFunction(() => !!document.querySelector('[data-testid="trade-panel"]'), { timeout: 8000 }).catch(() => {})
  await sleep(500)
  const self = await page.evaluate(() => {
    const root = document.querySelector('[data-testid="trade-panel"]')
    if (!root) return null
    const d = document.createElement('div')
    d.id = 'trunc-probe'
    d.style.cssText = 'width:24px;overflow:hidden;white-space:nowrap'
    d.textContent = '123456789'
    root.appendChild(d)
    const r = window.__scanNums(root)
    const hit = r.bad.some(b => b.text.includes('123456789'))
    d.remove()
    return { hit, after: window.__scanNums(root).bad.length }
  })
  check(self?.hit === true && self?.after === 0,
    `量尺自检：塞一个 24px 宽的数字进去能当场抓到，拿掉后又归零（${self ? `hit ${self.hit} / 拿掉后 ${self.after}` : '面板没打开'}）`)
  await page.evaluate(() => window.__gameStore.setState({ activePanel: null }))

  check(errors.length === 0, `${vw} 宽下运行时错误 0 条${errors.length ? ' → ' + errors.slice(0, 2).join(' | ') : ''}`)
  await page.close()
}

await runViewport(1440, 900)
await runViewport(390, 844)
await runViewport(320, 720)

console.log(`\n极端数值 e2e：${pass} 通过 / ${fails.length} 失败`)
await browser.close()
if (fails.length) process.exit(1)
