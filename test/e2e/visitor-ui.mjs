/**
 * 参观模式（gameMode: 'visitor'）的**界面**守卫（机制那套见 visitor-mode.mjs）。
 *
 * 【为什么另起一套】visitor-mode.mjs（2026-11-07）只跑 1440，验的是"没有教学 /
 * 不扣粮水 / 不会输"这些机制；而参观模式的差别还有一半在**四块 UI**上：
 * 顶栏的「参观」徽标、任务页那句说明、事件卡的「站在一边看」、帮助里的模式行。
 * 这四块是玩家唯一能看见"我是什么模式"的地方 —— 也是唯一能在局中换玩法的地方
 * （点徽标 → 帮助 → 换个玩法）。
 *
 * 本轮实测：
 *   · 320 顶栏要被「1617年 / 参观 / 时间轴 / 船只数」四块分完。徽标 42px + 16px 列距
 *     把时间轴从 126 压到 68px（158 年、16 个刻度，最小间隔 4px）。列距收到 8px
 *     （<380 断点）后回到 92px，刻度间隔 5px；船长模式 126→142。
 *   · 事件卡在 844×390 本来就比一屏高（captain 也一样），「站在一边看」在 486~520，
 *     要滚才够得到 —— 这里守的是"滚到位后整条可见、真实可点、点完不结算得失"。
 *
 * 运行：node test/e2e/visitor-ui.mjs（BASE / EDGE_PATH 可覆盖）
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

async function open(vp, mode = 'visitor') {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.setViewport({ width: vp.width, height: vp.height, isMobile: vp.touch, hasTouch: vp.touch, deviceScaleFactor: 1 })
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 90000 })
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
  await page.reload({ waitUntil: 'networkidle2', timeout: 90000 })
  await page.waitForFunction(() => !!(window.__gameStore && window.__mapStore), { timeout: 30000 })
  await page.addStyleTag({ content: '[aria-label$="的致辞"]{display:none!important}' })
  await page.evaluate((m) => {
    const s = window.__gameStore.getState()
    window.__gameStore.setState({
      gamePhase: 'playing', tutorialStep: -1, showHelp: false, activePanel: null, gameMode: m,
      fleet: { ...s.fleet, gold: 1000, currentPortId: 1, isSailing: false, day: 120, food: 80, water: 80, morale: 60 },
    })
    window.__mapStore.setState({ viewMode: 'chart', renderMode: '2d' })
  }, mode)
  await sleep(700)
  return { page, errors }
}

/* ── ① 顶栏徽标 + 时间轴：四档视口 ── */
const VIEWPORTS = [
  { width: 320, height: 720, name: '320x720', touch: true, minTrack: 88 },
  { width: 390, height: 844, name: '390x844', touch: true, minTrack: 130 },
  { width: 844, height: 390, name: '844x390', touch: true, minTrack: 340 },
  { width: 1440, height: 900, name: '1440x900', touch: false, minTrack: 900 },
]

