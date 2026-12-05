// 全屏面板巡检：舰队 / 造船厂 / 航海志五页 / 帮助，在 320 竖屏、390 竖屏、844 横屏、
// 1024 与 1440 桌面下的真实排版。
// 判据与 narrow-overlay-audit 同源：无横向溢出、中文不被裁、≥12px、可点元素 ≥32px，
// 另外逐面板量「首屏内是否有关键操作」——只测体积不测可操作性等于没测。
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
  { width: 1440, height: 900, name: '1440x900', mobile: false },
]

async function resetToPlaying(vp) {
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
      pendingVoyage: null, pendingHelm: null, pendingSegment: null,
      fleet: { ...s.fleet, gold: 500, currentPortId: 1, isSailing: false },
    })
    window.__mapStore.setState({ viewMode: 'chart', renderMode: '2d', recordsOpen: false })
    for (let i = 0; i < 20 && window.__dialogueStore?.getState?.().scriptId; i++) {
      window.__dialogueStore.getState().skip()
    }
  })
  await page.waitForSelector('[data-testid="map-mode-toggle"]', { visible: true, timeout: 30000 })
  await sleep(450)
}

/**
 * 只查面板自己那一层。
 * 不看整页：地图底栏的 27px 音量/画质开关在桌面是刻意的小控件，
 * 被全屏面板盖住时仍留在 DOM 里，扫整页只会一直报它们（假红）。
 */
async function audit(name, screenshot) {
  const isTouch = await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches)
  await sleep(500)
  const r = await page.evaluate(() => {
    const root = ([...document.querySelectorAll('[data-testid="logbook-screen"], [data-testid$="-panel"]')]
      .filter(el => {
        const r = el.getBoundingClientRect()
        return r.width > innerWidth * 0.8 && r.height > innerHeight * 0.5
      }).pop()) || document.body
    const W = innerWidth, H = innerHeight
    const offRight = [], textClip = [], smallText = [], smallTargets = []
    const directText = el => [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim()
    for (const el of root.querySelectorAll('*')) {
      const cs = getComputedStyle(el)
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) continue
      const rect = el.getBoundingClientRect()
      if (rect.width < 1 || rect.height < 1) continue
      if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= W || rect.top >= H) continue
      if (el.closest('.leaflet-container') || el.closest('[aria-hidden="true"]') || el.closest('[data-allow-overflow]')) continue
      const cls = typeof el.className === 'string' ? el.className : (el.getAttribute('class') || '')
      if (rect.right > W + 1) offRight.push(`${el.tagName}.${cls.slice(0, 24)}@${Math.round(rect.right)}`)
      const text = directText(el)
      if (text && /[\u3400-\u9fff]/.test(text)) {
        const px = parseFloat(cs.fontSize)
        if (px < 12) smallText.push(`${px}px「${text.slice(0, 16)}」`)
        if (el.clientWidth > 0 && /hidden|clip/.test(cs.overflowX + cs.overflow) && el.scrollWidth > el.clientWidth + 1) {
          textClip.push(`「${text.slice(0, 16)}」${el.scrollWidth}>${el.clientWidth}`)
        }
      }
    }
    for (const el of root.querySelectorAll('button, a, [role="button"]')) {
      const cs = getComputedStyle(el)
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) continue
      const rect = el.getBoundingClientRect()
      if (rect.width < 1 || rect.height < 1 || rect.right <= 0 || rect.bottom <= 0 || rect.left >= W || rect.top >= H) continue
      if (el.disabled || el.getAttribute('aria-disabled') === 'true' || el.closest('[aria-hidden="true"]')) continue
      // 行内文字链（整行宽、单行高）是项目里已有的豁免：它们靠整行可点，不靠 32px 方块
      const label = (el.innerText || el.getAttribute('aria-label') || '').trim()
      if (rect.height < 32 && rect.width > W * 0.6 && /^(下一站|看航路)/.test(label)) continue
      if (Math.min(rect.width, rect.height) < 32) {
        smallTargets.push(`${Math.round(rect.width)}×${Math.round(rect.height)}「${(el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 12)}」`)
      }
    }
    // 脚注条里的键盘提示：触屏不该出现「1–8 换面板 / Esc」
    const keyHint = /1–8 换面板/.test(root.innerText || '') || /Esc /.test(root.innerText || '')
    return {
      W, docWidth: document.documentElement.scrollWidth, keyHint,
      offRight: [...new Set(offRight)].slice(0, 6),
      textClip: [...new Set(textClip)].slice(0, 6),
      smallText: [...new Set(smallText)].slice(0, 6),
      smallTargets: [...new Set(smallTargets)].slice(0, 6),
    }
  })
  check(r.docWidth <= r.W + 1, `${name}：页面无横向溢出（${r.docWidth}/${r.W}）`)
  check(r.offRight.length === 0, `${name}：可见元素无横向越界${r.offRight.length ? ' → ' + r.offRight.join('、') : ''}`)
  check(r.textClip.length === 0, `${name}：中文未被容器裁切${r.textClip.length ? ' → ' + r.textClip.join('、') : ''}`)
  check(r.smallText.length === 0, `${name}：中文均 ≥12px${r.smallText.length ? ' → ' + r.smallText.join('、') : ''}`)
  check(r.smallTargets.length === 0, `${name}：可点元素均 ≥32px${r.smallTargets.length ? ' → ' + r.smallTargets.join('、') : ''}`)
  check(isTouch ? !r.keyHint : r.keyHint,
    `${name}：${isTouch ? '触屏脚注不写 1–8 / Esc 键位' : '桌面脚注保留 1–8 / Esc 键位'}（实际 ${r.keyHint}）`)
  if (screenshot) await page.screenshot({ path: `${SHOTS}/${screenshot}` })
}

