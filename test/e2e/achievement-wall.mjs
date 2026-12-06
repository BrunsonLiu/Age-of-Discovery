// 成就殿：三面墙（商路 / 航迹 / 见闻）+ 17 枚勋章图。
//
// 【为什么单独一套】成就页从"一张卡片墙"改成"三面分组墙 + 勋章"之后，
// 最容易坏的不是样式，是**数字**与**分组完整性**：
//   · 每面墙的进度加起来必须等于顶部那个总数（不然界面自相矛盾）
//   · 17 条一条都不许从墙上掉下来（拼错 group 就会静默消失）
//   · 已得 / 未得必须一眼分得开（现在是原色 vs 灰度压暗，不是描边了）
// 这三件事单测只能查源码字符串，查不到"渲染出来到底几条"。
let puppeteer
try { puppeteer = (await import('puppeteer-core')).default }
catch { puppeteer = (await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js')).default }

import { mkdirSync } from 'node:fs'
const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
// AOD_BASE 可指向 preview（5180）或别的端口：改 tailwind.config 之类的东西要重启 dev 才生效，
// 这时直接拿 build 产物验更省事。
const BASE = (process.env.GAME_URL || process.env.AOD_BASE) ?? 'http://localhost:5174/Age-of-Discovery/'
const SHOTS = '.workbuddy/shots'
mkdirSync(SHOTS, { recursive: true })

let pass = 0
const fails = []
const check = (ok, label) => {
  if (ok) { pass++; console.log('  ✓', label) }
  else { fails.push(label); console.log('  ✗ FAIL:', label) }
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
await page.setViewport({ width: 1440, height: 900 })
const errs = []
page.on('pageerror', (e) => errs.push(e.message))

await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
await page.reload({ waitUntil: 'networkidle2', timeout: 60000 })
await page.waitForFunction(() => !!window.__gameStore && !!window.__mapStore, { timeout: 30000 })
await sleep(900)

const EARNED = ['first_trade', 'merchant_1000', 'explorer_5', 'sailor_50', 'eventful_15', 'relic_collector']
await page.evaluate((earned) => {
  window.__gameStore.setState({
    gamePhase: 'playing', tutorialStep: -1, showHelp: false,
    dialogueSeen: ['opening_pilot'], activePanel: null,
    logbook: [], claimedVictories: [], collectedDebris: [], collectedRelics: [], collectedLegends: [],
    achievements: earned,
  })
  const d = window.__dialogueStore
  for (let i = 0; i < 12 && d?.getState?.().scriptId; i++) d.getState().skip()
  window.__gameStore.setState({ showHelp: false, activePanel: null })
  window.__mapStore.getState().openLogbook('achievement')
}, EARNED)
await sleep(1100)

/* ── 一、三面墙都在，顺序固定 ── */
console.log('=== 三面墙 ===')
const walls = await page.evaluate(() => {
  const els = [...document.querySelectorAll('[data-testid^="ach-group-"]')]
    .filter(el => /^ach-group-(trade|voyage|lore)$/.test(el.getAttribute('data-testid')))
  return els.map(el => ({
    key: el.getAttribute('data-testid').replace('ach-group-', ''),
    top: Math.round(el.getBoundingClientRect().top),
    count: (el.querySelector('[data-testid^="ach-group-count-"]')?.textContent || '').trim(),
  }))
})
check(walls.length === 3, `三面墙都在（实际 ${walls.length}）`)
check(walls.map(w => w.key).join(',') === 'trade,voyage,lore',
  `顺序是 商路 → 航迹 → 见闻（${walls.map(w => w.key).join(',')}）`)
check(walls.every(w => w.top > 0) && walls[0].top < walls[1].top && walls[1].top < walls[2].top,
  '三面墙自上而下排列（不是叠在一起）')

/* ── 二、每组进度加起来 = 顶部总数 ── */
console.log('=== 数字对账 ===')
const nums = await page.evaluate(() => {
  /*
   * 2026-11-18：页头的计数从"紧跟在「已得」后面"改成"落在右端"（与其它四页的页头一致）。
   * 原来那条正则要求数字**紧贴**「已得」，改成右对齐后中间隔着一句说明，就再也匹配不上了 ——
   * 而这条断言守的是"三面墙的已得之和等于总数"，不是"数字写在哪"。
   * 现在读页头那个计数自己的 data-testid。
   */
  const headEl = document.querySelector('[data-testid="ach-head-count"]')
  const hm = headEl ? (headEl.textContent || '').match(/(\d+)\s*\/\s*(\d+)/) : null
  const head = hm ? [Number(hm[1]), Number(hm[2])] : []
  const groups = [...document.querySelectorAll('[data-testid^="ach-group-count-"]')].map(el => {
    const m = (el.textContent || '').match(/(\d+)\s*\/\s*(\d+)/)
    return m ? [Number(m[1]), Number(m[2])] : null
  })
  const cards = [...document.querySelectorAll('[data-testid^="achievement-"]')]
    .filter(el => /^achievement-/.test(el.getAttribute('data-testid')))
  const on = cards.filter(el => el.getAttribute('data-earned') === '1')
  return {
    head, groups,
    cards: cards.length,
    earnedCards: on.length,
    earnedIds: on.map(el => el.getAttribute('data-testid').replace('achievement-', '')),
  }
})
check(nums.groups.every(g => g && g.length === 2), '每面墙都有「已得 / 总数」')
const sumOn = nums.groups.reduce((a, g) => a + (g ? g[0] : 0), 0)
const sumAll = nums.groups.reduce((a, g) => a + (g ? g[1] : 0), 0)
check(sumOn === nums.head[0], `三面墙已得之和 = 顶部已得（${sumOn} vs ${nums.head[0]}）`)
check(sumAll === nums.head[1], `三面墙总数之和 = 顶部总数（${sumAll} vs ${nums.head[1]}）`)
check(nums.cards === nums.head[1], `墙上的卡数 = 总数（${nums.cards} 张 / ${nums.head[1]}）`)
check(nums.earnedCards === EARNED.length, `已得卡 ${EARNED.length} 张（实际 ${nums.earnedCards}）`)
check(EARNED.every(id => nums.earnedIds.includes(id)),
  `点亮的正是设的那几条（${nums.earnedIds.join(',')}）`)

/* ── 三、勋章：贴的是真图，已得原色 / 未得压暗 ── */
/*
 * 【判据为什么从 svg 改成 img】2026-12-06 之前这里是一枚**画出来的**章
 * （`<circle>` 盘面 + `<path>` 绶带 + 24px lucide 图标），理由是"项目里没有
 * 17 张勋章素材"。素材到了（17 枚 112×128，显示 56×64 正好 2 倍），
 * 于是"已得实线金环 / 未得虚线暗环"这套判据整个失效 —— 环没了。
 *
 * 换成的四条，一条都不许退化成"看类名"：
 *   ① 两枚都是真 `<img>` 且 `naturalWidth>0`（404 会读成 0，缺文件也不白屏）；
 *   ② 显示 56×64（±1）—— 与卡片宽度同一条判据，见第五节；
 *   ③ 已得**实测更亮**：把两枚勋章的方框各自截一张小图，算平均亮度，
 *      已得必须是未得的 **2 倍**以上。阈值不是拍的：正常状态实测 2.61；
 *      把未得的 `grayscale(1) brightness(.5)` 删掉、只留 `contrast(1.04)`，
 *      比值掉到 **1.55** —— 1.5 这个阈值抓不住那种退化，2.0 才抓得住。
 *      （这块裁图里同时含卡片底色，已得卡的底本来就亮一点；不影响结论，
 *       但要清楚这 2 倍里有一部分是底色贡献的。）
 *   ④ 17 枚**两两可分辨**：8×8 亮度签名，任意一对的平均绝对差 ≥ 6
 *      （满量程 255）—— 防的是"拿同一张图复制 17 份"这种降级。
 * 第 ③ 条会同时吃到卡片底色（已得卡的底本来就亮一点），但这不影响结论：
 * 要证的是"一眼能分开"，底色也是"分开"的一部分。
 */
console.log('=== 勋章 ===')

/** 取一枚勋章的方框 + 元数据 */
const medalMeta = async (id) => page.evaluate((id) => {
  const card = document.querySelector(`[data-testid="achievement-${id}"]`)
  const el = card?.querySelector(`[data-testid="medal-${id}"]`)
  const img = el?.querySelector('img')
  const r = el?.getBoundingClientRect()
  return {
    earned: card?.getAttribute('data-earned'),
    img: !!img,
    src: img?.getAttribute('src') || null,
    nw: img?.naturalWidth || 0,
    nh: img?.naturalHeight || 0,
    w: r ? Math.round(r.width) : 0,
    h: r ? Math.round(r.height) : 0,
    filter: img ? getComputedStyle(img).filter : null,
    box: r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null,
  }
}, id)

/** 截一块方框、算平均亮度（0~255） */
const cropLuma = async (box) => {
  const buf = await page.screenshot({
    clip: { x: Math.floor(box.x), y: Math.floor(box.y), width: Math.ceil(box.w), height: Math.ceil(box.h) },
  })
  return page.evaluate(async (b64) => {
    const img = new Image()
    img.src = 'data:image/png;base64,' + b64
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.naturalWidth; c.height = img.naturalHeight
    const g = c.getContext('2d')
    g.drawImage(img, 0, 0)
    const d = g.getImageData(0, 0, c.width, c.height).data
    let sum = 0
    for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]
    return +(sum / (d.length / 4)).toFixed(1)
  }, buf.toString('base64'))
}

const on = await medalMeta('first_trade')       // 已得
const off = await medalMeta('merchant_5000')    // 未得
check(on.img && off.img, '已得与未得都贴了真图（不是自绘盘）')
check(on.nw > 0 && off.nw > 0, `两张都真解码了（naturalWidth ${on.nw} / ${off.nw}）`)
check(on.nw === 112 && on.nh === 128, `素材是显示尺寸的 2 倍（${on.nw}×${on.nh}，DPR2 不糊）`)
check(on.w === 56 && on.h === 64 && off.w === 56 && off.h === 64,
  `显示 56×64（已得 ${on.w}×${on.h} / 未得 ${off.w}×${off.h}）`)
check(on.filter !== off.filter, `已得与未得的滤镜不同（${on.filter} / ${off.filter}）`)
check(/grayscale/.test(off.filter || ''), '未得是灰度压暗（同一幅画褪色，形状还认得出）')

const lumOn = await cropLuma(on.box)
const lumOff = await cropLuma(off.box)
check(lumOn >= lumOff * 2,
  `已得那枚实测更亮（${lumOn} vs ${lumOff}，比值 ${(lumOn / lumOff).toFixed(2)}，要 ≥2）`)

/* 17 枚两两可分辨：8×8 亮度签名，透明处记 0（章是透明的，形状就是差异本身） */
const sigDist = await page.evaluate(async () => {
  const srcs = [...document.querySelectorAll('[data-testid^="medal-"] img')].map(i => i.currentSrc || i.src)
  const sig = async (src) => {
    const img = new Image()
    img.src = src
    await img.decode()
    const c = document.createElement('canvas')
    c.width = 8; c.height = 8
    const g = c.getContext('2d')
    g.drawImage(img, 0, 0, 8, 8)
    const d = g.getImageData(0, 0, 8, 8).data
    const out = []
    for (let i = 0; i < 64; i++) {
      out.push(d[i * 4 + 3] > 20 ? 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2] : 0)
    }
    return out
  }
  const sigs = []
  for (const s of srcs) sigs.push(await sig(s))
  let min = 255, pair = ''
  for (let a = 0; a < sigs.length; a++) {
    for (let b = a + 1; b < sigs.length; b++) {
      let sum = 0
      for (let i = 0; i < 64; i++) sum += Math.abs(sigs[a][i] - sigs[b][i])
      const d = sum / 64
      if (d < min) { min = d; pair = `${a}/${b}` }
    }
  }
  return { n: sigs.length, min: +min.toFixed(2), pair }
})
check(sigDist.n >= 17, `墙上有 ≥17 枚勋章图（实际 ${sigDist.n}）`)
check(sigDist.min >= 6,
  `17 枚两两可分辨（最像的一对 ${sigDist.pair} 距离 ${sigDist.min}，满量程 255）`)

/* ── 四、已得卡的底真的画出来了（Tailwind 会静默丢掉不合法的透明度） ── */
{
  const bg = await page.evaluate(() => {
    const parse = (s) => (s.match(/[\d.]+/g) || []).slice(0, 4).map(Number)
    const on = document.querySelector('[data-testid="achievement-first_trade"]')
    const off = document.querySelector('[data-testid="achievement-merchant_5000"]')
    return {
      on: parse(getComputedStyle(on).backgroundColor),
      off: parse(getComputedStyle(off).backgroundColor),
    }
  })
  check(bg.on.join(',') !== bg.off.join(','),
    `已得卡与未得卡的底色不同（${bg.on.join(',')} vs ${bg.off.join(',')}）`)
}

/* ── 五、未得卡的文字真的读得清 ── */
console.log('=== 对比度 ===')
const contrast = await page.evaluate(() => {
  const lum = (rgb) => {
    const c = rgb.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) })
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
  }
  const parse = (s) => (s.match(/\d+(\.\d+)?/g) || []).slice(0, 3).map(Number)
  const card = document.querySelector('[data-testid="achievement-merchant_5000"]')
  const p = card?.querySelector('p')
  if (!p) return null
  const fg = parse(getComputedStyle(p).color)
  // 卡片底是半透明叠在册子底上的，这里退一步：拿最接近的实际背景（body 计算色）
  const bg = parse(getComputedStyle(document.querySelector('[data-testid="logbook-screen"]') || document.body).backgroundColor)
  const l1 = lum(fg), l2 = lum(bg.length === 3 ? bg : [14, 17, 20])
  return { ratio: +(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2)), fg }
})
check(!!contrast && contrast.ratio >= 4.5,
  `未得卡的说明文字对比度 ${contrast?.ratio}:1（12px 小字要 ≥4.5）`)

