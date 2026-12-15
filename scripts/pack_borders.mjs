#!/usr/bin/env node
/**
 * 把 borders.geojson（国界线）打成**差分整数**格式（`public/data/borders.pack.json`）。
 *
 * 【为什么】borders.geojson 是 625KB 原始 JSON / **gzip 125KB**，而且 390 个要素里
 * 每个都带着几十个 Natural Earth 属性字段（SCALERANK / FCLASS_* / NE_ID …）和 bbox，
 * 渲染层一个都没读（2D 只按统一样式描边，3D 只取 LineString/MultiLineString 坐标）。
 * 坐标本身只有 3 位小数（与 land.geojson 同精度），19,859 个点相邻差 0.001~0.05 度。
 *
 * 沿用 land.pack.json 的格式：
 *   `f[i][j] = [x0,y0, dx,dy, ...]`（首点绝对，其后一阶差分），整数 = 度 × 1000。
 * 一个要素有几条线（LineString=1 / MultiLineString≥2）由 `f[i].length` 表达。
 *
 *   原始   625KB → gzip 125KB
 *   打包   141KB → gzip **53KB**（-58%，逐点无损）
 *
 * 无损：坐标 ×1000 取整再除回来逐点相等（test/logic.test.ts 守着，
 * 同时禁止运行时再请求 .geojson）。
 *
 * 用法：node scripts/pack_borders.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const DATA = path.join(process.cwd(), 'public', 'data')
const SRC = path.join(DATA, 'borders.geojson')
const OUT = path.join(DATA, 'borders.pack.json')
const SCALE = 1000

const geojson = JSON.parse(fs.readFileSync(SRC, 'utf8'))

/** 线 → [x0,y0, dx,dy, ...]（整数、差分） */
function packLine(line) {
  const out = []
  let px = 0
  let py = 0
  for (let i = 0; i < line.length; i++) {
    const x = Math.round(line[i][0] * SCALE)
    const y = Math.round(line[i][1] * SCALE)
    if (i === 0) out.push(x, y)
    else out.push(x - px, y - py)
    px = x
    py = y
  }
  return out
}

const features = []
for (const f of geojson.features) {
  const g = f.geometry
  if (!g) continue
  if (g.type !== 'LineString' && g.type !== 'MultiLineString') {
    throw new Error(`borders.geojson 出现未预期的几何类型：${g.type}`)
  }
  const lines = g.type === 'LineString' ? [g.coordinates] : g.coordinates
  features.push(lines.map(packLine))
}

const pack = { v: 1, s: SCALE, f: features }
const text = JSON.stringify(pack)
fs.writeFileSync(OUT, text)

const gz = s => zlib.gzipSync(Buffer.from(s), { level: 9 }).length
const srcText = fs.readFileSync(SRC, 'utf8')
const kb = n => (n / 1024).toFixed(0)
const pts = geojson.features.reduce((n, f) => {
  const g = f.geometry
  const lines = g.type === 'LineString' ? [g.coordinates] : g.coordinates
  return n + lines.reduce((m, l) => m + l.length, 0)
}, 0)
console.log(`要素 ${features.length} / 线 ${features.reduce((n, f) => n + f.length, 0)} / 点 ${pts}`)
console.log(`raw  ${kb(srcText.length)}KB → ${kb(text.length)}KB`)
console.log(`gzip ${kb(gz(srcText))}KB → ${kb(gz(text))}KB  (-${Math.round((1 - gz(text) / gz(srcText)) * 100)}%)`)
console.log(`写出 ${path.relative(process.cwd(), OUT)}`)
