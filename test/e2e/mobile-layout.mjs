// 移动端布局与"自由世界"实测（端到端）
//
// 跑法：先起 dev server，再 `node test/e2e/mobile-layout.mjs`
//
// 为什么要有这个脚本：移动端的问题**单测一个都测不出来**。
// 组件都能渲染、类型都对，但：
//   · 320px 宽的面板塞进 390px 屏 → 横向溢出，右侧被切掉
//   · 底栏三组控件挤在一行 → 挤成一条缝
//   · 侧栏竖排在窄屏上 → 把地图挤没了
//   · 面板的横向滑入动画放进底部抽屉 → 从屏幕左边横着飞进来
// 这些只有拿真浏览器量 DOM 才知道。
//
// 这里验七件事：
//   ① 390×844 视口下**没有任何元素横向溢出**
//   ② 底部标签栏存在、可见、九个入口一个不少
//   ③ 桌面侧栏按钮在移动端不出现（不能两套并存）
//   ④ 点标签 → 底部抽屉升起，宽度不超屏；点遮罩 → 关闭
//   ⑤ 抽屉里的面板内容不横向溢出（面板自带宽度会顶破抽屉）
//   ⑥ 开局可选「参观模式」；参观模式开局的**没有教学遮罩**
//   ⑦ 参观模式的事件卡有「站在一边看」的退路；操舵有「交给水手」的退路
let puppeteer
try {
  puppeteer = (await import('puppeteer-core')).default
} catch {
  puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer.js')).default
}

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const SHOTS = process.env.SHOTS_DIR ?? '.workbuddy/shots'

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message))
page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text().slice(0, 200)) })

// iPhone 14 的逻辑分辨率
const VW = 390
const VH = 844
await page.setViewport({ width: VW, height: VH, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })

await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'networkidle2', timeout: 60000 })
await new Promise(r => setTimeout(r, 2500))

let pass = 0, fail = 0
const check = (ok, msg) => { if (ok) { pass++; console.log('  ✓', msg) } else { fail++; console.log('  ✗', msg) } }
const sleep = ms => new Promise(r => setTimeout(r, ms))

/**
 * 找出所有横向溢出视口的元素。
 *
 * 【为什么要排除 SVG】
 * Leaflet 把整张 GeoJSON 画进一个超大尺寸的 <svg>（世界地图的尺寸），
 * 再由地图容器裁掉。里面的 <g>/<path> 的几何包围盒当然超出视口，
 * 但**屏幕上什么也看不到**——它们被裁掉了。
 * 这类"几何溢出但视觉被裁"的元素一律不算布局问题，
 * 否则这个检查会天天误报，久了就没人看它了。
 */
async function overflowElements() {
  return page.evaluate((vw) => {
    const out = []
    for (const el of document.querySelectorAll('body *')) {
      // SVG 内部元素：几何包围盒 ≠ 可见区域
      if (el instanceof SVGElement) continue
      if (el.closest('.leaflet-pane')) continue
      const cs = getComputedStyle(el)
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue
      if (cs.position === 'fixed' && cs.pointerEvents === 'none') continue
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.height === 0) continue
      // 横向滚动的容器（内部可以更宽）不算溢出
      if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(cs.overflowX)) continue
      if (r.right > vw + 1 || r.left < -1) {
        out.push({
          tag: el.tagName.toLowerCase(),
          cls: (el.className && String(el.className).slice(0, 70)) || '',
          left: Math.round(r.left), right: Math.round(r.right),
        })
      }
    }
    return out.slice(0, 12)
  }, VW)
}

console.log('\n=== 移动端布局（390×844）===')

// --- ① 开局页：无横向溢出 ---
{
  const ov = await overflowElements()
  check(ov.length === 0, `开局页无元素横向溢出（溢出 ${ov.length} 个${ov.length ? '：' + JSON.stringify(ov) : ''}）`)
  const docW = await page.evaluate(() => document.documentElement.scrollWidth)
  check(docW <= VW + 1, `文档宽度 ${docW} ≤ 视口 ${VW}`)
}

