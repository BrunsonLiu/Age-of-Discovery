// 出航计划面板：320 / 390 / 844×390 / 1024 下的真实排版。
// 这是玩家每天都要过一遍的决策屏，最怕三件事：
//   1) 底部的「出航」被挤出屏（横屏 390 高）
//   2) 结论行 / 目的港名被截断（读不到要去的哪、够不够）
//   3) 触屏上还写键盘提示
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
  { width: 1024, height: 768, name: '1024x768', mobile: false },
]

async function openPlan(vp) {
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
      gamePhase: 'playing', gameMode: 'captain', tutorialStep: -1,
      currentEvent: null, activePanel: null, showHelp: false,
      pendingVoyage: null, pendingHelm: null, pendingSegment: null, routeIntel: {},
      fleet: { ...s.fleet, gold: 500, currentPortId: 21, isSailing: false, day: 6 },
    })
    window.__mapStore.setState({ viewMode: 'chart', renderMode: '2d', recordsOpen: false })
    for (let i = 0; i < 20 && window.__dialogueStore?.getState?.().scriptId; i++) {
      window.__dialogueStore.getState().skip()
    }
  })
  await sleep(600)
  await page.evaluate(() => {
    // 马六甲：中程航线，结论行里天数/补给都有内容可读
    window.__gameStore.getState().sailToWaypoint({ latitude: 2.1896, longitude: 102.2501, portId: 12 })
  })
  await page.waitForFunction(() => /出航计划/.test(document.body.innerText), { timeout: 20000 })
  await sleep(800)
}

