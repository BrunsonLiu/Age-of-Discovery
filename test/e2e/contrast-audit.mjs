// 文字对比度审计：屏幕上每一段可见文字，实际读起来够不够清楚
//
// 跑法：先起 dev server，再 `node test/e2e/contrast-audit.mjs [--vw=1440 --vh=900]`
//
// 【为什么必须用截图像素，不能只读 CSS】
// 背景几乎从来不是单一色：面板是半透明叠在地图上、文字底下可能压着贴图/渐变、
// 元素还可能带 backdrop-filter。顺着 DOM 往上找第一个不透明的 background-color，
// 拿到的是"某个祖先的色值"，不是**文字背后那块像素真实是什么**。
// 所以这里：截图 → 对每段文字的矩形统计像素直方图 → 取众数当背景色。
// 文字像素只占矩形的一小部分，众数稳定落在背景上；抗锯齿的边缘像素因为量化
// 到每通道 8 级而被归并，不会污染众数。
//
// 判据用 WCAG AA：
//   · 正文           ≥ 4.5:1
//   · 大字（≥18px，或 ≥14px 且 bold）≥ 3:1
//
// 输出按"最差优先"排序，并附带该文字所在区域，便于定位。

let puppeteer
try { puppeteer = (await import('puppeteer-core')).default } catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer.js')).default }
const { readFileSync, mkdirSync } = await import('node:fs')

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const argOf = (k) => { const h = process.argv.find(a => a.startsWith(`--${k}=`)); return h ? h.split('=')[1] : undefined }
const VW = Number(argOf('vw') ?? 1440)
const VH = Number(argOf('vh') ?? 900)
/** 可选：先打开某个面板再审计（--panel=port） */
const PANEL = argOf('panel')
/**
 * 可选：打开航海志的某一页再审计（--book=atlas）。
 * 册子走的是 openLogbook(tab)，不是侧栏 data-tut，所以 --panel 点不到它；
 * 五页各有自己的深色底 + 小字（勋章说明、座次表角标、日志时间轴），
 * 必须逐页单独量 —— 主界面的结论不能代替。
 */
const BOOK = argOf('book')
/** 可选：切到岸上视角再审计（--harbor）。岸上是整屏深褐 + 半透明板，
 *  不能用主界面的结论代替，必须单独跑一遍像素直方图。
 *
 *  【2026-12-06 起要按港口跑】岸上背景从"伊比利亚三港共用一张"变成"按港一图"
 *  （18 张，263~387KB，明暗差别很大：哈瓦那/开普敦是亮沙滩与雪山，蒙巴萨/澳门
 *  是白石墙）。港名卡与「在城里」板都是半透明的，同一段奶油字压在亮图上会掉档。
 *  所以加 `--port=<id>`：只在岸上模式生效，不改港口就仍是默认港。 */
const HARBOR = process.argv.includes('--harbor')
const HARBOR_PORT = Number(argOf('port') ?? 6)
/**
 * 可选：切到船上视角再审计（--deck）。
 * HUD 直接压在 3D 的天空与海面上（左上一块"船上 · 贴着海面"、
 * 顶部两个按钮、底部一行快捷键），底色随镜头在 0.1~1.0 之间漂 ——
 * 主界面（几乎恒定的深色海图）的结论不能代替它，必须单独跑一遍。
 */
const DECK = process.argv.includes('--deck')
/**
 * 可选：进船上视角后**再站上甲板**（--deck-walk）。
 * 站着走动时 HUD 上的字最多（货舱/载重/航速/下一步天数 + 底部两行提示），
 * 而它们全都压在海面或船板上 —— 只审"贴着海面"那一态不够。
 * 这一态还带船长室分支（进舱后 HUD 改口成「船长室 · 海图桌」），也必须算进去。
 */
const DECK_WALK = process.argv.includes('--deck-walk')
const DECK_ANY = DECK || DECK_WALK
/**
 * 可选：切到 3D 海图（--map3d）。
 * 同一套 HUD（顶栏/侧栏/船卡/航线提示）压在**3D 的海面与天空**上，
 * 而不是几乎恒定的深色羊皮纸底 —— 深底上过关的金字在亮海面上会掉到 2:1 上下。
 * 主界面的结论不能代替它，必须单独跑一遍。
 */
const MAP3D = process.argv.includes('--map3d')
/** 可选：即使 0 未达标也列出最弱的 25 段（--all）。
 *  只有 fails 才打印的老逻辑会让"刚好 4.6:1"这类临界值隐身——
 *  调背景亮度时恰恰需要看这些临界项有没有被推下去。 */
const SHOW_ALL = process.argv.includes('--all')
/** 可选：以参观模式审计（--mode=visitor）。参观模式多一枚顶栏「参观」标识、
 *  少了教程，是第二套界面，此前从未被单独审计过。 */
const MODE = argOf('mode')
/**
 * 可选：先打开地图上的一个决策浮层再审计（--overlay=plan|helm|segment）。
 *
 * 这三个浮层（出航计划 / 航段抉择 / 操舵）都不在侧栏，`--panel` 的
 * `data-tut` 点不到它们；它们各自还有一套状态机（pendingVoyage / pendingHelm /
 * pendingSegment），所以此前一直没被量过 —— 而它们是 `text-danger-400` 最密集的
 * 三块屏（逆风倍率、危险星级、补给不足、士气负值…）。
 *
 * 【为什么走真实动作而不是手写 state】手写 `{pendingHelm:{...}}` 只能证明
 * "组件能画出来"，证明不了"玩家点进去看到的那个底色与字号"——那正是要量的东西。
 * 这里按玩家的路径走：sailToWaypoint（计划浮现 + A* 算完）→ confirmDeparture
 * （真正升帆）→ requestHelm / openStancePicker。
 */
const OVERLAY = argOf('overlay')
/**
 * 可选：只列出**计算色恰好是 danger-400** 的那几段（--danger）。
 * `fails` 只打印最差的 25 段，而这一轮要回答的是"`danger-400` 在这块底上够不够"，
 * 过线的那些也必须列出来 —— 否则"没出现在失败列表里"会被误读成"没量过"。
 */
