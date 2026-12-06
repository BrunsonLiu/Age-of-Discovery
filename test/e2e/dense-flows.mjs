/**
 * 密集操作面板在「宽但矮」视口（844×390，正文只剩 285px）里的流程守卫。
 *
 * 【为什么要单列一套】panel-audit 管的是"每个面板都不溢出、热区都够大"，
 * 但它不摆真实状态：造船厂没船可买、港口没有朝贡资格、贸易买不了货。
 * 这几轮在 844×390 上踩到的坑（舰队 3D 只露 66px、事件结果"继续"在屏外、
 * 帮助点开一节看不到）全是**带上真实数据才出现**的，所以这里按流程造数据：
 *   ① 造船厂：三张船卡，价格按钮与船名/四项数据必须同屏（卡整块可见）；
 *   ② 贸易：买入行（+1/+5/+10）整块在正文内，三颗都 ≥32；
 *   ③ 港口朝贡（china / 广州 / 船上有香料 9）：回赐标签不被 truncate、按钮 ≥32 且真的能点；
 *   ④ 航海志三页（成就 / 任务 / 船长）：无横向溢出、无 <12px 中文、无文字被裁、可点元素 ≥32。
 *
 * 运行：node test/e2e/dense-flows.mjs（BASE / EDGE_PATH 可覆盖）
 */
import puppeteer from 'puppeteer-core'

const BASE = process.env.BASE ?? 'http://localhost:5174/Age-of-Discovery/'
const SHOTS = '.workbuddy/shots'
const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'

let pass = 0
let fail = 0
const check = (ok, label) => {
  if (ok) { pass += 1; console.log(`  ✓ ${label}`) } else { fail += 1; console.log(`  ✗ ${label}`) }
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })

/** 打开一个页面并落到 playing 状态（无致辞、无教学、无面板） */
async function open(vp) {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.setViewport({ width: vp.width, height: vp.height, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 90000 })
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
  await page.reload({ waitUntil: 'networkidle2', timeout: 90000 })
  await page.waitForFunction(() => !!(window.__gameStore && window.__mapStore), { timeout: 30000 })
  await page.addStyleTag({ content: '[aria-label$="的致辞"]{display:none!important}' })
  return { page, errors }
}

/** 通用体检：溢出 / 小字 / 被裁文字 / 小热区 */
const auditJs = `(() => {
  const root = document.querySelector('[role="dialog"]')
  const out = { clipped: [], smallText: 0, smallBtns: [], docW: document.documentElement.scrollWidth, W: innerWidth }
  for (const el of root.querySelectorAll('*')) {
    const r = el.getBoundingClientRect()
    if (r.width === 0 && r.height === 0) continue
    const txt = (el.textContent || '').trim()
    if (el.children.length === 0 && txt) {
      if (el.scrollWidth > el.clientWidth + 1 && !/truncate/.test(el.className)) {
        out.clipped.push(txt.slice(0, 12) + '(' + el.clientWidth + '/' + el.scrollWidth + ')')
      }
      const fs = parseFloat(getComputedStyle(el).fontSize)
      if (fs < 12 && /[\\u4e00-\\u9fa5]/.test(txt)) out.smallText += 1
    }
    if (el.tagName === 'BUTTON' && (r.width < 32 || r.height < 32)) {
      out.smallBtns.push((el.innerText || '').trim().slice(0, 10) + '(' + Math.round(r.width) + '×' + Math.round(r.height) + ')')
    }
  }
  out.clipped = [...new Set(out.clipped)].slice(0, 5)
  out.smallBtns = [...new Set(out.smallBtns)].slice(0, 5)
  return out
})()`

const VIEWPORTS = [
  { width: 844, height: 390, name: '844x390' },
  { width: 320, height: 720, name: '320x720' },
]

