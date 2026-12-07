// 航段抉择面板：320 / 390 / 844×390 / 1024 下量真实排版。
// 关注三件事（都是玩家真会踩的）：
//   1) 三张方针卡是否全在首屏内（横屏 390 高是最紧的一档）
//   2) 卡上的「代价」是否被截断（教训：截断等于把取舍藏起来）
//   3) 触屏上还写不写键盘提示（1/2/3、按 1 / 2 / 3 选择）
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

async function openSegment(vp) {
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
      gamePhase: 'segment', gameMode: 'captain', tutorialStep: -1,
      currentEvent: null, activePanel: null, showHelp: false,
      pendingVoyage: null, pendingHelm: null, pendingSegment: null,
      fleet: { ...s.fleet, gold: 500, food: 18, water: 14, morale: 72, isSailing: true },
    })
    window.__mapStore.setState({ viewMode: 'chart', renderMode: '2d', recordsOpen: false })
    for (let i = 0; i < 20 && window.__dialogueStore?.getState?.().scriptId; i++) {
      window.__dialogueStore.getState().skip()
    }
    window.__gameStore.setState({
      pendingSegment: { index: 0, total: 3, hazard: '逆风 · 船舱渗水', segmentNm: 420, remainingNm: 1250, daysLeft: 9 },
    })
  })
  await page.waitForSelector('button[aria-label*="方针，"]', { visible: true, timeout: 20000 })
  await sleep(700) // 等 fade-in-scale 与天数滚动收尾
}

