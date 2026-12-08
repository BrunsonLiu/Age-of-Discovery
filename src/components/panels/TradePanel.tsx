import { useState } from 'react'
import { TrendingUp, TrendingDown, Sprout, HandCoins, Package } from 'lucide-react'
import { useGameStore, selectBuyPrice, selectSellPrice, selectPriceTone, selectBestDeal, selectSaleLeads, selectImportLeads } from '@/store/useGameStore'
import { useMapStore } from '@/store/useMapStore'
import { ports, portGoods, localSpecialties, localDemands, localDemandDetail, demandBarPct } from '@/data/ports'
import { goods } from '@/data/goods'
import FullScreenPanel from '@/components/ui/FullScreenPanel'
import GoodMark from '@/components/ui/GoodMark'
import { useShortViewport } from '@/hooks/useIsMobile'
import { DOCK_TABS } from '@/components/ui/dockTabs'
import DockEmpty from '@/components/ui/DockEmpty'
import { useFxStore as useFx } from '@/store/useFxStore'

/**
 * 买入行。
 *
 * 价格**不能**在这里自己算。历史上 TradePanel 抄了一份公式，
 * 漏乘 priceMultiplier、也漏掉 surge——屏幕上的价和真正结算的价能差 67 金，
 * 玩家照着面板的价做买卖决策，看到的却不是真实世界。
 * 现在价格一律取自 store 的 selectBuyPrice（与 buyGood 结算走同一个函数），
 * 面板显示 = 实际发生。
 */
