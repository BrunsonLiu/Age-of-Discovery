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

  // 4) 面板里同样检查：进口岸面板读一遍数字的完整性
  await page.evaluate(() => window.__gameStore.setState({ activePanel: 'port' }))
  await page.waitForFunction(() => !!document.querySelector('[data-testid="port-panel"]'), { timeout: 8000 }).catch(() => {})
  await sleep(700)
  const portBad = await page.evaluate((vw) => {
    const root = document.querySelector('[data-testid="port-panel"]')
    if (!root) return [{ why: 'no-panel' }]
    const bad = []
    for (const el of root.querySelectorAll('*')) {
      if (!el.getClientRects().length) continue
      const cs = getComputedStyle(el)
      if (cs.visibility === 'hidden' || cs.display === 'none') continue
      // 有自己文本、且 overflow 不是 visible、且真的滚出内容 → 静默截断
      const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim()
      if (!own || !/\d/.test(own)) continue
      if (cs.overflowX === 'visible' || cs.overflowY === 'visible') continue
      if (el.scrollWidth > el.clientWidth + 1 && cs.textOverflow !== 'ellipsis') {
        bad.push({ text: own.slice(0, 20), sw: el.scrollWidth, cw: el.clientWidth })
      }
    }
    return bad
  }, vw)
  check(portBad.length === 0, `港口面板里的数字没有被静默截断（${portBad.length} 处${portBad.length ? ' → ' + JSON.stringify(portBad.slice(0, 2)) : ''}）`)

  check(errors.length === 0, `${vw} 宽下运行时错误 0 条${errors.length ? ' → ' + errors.slice(0, 2).join(' | ') : ''}`)
  await page.close()
}

await runViewport(1440, 900)
await runViewport(390, 844)
await runViewport(320, 720)

console.log(`\n极端数值 e2e：${pass} 通过 / ${fails.length} 失败`)
await browser.close()
if (fails.length) process.exit(1)
