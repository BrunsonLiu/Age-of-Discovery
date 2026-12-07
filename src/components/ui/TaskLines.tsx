import { Compass, Package } from 'lucide-react'
import { useGameStore, selectBuyPrice } from '@/store/useGameStore'
import { ports, portGoods } from '@/data/ports'
import { goods } from '@/data/goods'
import { useTaskLeg } from '@/hooks/useTaskLeg'

/**
 * 委托卡上那两行「决策数」—— **去哪、走多久** 与 **要自带什么货、它多少钱**。
 *
 * 【为什么单独一个文件】2026-12-07 玩家能接委托的地方有三处：
 *   · 港口面板「可接任务」（真正接单的地方）
 *   · 航海志「眼下能接」
 *   · 航海志「手上这单」
 * 三处的卡原来是各写各的：港口面板只有「奖励 900 金 + 目的地」，航海志有需货、
 * 没有里程。同一个决定在两个地方看到两套信息，玩家就得自己在脑子里拼。
 *
 * 这两行原来只活在 `LogbookScreen.tsx` 里（该文件已 1600 行）。港口面板要用，
 * 复制一遍就等于把「需货口径」「报价口径」各存两份 —— 迟早有一份忘了算库存、
 * 或者换了个价函数，于是同一件货在册子上报 89 金、在港口面板报 140 金。
 * 所以搬到这里，两处 import 同一份。
 *
 * 【这一层只管怎么显示】数字全从 `hooks/useTaskLeg` 与 `selectBuyPrice` 来，
 * 换行/单位/data 属性（给 e2e 三处对账）在这里。
 */

/**
 * 「这一趟要跑多远、要几天」—— 委托卡上那一行。
 *
 * 【为什么要报】赏金 900 金去马六甲是 11 天，赏金 900 金去澳门是 27 天，
 * 而在卡上这两张长得**一模一样**：标题、说明、赏金、接下。
 * "值不值得为它跑一趟"这个唯一的决策，卡上没有任何一个数字能回答 ——
 * 玩家要么背下 21 个港的距离，要么瞎点。同一条页面上，「第 N 天 · 在X接」
 * 已经在帮他排"哪趟能顺路接"，却没有一处告诉他"接了要走多久"。
 *
 * 【数字从哪来】`hooks/useTaskLeg` —— 航程与天数全项目只有那一份实现
 * （routeFacts + voyageDays，与出航计划面板同一个）。四种情况返回 null、
 * 这一行就只剩地名，理由都写在那个 hook 里。
 */
export function LegLine({ taskId, targetPortId }: { taskId: number; targetPortId: number }) {
  const leg = useTaskLeg(targetPortId)
  const to = ports.find(p => p.id === targetPortId)

  return (
    <p
      data-testid={`task-leg-${taskId}`}
      data-nm={leg?.nm ?? ''}
      data-days={leg?.days ?? ''}
      className="t-caption font-serif text-gold-600 flex items-center gap-1 flex-wrap"
    >
      <Compass size={11} aria-hidden="true" />
      目的地 {to?.nameCn ?? '—'}
      {/*
        用模板字符串，不用 `· {n} 海里` 那种写法：
        ① JSX 会把**跨行表达式边界**上的空白整段 trim 掉，于是「马六甲」直接贴上「·」，
           屏幕上成了「目的地 马六甲· 1691 海里」。字面量里的前导空格才留得住。
        ② 前导的 `·` 换行时很难看：320 宽下这一行会折成
           「目的地 马六甲 / · 1691 海里 · 约 11 天」—— 一行以分隔点开头，像断了半句。
           现在改用**空白**分隔（前导空格 + flex 的 gap），折行后第二行从数字起头：
           「1691 海里 · 约 11 天」。
        数字用 tabular-nums（多位数并排时不跳字）。
      */}
      {leg && (
        <span className="text-gold-500 tabular-nums">{` ${leg.nm} 海里 · 约 ${leg.days} 天`}</span>
      )}
    </p>
  )
}

/**
 * 「这单要自带什么货」—— 三处委托卡共用同一行。
 *
 * 【为什么可接的卡也得写】原来只有「手上这单」写需货。于是玩家站在巴达维亚看见
 * 「东印度的账本 · 价值 3400 金 · 接下」，**接下之后才知道要自备 8 箱香料**。
 * 而这一单的全部决策恰恰是"值不值得买这批货去跑"—— 少了货量与货价，
 * 3400 就是一个悬空的数（2026-12-07 赏金按"这批货自己卖能拿多少"重定之后更是如此）。
 *
 * 【价码只在"人就在接单港"时报】可接的卡本来就只列本港的委托
 * （筛选条件是 `t.portId === fleet.currentPortId`），所以那里的价就是玩家**此刻**
 * 要付的价 —— 与贸易面板同一个 `selectBuyPrice`，同一个库存键，一分不差。
 * 在别处（「手上这单」跑到半路）就不报价：报的是接单港的价，人却不在那儿，
 * 那是拿一个玩家用不上的数占地方。
 *
 * 【库存 0 不报价】买不到的东西没有价。写「此港暂缺」，
 * 而不是给一个玩家按它算完账、走过去却买不成的数。
 */
export function NeedsLine({ req, have, atPort }: {
  req: { goodId: number; quantity: number }
  have: number
  atPort: boolean
}) {
  // 订阅库存：库存变了报价要跟着变（贸易面板买入会把库存压低）
  const marketStock = useGameStore(s => s.marketStock)
  const portId = useGameStore(s => s.fleet.currentPortId)
  const name = goods.find(g => g.id === req.goodId)?.nameCn ?? ''
  const ok = have >= req.quantity
  const short = Math.max(0, req.quantity - have)
  const pg = atPort && portId != null
    ? portGoods.find(p => p.portId === portId && p.goodId === req.goodId)
    : undefined
  const stock = pg ? (marketStock[`${pg.portId}:${pg.goodId}`] ?? pg.stock) : 0
  const price = pg && stock > 0 && portId != null
    ? selectBuyPrice(useGameStore.getState(), portId, req.goodId)
    : null
  const quote = price != null && !ok ? price * short : null
  return (
    <p
      data-testid={`task-need-${req.goodId}`}
      data-need={req.quantity}
      data-have={have}
      data-quote={quote ?? ''}
      className={`t-caption font-serif flex items-center gap-1 flex-wrap ${
        ok ? 'text-safe-400' : 'text-gold-600'
      }`}
    >
      <Package size={11} aria-hidden="true" />
      {name} {req.quantity} 件（现有 {have}）
      {!ok && atPort && (
        quote != null
          ? <span className="text-gold-500">
              · {short === req.quantity ? '此港约' : `补 ${short} 件约`} <span className="tabular-nums">{quote}</span> 金
            </span>
          : <span className="text-danger-300">· 此港暂缺</span>
      )}
    </p>
  )
}