// --- ⑥ 开局模式选择 ---
// 开局有 6 页，模式选择在第 4 页——先一路翻到它出现为止。
{
  let found = false
  for (let i = 0; i < 8; i++) {
    if (await page.$('[data-mode]')) { found = true; break }
    const btn = await page.$('.btn-nautical')
    if (!btn) break
    await btn.click()
    await sleep(420)
  }
  check(found, '开局能翻到模式选择页')
  const modeBtns = await page.$$('[data-mode]')
  check(modeBtns.length === 2, `开局有 ${modeBtns.length} 个模式选项（应为 2：船长 / 参观）`)
  const visitor = await page.$('[data-mode="visitor"]')
  check(!!visitor, '存在「参观模式」选项')
  if (visitor) {
    await visitor.click()
    await sleep(150)
    const pressed = await page.$eval('[data-mode="visitor"]', el => el.getAttribute('aria-pressed'))
    check(pressed === 'true', '点一下即选中参观模式')
  }
  await page.screenshot({ path: `${SHOTS}/mobile-intro-mode.png` })
}

// 一路点到底：参观模式开局
{
  for (let i = 0; i < 8; i++) {
    const btn = await page.$('.btn-nautical')
    if (!btn) break
    const text = await btn.evaluate(el => el.textContent?.trim() ?? '')
    await btn.click()
    await sleep(420)
    if (text.includes('启航')) break
  }
  await sleep(1200)
  const phase = await page.evaluate(() => window.__gameStore.getState().gamePhase)
  check(phase === 'playing', `已进入游戏（gamePhase=${phase}）`)
  const mode = await page.evaluate(() => window.__gameStore.getState().gameMode)
  check(mode === 'visitor', `模式为参观模式（${mode}）`)
  const tutStep = await page.evaluate(() => window.__gameStore.getState().tutorialStep)
  check(tutStep === -1, `参观模式不弹教学（tutorialStep=${tutStep}）`)
  const tutMask = await page.$('[data-tut-tip]')
  check(!tutMask, '屏幕上没有教学提示框')

  // 开场致辞是一层全屏模态，会盖住底部标签栏。
  // 触屏没有 Esc 键，所以必须有能点的「跳过」——否则玩家被挡在门外。
  const skipHandle = await page.evaluateHandle(() => {
    const btn = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('跳过这段致辞'))
    return btn ?? null
  })
  const skipEl = skipHandle.asElement()
  check(!!skipEl, '触屏对话有「跳过这段致辞」按钮（没有 Esc 键的替代品）')
  if (skipEl) {
    await skipEl.click()
    await sleep(700)
    const dlg = await page.evaluate(() =>
      !!document.querySelector('[role="dialog"][aria-label*="致辞"]'))
    check(!dlg, '跳过之后对话层消失')
  }
}

// --- ②③ 底部标签栏 ---
{
  const tabBar = await page.$('[data-testid="mobile-tab-bar"]')
  check(!!tabBar, '底部标签栏存在')
  if (tabBar) {
    const box = await tabBar.boundingBox()
    check(!!box && box.y + box.height <= VH + 2, `标签栏完整落在屏幕内（底边 ${box ? Math.round(box.y + box.height) : '?'} ≤ ${VH}）`)
    check(!!box && box.y > VH * 0.7, `标签栏贴在屏幕下沿（顶边 ${box ? Math.round(box.y) : '?'}）`)
    const labels = await page.$$eval('[data-testid="mobile-tab-bar"] button', els => els.map(e => e.getAttribute('aria-label')))
    // 「见闻」已并入航海志的「船长」页：按钮名与页题统一，免得一个东西两个名字
    const want = ['上岸', '舰队', '任务', '日志', '成就', '船长', '港口', '贸易', '造船', '帮助']
    const missing = want.filter(w => !labels.includes(w))
    check(missing.length === 0, `十个入口一个不少（缺：${missing.join('、') || '无'}）`)
  }
  // 桌面侧栏按钮不能与移动端并存
  const desktopSide = await page.$$('[data-tut="fleet"]')
  check(desktopSide.length === 0, `桌面侧栏按钮在移动端不出现（找到 ${desktopSide.length} 个）`)
}