const ONLY_DANGER = process.argv.includes('--danger')
/**
 * 可选：把所有阵营声望写成同一个值再审计（--rep=-60）。
 * 港口/舰队的「四方态度」只有在敌对档才会变成红字（`att.tone === 'bad'`），
 * 平时跑面板审计根本碰不到那一支 —— 而未达标恰恰藏在这些"要有特定状态才会红"的分支里。
 * 这是整套审计最容易漏掉的一类盲区：**没渲染 ≠ 没问题**。
 */
const REP = argOf('rep')
/**
 * 可选：飘字落在哪儿（--fx-at=auto|deep|x,y）。
 *
 * 【为什么需要这个开关】兑现层的飘字是全项目唯一**没有底**的文字：
 * 同一句「无法买入」可能落在深海上，也可能落在北非那片羊皮纸色的亮陆地上。
 * 底衬是固定的 `bg-black/75`，所以**底下越亮，压完越亮，对比越低** ——
 * 最坏位置就是全图最亮的那片陆地。第一次量到 5.05:1 时飘字恰好落在一片
 * 深蓝近黑的岸线上（底是 rgb(20,25,28)），那是**较易**的位置，
 * 拿它当结论等于挑了对自己有利的样本。
 * 现在默认 `auto`：清屏后先拍一张无飘字的海图，扫出最亮的成片区域再落字；
 * `deep` 取最暗处做对照（验证"越亮越糟"这个方向）；`x,y` 直接指定百分比。
 */
const FX_AT = argOf('fx-at')

mkdirSync('.workbuddy/shots', { recursive: true })

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
await page.setViewport({ width: VW, height: VH })
await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'networkidle2', timeout: 60000 })
await sleep(2500)

const clickIn = (o, t) => page.evaluate((o, t) => {
  const ov = [...document.querySelectorAll('div.fixed.inset-0, div[role=dialog]')].find(x => new RegExp(o).test(x.textContent || ''))
  const btn = ov && [...ov.querySelectorAll('button')].find(x => new RegExp(t).test(x.textContent || ''))
  if (btn) btn.click()
}, o, t)

/**
 * 给飘字挑落点（见 `--fx-at`）。
 *
 * 为什么不写死坐标：海图随船位平移缩放，写死一个 (x,y) 下一轮就不一定压在亮陆地上，
 * 而"5.05:1"这种结论只在当时那个位置上成立。扫像素的结果每轮都是**当时**最亮的成片区域，
 * 结论才可复现。
 * 也不取单点最亮：岛名、等高线、港口图标都是细碎的亮点，取单点等于拿噪点当背景；
 * 这里取 80×80 窗口的均值最高处，落点是"一片"而不是"一个像素"。
 */
async function fxSpot(page, mode) {
  if (mode && mode !== 'auto' && mode !== 'deep') {
    const [x, y] = mode.split(',').map(Number)
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new Error(`--fx-at=${mode} 解析不了，写 auto / deep / x,y（百分比）`)
    }
    return { x, y, px: null, rgb: null, avg: null, note: '指定坐标' }
  }
  const b64 = await page.screenshot({ encoding: 'base64' })
  return page.evaluate(async (b64, mode, VW, VH) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode()
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0)
    const d = g.getImageData(0, 0, img.width, img.height).data
    const W = img.width
    const lin = (v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4) }
    const lum = (i) => 0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2])
    // 只在地图能落字的那块里找：左右两头是侧栏 / 按钮堆，漂字不会飘到那儿去
    const X0 = Math.round(VW * 0.16), X1 = Math.round(VW * 0.84)
    const Y0 = Math.round(VH * 0.10), Y1 = Math.round(VH * 0.88)
    const BOX = 40
    let best = null
    for (let y = Y0; y < Y1; y += 10) {
      for (let x = X0; x < X1; x += 10) {
        let s = 0, n = 0
        for (let dy = -BOX; dy <= BOX; dy += 8) {
          for (let dx = -BOX; dx <= BOX; dx += 8) {
            const v = lum(((y + dy) * W + (x + dx)) * 4)
            s += mode === 'deep' ? 1 - v : v
            n++
          }
        }
        const avg = s / n
        if (!best || avg > best.avg) best = { x, y, avg }
      }
    }
    const i = (best.y * W + best.x) * 4
    return {
      x: +(best.x / VW * 100).toFixed(2),
      y: +(best.y / VH * 100).toFixed(2),
      px: [best.x, best.y],
      rgb: [d[i], d[i + 1], d[i + 2]],
      avg: +best.avg.toFixed(3),
      note: mode === 'deep' ? '最暗处（对照）' : '最亮处（最坏位置）',
    }
  }, b64, mode ?? 'auto', VW, VH)
}
for (const [a, c] of [['翻开日志', '翻开日志'], ['塞维利亚港', '继续']]) { await clickIn(a, c); await sleep(450) }
await page.evaluate(() => document.querySelector('button[data-mode="captain"]')?.click()); await sleep(400)
await clickIn('你想怎么玩', '继续'); await sleep(700)
await page.evaluate(() => {
  const o = [...document.querySelectorAll('div.fixed.inset-0')].find(x => /选择你的天赋/.test(x.textContent || ''))
  if (!o) return
  ;[...o.querySelectorAll('button')].filter(b => /商界血脉|铁壁舰长|魅力领袖|天生探险家|随船医生/.test(b.textContent || ''))[0]?.click()
}); await sleep(400)
await clickIn('选择你的天赋', '启航'); await sleep(1500)
await clickIn('跳过引导', '跳过引导'); await sleep(400)
await page.keyboard.press('Escape'); await sleep(400)
await page.keyboard.press('Escape'); await sleep(800)

if (REP != null) {
  await page.evaluate((v) => {
    const s0 = window.__gameStore.getState()
    const next = { ...s0.factionRep }
    for (const k of Object.keys(next)) next[k] = v
    window.__gameStore.setState({ factionRep: next })
  }, Number(REP))
  await sleep(300)
}

