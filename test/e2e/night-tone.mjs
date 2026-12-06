// 一夜之间，21 个港口的夜色应该是"同一种夜"。
//
// 【这条判据要抓什么】岸上那张画从 1 张（harbor_europe）换成了 18 张油画，
// 而夜幕是一层**固定 alpha 的深蓝暗罩**。18 张画本身色温差很大
// （昼间中景 R-B：里斯本 +57 → 韦拉克鲁斯 −23，跨 80 级），于是：
//   · 冷色画 + 蓝罩 → 蓝得发艳（R-B −32）
//   · 暖色画 + 蓝罩 → 暖蓝相消，近乎中性灰（R-B −16），像灰褐色的黄昏
// 玩家从塞维利亚开去拿骚，夜里像换了台监视器。
//
// 修法是夜幕之上加一层 `mix-blend-mode: color`（只换色相、不动亮度）。
// 下面量的就是"换港之后还一不一样"。
//
// 【为什么必须钉死相位】一昼夜只有 480 秒。若只写 `__shiftMs = 常量`，
// 真实时钟照走，三个港跑完就是几秒到几十秒的日相差，
// 夜幕 opacity 会跟着漂 —— 量出来的差异根本不是"港口不同"造成的。
// 第一版探针就栽在这里（后几个港 veil 0.705 vs 前几个 0.80，一度被误读成"这港的夜更亮"）。
//
// 跑法：node test/e2e/night-tone.mjs      （dev server 5174）
let puppeteer
try {
  puppeteer = (await import('puppeteer-core')).default
} catch {
  puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default
}

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const BASE = process.env.GAME_URL ?? 'http://127.0.0.1:5174/Age-of-Discovery/'
const SHOTS = process.env.SHOTS_DIR ?? '.workbuddy/shots'
const sleep = ms => new Promise(r => setTimeout(r, ms))

const DAY = 480000
const NIGHT = 273600   // 相位 0.75 = 午夜
/** 五个港挑色温两端（昼间中景 R-B）：里斯本 +57 / 加的斯 +42 / 广州 +18 / 开普敦 −7 / 埃米纳 −32 */
const PORTS = [
  { id: 7, name: '里斯本', dayRB: '+57（最暖）' },
  { id: 20, name: '加的斯', dayRB: '+42（暖）' },
  { id: 21, name: '广州', dayRB: '+18（偏暖）' },
  { id: 10, name: '开普敦', dayRB: '−7（偏冷）' },
  { id: 9, name: '埃米纳', dayRB: '−32（最冷）' },
]

let pass = 0, fail = 0
const check = (ok, msg) => { if (ok) { pass++; console.log('  ✓ ' + msg) } else { fail++; console.log('  ✗ ' + msg) } }

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message))
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 })
await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 90000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'networkidle2', timeout: 90000 })
await page.evaluate(() => window.__gameStore.setState({
  gamePhase: 'playing', tutorialStep: -1, showHelp: false, activePanel: null,
  dialogueSeen: ['opening_pilot'], logbook: [], claimedVictories: [], collectedDebris: [],
}))
await sleep(900)
check(await page.evaluate(() => !!window.__gameStore), 'dev 状态钩子可用')

await page.evaluate(() => {
  window.__realNow = performance.now.bind(performance)
  Object.defineProperty(performance, 'now', {
    configurable: true,
    value: () => window.__realNow() + (window.__shiftMs || 0),
  })
})
/** 钉死相位：shiftMs 让"现在"恰好落在 NIGHT，而不是"从此刻起往后 NIGHT" */
const pinNight = () => page.evaluate(({ NIGHT, DAY }) => {
  window.__shiftMs = NIGHT - (window.__realNow() % DAY)
}, { NIGHT, DAY })

