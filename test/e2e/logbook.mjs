// 航海日志 / 存档导出导入 / 结局不停机 —— 端到端
//
// 跑法：先起 dev server（npx vite --port 5174 --host 127.0.0.1），
//      再 `node test/e2e/logbook.mjs`
// 重点：真实鼠标点击、真实文件导入、真实 reload 读档；不看截图判断文字。

let puppeteer
try {
  puppeteer = (await import('puppeteer-core')).default
} catch {
  puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default
}

import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://localhost:5174/Age-of-Discovery/'
const SHOTS = process.env.SHOTS_DIR ?? '.workbuddy/shots'
mkdirSync(SHOTS, { recursive: true })

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message))
page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text().slice(0, 200)) })
await page.setViewport({ width: 1440, height: 900 })

let pass = 0, fail = 0
const check = (ok, msg) => {
  if (ok) { pass++; console.log('  ✓', msg) }
  else { fail++; console.log('  ✗ FAIL:', msg) }
}
const text = () => page.evaluate(() => document.body.innerText)
// 第三个参数起会原样传给浏览器：waitForFunction 的回调是在页面里eval 的，
// 闭包捕获不到 Node 侧变量（第一版把 label 直接写进回调，报了 not defined）
const until = async (fn, ms = 6000, ...args) => {
  try { await page.waitForFunction(fn, { timeout: ms }, ...args); return true } catch { return false }
}
// 造状态可能把开局致辞重新拉起：它是 fixed inset-0 的全屏遮罩，会吃掉侧栏点击。
// 按玩家真实的做法按 Esc 跳过，不用内部钩子强关（这样测的才是可点的界面）。
const dismissDialogue = async () => {
  for (let i = 0; i < 3; i++) {
    const on = await page.evaluate(() => document.body.innerText.includes('Esc 跳过致辞'))
    if (!on) return
    await page.keyboard.press('Escape')
    await until(() => !document.body.innerText.includes('Esc 跳过致辞'), 3000)
  }
}

await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'networkidle2', timeout: 60000 })

// 跳过 Intro / 教学 / 开场对白：直接把 store 推到可玩状态
const hasHook = await until(() => !!window.__gameStore, 10000)
check(hasHook, 'dev 状态钩子可用（e2e 起点）')
await page.evaluate(() => {
  window.__gameStore.setState({
    gamePhase: 'playing', tutorialStep: -1, showHelp: false,
    dialogueSeen: ['opening_pilot'],
    activePanel: null,
    logbook: [], claimedVictories: [], collectedDebris: [],
  })
})
await until(() => !document.body.innerText.includes('选择你的船长天赋'))

// ---- 1. 航海志：整屏、五个页签 ----
await page.click('button[aria-label="日志"]')
check(await until(() => !!document.querySelector('[data-testid="logbook-screen"]')), '打开日志 → 航海志整屏挂出来')
check(await until(() => document.body.innerText.includes('这本册子还是空的')), '日志页左栏（见闻）显示空状态')
check((await text()).includes('共 0 页') === false, '空册子不写"共 0 页"这种凑数句')
for (const label of ['任务', '日志', '图鉴', '成就', '船长']) {
  check(await until(l => [...document.querySelectorAll('[role=tab]')].some(b => b.textContent.includes(l)), 6000, label),
    `tab「${label}」存在`)
}
/* 整屏就是整屏：侧栏与底栏必须让开，否则"盖了一层"而已 */
check(await page.evaluate(() => !document.querySelector('button[aria-label="舰队"]')),
  '航海志打开时，主屏侧栏整列不挂（不是被盖住，是不在 DOM 里）')

await page.evaluate(() => [...document.querySelectorAll('[role=tab]')].find(b => b.textContent.includes('图鉴'))?.click())
/*
 * 图鉴总格数**从数据层算**，不写死数字。
 *
 * 【为什么】写死 40 的那版，加一件海上遗物就假红——
 * 而数字本身没错，错的是断言。新增内容时图鉴格子数本来就该跟着变，
 * 写死等于把"内容变了"当成"布局坏了"。
 * 于是这里直接 import 应用自己的四个数据模块，自己算总数：
 * 港口 + 成就 + 漂流物 + 海上遗物。
 */
const atlasTotal = await page.evaluate(async () => {
  const imp = (p) => import(`/Age-of-Discovery/src/${p}`).catch(() => import(`/src/${p}`))
  const [portsMod, achMod, debrisMod, relicMod] = await Promise.all([
    imp('data/ports.ts'), imp('data/achievements.ts'), imp('data/debris.ts'), imp('data/relics.ts'),
  ])
  return portsMod.ports.length + achMod.achievements.length
    + Object.keys(debrisMod.DEBRIS_INFO).length + relicMod.RELICS.length
})
check(await until((n) => document.body.innerText.includes(`/ ${n} 格`), 6000, atlasTotal),
  `图鉴总格数 = 港口 + 成就 + 漂流物 + 海上遗物 = ${atlasTotal} 格（数字从数据层算，不写死）`)
