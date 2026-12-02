// 事件结算屏：数字是这一屏唯一要读的东西
//
// 跑法：先起 dev server，再 `node test/e2e/event-result.mjs`
//
// 【为什么值得一条 e2e】结算屏是玩家唯一会认真看"我付出了什么"的地方。
// 原来每一行都是 12px 的等宽数字 —— 全场最重要的数字用了全屏最小的字号，
// 读起来像收据。这条守三件事：数值够大、行按变化量从大到小、中文名只有一个来源。

let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message))
page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text().slice(0, 160)) })
await page.setViewport({ width: 1440, height: 900 })

let pass = 0, fail = 0
const check = (ok, msg) => {
  if (ok) { pass++; console.log('  ✓', msg) }
  else { fail++; console.log('  ✗ FAIL:', msg) }
}
const until = async (fn, ms = 8000, ...args) => {
  try { await page.waitForFunction(fn, { timeout: ms }, ...args); return true } catch { return false }
}

await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'networkidle2', timeout: 60000 })
check(await until(() => !!window.__gameStore, 20000), 'dev 状态钩子可用')
await page.evaluate(() => {
  window.__gameStore.setState({
    gamePhase: 'playing', tutorialStep: -1, showHelp: false,
    dialogueSeen: ['opening_pilot'], activePanel: null,
  })
  window.__dialogueStore?.getState().skip()
})

// 用一个"一定会掉好几项"的事件：加勒比飓风
await page.evaluate(async () => {
  const imp = (p) => import(`/Age-of-Discovery/src/${p}`).catch(() => import(`/src/${p}`))
  const m = await imp('data/events.ts')
  const ev = m.events.find(x => x.id === 1) ?? m.events[0]
  window.__gameStore.setState({ currentEvent: ev, gamePhase: 'event' })
})
/* 等**选项按钮**真的挂出来（只看 button 数量会早于卡片渲染，点到侧栏上去） */
check(await until(() => [...document.querySelectorAll('button')]
  .some(b => b.getBoundingClientRect().width > 200 && b.innerText.includes('~'))), '事件卡与选项都出现')

/*
 * 选一个**不含小游戏**的选项：小游戏选项会先弹操舵界面（那条路径另有 e2e）。
 * 判据用按钮宽度 >200 且带 `~` 前缀（预览数字），这样不会点到关闭/侧栏上的钮。
 */
const picked = await page.evaluate(() => {
  const btns = [...document.querySelectorAll('button')]
    .filter(b => b.getBoundingClientRect().width > 200 && b.innerText.includes('~'))
  const b = btns[btns.length - 1] ?? btns[0]
  b?.click()
  return b ? b.innerText.replace(/\s+/g, ' ').slice(0, 24) : null
})
check(!!picked, `点到选项（${picked ?? '无'}）`)
check(await until(() => !!document.querySelector('[data-testid="event-delta"]')), '结算屏出现「资源变化」的行')

const rows = await page.evaluate(() => [...document.querySelectorAll('[data-testid="event-delta"]')].map(d => ({
  key: d.getAttribute('data-key'),
  value: Number(d.getAttribute('data-value')),
  size: parseFloat(getComputedStyle(d.lastElementChild).fontSize),
  label: d.firstElementChild.textContent.trim(),
})))
/* 每条判据都带 rows.length 前置：rows 为空时 every() 恒真，会让整段假绿 */
check(rows.length > 0 && rows.every(r => r.value !== 0),
  `列出 ${rows.length} 项变化，且没有 ±0 的行（结算屏不是报表）`)
check(rows.length > 0 && rows.every(r => r.size >= 16),
  `数值字号 ≥16px（最小 ${rows.length ? Math.min(...rows.map(r => r.size)) : '-'}px；原来是 12px）`)
{
  const abs = rows.map(r => Math.abs(r.value))
  const sorted = abs.length > 1 && abs.every((v, i) => i === 0 || abs[i - 1] >= v)
  check(sorted, `按变化量从大到小排（${abs.join(' / ') || '空'}）`)
}
check(rows.some(r => r.label === '耐久') && rows.some(r => r.label === '食物'),
  `中文名来自 RESOURCE_LABEL（看到 ${rows.map(r => r.label).join('、') || '空'}）`)

/* 继续 → 结算屏收起，事件关闭（不能留在"结果"上不动） */
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === '继续')
  b?.click()
})
check(await until(() => !document.querySelector('[data-testid="event-delta"]'), 8000), '点「继续」后结算屏收起')

/* ── 844×390：内容比视口高时，「继续」不能掉出屏 ── */
/*
 * 实测（本轮）：结果内容到 526，而屏只有 390 —— 玩家读完后果找不到出口。
 * 现在短视口把「继续」钉成视口底部的固定条（事件卡带 transform + overflow-hidden，
 * 里面写 fixed 会被当成相对卡片定位，所以那条在 dialog 那一层、z 要压过 80）。
 * 两件事：① 按钮在屏内且真的能点到 ② 滚到底时最后一段正文不被这条盖住。
 */
await page.setViewport({ width: 844, height: 390, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 90000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'networkidle2', timeout: 90000 })
await until(() => !!(window.__gameStore && window.__mapStore))
await page.addStyleTag({ content: '[aria-label$="的致辞"]{display:none!important}' })
await page.evaluate(() => {
  window.__gameStore.setState({ gamePhase: 'event', tutorialStep: -1, showHelp: false, activePanel: null })
  window.__gameStore.getState().setCurrentEvent({
    id: 9923, type: 'weather', sceneKey: 'storm', title: '风暴前的寂静', description: '云压得很低，海面却一丝风也没有。',
    choices: [{ text: '收帆，把船稳住', outcomes: [{ probability: 1, goldChange: 0, foodChange: -6, waterChange: -4, moraleChange: -3, durabilityChange: -12, crewChange: 0, description: '风暴从外侧擦过，桅杆吱呀作响，但船保住了。', historicalNote: '北大西洋的飑线常在数分钟内把风力抬到十级以上。' }] }],
  })
})
await until(() => [...document.querySelectorAll('button')].some(x => /收帆，把船稳住/.test(x.textContent || '')))
await page.evaluate(() => [...document.querySelectorAll('button')].find(x => /收帆，把船稳住/.test(x.textContent || ''))?.click())
check(await until(() => !!document.querySelector('[data-testid="event-result-continue"]')), '844×390：结果页有固定「继续」条')

