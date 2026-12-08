/**
 * 港口服务按钮：点了到底有没有反应。
 *
 * 背景：这 5 个铜牌里只有 trade / shipyard 绑过 onClick，修理/补给/招募
 * 三块点了毫无反应——正是玩家最初反馈的「点了没反应」。现在改成跳到对应分区，
 * 这个探针要证明三件事：
 *   ① 5 个按钮都有 data-service 与非空 aria-label；
 *   ② trade / shipyard 真的切换面板；
 *   ③ 修理/补给/招募 能让目标分区**真的进入可视区**（不是调了个没人滚的函数）。
 */
import puppeteer from 'puppeteer-core'

const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const sleep = ms => new Promise(r => setTimeout(r, ms))

let pass = 0, fail = 0
const check = (ok, msg) => { if (ok) { pass++; console.log('  ✓', msg) } else { fail++; console.log('  ✗ FAIL:', msg) } }

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
await page.setViewport({ width: 1440, height: 900 })
await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 90000 })
await page.waitForFunction(() => !!window.__gameStore, { timeout: 30000, polling: 100 })

// 塞维利亚：repair / supply / recruit / trade / shipyard 五项全有
await page.evaluate(() => {
  const s = window.__gameStore.getState()
  window.__gameStore.setState({
    gamePhase: 'playing',
    tutorialStep: -1,
    fleet: {
      ...s.fleet, isSailing: false, currentPortId: 6, day: 18, gold: 6000,
      // 让修理区有活可干、招募区有位置
      ships: s.fleet.ships.map((sh, i) => (i === 0 ? { ...sh, durability: Math.max(1, sh.maxDurability - 30) } : sh)),
    },
    discoveredPorts: [1, 6, 7],
  })
  window.__mapStore.setState({ selectedPortId: 6 })
  window.__gameStore.setState({ activePanel: 'port' })
  window.__dialogueStore?.getState?.().skip?.()
})
/*
 * 等面板**真的挂上**再往下走，不要赌 1.5 秒。
 *
 * 面板是 React.lazy 的，dev 下首次要现编 chunk。原来固定 sleep(1500)：
 * 机器慢一点、chunk 还没编译完，`ensureClickable` 第一次就探到 'no-button'，
 * 于是它执行兜底清场 —— **按 Esc** —— 而 Esc 的退路正是"关掉面板"。
 * 结果面板被脚本自己关掉，后面 5 个服务按钮全部找不到（实测 0 个）。
 * 顺带说明为什么不能只看"有没有 button"：面板没挂上时它也不在。
 */
await page.waitForFunction(
  () => !!document.querySelector('[data-testid="port-panel"]'),
  { timeout: 15000, polling: 100 },
).catch(() => { /* 真没挂上就让下面的断言红在"5 个按钮"那条上 */ })
await sleep(400)

/**
 * 前置清场：新手引导会留一层 `absolute inset-0 bg-black/45` 压暗层，
 * 它没有 role 属性，盖住整张面板时点击全部落空（本轮就是先被它骗了一次：
 * scrollTop 一动不动、trade 也没切面板）。判据不用"有没有某个元素"，
 * 而是直接问"我要点的那个按钮，中心点现在命中的是不是它自己"。
 */
async function ensureClickable(svc) {
  const probe = () => page.evaluate((s) => {
    const b = document.querySelector(`button[data-service="${s}"]`)
    if (!b) return 'no-button'
    const r = b.getBoundingClientRect()
    const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
    return top && (top === b || b.contains(top)) ? 'ok' : `blocked:${(top?.className || '').toString().slice(0, 28)}`
  }, svc)

  for (let i = 0; i < 15; i++) {
    const st = await probe()
    if (st === 'ok') return true
    await page.evaluate(() => {
      const b = [...document.querySelectorAll('button')].find(x => /跳过引导|跳过这段致辞/.test(x.textContent || ''))
      if (b) b.click()
    })
    await page.keyboard.press('Escape')
    await sleep(300)
  }
  return (await probe()) === 'ok'
}

check(await ensureClickable('repair'), '港口服务按钮真的可命中（没有遮罩盖着）')

const labels = await page.evaluate(() => [...document.querySelectorAll('button[data-service]')].map(b => ({
  svc: b.getAttribute('data-service'),
  label: b.getAttribute('aria-label'),
})))
check(labels.length === 5, `港口服务有 5 个按钮（实际 ${labels.length}）`)
check(labels.every(l => l.label && l.label.length >= 3), `每个都有说得清的 aria-label（${labels.map(l => l.label).join(' / ')}）`)