// 海上遗物必须真的在图鉴里占一节（不是只算进总数）
check(await until(() => document.body.innerText.includes('海上遗物')), '图鉴里有一节「海上遗物」')
// 点一个未点亮的格子必须有回执（不能"点了没反应"）
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find(x => /还没见过/.test(x.getAttribute('aria-label') || ''))
  b?.click()
})
check(await until(() => document.body.innerText.includes('去了自然就点亮')), '未点亮格子点下去有详情回执')

/*
 * 【2026-12-15】已拾起的遗物：点开要能读回它的来历（note）。
 * 原来这一格点下去只做 setCenter + 关册子 + closeRecords —— 点了什么字都没有；
 * 而 note 只在拾起瞬间那条 3.5 秒通知里闪过一次（discovery 类还被截成一行）。
 * 判据：点它 → 来历出现在回执条里，且册子仍然开着（否则文字跟着面板一起消失）。
 */
{
  const relicNote = await page.evaluate(async () => {
    const imp = (p) => import(`/Age-of-Discovery/src/${p}`).catch(() => import(`/src/${p}`))
    const m = await imp('data/relics.ts')
    const r = m.RELICS[0]
    window.__gameStore.setState({ collectedRelics: [r.id] })
    return { id: r.id, note: r.note }
  })
  await until((id) => !!document.querySelector(`[data-testid="atlas-relic-${id}"]`), 6000, relicNote.id)
  await page.evaluate((id) => document.querySelector(`[data-testid="atlas-relic-${id}"]`)?.click(), relicNote.id)
  const snippet = relicNote.note.slice(0, 14)
  check(await until((t) => [...document.querySelectorAll('p')].some((p) => (p.textContent || '').includes(t)), 6000, snippet),
    '点已拾起的遗物 → 回执条读出它的来历（note）')
  check(await page.evaluate(() => !!document.querySelector('[data-testid="logbook-screen"]')),
    '读来历时册子还开着（不是一点就合上）')
  await page.evaluate(() => window.__gameStore.setState({ collectedRelics: [] }))
}

await page.evaluate(() => [...document.querySelectorAll('[role=tab]')].find(b => b.textContent.includes('日志'))?.click())
check(await until(() => document.body.innerText.includes('还没写下第一页')), '「日志」页保留原来的船长日记空态')

// ---- 2. 到港带回一页 + 侧栏未读小圆点 ----
await page.evaluate(() => {
  // 侧栏在整屏里是收起的，先合上册子（这一步本身就是"关闭"该做的事）
  window.__mapStore.getState().closeRecords()
  window.__gameStore.getState().arriveAtPort(1)
})
check(await until(() => !!document.querySelector('[data-testid="logbook-unread-dot"]')), '靠岸后侧栏「日志」出现未读小圆点')
await page.click('button[aria-label="日志"]')
check(await until(() => document.body.innerText.includes('靠岸 · 哈瓦那')), '日志页左栏出现这一趟带回的那一页')
// 两种线索都"不设期限"：叙述类写「不催」，行情类写「去不去随你」
// （行情优先，所以这里不能只认「不催」——2026-11-16 接入 marketTips 时假红过一次）
check(/不催|去不去随你/.test(await text()), '线索明说没有期限')
check(await until(() => [...document.querySelectorAll('button')].some(b => b.textContent.includes('在地图上看看'))),
  '线索给了一个可点的「在地图上看看」')
await page.evaluate(() => [...document.querySelectorAll('button')].find(b => b.textContent.includes('在地图上看看'))?.click())
check(await until(() => !document.body.innerText.includes('靠岸 · 哈瓦那')), '点线索只把地图移过去并收起面板（不替玩家出航）')

// ---- 2b. 线索应验：留了尾巴就得认账 ----
// 造一句「第 1 天在塞维利亚听人提起哈瓦那」的旧线索，然后真的开到哈瓦那。
// 修复前：旧页一个字不变、按钮仍把地图移向已经点亮的港、册子里没有下文。
await page.evaluate(() => {
  const clue = {
    id: 'arrival-1-6', kind: 'arrival', day: 1, portId: 6,
    title: '靠岸 · 塞维利亚', text: '西班牙内河港口。', aside: '',
    hint: '酒馆里有人提起哈瓦那——没说什么时候去，也不催。',
    targetPortId: 1, read: true,
  }
  const s = window.__gameStore.getState()
  window.__gameStore.setState({
    activePanel: null, logbook: [clue], discoveredPorts: [6],
    fleet: { ...s.fleet, day: 5, currentPortId: 6, isSailing: false },
  })
  window.__gameStore.getState().arriveAtPort(1)
})
const echoState = await page.evaluate(() => {
  const s = window.__gameStore.getState()
  return {
    pages: s.logbook.length,
    arrivals: s.logbook.filter(e => e.kind === 'arrival').length,
    echo: s.logbook.find(e => e.kind === 'echo') ?? null,
  }
})
check(echoState.pages === 3 && echoState.arrivals === 2,
  `首次靠上线索指向的港：见闻 + 应验共添两页（实得 ${echoState.pages} 页）`)
check(echoState.echo?.day === 5 && /第 1 天.*塞维利亚.*哈瓦那/.test(echoState.echo.text),
  '应验页写的是「哪天、在哪儿听说的、今天到了哪儿」，不是一句空话')