if (MODE === 'visitor') {
  // 只改状态、不重走开局：审的是主界面那套 HUD，与怎么进来无关。
  // 参观模式比船长模式多一枚顶栏「参观」标识，这是新加的常驻文字，必须审。
  await page.evaluate(() => {
    window.__gameStore.setState({ gameMode: 'visitor', tutorialStep: -1, gamePhase: 'playing', activePanel: null })
    window.__dialogueStore?.getState?.().skip?.()
  })
  await sleep(900)
}

if (HARBOR) {
  await page.evaluate((PORT_ID) => {
    const s0 = window.__gameStore.getState()
    window.__gameStore.setState({
      fleet: { ...s0.fleet, currentPortId: PORT_ID, isSailing: false },
      activePanel: null,
      logbook: [{
        id: 'contrast-probe', kind: 'arrival', day: 3, portId: 6,
        title: '靠岸 · 塞维利亚', text: '教堂的钟比船上的更准，账房先生比水手还忙。',
        aside: '码头上晒着糖，空气里全是甜味和焦油味。',
        hint: '酒馆里有人提起西边还有一处没去过的港。',
        targetPortId: 1, read: true,
      }],
    })
    window.__mapStore.getState().setViewMode('harbor')
  }, HARBOR_PORT)
  await sleep(900)
} else if (MAP3D) {
  await page.evaluate(() => {
    const d = window.__dialogueStore
    for (let i = 0; i < 12 && d?.getState?.().scriptId; i++) d.getState().skip()
    window.__gameStore.setState({ showHelp: false, activePanel: null })
    window.__mapStore.getState().setRenderMode('3d')
  })
  await page.waitForFunction(() => !!document.querySelector('[data-testid=chart-layer] canvas'), { timeout: 60000 })
  // 3D 板首次挂载要编译着色器，再等它把首帧画出来
  await sleep(3600)
} else if (DECK_ANY) {
  await page.evaluate(() => {
    const d = window.__dialogueStore
    for (let i = 0; i < 12 && d?.getState?.().scriptId; i++) d.getState().skip()
    window.__gameStore.setState({ showHelp: false, activePanel: null })
    window.__mapStore.getState().setDeckView(true)
  })
  // 首次进这个视角要编译 98 个着色器程序，2 秒上下；等覆盖层自己撤掉再截
  await page.waitForFunction(() => !!document.querySelector('[data-testid=deck-view]'), { timeout: 60000 })
  await page.waitForFunction(() => !document.querySelector('[data-testid=deck-booting]'), { timeout: 60000 }).catch(() => {})
  await sleep(2600)
  if (DECK_WALK) {
    await page.waitForFunction(() => !!document.querySelector('[data-testid=deck-walk-toggle]'), { timeout: 20000 })
    await page.evaluate(() => document.querySelector('[data-testid=deck-walk-toggle]').click())
    // 站上甲板要等模型/相机就位：判据是底部那行走动提示真的挂出来
    await page.waitForFunction(() => !!document.querySelector('[data-testid=deck-walk-hint]'), { timeout: 30000 })
    await sleep(1500)
  }
} else if (PANEL === 'event') {
  /*
   * 航海日志（左栏）没有 data-tut，而且平时是空的 —— 要先塞几条记录才有字可审。
   * 直接写 eventLog 而不是走事件流程：这一步只是为了"让面板里有典型的文字"，
   * 内容取自真实事件的样子（日期 + 标题 + 我选了 + 结果 + 史实小注）。
   */
  await page.evaluate(() => {
    const mk = (day, type, title, choice, desc, note, o) => ({
      event: { id: 9000 + day, title, type, choices: [{ text: choice, outcomes: [] }] },
      choiceIndex: 0,
      day,
      outcome: {
        probability: 1, goldChange: 0, foodChange: 0, waterChange: 0, moraleChange: 0,
        durabilityChange: 0, crewChange: 0, description: desc, historicalNote: note, ...o,
      },
    })
    window.__gameStore.setState({
      eventLog: [
        mk(2, 'discovery', '一片没有名字的海岸', '靠近看看', '礁石上晒着鱼干，没有人。', '大航海时代的探险者常在未标注海岸留下补给点。', { goldChange: 20 }),
        mk(3, 'festival', '水手的节日', '让他们闹一晚', '甲板上有人拉起了手风琴。', '船上的节庆是维持士气的少数手段之一。', { moraleChange: 8 }),
        mk(3, 'storm', '风暴来了', '顶着风走', '帆被撕开，索具在风里尖叫。', '十七世纪帆船在风暴中最常见的损失是帆与桅。', { durabilityChange: -12, crewChange: -1 }),
      ],
    })
    window.__gameStore.getState().setActivePanel('event')
  })
  await sleep(900)
} else if (BOOK) {
  /*
   * 航海志走的是 openLogbook(tab)，不是侧栏的 data-tut —— 用 --panel 点不到它。
   * 五页各有自己的深色底与小字（勋章说明、座次表角标、日志时间轴、见闻板），
   * 必须逐页单独量：主界面的结论不能代替册子。
   */
  await page.evaluate((t) => {
    const d = window.__dialogueStore
    for (let i = 0; i < 12 && d?.getState?.().scriptId; i++) d.getState().skip()
    window.__gameStore.setState({ showHelp: false, activePanel: null })
    window.__mapStore.getState().openLogbook(t)
  }, BOOK)
  await sleep(1100)
} else if (PANEL) {
  await page.evaluate((t) => document.querySelector(`[data-tut="${t}"]`)?.click(), PANEL)
  await sleep(900)
} else if (OVERLAY === 'event-cannon') {
  /*
   * 炮战小游戏：MiniGameOverlay 由 EventCard 的**局部 state** 拉起，
   * 没有 store 开关 —— 只能选一个带 `miniGame: 'cannon'` 的选项走真实路径。
   * 「落水 0」那一格是 `text-danger-400`，12px，量它是不是读得清。
   */
  await page.evaluate(async () => {
    const d = window.__dialogueStore
    for (let i = 0; i < 12 && d?.getState?.().scriptId; i++) d.getState().skip()
    const { events } = await import('/Age-of-Discovery/src/data/events.ts')
    const e = events.find((x) => (x.choices ?? []).some((c) => c.miniGame === 'cannon'))
    if (!e) throw new Error('没有带 cannon 的事件，先查 data/events.ts')
    // 选项按钮上印的是事件自己的文案（不一定是「迎战」）：从数据里取那一条的 text 来点，
    // 以后改文案或调换 cannon 事件顺序就不会再找不到按钮。
    const cannonChoice = e.choices.find((c) => c.miniGame === 'cannon')
    window.__cannonChoiceText = cannonChoice.text
    window.__gameStore.setState({
      showHelp: false, activePanel: null, tutorialStep: -1,
      gamePhase: 'event', currentEvent: e, choiceIndex: null,
    })
  })
  await page.waitForFunction(() => !!document.querySelector('[data-testid="event-description"]'), { timeout: 30000 })
  await sleep(900)
  const clickedCannon = await page.evaluate(() => {
    const want = window.__cannonChoiceText
    const b = [...document.querySelectorAll('button')].find((x) => (x.textContent || '').includes(want))
    if (!b) return false
    b.click()
    return true
  })
  if (!clickedCannon) throw new Error('事件卡上没找到 cannon 选项按钮')
  await page.waitForFunction(() => !!document.querySelector('[data-testid="minigame-start"]'), { timeout: 30000 })
  await sleep(600)
  /*
   * 小游戏有 intro / running / done 三段，`落水 N` 只在 running 段存在 ——
   * 只等到面板出现就截图，量到的是介绍屏，danger-400 那一格根本没进画面。
   */
  await page.evaluate(() => document.querySelector('[data-testid="minigame-start"]')?.click())
  await page.waitForFunction(() => !!document.querySelector('[data-testid="cannon-misses"]'), { timeout: 30000 })
  await sleep(900)
} else if (OVERLAY === 'fx') {
  /*
   * 兑现层的飘字（`TONE_TEXT.danger`）。它没有面板底，字直接压在海图/面板上
   * —— 这正是"底色决定一切"最极端的一处。`text-lg font-bold` 是 18px，
   * 按 AA 门槛只需 3.0，所以要实测而不是按正文 4.5 一刀切。
   *
   * 【必须先清屏、再挑落点、最后落字】
   * 第一版是一条 `fx({...})` 打出去，位置取组件默认的 50±5% / 44%（带随机），
   * 于是「同一句字」每次压在完全不同的背景上 —— 量到 5.05:1 那次底下是
   * rgb(20,25,28) 的深岸线，是最**容易**的位置之一。这种数字不能当结论。
   * 现在：清屏 → 拍一张无飘字的海图 → 扫最亮的成片区域 → 把飘字钉在那儿。
   */
  await page.evaluate(() => {
    const d = window.__dialogueStore
    for (let i = 0; i < 12 && d?.getState?.().scriptId; i++) d.getState().skip()
    window.__gameStore.setState({ showHelp: false, activePanel: null })
  })
  await sleep(700)
  const spot = await fxSpot(page, FX_AT)
  await page.evaluate((s) => {
    // 必须走 window 钩子：裸路径 import 拿到的是另一个模块实例（见 useFxStore 注释）
    const fx = window.__fxStore
    if (!fx) throw new Error('window.__fxStore 未暴露（dev 钩子丢了？）')
    fx.getState().fx({
      kind: 'float', tone: 'danger', text: '无法买入',
      sub: '金币不足、货舱已满或库存不足',
      x: s.x, y: s.y,
    })
  }, spot)
  console.log(`\n  飘字落点 ${spot.note}：(${spot.x}%, ${spot.y}%)`
    + (spot.px ? ` = 像素 (${spot.px[0]},${spot.px[1]}) rgb(${spot.rgb.join(',')}) 窗口均值亮度 ${spot.avg}` : ''))
  /*
   * 【动画层必须冻结再量，否则量的是两个瞬间】
   * 飘字是一条 1600ms 的位移动画（0% opacity 0 → 70% 到位 → 100% 消失）。
   * 审计是"先 page.screenshot 截像素，再 page.evaluate 收 rect"两步：
   * 实测这两步之间差了近 1 秒 —— 截图里飘字还停在起始关键帧（几乎透明的鬼影，
   * 位置比终点低 48px），而 rect 已经收在终点。于是取样框整个落在底衬**外面**，
   * 「底」被量成海面本色 rgb(73,94,106)，得出 1.94:1 的假红。
   * 把动画停掉、固定在 translate(-50%,-50%) + opacity 1：
   * 这时它恰好停在挑好的 (x,y) 上，rect 与像素说的是同一件事。
   * 顺带 `onAnimationEnd` 也不会触发，飘字不会在收 rect 的中途消失。
   */
  await page.evaluate(() => {
    const s = document.createElement('style')
    s.id = 'fx-freeze'
    s.textContent = '.animate-float-up{animation:none!important;opacity:1!important;transform:translate(-50%,-50%)!important}'
    document.head.appendChild(s)
  })
  await sleep(120)
} else if (OVERLAY) {
  /*
   * 出港 → 拿到 currentRoute → 召唤浮层。三段都必须真走：
   * `sailToWaypoint` 是"两段走"的（先写 route: null，A* 算完才补上），
   * 面板在 route 为 null 时只画"正在测算"，量到的是空白底 ——
   * 必须等 `pendingVoyage.route` 有值再截。
   */
  await page.evaluate(async () => {
    const d = window.__dialogueStore
    for (let i = 0; i < 12 && d?.getState?.().scriptId; i++) d.getState().skip()
    const { ports } = await import('/Age-of-Discovery/src/data/ports.ts')
    window.__gameStore.setState({
      showHelp: false, activePanel: null, tutorialStep: -1,
      gameMode: 'captain', gamePhase: 'playing',
    })
    const from = ports.find((p) => p.id === 6) ?? ports[0]
    const to = ports.find((p) => p.name === '埃尔米纳') ?? ports.find((p) => p.id !== from.id)
    const s0 = window.__gameStore.getState()
    window.__gameStore.setState({
      fleet: { ...s0.fleet, currentPortId: from.id, isSailing: false },
      shipPosition: [from.latitude, from.longitude],
    })
    window.__gameStore.getState().sailToWaypoint({
      latitude: to.latitude, longitude: to.longitude, name: to.name, portId: to.id,
    })
  })
  await page.waitForFunction(() => !!window.__gameStore.getState().pendingVoyage?.route, { timeout: 90000 })
  await sleep(800)
  /*
   * 折叠块默认收起，而 `text-danger-400` 恰恰大多藏在折叠块里
   * （匪/风暴概率、天气对航速的影响、各方针的士气损益）。
   * 只量收起态 = 只量到标题，等于没量。
   */
  if (OVERLAY.startsWith('plan')) {
    await page.evaluate(() => {
      for (const b of document.querySelectorAll('button[aria-expanded]')) b.click()
    })
    await sleep(600)
  }
  if (OVERLAY.startsWith('helm') || OVERLAY === 'segment') {
    await page.evaluate(() => window.__gameStore.getState().confirmDeparture())
    await page.waitForFunction(() => window.__gameStore.getState().fleet.isSailing, { timeout: 20000 })
    await sleep(250)
    /*
     * 升帆之后航行循环随时会把 gamePhase 推到 'segment'（航段边界），
     * 而 requestHelm / openStancePicker 都要求 `gamePhase === 'playing'`
     * 且没有别的 pending —— 先把这两个字段归位再召唤，否则"没打开"会被
     * 当成"浮层没有 danger-400"，得出一个假的 0。
     */
    await page.evaluate((o) => {
      const g = window.__gameStore
      g.setState({ gamePhase: 'playing', pendingSegment: null, pendingHelm: null })
      if (o === 'helm') g.getState().requestHelm()
      else g.getState().openStancePicker()
    }, OVERLAY === 'segment' ? 'segment' : 'helm')
    await sleep(350)
    const opened = await page.evaluate((o) => {
      const s = window.__gameStore.getState()
      return o === 'helm' ? !!s.pendingHelm : !!s.pendingSegment
    }, OVERLAY === 'segment' ? 'segment' : 'helm')
    if (!opened) {
      console.error(`\n  ✗ --overlay=${OVERLAY} 没打开（store 里没有对应字段）—— 本次审计作废，不要拿这张图当浮层`)
      await browser.close()
      process.exit(1)
    }
    /*
     * 介绍屏只是一段说明；`hint`（风向太差/士气太低时的告警）与
     * 结算屏的「耐久 -N」都在**玩完之后**才出现。`helm-run` 才进得去。
     */
    if (OVERLAY === 'helm-run') {
      await page.evaluate(() => {
        const b = [...document.querySelectorAll('button')].find((x) => /掌舵启程/.test(x.textContent || ''))
        b?.click()
      })
      await sleep(1500)
      const running = await page.evaluate(() => !!document.querySelector('[data-testid="helm-canvas"], canvas'))
      if (!running) console.error('  ✗ helm-run 没进到操作阶段（页面上没有操舵画布）')
    }
  }
  await sleep(800)
}

