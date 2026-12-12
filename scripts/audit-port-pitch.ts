/*
 * 港口描述说了它卖什么 —— 价格表同意吗？
 *   npm run audit:port-pitch
 *
 * 【为什么这条尺子值得进闸口】
 * 港口描述是玩家进港**之前**唯一能读到的情报（"以优质雪茄和蔗糖闻名"）。
 * 它要是和价格表说的不是一回事，玩家就照着一句谎话去开船 ——
 * 这和事件里"选项承诺一个没有机制的好处"是同一个病，只是换了个位置。
 *
 * 【第一版判据错在哪（留在这里当反面教材）】
 * 第一版用"本港 priceModifier ≥1.3 就算渴求品 → 文案撒谎"。
 * 它报出哈瓦那雪茄 pm 1.30 为错 —— 可是全图**只有两座港**经营雪茄，
 * 哈瓦那买 195、塞维利亚买 425。哈瓦那是它最便宜的地方，"以雪茄闻名"没撒谎。
 * `priceModifier` 是**相对本港 price 字段**的倍数，跨港比它没有意义；
 * 玩家实际面对的是**绝对买价**。判据换成"在这座港买它，全图排第几"之后，
 * 假警消失、真错留下（蒙巴萨：文案写"象牙和香料贸易枢纽"，价格表里根本没有香料）。
 * —— 一条判据用错了量纲，报出来的每一条都像真的一样。
 *
 * 【现在的判据：只有一条，但它不会误伤】
 *   描述点了名的那种货，本港**必须经营**。说了有、来了买不到，这是能机器判死的谎话。
 * 其余只打印不判：本港买价全图排第几、本港是它的卖方还是买家。
 * 为什么不把"本港最贵"也算错：文案可能说的是"这里卖得起价"（买家），
 * 也可能是"这里出产"（卖方）—— 一句话的意图机器读不出来，判死就是造红。
 * **一条只报 1 处的真判据，好过一条报 5 处的假判据。**
 *
 * 机器查不了的那一类：描述里用了货物表**之外**的商品名（"瓷器"曾经出现在广州的
 * 描述里，而瓷器这个货根本不存在，玩家会去找它）。这一条只能人读，
 * 所以输出里带着"点名的商品 N 处" —— 数字掉了就说明有人改过那一行。
 */
import { ports, portGoods } from '../src/data/ports'
import { goods } from '../src/data/goods'

/** 某个货在全图的绝对买价（基准库存、无声望、无库存冲击）→ 由低到高 */
const buyRankOf = (goodId: number): { portId: number; buy: number }[] =>
  portGoods
    .filter(pg => pg.goodId === goodId)
    .map(pg => ({ portId: pg.portId, buy: Math.round(pg.price * pg.priceModifier) }))
    .sort((a, b) => a.buy - b.buy)

let namedTotal = 0
const errors: string[] = []
const lines: string[] = []

for (const p of ports) {
  const named = goods.filter(g => p.description.includes(g.nameCn))
  if (!named.length) continue
  for (const g of named) {
    namedTotal++
    const pg = portGoods.find(x => x.portId === p.id && x.goodId === g.id)
    const rank = buyRankOf(g.id)
    if (!pg) {
      errors.push(`${p.nameCn}：文案写「${g.nameCn}」，价格表里本港不经营它`)
      lines.push(`  ✗ ${p.nameCn.padEnd(5)} ${g.nameCn.padEnd(4)} 本港不经营（全图 ${rank.length} 座港经营）`)
      continue
    }
    const at = rank.findIndex(r => r.portId === p.id)
    /*
     * 只印原始数（买价、排名、pm），不印"卖方/买家"这种判断词。
     * 试过一版打"买家（本地出价高）"——它按 pm 判，于是哈瓦那雪茄（pm 1.30）
     * 被写成"买家"，可它的买价 195 是**全图最便宜**（另一座 425）。数据和标签打架。
     */
    lines.push(`  ✓ ${p.nameCn.padEnd(5)} ${g.nameCn.padEnd(4)}`
      + ` 本港买 ${String(rank[at].buy).padStart(4)}（pm ${pg.priceModifier.toFixed(2)}）`
      + `，全图第 ${at + 1}/${rank.length}`)
  }
}

console.log('=== 港口描述点名的货 vs 全图买价 ===')
console.log(lines.join('\n'))

/* 漏夸不算错，只报个数：删掉一行文案之前得先知道它删的是什么 */
let missed = 0
for (const p of ports) {
  const sp = portGoods.filter(pg => pg.portId === p.id && pg.priceModifier <= 0.85)
    .map(pg => goods.find(g => g.id === pg.goodId)?.nameCn ?? '?')
  const named = new Set(goods.filter(g => p.description.includes(g.nameCn)).map(g => g.nameCn))
  missed += sp.filter(n => !named.has(n)).length
}

console.log(`\n港口 ${ports.length} 座 · 描述里点名的商品 ${namedTotal} 处`
  + `（另有 ${missed} 处「本港特产但文案没提」—— 漏夸不算错）`)
if (errors.length) {
  console.log(`\n✗ 文案与价格表冲突 ${errors.length} 处：`)
  for (const e of errors) console.log(`  · ${e}`)
  process.exit(1)
}
console.log('✓ 文案点名的每一样货，在本港都经营（卖方/买家见上表）')
