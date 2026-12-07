// 第六批 36 张素材 → WebP（2026-12-07）
//
// 源：`C:/Users/Brunson/Downloads/Age-of-Discovery-art-assets-batch-06/public/assets/`
// 清单：`视觉资产Prompt清单_第六批.md`（36 张、6 组）
//
// 【为什么分组用不同尺寸，而不是一律 512】
//   国徽显示 36px / 遗物 64 / 漂流物 56 / 称号 56 —— 都是小图标。
//   512 原图 36 张共 19MB，直接发出去等于让首屏多背一个图库。
//   按「显示尺寸 × 2（DPR2）× 余量」定：国徽 96、其余 128。
//   传说 180px 宽 → 640；场景与现有 25 张同规格 1200×675（事件卡整幅）。
//
// 【为什么带 alpha 的要裁 bbox】
//   这批图标都是方形画布 + 居中物件，留白比例各不相同（舵轮近满、Louis 瓶窄高）。
//   不裁的话，同一行里"谁的留白多谁看起来小"，64px 的格子里差别很明显。
//   与 `goods_icons_to_webp.mjs` 同一条规矩：裁到 alpha 边界，再按长宽比装进方框。
//   留 6% 呼吸位，避免贴边被圆角/描边切到。
//
// 【为什么用 Edge + canvas 而不是 PIL】
//   与 goods 管线一致：Pillow 的 LANCZOS 在本机版本上对预乘 alpha 处理不同
//   （边缘会出一圈白边），Chromium 的 imageSmoothingQuality='high' 是双三次、
//   预乘正确，且可复现。仓库里没有 sharp/PIL 依赖，puppeteer 本来就在 devDependencies。
import puppeteer from 'puppeteer-core'
import { mkdirSync, writeFileSync, existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const SRC = 'C:/Users/Brunson/Downloads/Age-of-Discovery-art-assets-batch-06/public/assets'
const OUT = 'public/assets'

if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true })

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--no-sandbox', '--allow-file-access-from-files'],
})
const page = await browser.newPage()
await page.goto('about:blank')

/**
 * @param {object} g
 * @param {string} g.dir     源目录（相对 SRC）
 * @param {string} g.out     输出目录（相对 OUT）
 * @param {number} g.w       目标宽
 * @param {number} [g.h]     目标高（不给则方形）
 * @param {boolean} g.crop   是否按 alpha 边界裁切（图标类 true，整幅画 false）
 * @param {number} g.q       WebP 质量
 * @param {RegExp} [g.skip]  跳过的文件名
 */
const GROUPS = [
  { dir: 'nations', out: 'crest',   w: 96,  crop: true,  q: 0.92 },
  { dir: 'relics',  out: 'relics',  w: 128, crop: true,  q: 0.92 },
  { dir: 'debris',  out: 'debris',  w: 128, crop: true,  q: 0.92 },
  { dir: 'titles',  out: 'titles',  w: 128, crop: true,  q: 0.92 },
  { dir: 'legends', out: 'legends', w: 640, h: 360, crop: false, q: 0.82 },
  { dir: 'scenes',  out: 'scenes',  w: 1200, h: 675, crop: false, q: 0.78 },
]

// 国徽的文件名是 crest_portugal.png → 落成 portugal.webp（与 nation.id 对齐）
const rename = (dir, base) => (dir === 'nations' ? base.replace(/^crest_/, '') : base)

let total = 0
for (const g of GROUPS) {
  const srcDir = join(SRC, g.dir)
  const outDir = join(OUT, g.out)
  if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true })
  const files = readdirSync(srcDir).filter(f => f.endsWith('.png')).sort()
  console.log(`\n=== ${g.dir} → public/assets/${g.out}  ${g.w}${g.h ? `×${g.h}` : ''} ${g.crop ? '裁 alpha' : '整幅'} ===`)
  for (const f of files) {
    const buf = readFileSync(join(srcDir, f))
    const dataUri = 'data:image/png;base64,' + buf.toString('base64')
    const r = await page.evaluate(async ({ dataUri, w, h, crop, q, pad }) => {
      const img = new Image()
      img.src = dataUri
      await img.decode()
      const W = img.naturalWidth, H = img.naturalHeight
      if (!crop) {
        // 整幅：等比缩放后居中裁到目标框（源就是 16:9，实际不裁）
        const c = document.createElement('canvas')
        c.width = w; c.height = h
        const g2 = c.getContext('2d')
        g2.imageSmoothingEnabled = true
        g2.imageSmoothingQuality = 'high'
        const k = Math.max(w / W, h / H)
        const dw = Math.round(W * k), dh = Math.round(H * k)
        g2.drawImage(img, Math.round((w - dw) / 2), Math.round((h - dh) / 2), dw, dh)
        return { ok: true, url: c.toDataURL('image/webp', q), src: [W, H], bbox: [W, H] }
      }
      const c0 = document.createElement('canvas')
      c0.width = W; c0.height = H
      const g0 = c0.getContext('2d')
      g0.drawImage(img, 0, 0)
      const d = g0.getImageData(0, 0, W, H).data
      // alpha 边界（阈值 8：抗锯齿的半透明边缘不算内容）
      let x0 = W, y0 = H, x1 = -1, y1 = -1
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          if (d[(y * W + x) * 4 + 3] > 8) {
            if (x < x0) x0 = x
            if (x > x1) x1 = x
            if (y < y0) y0 = y
            if (y > y1) y1 = y
          }
        }
      }
      if (x1 < 0) return { ok: false, why: '全透明' }
      const cw = x1 - x0 + 1, ch = y1 - y0 + 1
      const size = Math.min(w, h ?? w)
      const box = size * (1 - 2 * pad)
      const k = Math.min(box / cw, box / ch)
      const dw = Math.round(cw * k), dh = Math.round(ch * k)
      const c1 = document.createElement('canvas')
      c1.width = size; c1.height = size
      const g1 = c1.getContext('2d')
      g1.imageSmoothingEnabled = true
      g1.imageSmoothingQuality = 'high'
      g1.drawImage(img, x0, y0, cw, ch, Math.round((size - dw) / 2), Math.round((size - dh) / 2), dw, dh)
      return { ok: true, url: c1.toDataURL('image/webp', q), src: [W, H], bbox: [cw, ch], scale: +k.toFixed(3) }
    }, { dataUri, w: g.w, h: g.h, crop: g.crop, q: g.q, pad: 0.06 })

    const name = rename(g.dir, f.replace(/\.png$/, '')) + '.webp'
    if (!r.ok) { console.log(`  ✗ ${f}: ${r.why}`); continue }
    const outBuf = Buffer.from(r.url.split(',')[1], 'base64')
    writeFileSync(join(outDir, name), outBuf)
    total += outBuf.length
    console.log(`  ${name.padEnd(26)} 源 ${r.src.join('×')} bbox ${r.bbox.join('×')} → ${g.w}${g.h ? `×${g.h}` : ''}  ${(outBuf.length / 1024).toFixed(1)}KB`)
  }
}
await browser.close()
console.log(`\n合计 ${(total / 1024).toFixed(1)}KB（源 36 张 19MB）`)