// --- ① 主界面无横向溢出 ---
{
  const ov = await overflowElements()
  check(ov.length === 0, `主界面无元素横向溢出（溢出 ${ov.length} 个${ov.length ? '：' + JSON.stringify(ov) : ''}）`)
  const docW = await page.evaluate(() => document.documentElement.scrollWidth)
  check(docW <= VW + 1, `主界面文档宽度 ${docW} ≤ ${VW}`)
  await page.screenshot({ path: `${SHOTS}/mobile-main.png` })
}

// --- 底部只保留一条情境带 + 紧凑仪表 + 两行导航 ---
{
  await page.evaluate(async () => {
    const m = await import('/Age-of-Discovery/src/utils/dialogue.ts').catch(() => import('/src/utils/dialogue.ts'))
    window.__gameStore.setState({ dialogueSeen: m.DIALOGUE_SCRIPTS.map(x => x.id) })
    const d = window.__dialogueStore
    for (let i = 0; i < 20 && d?.getState?.().scriptId; i++) d.getState().skip()
  })
  await sleep(400)
  const band = await page.evaluate(() => {
    const root = document.querySelector('[data-testid="mobile-context-band"]')
    const bar = document.querySelector('[data-testid="mobile-bottom-bar"]')
    const r = root?.getBoundingClientRect()
    const br = bar?.getBoundingClientRect()
    const fixed = bar?.closest('div.fixed')?.getBoundingClientRect()
    return {
      broker: !!root?.querySelector('[data-broker-compact]'),
      hint: !!root?.querySelector('[data-testid="next-port-hint"]'),
      controls: !!root?.querySelector('[data-testid="voyage-controls"]'),
      height: r?.height ?? 0,
      bottom: r?.bottom ?? 0,
      barTop: br?.top ?? 0,
      fixedHeight: fixed?.height ?? 0,
      vh: innerHeight,
    }
  })
  const count = Number(band.broker) + Number(band.hint) + Number(band.controls)
  check(count === 1, `主屏只有一条情境带（掮客=${band.broker} / 下一站=${band.hint} / 航行=${band.controls}）`)
  check(band.height > 0 && band.height <= 64, `情境带不超过 64px（实测 ${band.height.toFixed(0)}px）`)
  check(band.bottom <= band.barTop + 1, `情境带不压住紧凑底栏（${band.bottom.toFixed(0)} ≤ ${band.barTop.toFixed(0)}）`)
  check(band.fixedHeight / band.vh < 0.4,
    `底部容器低于 40% 屏高（实测 ${(band.fixedHeight / band.vh * 100).toFixed(0)}%）`)

  // 工具抽屉：真实鼠标点开，按钮逐个验命中与 32px 热区。
  const togglePt = await page.evaluate(() => {
    const b = document.querySelector('[data-testid="mobile-utilities-toggle"]')
    if (!b) return null
    const r = b.getBoundingClientRect()
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, hit: !!hit && (hit === b || b.contains(hit)) }
  })
  check(!!togglePt?.hit, '「航行工具」按钮中心真实命中自己')
  if (togglePt?.hit) {
    await page.mouse.click(togglePt.x, togglePt.y)
    await page.waitForSelector('[data-testid="mobile-utilities"]', { timeout: 4000 })
    const drawer = await page.evaluate(() => {
      const root = document.querySelector('[data-testid="mobile-utilities"]')
      const r = root.getBoundingClientRect()
      const buttons = [...root.querySelectorAll('button')].filter(b => {
        const q = b.getBoundingClientRect()
        return q.width > 0 && q.height > 0
      }).map(b => {
        const q = b.getBoundingClientRect()
        const hit = document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2)
        return {
          label: b.getAttribute('aria-label'),
          w: q.width, h: q.height,
          hit: !!hit && (hit === b || b.contains(hit)),
          inView: q.left >= 0 && q.right <= innerWidth && q.top >= 0 && q.bottom <= innerHeight,
        }
      })
      return { rect: { x: r.x, y: r.y, w: r.width, h: r.height }, buttons }
    })
    check(drawer.rect.x >= 0 && drawer.rect.y >= 0 && drawer.rect.x + drawer.rect.w <= VW + 1,
      `工具抽屉完整落在视口内（${drawer.rect.w.toFixed(0)}×${drawer.rect.h.toFixed(0)}）`)
    check(drawer.buttons.every(b => b.w >= 32 && b.h >= 32),
      `抽屉按钮热区全部 ≥32px（${drawer.buttons.map(b => b.label).join('、')}）`)
    check(drawer.buttons.every(b => b.hit && b.inView),
      `抽屉按钮全部真实命中且未被裁切（${drawer.buttons.filter(b => !b.hit || !b.inView).map(b => b.label).join('、') || '无'}）`)

    await page.click('[aria-label="配乐音量"]')
    await sleep(120)
    const volume = await page.evaluate(() => {
      const input = document.querySelector('input[aria-label="配乐音量"]')
      const r = input.getBoundingClientRect()
      const p = input.parentElement.getBoundingClientRect()
      return { h: r.height, inView: p.left >= 0 && p.right <= innerWidth && p.top >= 0 && p.bottom <= innerHeight }
    })
    check(volume.h >= 24 && volume.inView, `音量条热区 ≥24px 且浮层不越界（${volume.h.toFixed(0)}px）`)
    await page.click('[aria-label="收起航行工具"]')
    await page.screenshot({ path: `${SHOTS}/mobile-utilities.png` })
  }
}