/* ── 五、宽屏与窄屏都不崩 ── */
console.log('=== 两档宽度 ===')
await page.screenshot({ path: `${SHOTS}/ach-wall-1440.png` })
for (const [w, h] of [[1920, 1080], [1024, 768]]) {
  await page.setViewport({ width: w, height: h })
  await sleep(500)
  const box = await page.evaluate(() => {
    const card = document.querySelector('[data-testid="achievement-first_trade"]')
    if (!card) return null
    const r = card.getBoundingClientRect()
    const el = card.querySelector('[data-testid="medal-first_trade"]')
    const sr = el?.getBoundingClientRect()
    return { w: Math.round(r.width), h: Math.round(r.height), medal: Math.round(sr?.width || 0) }
  })
  check(!!box && box.w >= 240 && box.medal === 56,
    `${w} 下卡片宽 ${box?.w}px、勋章 56×64（实际 ${box?.medal}）`)
}
await page.screenshot({ path: `${SHOTS}/ach-wall-1024.png` })

/* ── 六、段头版面：三面墙各一块，而且三块必须彼此可分辨 ── */
/*
 * 【为什么用像素算，不用"图在不在"算】
 * 三张素材都是同一套布光的暖棕静物（书堆 / 灯笼 / 摊开的册子）。放进段头之后
 * 真正的问题是**在 128×80 下这三块看起来是不是同一张图** —— 如果看起来一样，
 * 那它们就只是三块装饰，白占了 85px 一行。这一条只能量：
 * 把每块缩到 8×8 的平均亮度签名，两两比平均绝对差。
 * 实测 12.70 / 14.07 / 13.03（满量程 255），阈值取 8。
 * 反向验证：把其中一张换成另一张的副本 → 那一对距离变 0 → 红。
 */