for (const vp of VIEWPORTS) {
  console.log(`\n=== ${vp.name} ===`)

  // ── ① 造船厂 ──
  {
    const { page, errors } = await open(vp)
    await page.evaluate(() => {
      const s = window.__gameStore.getState()
      window.__gameStore.setState({
        gamePhase: 'playing', tutorialStep: -1, showHelp: false, activePanel: 'shipyard', nation: 'spain',
        fleet: { ...s.fleet, gold: 9000, currentPortId: 1, isSailing: false, day: 40 },
      })
      window.__mapStore.setState({ viewMode: 'chart' })
    })
    await page.waitForSelector('[data-testid="shipyard-panel"]', { visible: true, timeout: 20000 })
    await sleep(900)

    const cards = await page.evaluate(() => {
      const panel = document.querySelector('[data-testid="shipyard-panel"]')
      const body = panel.querySelector('.overflow-y-auto')
      const list = [...panel.querySelectorAll('[data-testid^="shipyard-offer-"]')]
      return list.map(c => {
        c.scrollIntoView({ block: 'center' })
        const br = body.getBoundingClientRect()
        const r = c.getBoundingClientRect()
        const btn = c.querySelector('button')
        const bR = btn.getBoundingClientRect()
        const hit = document.elementFromPoint(bR.x + bR.width / 2, bR.y + bR.height / 2)
        return {
          key: c.getAttribute('data-testid').replace('shipyard-offer-', ''),
          cardInView: r.top >= br.top - 1 && r.bottom <= br.bottom + 1,
          btn: { w: Math.round(bR.width), h: Math.round(bR.height), label: btn.innerText.trim(), disabled: btn.disabled },
          hitSelf: !!hit && (hit === btn || btn.contains(hit)),
        }
      })
    })
    check(cards.length >= 2, `${vp.name}·造船厂：至少两张船卡（${cards.length}）`)
    check(cards.every(c => c.cardInView), `${vp.name}·造船厂：每张船卡都能整块滚进正文（${cards.map(c => c.key + (c.cardInView ? '✓' : '✗')).join(' ')}）`)
    check(cards.every(c => c.btn.h >= 32 && c.btn.w >= 64), `${vp.name}·造船厂：价格按钮 ${cards.map(c => `${c.btn.w}×${c.btn.h}`).join(' / ')}`)
    /* 可买的必须真的点得到；禁用的（此型船不在本区 / 金不够）按设计就不吃点击，不参与命中判定 */
    check(cards.every(c => c.btn.disabled ? true : c.hitSelf),
      `${vp.name}·造船厂：可买的按钮真实命中（${cards.map(c => `${c.key}:${c.btn.disabled ? '禁用' : '可买'}${c.hitSelf ? '✓' : '✗'}`).join(' ')}）`)
    const a1 = await page.evaluate(auditJs)
    check(a1.docW <= a1.W + 1, `${vp.name}·造船厂：无横向溢出（${a1.docW}/${a1.W}）`)
    check(a1.smallText === 0, `${vp.name}·造船厂：中文 ≥12px（${a1.smallText} 处更小）`)
    check(errors.length === 0, `${vp.name}·造船厂：无页面错误${errors.length ? ' → ' + errors[0] : ''}`)
    await page.screenshot({ path: `${SHOTS}/dense-yard-${vp.name}.png` })
    await page.close()
  }

  // ── ② 贸易买入行 ──
  {
    const { page, errors } = await open(vp)
    await page.evaluate(() => {
      const s = window.__gameStore.getState()
      window.__gameStore.setState({
        gamePhase: 'playing', tutorialStep: -1, showHelp: false, activePanel: 'trade', nation: 'spain',
        fleet: { ...s.fleet, gold: 9000, currentPortId: 1, isSailing: false, day: 40 },
      })
      window.__mapStore.setState({ viewMode: 'chart' })
    })
    await page.waitForSelector('[data-testid="trade-panel"]', { visible: true, timeout: 20000 })
    await sleep(900)
    const row = await page.evaluate(() => {
      const panel = document.querySelector('[data-testid="trade-panel"]')
      const body = panel.querySelector('.overflow-y-auto')
      const r0 = panel.querySelector('[data-testid="trade-buy-row"]')
      if (!r0) return null
      const br = body.getBoundingClientRect()
      const rr = r0.getBoundingClientRect()
      const btns = [...r0.querySelectorAll('button')].map(b => {
        const r = b.getBoundingClientRect()
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
        return { label: (b.innerText || '').trim(), w: Math.round(r.width), h: Math.round(r.height), hitSelf: !!hit && (hit === b || b.contains(hit)) }
      })
      /*
       * 【换行也要守】2026-12-03 在 320 上量到两处：
       *   ① 掮客条「1720 金 / 4」+ 下一行「天」—— 数字与单位分家；
       *   ② 商品名后的小签「· 掮客推荐」被拆成「· 掮」/「客推荐」。
       * 这两处都不会让页面溢出、字号也够，审计量不到 —— 只能数"渲染成几行"。
       * Range.getClientRects() 给的是真实行盒：一段文字必须只占 1 行。
       */
      /*
       * 数"渲染成几行"：Range 会给**每个文本节点**一个 rect（`{a} 金 / {b} 天`
       * 在 DOM 里是好几段文本），所以不能数 rect 个数，要按 top 去重。
       */
      const lineCount = (el) => {
        if (!el) return null
        const range = document.createRange()
        range.selectNodeContents(el)
        const rs = [...range.getClientRects()].filter(r => r.width > 2 && r.height > 2)
        const tops = []
        for (const r of rs) if (!tops.some(t => Math.abs(t - r.top) < 3)) tops.push(r.top)
        return tops.length
      }
      const rec = panel.querySelector('[data-testid="trade-recommend"]')
      /*
       * 取"最里层"的匹配 span：外层容器（整句 span）也包含同样的文字，
       * 拿外层去量必然是多行 —— 那是把容器当成了这一句。
       */
      const deepest = (root, pred) => {
        const all = [...root.querySelectorAll('span')].filter(pred)
        return all.filter(el => !all.some(o => o !== el && el.contains(o))).pop() ?? null
      }
      const profit = rec ? deepest(rec, s => /\d+\s*金\s*\/\s*\S+\s*天/.test(s.textContent || '')) : null
      const paren = rec ? deepest(rec, s => /（本港/.test(s.textContent || '')) : null
      const tag = deepest(r0, s => /掮客推荐/.test(s.textContent || ''))
      return {
        rowInView: rr.top >= br.top - 1 && rr.bottom <= br.bottom + 1, btns,
        recommend: !!rec,
        profitLines: lineCount(profit), parenLines: lineCount(paren), tagLines: lineCount(tag),
      }
    })
    check(!!row, `${vp.name}·贸易：有买入行`)
    check(!!row?.rowInView, `${vp.name}·贸易：买入行整块在正文内`)
    check(!!row && row.btns.length >= 3 && row.btns.every(b => b.h >= 32), `${vp.name}·贸易：数量键 ${row?.btns.map(b => `${b.label}:${b.w}×${b.h}`).join(' ')}`)
    check(!!row && row.btns.every(b => b.hitSelf), `${vp.name}·贸易：数量键都真实命中`)
    check(!!row?.recommend && row.profitLines === 1,
      `${vp.name}·贸易：掮客条的「N 金 / N 天」整体在一行（${row?.profitLines} 行，不许把「天」挤到下一行）`)
    check(!!row?.recommend && row.parenLines === 1,
      `${vp.name}·贸易：括号里的对比价整体在一行（${row?.parenLines} 行）`)
    check(!!row && row.tagLines === 1,
      `${vp.name}·贸易：「掮客推荐」不被拆词（${row?.tagLines} 行）`)
    check(errors.length === 0, `${vp.name}·贸易：无页面错误${errors.length ? ' → ' + errors[0] : ''}`)
    await page.screenshot({ path: `${SHOTS}/dense-trade-${vp.name}.png` })
    await page.close()
  }

  // ── ②b 贸易卖出行：货物名/标签不许被拆成单字；脚注要跟页签走 ──
  {
    const { page, errors } = await open(vp)
    await page.evaluate(() => {
      const s = window.__gameStore.getState()
      window.__gameStore.setState({
        gamePhase: 'playing', tutorialStep: -1, showHelp: false, activePanel: 'trade', nation: 'ming',
        fleet: {
          ...s.fleet, gold: 5000, currentPortId: 21, isSailing: false, day: 40,
          cargo: [{ goodId: 1, quantity: 40, avgPrice: 8 }, { goodId: 3, quantity: 12, avgPrice: 40 }],
        },
      })
      window.__mapStore.setState({ viewMode: 'chart' })
    })
    await page.waitForSelector('[data-testid="trade-panel"]', { visible: true, timeout: 20000 })
    await sleep(600)
    await page.evaluate(() => {
      const b = [...document.querySelectorAll('[data-testid="trade-panel"] button')].find(x => (x.textContent || '').trim() === '出售')
      b?.click()
    })
    await sleep(700)
    const sell = await page.evaluate(() => {
      const panel = document.querySelector('[data-testid="trade-panel"]')
      const rows = [...panel.querySelectorAll('[data-testid="trade-sell-row"]')]
      /** 行盒 top 去重 = 渲染成几行 */
      const lineCount = (el) => {
        if (!el) return null
        const r = document.createRange()
        r.selectNodeContents(el)
        const tops = []
        for (const x of [...r.getClientRects()].filter(q => q.width > 2 && q.height > 2)) {
          if (!tops.some(t => Math.abs(t - x.top) < 3)) tops.push(x.top)
        }
        return tops.length
      }
      /* 名字与标签在同一个 span 里：只量**名字那个文本节点**占几行
         （整段 2 行是正常的：第一行名字、第二行「不收」；名字自己折成两行才是错）。
         靠 `data-testid="sell-name"` 认名字所在的那层 span —— 不能再取
         `row.querySelector('span')`：第 20 轮给首列加了 GoodMark 图标之后，
         外层那个 flex 包装的直接子节点里没有文本节点，量到 null 就恒红（红在"没量到"）。 */
      const nameLines = (row) => {
        const span = row.querySelector('[data-testid="sell-name"]')
        const tn = span ? [...span.childNodes].find(n => n.nodeType === 3 && (n.textContent || '').trim()) : null
        if (!tn) return null
        const r = document.createRange()
        r.selectNodeContents(tn)
        return [...r.getClientRects()].filter(q => q.width > 2 && q.height > 2).length
      }
      return {
        rows: rows.map(row => ({
          h: Math.round(row.getBoundingClientRect().height),
          nameLines: nameLines(row),
          text: (row.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 28),
        })),
        footer: (panel.querySelector('[data-testid="trade-panel-footer"]')?.innerText || '').replace(/\s+/g, ' ').trim(),
      }
    })
    check(sell.rows.length >= 2, `${vp.name}·出售：至少两行货（${sell.rows.length}）`)
    /* 320 首列只有 64px：标签一旦被逐字拆开，行高会从 79 涨到 113 —— 96 是分界。
       （「本港不收，折价」八字符在 64px 里必然断，所以窄屏只留「不收」一行。） */
    if (vp.width < 380) {
      check(sell.rows.every(r => r.h <= 96),
        `${vp.name}·出售：一行货不超过三行字（行高 ${sell.rows.map(r => r.h).join('/')} ≤ 96）`)
    }
    check(sell.rows.every(r => r.nameLines === 1),
      `${vp.name}·出售：货物名不被拆成单字（${sell.rows.map(r => `${r.nameLines}行「${r.text}」`).join(' / ')}）`)
    check(/卖出/.test(sell.footer) && !/\+1/.test(sell.footer),
      `${vp.name}·出售：脚注写「直接卖出」，不是买页的 +1/+5/+10（「${sell.footer}」）`)
    check(errors.length === 0, `${vp.name}·出售：无页面错误${errors.length ? ' → ' + errors[0] : ''}`)
    await page.screenshot({ path: `${SHOTS}/dense-sell-${vp.name}.png` })
    await page.close()
  }

  // ── ③ 港口朝贡行（china / 广州 / 船上有香料 9）──
  {
    const { page, errors } = await open(vp)
    await page.evaluate(() => {
      const s = window.__gameStore.getState()
      window.__gameStore.setState({
        gamePhase: 'playing', tutorialStep: -1, showHelp: false, activePanel: 'port', nation: 'china',
        lastTributeDay: 0,
        fleet: { ...s.fleet, gold: 5000, currentPortId: 21, isSailing: false, day: 60, cargo: [{ goodId: 9, quantity: 40, avgPrice: 10 }] },
      })
      window.__mapStore.setState({ viewMode: 'chart' })
    })
    await page.waitForSelector('[data-testid="port-panel"]', { visible: true, timeout: 20000 })
    await sleep(900)
    const tribute = await page.evaluate(() => {
      const panel = document.querySelector('[data-testid="port-panel"]')
      const anchor = panel.querySelector('[data-service-anchor="tribute"]')
      if (!anchor) return null
      anchor.scrollIntoView({ block: 'center' })
      const row = [...anchor.querySelectorAll('div')].find(d => String(d.className).includes('justify-between'))
      const label = row?.firstElementChild
      const btn = row?.querySelector('button')
      const br = btn.getBoundingClientRect()
      const hit = document.elementFromPoint(br.x + br.width / 2, br.y + br.height / 2)
      return {
        label: (label?.textContent || '').trim(),
        labelClipped: label ? label.scrollWidth > label.clientWidth + 1 : null,
        btn: { w: Math.round(br.width), h: Math.round(br.height), label: btn.innerText.trim(), disabled: btn.disabled },
        hitSelf: !!hit && (hit === btn || btn.contains(hit)),
      }
    })
    check(!!tribute, `${vp.name}·港口：大明朝贡栏存在（国别/港口/货都对）`)
    check(!!tribute && tribute.labelClipped === false, `${vp.name}·港口：回赐标签不被截断（「${tribute?.label}」）`)
    check(!!tribute && tribute.btn.h >= 32, `${vp.name}·港口：朝贡按钮 ${tribute?.btn.w}×${tribute?.btn.h} ≥32`)
    check(!!tribute && tribute.hitSelf && !tribute.btn.disabled, `${vp.name}·港口：带够香料时按钮可点且真实命中`)
    check(errors.length === 0, `${vp.name}·港口：无页面错误${errors.length ? ' → ' + errors[0] : ''}`)
    await page.screenshot({ path: `${SHOTS}/dense-tribute-${vp.name}.png` })
    await page.close()
  }

  // ── ④ 航海志三页 ──
  for (const pg of ['achievement', 'task', 'rival']) {
    const { page, errors } = await open(vp)
    await page.evaluate((tab) => {
      const s = window.__gameStore.getState()
      window.__gameStore.setState({
        gamePhase: 'playing', tutorialStep: -1, showHelp: false, activePanel: null, nation: 'china',
        achievements: ['first_trade', 'first_battle'],
        stats: { ...s.stats, daysSailed: 137, goldEarned: 24000, eventsResolved: 41, piratesBeaten: 3, trades: 62 },
        fleet: { ...s.fleet, gold: 4200, currentPortId: 21, isSailing: false, day: 137, fame: 60 },
      })
      window.__mapStore.setState({ viewMode: 'chart' })
      window.__mapStore.getState().openLogbook(tab)
    }, pg)
    await page.waitForSelector(`[data-testid="logbook-page-${pg}"]`, { visible: true, timeout: 20000 })
    await sleep(600)
    const a = await page.evaluate(auditJs)
    check(a.docW <= a.W + 1, `${vp.name}·${pg}：无横向溢出（${a.docW}/${a.W}）`)
    check(a.smallText === 0, `${vp.name}·${pg}：中文 ≥12px（${a.smallText} 处）`)
    check(a.clipped.length === 0, `${vp.name}·${pg}：没有文字被裁（${a.clipped.join('、') || '无'}）`)
    check(a.smallBtns.length === 0, `${vp.name}·${pg}：可点元素 ≥32（${a.smallBtns.join('、') || '无'}）`)

    /*
     * ---- 任务标题：不许截、也不许只剩一个字 ----
     * auditJs 把带 `truncate` 的当"有意为之"放过，而任务卡的标题恰恰曾经是 truncate：
     * 320 实测「送一船生丝去满剌加」渲染成「送一船生丝去满…」—— 送货单最重要的
     * 目的地没了。改成换行后又出现第二行只有一个「加」。
     * 这里单独量"卡片标题"：不截断；若折行，末行不能短于 1.6 个字号（≈一个孤字）。
     *
     * 怎么认出"卡片标题"：**不能按字号认**。第一版用「字号 ≈ 15px」过滤，那时标题
     * 写死 15；后来标题改成 `text-[15px] md:text-base`（桌面 16，与 `.t-body` 的 14
     * 保持 2px 级差），844 一档立刻 0 张 —— 判据红在"没有卡"，而不是"卡有问题"。
     * 改成认结构：卡片标题的祖先 `div.flex.items-baseline` 的**紧邻下一个兄弟**
     * 是那张卡的正文 `p.t-body`。锁定清单里两段的行（`h3.t-body.truncate`，
     * 下一个兄弟是别的锁定行）与分区标题（下一个兄弟不是 p）都不会被算进来。
     */
    if (pg === 'task') {
      const titles = await page.evaluate(() => {
        const root = document.querySelector('[data-testid="logbook-page-task"]')
        const hs = [...root.querySelectorAll('h3')].filter(h => {
          const p = h.parentElement?.nextElementSibling
          return !!p && p.tagName === 'P' && /t-body/.test(p.className)
        })
        return hs.map(h => {
          const r = document.createRange()
          r.selectNodeContents(h)
          const rects = [...r.getClientRects()].filter(x => x.width > 2 && x.height > 2)
          const lines = []
          for (const x of rects) {
            const hit = lines.find(l => Math.abs(l.top - x.top) < 3)
            if (hit) hit.w = Math.max(hit.w, x.width)
            else lines.push({ top: x.top, w: x.width })
          }
          return {
            t: h.textContent.trim(),
            clip: h.scrollWidth > h.clientWidth + 1,
            lines: lines.length,
            lastW: Math.round(lines[lines.length - 1]?.w || 0),
            fs: parseFloat(getComputedStyle(h).fontSize),
          }
        })
      })
      check(titles.length > 0, `${vp.name}·task：这一港有任务卡（${titles.length} 张）`)
      check(titles.every(x => !x.clip),
        `${vp.name}·task：任务标题不截断（${titles.filter(x => x.clip).map(x => x.t).join('、') || '无'}）`)
      check(titles.every(x => x.lines === 1 || x.lastW >= x.fs * 1.6),
        `${vp.name}·task：折行的标题末行不是孤字（${titles.map(x => `${x.lines}行/${x.lastW}px`).join(' ')}）`)
    }
    check(errors.length === 0, `${vp.name}·${pg}：无页面错误${errors.length ? ' → ' + errors[0] : ''}`)
    await page.screenshot({ path: `${SHOTS}/dense-${pg}-${vp.name}.png` })
    await page.close()
  }
}

await browser.close()
console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
process.exit(fail === 0 ? 0 : 1)