for (const vp of VIEWPORTS) {
  console.log(`\n===== ${vp.name} =====`)
  await openSegment(vp)

  const r = await page.evaluate(() => {
    const W = innerWidth, H = innerHeight
    const cards = [...document.querySelectorAll('button[aria-label*="方针，"]')]
    const info = cards.map(c => {
      const rect = c.getBoundingClientRect()
      const tradeoff = c.querySelector('p')
      const tr = tradeoff?.getBoundingClientRect()
      return {
        name: c.getAttribute('aria-label') || '',
        top: Math.round(rect.top), bottom: Math.round(rect.bottom),
        h: Math.round(rect.height),
        inView: rect.top >= -1 && rect.bottom <= H + 1,
        tradeoff: tradeoff?.textContent?.trim() || '',
        clipped: !!tradeoff && tradeoff.scrollWidth > tradeoff.clientWidth + 1,
        tradeoffW: tr ? Math.round(tr.width) : 0,
        scrollW: tradeoff?.scrollWidth ?? 0,
      }
    })
    const footer = document.querySelector('.fixed.inset-0 .border-t')
    const kbHint = [...document.querySelectorAll('span, p, div')]
      .filter(el => el.children.length === 0 && /按\s*1\s*\/\s*2\s*\/\s*3/.test(el.textContent || ''))
      .map(el => ({ text: el.textContent.trim(), visible: el.getBoundingClientRect().width > 0 }))
    // 卡片左侧的序号方块
    const badges = cards.map(c => {
      const b = c.querySelector('span.font-mono')
      return b ? { text: b.textContent.trim(), visible: b.getBoundingClientRect().width > 0 } : null
    })
    const panel = document.querySelector('.fixed.inset-0 > div')
    const pr = panel?.getBoundingClientRect()
    return {
      W, H, docWidth: document.documentElement.scrollWidth,
      cards: info,
      panelBottom: pr ? Math.round(pr.bottom) : -1,
      panelTop: pr ? Math.round(pr.top) : -1,
      kbHint, badges,
    }
  })

  /*
   * 金框（border-image 那个 shell）必须在屏内。2026-12-04 实测 844×390：
   * 收起时 372（刚好），**展开细账后 562** —— 下边框整条在屏幕外、
   * 细账表被齐腰切开，读起来像卡片坏了。这条只看 shell 的 rect，
   * 不看按钮（按钮可能刚好贴边通过）。
   */
  check(r.panelTop >= -1 && r.panelBottom <= r.H + 1,
    `${vp.name}：金框完整在屏内（${r.panelTop}~${r.panelBottom} / ${r.H}）`)
  check(r.cards.length === 3, `${vp.name}：三张方针卡都在（${r.cards.length}）`)
  check(r.cards.every(c => c.inView), `${vp.name}：三张卡全在首屏内${r.cards.filter(c => !c.inView).map(c => `${c.name}底${c.bottom}`).join('、')}`)
  check(r.cards.every(c => !c.clipped), `${vp.name}：卡上代价未被截断${r.cards.filter(c => c.clipped).map(c => `${c.name}「${c.tradeoff}」${c.scrollW}>${c.tradeoffW}`).join('、')}`)
  check(r.docWidth <= r.W + 1, `${vp.name}：无横向溢出（${r.docWidth}/${r.W}）`)
  if (vp.mobile) {
    check(r.kbHint.length === 0, `${vp.name}：触屏不出现键盘操作提示${r.kbHint.length ? ' → ' + r.kbHint.map(x => `「${x.text}」`).join('、') : ''}`)
    check(r.badges.every(b => !b || !b.visible), `${vp.name}：触屏不显示 1/2/3 按键序号${r.badges.filter(b => b && b.visible).map(b => b.text).join(',')}`)
  } else {
    check(r.kbHint.length > 0, `${vp.name}：桌面保留键盘提示（1/2/3）`)
  }
  console.log('   · 读数', JSON.stringify({
    panel: [r.panelTop, r.panelBottom],
    cards: r.cards.map(c => `${c.name.split('方针')[0]}:${c.h}px/底${c.bottom}/代价宽${c.tradeoffW}`),
  }))
  await page.screenshot({ path: `${SHOTS}/segment-${vp.name}.png` })

  // ── 细账折叠条：整行可点，但行高必须 ≥32（触屏底线） ──
  const toggle = await page.evaluate(() => {
    const b = [...document.querySelectorAll('button[aria-expanded]')]
      .find(x => /细账/.test(x.textContent || ''))
    if (!b) return null
    const r = b.getBoundingClientRect()
    return { w: Math.round(r.width), h: Math.round(r.height), label: b.innerText.replace(/\s+/g, ' ').trim() }
  })
  check(!!toggle && toggle.h >= 32, `${vp.name}：细账折叠条热区 ≥32px（${toggle ? `${toggle.w}×${toggle.h}「${toggle.label}」` : '未找到'}）`)
  check(!!toggle && !/^\s*▾\s*$/.test(toggle.label), `${vp.name}：折叠条写了「展开」而不是只有一个 ▾（「${toggle?.label}」）`)

  // ── 展开后的六列表：320 宽最容易把「食物/淡水」挤成两个字 ──
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button[aria-expanded]')]
      .find(x => /细账/.test(x.textContent || ''))
    b?.click()
  })
  await sleep(350)
  const led = await page.evaluate(() => {
    const W = innerWidth
    const head = [...document.querySelectorAll('span')].find(s => s.textContent.trim() === '士气' && s.parentElement?.className.includes('grid'))
    const grid = head?.parentElement
    const gr = grid?.getBoundingClientRect()
    const cells = grid ? [...grid.children].map(c => {
      const cr = c.getBoundingClientRect()
      return { t: (c.textContent || '').trim() || '·', w: Math.round(cr.width), clip: c.scrollWidth > c.clientWidth + 1 }
    }) : []
    // 整页是否又溢出（展开不该把面板撑出屏幕宽度）
    const names = grid ? [...grid.parentElement.querySelectorAll('.grid')]
      .slice(1)
      .map(row => row.firstElementChild)
      .filter(Boolean)
      .map(c => ({
        t: (c.textContent || '').trim(),
        w: Math.round(c.getBoundingClientRect().width),
        need: Math.ceil([...c.textContent].length * 12),
      })) : []
    return { docWidth: document.documentElement.scrollWidth, W, gridW: gr ? Math.round(gr.width) : 0, cells, names }
  })
  check(led.docWidth <= led.W + 1, `${vp.name}：展开细账后仍无横向溢出（${led.docWidth}/${led.W}）`)
  check(led.cells.length === 6 && led.cells.every(c => !c.clip), `${vp.name}：六列表头/数值未被裁切（列宽 ${led.cells.map(c => c.w).join('/')}）`)
  check(led.cells.length === 6 && led.cells[0].w >= 46 && led.cells.slice(1).every(c => c.w >= 24),
    `${vp.name}：首列容得下四字方针名、其余列 ≥24px（${led.cells.map(c => `${c.t}:${c.w}`).join(' ')}）`)
  check(led.names.every(n => n.w + 1 >= n.need), `${vp.name}：方针名完整显示（${led.names.map(n => `${n.t}:${n.w}/${n.need}`).join(' ')}）`)

  // 展开后金框仍在屏内 + 真能滚时才有渐隐（裁切处要给出"下面还有"）
  const shell = await page.evaluate(() => {
    const el = [...document.querySelectorAll('div')].find(d => (d.getAttribute('style') || '').includes('border-image'))
    const body = document.querySelector('div.overscroll-contain')
    const r = el?.getBoundingClientRect()
    return {
      top: r ? Math.round(r.top) : -1, bottom: r ? Math.round(r.bottom) : -1,
      sh: body?.scrollHeight ?? null, ch: body?.clientHeight ?? null,
      mask: body ? (getComputedStyle(body).maskImage || 'none') !== 'none' : null,
      vh: innerHeight,
    }
  })
  check(shell.top >= -1 && shell.bottom <= shell.vh + 1,
    `${vp.name}：展开细账后金框仍在屏内（${shell.top}~${shell.bottom} / ${shell.vh}）`)
  if (shell.sh != null) {
    const overflow = shell.sh > shell.ch + 2
    check(shell.mask === overflow,
      `${vp.name}：展开后${overflow ? '正文超框才给渐隐' : '装得下时不给渐隐'}（${shell.sh}/${shell.ch}）`)
  }
  await page.screenshot({ path: `${SHOTS}/segment-expanded-${vp.name}.png` })

  await page.evaluate(() => window.__gameStore.setState({ gamePhase: 'playing', pendingSegment: null }))
  await sleep(300)
}