for (const vp of VIEWPORTS) {
  console.log(`\n=== ${vp.name} ===`)
  const { page, errors } = await open(vp)

  const bar = await page.evaluate(() => {
    const badge = document.querySelector('[data-testid="visitor-badge"]')
    if (!badge) return null
    const beam = badge.closest('div.wood-beam')
    const track = [...beam.querySelectorAll('div')].find(d => /relative h-6/.test(String(d.className)))
    const br = badge.getBoundingClientRect()
    const tr = track.getBoundingClientRect()
    const ticks = [...track.querySelectorAll('div.w-\\[2px\\]')]
      .map(d => Math.round(d.getBoundingClientRect().left - tr.left)).sort((a, b) => a - b)
    let minGap = null
    for (let i = 1; i < ticks.length; i++) minGap = minGap === null ? ticks[i] - ticks[i - 1] : Math.min(minGap, ticks[i] - ticks[i - 1])
    const hit = document.elementFromPoint(br.x + br.width / 2, br.y + br.height / 2)
    /*
     * 名望块：320/390 实测曾经只有一个奖章图标 + 「0」—— 玩家看不出它在数什么
     * （像"成就 0"），而它其实是声望。这一栏本来就 min-w-[74px] 有 45px 空隙，
     * 补中文标签不占宽度。这里连"字是不是真的在屏内、有没有被裁"一起量。
     */
    const fame = document.querySelector('[data-testid="fame-badge"]')
    const fr = fame?.getBoundingClientRect()
    return {
      badge: { w: Math.round(br.width), h: Math.round(br.height) },
      badgeHit: !!hit && (hit === badge || badge.contains(hit)),
      trackW: Math.round(tr.width),
      overlap: !(br.right <= tr.left || tr.right <= br.left),
      ticks: ticks.length, minGap,
      fame: fame ? {
        text: fame.textContent.trim(),
        inside: fr.right <= innerWidth + 1 && fr.left >= 0,
        clip: fame.scrollWidth > fame.clientWidth + 1,
        gap: Math.round(fr.left - tr.right),
      } : null,
      docW: document.documentElement.scrollWidth, W: innerWidth,
    }
  })
  check(!!bar, `${vp.name}：参观模式顶栏有「参观」徽标`)
  check(!!bar && bar.badge.h >= 32 && bar.badge.w >= 32, `${vp.name}：徽标 ${bar?.badge.w}×${bar?.badge.h} ≥32`)
  check(!!bar && bar.badgeHit, `${vp.name}：徽标真实可点（不被顶栏其它元素压住）`)
  check(!!bar && !bar.overlap, `${vp.name}：徽标与时间轴不重叠`)
  check(!!bar && bar.trackW >= vp.minTrack,
    `${vp.name}：时间轴 ${bar?.trackW}px ≥ ${vp.minTrack}（158 年 / ${bar?.ticks} 尺，最小间隔 ${bar?.minGap}px）`)
  check(!!bar && bar.docW <= bar.W + 1, `${vp.name}：顶栏不横向溢出（${bar?.docW}/${bar?.W}）`)
  check(!!bar && bar.fame && /^声望\s*\d+$/.test(bar.fame.text),
    `${vp.name}：名望块写着「声望 + 数字」，不是光一个数字（「${bar?.fame?.text}」）`)
  check(!!bar && !!bar.fame?.inside && !bar.fame?.clip,
    `${vp.name}：名望块完整在屏内、不被裁（间距 ${bar?.fame?.gap}px）`)
  check(!!bar && (bar.fame?.gap ?? -1) >= 0, `${vp.name}：名望块与时间轴不重叠（间距 ${bar?.fame?.gap}px）`)

  /* 点徽标 → 帮助，且帮助里写着当前模式 */
  const pt = await page.evaluate(() => {
    const r = document.querySelector('[data-testid="visitor-badge"]').getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })
  if (vp.touch) await page.touchscreen.tap(pt.x, pt.y)
  else await page.mouse.click(pt.x, pt.y)
  await sleep(800)
  const helped = await page.evaluate(() => ({
    open: !!document.querySelector('[data-testid="help-panel"]'),
    mode: /当前：参观模式/.test(document.body.innerText),
  }))
  check(helped.open && helped.mode, `${vp.name}：点徽标打开帮助，并写清「当前：参观模式」`)
  await page.screenshot({ path: `${SHOTS}/visitor-ui-${vp.name}.png` })
  check(errors.length === 0, `${vp.name}：无页面错误${errors.length ? ' → ' + errors[0] : ''}`)
  await page.close()
}

/* ── ② 任务页：参观模式的那句说明 ── */
for (const vp of [VIEWPORTS[0], VIEWPORTS[2]]) {
  const { page, errors } = await open(vp)
  await page.evaluate(() => window.__mapStore.getState().openLogbook('task'))
  await page.waitForSelector('[data-testid="logbook-page-task"]', { visible: true, timeout: 20000 })
  await sleep(600)
  const note = await page.evaluate(() => {
    const el = [...document.querySelectorAll('p')].find(p => /参观模式：这些都是听说过的事/.test(p.textContent || ''))
    if (!el) return null
    el.scrollIntoView({ block: 'center' })
    return {
      text: el.textContent.trim(),
      clipped: el.scrollWidth > el.clientWidth + 1,
      fs: parseFloat(getComputedStyle(el).fontSize),
    }
  })
  check(!!note, `${vp.name}·任务页：写明这是参观模式（不接也没关系）`)
  check(!!note && !note.clipped, `${vp.name}·任务页：说明没被截（「${note?.text.slice(0, 14)}…」）`)
  check(!!note && note.fs >= 12, `${vp.name}·任务页：说明 ≥12px（${note?.fs}px）`)
  check(errors.length === 0, `${vp.name}·任务页：无页面错误`)
  await page.close()
}