// 先看滚动容器是谁：把每个服务分区 scrollIntoView 之后，哪个元素的 scrollTop 变了
const scrollInfo = await page.evaluate(() => {
  const anchor = document.querySelector('[data-service-anchor="repair"]')
  let el = anchor?.parentElement
  const chain = []
  while (el) {
    const cs = getComputedStyle(el)
    if (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 4) {
      chain.push({ tag: el.tagName, cls: (el.className || '').toString().slice(0, 40), sh: el.scrollHeight, ch: el.clientHeight })
    }
    el = el.parentElement
  }
  return chain
})
console.log('  · 可滚动祖先：', JSON.stringify(scrollInfo))

for (const svc of ['repair', 'supply', 'recruit']) {
  // 用真实鼠标点，不用 el.click()（要走命中测试）
  const pt = await page.evaluate((s) => {
    const b = document.querySelector(`button[data-service="${s}"]`)
    if (!b) return null
    const r = b.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  }, svc)
  if (!pt) { check(false, `${svc}：按钮不存在`); continue }

  const pre = await page.evaluate((s) => {
    const a = document.querySelector(`[data-service-anchor="${s}"]`)
    const r = a.getBoundingClientRect()
    return { top: Math.round(r.top), bottom: Math.round(r.bottom) }
  }, svc)

  await page.mouse.click(pt.x, pt.y)
  await sleep(900)

  const post = await page.evaluate((s) => {
    const a = document.querySelector(`[data-service-anchor="${s}"]`)
    const r = a.getBoundingClientRect()
    /*
     * 「进了可视区」不能用视口当判据：面板是 max-h-[60vh] 的滚动容器，
     * 分区在视口内但在容器外一样看不见（第一版就漏判了 repair/supply：
     * 它们停在 y661/434，在 900 高的视口里"可见"，其实已经在面板下沿之外）。
     * 判据改成"落在滚动容器的矩形里"。
     */
    const sc = [...document.querySelectorAll('div')].find(el => {
      const cs = getComputedStyle(el)
      return /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 4 && el.contains(a)
    })
    const cr = sc ? sc.getBoundingClientRect() : { top: 0, bottom: innerHeight, left: 0, right: innerWidth }
    const cx = Math.round(r.left + Math.min(120, r.width / 2))
    const cy = Math.round(r.top + 12)
    const hit = document.elementFromPoint(cx, cy)
    return {
      top: Math.round(r.top), bottom: Math.round(r.bottom),
      box: [Math.round(cr.top), Math.round(cr.bottom)],
      inView: r.top >= cr.top - 2 && r.bottom <= cr.bottom + 2,
      hitInside: !!(hit && a.contains(hit)),
    }
  }, svc)

  check(post.inView, `${svc} 分区进入了面板可视区（容器 y${post.box[0]}–${post.box[1]}，分区 y ${pre.top} → ${post.top}）`)
  check(post.hitInside, `${svc} 分区标题处真的点到它自己（没被遮挡）`)
}

for (const [svc, sel] of [['trade', '[data-testid="trade-panel"]'], ['shipyard', '[data-testid="shipyard-panel"]']]) {
  await page.evaluate(() => window.__gameStore.setState({ activePanel: 'port' }))
  await sleep(500)
  // 上一轮"跳到分区"已经把面板滚下去了，服务按钮不在视野里 —— 先滚回顶部再点，
  // 否则坐标落在可视区外，点击必然打空（这条也算踩过的坑）。
  await page.evaluate(() => {
    const sc = [...document.querySelectorAll('div')].find(el => {
      const cs = getComputedStyle(el)
      return /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 4
    })
    sc?.scrollTo({ top: 0 })
  })
  await sleep(400)
  check(await ensureClickable(svc), `${svc} 按钮在视野里可命中`)
  const pt = await page.evaluate((s) => {
    const b = document.querySelector(`button[data-service="${s}"]`)
    if (!b) return null
    const r = b.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  }, svc)
  await page.mouse.click(pt.x, pt.y)
  /*
   * 面板是 React.lazy 的：dev 下首次打开要现编那个 chunk，可能超过 1s。
   * 固定 sleep(800) 在全链里跑成过、也红过一次（seg2 里 12/1），所以改成
   * 轮询「面板真的可见」最多 6s —— 真打不开照样超时判红。
   */
  let ok = false
  for (let waited = 0; waited < 6000; waited += 200) {
    ok = await page.evaluate((q) => {
      const el = document.querySelector(q)
      if (!el) return false
      const r = el.getBoundingClientRect()
      return r.width > 100 && r.height > 100 && r.left < innerWidth && r.right > 0
    }, sel)
    if (ok) { console.log(`    · ${svc} 面板出现用时约 ${waited}ms`); break }
    await sleep(200)  }
  check(ok, `${svc} 按钮切到了对应面板（${sel}）`)
}

