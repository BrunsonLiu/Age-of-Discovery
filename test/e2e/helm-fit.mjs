// 操舵挑战：320 / 390 / 844×390 三档。
// 这一屏是纯操作界面，键盘/触屏两套输入都在这一个卡里：
//   · 介绍页有两枚按钮（掌舵启程 / 交给水手）
//   · 进行中有四个方向键 + 「收舵」
// 任何一枚掉出首屏 = 玩家卡在这里。之前只测过 390×844（helm-touch）。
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

async function openHelm(vp) {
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
      gamePhase: 'helm', gameMode: 'captain', tutorialStep: -1,
      currentEvent: null, activePanel: null, showHelp: false,
      pendingVoyage: null, pendingSegment: null, pendingHelm: { segmentIndex: 0 },
      currentRoute: { windFavor: 1, phenomenonFactor: 1 },
      fleet: { ...s.fleet, gold: 500, isSailing: true, currentPortId: null },
    })
    window.__mapStore.setState({ viewMode: 'chart', renderMode: '2d', recordsOpen: false })
    for (let i = 0; i < 20 && window.__dialogueStore?.getState?.().scriptId; i++) {
      window.__dialogueStore.getState().skip()
    }
  })
  await page.waitForSelector('[aria-label="操舵挑战"]', { visible: true, timeout: 20000 })
  await sleep(700)
}

/** 量「这一屏要点的东西」是否都在视口内 */
async function audit(name) {
  const r = await page.evaluate(() => {
    const W = innerWidth, H = innerHeight
    const dlg = document.querySelector('[aria-label="操舵挑战"]')
    const card = dlg?.firstElementChild
    const cr = card?.getBoundingClientRect()
    const btns = [...dlg.querySelectorAll('button')].map(b => {
      const br = b.getBoundingClientRect()
      return {
        label: (b.innerText || b.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 14),
        w: Math.round(br.width), h: Math.round(br.height),
        top: Math.round(br.top), bottom: Math.round(br.bottom),
        inView: br.top >= -1 && br.bottom <= H + 1,
      }
    })
    const small = btns.filter(b => Math.min(b.w, b.h) < 32)
    const out = btns.filter(b => !b.inView)
    const clips = []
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
    }
    return {
      W, H, docWidth: document.documentElement.scrollWidth,
      card: cr ? { top: Math.round(cr.top), bottom: Math.round(cr.bottom), h: Math.round(cr.height) } : null,
      btns, small, out, clips: [...new Set(clips)].slice(0, 4),
      vScroll: dlg.scrollHeight > dlg.clientHeight + 2,
    }
  })
  check(!!r.card && r.card.top >= -1 && r.card.bottom <= r.H + 1, `${name}：整块卡片在屏内（${r.card?.top}~${r.card?.bottom}/${r.H}）`)
  check(r.out.length === 0, `${name}：所有按钮都在首屏内${r.out.length ? ' → ' + r.out.map(b => `${b.label}@${b.top}`).join('、') : ''}`)
  check(r.small.length === 0, `${name}：按钮均 ≥32px${r.small.length ? ' → ' + r.small.map(b => `${b.label}${b.w}×${b.h}`).join('、') : ''}`)
  check(r.clips.length === 0, `${name}：中文未被裁切${r.clips.length ? ' → ' + r.clips.join('、') : ''}`)
  check(r.docWidth <= r.W + 1, `${name}：无横向溢出（${r.docWidth}/${r.W}）`)
  console.log(`   · 读数 ${JSON.stringify({ card: r.card, vScroll: r.vScroll, btns: r.btns.map(b => `${b.label}:${b.w}×${b.h}@${b.top}`) })}`)
  return r
}

