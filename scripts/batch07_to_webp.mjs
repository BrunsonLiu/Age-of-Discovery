// 第七批 31 张素材 → WebP（2026-12-17）
//
// 源：`C:/Users/Brunson/Downloads/Age-of-Discovery-art-assets-batch-07/public/assets/`
// 清单：`视觉资产Prompt清单_第七批.md`（31 张、4 组：A 小游戏 7 / B 事件 15 / C 天赋 5 / D 航海志页头 4）
//
// 【为什么仍用 Edge/Chrome + canvas 而不是 PIL】
//   与 batch06 / goods 管线一致：Pillow 的 LANCZOS 在本机版本上对预乘 alpha 处理不同
//   （边缘会出一圈白边），Chromium 的 imageSmoothingQuality='high' 是双三次、
//   预乘正确，且可复现。仓库里没有 sharp/PIL 依赖，puppeteer 本来就在 devDependencies。
//
// 【四组的尺寸怎么定】
//   · minigames 显示约 480×168（开场屏横幅全宽 478、比值 2.845），落 960×336 = 2 倍。
//     源是 2120×742（2.857:1），目标 960×336 也是 2.857:1，零裁切。
//   · scenes 与 d01-d14 / d26-d33 同规格 1200×675（事件卡 400:140 容器会上下裁 18.9%），q0.78。
//   · traits 显示 44px（开局五选一），落 128 裁 alpha 边界 → 2.9 倍（称号 56px 也是 128）。
//     带 alpha 的必须按 alpha 边界裁：5 枚圆章在源画布上的留白比例不同，
//     不裁的话同一行里"谁的留白多谁看着小"。留 6% 呼吸位。
//   · logbook 与成就页那三张段头（`src/assets/logbook/lore|trade|voyage.webp`，240×150）
//     同规格：桌面显示 96×60，240 = 2.5 倍；源 1586×992（16:10）按比例缩到 240×150。
//     这三张只有 5~6KB，是"进册子那一页才拉"的小图，不该塞 1024 宽的 1MB 大图进去。
//
// 源文件名语义不动：mg_*.png → mg_*.webp、d34..d48、traits/<id>、logbook/<tab>。
import puppeteer from 'puppeteer-core'
import { mkdirSync, writeFileSync, existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const SRC = 'C:/Users/Brunson/Downloads/Age-of-Discovery-art-assets-batch-07/public/assets'
const OUT = 'public/assets'
const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'

if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true })

const browser = await puppeteer.launch({
  executablePath: EDGE,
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
 */
const GROUPS = [
  { dir: 'minigames', out: 'minigames', w: 960,  h: 336, crop: false, q: 0.80 },
  { dir: 'scenes',    out: 'scenes',    w: 1200, h: 675, crop: false, q: 0.78 },
  { dir: 'traits',    out: 'traits',    w: 128,  crop: true,  q: 0.92 },
  { dir: 'logbook',   out: 'logbook',   w: 240,  h: 150, crop: false, q: 0.90 },
]

let total = 0
let srcTotal = 0
for (const g of GROUPS) {
  const srcDir = join(SRC, g.dir)
  const outDir = join(OUT, g.out)
  if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true })
  const files = readdirSync(srcDir).filter(f => f.endsWith('.png')).sort()
  console.log(`\n=== ${g.dir} → public/assets/${g.out}  ${g.w}${g.h ? `×${g.h}` : ''} ${g.crop ? '裁 alpha' : '整幅'} q${g.q} ===`)
  for (const f of files) {
    const buf = readFileSync(join(srcDir, f))
    srcTotal += buf.length
    const dataUri = 'data:image/png;base64,' + buf.toString('base64')
    const r = await page.evaluate(async ({ dataUri, w, h, crop, q, pad }) => {
      const img = new Image()
      img.src = dataUri
      await img.decode()
      const W = img.naturalWidth, H = img.naturalHeight
      if (!crop) {
        // 整幅：等比缩放后居中裁到目标框（源与目标同比例时实际不裁）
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

    const name = f.replace(/\.png$/, '') + '.webp'
    if (!r.ok) { console.log(`  ✗ ${f}: ${r.why}`); continue }
    const outBuf = Buffer.from(r.url.split(',')[1], 'base64')
    writeFileSync(join(outDir, name), outBuf)
    total += outBuf.length
    console.log(`  ${name.padEnd(20)} 源 ${r.src.join('×')} bbox ${r.bbox.join('×')} → ${g.w}${g.h ? `×${g.h}` : ''}  ${(outBuf.length / 1024).toFixed(1)}KB（源 ${(buf.length / 1024).toFixed(0)}KB）`)
  }
}
await browser.close()
console.log(`\n合计 31 张 ${(total / 1024).toFixed(1)}KB（源 ${(srcTotal / 1048576).toFixed(1)}MB，压缩到 ${(total / srcTotal * 100).toFixed(1)}%）`)
