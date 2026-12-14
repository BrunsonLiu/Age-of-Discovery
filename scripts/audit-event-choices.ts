/*
 * 事件表里的"假选择"巡检。`npm run audit:choices`（挂在 `npm run audit` 链上）。
 *
 * 判据（按项目原则「决策界面只显示此刻要做的决定」）：
 *   ① 同文       —— 同一事件里两条选项文案一模一样，玩家分不出区别。
 *   ② 空选项     —— 某条选项的全部结局在八个维度上期望都是 0，
 *                   且不带任何结构性效果（旗标 / 派系 / 取向 / 小游戏 / 离船 / 死亡）。
 *                   点了等于点了个"继续"。
 *   ③ 等价       —— 同一事件里两条选项的期望向量逐维差都 < 0.5，
 *                   且两条都不带结构性效果。选了跟没选一样。
 *   ④ 严格支配   —— 选项 j 在每一维都不比 i 差（差 >= -0.5），且至少一维高 1 以上，
 *                   两条都不带结构性效果。i 是"永远不该点"的那一条。
 *
 * 【为什么"带结构性效果就不算"】场景旗标、派系声望、取向累积、小游戏
 * 这些都不是一个数，它们改变的是"接下来能遇到什么"。数值相等不等于选择无意义。
 *
 * 【为什么船员忠诚不算结构性（2026-12-14 改）】原来只要 `crewEvent` 存在就整条
 * 跳过比较 —— 理由是"忠诚改变的是接下来能遇到什么"。可它是一个 **0~100 的数**
 * （`CREW_LOYALTY_START 60`、`CREW_LOYALTY_RISK 25`、上下限硬钳），跟士气同类，
 * 能加减能折算，不是旗标。豁免一个可度量的货币 = 给它开后门：#235「替汤姆了结」
 * 多花 100 金只多 2 点忠诚（60→82 与 60→80 都在安全区）就是这么溜过去的。
 * 现在 `loyaltyChange` 进 DIMS 参与比较，只有 `leaves` / `dies` 才算结构。
 * 补上这一维后判据当场抓出 #247（直穿在三维全面劣于折中），改完变绿。
 *
 * 【为什么声望要算进维度】`fameChange` 在本作里只有正收益（称号与成就按它解锁），
 * 所以"多给声望"是实打实的补偿。第一版没算它，#104「海上商队」与 #203
 * 「幽灵船的谢礼」被误判成假选择 —— 那两条其实是"少拿金币换名声"，是好设计。
 * 这正是"机械判据会抓错"的又一次：判据漏了一个维度，冤枉了两条好内容。
 *
 * 【首跑抓到三条真的，都已修（2026-12-12）】
 *   · #106 海岛补给站：B 的文案承诺"保持进度"，而选项层面**没有时间机制**
 *     （结局里没有天数字段，`delayDays`/`delayHours` 全项目零引用）——假承诺，
 *     于是 B 被 A 全面压制。改成 B 真正的优势：没人离船，人一个不少。
 *   · #106/#7 名字与数字反着来：赤道无风带「节约补给」原本是三条里**最贵**的
 *     （食物 −13.8，划桨反而 −10.9）。
 *   · #6 暗礁危机：弃货搁浅的期望耐久与堵漏**一模一样**（都是 −19.0），
 *     于是它多丢 48 金还多死人。改成真的保船（−8.9）。
 *
 * 想单独看某几个事件的期望值：`DUMP_IDS=6,7,106 npm run audit:choices`。
 */
import { events } from '../src/data/events'
import type { EventChoice } from '../src/types'

const DIMS = ['goldChange', 'foodChange', 'waterChange', 'moraleChange', 'durabilityChange', 'crewChange', 'fame', 'loyalty'] as const
const LABEL: Record<string, string> = {
  goldChange: '金币', foodChange: '食物', waterChange: '淡水',
  moraleChange: '士气', durabilityChange: '耐久', crewChange: '船员', fame: '声望',
  loyalty: '忠诚',
}

type Vec = Record<string, number>

function expected(choice: EventChoice): Vec {
  const v: Vec = {}
  for (const d of DIMS) v[d] = 0
  for (const o of choice.outcomes) {
    for (const d of DIMS) {
      if (d === 'fame') v[d] += o.probability * (o.fameChange ?? 0)
      else if (d === 'loyalty') v[d] += o.probability * (o.crewEvent?.loyaltyChange ?? 0)
      else v[d] += o.probability * (o[d] as number)
    }
  }
  return v
}

function structural(choice: EventChoice): string[] {
  const tags: string[] = []
  if (choice.miniGame) tags.push(`小游戏:${choice.miniGame}`)
  if (choice.requireAxis) tags.push(`门槛:${choice.requireAxis.axis}≥${choice.requireAxis.min}`)
  for (const o of choice.outcomes) {
    if (o.setsFlag) tags.push(`旗标:${o.setsFlag}`)
    if (o.factionChange) tags.push('派系')
    if (o.notoriety) tags.push('取向')
    // 只有"离船/死亡"算结构性效果 —— 那改变的是"你还有谁"。
    // `loyaltyChange` **不算**：它是一个 0~100 的数，进了 DIMS 参与比较。
    if (o.crewEvent?.leaves) tags.push('离船')
    if (o.crewEvent?.dies) tags.push('死亡')
  }
  return [...new Set(tags)]
}

