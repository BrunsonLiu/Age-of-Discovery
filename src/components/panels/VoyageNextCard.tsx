import { Anchor, ChevronRight, MapPin } from 'lucide-react'
import { useMapStore } from '@/store/useMapStore'
import { voyageMilestones } from '@/data/voyageMilestones'
import { ports } from '@/data/ports'
import { useVoyageNext } from '@/hooks/useVoyageNext'

/**
 * 航路卡：回答"我下一步该往哪开"。
 *
 * 【为什么这一张卡比多加十个按钮有用】
 * 玩家原有的目标全是数量型（金币、发现数、交易数），界面从来不告诉他
 * "横渡大西洋是有意义的"。于是整局的实际行为是在最近两港之间倒货——
 * 不是因为那样最好玩，是因为只有那件事被界面确认过。
 *
 * 这张卡把"往哪走"变成一条可执行的信息：目标名、一个具体港口、还有多少海里。
 *
 * 【为什么点一下是"地图移过去"而不是"直接出航"】
 * 出航是不可逆的高代价动作（粮、水、耐久、可能全损），不该由一个
 * 展示信息的卡片来触发。这里只把视图移到那个港口——玩家看到位置、
 * 顺手在舰队面板里点两下出发。预览与实际动作分离。
 *
 * 【2026-12-07：原来这一按**看不见任何反应**】这张卡活在航海志的整屏浮层里
 * （右栏），只 `setCenter` 的话地图在浮层后面悄悄滑过去，玩家眼前还是那一页册子。
 * 实测（1440，塞维利亚开局）：点击前后 `center` 从 [34,-9] 变成 [5.09,-1.36]
 * （正是埃尔米纳），`recordsOpen` 仍是 true —— 也就是这枚按钮长得像动作、
 * 按下去什么都没有，正是港口那五块铜牌踩过的同一个坑。
 * 现在 `setCenter` 之后顺手把册子合上：先定位、再让人**看见**它定位了。
 * 只合册子、不开港口面板 —— 玩家要看的是"它在哪"，不是"这座港有什么"。
 */
export default function VoyageNextCard() {
  const setCenter = useMapStore(s => s.setCenter)
  const closeRecords = useMapStore(s => s.closeRecords)
  // 目标港、海里数、天数都从单一来源取（主屏常驻条用的是同一个 hook）
  const { target, suggest, days, doneCount } = useVoyageNext()

  if (!target) {
    // 全部走完：给一句结束语，而不是留一张空卡
    return (
      <div data-testid="voyage-next-card" className="rounded-sm border border-gold-700/30 bg-black/20 p-3.5">
        <div className="flex items-center gap-1.5 text-gold-200 font-serif t-body">
          <Anchor size={13} aria-hidden="true" />
          航路走完了
        </div>
        <p className="text-gold-400 t-caption font-serif mt-1 leading-relaxed">
          {voyageMilestones.length} 段航路都写进了你的日志——从直布罗陀到澳门，这条线上的每个港口都见过你的帆。
        </p>
      </div>
    )
  }

  // 天数口径（船速×风向×方针×天候×24）见 useVoyageNext，这里只负责展示。
  return (
    <div data-testid="voyage-next-card" className="rounded-sm border border-gold-700/30 bg-black/20 p-3.5">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 t-body font-serif text-gold-200">
          <Anchor size={13} aria-hidden="true" />
          航路 · {target.title}
        </span>
        <span className="text-gold-500 text-xs font-serif">
          第 {Math.min(doneCount + 1, voyageMilestones.length)}/{voyageMilestones.length} 段
        </span>
      </div>
      <p className="text-gold-400 t-caption font-serif mt-1 leading-relaxed">
        {target.why}
      </p>
      {suggest && (
        <button
          type="button"
          onClick={() => {
            const p = ports.find(x => x.id === suggest.id)
            if (!p) return
            setCenter([p.latitude, p.longitude])
            /*
             * 册子是整屏浮层：不合上，地图像在幕后滑动，玩家看不到定位结果。
             * 顺序不能反 —— 先 setCenter 再关，关掉的那一帧移动已经在进行中。
             */
            closeRecords()
          }}
          className="mt-2 w-full flex flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-sm border border-gold-700/25 bg-gold-700/12 px-2 py-1.5 press text-left hover:bg-gold-700/25 transition-colors"
          title="在地图上定位这个港口"
        >
          {/*
            320：这一行只有 ~232px，右侧「2917 海里 · 约 12 天 ▸」占掉 140，
            港名只剩 95px —— 「下一站：埃尔米纳」被截成「下一站：埃尔…」。
            窄屏让港名独占一行，里程换到第二行右对齐；360 以上仍是一行。
          */}
          <span className="flex min-w-0 basis-full items-center gap-1 text-gold-100 font-serif t-body min-[360px]:basis-auto">
            <MapPin size={12} aria-hidden="true" className="shrink-0" />
            <span className="truncate">下一站：{suggest.nameCn}</span>
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-1 text-gold-400 font-serif t-caption">
            {/* 里程为空 = 航线几何还没就绪（见 useVoyageNext）：宁可空着也不给错的 */}
            {suggest.distanceNm == null
              ? ''
              : suggest.distanceNm > 0
                ? `${suggest.distanceNm} 海里${days ? ` · 约 ${days} 天` : ''}`
                : '就在本港'}
            <ChevronRight size={12} aria-hidden="true" />
          </span>
        </button>
      )}
      <div className="mt-1 text-xs font-serif text-gold-500">
        完成奖励 +{target.reward.gold} 金 · +{target.reward.fame} 声望
      </div>
    </div>
  )
}