/*
 * ---- 港口卡的头一眼：缩略图要是全幅，五个服务要都在 ----
 *
 * 缩略图原来是 h-24 —— 288px 宽里就是 3:1，而原图 1600×900 被 object-cover
 * 裁掉上下各 40%，"这地方长什么样"只剩中间一条。改成 16:9 之后画面才完整，
 * 但多占 66px，默认的 60vh 正文区会把「港口服务」切一半
 * （修理/补给看得见，招募/贸易/造船厂藏在裁切线以下 —— 玩家会以为只有两样）。
 */
// 上面的循环最后停在造船厂面板上，这里重新把港口卡打开再量
await page.evaluate(() => window.__gameStore.getState().setActivePanel('port'))
await sleep(700)
const head = await page.evaluate(() => {
  const panel = document.querySelector('[data-testid="port-panel"]')
  const img = panel?.querySelector('img')
  const services = [...document.querySelectorAll('[data-service]')]
  const pr = panel?.getBoundingClientRect()
  const visible = services.filter(el => {
    const r = el.getBoundingClientRect()
    return r.top >= 0 && r.bottom <= innerHeight && r.height > 20
  })
  const ir = img?.getBoundingClientRect()
  return {
    imgRatio: ir ? +(ir.width / ir.height).toFixed(2) : null,
    services: services.length,
    visible: visible.length,
    panelW: Math.round(pr?.width || 0),
    vw: innerWidth,
    contentW: (() => {
      const c = panel?.querySelector('[class*="max-w-"]')
      return c ? Math.round(c.getBoundingClientRect().width) : null
    })(),
    imgW: ir ? Math.round(ir.width) : null,
    /* 五个铜牌的排布：3+2 是设计（见 PortDetail 那段注释），4+1 会出"假主按钮" */
    serviceRows: [...new Set(services.map(el => Math.round(el.getBoundingClientRect().top)))].length,
    serviceW: (() => {
      const ws = services.map(el => Math.round(el.getBoundingClientRect().width))
      return ws.length ? [Math.min(...ws), Math.max(...ws)] : null
    })(),
  }
})
if (head.services > 0) {
  check(head.imgRatio !== null && Math.abs(head.imgRatio - 16 / 9) < 0.12,
    `港口缩略图是 16:9 全幅（实际 ${head.imgRatio}，h-24 时是 3.0）`)
  check(head.visible === head.services,
    `五个服务全在视口内（${head.visible}/${head.services}）—— 不许有半截藏在裁切线外`)
  /*
   * 【2026-11-17 口径反转】原来是 `panelW <= 340`（守 320 侧板）。
   * 港口面板改成了整屏（与航海志同一种形态），该守的变成两件事：
   *   ① 面板铺满视口（不再是个角落里的浮窗）；
   *   ② **正文限宽** —— 否则港口图会被撑成 768×432 吃半屏，
   *      服务按钮掉到折叠线以下（实测 rect.y > 900，elementFromPoint 判被挡）。
   */
  check(head.panelW >= head.vw - 2, `港口面板是整屏（${head.panelW} / 视口 ${head.vw}）`)
  /*
   * 【2026-11-18】正文宽度档从 768 改成 896（`width="wide"`）—— 768 在 1440 下
   * 左右各空 336，港口图占的比例反而更小。真正要守的行为没变：
   * **港口图不许被撑成半屏**（它的作用是"认路"，不是主角），
   * 所以直接量图片宽度（原来靠"正文容器叫 max-w-3xl"间接推）。
   */
  /*
   * 【2026-12-05 从「≤920」改成区间】宽档 896 → 1152（`width="lg"`，与贸易相同）。
   * 896 是当年"一条窄巷"的修法：1440 下两侧各空 272，两个 394 的栏并排，
   * 每行只放得下 26 个汉字；正文提到 1152 后两栏各 522（35 字/行），
   * 两侧留白 272 → 144，与贸易面板一致。同一局实测整屏 1011 → 977px。
   * 顺带的好处：五个服务铜牌从「4+1」回到**一行五个**（5×88+24 < 522）。
   * 判据仍要有区分力：写死 ≤920 或 ≤1200 都测不出"退回 896"，
   * 所以量成一个窄区间 —— 上界留给 padding 误差，下界卡住 896 那一档。
   */
  check(head.contentW !== null && head.contentW >= 1100 && head.contentW <= 1180,
    `正文宽在 1152 档（实际 ${head.contentW}）—— 不再是 896 的窄巷`)
  check(head.imgW !== null && head.imgW <= 480,
    `港口图不超过 480px（实际 ${head.imgW}）—— 它是认路用的，不许占半屏`)
  /*
   * 【五个铜牌排成 3+2，宽度不许悬殊】
   * 曾经的排法是 `md:basis-20%`（按视口假设"一行五个"）：1440 两栏各 522 放得下
   * 5×88+24=464，看着没问题；1024 两栏各 418 放不下，于是退成 **4+1** ——
   * 第五个「造船厂」独占整行（394 宽 vs 其它 94），读起来像主按钮，其实五个平级。
   * 现在固定 1/3：永远 3 个一行、2 个各占一半（226 / 149，1.5 倍）。
   * 判据两条一起卡：行数必须 2，且最宽/最窄比 ≤1.8 —— 只卡行数的话，
   * "五个一行"（1 行）与"4+1"（2 行但 4.2 倍）会从两边漏过去。
   */
  const [wMin, wMax] = head.serviceW ?? [0, 0]
  check(head.serviceRows === 2 && wMax / Math.max(1, wMin) <= 1.8,
    `五个服务铜牌排成 3+2、宽度不悬殊（${head.serviceRows} 行，${wMin}/${wMax} = ${(wMax / Math.max(1, wMin)).toFixed(1)} 倍）`)
}