for (const vp of VIEWPORTS) {
  console.log(`\n===== ${vp.name} =====`)
  await openPlan(vp)

  const r = await page.evaluate(() => {
    const W = innerWidth, H = innerHeight
    const dlg = document.querySelector('[role="dialog"][aria-label="出航计划"]')
    const shell = dlg?.firstElementChild
    const sr = shell?.getBoundingClientRect()
    const btns = [...dlg.querySelectorAll('button')].map(b => {
      const rect = b.getBoundingClientRect()
      return {
        label: (b.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 12),
        w: Math.round(rect.width), h: Math.round(rect.height),
        top: Math.round(rect.top), bottom: Math.round(rect.bottom),
        inView: rect.top >= -1 && rect.bottom <= H + 1,
      }
    })
    const clips = []
    const small = []
    for (const el of dlg.querySelectorAll('*')) {
      const cs = getComputedStyle(el)
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) continue
      const text = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim()
      if (!text || !/[\u3400-\u9fff]/.test(text)) continue
      const rect = el.getBoundingClientRect()
      if (rect.width < 1 || rect.height < 1) continue
      if (el.scrollWidth > el.clientWidth + 1 && /hidden|clip/.test(cs.overflowX + cs.overflow)) {
        clips.push(`「${text.slice(0, 14)}」${el.scrollWidth}>${el.clientWidth}`)
      }
      if (parseFloat(cs.fontSize) < 12) small.push(`${cs.fontSize}「${text.slice(0, 10)}」`)
    }
    const kb = [...dlg.querySelectorAll('span, p, div')]
      .filter(el => el.children.length === 0 && /按\s*(1|Enter|回车|Esc|方向)/.test(el.textContent || ''))
      .map(el => el.textContent.trim())
    // 正文滚动容器：横屏必须真的被操作条截住（不能画到按钮底下），且给出「下面还有」的渐隐
    const inner = dlg.querySelector('.scroll-parchment')
    const ir = inner?.getBoundingClientRect()
    const footTop = Math.min(...[...dlg.querySelectorAll('button')]
      .filter(b => /再想想|^出航/.test((b.innerText || '').trim()))
      .map(b => b.getBoundingClientRect().top))
    const fadeEl = inner?.parentElement?.lastElementChild
    const scrollable = !!inner && inner.scrollHeight > inner.clientHeight + 2
    const innerBottom = ir ? Math.round(ir.bottom) : -1
    return {
      W, H, docWidth: document.documentElement.scrollWidth,
      inner: ir ? { top: Math.round(ir.top), bottom: innerBottom, sh: inner.scrollHeight, ch: inner.clientHeight } : null,
      footTop: Number.isFinite(footTop) ? Math.round(footTop) : -1,
      scrollable,
      fadeOpacity: fadeEl ? Number(getComputedStyle(fadeEl).opacity) : -1,
      shell: sr ? { top: Math.round(sr.top), bottom: Math.round(sr.bottom), h: Math.round(sr.height) } : null,
      btns, clips: [...new Set(clips)].slice(0, 5), small: [...new Set(small)].slice(0, 5), kb,
      dest: document.querySelector('[role="dialog"] h2')?.parentElement?.innerText.replace(/\s+/g, ' ').trim(),
      verdict: document.querySelector('[data-testid="voyage-verdict-text"]')?.innerText.trim(),
    }
  })

  check(!!r.shell, `${vp.name}：面板已挂载`)
  check(!!r.shell && r.shell.top >= -1 && r.shell.bottom <= r.H + 1, `${vp.name}：整块面板（含金框）在屏内（${r.shell?.top}~${r.shell?.bottom}/${r.H}）`)
  const depart = r.btns.find(b => /^出航/.test(b.label))
  check(!!depart && depart.inView, `${vp.name}：「出航」按钮在首屏内（${depart ? `${depart.top}~${depart.bottom}` : '未找到'}）`)
  check(!!depart && depart.h >= 32, `${vp.name}：「出航」热区 ≥32px（${depart ? `${depart.w}×${depart.h}` : '-'}）`)
  const cancel = r.btns.find(b => /再想想/.test(b.label))
  check(!!cancel && cancel.h >= 32 && cancel.inView, `${vp.name}：「再想想」≥32px 且在首屏（${cancel ? `${cancel.w}×${cancel.h}@${cancel.top}` : '未找到'}）`)
  check(r.clips.length === 0, `${vp.name}：中文未被裁切${r.clips.length ? ' → ' + r.clips.join('、') : ''}`)
  check(r.small.length === 0, `${vp.name}：中文均 ≥12px${r.small.length ? ' → ' + r.small.join('、') : ''}`)
  check(r.docWidth <= r.W + 1, `${vp.name}：无横向溢出（${r.docWidth}/${r.W}）`)
  if (vp.mobile) check(r.kb.length === 0, `${vp.name}：触屏无键盘提示${r.kb.length ? ' → ' + r.kb.join('、') : ''}`)

  // 正文滚动：截断位置必须在操作条之上；能滚时要给出渐隐
  check(!!r.inner && r.inner.bottom <= r.footTop + 1,
    `${vp.name}：正文被裁在操作条之上（正文底 ${r.inner?.bottom} / 操作条顶 ${r.footTop}）`)
  check(r.inner ? (r.inner.sh - r.inner.ch <= 2 ? r.fadeOpacity === 0 : r.fadeOpacity === 1) : false,
    `${vp.name}：能滚时才显示底部渐隐（${r.scrollable ? `可滚 ${r.inner?.sh}>${r.inner?.ch}` : '无需滚动'}，opacity=${r.fadeOpacity}）`)
  console.log('   · 读数', JSON.stringify({ shell: r.shell, dest: r.dest, verdict: r.verdict?.slice(0, 40), btns: r.btns.map(b => `${b.label}:${b.w}×${b.h}@${b.top}`) }))
  /*
   * 等待窗口：「等 60 天再走」那两根条必须画在**同一条"多久之后到"的轴**上。
   * 2026-12-03 实测（全航路表 420 对）：35 对会给出等待窗口，没有一对能更早到 ——
   * 果阿→埃尔米纳现在 62 天，等 60 天后走 27 天 = 第 87 天才到。
   * 旧图按"航程天数"画，于是"等 60 天走 8 天"的条比"现在走 11 天"短、还是绿的，
   * 一眼看过去像更划算，实际多花 57 天粮水。
   */
  const win = await page.evaluate(() => {
    const box = document.querySelector('[data-testid="departure-window"]')
    if (!box) return null
    const rows = [...box.children]
    const measure = row => {
      const track = row.querySelector('span.relative')
      const fill = track?.firstElementChild
      const num = row.lastElementChild
      return {
        tw: Math.round(track.getBoundingClientRect().width),
        fw: Math.round(fill.getBoundingClientRect().width),
        num: (num.textContent || '').trim(),
        numClip: num.scrollWidth > num.clientWidth + 1,
      }
    }
    return { now: Number(box.dataset.now), wait: Number(box.dataset.wait), days: Number(box.dataset.days), total: Number(box.dataset.total), rows: rows.map(measure) }
  })
  if (win) {
    check(win.total === win.wait + win.days,
      `${vp.name}：等待窗口的"第几天到"= 等待 + 航程（${win.wait}+${win.days}=${win.total}）`)
    const ratio = (fw, tw) => (tw ? fw / tw : 0)
    const nowR = ratio(win.rows[0].fw, win.rows[0].tw)
    const waitR = ratio(win.rows[1].fw, win.rows[1].tw)
    const maxDays = Math.max(win.now, win.total)
    check(Math.abs(nowR - win.now / maxDays) < 0.04 && Math.abs(waitR - win.total / maxDays) < 0.04,
      `${vp.name}：两根条按"到达天数"等比（现在 ${Math.round(nowR * 100)}% / 等一等 ${Math.round(waitR * 100)}%）`)
    check(win.total >= win.now || waitR <= nowR + 0.02,
      `${vp.name}：等到更晚时第二根条不许更短（${win.total} ≥ ${win.now} → ${Math.round(waitR * 100)}% vs ${Math.round(nowR * 100)}%）`)
    check(win.rows.every(x => /天到$/.test(x.num) && !x.numClip),
      `${vp.name}：两行都写明"天到"且不被裁（${win.rows.map(x => x.num).join(' / ')}）`)
  }

  await page.screenshot({ path: `${SHOTS}/plan-${vp.name}.png` })

  await page.evaluate(() => window.__gameStore.getState().cancelVoyage?.())
  await sleep(300)
}

check(errors.length === 0, `全程运行时错误 0 条${errors.length ? ' → ' + errors.slice(0, 3).join(' | ') : ''}`)
console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
await browser.close()
if (fail) process.exit(1)