function BuyRow({ portId, pg, fleet, usedCapacity, totalCapacity, onBuy, recommended, held, holdBannered, goldBannered }: {
  portId: number
  pg: (typeof portGoods)[number]
  fleet: { gold: number }
  usedCapacity: number
  totalCapacity: number
  onBuy: (goodId: number, qty: number) => void
  recommended?: boolean
  /**
   * 船上已经有几件。
   *
   * 【为什么买入页需要这个数】卖出页有「持有」一列，买入页没有 —— 同一件货，
   * 在「出售」里看得见我有多少，切到「购买」就只剩本港库存。
   * 而买入页要回答的恰恰是"要不要再买"：手里已有 3 件丝绸、舱位还剩 5，
   * 和一件没有，是两个不同的决定。缺这个数时玩家只能切页去数。
   */
  held?: number
  /** 表头已经挂出"货舱已满"那条横幅时，行尾不再逐行重复同一句 */
  holdBannered?: boolean
  /** 表头已经挂出"金币不足"那条横幅（这一港任何一件都买不起）时，行尾不再重复 */
  goldBannered?: boolean
}) {
  const shortViewport = useShortViewport()
  const buyPrice = useGameStore(s => selectBuyPrice(s, portId, pg.goodId))
  const tone = useGameStore(s => selectPriceTone(s, portId, pg.goodId))
  const stock = useGameStore(s => s.marketStock[`${portId}:${pg.goodId}`] ?? pg.stock)
  const good = goods.find(g => g.id === pg.goodId)
  if (!good || buyPrice == null) return null
  const disabledReason = (qty: number) => {
    if (fleet.gold < buyPrice * qty) return '金币不足'
    if (usedCapacity + qty > totalCapacity) return '货舱已满'
    if (stock < qty) return '库存不足'
    return undefined
  }
  /*
   * 【行尾那一句：从"重复报同一个错"改成"这一件最多能买几件"】
   *
   * 港内金币 500 时，六件货的行尾各写一遍「10 件：金币不足」——一整屏红字
   * 读起来像"全都坏了"，而它其实只说明"大单下不了"。玩家真正要的那个数
   * （我现在能下多大一单）屏幕上一个都没有。
   *
   * 现在每行报**自己那一件**的天花板：500 金买 89 金的丝绸是 5 件、
   * 买 72 金的烟草是 6 件、买 52 金的蔗糖是 9 件 —— 六个不同的数，
   * 每行都在回答同一个问题，且答案各不相同，重复感也就没了。
   *
   * 天花板 = min(买得起的件数, 空舱位, 本港库存)，与 buyGood 的三条判据同源。
   * buyGood 是**整单成交**（任一条不够就 `return state` 一票否决），
   * 所以 min 就是真上限：屏幕上这个数一定等于点下去真能成交的最大件数。
   *
   * 只有 0 件时才报原因 —— 那时候是真的买不了，玩家要知道是哪一条卡住。
   * 满舱那条由表头横幅负责，行内不再重复（见横幅那段注释）。
   */
  const affordable = buyPrice > 0 ? Math.floor(fleet.gold / buyPrice) : Number.POSITIVE_INFINITY
  const maxQty = Math.max(0, Math.min(affordable, totalCapacity - usedCapacity, stock))
  const blocked = stock <= 0 ? '库存不足' : totalCapacity - usedCapacity <= 0 ? '货舱已满' : '金币不足'

  // 颜色 = 可行动的市场信号：绿 = 全港最低价，红 = 全港最高价
  const TONE_CLASS = { cheap: 'text-safe-400', expensive: 'text-danger-400', normal: 'text-gold-400' }
  const TONE_HINT = {
    cheap: '全港最低价——要买这个，就在这里买',
    expensive: '全港最高价——别在这里买',
    normal: '价格居中',
  }

  /*
   * 【为什么是账本行，不再是卡片】
   * 面板从 416 窄浮窗改成整屏后，原来那套「名称…价格 / 库存…按钮」两行小卡
   * 在 1024 正文里读起来像六个孤岛：每张卡内部是 justify-between，
   * 中间空出 400px，六张卡之间没有共同的列线，眼睛找不到"价格在第几列"。
   * 账本行共用一条表头与四条列线，横向扫一列就能比价 —— 这也是玩家真正在做的事。
   */
  return (
    <div
      className={`relative grid items-center gap-x-2 gap-y-1 px-3 border-t border-gold-700/25 even:bg-white/[0.014]
        ${shortViewport ? 'py-2' : 'py-2.5'}
        grid-cols-[minmax(0,1fr)_4rem_7.5rem]
        sm:grid-cols-[minmax(0,1fr)_4.5rem_6rem_9.5rem]
        transition-colors ${recommended ? 'bg-gold-700/12' : 'hover:bg-gold-700/8'}`}
      data-testid="trade-buy-row"
      data-good-id={pg.goodId}
      data-recommended={recommended ? '1' : undefined}
    >
      {/* 推荐项左侧一道金条：行底色在深棕上不够醒目，竖条是不看文字也能扫到的信号 */}
      {recommended && (
        <span aria-hidden="true" className="absolute left-0 top-1 bottom-1 w-[2px] rounded-full bg-gold-400/80" />
      )}

      <div className="min-w-0">
        {/*
          【第一列从「一行字」变成「符号 + 字」】
          探针量过全项目每屏的文字重量：这一屏墨迹只占 1.9%，字并不是太多；
          问题是十件货只走一条文字通道，眼睛得逐条读。符号可以并行扫。
          320 上首列只有 64px（按钮列 7.5rem + 单价列 4rem），28px 标记 + 6px 间距
          会把「朗姆酒」挤成两行 —— 窄屏整块省掉，判据也只从 390 起要求它。
        */}
        <span className="flex items-center gap-1.5 min-w-0">
          <GoodMark goodId={pg.goodId} size={28} className="hidden min-[380px]:block text-gold-500" />
        <span className="whitespace-nowrap text-gold-100 text-[14px] font-serif leading-none max-[379px]:block">
          {good.nameCn}
          {/* 标出"掮客让你买的这一件"。没有这个标记时，玩家在五件货里只能靠
              "哪件便宜"来选——实测开局最便宜的烟草 52 金，卖到最近的加的斯只
              +2/件；而丝绸 89 金卖过去 +77/件。便宜 ≠ 能赚，这一步需要算，
              而玩家不该算。 */}
          {recommended && (
            /*
             * 【320 上这个词被拆成「掮」+「客推荐」】商品名与标签在同一行内，
             * 首列在 320 只有 64px（按钮列定宽 7.5rem + 单价列 4rem），
             * CJK 逐字可断 —— 截图里是「蔗糖 · 掮 / 客推荐」。
             * 标签整体不折（whitespace-nowrap），320 上省掉前面的间隔号另起一行，
             * 390 起仍与商品名并排（`min-[380px]`）。
             */
            <span className="ml-1.5 max-[379px]:ml-0 whitespace-nowrap text-gold-400 t-caption font-serif">
              <span className="hidden min-[380px]:inline">· </span>掮客推荐
            </span>
          )}
        </span>
        {/* 「船上已有」必须留在这一行 flex 里（原来放在它外面，直接掉到下一行，
            两行货因此比别人矮一截）：它是这一个决定的另一半（再买多少），
            与「库存」不是一回事（库存是本港还剩多少）。
            320 上首列只有 64px，整块让位——手机那一行由下面「库存 N · 船上 M」承担。 */}
        {!!held && held > 0 && (
          <span
            data-testid="trade-held"
            className="hidden sm:inline shrink-0 t-caption font-serif text-gold-400 tabular-nums whitespace-nowrap"
          >
            船上 {held}
          </span>
        )}
        </span>
        {/* 手机上省掉"库存"整列，把它并进名称下方 */}
        <span className="sm:hidden block text-gold-500 t-caption font-serif mt-0.5 tabular-nums">
          库存 {stock}{held ? ` · 船上 ${held}` : ''}
        </span>
      </div>

      <span className="hidden sm:block text-right text-gold-500 t-body font-serif tabular-nums">
        {stock}
      </span>

      {/*
        【价格后面不再挂那枚小金币图标 —— 它被读成 "%"】
        2x 截图放大看：`85` 后面那枚 11px、60% 不透明的金币图标，
        在账本行里读作 **"85 ‰"**，也就是"八十五个千分号"。
        而这个项目的铁律是"屏幕上的数字必须等于实际变化"，
        一个金币价被排成百分数，比少一个单位严重得多。
        单位交给表头（`单价（金）`）：账本里数字列右对齐、不含任何符号，
        一列数字才有共同的右边缘，横向比价才成立（这也是账本的惯例）。
      */}
      <span
        className={`text-right text-[15px] font-serif tabular-nums ${TONE_CLASS[tone]}`}
        data-price={buyPrice}
        data-tone={tone}
        title={TONE_HINT[tone]}
      >
        {/*
          手机没有表头（`hidden sm:grid`），裸数字「36」读不出是单价还是总价。
          加一个 12px 的「单价」前缀；趋势图标在 64px 的列里会把 3 位数挤出去，
          而且涨跌已经由颜色 + title 说明，手机上省掉。
        */}
        <span className="sm:hidden mr-1 t-caption font-normal text-gold-500">单价</span>
        {tone === 'cheap' && <TrendingDown size={12} className="hidden sm:inline -mt-0.5 mr-1" aria-hidden="true" />}
        {tone === 'expensive' && <TrendingUp size={12} className="hidden sm:inline -mt-0.5 mr-1" aria-hidden="true" />}
        {buyPrice}
      </span>

      <div className="flex min-w-0 flex-col items-end gap-1">
        {/*
         * 三个数量按钮横排，不再竖着叠。
         *
         * 【为什么】竖排时每行被撑到 100+px，390px 的账本一屏只能看见三件货，
         * 而「横向扫一列比价」正是这张表存在的理由。三个 w-9 按钮 + 两道 4px
         * 间隔 = 116px，刚好放进 7.5rem(120px) 的按钮列；sm 档 w-11 三个 = 140px，
         * 也刚好放进 9.5rem(152px)。一行 32px 高，行高回到 60~70px。
         *
         * 等宽保持不变：+1 / +5 / +10 三个按钮右边缘仍然对齐。
         * 默认仍是平面小牌（描边 + 暗字），hover/focus 才亮起来。
         */}
        <div className="flex items-center gap-1">
          {[1, 5, 10].map(qty => (
            <button
              key={qty}
              type="button"
              onClick={() => onBuy(pg.goodId, qty)}
              disabled={disabledReason(qty) != null}
              title={disabledReason(qty)}
              aria-label={`买入 ${qty} 件${disabledReason(qty) ? `，${disabledReason(qty)}` : ''}`}
              className="w-9 sm:w-11 h-8 rounded-sm border border-gold-700/35 bg-black/20
                t-caption font-serif text-gold-400 tabular-nums
                hover:border-gold-500/65 hover:text-gold-100 hover:bg-gold-700/25
                disabled:opacity-30 disabled:cursor-not-allowed
                transition-colors press"
            >
              +{qty}
            </button>
          ))}
        </div>
        {/*
          * 【满舱时这一行在五件货下面各重复一次】实测 1440：表头已经有一条
          * 「货舱已满（40/40）——切到出售…」的横幅，下面每一行又各写一遍
          * 「1 件：货舱已满」，五行红字 —— 整屏读作"到处都是错误"。
          * 横幅覆盖的原因不再逐行重复；剩下的行尾一律只报**这一件的上限**
          * （见上面 maxQty 那段），报不出上限（0 件）时才退回原因。
          */}
        {maxQty >= 10 ? null : maxQty > 0 ? (
          <span
            data-testid="trade-row-cap"
            className="font-serif t-caption leading-tight text-gold-500 tabular-nums"
          >
            最多能买 {maxQty} 件
          </span>
        ) : (blocked === '货舱已满' && holdBannered) || (blocked === '金币不足' && goldBannered) ? null : (
          <span data-testid="trade-row-cap" className="font-serif t-caption leading-tight text-danger-200">
            {blocked}
          </span>
        )}
      </div>
    </div>
  )
}

