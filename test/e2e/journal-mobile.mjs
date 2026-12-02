// 日志页（记事时间轴）在手机上的排版：320 / 390 / 844×390。
// journal-timeline 只跑 1440 与 1024 —— 而这一页的几何是「左边一列日子 + 竖线 + 右边卡片」：
// 320 宽时右卡只剩 224px，展开后还要塞 400:140 的场景图与三条 13px 正文。
// 判据：日子列与竖线不压卡片、展开后正文不被裁、场景图真的加载出来、天折叠可开可关。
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

/** 造一份能看出排版的流水账：5 天、12 条、含长标题与历史注 */
function seed() {
  const mk = (day, id, type, sceneKey, title, choice, desc, note) => ({
    day,
    choiceIndex: 0,
    event: { id, type, sceneKey, title, choices: [{ text: choice }] },
    outcome: {
      probability: 1, goldChange: 40, foodChange: 0, waterChange: 0, moraleChange: 1,
      durabilityChange: 0, crewChange: 0, fameChange: 1,
      description: desc,
      ...(note ? { historicalNote: note } : {}),
    },
  })
  return [
    mk(41, 1, 'discovery', 'dolphin', '海豚群追着船首', '让水手们看个够', '士气 +6，航速没受影响。'),
    mk(40, 2, 'pirate', 'storm', '海盗的快帆从雨幕里钻出来', '迎战', '打退了他们，代价是一块帆布与三名伤员。', '1510 年前后，加勒比的海盗多半是被私掠许可证养出来的。'),
    mk(40, 3, 'market', undefined, '港口的糖价一夜涨了三成', '把舱里那批糖全出掉', '净赚 320 金。'),
    mk(39, 4, 'weather', 'storm', '飓风的边缘擦过航线', '收帆，贴着风眼外侧走', '多花了一天，船体无损。'),
    mk(39, 5, 'discovery', undefined, '一座没标在海图上的小岛', '派小艇绕一圈', '发现浅滩一处，记进册子。'),
    mk(38, 6, 'crew', undefined, '水手长跟二副在甲板上动了手', '各打二十鞭，事情到此为止', '士气 -4，但规矩立住了。'),
    mk(38, 7, 'trade', undefined, '香料群岛的货栈缺人', '临时雇了两个搬运工', '花了 60 金，装船快了半天。'),
    mk(38, 8, 'history', undefined, '一份旧的航海图被递到手上', '收下，回舱里慢慢看', '图上有一条没画完的线。', '这份图出自 1502 年的一次王家测绘。'),
    mk(37, 9, 'faction', undefined, '总督的人在码头等你', '先把礼数做足', '王室声望 +8。'),
    mk(37, 10, 'discovery', 'dolphin', '月光下的鲸群', '熄灯，让它们过去', '船上一夜没睡，士气 +3。'),
    mk(36, 11, 'pirate', undefined, '两艘小船在暗处跟着你', '升满帆甩开', '甩掉了，帆缆磨损 4。'),
    mk(36, 12, 'market', undefined, '有人在酒馆里出高价买你的旧图', '不卖', '那张图还在你的柜子里。'),
  ]
}

async function openJournal(vp) {
  await page.setViewport({
    width: vp.width, height: vp.height,
    isMobile: vp.mobile, hasTouch: vp.mobile, deviceScaleFactor: 1,
  })
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 90000 })
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
  await page.reload({ waitUntil: 'networkidle2', timeout: 90000 })
  await page.waitForFunction(() => !!(window.__gameStore && window.__mapStore), { timeout: 30000 })
  await page.addStyleTag({ content: '[aria-label$="的致辞"]{display:none!important}' })
  const entries = seed()
  await page.evaluate((log) => {
    const s = window.__gameStore.getState()
    window.__gameStore.setState({
      gamePhase: 'playing', gameMode: 'captain', tutorialStep: -1, nation: 'ming',
      currentEvent: null, activePanel: null, showHelp: false,
      pendingVoyage: null, pendingHelm: null, pendingSegment: null,
      eventLog: log,
      fleet: { ...s.fleet, gold: 500, currentPortId: 1, isSailing: false, day: 41, name: '破浪号' },
    })
    window.__mapStore.setState({ viewMode: 'chart', renderMode: '2d', recordsOpen: false })
    window.__mapStore.getState().openLogbook('journal')
  }, entries)
  await page.waitForSelector('[data-testid="logbook-page-journal"]', { visible: true, timeout: 20000 })
  await sleep(700)
}