await dismissDialogue()
await page.click('button[aria-label="日志"]')
check(await until(() => window.__mapStore.getState().recordsOpen),
  '航海志（整屏）真的打开了（没被致辞遮罩吃掉）')
check(await until(() => window.__mapStore.getState().logTab === 'journal'),
  '侧栏「日志」直接翻到日历那一页（不是先落在任务上）')
/* 「见闻」不再是页签：它现在是日志页的左栏，默认就在 */
check(await until(() => !!document.querySelector('[data-testid="logbook-screen"]')), '整屏界面挂出来了')
check(await until(() => !!document.querySelector('[data-testid="echo-entry"]')), '见闻页出现应验的那一页')
check(await until(() => !!document.querySelector('[data-testid="clue-fulfilled"]')), '旧线索页补上「已应验」回执')
check((await text()).includes('这句已应验 · 第 5 天到的'), '回执里的天数是真到达日，不是今天现算的')

await page.evaluate(() => [...document.querySelectorAll('[role=tab]')].find(b => b.textContent.includes('图鉴'))?.click())
check(await until(() => window.__mapStore.getState().logTab === 'atlas'), '点「图鉴」页签切到图鉴')
const atlasEcho = await page.evaluate(() => {
  const el = [...document.querySelectorAll('span')].find(s => s.textContent === '应验的线索')
  return el?.parentElement?.innerText ?? ''
})
check(/应验的线索\s*1 句/.test(atlasEcho), '图鉴个人纪录从日志推导出「1 句」，不写死')

/*
 * ---- 港口段按海域分块 (2026-12-08) ----
 *
 * 原来 20 个未点亮的格子按 `ports` 表原始顺序排，副标题是海域名 ——
 * 网格读出来是「加勒比 / 加勒比 / 欧洲 / 加勒比 …」，同一个标签隔一格就断一次；
 * 而且 20 个「？」的副标题只有 4 种取值，玩家分不出哪个是哪个，
 * 也看不出"这片海还差几座"。
 *
 * 现在一个海域一块、块头写「已点亮 N / M」、格子副标题是这片海里的第几座。
 * 判据必须落在**几何与文本两侧**：块内格子不许跨块（按块归属量），
 * 序号必须是"全表位置"（跳过已点亮的那几座，不是从 1 连号）。
 */
{
  const venue = await page.evaluate(async () => {
    const { ports } = await import('/Age-of-Discovery/src/data/ports.ts')
    const { REGION_CN } = await import('/Age-of-Discovery/src/data/logbook.ts')
    const got = new Set(window.__gameStore.getState().discoveredPorts)
    const blocks = [...document.querySelectorAll('[data-testid^="atlas-region-"]')].map((el) => ({
      region: el.dataset.testid.replace('atlas-region-', ''),
      got: Number(el.dataset.got),
      all: Number(el.dataset.all),
      head: (el.querySelector('p')?.innerText ?? '').replace(/\s+/g, ' ').trim(),
      cells: [...el.querySelectorAll('[data-testid^="atlas-unfound-"]')].map((c) => ({
        id: Number(c.dataset.testid.replace('atlas-unfound-', '')),
        sub: (c.querySelectorAll('span')[c.querySelectorAll('span').length - 1]?.innerText ?? '').trim(),
        inRegion: c.closest('[data-testid^="atlas-region-"]')?.dataset.testid.replace('atlas-region-', '') ?? null,
      })),
    }))
    /* 期望值全部从数据表算：每个海域的总数、已点亮数、每座港在这片海里的位置 */
    const expect = {}
    for (const r of Object.keys(REGION_CN)) {
      const list = ports.filter((p) => p.region === r).sort((a, b) => a.id - b.id)
      expect[r] = {
        all: list.length,
        got: list.filter((p) => got.has(p.id)).length,
        pos: Object.fromEntries(list.map((p, i) => [p.id, i + 1])),
        nameCn: REGION_CN[r],
      }
    }
    return { blocks, expect, portTotal: ports.length }
  })
  const { blocks, expect: ex, portTotal } = venue
  const litTotal = Object.values(ex).reduce((s, r) => s + r.got, 0)
  check(blocks.length > 0, `港口段按海域分块（实测 ${blocks.length} 块）`)
  check(Object.values(ex).every((r) => r.got === r.all) === false || blocks.length === 0,
    '还有没点亮的港口时才分块（全点亮就不该有这一段的块）')
  check(blocks.every((b) => ex[b.region] && b.all === ex[b.region].all),
    '每块的总数取自数据表（' + blocks.map((b) => `${b.region} ${b.all}`).join(' / ') + '）')
  check(blocks.every((b) => b.got === ex[b.region].got),
    `每块「已点亮 N」与 store 的 discoveredPorts 对账（${blocks.map((b) => `${b.region} ${b.got}`).join(' / ')}）`)
  check(blocks.every((b) => b.cells.length === b.all - b.got),
    '块内格子数 = 总数 − 已点亮（不多不少）')
  check(blocks.every((b) => b.cells.every((c) => c.inRegion === b.region)),
    '格子不许跨块（每个未点亮的港都在自己海域的块里）')
  check(blocks.every((b) => b.head.includes(ex[b.region].nameCn) && new RegExp(`${b.got} ?/ ?${b.all}`).test(b.head)),
    `块头写着「海域名 + 已点亮 N / M」（例：${blocks[0]?.head}）`)
  /* 序号 = 全表位置：跳过已点亮的那几座，所以可能不从 1 连号 */
  const badPos = blocks.flatMap((b) => b.cells.filter((c) => !new RegExp(`第 ${ex[b.region].pos[c.id]} 座`).test(c.sub)))
  check(badPos.length === 0,
    `格子序号取这片海的**全表位置**（已点亮的那座会空出来，错 ${badPos.length} 格）`)
  const subs = blocks.flatMap((b) => b.cells.map((c) => c.sub))
  check(new Set(subs).size === subs.length,
    `${subs.length} 个未点亮格子的副标题两两不同（原来只有 4 种，写的是海域名）`)
  check(litTotal + blocks.reduce((s, b) => s + b.cells.length, 0) === portTotal,
    `已点亮 + 未点亮 = 全部 ${portTotal} 座港`)
}