/*
 * 【宽屏两栏】1440 实测：6+ 个小节单列排下来 2018px，要滚 2.5 屏；
 * 拆两栏后减半（8 节一屏看完）。
 *
 * 【分栏点 1280 → 1024（2026-12-05）】原文写"1024 的可用宽（816）分两栏会挤成
 * 两列 380"—— 那是猜的。同一局六个视口量下来：1024 单栏正文 1357px（要滚 694），
 * 两栏后 1011px（滚 348），与 1280 单栏的值**一模一样**，压根没挤。
 * 这一档是 iPad 横屏 / 老笔记本，原来要滚 2 屏才到底。
 *
 * 【再降到 768 同日】`useIsMobile` 的分界是 `<768`，768 本身是桌面结构，
 * iPad 竖屏 768×1024 单栏 1357（滚 438）、两栏 1062（滚 143）。每栏 330，
 * 逐块量过只有「退役」那一行需要配合（见下面 retire 段）。
 * 判据量"小节标题有几个不同的左边缘"，1 列 / 2 列直接可数。
 */
{
  for (const [w, want] of [[1440, 2], [1366, 2], [1024, 2], [768, 2]]) {
    await page.setViewport({ width: w, height: 900 })
    await sleep(700)
    const info = await page.evaluate(() => {
      const root = document.querySelector('[data-testid="port-panel"]')
      const hs = [...root.querySelectorAll('h4')]
      const xs = [...new Set(hs.map(h => Math.round(h.getBoundingClientRect().left)))].sort((a, b) => a - b)
      /*
       * 【可接任务必须在首屏】这块原来排在最后（散步在招募军官/名船员两张长表之后），
       * 1440 实测距正文顶 1745px、可视只有 795 —— 玩家要滚 2.2 屏才看得见这一屏
       * 唯一"有事可做"的地方。现在提到港口服务之后并跨两栏：540px，首屏可见。
       * 判据量的是"标题在内容坐标里的位置"，不是"屏幕上看得见"（滚动位置会骗人）。
       */
      const sc = [...root.querySelectorAll('*')].find(el => /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 2)
      const task = hs.find(h => /可接任务/.test(h.textContent || ''))
      let taskOffset = null
      if (task && sc) {
        taskOffset = Math.round(task.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop)
      }
      return { n: hs.length, cols: xs.length, xs, taskOffset, clientH: sc?.clientHeight ?? null }
    })
    check(info.n > 4 && info.cols === want,
      `${w}：港口小节排 ${want} 栏（实测 ${info.cols} 栏 / ${info.n} 节，列 x=${info.xs.join(',')}）`)
    if (w === 1440) {
      if (info.taskOffset === null) console.log('  · 该港没有可接任务，跳过「首屏」判据')
      else check(info.taskOffset < info.clientH - 40,
        `1440：可接任务在首屏内（距正文顶 ${info.taskOffset}px / 可视 ${info.clientH}px）`)
    }
  }
  await page.setViewport({ width: 1440, height: 900 })
}