/**
 * 卖出行。
 *
 * 同一原则：价格取自 selectSellPrice，与 sellGood 结算同一个函数。
 * 「本港不收」时价格是基准价折价（不是拒绝）——面板此前显示着折价和
 * 可点的按钮，而 store 却静默 return，玩家点了货不减钱不加，屏幕毫无反应。
 */
function SellRow({ portId, item, onSell }: {
  portId: number
  item: { goodId: number; quantity: number }
  onSell: (goodId: number, qty: number) => void
}) {
  const shortViewport = useShortViewport()
  const sellPrice = useGameStore(s => selectSellPrice(s, portId, item.goodId))
  const good = goods.find(g => g.id === item.goodId)
  const tradedHere = portGoods.some(p => p.portId === portId && p.goodId === item.goodId)
  if (!good || sellPrice == null) return null

  return (
    <div
      className={`relative grid items-center gap-x-2 gap-y-1 px-3 border-t border-gold-700/25 even:bg-white/[0.014]
        ${shortViewport ? 'py-2' : 'py-2.5'}
        grid-cols-[minmax(0,1fr)_4rem_7.5rem]
        sm:grid-cols-[minmax(0,1fr)_4.5rem_6rem_9.5rem]
        transition-colors hover:bg-gold-700/8`}
      data-testid="trade-sell-row"
      data-good-id={item.goodId}
    >
      <div className="min-w-0">
        <span className="flex items-center gap-1.5 min-w-0">
          <GoodMark goodId={item.goodId} size={28} className="hidden min-[380px]:block text-gold-500" />
        {/*
          * `data-testid="sell-name"`：e2e「货物名不被拆成单字」要量**名字那段文本**
          * 占了几行。原来取 `row.querySelector('span')`，拿到的是外层的
          * `flex items-center` 包装（第 20 轮给首列加了 `GoodMark` 图标之后，
          * 它的直接子节点就没有文本节点了）—— 量到 null，判据一直红着却没人注意，
          * 因为它红在"没量到"，不是"量到了坏值"。标记挪到名字自己的 span 上。
          */}
        <span data-testid="sell-name" className="text-gold-100 text-[14px] font-serif leading-none">
          {good.nameCn}
          {/*
            * 【320 上这行被拆成竖排】首列只有 64px，而「· 本港不收，折价」要 96px ——
            * CJK 逐字可断，实测排成「朗姆酒 ·」/「本港不」/「收，折价」，
            * 一张卖出行从 72px 涨到 113px，读起来像竖排标签。
            * 现在只允许在「本港不收」与「（折价收）」之间换行，两截各自不折。
            */}
          {!tradedHere && (
            <>
              {/*
                * 320 首列只有 64px：「· 本港不收，折价」要 96px，CJK 逐字可断 ——
                * 实测排成「朗姆酒 ·」/「本港不」/「收，折价」，一张行从 72 涨到 113px；
                * 只把标签缩短还不够 —— 名字会被挤成「烟 / 草」，所以窄屏让名字整块 nowrap、
                * 标签单独起一行，只留「不收」（为什么这么便宜由脚注「本港不收的货按折价收」解释）。
                */}
              <span className="text-gold-500 t-caption max-[379px]:hidden"> · 本港不收<span className="whitespace-nowrap">（折价收）</span></span>
              <span className="hidden text-gold-500 t-caption max-[379px]:block max-[379px]:mt-0.5">不收</span>
            </>
          )}
        </span>
        </span>
        <span className="sm:hidden block text-gold-500 t-caption font-serif mt-0.5 tabular-nums">
          持有 {item.quantity}
        </span>
      </div>

      <span className="hidden sm:block text-right text-gold-500 t-body font-serif tabular-nums">
        {item.quantity}
      </span>

      <span
        className="text-right text-safe-400 text-[15px] font-serif tabular-nums"
        data-price={sellPrice}
      >
        <span className="sm:hidden mr-1 t-caption font-normal text-gold-500">单价</span>
        {sellPrice}
      </span>

      <div className="flex min-w-0 flex-col items-end gap-1">
        <div className="flex items-center gap-1">
          {[1, 5, 10].map(qty => (
            <button
              key={qty}
              type="button"
              onClick={() => onSell(item.goodId, qty)}
              disabled={item.quantity < qty}
              title={item.quantity < qty ? `船上只有 ${item.quantity} 件` : undefined}
              aria-label={`卖出 ${qty} 件${item.quantity < qty ? `，船上只有 ${item.quantity} 件` : ''}`}
              className="w-9 sm:w-11 h-8 rounded-sm border border-gold-700/35 bg-black/20
                t-caption font-serif text-gold-400 tabular-nums
                hover:border-gold-500/65 hover:text-gold-100 hover:bg-gold-700/25
                disabled:opacity-30 disabled:cursor-not-allowed
                transition-colors press"
            >
              -{qty}
            </button>
          ))}
        </div>
        {/*
          * 【卖出行尾：从"重复持有量"改成"全卖可得多少金"】
          *
          * 原来这里写「船上只有 N 件」——而**持有量本来就在左边那一列**
          * （手机档并进名字下方），同一组数字在一行里说两遍；
          * 五件货各剩 3 件时更是五行同一个句子。
          * 更要紧的是它没回答问题：玩家在这一屏要判断的是"这一票能换多少钱"，
          * 而单价 × 件数 = 一个玩家不该在脑子里做的乘法（本项目一贯：别让玩家做算术）。
          *
          * 现在报**全卖可得**：每行一个不同的数，且一定等于真按足量卖出后的到账
          * （`sellPrice` 与 `sellGood` 结算同一个函数；本港不收的货就是折价后的总额）。
          * 单价已经在左边一列写着，这个数是"乘完的结果"，不是第二个单价。
          */}
        <span
          data-testid="trade-sell-total"
          className="font-serif t-caption leading-tight text-gold-500 tabular-nums"
          title={`${item.quantity} 件 × ${sellPrice} 金`}
        >
          全卖可得 {sellPrice * item.quantity} 金
        </span>
      </div>
    </div>
  )
}