/*
 * ---- 任务页：委托卡左侧补上"要去的那座港" (2026-12-08) ----
 *
 * 原来这一页 0 张图（1440×900 实测：文本 177 / 汉字 591 / 图 0），
 * 而「目的地 塞维利亚 · 4121 海里 · 约 31 天」正是这一页最重的判断依据。
 *
 * 判据全部落在**图与那句目的地是不是同一座港**上（不是"有张图就算过"）：
 *   · 每张可接委托恰好一张画，且真的解码了（naturalWidth > 0）
 *   · data-port-id 必须等于该任务的目的地（真值从 tasks 表现取）
 *   · 图所在那一行里写着的目的地港名，必须就是这张图的那座港（图文对位）
 *   · 两条委托 → 两张不同的画（同一张图重复贴两遍等于没贴）
 *   · 390 宽不贴（实测贴了会把卡从 184 撑到 250）
 */
{
  const setup = await page.evaluate(async () => {
    const { tasks } = await import('/Age-of-Discovery/src/data/tasks.ts')
    const byPort = {}
    for (const t of tasks) {
      if (t.status !== 'available') continue
      if (t.portId === null || t.portId === undefined) continue
      ;(byPort[t.portId] ??= []).push(t)
    }
    /* 挑"同一座港里可接委托最多"的那座，这样能验"两张不同" */
    const pick = Object.entries(byPort).sort((a, b) => b[1].length - a[1].length)[0]
    const pid = Number(pick[0])
    const s = window.__gameStore.getState()
    const before = { portId: s.fleet.currentPortId, day: s.fleet.day, cargo: s.fleet.cargo }
    window.__gameStore.setState({
      fleet: { ...s.fleet, isSailing: false, currentPortId: pid, day: 120, cargo: [] },
      acceptedTasks: [], completedTasks: [], abandonedTasks: [],
    })
    window.__mapStore.getState().openLogbook('task')
    return {
      before,
      pid,
      want: pick[1].map((t) => ({ id: t.id, dest: t.targetPortId ?? t.portId ?? 0, minDay: t.minDay ?? 0 })),
      day: 120,
    }
  })
  check(await until(() => window.__mapStore.getState().logTab === 'task'), '切到「任务」页')
  await new Promise((r) => setTimeout(r, 900))

  const shot = await page.evaluate(async () => {
    const { ports } = await import('/Age-of-Discovery/src/data/ports.ts')
    const { portThumb } = await import('/Age-of-Discovery/src/data/portImages.ts')
    /* 把每张卡（有「接下」按钮的那一行）连同图一起量出来 */
    const cards = [...document.querySelectorAll('[data-testid^="task-thumb-"]')].map((img) => {
      const row = img.closest('div[class*="rounded-sm"][class*="border"]')
      const r = img.getBoundingClientRect()
      return {
        taskId: Number(img.dataset.taskId),
        portId: Number(img.dataset.portId),
        src: img.getAttribute('src'),
        expectSrc: portThumb(Number(img.dataset.portId)),
        nat: img.naturalWidth,
        w: Math.round(r.width),
        h: Math.round(r.height),
        rowText: (row?.innerText ?? '').replace(/\s+/g, ''),
      }
    })
    const names = Object.fromEntries(ports.map((p) => [p.id, p.nameCn]))
    return { cards, names, portCount: ports.length }
  })
  const { cards, names } = shot
  const wantIds = setup.want.filter((t) => t.minDay <= setup.day)
  check(cards.length === wantIds.length,
    `可接 ${wantIds.length} 条 → 就有 ${wantIds.length} 张目的地的画（实测 ${cards.length} 张）`)
  check(cards.length > 0, '至少有一条可接委托（否则下面几条是空转）')
  check(cards.every((c) => c.nat > 0), `图全部真的解码（naturalWidth ${cards.map((c) => c.nat).join('/')}）`)
  check(cards.every((c) => /\/assets\/ports\/thumb\/[\w-]+\.webp$/.test(c.src)),
    '走的是缩略图（/ports/thumb/），不是 150~390KB 的原图')
  const badDest = wantIds.filter((t) => {
    const c = cards.find((x) => x.taskId === t.id)
    return !c || c.portId !== t.dest
  })
  check(badDest.length === 0,
    `data-port-id 等于该任务的目的地港（错 ${badDest.length} 条）`)
  /* 图与 data-port-id 必须真的是同一座港：只比 data 属性会假绿
     （把 src 写死成 1 号港时，"data-port-id 对不对"那条照样全绿）。 */
  const badSrc = cards.filter((c) => c.src !== c.expectSrc)
  check(badSrc.length === 0,
    `每张画的文件就是那座港的缩略图（错 ${badSrc.length} 张：${badSrc.map((c) => c.portId + '→' + c.src.split('/').pop()).join(' ')}）`)
  /* 图文对位：这一行里写的「目的地 X」必须就是这张图的那座港 */
  const badPair = cards.filter((c) => !c.rowText.includes(names[c.portId] ?? '（无此港）'))
  check(badPair.length === 0,
    `图和那一行写的目的地是同一座港（错 ${badPair.length} 张：${badPair.map((c) => names[c.portId]).join('/')}）`)
  check(new Set(cards.map((c) => c.src)).size === cards.length,
    `${cards.length} 张图两两不同（同一张重复贴 = 没贴）`)
  check(cards.every((c) => c.w >= 88 && c.w <= 94 && Math.abs(c.h / c.w - 225 / 400) < 0.03),
    `图 92 宽、按 400:225 裁（实测 ${cards.map((c) => `${c.w}×${c.h}`).join(' / ')}）`)

  /* 手机：不贴（贴了会把卡撑高 66px） */
  await page.setViewport({ width: 390, height: 844 })
  await new Promise((r) => setTimeout(r, 600))
  const mobile = await page.evaluate(() => {
    const img = document.querySelector('[data-testid^="task-thumb-"]')
    const r = img?.getBoundingClientRect()
    const box = img?.closest('span')?.getBoundingClientRect()
    const row = img?.closest('div[class*="rounded-sm"][class*="border"]')?.getBoundingClientRect()
    return { w: Math.round(r?.width ?? -1), boxW: Math.round(box?.width ?? -1), rowW: Math.round(row?.width ?? 0), rowH: Math.round(row?.height ?? 0), vw: innerWidth }
  })
  check(mobile.w === 0 && mobile.boxW === 0, `390 宽不贴目的地的画（实测 ${mobile.w}×${mobile.boxW}）`)
  check(mobile.rowW <= mobile.vw && mobile.rowH < 260,
    `390 下委托卡不横向溢出、也没被撑高（实测 ${mobile.rowW}×${mobile.rowH} / 视口 ${mobile.vw}）`)
  await page.setViewport({ width: 1440, height: 900 })
  await new Promise((r) => setTimeout(r, 500))
  /* 这一段把船挪到了"委托最多的那座港"，必须原样挪回来：
     下面岸上视角的判据读的是原来那座港的应验回响（第一版没还，两条假红）。 */
  await page.evaluate((b) => {
    const s = window.__gameStore.getState()
    window.__gameStore.setState({ fleet: { ...s.fleet, currentPortId: b.portId, day: b.day, cargo: b.cargo } })
    window.__mapStore.getState().closeLogbook?.()
  }, setup.before)
  await new Promise((r) => setTimeout(r, 400))
}