const fmt = (v: Vec) =>
  DIMS.filter(d => Math.abs(v[d]) >= 0.05).map(d => `${LABEL[d]}${v[d] > 0 ? '+' : ''}${v[d].toFixed(1)}`).join(' ') || '全 0'

const sameText: string[] = []
const emptyChoice: string[] = []
const equivalent: string[] = []
const dominated: string[] = []

for (const e of events) {
  const vecs = e.choices.map(expected)
  const tags = e.choices.map(structural)

  // ① 同文
  for (let i = 0; i < e.choices.length; i++) {
    for (let j = i + 1; j < e.choices.length; j++) {
      if (e.choices[i].text.trim() === e.choices[j].text.trim()) {
        sameText.push(`#${e.id} ${e.title} —— 两条选项都叫「${e.choices[i].text}」`)
      }
    }
  }

  // ② 空选项
  e.choices.forEach((c, i) => {
    if (DIMS.every(d => Math.abs(vecs[i][d]) < 0.05) && tags[i].length === 0) {
      emptyChoice.push(`#${e.id} ${e.title} —— 「${c.text}」${fmt(vecs[i])}，无结构性效果`)
    }
  })

  // ③ 等价 / ④ 严格支配
  for (let i = 0; i < e.choices.length; i++) {
    for (let j = i + 1; j < e.choices.length; j++) {
      if (tags[i].length || tags[j].length) continue // 有一边带结构性效果就跳过
      const diff = DIMS.map(d => vecs[j][d] - vecs[i][d])
      const maxAbs = Math.max(...diff.map(Math.abs))
      const minDiff = Math.min(...diff)
      const maxDiff = Math.max(...diff)

      if (maxAbs < 0.5) {
        equivalent.push(
          `#${e.id} ${e.title}\n      A「${e.choices[i].text}」 ${fmt(vecs[i])}` +
          `\n      B「${e.choices[j].text}」 ${fmt(vecs[j])}`,
        )
      } else if (minDiff >= -0.5 && maxDiff >= 1) {
        dominated.push(
          `#${e.id} ${e.title} —— B 全面不差于 A\n` +
          `      A「${e.choices[i].text}」 ${fmt(vecs[i])}\n` +
          `      B「${e.choices[j].text}」 ${fmt(vecs[j])}  ← 每一维都不更差`,
        )
      } else if (maxDiff <= 0.5 && minDiff <= -1) {
        dominated.push(
          `#${e.id} ${e.title} —— A 全面不差于 B\n` +
          `      A「${e.choices[i].text}」 ${fmt(vecs[i])}  ← 每一维都不更差\n` +
          `      B「${e.choices[j].text}」 ${fmt(vecs[j])}`,
        )
      }
    }
  }
}

console.log(
  `事件 ${events.length} 个 · 选项 ${events.reduce((s, e) => s + e.choices.length, 0)} 条 ·` +
  ` 假选择 ${sameText.length + emptyChoice.length + equivalent.length + dominated.length} 处`,
)

function section(name: string, rows: string[]) {
  if (!rows.length) return
  console.log(`\n【${name}】${rows.length} 条`)
  for (const r of rows) console.log(`  ${r}`)
}

section('① 同文选项', sameText)
section('② 空选项（七个维度全 0、无结构性效果）', emptyChoice)
section('③ 数值等价（选了跟没选一样）', equivalent)
section('④ 严格支配（有一个选项永远不该点）', dominated)

/* 按事件号打印每个选项的期望值：`DUMP_IDS=6,7,106 npm run audit:choices`。
   判据归零时用它确认"是真的没差"，而不是判据算了个空。 */
const ids = (process.env.DUMP_IDS ?? '').split(',').map(s => Number(s.trim())).filter(Boolean)
for (const id of ids) {
  const e = events.find(x => x.id === id)
  if (!e) { console.log(`  #${id} 不存在`); continue }
  console.log(`\n  #${e.id} ${e.title}`)
  e.choices.forEach((c, i) => {
    console.log(`    ${String.fromCharCode(65 + i)}「${c.text}」 ${fmt(expected(c))}` +
      (structural(c).length ? `  [${structural(c).join(' ')}]` : ''))
  })
}

const total = sameText.length + emptyChoice.length + equivalent.length + dominated.length
if (total > 0) {
  console.log(`\n✗ ${total} 处假选择。给弱的那一条一个真的好处（声望 / 旗标 / 取向 / 少死人），` +
    `或者删掉它 —— 别让玩家点一个"永远不该点"的按钮。`)
  process.exit(1)
}