for (const vp of VIEWPORTS) {
  console.log(`\n===== ${vp.name} =====`)
  await openJournal(vp)

  const r = await page.evaluate(() => {
    const root = document.querySelector('[data-testid="logbook-page-journal"]')
    const axis = root.querySelector('[data-testid="journal-axis"]')
    const ax = axis ? axis.getBoundingClientRect() : null
    const days = [...root.querySelectorAll('[data-testid^="journal-day-"]')]
    const rows = days.map(d => {
      const r = d.getBoundingClientRect()
      return { day: d.getAttribute('data-testid').replace('journal-day-', ''), l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), open: d.getAttribute('aria-expanded') === 'true' }
    })
    // 卡片左缘（天按钮的父级那层 ml-14）
    const card = days[0]?.parentElement
    const cr = card ? card.getBoundingClientRect() : null
    // 日子列：每行容器里那个绝对定位的 w-11（不是卡片，也不是整页的其它 span）
    const rowEl = days[0]?.closest('div.relative')
    const dayLabel = rowEl ? [...rowEl.querySelectorAll(':scope > span')].find(sp => /w-11/.test(sp.className)) : null
    const dl = dayLabel ? dayLabel.getBoundingClientRect() : null
    const clips = []
    const small = []
    for (const el of root.querySelectorAll('*')) {
      const cs = getComputedStyle(el)
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) continue
      const text = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim()
      if (!text || !/[\u3400-\u9fff]/.test(text)) continue
      const rect = el.getBoundingClientRect()
      if (rect.width < 1 || rect.height < 1) continue
      if (el.scrollWidth > el.clientWidth + 1 && /hidden|clip/.test(cs.overflowX + cs.overflow)) {
        clips.push(`「${text.slice(0, 16)}」${el.scrollWidth}>${el.clientWidth}`)
      }
      if (parseFloat(cs.fontSize) < 12) small.push(`${cs.fontSize}「${text.slice(0, 10)}」`)
    }
    return {
      W: innerWidth, H: innerHeight, docWidth: document.documentElement.scrollWidth,
      axis: ax ? { l: Math.round(ax.left), t: Math.round(ax.top), b: Math.round(ax.bottom) } : null,
      rows, cardLeft: cr ? Math.round(cr.left) : null,
      cardW: cr ? Math.round(cr.width) : null,
      dayLabel: dl ? { l: Math.round(dl.left), r: Math.round(dl.right) } : null,
      clips: [...new Set(clips)].slice(0, 5), small: [...new Set(small)].slice(0, 5),
    }
  })

  check(!!r.axis, `${vp.name}：时间轴竖线在（${r.axis?.l}px）`)
  check(r.rows.length === 6, `${vp.name}：按天折叠成 6 行（实际 ${r.rows.length}）`)
  check(r.rows.every(x => x.h >= 32), `${vp.name}：每天一行热区 ≥32px（${r.rows.map(x => x.h).join('/')}）`)
  /* 竖屏默认展开最新一天；横屏（<520 高）刻意不展开 —— 展开一天就占满 390，
     时间轴一天都看不见（见 LogbookScreen 里 openDays 的注释）。 */
  const shouldOpen = vp.height >= 520
  check(shouldOpen ? r.rows.some(x => x.open) : r.rows.every(x => !x.open),
    `${vp.name}：${shouldOpen ? '默认展开最新一天' : '横屏默认全收起，先给时间轴'}（${r.rows.filter(x => x.open).length} 行展开）`)
  // 竖线必须落在「日子列」与「卡片」之间，且不压卡片文字
  check(!!r.axis && !!r.cardLeft && !!r.dayLabel && r.dayLabel.r <= r.axis.l + 1 && r.axis.l <= r.cardLeft,
    `${vp.name}：竖线在日子与卡片之间（日子右缘 ${r.dayLabel?.r} → 线 ${r.axis?.l} → 卡 ${r.cardLeft}）`)
  check(r.clips.length === 0, `${vp.name}：正文没被裁切${r.clips.length ? ' → ' + r.clips.join('、') : ''}`)
  check(r.small.length === 0, `${vp.name}：中文均 ≥12px${r.small.length ? ' → ' + r.small.join('、') : ''}`)
  check(r.docWidth <= r.W + 1, `${vp.name}：无横向溢出（${r.docWidth}/${r.W}）`)
  // 首屏能看到几天
  const inView = r.rows.filter(x => x.t >= 0 && x.t < r.H).length
  check(inView >= 3, `${vp.name}：首屏至少看到 3 天（${inView}/6，卡宽 ${r.cardW}）`)
  console.log('   · 读数', JSON.stringify({ axis: r.axis, card: [r.cardLeft, r.cardW], rows: r.rows.map(x => `${x.day}:${x.h}@${x.t}${x.open ? '*' : ''}`) }))

  // 展开第二天：场景图必须真的加载出来，且不把卡片撑出屏宽
  const second = r.rows.find(x => !x.open)
  if (second) {
    await page.evaluate((d) => {
      document.querySelector(`[data-testid="journal-day-${d}"]`)?.click()
    }, second.day)
    await sleep(700)
    const img = await page.evaluate((d) => {
      const el = document.querySelector(`[data-testid="journal-scene-${d}"]`)
      const box = el?.parentElement?.getBoundingClientRect()
      return {
        exists: !!el,
        loaded: el ? el.naturalWidth > 0 : false,
        box: box ? { w: Math.round(box.width), h: Math.round(box.height) } : null,
        vw: innerWidth,
      }
    }, second.day)
    if (img.exists) {
      check(img.loaded, `${vp.name}：展开那天的场景图加载成功`)
      check(!!img.box && img.box.w <= img.vw, `${vp.name}：场景图不撑出屏宽（${img.box?.w}/${img.vw}，高 ${img.box?.h}）`)
    }
    await page.screenshot({ path: `${SHOTS}/journal-${vp.name}.png` })
    // 再点一次收起来
    await page.evaluate((d) => {
      document.querySelector(`[data-testid="journal-day-${d}"]`)?.click()
    }, second.day)
    await sleep(400)
    const closed = await page.evaluate((d) => document.querySelector(`[data-testid="journal-day-${d}"]`)?.getAttribute('aria-expanded'), second.day)
    check(closed === 'false', `${vp.name}：再点一次能收起来`)
  }

  await page.evaluate(() => window.__mapStore.getState().closeRecords())
  await sleep(300)
}

check(errors.length === 0, `全程运行时错误 0 条${errors.length ? ' → ' + errors.slice(0, 3).join(' | ') : ''}`)
console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
await browser.close()
if (fail) process.exit(1)