await page.evaluate(() => {
  window.__mapStore.getState().setViewMode('harbor')
})
check(await until(() => !!document.querySelector('[data-testid="harbor-view"]')), '切到岸上视角')
const harborEcho = await page.evaluate(() => document.querySelector('[data-testid="harbor-clue-echo"]')?.innerText ?? '')
check(harborEcho.includes(echoState.echo.text), '岸上摆的是同一句应验文案（不再另拼一句）')
check(harborEcho.includes('第 5 天'), '岸上回响也标着真实到达日')
await page.screenshot({ path: `${SHOTS}/logbook-echo-harbor.png` })
await page.evaluate(() => window.__mapStore.getState().setViewMode('chart'))

await page.evaluate(() => {
  const s = window.__gameStore.getState()
  window.__gameStore.setState({ fleet: { ...s.fleet, day: 6 } })
  window.__gameStore.getState().arriveAtPort(1)
})
check(await page.evaluate(() => window.__gameStore.getState().logbook.filter(e => e.kind === 'echo').length) === 1,
  '再回同一港不重复应验（一港只收一次尾）')
await dismissDialogue()

// ---- 3. 达标不停机 ----
await page.evaluate(() => {
  const s = window.__gameStore.getState()
  window.__gameStore.setState({
    gamePhase: 'playing', claimedVictories: [], victoryDay: null,
    pendingSegment: null, pendingHelm: null, segmentCount: 0, segmentIndex: 0,
    currentEvent: null,
    fleet: { ...s.fleet, gold: 21000, morale: 80, food: 100, water: 100, isSailing: true },
  })
  window.__gameStore.getState().advanceDay()
})
const won = await page.evaluate(() => {
  const s = window.__gameStore.getState()
  return { phase: s.gamePhase, claimed: s.claimedVictories, titles: s.logbook.filter(e => e.kind === 'title').length }
})
check(won.phase !== 'gameover', '攒够两万金币后游戏继续（没有停机结局）')
check(won.claimed.includes('rich'), '称号写进 claimedVictories')
check(won.titles >= 1, '称号真的写成了日志里的一页')
check(await until(() => !document.querySelector('.fixed.inset-0.bg-black\\/80')), '没有全屏结局遮罩挡住地图')