/*
 * 【退役那行：说明文字不许被压折行】
 * 768 两栏后每栏 330，而「金盆洗手：把这一局收在一份生涯评价上」14px 下要 252px，
 * 右侧按钮 92 —— 加起来 344 > 330。原来只有 `justify-between`，flex 的默认行为是
 * **先把文字压窄**（min-width:auto 对中文等于一个字），于是文字被压到 238 折成 2 行、
 * 按钮端端正正挂在第 1 行，读起来像一句话断在半截。现在文字 `flex-none`（不许压缩）
 * + 行 `flex-wrap`，一行放不下时换行的是按钮。
 * 判据量三件事，缺一不可：
 *   ① 文字必须 1 行（Range.getClientRects 按 top 去重，rect 数 ≠ 行数）；
 *   ② 按钮自己不许被压到截字（scrollWidth ≤ clientWidth）；
 *   ③ 文字与按钮不许重叠（换个写法很容易把按钮绝对定位糊上去）。
 */
{
  for (const w of [768, 1024]) {
    await page.setViewport({ width: w, height: w === 768 ? 1024 : 900 })
    await sleep(700)
    const r = await page.evaluate(() => {
      const box = document.querySelector('[data-service-anchor="retire"]')
      if (!box) return { err: 'no-retire' }
      const span = [...box.querySelectorAll('span')].find(e => /金盆洗手：/.test(e.textContent || ''))
      const btn = box.querySelector('[data-testid="retire-open"]')
      if (!span || !btn) return { err: 'no-parts' }
      const lineTops = []
      const rg = document.createRange(); rg.selectNodeContents(span)
      for (const rc of rg.getClientRects()) {
        if (!lineTops.some(t => Math.abs(t - rc.top) < 3)) lineTops.push(rc.top)
      }
      const sb = span.getBoundingClientRect(), bb = btn.getBoundingClientRect()
      const overlap = sb.left < bb.right && bb.left < sb.right && sb.top < bb.bottom && bb.top < sb.bottom
      return {
        colW: Math.round(box.getBoundingClientRect().width),
        lines: lineTops.length,
        spanW: Math.round(sb.width),
        btnW: Math.round(bb.width),
        clipped: btn.scrollWidth > btn.clientWidth + 1,
        overlap,
      }
    })
    if (r.err) { check(false, `${w}：找不到退役区块（${r.err}）`); continue }
    check(r.lines === 1 && !r.clipped && !r.overlap,
      `${w}：退役说明文字单行、按钮不截不压（栏宽 ${r.colW}，文字 ${r.spanW} 占 ${r.lines} 行，按钮 ${r.btnW}，截=${r.clipped}，叠=${r.overlap}）`)
  }
  await page.setViewport({ width: 1440, height: 900 })
}

/*
 * 【两张招募表默认收起】
 * 1440 实测：酒馆·招募军官与码头·寻访名船员各 790px，两节占掉整屏 1804 里的 1580 ——
 * 港口面板要滚 2.3 屏。收起后两节各一行，整屏 1804 → 1011。
 * 三条判据缺一不可：
 *   ① 默认必须是收起的（两枚 aria-expanded=false）—— 否则等于没折叠；
 *   ② 收起时必须有一句可读的摘要（几人、多少金起），不能只剩标题；
 *   ③ 点开必须**真的多出内容**（内容高度涨 >300px），不是只转了个箭头。
 */
{
  await sleep(600)
  const readScroll = () => page.evaluate(() => {
    const root = document.querySelector('[data-testid="port-panel"]')
    const sc = [...root.querySelectorAll('*')].find(el => /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 2)
    return sc?.scrollHeight ?? null
  })
  const before = await page.evaluate(() => {
    const root = document.querySelector('[data-testid="port-panel"]')
    const btns = [...root.querySelectorAll('button[aria-expanded]')]
    return {
      states: btns.map(b => b.getAttribute('aria-expanded')),
      officer: (root.querySelector('[data-testid="officer-summary"]')?.textContent || '').trim(),
      crew: (root.querySelector('[data-testid="crew-summary"]')?.textContent || '').trim(),
    }
  })
  const h0 = await readScroll()
  check(before.states.length >= 2 && before.states.every(v => v === 'false'),
    `1440：两张招募表默认收起（aria-expanded=${before.states.join(',')}）`)
  check(/\d+ 人可招 · \d+ 金起|全员已在编/.test(before.officer) && /\d+ 人可招 · \d+ 金起|暂无可招/.test(before.crew),
    `1440：收起时给出"几人、多少金起"（${before.officer} / ${before.crew}）`)
  await page.evaluate(() => document.querySelector('[data-testid="port-panel"] button[aria-expanded]')?.click())
  await sleep(450)
  const h1 = await readScroll()
  // 门槛 200：这个港有 3 位军官，展开实测 +298px；折叠时增量恒为 0，仍有区分力
  check(h0 !== null && h1 !== null && h1 - h0 > 200,
    `1440：点开后内容真的多出来（正文 ${h0} → ${h1}px）`)
}