const shotPath = `.workbuddy/shots/contrast-${MAP3D ? 'map3d' : DECK_WALK ? 'deck-walk' : DECK ? 'deck' : HARBOR ? 'harbor' : (BOOK ? 'book-' + BOOK : (OVERLAY ? 'overlay-' + OVERLAY : (PANEL ?? 'map')))}.png`
await page.screenshot({ path: shotPath })

// ---- 收集所有可见文字节点 ----
const collected = await page.evaluate((VW, VH, DECK) => {
  const parse = (s) => {
    const m = s.match(/rgba?\(([^)]+)\)/)
    if (!m) return null
    const p = m[1].split(',').map(Number)
    return { r: p[0], g: p[1], b: p[2], a: p[3] === undefined ? 1 : p[3] }
  }
  const visible = (el) => {
    let r = el.getBoundingClientRect()
    /*
     * 【盲区：0×0 的包裹层】
     * Leaflet 的 divIcon 包裹层是 0×0 的，文字靠溢出画在盒外——
     * `getBoundingClientRect()` 于是返回 width=0，整批洋名/洲名标签
     * 被这里一句 `width < 2` 全部跳过。它们恰恰是全屏面积最大的那片海上
     * 唯一的文字（"大西洋""加勒比海"），颜色是 rgba(60,80,50,0.45)
     * 压在深蓝海面上，实测对比 **1.03:1** —— 一个字都看不见，
     * 而审计一直报"0 未达标"，给了个假的"已验证"。
     *
     * 盒宽为 0 时用 Range 量**真实文字范围**：它取的是字形实际占据的矩形。
     */
    if (r.width < 2 || r.height < 2) {
      const range = document.createRange()
      range.selectNodeContents(el)
      const rr = range.getBoundingClientRect()
      if (rr.width >= 2 && rr.height >= 2) r = rr
    }
    if (r.width < 2 || r.height < 2) return null
    if (r.right < 2 || r.bottom < 2 || r.left > VW - 2 || r.top > VH - 2) return null
    const cs = getComputedStyle(el)
    if (cs.visibility === 'hidden' || cs.display === 'none') return null
    let op = 1
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      op *= Number(getComputedStyle(n).opacity)
      /*
       * 装饰层跳过。
       * 底图上有一层复古水印（罗盘玫瑰、经纬线、角落的 N/W 字母），
       * 它本来就该"若隐若现"，按正文 4.5:1 去要求它是错的——
       * 修成高对比反而会盖住地图。
       * 用 aria-hidden="true" 当判据：这是无障碍语义里"纯装饰、无信息"的
       * 正式写法，比按类名猜稳。真正承载信息的文字不该挂在 aria-hidden 下。
       */
      if (n.getAttribute && n.getAttribute('aria-hidden') === 'true') return null
      /*
       * 禁用态跳过。
       * ActionButton 的 disabled 是 `opacity-40`——按 WCAG 的意图，禁用的控件
       * 本来就不承诺可读（它根本没有可点的动作）。把它们算成"未达标"会让
       * 交易面板凭空多出十几条，掩盖真正的毛病（实测：22 条里有一大半是
       * 买不起时灰掉的 +10 / +5）。
       */
      if (n.matches && n.matches(':disabled, [aria-disabled="true"]')) return null
    }
    if (op < 0.25) return null
    /*
     * 被滚动容器裁掉的元素要跳过。
     * 面板内容区是 overflow-y:auto，滚出视口的那几行 getBoundingClientRect
     * 照样落在屏幕里 —— 我一开始拿它们和"面板外面那片地图"的像素比对比度，
     * 于是交易面板凭空多出一堆 1.0:1 的"未达标"。判据必须问一句
     * "这段字此刻真的画在那块像素上吗"。
     * 只看 overflow（不看 transform 动画），因为它是最常见的裁切来源。
     */
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const cs2 = getComputedStyle(n)
      if (cs2.overflowY === 'visible' && cs2.overflowX === 'visible') continue
      const pr = n.getBoundingClientRect()
      if (pr.height < 4) continue
      if (r.top < pr.top - 1 || r.bottom > pr.bottom + 1) return null
    }
    return r
  }
  const out = []
  const hitList = []
  /*
   * 【船上视角只审 HUD 自己】
   * 3D 视角是"整屏 canvas 盖在 2D 海图之上"：海图那套 HUD（1492年 / 航路 / 任务 /
   * 罗盘 N-E-S-W / 经纬度）全都还在 DOM 里、rect 正常、opacity 1，
   * 只是被画布挡在后面。审计的遮挡判定把 canvas 当"软层"（它的 background-color
   * 是透明的，内容画在位图里），于是照旧按像素取背景 —— 取到的是天空，
   * 一口气报出 32 段 1.0~1.4:1 的"未达标"，全是假红。
   * 所以这个场景只收 `deck-view` 子树内的文字：那才是"压在海面上"的那一层。
   */
  const root = DECK ? document.querySelector('[data-testid=deck-view]') : null
  for (const el of (root ?? document.body).querySelectorAll('*')) {
    if (root && el === root) continue
    let txt = ''
    for (const n of el.childNodes) if (n.nodeType === 3) txt += n.textContent
    txt = txt.trim()
    if (!txt) continue
    const r = visible(el)
    if (!r) continue
    /*
     * 【遮挡判定】rect 与 opacity 都对，不代表字真的画在屏幕上。
     * 岸上视角就是一个例子：罗盘挂在全局层、rect 一切正常，可整屏被
     * `harbor-view`（不透明深褐底）盖住，玩家一个字也看不见 ——
     * 审计却照旧报出两条 1.09:1，害我去给一个"看不见的字母"加描边。
     * 所以问一句"这段字此刻是不是被别的层压着"：
     *   取字形中心点，elementFromPoint；命中元素若不在该元素的祖先链上，
     *   再看它的**计算背景**是否不透（有底色或背景图）——不透就是真遮挡。
     * 只认"不透"，是因为很多装饰层（暗角、渐变、光晕）透明但确实压在字上，
     * 那些情况本来就该由像素对比度来判，不该被这条规则放过。
     */
    {
      const cx = Math.min(VW - 1, Math.max(0, r.left + r.width / 2))
      const cy = Math.min(VH - 1, Math.max(0, r.top + r.height / 2))
      const hit = document.elementFromPoint(cx, cy)
      /*
       * 只认"贴着脸的那一层"（命中元素自己 + 直接父级），不往上爬太远：
       * 爬 6 层时，海图的罗盘 N 会因为上面盖着一块全屏 canvas（风粒子，
       * mix-blend: screen）而被判遮挡 —— 而它是叠加层，画面上根本不挡字。
       * 同样地，canvas 与任何非 normal 的混合层一律"交给像素对比度去判"，
       * 它们的 background-color 不可信（内容画在位图里，CSS 底是透明的）。
       */
      const blend = hit ? getComputedStyle(hit).mixBlendMode : 'normal'
      const softLayer = hit && (hit.tagName === 'CANVAS' || (blend && blend !== 'normal'))
      if (hit && !softLayer && hit !== el && !hit.contains(el) && !el.contains(hit)) {
        let n = hit
        let occluded = false
        for (let k = 0; n && k < 2; n = n.parentElement, k++) {
          const c2 = getComputedStyle(n)
          const bgc = c2.backgroundColor
          const a = /rgba?\(([^)]+)\)/.exec(bgc)
          const alpha = a ? (a[1].split(',').length > 3 ? +a[1].split(',')[3] : 1) : 0
          if (alpha >= 0.5 || (c2.backgroundImage && c2.backgroundImage !== 'none')) { occluded = true; break }
        }
        if (occluded) { hitList.push({ txt: txt.slice(0, 18), hit: (hit.getAttribute('data-testid') || hit.tagName).toString().slice(0, 28) }); continue }
      }
    }
    const cs = getComputedStyle(el)
    /*
     * 【SVG <text> 用 fill 上色，不是 CSS color】
     * 第一版统一读 cs.color，结果 compass 的 N/E/S/W 被判成"奶白字压在浅色盘面上
     * 1.31:1"——其实那些字母的 fill 是深金色，画得很清楚。判据读错了属性，
     * 就会报假阳性，而假阳性比不测更糟：会让人去"修"一个本来没坏的东西。
     */
    const isSvgText = el.namespaceURI === 'http://www.w3.org/2000/svg'
    const fg = parse(isSvgText ? (cs.fill || cs.color) : cs.color)
    /*
     * SVG 的描边在 `stroke` 上，不在 `text-shadow` 里。
     * 不读它就会把"金字母 + 深褐描边"判成 1.09:1 假红（岸上视角的天空一亮就暴露）。
     * 描边只是"立边界"的手段之一，与 text-shadow 等价，所以下面用同一套改判。
     */
    const svgStroke = isSvgText && cs.stroke && cs.stroke !== 'none' && parseFloat(cs.strokeWidth) > 0
      ? parse(cs.stroke) : null
    if (!fg) continue
    const fs = parseFloat(cs.fontSize)
    const bold = Number(cs.fontWeight) >= 700
    out.push({
      txt: txt.slice(0, 22),
      tag: el.tagName,
      cls: ((el.getAttribute && el.getAttribute('class')) || '').toString().slice(0, 46),
      parentCls: ((el.parentElement?.getAttribute?.('class')) || '').toString().slice(0, 40),
      color: cs.color,
      shadow: cs.textShadow,
      svgStroke,
      fg, fs, bold,
      rect: { x: Math.max(0, r.left), y: Math.max(0, r.top), w: Math.min(r.width, VW - r.left), h: Math.min(r.height, VH - r.top) },
    })
  }
  return { items: out, occluded: hitList }
}, VW, VH, DECK_ANY)