const bar = await page.evaluate(() => {
  const b = document.querySelector('[data-testid="event-result-continue"]')
  const r = b.getBoundingClientRect()
  const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
  return {
    inView: r.top >= 0 && r.bottom <= innerHeight + 1,
    top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight,
    h: Math.round(r.height),
    hitsSelf: !!hit && (hit === b || b.contains(hit)),
    hitTag: hit ? `${hit.tagName}.${String(hit.className).slice(0, 30)}` : null,
  }
})
check(bar.inView, `844×390：「继续」在屏内（${bar.top}~${bar.bottom}/${bar.vh}）`)
check(bar.h >= 40, `844×390：「继续」热区 ${bar.h}px ≥ 40`)
check(bar.hitsSelf, `844×390：「继续」真的能点到（命中 ${bar.hitTag}）`)

await page.evaluate(() => {
  const dlg = document.querySelector('[role="dialog"][aria-label^="事件："]')
  if (dlg) dlg.scrollTop = dlg.scrollHeight
})
await new Promise(r => setTimeout(r, 400))
const tail = await page.evaluate(() => {
  const dlg = document.querySelector('[role="dialog"][aria-label^="事件："]')
  const inner = dlg.querySelector('[class*="p-3"]') || dlg
  const last = [...inner.querySelectorAll('p')]
    .filter(el => el.getBoundingClientRect().height > 2 && (el.textContent || '').trim()).pop()
  const bar = document.querySelector('[data-testid="event-result-continue"]').getBoundingClientRect()
  const r = last?.getBoundingClientRect()
  return { barTop: Math.round(bar.top), lastBottom: r ? Math.round(r.bottom) : null }
})
check(tail.lastBottom != null && tail.lastBottom <= tail.barTop,
  `844×390：滚到底后最后一段正文不被固定条盖住（${tail.lastBottom} ≤ ${tail.barTop}）`)

/* ── 390×844：长结果（描述 + 历史注 + 船员死亡 + 声望 + 派系）也要有出口 ── */
/*
 * 实测：这条结果把「继续」推到 882，而屏高 844 —— 竖屏同样会掉出去。
 * 现在按"卡片装不下"判定钉底（不是按高度断点），这里守竖屏这一档。
 */
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 90000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'networkidle2', timeout: 90000 })
await until(() => !!(window.__gameStore && window.__mapStore))
await page.addStyleTag({ content: '[aria-label$="的致辞"]{display:none!important}' })
await page.evaluate(() => {
  const s = window.__gameStore.getState()
  window.__gameStore.setState({ gamePhase: 'event', tutorialStep: -1, showHelp: false, activePanel: null,
    fleet: { ...s.fleet, gold: 500, currentPortId: 1, food: 60, water: 60, morale: 60, durabilityCarry: 90 } })
  window.__gameStore.getState().setCurrentEvent({
    id: 9931, type: 'pirate', sceneKey: 'storm', title: '北海巨妖', description: '海面隆起一座小山，触手缠住船舷。',
    choices: [{
      text: '火炮齐射', outcomes: [{
        probability: 1, goldChange: 320, foodChange: -12, waterChange: -8, moraleChange: -9,
        durabilityChange: -45, crewChange: -6, fameChange: 12, factionChange: { crown: 2 }, notoriety: { bold: 1 },
        description: '断腕的巨妖彻底狂怒，桅杆断裂、舷墙粉碎——整艘船像被巨人揉过一遍。你们砍断最后一根触手时，甲板上已经躺了三个人。',
        historicalNote: '北欧传说中的“克拉肯”很可能源自大王乌贼。19 世纪的丹麦生物学家斯滕斯特鲁普首次用科学方法研究了这种巨兽。',
        crewEvent: { member: 'armand', dies: true },
      }],
    }],
  })
})
await until(() => [...document.querySelectorAll('button')].some(x => /火炮齐射/.test(x.textContent || '')))
await page.evaluate(() => [...document.querySelectorAll('button')].find(x => /火炮齐射/.test(x.textContent || ''))?.click())
check(await until(() => !!document.querySelector('[data-testid="event-result-continue"]')), '390×844：长结果也钉出「继续」条')
const portrait = await page.evaluate(() => {
  const b = document.querySelector('[data-testid="event-result-continue"]')
  if (!b) return null
  const r = b.getBoundingClientRect()
  const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
  return { inView: r.top >= 0 && r.bottom <= innerHeight + 1, top: Math.round(r.top), bottom: Math.round(r.bottom), hitsSelf: !!hit && (hit === b || b.contains(hit)) }
})
check(!!portrait?.inView, `390×844：「继续」在屏内（${portrait?.top}~${portrait?.bottom}）`)
check(!!portrait?.hitsSelf, '390×844：「继续」真的能点到')

check(errors.length === 0, `无页面错误${errors.length ? `（${errors.slice(0, 2).join(' | ')}）` : ''}`)
console.log(`\n事件结算屏 e2e：${pass} 通过 / ${fail} 失败`)
await browser.close()
if (fail > 0) process.exit(1)