// --- 罗盘与天候徽章不能叠在一起 ---
// 桌面端两者是上下排列（罗盘 96px 在 top-14，徽章在 156px）。
// 照搬到手机窄屏就会把徽章压在罗盘盘面上，指针和方位字母全被盖住——
// 只能靠"缩小罗盘 + 徽章排在正下方"来避免。所以这里把关系锁死。
{
  const geo = await page.evaluate(() => {
    const r = el => { const b = el?.getBoundingClientRect(); return b ? { x: b.x, y: b.y, w: b.width, h: b.height } : null }
    return {
      compass: r(document.querySelector('[data-testid="compass"]')),
      badge: r(document.querySelector('[data-testid="weather-badge"]')),
    }
  })
  check(!!geo.compass && !!geo.badge, '罗盘与天候徽章都在场')
  if (geo.compass && geo.badge) {
    const c = geo.compass, w = geo.badge
    const overlapX = Math.min(c.x + c.w, w.x + w.w) - Math.max(c.x, w.x)
    const overlapY = Math.min(c.y + c.h, w.y + w.h) - Math.max(c.y, w.y)
    const overlap = Math.max(0, overlapX) * Math.max(0, overlapY)
    check(overlap === 0, `罗盘与徽章零重叠（重叠面积 ${Math.round(overlap)}px²）`)
    check(w.y >= c.y + c.h, `徽章排在罗盘正下方（罗盘底 ${Math.round(c.y + c.h)} → 徽章顶 ${Math.round(w.y)}）`)
    check(c.x >= 0 && c.y >= 0 && c.x + c.w <= VW && c.y + c.h <= VH, '罗盘完整落在视口内')
    check(w.x >= 0 && w.x + w.w <= VW, `天候徽章完整落在视口内（右缘 ${Math.round(w.x + w.w)} ≤ ${VW}）`)
  }
  await page.screenshot({ path: `${SHOTS}/mobile-topleft.png`, clip: { x: 0, y: 30, width: 240, height: 180 } })
}