// ---- 用截图像素估每段文字的背景色 ----
const b64 = readFileSync(shotPath).toString('base64')
const measured = await page.evaluate(async (b64, items) => {
  const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode()
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0)
  // 一次性取出整屏像素，避免几百次 getImageData
  const full = g.getImageData(0, 0, img.width, img.height)
  const W = img.width

  const lin = (v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4) }
  const lum = (r, gr, b) => 0.2126 * lin(r) + 0.7152 * lin(gr) + 0.0722 * lin(b)
  const ratio = (a, b) => { const hi = Math.max(a, b), lo = Math.min(a, b); return (hi + 0.05) / (lo + 0.05) }

  return items.map(it => {
    /*
     * 【取样范围要外扩，并且要把"接近文字色"的像素剔掉】
     * 第一版只取元素矩形内的众数。对 13px 的小字（罗盘的 N/S/E/W 只有 10×14px）
     * 矩形里几乎全是字形像素，众数直接落在**文字自己身上**，算出来的对比度
     * 是 1.05:1 —— 一个深色盘面上的奶白字母被报成"看不清"，
     * 完全是因为背景估错了。
     * 现在：矩形外扩 4px（把周围底色圈进来），统计时跳过与前景色接近的分箱。
     */
    const PAD = 4
    const x0 = Math.max(0, Math.floor(it.rect.x) - PAD), y0 = Math.max(0, Math.floor(it.rect.y) - PAD)
    const x1 = Math.min(img.width - 1, Math.ceil(it.rect.x + it.rect.w) + PAD)
    const y1 = Math.min(img.height - 1, Math.ceil(it.rect.y + it.rect.h) + PAD)
    const near = (r, g, b) => {
      const dr = r - it.fg.r, dg = g - it.fg.g, db = b - it.fg.b
      return Math.sqrt(dr * dr + dg * dg + db * db) < 90
    }
    const hist = new Map()
    let n = 0
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const i = (y * W + x) * 4
        // 量化到每通道 5 级，容忍抗锯齿
        const k = ((full.data[i] >> 3) << 10) | ((full.data[i + 1] >> 3) << 5) | (full.data[i + 2] >> 3)
        const e = hist.get(k) || [0, 0, 0, 0]
        e[0] += full.data[i]; e[1] += full.data[i + 1]; e[2] += full.data[i + 2]; e[3] += 1
        hist.set(k, e)
        n++
      }
    }
    if (!n) return { ...it, bg: null, contrast: null }
    let best = null
    for (const e of hist.values()) {
      const mr = e[0] / e[3], mg = e[1] / e[3], mb = e[2] / e[3]
      // 跳过"就是文字本身"的那一箱，否则背景会被估成前景色
      if (near(mr, mg, mb)) continue
      if (!best || e[3] > best[3]) best = e
    }
    // 整块都被文字占满（极窄的字形）时退回全量众数，至少不至于空
    if (!best) for (const e of hist.values()) if (!best || e[3] > best[3]) best = e
    const bg = { r: Math.round(best[0] / best[3]), g: Math.round(best[1] / best[3]), b: Math.round(best[2] / best[3]) }
    // 文字色若带 alpha，先与背景合成再算
    const a = it.fg.a
    const fg = {
      r: Math.round(it.fg.r * a + bg.r * (1 - a)),
      g: Math.round(it.fg.g * a + bg.g * (1 - a)),
      b: Math.round(it.fg.b * a + bg.b * (1 - a)),
    }
    const cr = ratio(lum(fg.r, fg.g, fg.b), lum(bg.r, bg.g, bg.b))
    return {
      ...it, bg, contrast: +cr.toFixed(2),
      dbg: { fg, lf: +lum(fg.r, fg.g, fg.b).toFixed(4), lb: +lum(bg.r, bg.g, bg.b).toFixed(4), raw: it.color },
    }
  })
}, b64, collected.items)