// ---- 4. 存档：导出 → 制造差异 → 导入 → reload 读回 ----
/*
 * 【先把上一步 advanceDay() 可能摇出来的事件收掉】达标验证里把 isSailing 设成
 * true 再 advanceDay()，主循环会按概率摇一个随机事件 → gamePhase='event'，
 * EventCard 挂在 MainMap 的 `absolute inset-0 flex items-center justify-center`
 * 全屏容器里。它是**modal，本来就该挡住背景按钮**（玩家得先处理事件），
 * 但脚本接着去点「帮助」就会被它吃掉：诊断里 elementFromPoint 命中的正是这个 div，
 * Esc 也关不掉事件卡，重试那一次同样失败，四条断言一起红并让 page.click 抛异常。
 * 事件不是本节的被测对象（本节测存档），所以在这里把前置状态复位到 playing。
 */
await page.evaluate(() => {
  const s = window.__gameStore.getState()
  if (s.currentEvent || s.gamePhase === 'event') {
    window.__gameStore.setState({ currentEvent: null, gamePhase: 'playing' })
  }
})
await dismissDialogue()
// 全链里前面几个 3D 脚本（swiftshader 软渲染）会把 CPU 占满一段时间，
// 帮助面板在这种负载下偶尔要 2~3s 才渲染完，6s 默认等待会偶发超时
// （单独跑 41/0，全链里却红三条 —— 就是这个原因）。
// 先清掉可能残留的浮层，再给面板更长的等待。
await page.keyboard.press('Escape')
await page.waitForFunction(() => true, { timeout: 100 }).catch(() => null)
await new Promise(r => setTimeout(r, 400))

/*
 * 点「帮助」之后**先看状态**，不要只看文案。
 * 全链里跑到这里时，页面刚从岸上视角退回来、还压着几层动画/浮层；偶发一次
 * 「点了但 showHelp 还是 false」（单独跑 41/0，全链里红三条）——只等文案的话，
 * 12s 之后你只知道"没出现"，不知道是"点击没生效"还是"面板渲染坏了"。
 * 所以：读 store → 没开就记下点位命中的是谁 → 清一层浮层再点一次 → 最后才断言。
 */
const helpClicked = async () => {
  await page.click('button[aria-label="帮助"]')
  return page.evaluate(() => window.__gameStore.getState().showHelp === true)
}
let helpOpen = await helpClicked()
if (!helpOpen) {
  const diag = await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find(x => x.getAttribute('aria-label') === '帮助')
    const r = b?.getBoundingClientRect()
    const el = r ? document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) : null
    return {
      hit: el ? el.tagName + '.' + String(el.className).slice(0, 60) : 'null',
      panel: window.__gameStore.getState().activePanel,
      phase: window.__gameStore.getState().gamePhase,
      event: !!window.__gameStore.getState().currentEvent,
      viewMode: window.__mapStore.getState().viewMode,
      recordsOpen: window.__mapStore.getState().recordsOpen,
      dialogue: window.__dialogueStore?.getState?.().scriptId ?? null,
    }
  })
  console.log('    （第一次点帮助没生效，诊断：' + JSON.stringify(diag) + '）')
  await page.keyboard.press('Escape')
  await new Promise(r => setTimeout(r, 300))
  helpOpen = await helpClicked()
}
check(helpOpen, '帮助面板真的打开了（showHelp === true，不是靠文案猜）')
check(await until(() => document.body.innerText.includes('把这本日志带走'), 12000), '帮助面板出现存档说明')
check(!!(await page.$('[data-testid="save-export"]')), '导出按钮存在')
check(!!(await page.$('[data-testid="save-import"]')), '导入按钮存在')
await page.click('[data-testid="save-export"]')
// 全链负载下这条回执出现得比默认 6s 慢（单独跑 41/0，全链里偶发红）——同样放宽
check(await until(() => document.body.innerText.includes('已导出一份存档文件'), 10000), '点导出给出明确回执')

const raw = await page.evaluate(() => localStorage.getItem('age-of-discovery-save'))
check(!!raw && raw.includes('logbook'), '导出源就是真实存档（含日志字段）')
const probePath = join(process.cwd(), SHOTS, 'save-probe.json')
const modified = JSON.parse(raw)
modified.state.fleet.gold = 7777
writeFileSync(probePath, JSON.stringify(modified))

const input = await page.$('[data-testid="save-import-input"]')
await input.uploadFile(probePath)
check(await until(() => !!document.querySelector('[data-testid="save-import-confirm"]')), '合法存档进入两阶段确认')
check((await text()).includes('确认后会覆盖当前进度'), '确认前把覆盖风险说清楚')

