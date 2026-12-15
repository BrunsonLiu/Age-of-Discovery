#!/usr/bin/env node
/**
 * 生成陆地羊皮纸 pattern 的静态贴图 `public/assets/ui/paper_tile.webp`。
 *
 * 【为什么改成预先烘焙的静态图】
 * 原来这段纹理在运行时（`LandPaperPattern` 挂上地图那一刻）用 canvas 现场画：
 * 96 个径向渐变（环面 9 次偏移）+ 147k 像素噪声循环 + `toDataURL('image/png')`。
 * 2026-12-15 实测（本机 Chrome，384×384）：
 *   · `buildPaperSprite()` 同步占主线程 **191ms**（正好压在地图首帧上）；
 *   · 产出一个 **442KB** 的 base64 dataURL（331KB PNG），塞进 SVG `<image>`；
 *   · 这张 pattern 图正是 LCP 候选，PNG 解码也落在首帧窗口里。
 * 预烘焙成 384×384 有损 WebP（约 30KB，PSNR > 38，均值/标准差与原图几乎不变）后：
 *   · 主线程不再生成纹理；浏览器异步解码 30KB WebP；
 *   · 贴图用普通 URL，可被 `index.html` preload，地图挂载时已在缓存里。
 *
 * 【可复现】随机种子固定，算法与旧版 `paperTexture.ts` 逐字一致（三层：大斑驳 /
 * 中斑点 / 逐像素纤维噪点，全部按环面绘制保证无缝）。改纹理参数后重跑本脚本：
 *   node scripts/gen_paper_sprite.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

let puppeteer
try {
  puppeteer = (await import('puppeteer-core')).default
} catch {
  puppeteer = (
    await import('file:///C:/Users/Brunson/.workbuddy/binaries/node/workspace/node_modules/puppeteer-core/lib/puppeteer/puppeteer.js')
  ).default
}

const OUT = join(process.cwd(), 'public', 'assets', 'ui', 'paper_tile.webp')
const Q = 0.88

const browser = await puppeteer.launch({
  executablePath: process.env.EDGE_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--no-sandbox'],
})
const page = await browser.newPage()
const dataUrl = await page.evaluate((Q) => {
  const T = 384
  const BASE = [219, 197, 157]
  const mulberry32 = (seed) => {
    let a = seed >>> 0
    return () => {
      a = (a + 0x6d2b79f5) >>> 0
      let t = Math.imul(a ^ (a >>> 15), 1 | a)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }
  const c = document.createElement('canvas')
  c.width = T
  c.height = T
  const g = c.getContext('2d')
  g.fillStyle = `rgb(${BASE[0]},${BASE[1]},${BASE[2]})`
  g.fillRect(0, 0, T, T)
  const rand = mulberry32(0x9e3779b9)
  const blob = (x, y, r, alpha, dark) => {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const cx = x + dx * T
        const cy = y + dy * T
        if (cx + r < 0 || cx - r > T || cy + r < 0 || cy - r > T) continue
        const rg = g.createRadialGradient(cx, cy, 0, cx, cy, r)
        const col = dark ? '0,0,0' : '255,255,255'
        rg.addColorStop(0, `rgba(${col},${alpha})`)
        rg.addColorStop(0.55, `rgba(${col},${alpha * 0.55})`)
        rg.addColorStop(1, `rgba(${col},0)`)
        g.fillStyle = rg
        g.beginPath()
        g.arc(cx, cy, r, 0, Math.PI * 2)
        g.fill()
      }
    }
  }
  for (let i = 0; i < 26; i++) {
    blob(rand() * T, rand() * T, 60 + rand() * 60, 0.032 + rand() * 0.024, rand() < 0.62)
  }
  for (let i = 0; i < 70; i++) {
    blob(rand() * T, rand() * T, 14 + rand() * 22, 0.026 + rand() * 0.020, rand() < 0.55)
  }
  const img = g.getImageData(0, 0, T, T)
  const d = img.data
  for (let i = 0; i < d.length; i += 4) {
    const n = ((rand() + rand()) - 1) * 15
    const v = Math.round(n)
    d[i] = Math.max(0, Math.min(255, d[i] + v))
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + v))
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + v))
  }
  g.putImageData(img, 0, 0)
  return c.toDataURL('image/webp', Q)
}, Q)
await browser.close()

if (!dataUrl.startsWith('data:image/webp;base64,')) {
  console.error('编码器没有返回 WebP（dataURL 前缀：' + dataUrl.slice(0, 30) + '）')
  process.exit(1)
}
const buf = Buffer.from(dataUrl.split(',')[1], 'base64')
mkdirSync(dirname(OUT), { recursive: true })
writeFileSync(OUT, buf)
console.log(`写出 ${OUT.replace(process.cwd(), '.')}  ${(buf.length / 1024).toFixed(1)}KB  (384×384 webp q=${Q})`)