// --- 窄屏开局视野必须包含玩家自己的港口 ---
// 地图初始视野写死在大西洋中部 [25,-20]、zoom 5：1440px 桌面下塞维利亚落在
// x=497 还在屏内，390px 手机上只剩约 17° 经度 → 港口标记被推出屏幕，
// 玩家开局看到一片空海，连"我在哪"都不知道。窄屏必须把视野对准玩家自己。
{
  const marker = await page.evaluate(() => {
    const tip = document.querySelector('.port-tooltip')
    const el = document.querySelector('[class*="port-marker-icon"]')
    const t = tip?.getBoundingClientRect()
    const m = el?.getBoundingClientRect()
    return {
      name: tip?.textContent?.trim() ?? null,
      tip: t && { x: t.x, y: t.y, w: t.width, h: t.height },
      marker: m && { x: m.x, y: m.y, w: m.width, h: m.height },
    }
  })
  check(!!marker.tip, '开局视野里有港口标记（塞维利亚）')
  if (marker.tip && marker.marker) {
    check(marker.marker.x >= 0 && marker.marker.x + marker.marker.w <= VW,
      `港口标记横向在视口内（${Math.round(marker.marker.x)} → ${Math.round(marker.marker.x + marker.marker.w)}，视口 ${VW}）`)
    check(marker.marker.y >= 0 && marker.marker.y + marker.marker.h <= VH,
      `港口标记纵向在视口内（${Math.round(marker.marker.y)} → ${Math.round(marker.marker.y + marker.marker.h)}，视口 ${VH}）`)
  }
}

// --- ④⑤ 底部抽屉 ---
{
  const tradeTab = await page.$('[data-testid="mobile-tab-bar"] button[aria-label="贸易"]')
  check(!!tradeTab, '标签栏里有「贸易」入口')
  if (tradeTab) {
    /*
     * 【2026-11-17 口径重写】四块面板从"底部抽屉"改成整屏
     * （与航海志同一种形态，见 components/ui/FullScreenPanel）。
     * 原来这一整段验的是"抽屉升起 / 遮罩 / 把手条"，现在该验的是：
     * 点标签 → 整屏铺满 → 回海图能关。
     *
     * 面板是 React.lazy 的，接在其他脚本后面跑时机器负载高，
     * 600ms 常常不够 —— 轮询 6s，等不到就用真实鼠标再点一次
     * （elementHandle.click 不走命中测试，坐标过期时只静默点空）。
     */
    let panel = null
    for (let attempt = 0; attempt < 2 && !panel; attempt++) {
      if (attempt === 0) await tradeTab.click()
      else {
        const pt = await page.evaluate(() => {
          const b = document.querySelector('[data-testid="mobile-tab-bar"] button[aria-label="贸易"]')
          if (!b) return null
          const r = b.getBoundingClientRect()
          return [r.x + r.width / 2, r.y + r.height / 2]
        })
        if (pt) await page.mouse.click(pt[0], pt[1])
      }
      for (let w = 0; w < 6000; w += 200) {
        panel = await page.$('[data-testid="trade-panel"]')
        if (panel) break
        await sleep(200)
      }
    }
    check(!!panel, '点标签 → 整屏面板出现')
    if (panel) {
      const box = await panel.boundingBox()
      check(!!box && box.width >= VW - 2, `面板铺满屏宽（${box ? Math.round(box.width) : '?'} / ${VW}）`)
      check(!!box && box.width <= VW + 1 && box.y >= -1, '面板不越界')
      const ov = await overflowElements()
      check(ov.length === 0, `面板打开时仍无横向溢出（${ov.length} 个${ov.length ? '：' + JSON.stringify(ov) : ''}）`)
      await page.screenshot({ path: `${SHOTS}/mobile-panel-trade.png` })

      // 关闭：只有一条路（右上「回海图」），但它必须真的能点
      const closeInfo = await page.evaluate(() => {
        const b = document.querySelector('[data-testid="trade-panel-close"]')
        if (!b) return null
        const r = b.getBoundingClientRect()
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
        return { hitSelf: !!(hit && (hit === b || b.contains(hit))), x: r.x + r.width / 2, y: r.y + r.height / 2 }
      })
      check(!!closeInfo, '整屏面板有「回海图」')
      check(!!closeInfo && closeInfo.hitSelf, '「回海图」中心命中自己')
      if (closeInfo?.hitSelf) {
        await page.mouse.click(closeInfo.x, closeInfo.y)
        await sleep(500)
        const still = await page.$('[data-testid="trade-panel"]')
        check(!still, '点「回海图」→ 面板关闭')
      }
    }
  }
}