/*
 * ==========================================================================
 * 名义数 vs 实际数：卡上写多少，就真的给多少
 *
 * 2026-12-07 实测（这一点很要紧，因为它发生在玩家每次靠港都会看到的两张卡上）：
 * 开局士气 70，休整一次到 80，这时「甲板盛宴」写 **士气 +30**，实际只涨 **20**
 * （80+30 撞上限 100）—— 150 金 + 10 粮 + 5 水换 20 点，界面报 30 点。
 * 休整在 95 时报 +10 实得 +5；满 100 时一点不给，却照收粮水与一整天。
 *
 * 现在芯片上的数是 `utils/effects.effectiveDelta` 折出来的**实际值**
 * （与 store 结算同一个函数），所以这条判据只能是"屏幕 == 实际"：
 * 读芯片 data-value → 按下去 → 读 store 真变多少 → 两个数必须相等。
 * 只判"芯片有数"是假绿：标着 +10 而实际 +5 同样能过。
 * ==========================================================================
 */
console.log('\n=== 名义 vs 实际：休整/盛宴的得失数 ===')
{
  /** 从卡片里取芯片：按卡片标题定位（同一页有两枚「士气」芯片） */
  const readCards = () => page.evaluate(() => {
    const which = (el) => {
      let n = el.parentElement
      while (n) {
        const t = n.textContent || ''
        const rest = t.includes('休整一日')
        const feast = t.includes('甲板盛宴')
        if (rest !== feast) return rest ? 'rest' : 'feast'
        n = n.parentElement
      }
      return ''
    }
    const out = { rest: {}, feast: {} }
    for (const el of document.querySelectorAll('[data-effect-chip]')) {
      const k = which(el)
      if (k) out[k][el.getAttribute('data-effect-chip')] = Number(el.getAttribute('data-value'))
    }
    const restBtn = [...document.querySelectorAll('[data-testid="port-panel"] button')]
      .find(b => (b.textContent || '').trim() === '休整')
    return {
      ...out,
      restDisabled: restBtn ? restBtn.disabled : null,
      restReason: restBtn?.parentElement?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    }
  })
  const setMorale = async (morale) => {
    await page.evaluate((m) => {
      const s = window.__gameStore.getState()
      window.__gameStore.setState({
        fleet: { ...s.fleet, currentPortId: 6, isSailing: false, day: 18, food: 40, water: 40, gold: 6000, morale: m },
      })
    }, morale)
    await sleep(350)
  }

  // ① 士气 80：休整实得 10，盛宴实得 20（不是 30）
  await setMorale(80)
  const c80 = await readCards()
  check(c80.rest['士气'] === 10 && c80.feast['士气'] === 20,
    `士气 80：休整写 +${c80.rest['士气']}、盛宴写 +${c80.feast['士气']}（不是名义的 10/30）`)

  // ② 按下去：实际涨的必须等于卡上写的
  await page.evaluate(() => {
    /*
     * 必须按**卡片**定位那枚按钮：这一页还有修理(`{cost} 金`)与补给(`{supplyCostNow} 金`)，
     * 按"文字是 N 金"找会先撞上修理 —— 实测第一版就点错了，士气纹丝不动（+0 假红）。
     */
    const inCard = (b, title) => {
      let n = b.parentElement
      while (n) {
        const t = n.textContent || ''
        if (t.includes('休整一日')) return title === '休整一日'
        if (t.includes('甲板盛宴')) return title === '甲板盛宴'
        n = n.parentElement
      }
      return false
    }
    const btn = [...document.querySelectorAll('[data-testid="port-panel"] button')]
      .find(b => inCard(b, '甲板盛宴') && /金$/.test((b.textContent || '').trim()))
    btn?.click()
  })
  await sleep(500)
  const afterFeast = await page.evaluate(() => window.__gameStore.getState().fleet.morale)
  check(afterFeast - 80 === c80.feast['士气'],
    `盛宴按下去实际 +${afterFeast - 80}，与卡上的 +${c80.feast['士气']} 相等`)

  // ③ 士气满：休整变灰并写明理由（否则就是白扣 5 粮 5 水 + 一天）
  await setMorale(100)
  const c100 = await readCards()
  check(c100.rest['士气'] === 0 && c100.feast['士气'] === 0,
    `士气满：两张卡都写 +0（休整 ${c100.rest['士气']} / 盛宴 ${c100.feast['士气']}）`)
  check(c100.restDisabled === true && /士气已满/.test(c100.restReason),
    `士气满时休整是灰的、并写「士气已满」（实测 disabled=${c100.restDisabled}，原文「${c100.restReason}」）`)
}

