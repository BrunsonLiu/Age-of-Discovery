// 门牌图标：512 源图 → 裁 alpha 边界 → 96px WebP
//
// 与 `goods_icons_to_webp.mjs` 同一套做法（裁边界 → 按比例装进方框 → WebP），
// 只是输出尺寸不同：门牌上的图标显示 24px，96px 在 3x 屏上还有 1.3 倍余量。
//
// 【为什么不是 5 张全用】素材里只有 4 张能对上五块门牌：
//   商行 = 天平与砝码、港务 = 补给桶、造船厂 = 船体肋骨＋锯斧、酒馆 = 三角帽＋钱袋。
//   「航海日志」没有对应的图（没有册子/羽毛笔那一类），所以它继续用线稿图标；
//   `svc_shipwright-hammer`（一把锤子）与 `svc_ship-frame` 同义但信息更少，
//   一个门牌只放一幅图，取信息密度更高的船体图 —— 那张不进口袋。
import puppeteer from 'puppeteer-core'
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const SRC = 'C:/Users/Brunson/Downloads/Age-of-Discovery-art-assets'
const OUT = 'src/assets/services'
const SIZE = 96
const PAD = 0.05

/** 门牌 key → 源文件名 */
const MAP = {
  trade: 'svc_scales-trade.png',
  port: 'svc_barrel-provisions.png',
  shipyard: 'svc_ship-frame.png',
  tavern: 'svc_recruit-hat.png',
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
for (const [key, file] of Object.entries(MAP)) {
  const src = readFileSync(join(SRC, file))
  const dataUri = 'data:image/png;base64,' + src.toString('base64')
  const out = await page.evaluate(async ({ dataUri, SIZE, PAD }) => {
    const img = new Image()
    img.src = dataUri
    await img.decode()
    const w = img.naturalWidth, h = img.naturalHeight
    const c0 = document.createElement('canvas')
    c0.width = w; c0.height = h
    const g0 = c0.getContext('2d')
    g0.drawImage(img, 0, 0)
    const d = g0.getImageData(0, 0, w, h).data
    let x0 = w, y0 = h, x1 = -1, y1 = -1
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1
    const box = SIZE * (1 - 2 * PAD)
    const k = Math.min(box / cw, box / ch)
    const dw = Math.round(cw * k), dh = Math.round(ch * k)
    const c1 = document.createElement('canvas')
    c1.width = SIZE; c1.height = SIZE
    const g1 = c1.getContext('2d')
    g1.imageSmoothingEnabled = true
    g1.imageSmoothingQuality = 'high'
    g1.drawImage(img, x0, y0, cw, ch, Math.round((SIZE - dw) / 2), Math.round((SIZE - dh) / 2), dw, dh)
    return { url: c1.toDataURL('image/webp', 0.92), bbox: [cw, ch] }
  }, { dataUri, SIZE, PAD })
  const buf = Buffer.from(out.url.split(',')[1], 'base64')
  writeFileSync(join(OUT, `${key}.webp`), buf)
  total += buf.length
  console.log(` ${key.padEnd(9)} ${out.bbox.join('×').padEnd(9)} → ${SIZE}px  ${(buf.length / 1024).toFixed(1)}KB`)
}
await browser.close()
console.log(`\n共 ${Object.keys(MAP).length} 张，合计 ${(total / 1024).toFixed(1)}KB`)