for (const vp of VIEWPORTS) {
  console.log(`\n===== ${vp.name} =====`)
  await openHelm(vp)

  // ① 介绍页
  await audit(`${vp.name} · 介绍`)
  await page.screenshot({ path: `${SHOTS}/helm-intro-${vp.name}.png` })

  // ② 进行中：点「掌舵启程」
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('[aria-label="操舵挑战"] button')]
      .find(x => /掌舵启程/.test(x.innerText || ''))
    b?.click()
  })
  await sleep(900)
  const running = await audit(`${vp.name} · 进行中`)
  /*
   * 右上角那两行（第 N 段 / 当前方针）必须是"两行"，不能各自再折。
   * 2026-12-03 实测 320：进行中的副标题换成 28 个字的长句后，左边变宽，
   * 右边没有 nowrap —— 「按部就」/「班」被 CJK 逐字拆开，第二行还被卡片边切掉。
   * 用 Range 的行盒 top 去重数行数：正常是 2 行（<br/> 分的那两行），折字就是 3 行。
   */
  const headFit = await page.evaluate(() => {
    const dlg = document.querySelector('[aria-label="操舵挑战"]')
    const card = dlg.firstElementChild
    const right = card.firstElementChild.lastElementChild
    const rr = right.getBoundingClientRect()
    const cr = card.getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents(right)
    const tops = []
    for (const r of [...range.getClientRects()].filter(x => x.width > 2 && x.height > 2)) {
      if (!tops.some(t => Math.abs(t - r.top) < 3)) tops.push(r.top)
    }
    return { lines: tops.length, right: Math.round(rr.right), card: Math.round(cr.right), text: right.textContent.replace(/\s+/g, ' ').trim() }
  })
  check(headFit.lines === 2, `${vp.name} · 进行中：右上「段数 / 方针」各占一行、不折字（${headFit.lines} 行「${headFit.text}」）`)
  check(headFit.right <= headFit.card + 1, `${vp.name} · 进行中：段数/方针不越出卡片（${headFit.right} ≤ ${headFit.card}）`)
  check(running.btns.some(b => /收舵/.test(b.label)), `${vp.name} · 进行中：有「收舵」按钮`)
  const keypad = await page.evaluate(() => {
    const keys = [...document.querySelectorAll('[aria-label="操舵挑战"] button')]
      .filter(b => /◀|▶|▲|▼/.test((b.innerText || '') + (b.getAttribute('aria-label') || '')))
    return keys.map(k => {
      const r = k.getBoundingClientRect()
      return { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }
    })
  })
  check(keypad.length === 4, `${vp.name} · 进行中：四个方向键都在（${keypad.length}）`)
  check(keypad.every(k => k.w >= 44 && k.h >= 44), `${vp.name} · 进行中：方向键 ≥44px（${keypad.map(k => `${k.w}×${k.h}`).join(' ')}）`)
  await page.screenshot({ path: `${SHOTS}/helm-running-${vp.name}.png` })

  // ③ 结算屏：必须掌满 3 秒才收得了舵（finishRun 会挡），等够再点
  await sleep(2600)
  await page.evaluate(() => {
    const b = document.querySelector('[data-testid="touch-helm-finish"]')
    b?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  })
  await page.waitForFunction(() => /本段操舵完毕/.test(document.body.innerText), { timeout: 8000 }).catch(() => {})
  await sleep(500)
  const done = await audit(`${vp.name} · 结算`)
  const settle = done.btns.find(b => /收起舵轮|继续航程/.test(b.label))
  check(!!settle, `${vp.name} · 结算：有「收起舵轮，继续航程」按钮（${settle?.label ?? '未找到'}）`)
  check(!/Enter|Esc/.test(settle?.label || ''), `${vp.name} · 结算：触屏按钮不写 Enter / Esc（「${settle?.label}」）`)
  await page.screenshot({ path: `${SHOTS}/helm-done-${vp.name}.png` })

  // 收尾
  await page.evaluate(() => window.__gameStore.setState({ gamePhase: 'playing', pendingHelm: null }))
  await sleep(300)
}

check(errors.length === 0, `全程运行时错误 0 条${errors.length ? ' → ' + errors.slice(0, 3).join(' | ') : ''}`)

/*
 * ==========================================================================
 * 结算屏那一行「士气」报的必须是**实际**涨多少
 *
 * 2026-12-07 实测：`helmReward` 给名义值（传奇 +4 / 稳稳 +2 / 偏航 −2），
 * 而 store 结算卡在 0~100 之间。靠港休整到 100 再出航的玩家，第一段操舵的
 * 结算屏就印着「士气 +4」而实际一点不涨 —— 这一屏每段航程都要看一遍，
 * 是全项目最容易撞上限的地方。
 *
 * 判据只能落在"结算前后的 store 差值"上：只判屏上写了 +0 是假绿
 * （写 +0 但实际扣了同样能过）。
 * ==========================================================================
 */