// ---- 汇总 ----
/*
 * 描边字（奶油字 + 深褐描边）。
 *
 * 【为什么 WCAG 的"字 vs 底色"这里不适用】
 * 港口名骑在海岸线上：左边是浅米色陆地（rgb 163,146,116）、右边是深蓝海面。
 * 任何**单一**文字色都会有一半读不出来——所以这类标注的标准做法是
 * 「填充色 + 一圈深色描边」，描边本身提供边界对比（这也是 Google 地图
 * 在卫星图上的做法）。
 * 但审计按"字形颜色 vs 它周围像素的众数"算，奶油字压浅色陆地得 2.81:1，
 * 而实际上描边（#2b1e0e）与填充是 12:1，字形靠描边立边界、完全读得清。
 *
 * 所以：如果元素带 text-shadow，且其中某个颜色与填充色的对比 ≥4.5，
 * 就认定它是描边字，改判「填充 vs 描边」，并单独归到 halo 一类里报出来——
 * 不静默通过，让"这里用的是描边而不是实底"这件事在输出里可见。
 * 用浅色发光的不会被误判：发光色与浅色字的对比很低（洋名原先就是这种，
 * 压在浅米色陆地上只有 1.73:1 —— 已经改成四向深褐描边）。
 */
const shadowColors = (sh) => {
  if (!sh || sh === 'none') return []
  const out = []
  const re = /rgba?\(([^)]+)\)/g
  let m
  while ((m = re.exec(sh))) {
    const p = m[1].split(',').map(Number)
    if (p.length >= 3 && Number.isFinite(p[0])) out.push({ r: p[0], g: p[1], b: p[2] })
  }
  return out
}