const nav = page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 30000 }).catch(() => null)
await page.click('[data-testid="save-import-confirm"]')
await nav
await until(() => !!window.__gameStore, 15000)
const goldAfter = await page.evaluate(() => window.__gameStore.getState().fleet.gold)
check(goldAfter === 7777, `reload 后从导入的存档读回金币（实得 ${goldAfter}）`)
const logRestored = await page.evaluate(() => window.__gameStore.getState().logbook.length)
check(logRestored >= 2, `日志页跟着存档一起回来了（${logRestored} 页）`)

// ---- 5. 坏文件不能把页面搞崩 ----
await dismissDialogue()
await page.click('button[aria-label="帮助"]')
const badPath = join(process.cwd(), SHOTS, 'save-bad.json')
writeFileSync(badPath, 'not a save file')
/*
 * 帮助面板 2026-12-15 起是懒加载块（HelpPanel）：reload 之后点开要等 chunk
 * 从缓存取回并上屏，紧接着 `page.$` 会偶发拿到 null（上一轮起两次挂在
 * `input2.uploadFile` = Error: Cannot read properties of null）。
 * 这里先等输入框真的出现 —— 测的是坏文件处理，不是"懒加载块多快".
 */
check(await until(() => !!document.querySelector('[data-testid="save-import-input"]'), 8000),
  '帮助面板重新打开（导入坏文件前）')
const input2 = await page.$('[data-testid="save-import-input"]')
await input2.uploadFile(badPath)
check(await until(() => document.body.innerText.includes('这不是存档文件')), '坏文件给出中文错误，不静默吞掉')
check(!(await page.$('[data-testid="save-import-confirm"]')), '坏文件不会出现「确认覆盖」按钮')

// ---- 6. 图鉴的「传说」一轨 ----
/*
 * 国别传说在开局介绍里就说过（`rumor`），地图上也钉着标记。
 * 但在这一节做出来之前，它**只在地图上**：兑现一次之后 `legendPending` 返回 null，
 * 标记消失、册子里一个字都查不到 —— "我到底找到过什么"没有下落。
 *
 * 【判据只能读册子本身】海图上就印着「归墟」两个字（NationLegend 的标记），
 * 拿 `body.innerText.includes('归墟')` 判"册子里写了它"会永远为真。
 * 所以这里只认 `<h4>` 小节标题与格子的 aria-label。
 */
const legendCell = () => page.evaluate(() => {
  /*
   * 返回「无障碍名 + 屏上真写着的字」两样。
   * 2026-12-07 传说改成横幅大卡（LegendCard），aria-label 变成「归墟 · 还没应验」——
   * 原来只读 aria-label 就断言"写明还没到过那片海"，量到的其实是无障碍名而不是画面。
   * "写明"这件事只能看 textContent，所以两样都取。
   */
  const b = [...document.querySelectorAll('button[aria-label]')]
    .find((x) => (x.getAttribute('aria-label') || '').startsWith('归墟'))
  if (!b) return null
  return { label: b.getAttribute('aria-label') || '', text: (b.textContent || '').trim() }
})

await dismissDialogue()
await page.evaluate(() => {
  window.__gameStore.setState({ nation: 'china', collectedLegends: [], storyDone: ['china-1'] })
  window.__mapStore.getState().openLogbook('journal')
})
/* 先等整屏真的挂出来（上一段刚做过存档导入 + reload，册子是关着的），
   再点 tab —— 顺序反了就成了"点了一个还不存在的按钮"。 */
check(await until(() => document.querySelectorAll('[role=tab]').length === 5, 8000), '航海志重新打开（5 个页签）')
await page.evaluate(() => [...document.querySelectorAll('[role=tab]')].find(b => b.textContent.includes('图鉴'))?.click())
/*
 * 判据只认"有一级标题写着传说"，不认标签名。
 * 2026-11-18：段头从 h4 统一成 h3（全册两级标题见 logbook/PageParts），
 * 守着 h4 的断言当场红 —— 它守的从来不是标签，是"这一节在不在"。
 */
check(await until((l) => [...document.querySelectorAll('h2,h3,h4')].some((h) => h.textContent.trim() === l), 8000, '传说'),
  '图鉴里有「传说」一节')
check((await legendCell())?.text.includes('归墟') === true,
  '未应验的传说也写出名字（不是「？」——玩家开局就听说过它）')
check((await legendCell())?.text.includes('还没到过那片海') === true, '未应验的格子写明"还没到过那片海"')

await page.evaluate(() => {
  const b = [...document.querySelectorAll('button[aria-label]')].find((x) => (x.getAttribute('aria-label') || '').startsWith('归墟'))
  b?.click()
})
check(await until(() => [...document.querySelectorAll('p')].some((p) => /传说还在那片海上。离你 [\d,]+ 海里。/.test(p.textContent || ''))),
  '点未应验的传说 → 给出真实距离（不写"还要几天"，那要走 routeFacts）')
check(await page.evaluate(() => window.__mapStore.getState().recordsOpen) === true,
  '给距离时册子还开着（否则这句回执跟着整屏一起没了）')
const movedTo = await page.evaluate(() => window.__mapStore.getState().center)
check(Math.abs(movedTo[0] - 29.5) < 0.8 && Math.abs(movedTo[1] - 128.5) < 0.8,
  `海图挪到了传说海域（${movedTo.map(n => n.toFixed(1)).join(', ')}）`)