/** 中景带取样：避开左上地点铭牌（x .09~.45 / y .13~.45）与底部服务板 */
const measure = async () => {
  const shot = await page.screenshot()
  return page.evaluate(async b64 => {
    const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode()
    const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight
    const ctx = c.getContext('2d'); ctx.drawImage(im, 0, 0)
    const pick = (x0, y0, x1, y1) => {
      const x = Math.round(x0 * c.width), y = Math.round(y0 * c.height)
      const w = Math.max(1, Math.round((x1 - x0) * c.width)), h = Math.max(1, Math.round((y1 - y0) * c.height))
      const d = ctx.getImageData(x, y, w, h).data
      let r = 0, g = 0, b = 0, n = 0
      for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++ }
      r /= n; g /= n; b /= n
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b)
      return {
        rb: +(r - b).toFixed(1),
        sat: +(100 * (mx - mn) / Math.max(mx, 1)).toFixed(1),
        lum: +(0.2126 * r + 0.7152 * g + 0.0722 * b).toFixed(1),
      }
    }
    const op = sel => { const el = document.querySelector(sel); return el ? +getComputedStyle(el).opacity : null }
    return { 中景: pick(0.52, 0.26, 0.84, 0.44), veil: op('[data-testid="harbor-night-veil"]'), hue: op('[data-testid="harbor-night-hue"]') }
  }, shot.toString('base64'))
}

const rows = []
for (const p of PORTS) {
  await page.evaluate((id) => {
    const s = window.__gameStore.getState()
    window.__gameStore.setState({
      fleet: { ...s.fleet, currentPortId: id, isSailing: false },
      weather: { ...s.weather, kind: 'clear' },
    })
    window.__mapStore.getState().setViewMode('harbor')
  }, p.id)
  await page.waitForFunction(() => {
    const i = document.querySelector('[data-testid="harbor-backdrop"]')
    const v = document.querySelector('[data-testid="harbor-view"]')
    return !!i && i.complete && i.naturalWidth > 0 && !!v && +getComputedStyle(v).opacity > 0.99
  }, { timeout: 15000, polling: 120 }).catch(() => {})
  // 日相每 250ms 才写一次，挪完要等它落地
  await pinNight(); await sleep(700)
  const m = await measure()
  rows.push({ ...p, ...m })
  await page.screenshot({ path: `${SHOTS}/night-tone-${p.id}.png` }).catch(() => {})
  console.log(`  港${p.id} ${p.name.padEnd(4)} veil ${m.veil} hue ${m.hue} | 中景 彩度 ${m.中景.sat} R-B ${m.中景.rb} 亮度 ${m.中景.lum}`)
}

const spread = a => +(Math.max(...a) - Math.min(...a)).toFixed(1)

/* ── ① 同一时刻：三个港的夜幕必须是同一个值（守的是"探针自己有没有跑偏"）── */
const veils = rows.map(r => r.veil)
check(spread(veils) <= 0.02, `五港的相位是同一个午夜（veil ${veils.join(' / ')}，极差 ${spread(veils)}）`)

/* ── ② 色温一致：极差 ≤ 8 级（修前 16，修后 4.2）── */
const rbs = rows.map(r => r.中景.rb)
check(spread(rbs) <= 8, `换港不换"夜色"：中景 R-B 极差 ${spread(rbs)} ≤ 8（${rbs.join(' / ')}）`)

/* ── ③ 彩度一致：极差 ≤ 14（修前 21.3，修后 10.2）── */
const sats = rows.map(r => r.中景.sat)
check(spread(sats) <= 14, `彩度极差 ${spread(sats)} ≤ 14（${sats.join(' / ')}）`)

/* ── ④ 夜还得是夜：不能为了"统一"把画面提亮成黄昏 ── */
check(rows.every(r => r.中景.lum >= 30 && r.中景.lum <= 55),
  `中景亮度都在夜里（${rows.map(r => r.中景.lum).join(' / ')}，应 30~55）`)

/* ── ⑤ 中和层真的挂上了（不然上面几条会"通过"在没生效的层上）── */
check(rows.every(r => r.hue !== null && r.hue > 0.5),
  `色相中和层在深夜是开着的（${rows.map(r => r.hue).join(' / ')} > 0.5）`)

check(errors.length === 0, `无页面错误（${errors.length}）`)
if (errors.length) console.log(errors.slice(0, 3).map(e => '    ' + e).join('\n'))

await browser.close()
console.log(`\n夜色调 e2e：${pass} 通过 / ${fail} 失败`)
process.exit(fail ? 1 : 0)
