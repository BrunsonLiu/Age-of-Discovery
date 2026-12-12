// 数据表「死字段」审计：写进 data/*.ts 却从没被任何界面读过的东西。
//
// 为什么值得查：这个项目的历史坑是「字段写了、界面没接」——
// `enemyShip` 写完没人读、`kind` 加进 NPC_LEGS 前船型全写死 caravel。
// 这些字段不报错、不显形，只有靠"谁读了它"才能发现。
//
// 判据：字段名在 data/ 与 types/ 之外的 src 文件里出现 0 次 → 可疑。
// 排除静态数据自身的字段（id/name/nameCn/…）与 TS 关键字。
import fs from 'node:fs'
import path from 'node:path'

const SRC = 'src'
const DATA = path.join(SRC, 'data')

function walk(dir, acc = []) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f)
    if (fs.statSync(p).isDirectory()) walk(p, acc)
    else if (/\.(ts|tsx)$/.test(p)) acc.push(path.relative(SRC, p).split(path.sep).join('/'))
  }
  return acc
}

const all = walk(SRC)
const dataFiles = all.filter(f => f.startsWith('data/'))

/*
 * 消费方 = 除「定义它的那个文件」以外的所有 src 文件。
 *
 * 第一版把整个 data/ 与 types/ 都排除了，于是 `GREED_PROFIT_BONUS`
 * 被报成死字段 —— 其实它就用在 `data/traits.ts` 的 priceMultiplier 里。
 * data/ 里既有纯数据也有逻辑函数（traits/titles/nations 都有计算），
 * 按目录排除会漏掉这类"同一层里的消费"。按**文件**排除才对。
 * types/ 仍排除：那里只有接口声明，出现字段名不代表有人读。
 */
const typeFiles = new Set(all.filter(f => f.startsWith('types/')))
const fileText = new Map(all.map(f => [f, fs.readFileSync(path.join(SRC, f), 'utf8')]))

const countIn = (txt, key) => {
  const re = new RegExp(`(?<![A-Za-z0-9_])${key}(?![A-Za-z0-9_])`, 'g')
  return (txt.match(re) ?? []).length
}

/*
 * 「读到」与「提到」是两件事（2026-12-12）。
 *
 * 上一版把注释也数进去，于是 `frigateWar` 因为文件头写着
 * 「只有 `frigateWar` 被炮战用过一次」而算"有人用"——那只是**提到**。
 * 判据必须是**代码读它**，不是有人在旁边谈论它。
 * 这里按字符走一遍，只在字符串字面量之外认行注释与块注释，
 * 不会把 `'http://…'` 这种字符串里的斜杠误当注释开头。
 */
function stripComments(src) {
  let out = ''
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    const n = src[i + 1]
    if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') i++
      out += '\n'
      continue
    }
    if (c === '/' && n === '*') {
      i += 2
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++
      i++
      continue
    }
    if (c === "'" || c === '"' || c === '`') {
      const q = c
      out += c
      i++
      while (i < src.length) {
        if (src[i] === '\\') { out += src[i] + (src[i + 1] ?? ''); i += 2; continue }
        out += src[i]
        if (src[i] === q) break
        i++
      }
      continue
    }
    out += c
  }
  return out
}

// 计数与判据都跑在"去掉注释"的文本上；原始文本只用来找键的定义行。
const codeText = new Map([...fileText].map(([f, t]) => [f, stripComments(t)]))
const typeCode = [...typeFiles].map(f => codeText.get(f)).join('\n')

// 通用字段/类型关键字：这些在任何数据表里都有，不代表"没接线"
const COMMON = new Set([
  'id', 'name', 'nameCn', 'title', 'text', 'desc', 'description', 'label', 'value', 'key',
  'type', 'kind', 'icon', 'color', 'image', 'img', 'src', 'url', 'path', 'order', 'day',
  'difficulty', 'region', 'latitude', 'longitude', 'level', 'tier', 'weight', 'chance',
  'gain', 'loss', 'cost', 'price', 'amount', 'gold', 'fame', 'score', 'min', 'max',
  'enabled', 'visible', 'hidden', 'note', 'notes', 'tags', 'group', 'category', 'subtitle',
  'iconName', 'accent', 'tone', 'variant', 'size', 'width', 'height', 'ratio', 'alpha',
])

const rows = []
for (const f of dataFiles) {
  const txt = fs.readFileSync(path.join(SRC, f), 'utf8')
  // 行首缩进 + key: —— 只认对象字面量的键，不认三元/参数
  const keys = new Map()
  for (const m of txt.matchAll(/^\s{2,}([A-Za-z_][A-Za-z0-9_]*)\s*:/gm)) {
    const k = m[1]
    keys.set(k, (keys.get(k) ?? 0) + 1)
  }
  for (const [k, count] of keys) {
    if (COMMON.has(k)) continue
    if (k.startsWith('_')) continue
    let used = 0
    let mentionedOnly = 0
    for (const [g, txt] of codeText) {
      if (g === f || typeFiles.has(g)) continue
      const inCode = countIn(txt, k)
      used += inCode
      mentionedOnly += Math.max(0, countIn(fileText.get(g), k) - inCode)
    }
    /*
     * 同一个文件里的读也要算（2026-12-12 修）。
     *
     * 上一版把"定义它的那个文件"整份排除，于是 `rule.cooldownDays`（nations.ts 第 499 行）
     * 这种**自己表里的读**看不见，三条本来在用的字段被报成死字段 ——
     * 按字面去删，删掉的是旗帜冷却、声望轴变化、海军舰贴图，全是玩家看得见的。
     * 正确口径：本文件里的出现次数 − 键的定义次数 = 本文件里的读。
     */
    const selfCode = countIn(codeText.get(f), k)
    used += Math.max(0, selfCode - count)
    mentionedOnly += Math.max(0, countIn(fileText.get(f), k) - selfCode)
    if (used === 0) {
      rows.push({ file: f.replace('data/', ''), key: k, count, inTypes: typeCode.includes(k), mentionedOnly })
    }
  }
}

rows.sort((a, b) => b.count - a.count)
const onlyMentioned = rows.filter(r => r.mentionedOnly > 0).length
console.log(
  `data/ 下 ${dataFiles.length} 个表，可疑死字段 ${rows.length} 个` +
    `（代码里 0 次读；其中 ${onlyMentioned} 个只在注释里被提到过）\n`,
)
console.log('表'.padEnd(24), '字段'.padEnd(26), '出现 类型里? 注释提过')
for (const r of rows) {
  console.log(
    r.file.padEnd(24),
    r.key.padEnd(26),
    String(r.count).padStart(4),
    r.inTypes ? '  是' : '  —',
    r.mentionedOnly > 0 ? `  ${r.mentionedOnly} 次` : '   —',
  )
}