console.log('\n===== 结算屏：士气那一行是实际值 =====')
{
  const playToSettle = async (morale) => {
    await openHelm({ width: 390, height: 844, name: '390x844', mobile: true })
    await page.evaluate((m) => {
      const s = window.__gameStore.getState()
      window.__gameStore.setState({ fleet: { ...s.fleet, morale: m, fame: 0 } })
    }, morale)
    await sleep(300)
    await page.evaluate(() => {
      const b = [...document.querySelectorAll('[aria-label="操舵挑战"] button')]
        .find(x => /掌舵启程/.test(x.innerText || ''))
      b?.click()
    })
    await sleep(3400)
    await page.evaluate(() => {
      document.querySelector('[data-testid="touch-helm-finish"]')
        ?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    })
    await page.waitForFunction(() => /本段操舵完毕/.test(document.body.innerText), { timeout: 8000 }).catch(() => {})
    await sleep(400)
    // 读「士气」那一行的数值（同一张表里还有 本段少走 / 旗舰耐久 / 声望）
    const shown = await page.evaluate(() => {
      const dlg = document.querySelector('[aria-label="操舵挑战"]')
      const row = [...dlg.querySelectorAll('div')]
        .find(d => d.children.length === 2 && /^士气$/.test((d.children[0].textContent || '').trim()))
      return row ? (row.children[1].textContent || '').trim() : null
    })
    const before = await page.evaluate(() => window.__gameStore.getState().fleet.morale)
    await page.evaluate(() => {
      const b = [...document.querySelectorAll('[aria-label="操舵挑战"] button')]
        .find(x => /收起舵轮/.test(x.innerText || ''))
      b?.click()
    })
    await sleep(500)
    const after = await page.evaluate(() => window.__gameStore.getState().fleet.morale)
    return { shown, delta: after - before, before, after }
  }

  /*
   * 判据是「屏上的数 == 结算前后 store 的差」。它不依赖这一次跑出什么评级
   * （盲操作大概是偏航 −2），所以两种评级下都成立：这正是"屏幕数字 = 实际变化"
   * 该有的写法。撞上限那一路（士气 98/100 遇到 +4）由单测
   * `test/logic.test.ts == 操舵奖励：结算屏的士气数 ==` 逐个档位钉死 ——
   * 那里能直接构造 `rPerfect`，这里不能。
   */
  const fmt = d => (d >= 0 ? `+${d}` : String(d))

  // ① 士气满：正的名义奖励一点也拿不到，屏上不许出现正数
  const full = await playToSettle(100)
  check(full.shown === fmt(full.delta) && !/^\+[1-9]/.test(full.shown ?? ''),
    `士气 100：屏上「${full.shown}」= 实际 ${full.before}→${full.after}（差 ${full.delta}）`)

  // ② 士气 98：名义 +4 会被上限吃掉一部分 —— 屏上写的数必须等于实际差
  const near = await playToSettle(98)
  check(near.shown === fmt(near.delta),
    `士气 98：屏上「${near.shown}」= 实际 ${near.before}→${near.after}（差 ${near.delta}）`)

  /*
   * ③ 【这条才有牙】盲操作必然是偏航 −2，所以上两条在"照印奖励表"的旧实现下
   * 也可能侥幸绿。这里换个思路：**同一份结果不动，只改当前士气**。
   * 士气 0 时 −2 被地板吃掉 → 屏上必须变成 +0。
   * 若这一行是奖励表里的常数（旧实现），改士气它纹丝不动 —— 必红。
   */
  {
    await openHelm({ width: 390, height: 844, name: '390x844', mobile: true })
    await page.evaluate(() => {
      const s = window.__gameStore.getState()
      window.__gameStore.setState({ fleet: { ...s.fleet, morale: 100, fame: 0 } })
    })
    await sleep(300)
    await page.evaluate(() => {
      const b = [...document.querySelectorAll('[aria-label="操舵挑战"] button')]
        .find(x => /掌舵启程/.test(x.innerText || ''))
      b?.click()
    })
    await sleep(3400)
    await page.evaluate(() => {
      document.querySelector('[data-testid="touch-helm-finish"]')
        ?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    })
    await page.waitForFunction(() => /本段操舵完毕/.test(document.body.innerText), { timeout: 8000 }).catch(() => {})
    await sleep(400)
    const readShown = () => page.evaluate(() => {
      const dlg = document.querySelector('[aria-label="操舵挑战"]')
      const row = [...dlg.querySelectorAll('div')]
        .find(d => d.children.length === 2 && /^士气$/.test((d.children[0].textContent || '').trim()))
      return row ? (row.children[1].textContent || '').trim() : null
    })
    const atTop = await readShown()
    await page.evaluate(() => {
      const s = window.__gameStore.getState()
      window.__gameStore.setState({ fleet: { ...s.fleet, morale: 0 } })
    })
    await sleep(400)
    const atZero = await readShown()
    check(atTop === '-2' && atZero === '+0',
      `同一份结果、只改当前士气：100 时「${atTop}」→ 0 时「${atZero}」（跟着士气走，不是奖励表里的常数）`)
    // 收尾：把这一屏关掉，别让它污染后面的收尾统计
    await page.evaluate(() => window.__gameStore.setState({ gamePhase: 'playing', pendingHelm: null }))
    await sleep(200)
  }
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
await browser.close()
if (fail) process.exit(1)