/* 兑现之后：同一格改成「已应验」，点开说出当时那句话 */
await page.evaluate(() => window.__gameStore.setState({ collectedLegends: ['guixu'] }))
check(await until(() => document.querySelectorAll('h4').length > 0 && document.body.innerText.includes('已应验')), '兑现后同一格改成「已应验」')
await page.evaluate(() => {
  // 标签现在是「归墟 · 已应验」—— 按前缀认，别把"状态写进无障碍名"也一起锁死
  const b = [...document.querySelectorAll('button[aria-label]')].find((x) => (x.getAttribute('aria-label') || '').startsWith('归墟'))
  b?.click()
})
check(await until((t) => [...document.querySelectorAll('p')].some((p) => (p.textContent || '').includes(t)), 6000, '罗盘针慢下来'),
  '点已应验的传说 → 说出当时那句话')

/*
 * 传说**不并进**全局「已点亮 N / M 格」：那一行数的是可收集的格子
 * （港口/成就/漂流物/遗物），与「航路」同一套处理 —— 各自带自己的进度。
 * 判据复用上面从数据层算出来的 atlasTotal，不写死数字。
 */
check(await until((n) => document.body.innerText.includes(`/ ${n} 格`), 6000, atlasTotal),
  '传说不并进全局格数（与航路一致，各自带进度）')
// ---- 7. 传说兑现那一刻：册子里必须多一页（走真路径，不直接改状态） ----
/*
 * 上面那几条是把 `collectedLegends` 直接写成已兑现（验的是"同一格的两态"）。
 * 这里走**真实路径**：把船开到那片海、结算一天，看册子会不会自己多一页。
 * 之前只有一条通知 + 一条三秒就走的横幅 —— 玩家回头看"这趟带回了什么"，
 * 里面没有它。而传说恰恰是最该被记下来的事。
 */
await page.evaluate(() => {
  window.__gameStore.setState({ collectedLegends: [], logbook: [] })
  const s = window.__gameStore.getState()
  window.__gameStore.setState({ fleet: { ...s.fleet, isSailing: true } })
  // 归墟在 (29.5, 128.5)，开进 90 海里圈内
  window.__gameStore.getState().setShipPosition([29.6, 128.4])
})
await page.evaluate(() => window.__gameStore.getState().advanceDay())
check(await until(() => window.__gameStore.getState().collectedLegends.includes('guixu'), 6000),
  '开进传说海域、结算一天 → 传说兑现')
{
  const pages = await page.evaluate(() => window.__gameStore.getState().logbook
    .filter(e => e.kind === 'legend')
    .map(e => ({ id: e.id, title: e.title, portId: e.portId })))
  check(pages.length === 1, `册子里多了一页（${pages.length} 页 legend）`)
  check(pages[0]?.id === 'legend-guixu' && /传说 · 归墟/.test(pages[0]?.title ?? ''),
    '页题是「传说 · 归墟」')
  /* 传说不属于哪座港：塞一个"最近的港"会让页面写着别处的图 —— 所以 portId 必须是 null，
     这一页没有配图（判据在下面按 DOM 再验一次）。 */
  check(pages[0]?.portId === null, '这一页不挂港口（portId = null，不冒充某座港的见闻）')
}
await page.evaluate(() => window.__gameStore.getState().setActivePanel('event'))
check(await until(() => !!document.querySelector('[data-testid="legend-entry"]'), 8000), '「见闻」页里能看到这一页')
{
  const card = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="legend-entry"]')
    const imgs = el ? [...el.querySelectorAll('[data-testid="logbook-art"]')] : []
    return {
      text: (el?.innerText || '').replace(/\n+/g, ' | '),
      art: el ? imgs.length : -1,
      artSrc: imgs[0]?.getAttribute('src') || '',
    }
  })
  check(/传说 · 归墟/.test(card.text) && /罗盘针慢下来/.test(card.text), '页上有那句原文（不是一句通用说明）')
  /*
   * 2026-12-07 改判：这一页原来一律不配图，理由是"没有港口就别拿别处的油画顶上去"。
   * 现在配的是**这条传说自己的那张画**（assets/legends/<id>.webp），不是借来的港口图，
   * 所以判据从"不许有图"换成"有图也只能是它自己的"。
   */
  check(card.artSrc === '' || /\/legends\//.test(card.artSrc),
    `这一页要么不配图，要么只配它自己的画（实际 ${card.artSrc || '无图'}）`)
}
/* 再结算一天：同一片海不会写第二页（id 稳定 + legendPending 兑完返回 null） */
await page.evaluate(() => window.__gameStore.getState().advanceDay())
check(await until(() => window.__gameStore.getState().logbook.filter(e => e.kind === 'legend').length === 1, 6000),
  '再结算一天也不重复写页（同一片海只兑现一次）')

check(errors.length === 0, `全程 0 运行时错误${errors.length ? '（' + errors.slice(0, 2).join(' | ') + '）' : ''}`)

console.log(`\n航海日志 e2e：${pass} 通过 / ${fail} 失败`)
await browser.close()
if (fail > 0) process.exit(1)
