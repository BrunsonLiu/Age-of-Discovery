// 窄屏浮层巡检：事件卡、小游戏、贸易、港口在 320 竖屏与 844 横屏下的真实排版。
// 判据：页面无横向溢出、可见文字不被裁、中文不小于 12px、可点按钮不小于 32px。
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

async function resetToPlaying(width, height) {
  await page.setViewport({ width, height, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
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
      pendingVoyage: null, pendingHelm: null, pendingSegment: null,
      fleet: { ...s.fleet, gold: 500, currentPortId: 1, isSailing: false },
    })
    window.__mapStore.setState({ viewMode: 'chart', renderMode: '2d', recordsOpen: false })
    for (let i = 0; i < 20 && window.__dialogueStore?.getState?.().scriptId; i++) {
      window.__dialogueStore.getState().skip()
    }
  })
  await page.waitForSelector('[data-testid="map-mode-toggle"]', { visible: true, timeout: 30000 })
  await sleep(500)
}

async function clickTestId(id) {
  await page.evaluate(testId => document.querySelector(`[data-testid="${testId}"]`)?.scrollIntoView({ block: 'center' }), id)
  await sleep(120)
  const pt = await page.evaluate(testId => {
    const el = document.querySelector(`[data-testid="${testId}"]`)
    if (!el) return null
    const r = el.getBoundingClientRect()
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, ok: !!hit && (hit === el || el.contains(hit)) }
  }, id)
  if (!pt?.ok) throw new Error(`按钮不可点：${id}`)
  await page.mouse.click(pt.x, pt.y)
}

async function clickChoice(text) {
  await page.evaluate(label => {
    const el = [...document.querySelectorAll('button')].find(b => (b.textContent || '').includes(label))
    el?.scrollIntoView({ block: 'center' })
  }, text)
  await sleep(120)
  const pt = await page.evaluate(label => {
    const el = [...document.querySelectorAll('button')].find(b => (b.textContent || '').includes(label))
    if (!el) return null
    const r = el.getBoundingClientRect()
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, ok: !!hit && (hit === el || el.contains(hit)) }
  }, text)
  if (!pt?.ok) throw new Error(`事件选项不可点：${text}`)
  await page.mouse.click(pt.x, pt.y)
}

async function audit(name, screenshot) {
  await sleep(650)
  const r = await page.evaluate(() => {
    const W = innerWidth, H = innerHeight
    const offRight = [], textClip = [], smallText = [], smallTargets = []
    const directText = el => [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim()
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el)
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) continue
      const rect = el.getBoundingClientRect()
      if (rect.width < 1 || rect.height < 1) continue
      if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= W || rect.top >= H) continue
      if (el.closest('.leaflet-container') || el.closest('[aria-hidden="true"]')) continue
      const cls = typeof el.className === 'string' ? el.className : (el.getAttribute('class') || '')
      if (rect.right > W + 1 && !el.closest('[data-allow-overflow]')) {
        offRight.push(`${el.tagName}.${cls.slice(0, 28)}@${Math.round(rect.right)}`)
      }
      const text = directText(el)
      if (text && /[\u3400-\u9fff]/.test(text)) {
        const px = parseFloat(cs.fontSize)
        if (px < 12) smallText.push(`${px}px「${text.slice(0, 18)}」`)
        if (el.clientWidth > 0 && /hidden|clip/.test(cs.overflowX + cs.overflow) && el.scrollWidth > el.clientWidth + 1) {
          textClip.push(`「${text.slice(0, 18)}」${el.scrollWidth}>${el.clientWidth}`)
        }
      }
    }
    for (const el of document.querySelectorAll('button, a, [role="button"]')) {
      const cs = getComputedStyle(el)
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) continue
      const rect = el.getBoundingClientRect()
      if (rect.width < 1 || rect.height < 1 || rect.right <= 0 || rect.bottom <= 0 || rect.left >= W || rect.top >= H) continue
      if (el.disabled || el.getAttribute('aria-disabled') === 'true' || el.closest('[aria-hidden="true"]')) continue
      if (Math.min(rect.width, rect.height) < 32) {
        smallTargets.push(`${Math.round(rect.width)}×${Math.round(rect.height)}「${(el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 14)}」`)
      }
    }
    return {
      W,
      docWidth: document.documentElement.scrollWidth,
      offRight: offRight.slice(0, 6),
      textClip: textClip.slice(0, 6),
      smallText: smallText.slice(0, 6),
      smallTargets: smallTargets.slice(0, 6),
    }
  })
  check(r.docWidth <= r.W + 1, `${name}：页面无横向溢出（${r.docWidth}/${r.W}）`)
  check(r.offRight.length === 0, `${name}：可见元素无横向越界${r.offRight.length ? ' → ' + r.offRight.join('、') : ''}`)
  check(r.textClip.length === 0, `${name}：中文未被容器裁切${r.textClip.length ? ' → ' + r.textClip.join('、') : ''}`)
  check(r.smallText.length === 0, `${name}：中文均 ≥12px${r.smallText.length ? ' → ' + r.smallText.join('、') : ''}`)
  check(r.smallTargets.length === 0, `${name}：可点元素均 ≥32px${r.smallTargets.length ? ' → ' + r.smallTargets.join('、') : ''}`)
  await page.screenshot({ path: `${SHOTS}/${screenshot}` })
}