// --- ⑦ 参观模式的事件退路 + 操舵退路 ---
{
  await page.evaluate(() => {
    const s = window.__gameStore.getState()
    const ev = {
      id: 999, type: 'pirate', title: '测试事件', description: '一条商船挡住了去路。',
      sceneKey: 'pirate', choices: [
        { text: '抢过去', outcomes: [{ goldChange: -10, moraleChange: -5, foodChange: 0, waterChange: 0, durabilityChange: -5, crewChange: 0, weight: 1 }] },
        { text: '绕开', outcomes: [{ goldChange: 0, moraleChange: 0, foodChange: 0, waterChange: 0, durabilityChange: 0, crewChange: 0, weight: 1 }] },
      ],
      triggerCondition: { minDay: 1 },
    }
    window.__gameStore.setState({ currentEvent: ev, gamePhase: 'event' })
    void s
  })
  // EventCard 也是 lazy：负载高时 700ms 挂不上，轮询到按钮出现（最多 6s）
  let observe = []
  for (let w = 0; w < 6000; w += 200) {
    observe = await page.$$eval('button', els => els.map(e => e.textContent?.trim() ?? '').filter(t => t.includes('站在一边看')))
    if (observe.length) break
    await sleep(200)
  }
  check(observe.length === 1, '参观模式的事件卡有「站在一边看」的退路')
  await page.screenshot({ path: `${SHOTS}/mobile-event.png` })

  // 操舵：船长模式才弹；这里直接注入待操舵状态验证退路按钮存在
  await page.evaluate(() => {
    window.__gameStore.setState({
      currentEvent: null,
      gamePhase: 'helm',
      pendingHelm: { segmentIndex: 0 },
      gameMode: 'captain',
      fleet: { ...window.__gameStore.getState().fleet, isSailing: true },
    })
  })
  await sleep(700)
  const skipBtns = await page.$$eval('button', els => els.map(e => e.textContent?.trim() ?? '').filter(t => t.includes('交给水手')))
  check(skipBtns.length >= 1, '操舵界面有「交给水手」的退路')
  await page.screenshot({ path: `${SHOTS}/mobile-helm.png` })
}

