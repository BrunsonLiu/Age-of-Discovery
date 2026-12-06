// 货物图标像素管线：512 源图 → 裁 alpha 边界 → 128px WebP
//
// 为什么要裁：这批图是方形画布 + 居中物件，留白比例各不一样（酒瓶窄高、火炮宽扁）。
// 20px 的显示位上，留白直接等于「物件变小」——同一行里火炮会看起来比酒瓶小一圈。
// 裁到 alpha 边界再按比例装进方框，10 个物件在 20px 下才一样大。
//
// 为什么 128：显示 20px，2x/3x 屏最多 60px，128 还有 2 倍余量；
// 512 原图 10 张共 1.9MB，128 WebP 大约 100KB 出头。
//
// 为什么用 Edge + canvas 而不是 sharp/PIL：仓库里两个都没有，装了就得进依赖树；
// puppeteer 本来就在 devDependencies 里，Chromium 的 drawImage 缩放在
// imageSmoothingQuality='high' 下是双三次，够用且可复现。
import puppeteer from 'puppeteer-core'
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const SRC = 'C:/Users/Brunson/Downloads/Age-of-Discovery-art-assets'
const OUT = 'src/assets/goods'
const SIZE = 128
const PAD = 0.06 // 物件四周留 6% 呼吸，避免贴边被圆角/描边切到

if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true })

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--no-sandbox', '--allow-file-access-from-files'],
})
const page = await browser.newPage()
// 用 data: URL 而不是 file://：about:blank 是不透明源，file:// 的图会被拦成 decode 失败
await page.goto('about:blank')

const results = []
for (let id = 1; id <= 10; id++) {
  const src = readFileSync(join(SRC, `goods_${id}.png`))
  const dataUri = 'data:image/png;base64,' + src.toString('base64')
  const dataUrl = await page.evaluate(async ({ dataUri, SIZE, PAD }) => {
    const img = new Image()
    img.src = dataUri
    await img.decode()
    const w = img.naturalWidth, h = img.naturalHeight
    const c0 = document.createElement('canvas')
    c0.width = w; c0.height = h
    const g0 = c0.getContext('2d')
    g0.drawImage(img, 0, 0)
    const d = g0.getImageData(0, 0, w, h).data
    // alpha 边界（阈值 8：抗锯齿边缘的半透明像素不算内容）
    let x0 = w, y0 = h, x1 = -1, y1 = -1
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (d[(y * w + x) * 4 + 3] > 8) {
          if (x < x0) x0 = x
          if (x > x1) x1 = x
          if (y < y0) y0 = y
          if (y > y1) y1 = y
        }
      }
    }
    if (x1 < 0) return { ok: false, why: '全透明' }
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1
    // 装进 (SIZE * (1-2PAD)) 的方框，保持长宽比
    const box = SIZE * (1 - 2 * PAD)
    const k = Math.min(box / cw, box / ch)
    const dw = Math.round(cw * k), dh = Math.round(ch * k)
    const c1 = document.createElement('canvas')
    c1.width = SIZE; c1.height = SIZE
    const g1 = c1.getContext('2d')
    g1.imageSmoothingEnabled = true
    g1.imageSmoothingQuality = 'high'
    g1.drawImage(img, x0, y0, cw, ch, Math.round((SIZE - dw) / 2), Math.round((SIZE - dh) / 2), dw, dh)
    return { ok: true, url: c1.toDataURL('image/webp', 0.92), bbox: [cw, ch], scale: +k.toFixed(3) }
  }, { dataUri, SIZE, PAD })

  if (!dataUrl.ok) { console.log(` ${id}: ✗ ${dataUrl.why}`); continue }
  const buf = Buffer.from(dataUrl.url.split(',')[1], 'base64')
  writeFileSync(join(OUT, `${id}.webp`), buf)
  results.push({ id, kb: +(buf.length / 1024).toFixed(1), ...dataUrl })
  console.log(` ${String(id).padStart(2)}: ${dataUrl.bbox.join('×').padEnd(9)} → ${SIZE}px  缩放 ${dataUrl.scale}  ${(buf.length / 1024).toFixed(1)}KB`)
}
await browser.close()
console.log(`\n共 ${results.length} 张，合计 ${results.reduce((s, r) => s + r.kb, 0).toFixed(1)}KB（源 10 张 1873KB）`)