for (const vp of [
  { width: 320, height: 720, name: '320x720' },
  { width: 844, height: 390, name: '844x390' },
]) {
  console.log(`\n===== ${vp.name} =====`)
  await resetToPlaying(vp.width, vp.height)

  // 主屏掮客卡：最窄发布宽度下也不能把目的地截掉，更不能把底部容器顶过预算。
  const broker = await page.evaluate(() => {
    const card = document.querySelector('[data-broker-compact]')
    if (!card) return null
    const band = document.querySelector('[data-testid="mobile-context-band"]')
    const bar = document.querySelector('[data-testid="mobile-bottom-bar"]')
    const fixed = bar?.closest('div.fixed')
    const main = document.querySelector('[data-testid="broker-summary-main"]')
    return {
      bandH: band?.getBoundingClientRect().height ?? 0,
      fixedH: fixed?.getBoundingClientRect().height ?? 0,
      clipped: !!main && main.scrollWidth > main.clientWidth + 1,
      text: (main?.textContent || '').trim(),
      doc: document.documentElement.scrollWidth,
    }
  })
  if (broker) {
    check(broker.bandH > 0 && broker.bandH <= 64, `掮客情境带保持紧凑（${broker.bandH.toFixed(0)}px ≤ 64px）`)
    check(broker.fixedH > 0 && broker.fixedH / vp.height < (vp.height < 520 ? 0.45 : 0.4),
      `底部容器未超预算（${((broker.fixedH ?? 0) / vp.height * 100).toFixed(0)}%）`)
    check(!broker.clipped && /→|回/.test(broker.text), `掮客摘要保留目的地（「${broker.text}」）`)
    check(broker.doc === vp.width, `掮客卡没有横向溢出（${broker.doc}/${vp.width}）`)
  }

  // 贸易/港口要看「钱不够」时的禁用原因，从这里起把金币清零。
  await page.evaluate(() => {
    const s = window.__gameStore.getState()
    window.__gameStore.setState({ fleet: { ...s.fleet, gold: 0 } })
    window.__gameStore.getState().setActivePanel('trade')
  })
  await page.waitForSelector('[data-testid="trade-panel"]', { visible: true, timeout: 10000 })
  await audit('贸易面板', `narrow-${vp.name}-trade.png`)
  await clickTestId('trade-panel-close')
  await sleep(250)

  await page.evaluate(() => window.__gameStore.getState().setActivePanel('port'))
  await page.waitForSelector('[data-testid="port-panel"]', { visible: true, timeout: 10000 })
  await audit('港口面板（含禁用原因）', `narrow-${vp.name}-port.png`)
  const services = await page.evaluate(() => {
    const els = [...document.querySelectorAll('[data-service]')]
    const off = els.filter(el => {
      const r = el.getBoundingClientRect()
      return r.width < 1 || r.height < 1 || r.bottom > innerHeight + 1 || r.top < 0
    })
    return { total: els.length, off: off.map(el => el.getAttribute('data-service')) }
  })
  check(services.total >= 5 && services.off.length === 0,
    `港口服务按钮在首屏内（${services.total} 个，屏外：${services.off.join('、') || '无'}）`)

  /*
   * 招募区的价格牌：320 实测「阿尔芒少爷·见习航海士」把雇佣按钮挤到 60px，
   * 「400 金」断成「400 / 金」——价格读成两个数。按钮现在 shrink-0 + nowrap，
   * 这里滚到底逐个量高度：折行的按钮一定高于 44px。
   */
  await page.evaluate(() => {
    const root = document.querySelector('[data-testid="port-panel"]')
    const sc = [...root.querySelectorAll('*')].find(e => e.scrollHeight > e.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(e).overflowY))
    if (sc) sc.scrollTop = sc.scrollHeight
  })
  await sleep(400)
  const prices = await page.evaluate(() => {
    const root = document.querySelector('[data-testid="port-panel"]')
    return [...root.querySelectorAll('button')]
      .filter(b => /^\d+ 金$/.test((b.textContent || '').trim()))
      .map(b => {
        const r = b.getBoundingClientRect()
        return { t: (b.textContent || '').trim(), h: Math.round(r.height) }
      })
  })
  check(prices.length > 0 && prices.every(p => p.h <= 44),
    `招募价格牌不折行（${prices.length} 个，最高 ${prices.length ? Math.max(...prices.map(p => p.h)) : 0}px ≤ 44px）`)
  await clickTestId('port-panel-close')
  await sleep(250)

  /*
   * ---- 航行底栏 ----
   * 2026-12-03 实测 320：第二行（粮/水/士气）右边那枚「按部就班」被挤到
   * x=310~372 —— 只露出 10px，整块状态长期在屏幕外。这一条不需要新判据，
   * 用 audit 的「可见元素无横向越界」就能抓住；缺的只是"没人把船开起来再量"。
   */
  await page.evaluate(async () => {
    /*
     * 直接摆一个"航行中 + 粮水都不够"的状态，而不是真开船 ——
     * 真开船要跑几十秒才到"差 N 天"的区间，而且起点随存档漂。
     * 距离 7600 海里、粮 60 / 水 40：两条警告都会出现，第二行最宽。
     */
    const s = window.__gameStore.getState()
    window.__gameStore.setState({
      gamePhase: 'playing', activePanel: null, showHelp: false, stance: 'steady',
      fleet: { ...s.fleet, gold: 800, currentPortId: null, isSailing: true, day: 20, food: 60, water: 40, morale: 60 },
      currentRoute: { id: -1, fromPortId: 1, toPortId: 6, distance: 7600, dangerLevel: 1, windFavor: 1, phenomenonFactor: 1 },
      routeProgress: 0.12, shipPosition: [23.1, -40],
      pendingVoyage: null, pendingHelm: null, pendingSegment: null,
    })
    window.__mapStore.setState({ viewMode: 'chart', renderMode: '2d', recordsOpen: false })
    for (let i = 0; i < 20 && window.__dialogueStore?.getState?.().scriptId; i++) window.__dialogueStore.getState().skip()
  })
  await sleep(1200)
  const sailing = await page.evaluate(() => window.__gameStore.getState().fleet.isSailing)
  check(sailing, '（前置）船真的在航行')
  await audit('航行底栏', `narrow-${vp.name}-sailing.png`)
  await page.evaluate(() => {
    const s = window.__gameStore.getState()
    window.__gameStore.setState({
      fleet: { ...s.fleet, isSailing: false, currentPortId: 1 },
      currentRoute: null, routeProgress: 0, pendingSegment: null, pendingHelm: null,
    })
  })
  await sleep(300)

  await page.evaluate(async () => {
    const { events } = await import('/Age-of-Discovery/src/data/events.ts')
    const ev = events.find(e => e.choices.some(c => c.miniGame === 'cannon')) ?? events[0]
    window.__gameStore.setState({ currentEvent: null, gamePhase: 'playing', activePanel: null })
    await new Promise(r => setTimeout(r, 120))
    window.__gameStore.setState({ currentEvent: ev, gamePhase: 'event' })
    window.__probeCannonChoice = ev.choices.find(c => c.miniGame === 'cannon')?.text ?? ''
  })
  await page.waitForSelector('[role="dialog"][aria-label^="事件："]', { visible: true, timeout: 10000 })
  await audit('事件卡', `narrow-${vp.name}-event.png`)

  /*
   * 横屏事件卡：整幅插图 + 缎带会把正文和选项全推到折叠线下（实测卡片 636 高、
   * 390 屏一屏只看到插图和标题）。短视口把插图压成 400/74 横幅、缎带缩到 13rem，
   * 正文必须进首屏——这条守的就是"决策信息不能被插画挤出去"。
   */
  if (vp.height < 520) {
    const card = await page.evaluate(() => {
      const root = document.querySelector('[role="dialog"][aria-label^="事件："]')
      const scene = root.querySelector('div[style*="aspect-ratio"]')
      const desc = [...root.querySelectorAll('p')].find(p => (p.textContent || '').trim().length > 18)
      return {
        sceneH: scene ? Math.round(scene.getBoundingClientRect().height) : null,
        descBottom: desc ? Math.round(desc.getBoundingClientRect().bottom) : null,
        vh: innerHeight,
      }
    })
    check(card.sceneH != null && card.sceneH <= 110,
      `横屏事件插图压成横幅（${card.sceneH}px ≤ 110px）`)
    check(card.descBottom != null && card.descBottom <= card.vh,
      `横屏事件正文在首屏内（${card.descBottom} ≤ ${card.vh}）`)
  }

  const choiceText = await page.evaluate(() => window.__probeCannonChoice)
  await clickChoice(choiceText)
  await page.waitForSelector('[data-testid="minigame-panel"]', { visible: true, timeout: 10000 })
  await audit('小游戏开场', `narrow-${vp.name}-minigame-intro.png`)
  await clickTestId('minigame-start')
  await page.waitForSelector('[data-testid="cannon-scene"]', { visible: true, timeout: 10000 })
  await audit('炮战进行中', `narrow-${vp.name}-cannon.png`)
  /*
   * 两艘船不许叠在一起。2026-12-03 实测 320：己舰定宽 160、敌舰 128 居中，
   * 而战场只有 254 宽 —— 重叠 101px，截图里读成"一条船被劈成两半"。
   * 现在尺寸按战场宽度取比例（34% / 28%），254px 时刚好在中间留缝。
   */
  const ships = await page.evaluate(() => {
    const own = document.querySelector('[data-testid="cannon-scene"] img[alt="己舰"]')
    const foe = document.querySelector('[data-testid="cannon-scene"] img[alt="敌舰"]')
    if (!own || !foe) return null
    const a = own.getBoundingClientRect(), b = foe.getBoundingClientRect()
    return {
      ox: Math.round(Math.min(a.right, b.right) - Math.max(a.left, b.left)),
      oy: Math.round(Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)),
      ownW: Math.round(a.width), foeW: Math.round(b.width),
      ownRight: Math.round(a.right), foeLeft: Math.round(b.left),
    }
  })
  // 只有**两个轴同时相交**才算叠在一起：两船上下错开时纵向范围本来就会重叠。
  check(!!ships && !(ships.ox > 4 && ships.oy > 4),
    `炮战：己舰与敌舰不叠在一起（横向重叠 ${ships?.ox}px，己 ${ships?.ownW}px 右缘 ${ships?.ownRight} / 敌 ${ships?.foeW}px 左缘 ${ships?.foeLeft}）`)
  if (vp.height < 520) {
    const controlsVisible = await page.evaluate(() => {
      const ids = ['cannon-scene', 'cannon-fire', 'cannon-brace', 'minigame-exit']
      return ids.every(id => {
        const el = document.querySelector(`[data-testid="${id}"]`)
        if (!el) return false
        const r = el.getBoundingClientRect()
        return r.top >= 0 && r.bottom <= innerHeight + 1
      })
    })
    check(controlsVisible, '横屏炮战：战场、开火、架盾、退出四个关键区同屏可见')
  }
  await clickTestId('minigame-cancel')
  await page.waitForFunction(() => !document.querySelector('[data-testid="minigame-panel"]'), { timeout: 5000 })
  await page.evaluate(() => window.__gameStore.setState({ currentEvent: null, gamePhase: 'playing' }))