/** 首屏内（不被滚动容器裁掉）的元素数：用于「关键操作不该藏在折叠线下」 */
async function firstScreen(selector) {
  return page.evaluate(sel => {
    const els = [...document.querySelectorAll(sel)]
    const inView = els.filter(el => {
      const r = el.getBoundingClientRect()
      return r.width > 1 && r.height > 1 && r.top >= -1 && r.bottom <= innerHeight + 1
    })
    return { total: els.length, inView: inView.length }
  }, selector)
}

async function closeVia(testId) {
  await page.evaluate(id => document.querySelector(`[data-testid="${id}"]`)?.click(), testId)
  await sleep(300)
}

for (const vp of VIEWPORTS) {
  console.log(`\n===== ${vp.name} =====`)
  await resetToPlaying(vp)

  // ── 造船厂 ──
  await page.evaluate(() => window.__gameStore.getState().setActivePanel('shipyard'))
  await page.waitForSelector('[data-testid="shipyard-panel"]', { visible: true, timeout: 10000 }).catch(() => {})
  const yardExists = await page.evaluate(() => !!document.querySelector('[data-testid="shipyard-panel"]'))
  if (yardExists) {
    await audit('造船厂', vp.mobile ? `panel-${vp.name}-shipyard.png` : null)
    await closeVia('shipyard-panel-close')
  } else {
    console.log('  · 造船厂未渲染（当前港无大船坞），跳过')
  }

  // ── 舰队 ──
  await page.evaluate(() => window.__gameStore.getState().setActivePanel('fleet'))
  await page.waitForSelector('[data-testid="fleet-panel"]', { visible: true, timeout: 10000 }).catch(() => {})
  if (await page.evaluate(() => !!document.querySelector('[data-testid="fleet-panel"]'))) {
    await audit('舰队', vp.mobile ? `panel-${vp.name}-fleet.png` : null)
    const sail = await page.evaluate(() => {
      const list = [...document.querySelectorAll('[data-testid="fleet-panel"] button')]
        .filter(b => /海里/.test(b.textContent || ''))
      const inView = list.filter(b => {
        const r = b.getBoundingClientRect()
        return r.top >= -1 && r.bottom <= innerHeight + 1 && r.height >= 32
      })
      return { total: list.length, inView: inView.length }
    })
    check(sail.total === 0 || sail.inView >= 1,
      `舰队：至少一条可点的推荐航线在首屏内（${sail.inView}/${sail.total}）`)
    /*
     * 舰队是唯一一块 1024+ 走两栏的面板（左=我的船，右=船只与去处）。
     * 【分栏点 1280 → 1024（2026-12-05）】六视口实测：1024×768 单栏正文
     * 981px、可视 663，要滚 318；两栏后 663/663，**一屏正好放下**。
     * 768×1024 保持单栏（溢 62），那一档正文只有 688 宽，分栏才真的挤。
     * 两条判据都要有区分力：
     *  · 宽屏两栏必须真的并排 —— 只写 grid 类名、容器被 max-w 卡住或
     *    `display:contents` 没被断点覆盖，都会让它悄悄退回单栏（那就是改了个寂寞）；
     *  · 窄屏两个栏容器必须是 `display:contents`（量出来 0×0），
     *    否则它们会变成两块占位空盒，把纵向间距撑开一倍。
     * 另外宽屏必须**一屏放得下**：这一屏拆栏的全部理由就是原来要滚 165px。
     * 容差 4px 是给亚像素行高留的。
     */
    const layout = await page.evaluate(() => {
      const body = document.querySelector('[data-testid="fleet-panel"] .overflow-y-auto.overscroll-contain')
      const cols = [...document.querySelectorAll('[data-testid="fleet-panel"] .contents')]
        .map(c => c.getBoundingClientRect())
      const live = cols.filter(c => c.width > 1 && c.height > 1)
      return {
        over: body ? body.scrollHeight - body.clientHeight : 0,
        colCount: live.length,
        sideBySide: live.length === 2 && live[0].right + 8 <= live[1].left,
      }
    })
    const wide = vp.width >= 1024
    check(wide ? layout.sideBySide : layout.colCount === 0,
      `舰队：${wide ? '两栏并排' : '窄屏栏容器不占位'}（并排=${layout.sideBySide}，占位栏=${layout.colCount}）`)
    check(!wide || layout.over <= 4,
      `舰队：${vp.name} 一屏放得下（纵向溢出 ${layout.over}px）`)
    /*
     * 船况两行的「可撑 N 天」必须能读出差别。
     * 原来两条都走 formatSupplyDays 的默认 30 天截断：120 份与 140 份
     * 显示成同一句「可撑 30+ 天」—— 而这一行的用处正是"跟右边约 40 天对照"。
     * 判据落在屏幕上：两行的字必须不同，且都不含「30+」。
     */
    await page.evaluate(() => {
      const s = window.__gameStore.getState()
      window.__gameStore.setState({ fleet: { ...s.fleet, food: 120, water: 140 } })
    })
    await sleep(250)
    const hints = await page.evaluate(() => [...document.querySelectorAll('[data-testid="fleet-panel"] [data-testid="resource-hint"]')]
      .map(el => `${el.getAttribute('data-hint-label')}=${(el.textContent || '').trim()}`))
    // 只比"有字"的那几行：士气/船员/耐久 本来就没有提示（列留空是为了轨道对齐）
    const filled = hints.filter(h => h.split('=')[1])
    const hintVals = filled.map(h => h.split('=')[1])
    check(filled.length === 2 && new Set(hintVals).size === 2 && !hintVals.some(v => /30\+/.test(v)),
      `舰队：船况两行的天数能读出差别（${hints.join(' ')}）`)
    /*
     * 在港时也必须按**出海**的速率折算：food=120 若按在港 1/4 消耗显示"可撑 120 天"，
     * 玩家选了 40 天航线，离港第二天就翻倍吃 —— 正好高估一倍。
     * 判据：每一行的天数必须**小于**库存份数（1 份/天是理论最大值，实际至少 2 份/天）。
     * 旧实现里 food=120 恰好等于 120 → 红。
     */
    const daysUnderStock = filled.every(h => {
      const n = Number((h.split('=')[1].match(/\d+/) || [0])[0])
      const stock = h.startsWith('食物') ? 120 : 140
      return n > 0 && n < stock
    })
    check(daysUnderStock, `舰队：在港也按航行速率算天数（${filled.join(' ')}，库存 120/140）`)
    await closeVia('fleet-panel-close')
  }

  // ── 航海志五页 ──
  for (const tab of ['task', 'journal', 'atlas', 'achievement', 'rival']) {
    await page.evaluate(t => window.__mapStore.getState().openLogbook(t), tab)
    await page.waitForSelector('[data-testid="logbook-screen"]', { visible: true, timeout: 10000 })
    await audit(`航海志·${tab}`, vp.mobile && (tab === 'task' || tab === 'atlas') ? `panel-${vp.name}-log-${tab}.png` : null)
    // 页签本身必须能切：每一枚都在首屏内且热区够
    const tabs = await page.evaluate(() => {
      const els = [...document.querySelectorAll('[data-testid="logbook-screen"] [data-testid^="logbook-tab-"]')]
      return els.map(el => {
        const r = el.getBoundingClientRect()
        return {
          key: (el.getAttribute('data-testid') || '').replace('logbook-tab-', ''),
          w: Math.round(r.width), h: Math.round(r.height),
          inView: r.top >= -1 && r.bottom <= innerHeight + 1,
        }
      })
    })
    check(tabs.length >= 5 && tabs.every(t => t.inView && Math.min(t.w, t.h) >= 32),
      `航海志·${tab}：五枚页签都在首屏且 ≥32px（${tabs.map(t => `${t.key}${t.inView ? '' : '✗'}${Math.min(t.w, t.h)}`).join(' ')}）`)
    await page.evaluate(() => window.__mapStore.getState().closeRecords())
    await sleep(250)
  }

  // ── 帮助 ──
  await page.evaluate(() => window.__gameStore.getState().setShowHelp(true))
  await page.waitForSelector('[data-testid="help-panel"]', { visible: true, timeout: 10000 }).catch(() => {})
  if (await page.evaluate(() => !!document.querySelector('[data-testid="help-panel"]'))) {
    await audit('帮助', vp.mobile ? `panel-${vp.name}-help.png` : null)
    await page.evaluate(() => window.__gameStore.getState().setShowHelp(false))
    await sleep(250)
  }
}

check(errors.length === 0, `全程运行时错误 0 条${errors.length ? ' → ' + errors.slice(0, 3).join(' | ') : ''}`)
console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
await browser.close()
if (fail) process.exit(1)