/*
 * ── 细账里的「士气」一栏必须写"到账的那个数" ──
 *
 * `chooseStance` 结算时把士气夹在 0~100，而总账原来直接印 `stance.moraleDelta`：
 * 士气 2 时屏上「−3」实际只掉 2；满士气时「+3」实际是 0。
 * 判据只改当前士气、不动别的，看那一栏跟不跟着变。
 */
{
  await openSegment({ width: 1024, height: 768, name: '1024x768', mobile: false })
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button[aria-expanded]')].find(x => /细账/.test(x.textContent || ''))
    b?.click()
  })
  await sleep(350)
  const readLedgerMorale = () => page.evaluate(() => {
    const head = [...document.querySelectorAll('span')].find(s => s.textContent.trim() === '士气' && s.parentElement?.className.includes('grid'))
    const grid = head?.parentElement
    const rows = grid ? [...grid.parentElement.querySelectorAll('.grid')].slice(1) : []
    return Object.fromEntries(rows.map(r => {
      const cells = [...r.children].map(c => (c.textContent || '').trim())
      return [cells[0], cells[5]]
    }))
  })
  const setMorale = (m) => page.evaluate((v) => {
    const s = window.__gameStore.getState()
    window.__gameStore.setState({ fleet: { ...s.fleet, morale: v } })
  }, m)
  await setMorale(2)
  await sleep(250)
  const low = await readLedgerMorale()
  check(low['抢行'] === '-2', `士气 2：细账「抢行」只写 −2（实得 ${low['抢行']}）`)
  check(low['谨慎'] === '+3', `士气 2：「谨慎」+3 不受上限影响（实得 ${low['谨慎']}）`)
  await setMorale(100)
  await sleep(250)
  const full = await readLedgerMorale()
  check(full['谨慎'] === '0', `士气满：细账「谨慎」写 0（实得 ${full['谨慎']}）`)
  check(full['抢行'] === '-3', `士气满：「抢行」照常 −3（实得 ${full['抢行']}）`)
}

check(errors.length === 0, `全程运行时错误 0 条${errors.length ? ' → ' + errors.slice(0, 3).join(' | ') : ''}`)
console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
await browser.close()
if (fail) process.exit(1)