const need = (it) => (it.fs >= 18 || (it.fs >= 14 && it.bold)) ? 3 : 4.5
// Node 侧的对比度计算（页面里那两个 lum/ratio 在 evaluate 作用域内，这里用不到）
const linN = (v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4) }
const lumN = (r, g, b) => 0.2126 * linN(r) + 0.7152 * linN(g) + 0.0722 * linN(b)
const ratioN = (a, b) => { const hi = Math.max(a, b), lo = Math.min(a, b); return (hi + 0.05) / (lo + 0.05) }

if (collected.occluded.length) {
  console.log(`  另有 ${collected.occluded.length} 段字被别的层压住、本帧看不见（不计入对比度）：`)
  for (const o of collected.occluded.slice(0, 6)) console.log(`    · 「${o.txt}」压在 ${o.hit} 下面`)
  if (collected.occluded.length > 6) console.log(`    · …余 ${collected.occluded.length - 6} 段`)
}

const graded = measured.filter(m => m.contrast != null).map((m) => {
  const n = need(m)
  const halo = Math.max(
    shadowColors(m.shadow)
      .map((c) => ratioN(lumN(m.fg.r, m.fg.g, m.fg.b), lumN(c.r, c.g, c.b)))
      .reduce((a, b) => Math.max(a, b), 0),
    m.svgStroke ? ratioN(lumN(m.fg.r, m.fg.g, m.fg.b), lumN(m.svgStroke.r, m.svgStroke.g, m.svgStroke.b)) : 0,
  )
  const outlined = halo >= 4.5
  return {
    ...m, need: n,
    halo: +halo.toFixed(2),
    outlined,
    pass: outlined || m.contrast >= n,
  }
})
const fails = graded.filter(m => !m.pass).sort((a, b) => a.contrast - b.contrast)