export default function TradePanel() {
  /*
   * 844×390：正文只有 ~290px，三格数据条（76）+ 行情（30）+ 页签（40）+ 表头（36）
   * 把首行货压到 y=299 —— 一屏只看得到一件货。短视口把仪表条与行距各收一档。
   */
  const shortViewport = useShortViewport()
  const fleet = useGameStore(s => s.fleet)
  const buyGood = useGameStore(s => s.buyGood)
  const sellGood = useGameStore(s => s.sellGood)
  const setActivePanel = useGameStore(s => s.setActivePanel)
  const [tab, setTab] = useState<'buy' | 'sell'>('buy')
  /*
   * 航线几何就绪与否（第 33 轮）。
   *
   * 海陆掩码异步到位之前，selectBestDeal 算出的航程是**大圆直线**：
   * 埃尔米纳 → 里斯本 报 2157 海里（横穿撒哈拉），就绪后才是 2903 海里。
   * 天数是由航程算出来的，所以那一档的「N 天」也是错的。
   *
   * 这里与左下角掮客卡、主屏常驻条用同一条规则：**没就绪就不报**。
   * 宁可少一个数字，也不显示少报 35% 的数字。
   *
   * 【为什么这行必须在提前 return 之前】下面有一句 `if (!portId) return null`，
   * hook 写在它后面就是条件调用——React 会直接抛 "Rendered fewer hooks than expected"。
   */
  const landDataReady = useMapStore(s => s.landDataReady)

  const portId = fleet.currentPortId
  /*
   * 航行中 currentPortId 是 null（离港那一刻被清掉）。原来这里 `return null`
   * —— 侧栏/页签点到「贸易」什么都不发生，读作"按钮坏了"。
   * 现在给空态：说明船在海上、这一页要靠岸才开。
   */
  if (!portId) {
    return (
      <DockEmpty
        testId="trade-panel"
        title="商品交易"
        activeTab="trade"
        onTab={setActivePanel}
        onClose={() => setActivePanel(null)}
        hint="行情按港口算：每个港的出产、渴求与库存都不一样，船在海上时这一页没有价格可报。"
      />
    )
  }

  /*
   * 掮客这一单：与左下角那张掮客卡**同一个函数**（selectBestDeal），
   * 所以两边说的货、数量、目的地、利润必然一致——不会出现"卡片说丝绸、
   * 面板标烟草"这种自相矛盾。
   *
   * 为什么不订阅 marketStock：它变了但 fleet 没变时确实不会重渲染，
   * 但买卖本身一定会改 fleet（金币/货舱），所以每一次真实交易后这里都会重算。
   * 少订阅一个对象，少一次全局重渲染。
   */
  const deal = selectBestDeal(useGameStore.getState())
  const dealDays = landDataReady && deal ? deal.days : null

  /*
   * 推荐那件必须排第一。实测它在第三行时，面板滚动区只有 240px 高，
   * `+1/+5/+10` 三个按钮刚好落在折叠线以下——玩家看见"掮客说买丝绸"，
   * 伸手却点不到，得先滚动。推荐不能只写在标题上。
   */
    const currentPortGoods = portGoods
    .filter(pg => pg.portId === portId)
    .sort((a, b) => Number(b.goodId === deal?.goodId) - Number(a.goodId === deal?.goodId))
  const totalCapacity = fleet.ships.reduce((s, sh) => s + sh.capacity, 0)
  const usedCapacity = fleet.cargo.reduce((s, c) => s + c.quantity, 0)

  /*
   * 底部那张比价表：买页看"这一港在卖的货"，卖页看"船舱里的货"。
   *
   * 【为什么要这张表】这一页在 1440 下只有 579px 高，可视 795 —— 表格底下
   * 空着 216px（卖页空 344px）。而玩家在这页真正要回答的问题是
   * "这几件里头，哪件运出去最值"，原来只有掮客那一行给出一件。
   *
   * 【掩码没就绪时整块不出现】天数会少报 20~35%（见上一段那条注释），
   * 宁可少一块表，也不给一个错的"约 N 天"。
   */
  const leadIds = tab === 'buy'
    ? currentPortGoods.map(pg => pg.goodId)
    : fleet.cargo.filter(c => c.quantity > 0).map(c => c.goodId)
  const saleLeads = landDataReady && leadIds.length > 0
    ? selectSaleLeads(useGameStore.getState(), leadIds, tab)
    : { leads: [], flat: [] }

  /*
   * 空舱的卖页：只有一行「货舱空空如也」，1440 底下空 459px。
   * 补上「这一港缺什么」——它回答的是"买什么、从哪儿买、拉到这儿能多拿多少"，
   * 也就是空舱玩家真正要算的那道账（不是"再说一遍请去购买"）。
   */
  const holdEmpty = tab === 'sell' && !fleet.cargo.some(c => c.quantity > 0)
  const importLeads = landDataReady && holdEmpty
    ? selectImportLeads(useGameStore.getState())
    : []

  /*
   * 【整屏最低价：金币连最便宜的一件都买不起时，这条要单独说一句】
   *
   * 三种"买不了"里，货舱已满是**全局**的（表头一条横幅，行内不再重复）；
   * 金币不足上一版还是逐行的 —— 金币 0 时六行各写一遍「金币不足」，
   * 和满舱那次一模一样（同一条审计 P2 #8 的另一半）。
   * 判据：不是"我这一行买不起"，而是"这一港**任何一件**都买不起" ——
   * 后者才该提到表头上，前者仍留在行内（它区分得出"换哪件能买"）。
   *
   * 价格必须走 selectBuyPrice（与结算同一个函数），不许在这里自己乘系数。
   */
  const cheapest = currentPortGoods.reduce<{ id: number; price: number } | null>((acc, pg) => {
    const p = selectBuyPrice(useGameStore.getState(), portId, pg.goodId)
    if (p == null) return acc
    return !acc || p < acc.price ? { id: pg.goodId, price: p } : acc
  }, null)
  const goldShortAll = cheapest != null && fleet.gold < cheapest.price

  const nameOf = (id: number) => goods.find(g => g.id === id)?.nameCn ?? ''
  const specialties = localSpecialties(portId).map(nameOf).filter(Boolean)
  const demands = localDemands(portId).map(nameOf).filter(Boolean)
  const demandedGoods = localDemandDetail(portId)
    .slice(0, 3)
    .map(d => {
      const g = goods.find(x => x.id === d.goodId)
      return g ? { ...d, nameCn: g.nameCn } : null
    })
    .filter((x): x is NonNullable<typeof x> => x != null)
  // 玩家货舱里此港高价收购的商品（直接提示"可在此出手"）
  const sellableHigh = fleet.cargo
    .filter(c => demands.includes(nameOf(c.goodId)))
    .map(c => `${nameOf(c.goodId)}×${c.quantity}`)

  const handleBuy = (goodId: number, qty: number) => {
    const before = useGameStore.getState().fleet.gold
    buyGood(portId, goodId, qty)
    const spent = before - useGameStore.getState().fleet.gold
    if (spent > 0) {
      useFx.getState().fx(
        { kind: 'float', tone: 'plain', text: `-${spent}`, sub: `${nameOf(goodId)}×${qty}` },
        'coin',
      )
    } else {
      // 点了却没成交——必须说清楚为什么，不能默默吞掉
      useFx.getState().fx(
        { kind: 'float', tone: 'danger', text: '无法买入', sub: '金币不足、货舱已满或库存不足' },
        'error',
      )
    }
  }

  const handleSell = (goodId: number, qty: number) => {    const before = useGameStore.getState().fleet.gold
    sellGood(portId, goodId, qty)
    const earned = useGameStore.getState().fleet.gold - before
    if (earned > 0) {
      useFx.getState().fx(
        { kind: 'float', tone: 'gold', text: `+${earned}`, sub: `${nameOf(goodId)}×${qty}` },
        'sell',
      )
    } else {
      useFx.getState().fx(
        { kind: 'float', tone: 'danger', text: '无法出售', sub: '货舱里没有这么多' },
        'error',
      )
    }
  }

  return (
    <FullScreenPanel
      testId="trade-panel"
      tabs={DOCK_TABS}
      activeTab="trade"
      onTab={setActivePanel}
      width="lg"
      title="商品交易"
      subtitle={`${ports.find(p => p.id === portId)?.nameCn ?? ''} · 第 ${fleet.day} 天`}
      /*
       * 脚注以前是死字符串「点 +1 / +5 / +10」—— 出售页的按钮明明是 −1/−5/−10，
       * 玩家照着脚注找「+1」找不到。按页签分两句，两句说的都是屏幕上真有的东西。
       */
      footer={tab === 'buy'
        ? '点 +1 / +5 / +10 直接成交；屏幕上的价格就是结算价'
        : '点 −1 / −5 / −10 直接卖出；本港不收的货按折价收'}
      onClose={() => setActivePanel(null)}
    >
      {/*
        【间距就是分组】
        原来四块（数据条 / 行情 / 页签+建议 / 表格）之间都是 8px ——
        间距相等，等于告诉眼睛"这是四个并列的东西"，而它们其实是三组：
          · 我有什么（数据条）
          · 这一趟怎么走（行情 + 页签 + 掮客建议）
          · 具体买哪件（表格）
        现在按组给距离：组内 8px，组间 16~20px。眼睛不用读文字就知道
        哪几块是一伙的。
      */}
      <div>
        {/*
          【三格数据条】原来金币与舱位是 13px 的一行小字浮在顶上，
          在整屏里几乎读不到。金币是这一屏每一次点击的约束条件，
          它应该是第一眼看到的东西 —— 三格等分的仪表条，数字用 20px。
          第三格给「掮客这一单」，玩家进交易面板就是为了这一单。
        */}
        <div className="grid grid-cols-3 rounded-sm border border-gold-700/25 bg-black/25 overflow-hidden
          divide-x divide-gold-700/25">
          <div className={`px-3 md:px-4 min-w-0 ${shortViewport ? 'py-1.5' : 'py-2.5'}`}>
            <div className="t-caption tracking-[0.1em] text-gold-600 font-serif">金币</div>
            <div className="flex items-baseline gap-1.5 mt-0.5" data-testid="trade-gold">
              <span className={`text-gold-200 font-serif tabular-nums leading-none ${shortViewport ? 'text-[17px]' : 'text-[18px] md:text-[21px]'}`}>
                {fleet.gold}
              </span>
              <span className="text-ink-muted t-body font-serif">金</span>
            </div>
          </div>
          <div className={`px-3 md:px-4 min-w-0 ${shortViewport ? 'py-1.5' : 'py-2.5'}`}>
            <div className="t-caption tracking-[0.1em] text-gold-600 font-serif">货舱</div>
            <div className="flex items-baseline gap-1 mt-0.5">
              <span className={`text-gold-200 font-serif tabular-nums leading-none ${shortViewport ? 'text-[17px]' : 'text-[18px] md:text-[21px]'}`}>
                {usedCapacity}
              </span>
              <span className="text-ink-muted t-body font-serif tabular-nums">/ {totalCapacity}</span>
            </div>
          </div>
          {/* 第三格是"建议"，不是"我的状态" —— 给一层极淡的金底把它分出来，
              否则三格同格式，玩家会以为 445 金也是自己身上的某个数 */}
          <div className={`px-3 md:px-4 min-w-0 ${shortViewport ? 'py-1.5' : 'py-2.5'} ${tab === 'buy' && deal ? 'bg-gold-700/10' : ''}`}>
            {/*
              【标签要跟着**数值**走，不是跟着页签走】
              原来写 `tab === 'buy' ? '掮客这一单' : '船舱货值'`，可下面是
              `tab === 'buy' && deal ? 利润 : 件数` —— 买了东西却没有掮客单时
              （开局金币不够、或这条建议已经兑现），标签写着「掮客这一单」、
              数值却是船舱件数（"0 件"）。两件不相干的事拼在一个格子里。
              判据改成和数值同一个：有单才是"掮客这一单"。
            */}
            <div
              className="t-caption tracking-[0.1em] text-gold-600 font-serif truncate"
              data-testid="trade-third-label"
            >
              {tab === 'buy' && deal ? '每天能赚' : '船舱件数'}
            </div>
            <div className="mt-0.5 truncate" data-testid="trade-third-value">
              {tab === 'buy' && deal ? (
                <span className={`text-gold-200 font-serif tabular-nums leading-none ${shortViewport ? 'text-[17px]' : 'text-[18px] md:text-[21px]'}`}>
                  {/*
                    【第三格原来又写了一遍「1480 金 / 4 天」】
                    下面 60px 的掮客条写着同一组数字，还更全（货名、目的地、两地单价）。
                    同一屏说两遍，第二遍不增加信息，只是把眼睛往回拽。

                    换成**这次除法本身**：1480 ÷ 4 = 370 金/天。
                    掮客条给总量（"这趟能拿多少"），这一格给速率（"每天值多少"）——
                    玩家要判断的"值不值得跑"正是后者，而项目的基本原则是不让玩家自己做算术。
                    数字仍然可复现：屏幕上 1480 与 4 都在，370 就是它们相除。

                    【这个数会很悬殊，别误会成这一格造出来的】
                    实测开局塞维利亚：丝绸 ×33 → 加的斯 = 2541 金 / 1 天 = 2541 金/天，
                    而远洋一趟只有几十金/天。这是当前经济的真实形态（远洋金钱本来就只有近海的
                    0.71×，见 sim:economy），掮客条上那两数（2541 与 1）本来就写在屏幕上 ——
                    这一格只是把玩家本来要做的除法替掉。真要改这个落差，改的是经济与推荐逻辑，
                    不该改成"让玩家自己算不出来"。
                  */}
                  {dealDays && dealDays > 0 ? (
                    <>
                      {Math.round(deal.totalProfit / dealDays)}
                      {/*
                        320 三格等分后这一格只有 68px，「2541 金/天」实测溢出 7px。
                        标签「每天能赚」已经把单位说清，窄屏就只留数字（读作"每天能赚 2541"）。
                        宽屏补回单位，因为那里数与单位并排才是一句话。
                      */}
                      <span className="hidden sm:inline text-gold-500 t-caption ml-1">金/天</span>
                    </>
                  ) : (
                    <>
                      {deal.totalProfit}
                      <span className="text-gold-500 t-caption ml-1">金</span>
                    </>
                  )}
                </span>
              ) : (
                <span className="text-gold-400 text-[15px] font-serif leading-none">
                  {fleet.cargo.reduce((n, c) => n + c.quantity, 0)} 件
                </span>
              )}
            </div>
          </div>
        </div>

        {/*
          行情一行：原来是一块三行的提示卡，占了 90px 却只说了三句短话。
          合成一行、用 · 分隔，宽屏能全放下，窄屏自然折行。
        */}
        {(specialties.length > 0 || demands.length > 0 || sellableHigh.length > 0) && (
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 t-body font-serif px-1">
            {specialties.length > 0 && (
              <span className="text-safe-400 flex items-center gap-1">
                <Sprout size={11} className="shrink-0" />本地出产 {specialties.join('、')}
              </span>
            )}
            {demandedGoods.length > 0 && (
              /*
               * 【"高价收购 木材、香料、蔗糖"→ 三枚带强度条的芯片】
               * 一行字只说"这几样有人要"，说不出**更**想要哪一样：
               * 1.45 与 1.30 的到岸价差着几个点，而玩家做选择时正需要这个。
               * 现在每枚芯片是「品类图标 + 货名 + 三格强度条」，强度条读
               * `localDemandDetail` 的 1~3 档（阈值与"有没有"同一条 1.3）。
               * 数字退进 title，屏幕上只留形状 —— 与全站"量要被看见"一致。
               */
              <span className="flex flex-wrap items-center gap-1.5" data-testid="port-demands">
                <span className="flex shrink-0 items-center gap-1 t-caption text-gold-300">
                  <HandCoins size={11} className="shrink-0" />收购
                </span>
                {demandedGoods.map(g => {
                  return (
                    <span
                      key={g.goodId}
                      data-demand-chip={g.goodId}
                      data-mult={g.mult}
                      data-pct={demandBarPct(g.mult).toFixed(2)}
                      title={`${g.nameCn}：本港到岸价 ×${g.mult.toFixed(2)}`}
                      className="inline-flex items-center gap-1 rounded-sm border border-gold-600/45 bg-gold-900/25 px-1.5 py-[1px] t-caption text-gold-200"
                    >
                      {/*
                        品类图标在 10px 下糊成一团（实测蔗糖的餐具、烟草的箱子
                        都只剩一个色块），删掉——这条的重点是**条的长度**，不是图标。
                      */}
                      {g.nameCn}
                      <span className="relative h-[4px] w-[22px] shrink-0 overflow-hidden rounded-[1px] bg-gold-700/35">
                        <span
                          className="absolute inset-y-0 left-0 rounded-[1px] bg-gold-300"
                          style={{ width: `${Math.round(demandBarPct(g.mult) * 100)}%` }}
                        />
                      </span>
                    </span>
                  )
                })}
              </span>
            )}
            {sellableHigh.length > 0 && (
              <span className="text-gold-400">
                船上 {sellableHigh.join('、')} 在此可卖高价
              </span>
            )}
          </div>
        )}

        {/* 页签与掮客建议同一行（手机上竖排）：左边是"我在做什么"，右边是"建议做什么" */}
        <div className="mt-4 flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-3">
          {/*
           * 【买卖页签：凸/凹，不是深/浅】
           * 原来选中态是 bg-gold-700/40，未选中是 .inlay--flat —— 两者混合到面板底色后
           * 只差几个色阶，看不出哪一个被按下了（选错标签的代价是买成卖）。
           * 色差在深棕底上是弱信号，凸凹才是强信号：
           *   选中 = 铜牌（.plate-btn）+ 亮字 ；未选中 = 挖空的槽（.inlay--flat）+ 暗字
           */}
          <div className="shrink-0 inline-flex rounded-sm border border-gold-700/30 bg-black/30 p-0.5">
            <button
              onClick={() => setTab('buy')}
              aria-pressed={tab === 'buy'}
              className={`px-7 py-1.5 t-body font-serif rounded-sm transition-all duration-150 ${
                tab === 'buy' ? 'plate-btn text-gold-200' : 'text-gold-500 hover:text-gold-300'
              }`}
            >
              购买
            </button>
            <button
              onClick={() => setTab('sell')}
              aria-pressed={tab === 'sell'}
              className={`px-7 py-1.5 t-body font-serif rounded-sm transition-all duration-150 ${
                tab === 'sell' ? 'plate-btn text-gold-200' : 'text-gold-500 hover:text-gold-300'
              }`}
            >
              出售
            </button>
          </div>

          {tab === 'buy' && deal && (
            <div
              className="flex-1 min-w-0 rounded-sm border border-gold-600/35 bg-gold-700/10 px-3 py-1.5"
              data-testid="trade-recommend"
            >
              {/*
                一行说完。原来是两行（建议 + 价差），在 1440 下这块比左边的
                页签高 10px，两者顶对齐时底部差一条边 —— 一排放两个控件，
                高度不一致就永远是"两个按钮没对齐"。
                价差不能删（它决定玩家在哪个港买），并到句尾用 · 断开。
              */}
              <p className="text-gold-300 t-body font-serif flex items-center gap-1 leading-none">
                <HandCoins size={12} className="shrink-0" />
                <span className="min-w-0">
                  掮客：<span className="text-gold-100">{deal.goodName}</span> ×{deal.qty}
                  <span className="text-gold-500 mx-1">→</span>
                  <span className="text-gold-100">{deal.toPortName}</span>
                  <span className="text-gold-500 mx-1.5 max-[379px]:hidden">·</span>
                  {/*
                    【这三个数字不许省】
                    上一轮为了把它压成一行，删掉了「多少金 / 多少天」——
                    first-run 的断言当场抓红。那条断言守的是本项目最基本的一条：
                    **推荐必须带数，不能空口说"运到那边卖"**。
                    玩家要判断的是"值不值得跑这一趟"，而值得与否 = 利润 ÷ 天数。
                    现在用更短的写法把三样都塞回一行：
                    利润 / 天数（要算的东西）+ 本港与那边的单价（要对比的东西）。
                  */}
                  {/*
                    【「1720 金 / 4」+ 下一行「天」】320 实测：这句在 238px 宽里
                    正好差两三个字，浏览器在「4」和「天」之间断了行 —— 数字和它的
                    单位分家（更早一版还让第二行以「·」开头）。
                    现在：整段利润/天数不折（whitespace-nowrap）；320 上让它与
                    括号里的对比价**一起**整体挪到第二行（block），间隔号只给并排的那档。
                  */}
                  <span className="block min-[380px]:inline">
                    <span className="tabular-nums text-gold-200 whitespace-nowrap">
                      {deal.totalProfit} 金 / {dealDays ?? '?'} 天
                    </span>
                    <span className="text-gold-500 tabular-nums ml-1.5 whitespace-nowrap">
                      （本港 {deal.buy} · 那边 {deal.sell}）
                    </span>
                  </span>
                </span>
              </p>
            </div>
          )}
        </div>

        {/*
          【账本容器】表头 + 行，共用同一条列宽定义（见 BuyRow / SellRow 的 grid-cols）。
          表头 sticky：滚到第十行时玩家仍然知道哪一列是价格。
        */}
        <div className="mt-3 rounded-sm border border-gold-700/25 overflow-hidden bg-black/15">
          <div className="hidden sm:grid grid-cols-[minmax(0,1fr)_4.5rem_6rem_9.5rem] items-center gap-x-2
            px-3 h-9 bg-black/35 border-b border-gold-700/30
            t-caption tracking-[0.1em] font-serif text-gold-600">
            <span>货物</span>
            <span className="text-right">{tab === 'buy' ? '库存' : '持有'}</span>
            {/* 单位只写在表头上（见 BuyRow 里那段注释）：账本的数字列不带符号 */}
            <span className="text-right">单价（金）</span>
            {/* 表头必须和它那一列的内容对齐：内容是右对齐的按钮组，
                表头居中会让人以为"买入"是另一列 */}
            <span className="text-right">{tab === 'buy' ? '买入' : '卖出'}</span>
          </div>

          {tab === 'buy' && goldShortAll && usedCapacity < totalCapacity && cheapest && (
            /*
             * 【和"货舱已满"同一条规矩：全局的原因只在表头说一次】
             * 三个按钮的 disabled 判据里，"金币不足"是最容易被逐行重复的一种：
             * 金币 0 时六件货各写一遍「金币不足」，整屏红字读作"到处都是错误"。
             * 但行内那一句是有用的 —— 只要**别的行买得起**，它就在回答
             * "换哪件能买"。所以横幅只在"这一港任何一件都买不起"时挂出来，
             * 行内那句同时撤掉（`goldBannered`）。
             * 数字写全：手上有多少、最便宜的那件多少钱 —— 差多少玩家一眼算得出。
             */
            <div
              data-testid="trade-gold-short"
              className="flex items-center gap-1.5 px-3 py-2 t-caption font-serif text-gold-300
                bg-gold-700/10 border-b border-gold-700/25"
            >
              <HandCoins size={11} aria-hidden="true" className="shrink-0" />
              金币不足（{fleet.gold} 金）—— 这一港最便宜的{nameOf(cheapest.id)}要 {cheapest.price} 金：
              切到「出售」把手上的货出手，或换个港
            </div>
          )}
          {tab === 'buy' && usedCapacity >= totalCapacity && (
            /*
             * 【满舱时三个按钮全是灰的，界面却不说为什么】
             * `BuyRow` 的判据里有三条（钱不够 / 舱满 / 库存不足），都折成 disabled；
             * 而"点了才弹无法买入"的 toast 在 disabled 之后**永远触发不到**。
             * 玩家对着五个灰按钮只能猜。满舱是航行中最常见的一种，单独说一句。
             */
            <div
              data-testid="trade-hold-full"
              className="flex items-center gap-1.5 px-3 py-2 t-caption font-serif text-gold-300
                bg-gold-700/10 border-b border-gold-700/25"
            >
              <Package size={11} aria-hidden="true" className="shrink-0" />
              货舱已满（{usedCapacity}/{totalCapacity}）——切到「出售」把手上的货出手，或换港卸货
            </div>
          )}
          {tab === 'buy' && (
            /* 不再套一层内滚动：FullScreenPanel 的正文区已经是滚动容器，
               在它里面再放一条更矮的滚动区就是两层滚动条。
               列数由行自己决定（宽屏四列 / 手机三列），这里只负责排。 */
            <div>
              {/*
               * 推荐那件必须排第一。实测它在第三行时，面板滚动区只有 240px 高，
               * `+1/+5/+10` 三个按钮刚好落在折叠线以下——玩家看见"掮客说买丝绸"，
               * 伸手却点不到，得先滚动。推荐不能只写在标题上。
               */}
              {currentPortGoods.map(pg => (
                <BuyRow
                  key={pg.goodId}
                  portId={portId}
                  pg={pg}
                  fleet={fleet}
                  usedCapacity={usedCapacity}
                  totalCapacity={totalCapacity}
                  onBuy={handleBuy}
                  recommended={deal?.goodId === pg.goodId}
                  held={fleet.cargo.find(c => c.goodId === pg.goodId)?.quantity ?? 0}
                  holdBannered={usedCapacity >= totalCapacity}
                  goldBannered={goldShortAll}
                />
              ))}
            </div>
          )}

          {tab === 'sell' && (
            <div>
              {fleet.cargo.length === 0 ? (
                <p className="text-gold-500 t-body font-serif text-center py-10">
                  货舱空空如也 —— 先回到「购买」进一批货
                </p>
              ) : (
                fleet.cargo.map(item => (
                  <SellRow key={item.goodId} portId={portId} item={item} onSell={handleSell} />
                ))
              )}
            </div>
          )}
        </div>

        {/*
          【颜色是这个屏上最强的信号，却一直没有图例】
          单价那一列的颜色（绿/红）是全表最抢眼的东西，而它的含义只写在
          `title` 属性里 —— 触屏设备上**没有 title**，手机玩家看到一行绿、
          一行红，屏幕上没有任何地方说哪种是"该买"。
          `selectPriceTone` 的判据是"在所有卖这件货的港里是不是最低/最高"，
          所以这两句可以直接照它写，不是编的。
        */}
        {tab === 'buy' && (
          <p
            data-testid="trade-price-legend"
            className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 t-caption font-serif text-gold-600 leading-snug"
          >
            <span className="text-gold-500">单价颜色</span>
            <span><span className="text-safe-400">绿</span>＝全港最低价，这一件该在这儿买</span>
            <span aria-hidden="true" className="text-gold-700">·</span>
            <span><span className="text-danger-400">红</span>＝全港最高价，别在这儿买</span>
          </p>
        )}

        {/*
          【卖到哪最赚】表格底下的空白（买页 216px / 卖页 344px）填的不是装饰，
          而是玩家在这页要算的那道题：这几件里头哪件运出去最值。
          原来只有掮客那一行给出一件（那是"现在该买什么"，带平衡门槛）；
          这张表是**逐件比价**——每一件货全图出价最高的那座港，以及差价与天数。
          两个数都来自 selectBuyPrice / selectSellPrice，与真实结算同一个函数。
        */}
        {saleLeads.leads.length > 0 && (
          <div className="mt-2" data-testid="trade-leads">
            <p className="flex flex-wrap items-baseline gap-x-2.5 t-caption font-serif text-gold-600">
              <span className="text-gold-500 tracking-[0.1em]">卖到哪最赚</span>
              <span>
                {tab === 'buy'
                  ? '这一港的货，运到全图出价最高那座港'
                  : '船上这几样，运到全图出价最高那座港'}
              </span>
              <span className="text-gold-600">行序按「每天 +」排</span>
              {/*
                【运出去不赚的货不许悄悄消失】原来这些货连一行都不占，
                玩家会以为表里少算了几样；写一句"就地出手也行"，比空着诚实。
                放在表头这一行而不是另起一段：1440 上另起一段正好把正文顶出
                可视区 48px，最后一行要滚动才看得见。
              */}
              {saleLeads.flat.length > 0 && (
                <span data-testid="trade-leads-flat" className="text-gold-600">
                  {saleLeads.flat.join(' · ')}运出去不赚，就地出手也行
                </span>
              )}
            </p>
            <ul className="mt-1.5 divide-y divide-gold-700/15 rounded-sm border border-gold-700/25 bg-black/15">
              {saleLeads.leads.map(l => (
                <li
                  key={l.goodId}
                  data-testid={`sale-lead-${l.goodId}`}
                  data-port-id={l.bestPortId}
                  data-gain={l.gainPerUnit}
                  data-per-day={Math.round(l.perDay)}
                  data-days={l.days}
                  className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-3 py-1 t-body font-serif"
                >
                  <span className="w-[4.2rem] shrink-0 text-gold-200">{l.goodName}</span>
                  <span className="tabular-nums text-gold-500">
                    本港 {l.here}
                    <span aria-hidden="true" className="mx-1 text-gold-600">→</span>
                  </span>
                  <span className="min-w-0 truncate text-gold-300">
                    {l.bestPortName}
                    <span className="ml-1 tabular-nums text-gold-200">{l.best}</span>
                  </span>
                  <span className="ml-auto shrink-0 tabular-nums text-gold-300">每件 +{l.gainPerUnit}</span>
                  <span className="shrink-0 tabular-nums text-safe-400">每天 +{Math.round(l.perDay)}</span>
                  <span className="shrink-0 tabular-nums text-gold-600">约 {l.days} 天</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/*
          【空舱的卖页】原来只有一句「货舱空空如也 —— 先回到「购买」进一批货」，
          1440 底下空出 459px。这张表把"空舱"这件事接下去：这一港肯收什么、
          从哪座港买最便宜、拉回来每件能多拿多少。
          收价走 selectSellPrice 且带起运港（hint），与真拉一趟的结算同口径。
        */}
        {importLeads.length > 0 && (
          <div className="mt-3" data-testid="trade-imports">
            <p className="flex flex-wrap items-baseline gap-x-2.5 t-caption font-serif text-gold-600">
              <span className="text-gold-500 tracking-[0.1em]">这一港缺什么</span>
              <span>本地肯收的货，全图哪儿买最便宜（按此刻行情）</span>
              <span className="text-gold-600">行序按「每天 +」排</span>
            </p>
            <ul className="mt-1.5 divide-y divide-gold-700/15 rounded-sm border border-gold-700/25 bg-black/15">
              {importLeads.map(l => (
                <li
                  key={l.goodId}
                  data-testid={`import-lead-${l.goodId}`}
                  data-port-id={l.fromPortId}
                  data-gain={l.gainPerUnit}
                  data-per-day={Math.round(l.perDay)}
                  data-days={l.days}
                  className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-3 py-1 t-body font-serif"
                >
                  <span className="w-[4.2rem] shrink-0 text-gold-200">{l.goodName}</span>
                  <span className="min-w-0 truncate text-gold-300">
                    去 {l.fromPortName}
                    <span className="ml-1 tabular-nums text-gold-500">{l.from}</span>
                    <span aria-hidden="true" className="mx-1 text-gold-600">→</span>
                  </span>
                  <span className="tabular-nums text-gold-300">本港收 {l.here}</span>
                  <span className="ml-auto shrink-0 tabular-nums text-gold-300">每件 +{l.gainPerUnit}</span>
                  <span className="shrink-0 tabular-nums text-safe-400">每天 +{Math.round(l.perDay)}</span>
                  <span className="shrink-0 tabular-nums text-gold-600">约 {l.days} 天</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </FullScreenPanel>
  )
}