// --- 横屏 844×390：底栏必须压成一行，不能吃掉半个屏幕 ---
{
  await page.evaluate(() => {
    const s = window.__gameStore.getState()
    window.__gameStore.setState({
      gamePhase: 'playing', gameMode: 'captain', currentEvent: null,
      activePanel: null, showHelp: false, pendingHelm: null, pendingSegment: null,
      fleet: { ...s.fleet, currentPortId: 1, isSailing: false },
    })
    window.__mapStore.setState({ viewMode: 'chart', recordsOpen: false })
  })
  await page.setViewport({ width: 844, height: 390, isMobile: true, hasTouch: true })
  await sleep(700)
  const land = await page.evaluate(() => {
    const bar = document.querySelector('[data-testid="mobile-bottom-bar"]')
    const tab = document.querySelector('[data-testid="mobile-tab-bar"]')
    const br = bar?.getBoundingClientRect()
    const fixed = bar?.closest('div.fixed')?.getBoundingClientRect()
    return {
      layout: bar?.getAttribute('data-layout'),
      barHeight: br?.height ?? 0,
      rows: tab?.getAttribute('data-rows'),
      fixedHeight: fixed?.height ?? 0,
      vh: innerHeight,
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
    }
  })
  check(land.layout === 'landscape', `横屏底栏切到单行布局（实际 ${land.layout}）`)
  check(land.barHeight <= 56, `横屏底栏高度 ≤56px（实测 ${land.barHeight.toFixed(0)}px）`)
  check(land.rows === '1', '横屏主导航保持单行')
  check(land.fixedHeight / land.vh < 0.45,
    `横屏底部容器低于 45% 屏高（实测 ${(land.fixedHeight / land.vh * 100).toFixed(0)}%）`)
  check(land.scrollW === land.clientW, `横屏无横向溢出（${land.scrollW}/${land.clientW}）`)
  await page.screenshot({ path: `${SHOTS}/mobile-landscape.png` })
}

/*
 * ---- 屏下横幅必须露在底栏之上 ----
 * 390×844 实测（改前）：横幅在 674~748，而"底栏 + 标签栏"从 634 就开始 ——
 * 整条压在木梁下面，手机上「大帆船 入列」这类里程碑反馈**一次都没露出来**。
 * 判据三条，缺一不可：
 *   ① 横幅底边在底栏上沿之上（≤ chromeTop）；
 *   ② 横幅不压掮客卡（卡片贴底、也是近满宽，横幅只抬到底栏之上会整条盖住它）；
 *   ③ 横幅本身有高度（不是被压成 0 的隐形元素）。
 */
{
  await page.evaluate(() => {
    // 必须走 window 钩子：裸路径 import 拿到的是另一个模块实例（见 useFxStore 注释）
    const fx = window.__fxStore
    if (!fx) throw new Error('window.__fxStore 未暴露（dev 钩子丢了？）')
    fx.getState().fx({ kind: 'banner', tone: 'gold', text: '大帆船 入列', sub: '-3200 金' }, 'ship')
  })
  await sleep(500)
  const fx = await page.evaluate(() => {
    const bar = document.querySelector('[data-testid="mobile-bottom-bar"]')
    const tab = document.querySelector('[data-testid="mobile-tab-bar"]')
    const chromeTop = Math.min(...[bar, tab].filter(Boolean).map(e => Math.round(e.getBoundingClientRect().top)))
    const banner = document.querySelector('[data-testid="fx-banner-rack"]')
    const b = banner?.getBoundingClientRect()
    const card = [...document.querySelectorAll('[data-broker-compact], [data-broker-float]')]
      .map(e => e.getBoundingClientRect()).sort((x, y) => y.height - x.height)[0]
    return {
      chromeTop,
      banner: b ? { top: Math.round(b.top), bottom: Math.round(b.bottom), h: Math.round(b.height) } : null,
      cardTop: card ? Math.round(card.top) : null,
    }
  })
  check(!!fx.banner && fx.banner.h > 20, `横幅真的画出来了（${JSON.stringify(fx.banner)}）`)
  check(!!fx.banner && fx.banner.bottom <= fx.chromeTop,
    `横幅在底栏上沿之上（底 ${fx.banner?.bottom} ≤ ${fx.chromeTop}）`)
  check(!!fx.banner && (fx.cardTop === null || fx.banner.bottom <= fx.cardTop),
    `横幅不压掮客卡（底 ${fx.banner?.bottom} ≤ 卡顶 ${fx.cardTop}）`)
}

console.log(`\n移动端实测：${pass} 通过 / ${fail} 失败`)
if (errors.length) {
  console.log('\n页面错误：')
  errors.slice(0, 8).forEach(e => console.log('  ' + e))
}
await browser.close()
if (fail > 0) process.exit(1)