/*
 * ==========================================================================
 * 招募的最后一批：空位不满 5 人时，按钮不许照写「+5人 · 50 金」
 *
 * 2026-12-07 实测：`recruitCrew` 里 `actualCount = min(5, maxCrew - crew)`，
 * 而按钮文字与"金币够不够"两处都按名义的 5 人 ×10 金算。
 * 船 18/20（空 2 位）、手里 30 金：
 *   · 按钮写着「+5人 · 50 金」并且是**灰的** —— 2 人只要 20 金，明明招得起；
 *   · 手里有 50 金时点下去扣 20 得 2 人 —— 屏幕上写 50 金 5 人。
 * 两个方向都是「屏幕数字 ≠ 实际变化」。
 *
 * 判据只能落在"按下前后 store 真变多少"上：只判文字含「2 人」是假绿
 * （文字对了、扣款仍按 5 人算同样能过）。
 * ==========================================================================
 */
console.log('\n=== 招募：最后一批不满 5 人 ===')
{
  /** 把旗舰摆成 crew/gold，返回船名（面板那一行要按名字定位） */
  const setup = async (crew, gold) => page.evaluate(({ crew, gold }) => {
    const s = window.__gameStore.getState()
    const id = s.fleet.flagshipId
    const name = s.fleet.ships.find(sh => sh.id === id).name
    window.__gameStore.setState({
      fleet: {
        ...s.fleet,
        currentPortId: 6, isSailing: false, day: 18, gold,
        ships: s.fleet.ships.map(sh => (sh.id === id ? { ...sh, crew } : sh)),
      },
    })
    return name
  }, { crew, gold })

  /** 旗舰那一行：文字、按钮文字、按钮是否禁用 */
  const readRow = name => page.evaluate((n) => {
    const anchor = document.querySelector('[data-service-anchor="recruit"]')
    if (!anchor) return null
    const row = [...anchor.querySelectorAll(':scope > div')].find(d => (d.textContent || '').includes(n))
    if (!row) return null
    const btn = row.querySelector('button')
    return {
      text: (row.textContent || '').replace(/\s+/g, ' ').trim(),
      btnText: btn ? (btn.textContent || '').replace(/\s+/g, ' ').trim() : '',
      disabled: btn ? btn.disabled : null,
      hasBtn: !!btn,
    }
  }, name)

  const name = await setup(18, 30)
  await sleep(400)
  const r1 = await readRow(name)
  check(r1?.btnText === '+2人 · 20 金' && r1.disabled === false,
    `船 18/20、30 金：按钮写「${r1?.btnText}」且可点（disabled=${r1?.disabled}）`)

  // 按下去：人手 +2、金币 -20，与按钮上的两个数逐个对上
  const delta = await page.evaluate((n) => {
    const anchor = document.querySelector('[data-service-anchor="recruit"]')
    const row = [...anchor.querySelectorAll(':scope > div')].find(d => (d.textContent || '').includes(n))
    const before = window.__gameStore.getState().fleet
    const was = { crew: before.ships.find(sh => sh.id === before.flagshipId).crew, gold: before.gold }
    row?.querySelector('button')?.click()
    const after = window.__gameStore.getState().fleet
    return {
      crew: after.ships.find(sh => sh.id === after.flagshipId).crew - was.crew,
      gold: after.gold - was.gold,
      crewNow: after.ships.find(sh => sh.id === after.flagshipId).crew,
    }
  }, name)
  check(delta.crew === 2 && delta.gold === -20,
    `点下去实际 +${delta.crew} 人 / ${delta.gold} 金（与按钮上的「2 人 · 20 金」一致）`)

  // 满员：不渲染按钮，写「满员」（与「修理→完好」同一种写法）
  const name2 = await setup(20, 30)
  await sleep(400)
  const r2 = await readRow(name2)
  check(r2?.hasBtn === false && /满员/.test(r2?.text ?? ''),
    `满员时没有按钮、写「满员」（原文「${r2?.text}」）`)
}