/*
 * 航段抉择卡（每段航程开场必经）。之前没有任何巡检碰过它 ——
 * 2026-12-04 实测：844×390 收起时 372（刚好装下），**展开细账后 562**，
 * 金框下边整条在屏幕外、表格被齐腰切开；320×640 也超 28。
 * 现在面板有视口上限 + 正文自身滚动，且只有真能滚时才给渐隐。
 */
{
  await page.evaluate(() => {
    const s = window.__gameStore.getState()
    window.__gameStore.setState({
      gameMode: 'captain', tutorialStep: -1, currentEvent: null, activePanel: null, showHelp: false,
      pendingVoyage: null, pendingHelm: null,
      fleet: { ...s.fleet, gold: 500, currentPortId: null, isSailing: true, day: 40, food: 100, water: 100, morale: 70 },
      currentRoute: { id: -1, fromPortId: 21, toPortId: 12, distance: 2100, dangerLevel: 2, windFavor: 0.81, phenomenonFactor: 1 },
      pendingSegment: { index: 2, total: 4, hazard: '多事之秋', segmentNm: 520, remainingNm: 1200, daysLeft: 11 },
      gamePhase: 'segment',
      stance: 'steady',
    })
    for (let i = 0; i < 20 && window.__dialogueStore?.getState?.().scriptId; i++) window.__dialogueStore.getState().skip()
  })
  await page.waitForFunction(() => /航行方针/.test(document.body.innerText), { timeout: 10000 })
  await sleep(500)

  const seg = async (label) => page.evaluate(() => {
    const shell = [...document.querySelectorAll('div')].find(d => (d.getAttribute('style') || '').includes('border-image'))
    const body = document.querySelector('div.overscroll-contain')
    const cards = [...document.querySelectorAll('button')].filter(b => /抢行|按部就班|谨慎/.test(b.textContent || '')).slice(0, 3)
    const sb = shell?.getBoundingClientRect()
    return {
      shell: sb ? [Math.round(sb.top), Math.round(sb.bottom)] : null,
      fits: !!sb && sb.top >= -1 && sb.bottom <= innerHeight + 1,
      sh: body?.scrollHeight ?? null, ch: body?.clientHeight ?? null,
      mask: body ? (getComputedStyle(body).maskImage || 'none') !== 'none' : null,
      cards: cards.map(c => {
        const r = c.getBoundingClientRect()
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        return { h: Math.round(r.height), t: (c.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 8), hitSelf: !!hit && (hit === c || c.contains(hit)) }
      }),
    }
  })

  const closed = await seg()
  check(closed.fits, `航段抉择：金框完整在屏内（收起 ${closed.shell?.join('~')} / ${vp.height}）`)
  check(closed.cards.length === 3 && closed.cards.every(c => c.h >= 32 && c.hitSelf),
    `航段抉择：三张方针卡都 ≥32 且可点（${closed.cards.map(c => `${c.t}:${c.h}`).join(' ')}）`)
  // 正文滚动区是实现细节：量不到就交给"金框在屏内"那条守，别在这里假红
  if (closed.sh != null) check(closed.mask === false, `航段抉择：装得下时不给渐隐（${closed.sh}/${closed.ch}）`)

  await page.evaluate(() => [...document.querySelectorAll('button')].find(b => /细账/.test(b.textContent || ''))?.click())
  await sleep(400)
  const open = await seg()
  check(open.fits, `航段抉择·细账展开：金框仍在屏内（${open.shell?.join('~')} / ${vp.height}）`)
  const overflow = (open.sh ?? 0) > (open.ch ?? 0) + 2
  if (open.sh != null) {
    check(open.mask === overflow,
      `航段抉择·细账展开：${overflow ? '正文超框时给渐隐' : '装得下时不给渐隐'}（${open.sh}/${open.ch}）`)
  }
  await page.screenshot({ path: `${SHOTS}/narrow-${vp.name}-segment.png` })

  await page.evaluate(() => window.__gameStore.setState({ gamePhase: 'playing', pendingSegment: null, currentRoute: null, fleet: { ...window.__gameStore.getState().fleet, isSailing: false } }))
  await sleep(300)
  }
}

check(errors.length === 0, `全程运行时错误 0 条${errors.length ? ' → ' + errors.slice(0, 3).join(' | ') : ''}`)
console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
await browser.close()
if (fail) process.exit(1)
