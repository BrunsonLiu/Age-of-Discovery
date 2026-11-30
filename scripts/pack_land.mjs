#!/usr/bin/env node
/**
 * 把 land.geojson 打成**差分整数**格式（`public/data/land.pack.json`）。
 *
 * 【为什么】
 * 首屏最大的一笔下载就是海岸线：`land.geojson` 1.24MB / **gzip 368KB**，
 * 而它是 LCP 的闸门（实测慢 4G：geojson 1564→6222ms 下完，LCP 7428ms）。
 * 已经降过精度（6 位 → 3 位，约 100 米），再抽稀会毁形状（见 slim_geo_precision 的注释）。
 * 剩下的空间只在**编码**上：
 *
 *   · 每个点写成 `[-63.401,-16.169]` —— 7 个字符换个数字，JSON 还要带方括号逗号；
 *   · 相邻点之间只差 0.001~0.05 度，差分之后是一个 1~2 位的整数。
 *
 * `[x0,y0, dx,dy, dx,dy, ...]`（首点绝对，其后一阶差分），整数 = 度 × 1000：
 *
 *   原始    1244KB  → gzip 368KB
 *   打包     451KB  → gzip **172KB**（-53%）
 *
 * 这是**无损**的：数据本来就只有 3 位小数，×1000 取整再除回来逐点相等
 * （单测 `unpack(pack) === 原文件` 守着，容差 1e-9）。
 * feature 的 `properties` / `bbox` 渲染层一个都没读（`grep properties` 为空），所以不带。
 *
 * 【顺序】必须先跑 `slim_geo_precision.mjs`（它直接改 land.geojson），再跑这个。
 * 两者都是构建前的数据准备，不参与运行时。
 *
 * 用法：node scripts/pack_land.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const DATA = path.join(process.cwd(), 'public', 'data')
const SRC = path.join(DATA, 'land.geojson')
const OUT = path.join(DATA, 'land.pack.json')
const SCALE = 1000

const geojson = JSON.parse(fs.readFileSync(SRC, 'utf8'))

/** 环 → [x0,y0, dx,dy, ...]（整数、差分） */
function packRing(ring) {
  const out = []
  let px = 0
  let py = 0
  for (let i = 0; i < ring.length; i++) {
    const x = Math.round(ring[i][0] * SCALE)
    const y = Math.round(ring[i][1] * SCALE)
    if (i === 0) {
      out.push(x, y)
    } else {
      out.push(x - px, y - py)
    }
    px = x
    py = y
  }
  return out
}

const features = []
for (const f of geojson.features) {
  const g = f.geometry
  if (!g) continue
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
  features.push(polys.map(poly => poly.map(packRing)))
}

const pack = { v: 1, s: SCALE, f: features }
const text = JSON.stringify(pack)
fs.writeFileSync(OUT, text)

const gz = s => zlib.gzipSync(Buffer.from(s), { level: 9 }).length
const srcText = fs.readFileSync(SRC, 'utf8')
const kb = n => (n / 1024).toFixed(0)
console.log(`要素 ${features.length}（原 ${geojson.features.length}）`)
console.log(`raw  ${kb(srcText.length)}KB → ${kb(text.length)}KB`)
console.log(`gzip ${kb(gz(srcText))}KB → ${kb(gz(text))}KB  (-${Math.round((1 - gz(text) / gz(srcText)) * 100)}%)`)
console.log(`写出 ${path.relative(process.cwd(), OUT)}`)