console.log('=== 段头版面 ===')
const KEYS = ['trade', 'voyage', 'lore']
async function readPlates() {
  return page.evaluate((KEYS) => {
    const sig = {}
    const meta = {}
    const style = (el) => getComputedStyle(el)
    // 页面上实际渲染的那一块（不是文件）：缺图时 img 不在，key 也就不在
    for (const img of document.querySelectorAll('[data-group-plate]')) {
      const key = img.getAttribute('data-group-plate')
      if (!KEYS.includes(key)) continue
      const r = img.getBoundingClientRect()
      const head = img.parentElement
      const h3 = head.querySelector('h3')
      const cnt = head.querySelector('[data-testid^="ach-group-count-"]')
      const hr = h3.getBoundingClientRect()
      const cr = cnt.getBoundingClientRect()
      const hit = (a, b) => !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top)
      meta[key] = {
        w: Math.round(r.width), h: Math.round(r.height),
        loaded: img.complete && img.naturalWidth > 0,
        gap: Math.round(hr.left - r.right),
        hitsTitle: hit(r, hr),
        hitsCount: hit(r, cr),
        // 折行判据 = 行盒个数，用 Range 取 rect 再按 top 聚簇：
        // 「2 / 7」是三个文本段拼的，inline 盒按段拆 rect（实测 3 个），
        // 而那三个 rect 在同一条水平线上 —— 直接数 rect 会把单行读成三行。
        countRects: (() => {
          const rg = document.createRange(); rg.selectNodeContents(cnt)
          const tops = [...rg.getClientRects()].map(x => x.top).sort((a, b) => a - b)
          let n = 0, last = -1e9
          for (const t of tops) if (t - last > 3) { n++; last = t }
          return n
        })(),
        inSection: !!img.closest(`[data-testid="ach-group-${key}"]`),
      }
      // 8×8 亮度签名 —— 量的就是屏上那一眼
      const c = document.createElement('canvas'); c.width = 48; c.height = 30
      const g = c.getContext('2d'); g.drawImage(img, 0, 0, 48, 30)
      const d = g.getImageData(0, 0, 48, 30).data
      const s = []
      for (let by = 0; by < 8; by++) for (let bx = 0; bx < 8; bx++) {
        let sum = 0, n = 0
        for (let y = Math.floor(by * 30 / 8); y < Math.floor((by + 1) * 30 / 8); y++)
          for (let x = Math.floor(bx * 48 / 8); x < Math.floor((bx + 1) * 48 / 8); x++) {
            const i = (y * 48 + x) * 4
            sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; n++
          }
        s.push(sum / n)
      }
      sig[key] = s
    }
    return { meta, sig }
  }, KEYS)
}
const DISTINCT_MIN = 8
{
  await page.setViewport({ width: 1440, height: 900 })
  await sleep(500)
  const { meta, sig } = await readPlates()
  check(KEYS.every(k => !!meta[k]), `三面墙各有一块版面（${KEYS.map(k => (meta[k] ? k : `${k}!缺`)).join(',')}）`)
  check(KEYS.every(k => meta[k]?.inSection), '每块版面都长在自己那面墙的段头里（不是错挂到别组）')
  check(KEYS.every(k => meta[k]?.loaded), '三张图都真的解码出来了（naturalWidth > 0）')
  check(KEYS.every(k => meta[k] && Math.abs(meta[k].w / meta[k].h - 1.6) < 0.03),
    `版面是 16:10（${KEYS.map(k => meta[k] && `${meta[k].w}×${meta[k].h}`).join(' ')}）`)
  check(KEYS.every(k => meta[k] && !meta[k].hitsTitle && !meta[k].hitsCount && meta[k].gap >= 8),
    '版面不压标题、不压计数，且与标题至少隔 8px')
  check(KEYS.every(k => meta[k]?.countRects === 1),
    `段头的计数没有被版面挤成两行（行盒数 ${KEYS.map(k => meta[k]?.countRects).join('/')}）`)
  // 两两距离：缺签名按 0 算（缺一块必须红，不是"空数组恒真"）
  const dist = (a, b) => (sig[a] && sig[b])
    ? +(sig[a].reduce((s, v, i) => s + Math.abs(v - sig[b][i]), 0) / sig[a].length).toFixed(2)
    : 0
  const pairs = [['trade', 'voyage'], ['trade', 'lore'], ['voyage', 'lore']]
  for (const [a, b] of pairs) {
    const d = dist(a, b)
    check(d >= DISTINCT_MIN, `${a} 与 ${b} 的版面能分辨（亮度签名差 ${d} ≥ ${DISTINCT_MIN}）`)
  }
}
{
  // 手机段头吃掉 80px：390 下最容易把「2 / 7」挤成两行，单独量一次
  await page.setViewport({ width: 390, height: 844 })
  await sleep(500)
  const { meta } = await readPlates()
  check(KEYS.every(k => meta[k] && meta[k].w === 80 && meta[k].h === 50),
    `390 下版面 80×50（实际 ${KEYS.map(k => meta[k] && `${meta[k].w}×${meta[k].h}`).join(' ')}）`)
  check(KEYS.every(k => meta[k] && !meta[k].hitsTitle && !meta[k].hitsCount && meta[k].countRects === 1),
    '390 下不压标题、不压计数、计数不折行')
  await page.setViewport({ width: 1440, height: 900 })
}

check(errs.length === 0, `无 pageerror（${errs.slice(0, 2).join(' | ')}）`)

console.log(`\n${pass} 通过 / ${fails.length} 失败`)
if (fails.length) { console.log('失败项：'); fails.forEach(f => console.log('  -', f)) }
await browser.close()
process.exit(fails.length ? 1 : 0)
