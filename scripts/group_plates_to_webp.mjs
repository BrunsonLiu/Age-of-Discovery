// 成就墙「三面墙」的分组版面：1024×640 源图 → 240×150 WebP
//
// 【为什么不用裁切】三张源图恰好是 1024×640 = 16:10，而段头版面就是 16:10
// （桌面 96×60 / 手机 72×45）。比例一致，按比例缩下去就是原构图 ——
// 主体（灯笼 / 摊开的册子 / 书堆与天平）一个不丢。
// 这一点必须先量：前两轮的图标都要裁 alpha 边界，因为它们留白比例各不相同；
// 这三张是全幅风景式静物，四周的暗角是构图的一部分，裁掉反而让主体顶到边。
//
// 【240 宽的来历】桌面显示 96px，240 = 2.5 倍，2x 屏上还有 1.25 倍余量；
// 再往上（512）单价翻三倍而屏上察觉不到 —— 96px 宽的图里没有细节。
//
// 附带产出 `_plates.png`（对照组）：把三张按**实际显示尺寸**并排画出来。
// 判据是「不读字能不能分辨这三组」，所以必须在 1:1 尺寸下看，不能看大图。
import puppeteer from 'puppeteer-core'
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const SRC = 'C:/Users/Brunson/Downloads/Age-of-Discovery-art-assets'
const OUT = 'src/assets/logbook'
const W = 240
const H = 150

/** 分组 key → 源文件名。key 必须与 ACHIEVEMENT_GROUPS 的 key 一致 */
const MAP = {
  trade: 'grp_commerce.webp',
  voyage: 'grp_voyage.webp',
  lore: 'grp_lore.webp',
}

if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true })

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--no-sandbox'],
})
const page = await browser.newPage()
await page.goto('about:blank')

let total = 0
const urls = {}
for (const [key, file] of Object.entries(MAP)) {
  const src = readFileSync(join(SRC, file))
  const dataUri = 'data:image/webp;base64,' + src.toString('base64')
  const out = await page.evaluate(async ({ dataUri, W, H }) => {
    const img = new Image()
    img.src = dataUri
    await img.decode()
    const c = document.createElement('canvas')
    c.width = W; c.height = H
    const g = c.getContext('2d')
    g.imageSmoothingEnabled = true
    g.imageSmoothingQuality = 'high'
    g.drawImage(img, 0, 0, W, H)
    // 亮度签名：8×8 网格的平均亮度，只用来量化「三张在缩略尺寸下差多少」
    const d = g.getImageData(0, 0, W, H).data
    const sig = []
    for (let by = 0; by < 8; by++) for (let bx = 0; bx < 8; bx++) {
      let sum = 0, n = 0
      const x0 = Math.floor(bx * W / 8), x1 = Math.floor((bx + 1) * W / 8)
      const y0 = Math.floor(by * H / 8), y1 = Math.floor((by + 1) * H / 8)
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = (y * W + x) * 4
        sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]
        n++
      }
      sig.push(Math.round(sum / n))
    }
    return { url: c.toDataURL('image/webp', 0.90), w: img.naturalWidth, h: img.naturalHeight, sig }
  }, { dataUri, W, H })
  const buf = Buffer.from(out.url.split(',')[1], 'base64')
  writeFileSync(join(OUT, `${key}.webp`), buf)
  urls[key] = out.url
  total += buf.length
  console.log(` ${key.padEnd(7)} ${out.w}×${out.h} → ${W}×${H}  ${(buf.length / 1024).toFixed(1)}KB`)
  console.log(`   亮度 8×8 签名（0-255）：${out.sig.join(' ')}`)
}

/** 两两之间的签名距离（平均绝对差）。这是「能不能分辨」的量化底噪 */
const sigs = {}
for (const [key, file] of Object.entries(MAP)) {
  const src = readFileSync(join(SRC, file))
  const dataUri = 'data:image/webp;base64,' + src.toString('base64')
  sigs[key] = await page.evaluate(async ({ dataUri }) => {
    const img = new Image(); img.src = dataUri; await img.decode()
    const c = document.createElement('canvas'); c.width = 240; c.height = 150
    const g = c.getContext('2d'); g.drawImage(img, 0, 0, 240, 150)
    const d = g.getImageData(0, 0, 240, 150).data
    const sig = []
    for (let by = 0; by < 8; by++) for (let bx = 0; bx < 8; bx++) {
      let sum = 0, n = 0
      for (let y = Math.floor(by * 150 / 8); y < Math.floor((by + 1) * 150 / 8); y++)
        for (let x = Math.floor(bx * 240 / 8); x < Math.floor((bx + 1) * 240 / 8); x++) {
          const i = (y * 240 + x) * 4
          sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; n++
        }
      sig.push(sum / n)
    }
    return sig
  }, { dataUri })
}
console.log('\n两两平均亮度差（8×8 网格）：')
const keys = Object.keys(MAP)
for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
  const a = sigs[keys[i]], b = sigs[keys[j]]
  const d = a.reduce((s, v, k) => s + Math.abs(v - b[k]), 0) / a.length
  console.log(`  ${keys[i]} vs ${keys[j]}: ${d.toFixed(2)}`)
}

/** 对照组：按显示尺寸并排（桌面 96×60、手机 72×45） */
const sheet = `<!doctype html><meta charset="utf-8">
<style>
  body{margin:0;background:#14100b;padding:16px;font:12px/1.4 sans-serif;color:#c9a35e}
  .row{display:flex;gap:16px;align-items:flex-start;margin-bottom:14px}
  .cell{display:flex;flex-direction:column;gap:4px}
  img{display:block;border:1px solid rgba(201,163,94,.3)}
</style>
${[['桌面 96×60', 96, 60], ['手机 72×45', 72, 45], ['实际像素 240×150', 240, 150]].map(([label, w, h]) => `
<div>${label}</div>
<div class="row">${keys.map(k => `<div class="cell"><img src="${urls[k]}" style="width:${w}px;height:${h}px"><span>${k}</span></div>`).join('')}</div>`).join('')}`
writeFileSync(join('.workbuddy', '_plates.html'), sheet)
const p2 = await browser.newPage()
await p2.setViewport({ width: 900, height: 460, deviceScaleFactor: 2 })
await p2.goto('file://' + join(process.cwd(), '.workbuddy', '_plates.html').replace(/\\/g, '/'))
await p2.screenshot({ path: join('.workbuddy', 'shots', '_plates.png') })
await browser.close()
console.log(`\n共 ${keys.length} 张，合计 ${(total / 1024).toFixed(1)}KB → ${OUT}/`)
console.log('对照组：.workbuddy/shots/_plates.png')