console.log(`\n视口 ${VW}×${VH}${MAP3D ? ' · 3D 海图' : DECK_WALK ? ' · 甲板走动' : DECK ? ' · 船上视角' : HARBOR ? ' · 岸上视角' : BOOK ? ` · 航海志 ${BOOK}` : OVERLAY ? ` · 浮层 ${OVERLAY}` : PANEL ? ` · 面板 ${PANEL}` : ''}${MODE === 'visitor' ? ' · 参观模式' : ''} · 可见文字 ${graded.length} 段`)
console.log(`  未达标 ${fails.length} 段（AA：正文 4.5 / 大字 3.0）`)
/*
 * 靠描边通过的要单独报：这类元素"字 vs 底色"是不达标的（奶油字压浅色陆地 2.81），
 * 靠的是深色描边立边界。把它藏进"0 未达标"里等于悄悄放行——
 * 必须让读输出的人知道这一部分不是靠实底达标的。
 */
{
  const haloed = graded.filter((m) => m.outlined && m.contrast < m.need)
  if (haloed.length) {
    console.log(`  其中 ${haloed.length} 段靠描边达标（字 vs 底色不足，改判字 vs 描边）：`)
    for (const m of haloed) {
      console.log(`    · 「${m.txt}」字 vs 底色 ${m.contrast}:1，字 vs 描边 ${m.halo}:1 @(${Math.round(m.rect.x)},${Math.round(m.rect.y)})`)
    }
  }
}

if (fails.length || SHOW_ALL) {
  const list = fails.length ? fails : [...graded].sort((a, b) => a.contrast - b.contrast)
  console.log(fails.length ? '\n最差的 25 段：' : '\n最弱的 25 段（未达标 0，仅供看临界值）：')
  for (const m of list.slice(0, 25)) {
    console.log(`  ${String(m.contrast).padStart(5)}:1 (需 ${m.need})  ${m.fs}px${m.bold ? ' bold' : ''} @(${Math.round(m.rect.x)},${Math.round(m.rect.y)})  字 ${m.color}  底 rgb(${m.bg.r},${m.bg.g},${m.bg.b})  「${m.txt}」`)
    console.log(`         dbg fg=${JSON.stringify(m.dbg.fg)} | ${m.tag}.${m.cls} <- ${m.parentCls}`)
  }
}

/*
 * `--danger`：把计算色恰好是 danger-400(#b8432e) 的每一段都列出来（过线也列）。
 * 只报 fails 会漏掉"刚好过线"的那些，而这一轮要判的正是"这块底上 400 够不够"——
 * 过线 4.51 与 3.02 在输出里必须看起来不一样，不能都被"未达标 0"盖住。
 */
if (ONLY_DANGER) {
  const norm = (s) => String(s).replace(/\s+/g, '')
  const DANGER = norm('rgb(184, 67, 46)')
  /*
   * 「红系」的判据取 r−b 而不是精确值：这一轮把 danger-400 换成 300/200 之后，
   * 精确匹配 danger-400 会报 0 段 —— 而"0 段"看起来和"这一段没问题"一模一样。
   * 按色相差判红系，改前改后都能看到同一批元素，比值才是可比的。
   */
  const isRed = (c) => {
    const m = norm(c).match(/^rgb\((\d+),(\d+),(\d+)/)
    if (!m) return false
    const [r, g, b] = [+m[1], +m[2], +m[3]]
    return r > 150 && r - b > 55 && r - g > 40
  }
  const hits = graded.filter((m) => isRed(m.color))
  const exact = hits.filter((m) => norm(m.color) === DANGER).length
  console.log(`\n--danger：红系文字共 ${hits.length} 段（其中仍是 danger-400 的 ${exact} 段）`)
  if (hits.length === 0) console.log('  （0 段 —— 先确认这一屏本来就有红字，别把"没渲染"当成"没问题"）')
  for (const m of hits.sort((a, b) => a.contrast - b.contrast)) {
    console.log(`  ${String(m.contrast).padStart(5)}:1 (需 ${m.need}) ${m.pass ? '过  ' : '✗未达标'} ${m.fs}px${m.bold ? ' bold' : ''} @(${Math.round(m.rect.x)},${Math.round(m.rect.y)}) ${m.color} 底 rgb(${m.bg.r},${m.bg.g},${m.bg.b}) 「${m.txt}」`)
  }
}

const bucket = {}
for (const f of fails) {
  const k = `${Math.floor(f.contrast)}:1 段`
  bucket[k] = (bucket[k] || 0) + 1
}
if (fails.length) {
  console.log('\n分布：')
  for (const k of Object.keys(bucket).sort()) console.log(`  ${k}  ×${bucket[k]}`)
}

await browser.close()
process.exit(fails.length ? 1 : 0)