/* ============ 头部卡：卡高由左边的画定，右边那段字不许只在卡顶堆一坨 ============ */
/*
 * 旧实现（2026-12-08 之前）：图 336×189 + 垂下的旗幔 100 = 左列 288，
 * 右列（港名 / 简介 / 势力条 / 「上岸走走」）只有 174 —— 按钮下面空 114px，
 * 而卡片的底边还画在那儿，读作"这里没做完"。
 * 这条判据故意量**两端的底边**，不量"有没有 mt-auto"：判据要能对旧实现变红。
 */
{
  await page.evaluate(() => {
    const s = window.__gameStore.getState()
    window.__gameStore.setState({ activePanel: null, fleet: { ...s.fleet, isSailing: false, currentPortId: 6 } })
  })
  await sleep(300)
  await page.evaluate(() => window.__gameStore.setState({ activePanel: 'port' }))
  await page.waitForFunction(
    () => !!document.querySelector('[data-testid="harbor-enter"]'),
    { timeout: 15000, polling: 100 },
  ).catch(() => {})
  await sleep(350)

  const g = await page.evaluate(() => {
    const btn = document.querySelector('[data-testid="harbor-enter"]')
    const right = btn?.parentElement
    const grid = right?.parentElement
    const left = grid?.children?.[0]
    if (!btn || !right || !grid || !left) return null
    const rb = btn.getBoundingClientRect()
    const lb = left.getBoundingClientRect()
    const cb = right.getBoundingClientRect()
    return {
      btnBottom: Math.round(rb.bottom), leftBottom: Math.round(lb.bottom),
      colBottom: Math.round(cb.bottom), leftW: Math.round(lb.width),
      cardH: Math.round(cb.height),
    }
  })
  check(!!g, '头部卡量得到（左列是画 + 旗幔，右列末尾是「上岸走走」）')
  if (g) {
    check(Math.abs(g.btnBottom - g.leftBottom) <= 2,
      `「上岸走走」底边与左列底边齐平：${g.btnBottom} vs ${g.leftBottom}（旧实现差 114px）`)
    check(Math.abs(g.colBottom - g.btnBottom) <= 2,
      `按钮钉在卡底，卡内不留"按钮下面还空一截"（右列底 ${g.colBottom} / 卡高 ${g.cardH}）`)
    check(g.leftW <= 300, `左列已收窄（实测 ${g.leftW}px；21rem=336 时右列只用到 174/288）`)
  }

  const footerDup = await page.evaluate(() => {
    const pane = document.querySelector('[data-testid="port-panel"]')
    return (pane?.innerText || '').includes('修理 · 补给 · 招募')
  })
  check(footerDup === false,
    '脚注不再复述屏幕中央那五块铜牌的名字（那五个词本身就是按钮，脚注只留折线以下的事）')

  /* ---- 「港口休整」这一节：两张平级卡并排，把两栏网格那个 162px 的洞收小 ---- */
  const rest = await page.evaluate(() => {
    const h = [...document.querySelectorAll('h4')].find(x => (x.innerText || '').includes('港口休整'))
    const sec = h?.closest('div')
    const cards = sec ? [...sec.querySelectorAll(':scope > div > div')] : []
    if (!sec || cards.length < 2) return null
    const a = cards[0].getBoundingClientRect()
    const b = cards[1].getBoundingClientRect()
    return {
      secH: Math.round(sec.getBoundingClientRect().height),
      sameTop: Math.abs(a.top - b.top) <= 2,
      sideBySide: b.left > a.right - 2,
      flushBottom: Math.abs(a.bottom - b.bottom) <= 2,
      cardW: Math.round(a.width),
    }
  })
  check(!!rest, '「港口休整」两张卡都量得到')
  if (rest) {
    check(rest.sideBySide && rest.sameTop,
      `休整一日 / 甲板盛宴 并排（同顶 ${rest.sameTop}，左右分列 ${rest.sideBySide}，每张 ${rest.cardW}px）`)
    check(rest.flushBottom, '两张平级卡底边齐平（高度差会读成"少画了一块"）')
    check(rest.secH <= 210,
      `这一节压到 210px 以内（实测 ${rest.secH}；竖排时更高 —— 它与只有 80 高的「补给物资」同排，左栏因此空 162px）`)
  }
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
await browser.close()
process.exit(fail === 0 ? 0 : 1)
