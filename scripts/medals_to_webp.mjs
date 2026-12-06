// 成就勋章：112×128 源 PNG → 同名 WebP（不裁、不缩放）
//
// 【为什么不裁也不缩】这一批源图正好是 **112×128 = 显示尺寸 56×64 的 2 倍**，
// 而且每枚勋章的挂环、绶带、盘面都在同一个位置 —— 18 枚并排时"章是一样大的"
// 全靠这一点。货物图标要裁 alpha 边界，是因为那些源图留白比例各不相同；
// 勋章不需要：源图自己就是同一套模板，裁了反而会把外圈的金边削掉。
//
// 【为什么 q0.86】勋章是金属浮雕，高频细节多（錾刻的纹、绶带的织纹）。
// 17 张 PNG 合计 360KB；WebP q0.92 实测 96KB、q0.86 实测 78KB，
// 两者在 56×64 的显示尺寸上看不出差别 —— 取 78KB 那一档。
//
// 用法：node scripts/medals_to_webp.mjs [源目录]
//   缺省源目录 = 第二批交付 `Age-of-Discovery-art-assets-wave2`
import puppeteer from 'puppeteer-core'
import { mkdirSync, writeFileSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const SRC = process.argv[2] ?? 'C:/Users/Brunson/Downloads/Age-of-Discovery-art-assets-wave2'
const OUT = 'src/assets/achievements'
const QUALITY = 0.86
const W = 112
const H = 128

if (!mkdirSync(OUT, { recursive: true })) mkdirSync(OUT, { recursive: true })

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--no-sandbox'],
})
const page = await browser.newPage()
await page.goto('about:blank')

let total = 0
let n = 0
const files = readdirSync(SRC).filter(f => /^ach_[a-z0-9_]+\.png$/.test(f)).sort()
for (const file of files) {
  const id = file.replace(/^ach_/, '').replace(/\.png$/, '')
  const dataUri = 'data:image/png;base64,' + readFileSync(join(SRC, file)).toString('base64')
  const out = await page.evaluate(async ({ dataUri, W, H, QUALITY }) => {
    const img = new Image()
    img.src = dataUri
    await img.decode()
    if (img.naturalWidth !== W || img.naturalHeight !== H) {
      return { err: `源图不是 ${W}×${H}（实际 ${img.naturalWidth}×${img.naturalHeight}）` }
    }
    const c = document.createElement('canvas')
    c.width = W; c.height = H
    const g = c.getContext('2d')
    g.drawImage(img, 0, 0)
    return { url: c.toDataURL('image/webp', QUALITY) }
  }, { dataUri, W, H, QUALITY })
  if (out.err) { console.error(` ✗ ${file}: ${out.err}`); continue }
  const buf = Buffer.from(out.url.split(',')[1], 'base64')
  writeFileSync(join(OUT, `${id}.webp`), buf)
  total += buf.length
  n++
  console.log(` ${id.padEnd(18)} ${(buf.length / 1024).toFixed(1)}KB`)
}
await browser.close()
console.log(`\n共 ${n} 枚，合计 ${(total / 1024).toFixed(1)}KB → ${OUT}/`)