/* ── ③ 事件卡：站在一边看（可滚到、能点、不结算得失） ── */
for (const vp of [VIEWPORTS[0], VIEWPORTS[2]]) {
  const { page, errors } = await open(vp)
  const before = await page.evaluate(() => {
    const s = window.__gameStore.getState()
    window.__gameStore.setState({ gamePhase: 'event' })
    const mk = (t) => ({
      text: t,
      outcomes: [{ probability: 1, goldChange: 50, foodChange: -8, waterChange: -5, moraleChange: -3, durabilityChange: -20, crewChange: 0, description: '风暴从外侧擦过。' }],
    })
    window.__gameStore.getState().setCurrentEvent({
      id: 9971, type: 'weather', sceneKey: 'storm', title: '风暴前的寂静',
      description: '云压得很低，海面却一丝风也没有。老水手说这是坏兆头。',
      choices: [mk('收帆，把船稳住'), mk('抢在风暴前冲过去')],
    })
    return { gold: s.fleet.gold, food: s.fleet.food, water: s.fleet.water, morale: s.fleet.morale }
  })
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some(x => /站在一边看/.test(x.textContent || '')), { timeout: 15000 })
  await sleep(500)
  const btn = await page.evaluate(() => {
    const dlg = document.querySelector('[role="dialog"][aria-label^="事件："]')
    const b = [...dlg.querySelectorAll('button')].find(x => /站在一边看/.test(x.textContent || ''))
    const body = dlg.querySelector('.overflow-y-auto') || dlg
    b.scrollIntoView({ block: 'center' })
    const r = b.getBoundingClientRect()
    const br = body.getBoundingClientRect()
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
    return {
      label: b.innerText.replace(/\s+/g, ' ').trim(), w: Math.round(r.width), h: Math.round(r.height),
      inBody: r.top >= br.top - 1 && r.bottom <= br.bottom + 1,
      hitSelf: !!hit && (hit === b || b.contains(hit)),
    }
  })
  check(!!btn.label, `${vp.name}·事件：参观模式多一条「站在一边看」`)
  check(btn.h >= 32, `${vp.name}·事件：「站在一边看」${btn.w}×${btn.h} ≥32`)
  check(btn.inBody && btn.hitSelf, `${vp.name}·事件：滚到位后整条可见且真实可点`)

  const pt = await page.evaluate(() => {
    const dlg = document.querySelector('[role="dialog"][aria-label^="事件："]')
    const b = [...dlg.querySelectorAll('button')].find(x => /站在一边看/.test(x.textContent || ''))
    const r = b.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })
  if (vp.touch) await page.touchscreen.tap(pt.x, pt.y)
  else await page.mouse.click(pt.x, pt.y)
  await sleep(700)
  const after = await page.evaluate(() => {
    const s = window.__gameStore.getState()
    return { event: !!s.currentEvent, gold: s.fleet.gold, food: s.fleet.food, water: s.fleet.water, morale: s.fleet.morale }
  })
  check(!after.event, `${vp.name}·事件：点完事件关闭（回到航行）`)
  check(after.gold === before.gold && after.food === before.food && after.water === before.water && after.morale === before.morale,
    `${vp.name}·事件：不结算得失（金 ${before.gold}→${after.gold}，粮 ${before.food}→${after.food}，水 ${before.water}→${after.water}，士气 ${before.morale}→${after.morale}）`)
  check(errors.length === 0, `${vp.name}·事件：无页面错误${errors.length ? ' → ' + errors[0] : ''}`)
  await page.screenshot({ path: `${SHOTS}/visitor-ui-event-${vp.name}.png` })
  await page.close()
}

await browser.close()
console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
process.exit(fail === 0 ? 0 : 1)
