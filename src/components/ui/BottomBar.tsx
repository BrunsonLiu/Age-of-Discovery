import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { Anchor, Navigation, Coins, RotateCcw, Pause, Sailboat, Shield, Package, Skull, SlidersHorizontal, X } from 'lucide-react'
import { useGameStore } from '@/store/useGameStore'
import { useMapStore } from '@/store/useMapStore'
import { ports } from '@/data/ports'
import { STANCES } from '@/utils/segment'
import { daysToDestination } from '@/utils/voyage'
import { shipSprite } from '@/data/shipSprites'
import ResourceCluster from '@/components/ui/ResourceCluster'
import SoundToggle from '@/components/ui/SoundToggle'
import QualityToggle from '@/components/ui/QualityToggle'
import ShipCard from '@/components/ui/ShipCard'
import { durabilityColor, loadColor } from '@/utils/shipVitals'
import { useShortViewport, useWideViewport } from '@/hooks/useIsMobile'

/**
 * 底栏里的一枚紧凑船况：图标 + 百分比 + 4px 宽的小条。
 *
 * 条只是形状提示，**精确值在 title 里**——屏幕小到只能放条的时候，
 * 玩家仍然悬停可读「耐久 62/100」。这与"显示的数字必须等于实际"不冲突：
 * 数字是真的，只是默认折叠进了 tooltip。
 */
function ShipVital({ icon, pct, color, title }: {
  icon: React.ReactNode
  pct: number
  color: string
  title: string
}) {
  const pctText = Math.round(pct * 100)
  return (
    <span className="flex items-center gap-1 shrink-0 cursor-help" title={title}>
      <span style={{ color }} className="flex shrink-0">{icon}</span>
      <span className="font-mono text-xs leading-none tabular-nums" style={{ color }}>
        {pctText}%
      </span>
      <span className="relative h-1.5 w-6 rounded-full bg-black/45 overflow-hidden">
        <span
          className="absolute inset-y-0 left-0 rounded-full transition-all duration-300"
          style={{ width: `${pctText}%`, background: color }}
        />
      </span>
    </span>
  )
}

export default function BottomBar({ compact = false }: { compact?: boolean }) {
  /*
   * 【手机两档也要写 --bar-h】原来 `barRef` 只挂在桌面那一条上，
   * 手机上 `--bar-h` 一直是空的（靠各处 `var(--bar-h, 58px)` 的兜底值 58 撑场面），
   * 而手机这条实测 119（竖屏）/ 53（横屏）—— 岸上滚动区、贴底浮卡都在用一个
   * 比真实值小的数。三个分支现在都挂同一个 ref：谁在渲染谁写。
  /*
   * 【底栏会折成两行，上面那些浮卡还按 52px 算】
   * 这条梁是 `flex-wrap`（<1360 允许换行）。实测 1024/1100 宽下它高 **98px**，
   * 而掮客卡与航行控件都写死 `bottom-16`（64px）—— 卡片的「买进并起航」
   * 正好被梁盖住（1024×768 中心点命中的是 DIV.wood-beam--foot）。
   * 把实测高度写成 CSS 变量，浮卡改成 `calc(var(--bar-h) + 8px)`：
   * 梁是 58 就抬 66、是 98 就抬 106，谁折行都自动跟着走。
   */
  /*
   * 【第 25 轮：不再在挂载时同步读一次高度】
   * 原来这里在 `useLayoutEffect` 里先 `apply()` 一次（`getBoundingClientRect`）。
   * 挂载那一刻整棵应用刚插进 DOM、样式还没算过，这一读就是**强制同步布局**：
   * 冷启动 CDP Profiler（剖析版 1440×900）里 `apply` 自耗时 46ms，占了首屏
   * 第一个长任务（128–210ms）的一半 —— 此时 React 还没提交完，地图、开场卡
   * 全被它挡在后面。
   * ResizeObserver 在**浏览器自己完成布局之后、绘制之前**一定会回调一次（observe
   * 的初始通知），读数同样真实、却不替浏览器提前触发那次布局。
   * 在这一帧绘制前 `--bar-h` 就会写好；各处 `var(--bar-h, 58px)` 的兜底值
   * 只在这之前的一瞬生效，不会闪。
   */
  const barRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = barRef.current
    if (!el) return
    const apply = () => {
      document.documentElement.style.setProperty('--bar-h', `${Math.round(el.getBoundingClientRect().height)}px`)
    }
    const ro = new ResizeObserver(apply)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // 船只详情浮层。常驻只留船图和船名，细节点开才出现（见 ShipCard 注释）
  const [showShipCard, setShowShipCard] = useState(false)
  // 手机紧凑栏：图层、声音、重开收进工具抽屉，常用读数与速度仍一眼可见。
  const [showUtilities, setShowUtilities] = useState(false)
  // 横屏高度紧张：宽而矮时把三行仪表压成一行，别让底栏吃掉半个屏幕。
  const shortViewport = useShortViewport()
  const wideViewport = useWideViewport()
  const landscape = compact && shortViewport && wideViewport

  // Esc 收起：浮层盖住底栏上方一块地图，键盘玩家得有个退路
  useEffect(() => {
    if (!showShipCard && !showUtilities) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setShowShipCard(false)
      setShowUtilities(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showShipCard, showUtilities])
  const fleet = useGameStore((s) => s.fleet)
  const currentRoute = useGameStore((s) => s.currentRoute)
  /*
   * 航线进度只按**整数百分比**订阅：航行中 store 里的 routeProgress 每帧都在变，
   * 整条底栏（桌面 + 手机两套 DOM）原本每帧重渲染一次。显示本来就是取整百分比，
   * 剩余天数用同一份整数百分比换算——与资源条、舰队面板同口径。
   */
  const progressPct = useGameStore((s) => Math.round(s.routeProgress * 100))
  const waypoint = useGameStore((s) => s.waypoint)
  const simSpeed = useGameStore((s) => s.simSpeed)
  const setSimSpeed = useGameStore((s) => s.setSimSpeed)
  const stance = useGameStore((s) => s.stance)
  const segmentIndex = useGameStore((s) => s.segmentIndex)
  const segmentCount = useGameStore((s) => s.segmentCount)
  const officers = useGameStore((s) => s.officers)
  const weather = useGameStore((s) => s.weather)
  const advanceDay = useGameStore((s) => s.advanceDay)
  const resetGame = useGameStore((s) => s.resetGame)
  const showWindOverlay = useMapStore((s) => s.showWindOverlay)
  const showCurrentOverlay = useMapStore((s) => s.showCurrentOverlay)
  const showPirateZones = useMapStore((s) => s.showPirateZones)
  const showVoyageRings = useMapStore((s) => s.showVoyageRings)
  const toggleWindOverlay = useMapStore((s) => s.toggleWindOverlay)
  const toggleCurrentOverlay = useMapStore((s) => s.toggleCurrentOverlay)
  const togglePirateZones = useMapStore((s) => s.togglePirateZones)
  const toggleVoyageRings = useMapStore((s) => s.toggleVoyageRings)

  const flagship = fleet.ships.find(sh => sh.id === fleet.flagshipId) ?? fleet.ships[0]
  /*
   * 常驻船况（耐久 / 载重）。
   *
   * 参考图底部那张船卡是常驻的，但那是 1080p 宽屏、底栏独占一整条。
   * 我们底栏已经塞了船名、港口、速度、天数、四种资源、七个图层开关，
   * 所以只取船卡里**两个会直接影响下一步动作**的数：
   *   · 耐久 —— 低了要修船（决定能不能继续远航）
   *   · 载重 —— 满了就买不了货（决定这一趟还能不能做买卖）
   * 并且只在 1280px 以上常驻（xl:），1024 下底栏已折两行，再塞会挤。
   *
   * 算法与 ShipCard 同源：载重按 usedCapacity 求和算，不是把 cargo 数量相加
   * —— 两种算法在货物有重量差异时会分叉，屏幕上就会和船卡对不上。
   */
  const durPct = flagship && flagship.maxDurability > 0
    ? flagship.durability / flagship.maxDurability
    : 0
  const durColor = durabilityColor(durPct)
  const loadUsed = fleet.ships.reduce((sum, sh) => sum + sh.usedCapacity, 0)
  const loadTotal = fleet.ships.reduce((sum, sh) => sum + sh.capacity, 0)
  const loadPct = loadTotal > 0 ? Math.min(1, loadUsed / loadTotal) : 0
  // 满载是硬约束：没有空舱就买不进任何货，所以 ≥95% 提前变红提示
  const loadTone = loadColor(loadPct)
  const currentPort = fleet.currentPortId ? ports.find(p => p.id === fleet.currentPortId) : null
  const destPort = currentRoute?.toPortId ? ports.find(p => p.id === currentRoute.toPortId) : null
  const destName = destPort?.nameCn ?? waypoint?.name ?? '未知海域'

  // 剩余天数口径见 utils/voyage.daysToDestination——与资源条的「还能撑几天」
  // 共用同一套换算，避免两处各算一套后数字互相矛盾。
  // 之前这里额外除以航速档位倍率，而天数推进时又没除——数字在骗人。
  const daysLeft = currentRoute
    ? daysToDestination({
        routeDistanceNm: currentRoute.distance,
        progress: progressPct / 100,
        fleet,
        officers,
        windFavor: currentRoute.windFavor,
        phenomenonFactor: currentRoute.phenomenonFactor,
        stance,
        weather,
      })
    : 0
  const stanceProfile = STANCES[stance]

  /*
   * 【四档速度必须能读出是四档】
   * 原来 3x 与 8x 都用同一个 `FastForward` 图标 —— 两个一模一样的「»」
   * 挨在一起，含义不同。玩家要判断"我现在是几倍速"只能靠数位置，
   * 而这一栏恰恰是全局唯一的倍速控件。
   * 现在四档一律写字（⏸ / 1x / 3x / 8x）：多占 4px，换来"看一眼就知道"。
   */
  const speedOptions = [
    { value: 0, label: '⏸', icon: <Pause size={12} /> },
    { value: 1, label: '1x', icon: null },
    { value: 3, label: '3x', icon: null },
    { value: 8, label: '8x', icon: null },
  ]

  // 桌面与手机共用同一套控件，避免两边行为漂移。
  const speedControl = (
    <div
      className="flex items-center rounded-sm overflow-hidden border border-gold-700/25"
      style={{
        background: 'rgba(0,0,0,0.26)',
        boxShadow: 'inset 0 1px 3px rgba(0,0,0,0.6), inset 0 -1px 0 rgba(255,238,186,0.055)',
      }}
    >
      {speedOptions.map(opt => (
        <button
          key={opt.value}
          onClick={() => setSimSpeed(opt.value)}
          className={`min-w-[32px] min-h-[32px] px-2 py-2 text-[13px] font-serif tabular-nums press transition-all ${
            simSpeed === opt.value
              ? 'bg-gold-700/50 text-gold-200'
              : 'text-gold-500 hover:text-gold-300 hover:bg-gold-700/25'
          }`}
          title={opt.value === 0 ? '暂停' : `${opt.label}速度`}
          aria-label={opt.value === 0 ? '暂停' : `${opt.label}速度`}
          aria-pressed={simSpeed === opt.value}
        >
          {opt.icon || opt.label}
        </button>
      ))}
    </div>
  )

  const dayControl = (
    <button
      onClick={advanceDay}
      className="min-h-[32px] px-2.5 py-2 text-[13px] font-serif text-gold-500 hover:text-gold-300
        rounded-sm border border-gold-700/25 press transition-all"
      style={{
        background: 'rgba(0,0,0,0.26)',
        boxShadow: 'inset 0 1px 3px rgba(0,0,0,0.6), inset 0 -1px 0 rgba(255,238,186,0.055)',
      }}
      title="跳过一天"
      aria-label="跳过一天"
    >
      +1天
    </button>
  )

  const utilityButtons = (
    <>
      <button
        onClick={toggleWindOverlay}
        className={`p-2 min-w-[32px] min-h-[32px] flex items-center justify-center rounded press transition-all ${
          showWindOverlay ? 'bg-gold-700/40 text-gold-200' : 'text-gold-400 hover:text-gold-200'
        }`}
        title="风向"
        aria-label="风向"
        aria-pressed={showWindOverlay}
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M9.59 4.59A2 2 0 1 1 11 8H2m10.59 11.41A2 2 0 1 0 14 16H2m15.73-8.27A2.5 2.5 0 1 1 19.5 12H2"/></svg>
      </button>
      <button
        onClick={toggleCurrentOverlay}
        className={`p-2 min-w-[32px] min-h-[32px] flex items-center justify-center rounded press transition-all ${
          showCurrentOverlay ? 'bg-gold-700/40 text-gold-200' : 'text-gold-400 hover:text-gold-200'
        }`}
        title="洋流"
        aria-label="洋流"
        aria-pressed={showCurrentOverlay}
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M2 12c1.5-2 3.5-2 5 0s3.5 2 5 0 3.5-2 5 0 3.5 2 5 0M2 18c1.5-2 3.5-2 5 0s3.5 2 5 0 3.5-2 5 0 3.5-2 5 0M2 6c1.5-2 3.5-2 5 0s3.5 2 5 0 3.5-2 5 0 3.5-2 5 0"/></svg>
      </button>
      <button
        onClick={togglePirateZones}
        className={`p-2 min-w-[32px] min-h-[32px] flex items-center justify-center rounded press transition-all ${
          showPirateZones ? 'bg-danger-700/40 text-danger-200' : 'text-gold-400 hover:text-gold-200'
        }`}
        title="海盗区域"
        aria-label="海盗区域"
        aria-pressed={showPirateZones}
      >
        <Skull size={15} aria-hidden="true" />
      </button>
      <button
        onClick={toggleVoyageRings}
        className={`p-2 min-w-[32px] min-h-[32px] flex items-center justify-center rounded press transition-all ${
          showVoyageRings ? 'bg-gold-700/40 text-gold-200' : 'text-gold-400 hover:text-gold-200'
        }`}
        title="航程圈（几天能到多远；天数随缩放变）"
        aria-label="航程圈"
        aria-pressed={showVoyageRings}
        data-testid="toggle-voyage-rings"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <circle cx="12" cy="12" r="7.5" strokeDasharray="3 3" />
          <circle cx="12" cy="12" r="10.5" strokeDasharray="2 4" opacity="0.6" />
        </svg>
      </button>
      <div className="hidden md:block w-px h-4 bg-gold-600/45" />
      <SoundToggle popoverPlacement="top" />
      <div className="hidden md:block w-px h-4 bg-gold-600/45" />
      <QualityToggle />
      <button
        onClick={resetGame}
        className="p-2 min-w-[32px] min-h-[32px] inline-flex items-center justify-center rounded text-gold-400 hover:text-gold-200 hover:bg-gold-700/30 press transition-all"
        title="重新开始"
        aria-label="重新开始"
      >
        <RotateCcw size={15} aria-hidden="true" />
      </button>
    </>
  )

  const utilitiesDrawer = showUtilities ? (
    <div
      data-testid="mobile-utilities"
      className="absolute bottom-full left-0 right-0 z-30 mb-1 rounded-t-lg border border-gold-700/40 bg-[#1b1409]/98 px-3 py-2 shadow-[0_-8px_24px_rgba(0,0,0,0.55)]"
    >
      <div className="flex items-center justify-between">
        <span className="font-serif text-[13px] text-gold-300">航行工具</span>
        <button
          type="button"
          onClick={() => setShowUtilities(false)}
          className="grid h-8 w-8 place-items-center rounded text-gold-500 hover:bg-gold-700/25 hover:text-gold-200"
          aria-label="收起航行工具"
        >
          <X size={15} aria-hidden="true" />
        </button>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-1">
        {utilityButtons}
      </div>
    </div>
  ) : null

  const shipCardOverlay = showShipCard ? (
    <div className="absolute bottom-full left-2 z-20 mb-1.5">
      <ShipCard onClose={() => setShowShipCard(false)} />
    </div>
  ) : null

  if (compact && landscape) {
    return (
      <div
        ref={barRef}
        data-testid="mobile-bottom-bar"
        data-layout="landscape"
        data-tut="bottombar"
        className="wood-beam--foot relative flex items-center gap-1.5 px-2 py-1"
        style={{
          borderTop: '2px solid rgba(150, 117, 47, 0.65)',
          boxShadow: 'inset 0 -1px 0 rgba(255, 238, 186, 0.16), 0 -2px 10px rgba(0, 0, 0, 0.55)',
        }}
      >
        {flagship && (
          <button
            type="button"
            onClick={() => { setShowShipCard(v => !v); setShowUtilities(false) }}
            className="shrink-0 grid h-8 w-8 place-items-center rounded px-0.5 press transition-colors hover:bg-gold-700/20"
            title={`${flagship.name} · 点击查看船只详情`}
            aria-label={`查看 ${flagship.name} 的详情`}
            aria-expanded={showShipCard}
            data-testid="ship-card-toggle"
          >
            <img
              src={shipSprite(flagship.type)}
              alt=""
              aria-hidden="true"
              draggable={false}
              className="h-7 w-auto object-contain drop-shadow-[0_1px_3px_rgba(0,0,0,0.6)] select-none"
              onError={e => { (e.currentTarget as HTMLImageElement).style.display = 'none' }}
            />
          </button>
        )}
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {fleet.isSailing ? (
            <>
              <Navigation size={13} className="text-ocean-300 shrink-0" aria-hidden="true" />
              <span className="truncate font-serif text-[13px] text-ocean-200">→ {destName}</span>
              <span className="shrink-0 font-mono text-[12px] tabular-nums text-gold-400">{progressPct}%</span>
              <span className="shrink-0 font-serif text-[12px] tabular-nums text-gold-500">约{daysLeft}天</span>
            </>
          ) : currentPort ? (
            <>
              <Anchor size={13} className="text-gold-400 shrink-0" aria-hidden="true" />
              <span className="truncate font-serif text-[13px] text-gold-300">{currentPort.nameCn}</span>
            </>
          ) : (
            <>
              <Navigation size={13} className="text-gold-400 shrink-0" aria-hidden="true" />
              <span className="truncate font-serif text-[13px] text-gold-300">点击地图设定航向</span>
            </>
          )}
        </div>
        <ResourceCluster />
        <div className="flex shrink-0 items-center gap-1.5 font-serif text-[12px] tabular-nums">
          <span className="text-gold-500">第{fleet.day}天</span>
          <span className="flex items-center gap-0.5 text-gold-300" title="金币">
            <Coins size={12} className="text-gold-500" aria-hidden="true" />
            <span className="font-mono">{fleet.gold}</span>
          </span>
        </div>
        {fleet.isSailing && (
          <span className="hidden min-[760px]:inline shrink-0 rounded-sm border border-gold-700/25 bg-black/20 px-1.5 py-1 font-serif text-[12px] text-gold-400">
            {stanceProfile.name}
          </span>
        )}
        {speedControl}
        {dayControl}
        <button
          type="button"
          onClick={() => { setShowUtilities(v => !v); setShowShipCard(false) }}
          className="grid h-8 w-8 place-items-center rounded border border-gold-700/25 bg-black/20 text-gold-400 hover:text-gold-200 press transition-colors"
          title="航行工具"
          aria-label="航行工具"
          aria-expanded={showUtilities}
          data-testid="mobile-utilities-toggle"
        >
          <SlidersHorizontal size={15} aria-hidden="true" />
        </button>
        {utilitiesDrawer}
        {shipCardOverlay}
      </div>
    )
  }

  if (compact) {
    return (
      <div
        ref={barRef}
        data-testid="mobile-bottom-bar"
        data-layout="portrait"
        data-tut="bottombar"
        className="wood-beam--foot relative px-2 py-1"
        style={{
          borderTop: '2px solid rgba(150, 117, 47, 0.65)',
          boxShadow: 'inset 0 -1px 0 rgba(255, 238, 186, 0.16), 0 -2px 10px rgba(0, 0, 0, 0.55)',
        }}
      >
        {/* 第一行：我在哪、这一趟走到哪儿 */}
        <div className="flex items-center gap-2">
          {flagship && (
            <button
              type="button"
              onClick={() => setShowShipCard(v => !v)}
              className="shrink-0 grid h-8 w-8 place-items-center rounded px-0.5 press transition-colors hover:bg-gold-700/20"
              title={`${flagship.name} · 点击查看船只详情`}
              aria-label={`查看 ${flagship.name} 的详情`}
              aria-expanded={showShipCard}
              data-testid="ship-card-toggle"
            >
              <img
                src={shipSprite(flagship.type)}
                alt=""
                aria-hidden="true"
                draggable={false}
                className="h-7 w-auto object-contain drop-shadow-[0_1px_3px_rgba(0,0,0,0.6)] select-none"
                onError={e => { (e.currentTarget as HTMLImageElement).style.display = 'none' }}
              />
            </button>
          )}
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            {fleet.isSailing ? (
              <>
                <Navigation size={13} className="text-ocean-300 shrink-0" aria-hidden="true" />
                <span className="truncate font-serif text-[13px] text-ocean-200">→ {destName}</span>
                <span className="shrink-0 font-mono text-[12px] tabular-nums text-gold-400">{progressPct}%</span>
                <span className="shrink-0 font-serif text-[12px] tabular-nums text-gold-500">约{daysLeft}天</span>
              </>
            ) : currentPort ? (
              <>
                <Anchor size={13} className="text-gold-400 shrink-0" aria-hidden="true" />
                <span className="truncate font-serif text-[13px] text-gold-300">{currentPort.nameCn}</span>
                <span className="shrink-0 font-serif text-[12px] text-gold-500">点地图出航</span>
              </>
            ) : (
              <>
                <Navigation size={13} className="text-gold-400 shrink-0" aria-hidden="true" />
                <span className="truncate font-serif text-[13px] text-gold-300">点击地图设定航向</span>
              </>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5 font-serif text-[12px] tabular-nums">
            <span className="text-gold-500">第{fleet.day}天</span>
            <span className="flex items-center gap-0.5 text-gold-300" title="金币">
              <Coins size={12} className="text-gold-500" aria-hidden="true" />
              <span className="font-mono">{fleet.gold}</span>
            </span>
          </div>
        </div>

        {/* 第二行：三条生死读数，永远不折行、不进抽屉 */}
        <div className="mt-1 flex items-center justify-between gap-2">
          <ResourceCluster />
        </div>

        {/*
          * 【方针签从第二行挪到第三行】320 实测（航行中、粮水都不够）：
          * 第二行是「粮 60 差5天 · 水 40 差22天 · 士气 60」—— ResourceCluster
          * 自己就占满 284px，右边那枚「按部就班」被挤到 x=299~361，**41px 在屏幕外**，
          * 露出一条金边。补给越紧张行越宽，而这个状态恰恰最需要看见当前方针。
          *
          * 第三行是「1x·3x·8x ｜ +1天 ｜ 工具」，左侧 96px、右侧 85px，
          * 中间还有 90px 空档：把方针紧挨着倍速档放在左边（两者都是"这一趟跑多快"），
          * 320 实测落在 150~212，行的两端（速度左缘、工具右缘）一个像素都没动。
          */}
        {/* 第三行：速度与方针、跳日、工具抽屉 */}
        <div className="mt-1 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {speedControl}
            {fleet.isSailing && (
              <span
                title={`当前方针：${stanceProfile.name}——${stanceProfile.hint}`}
                className="shrink-0 rounded-sm border border-gold-700/25 bg-black/20 px-1.5 py-1 font-serif text-[12px] text-gold-400"
              >
                {stanceProfile.name}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {dayControl}
            <button
              type="button"
              onClick={() => { setShowUtilities(v => !v); setShowShipCard(false) }}
              className="grid h-8 w-8 place-items-center rounded border border-gold-700/25 bg-black/20 text-gold-400 hover:text-gold-200 press transition-colors"
              title="航行工具"
              aria-label="航行工具"
              aria-expanded={showUtilities}
              data-testid="mobile-utilities-toggle"
            >
              <SlidersHorizontal size={15} aria-hidden="true" />
            </button>
          </div>
        </div>

        {utilitiesDrawer}
        {shipCardOverlay}
      </div>
    )
  }

  return (
    /*
      桌面：一条横栏（状态 | 速度/方针 | 天数/资源/图层）。
      移动：同一个 DOM，靠 flex-wrap 自动折成三行：
        行1 状态 / 行2 速度与方针 / 行3 天数、资源、图层
      为什么用折行而不是另写一套移动端 DOM：
      折行后每一行的内容与桌面**完全同源**，不会出现"移动端少了某个按钮"
      这种只有实测才能发现的差异。
    */
    <div
      data-tut="bottombar"
      /*
        【航行中这一条会超宽 13px（实测 scrollW 1453 / barW 1440）】
        停泊时只有"船名 · 点击地图设定航向"，一到航行就多出目的港、进度条、
        剩余天数与方针 chip。块与块之间的 12px 与左右 12px 内边距是这里唯一
        还能让的宽度：收到 8px 后总宽降 20px，四种状态（停泊/航行/事件/岸上）
        都不会再把内容挤到柱子外。justify-between 会在有余量时把间距补回去，
        所以宽屏观感不变。 */
      ref={barRef}
      /*
       * 【1360 那条 flex-nowrap 会把右侧控件切掉】实测（第 61 天、航行中、补给紧张）：
       * 这一条的自然宽度是 **1410px**，而 nowrap 从 1360 就生效 —— 1360~1409 这段
       * 右端最后一个控件（音量/重开）被窗口边缘切掉一半，`bar.scrollWidth 1410 > clientWidth`。
       * 数字更大时更糟：金币 999999 + 第 999 天的状态在 **1680** 宽下仍然溢出 10px。
       *
       * 「元素越界」类的巡检抓不到它：祖先有 overflow:hidden，documentElement.scrollWidth
       * 不增长，只有底栏自己知道自己被切了。
       *
       * 修法不是把阈值往上挪（那是猜一个数），而是**交给 flex-wrap 自己决定**：
       * 装得下就是一行（1440 现状不变），装不下就折成两行（98px）——
       * 折行比切掉半边控件好。`--bar-h` 会跟着实测高度走，贴底浮层自动上移。
       */
      className="wood-beam--foot relative px-2 py-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 md:py-2"
      style={{
        /* 与顶栏同一根梁的"下半截"：渐变方向反转（贴屏幕底边的一侧更亮），
           这样上下两条边读起来是同一个材质的两个端面，而不是两条独立的黑条。
           木纹与渐变都在 .wood-beam--foot 里，与顶栏共用一份定义。 */
        borderTop: '2px solid rgba(150, 117, 47, 0.65)',
        boxShadow: 'inset 0 -1px 0 rgba(255, 238, 186, 0.16), 0 -2px 10px rgba(0, 0, 0, 0.55)',
      }}
    >

      <div className="flex items-center gap-2 text-gold-300 min-w-0 basis-full md:basis-auto md:flex-none order-1">
        {/* 旗舰缩略图：底栏原先只有文字，看不出"我开的是什么船"。
            参考图底部那张船卡的第一眼就是船本身，这里先用最小的代价补上存在感。
            画在文字左边、跟着状态块一起走，移动端折行时也不会孤立。 */}
        {flagship && (
          <button
            type="button"
            onClick={() => setShowShipCard(v => !v)}
            className={`shrink-0 flex items-center gap-1 rounded px-0.5 py-1.5 press transition-colors ${
              showShipCard ? 'bg-gold-700/35' : 'hover:bg-gold-700/20'
            }`}
            title={`${flagship.name} · 点击查看船只详情`}
            aria-label={`查看 ${flagship.name} 的详情`}
            aria-expanded={showShipCard}
            data-testid="ship-card-toggle"
          >
            <img
              src={shipSprite(flagship.type)}
              alt=""
              aria-hidden="true"
              draggable={false}
              className="h-7 w-auto object-contain drop-shadow-[0_1px_3px_rgba(0,0,0,0.6)] select-none"
              onError={e => { (e.currentTarget as HTMLImageElement).style.display = 'none' }}
            />
            <span className="hidden sm:inline font-serif text-xs text-gold-400 whitespace-nowrap">
              {flagship.name}
            </span>
          </button>
        )}
        {/*
          两个圆点（耐久 / 载重）在 1440 下只是两个没有标签的百分比，
          贴着旗舰名右边，玩家读不出它们是什么 —— 而同一个数字在舰队面板
          里是有名字的。降到 2xl（1536+）才显示：宽屏有地方就多给一点，
          普通桌面不拿两个看不懂的圆点占位置。
        */}
        {flagship && (
            <span className="hidden 2xl:flex items-center gap-2.5 shrink-0">
            <ShipVital
              color={durColor}
              pct={durPct}
              title={`船体耐久 ${flagship.durability}/${flagship.maxDurability}（${Math.round(durPct * 100)}%）`}
              icon={<Shield size={13} aria-hidden="true" />}
            />
            <ShipVital
              color={loadTone}
              pct={loadPct}
              title={`载重 ${loadUsed}/${loadTotal}（${Math.round(loadPct * 100)}%）`}
              icon={<Package size={13} aria-hidden="true" />}
            />
          </span>
        )}
        {fleet.isSailing ? (
          <div className="flex items-center gap-2 min-w-0">
            <Navigation size={14} className="text-ocean-300 shrink-0 animate-pulse" />
            <span className="font-serif text-sm text-ocean-200 truncate">
              → {destName}
            </span>
            <span className="text-[13px] text-gold-400 shrink-0 tabular-nums">
              {progressPct}%
            </span>
            <div className="w-12 h-1.5 bg-black/45 rounded-full overflow-hidden shrink-0 hidden sm:block">
              <div
                className="h-full bg-ocean-300 rounded-full transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <span className="text-[13px] text-gold-500 shrink-0 tabular-nums">
              约{daysLeft}天
            </span>
            {/* 航段指示：第几段 / 共几段——玩家随时知道"下次抉择还有多远" */}
            {segmentCount > 0 && (
              <span
                className="text-xs font-serif text-gold-600 shrink-0 tabular-nums"
                title={`航段 ${segmentIndex + 1} / ${segmentCount}`}
              >
                段{segmentIndex + 1}/{segmentCount}
              </span>
            )}
          </div>
        ) : currentPort ? (
          <div className="flex items-center gap-1.5">
            <Anchor size={14} className="text-gold-400 shrink-0" />
            <span className="font-serif text-sm text-gold-300">{currentPort.nameCn}</span>
            <span className="text-xs text-gold-500 hidden sm:inline">· 点击地图出航</span>
          </div>
        ) : (
          <div className="flex items-center gap-1.5">
            <Navigation size={14} className="text-gold-400 shrink-0" />
            <span className="font-serif text-sm text-gold-300">点击地图设定航向</span>
          </div>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0 order-2">
        {/* 航段方针：唯一的速度/风险旋钮。
            它在航段开始时选定（见 SegmentDecision），此处只读展示——
            展示「现在正以什么姿态航行」比展示一堆可点的按钮更有用。 */}
        {/*
          【木梁上不许出现第二套材质】
          这两块原来是 `bg-ocean-700/50`（#1a2a3a，冷蓝灰）压在木梁 #2a1f12 上 ——
          1440 底栏放大看，中间一段是蓝的、两头是棕的，整条读作"拼起来的"。
          全站只有底栏这一条横梁是木，梁上的控件就该是"嵌在木头里的槽"：
          用底栏开关板同一套配方（黑色半透 + 上缘内投影 + 下缘一条极淡受光）。
          冷色只留给"海"，不给"木头"。
        */}
        {fleet.isSailing && (
          <div
            className="hidden sm:flex items-center gap-1.5 px-2 py-1.5 rounded-sm border border-gold-700/25"
            style={{
              background: 'rgba(0,0,0,0.22)',
              boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.55), inset 0 -1px 0 rgba(255,238,186,0.05)',
            }}
            title={`当前方针：${stanceProfile.name}——${stanceProfile.hint}`}
          >
            <Sailboat size={12} className="text-gold-400 shrink-0" />
            <span className="text-[13px] font-serif text-gold-200">{stanceProfile.name}</span>
            <span className="text-xs font-mono text-gold-500 tabular-nums">
              ×{stanceProfile.speedMul.toFixed(1)}
            </span>
          </div>
        )}
        {/* 这里原本还有一枚「🧭 段 N/M · 方针」的蓝色小牌。
            它和左边状态行里的「段N/M」、右边方针 chip 里的方针名**三重重复**，
            又是底栏唯一一块 sky 蓝，已删。 */}
        {speedControl}
        {dayControl}
      </div>

      {/*
        天数/金币 + 资源条。
        order：移动端排到图标组之后（见下面的图标组注释），
        桌面端回到原位（md:order-3）。
      */}
      {/*
        间距 md:gap-3 → md:gap-2（12 → 8px）。
        【为什么改】1440 宽下这一整条内容比可用宽度**多 13px**：最后那组开关板
        被顶到视口外 0.97px，把底栏右侧 12px 的内边距吃干净了（左侧还有 12px，
        右端贴边看着就是歪的），而且 documentElement 还能横向滚 1px。
        这不是新问题（底栏这半年没动过），但既然量到了就修：把两处内部间距各松
        一点，留出约 5px 余量 —— 金币/天数变宽（3 位变 4 位）时不会再顶出去。
      */}
      <div className="flex items-center gap-2 md:gap-2 shrink-0 order-4 md:order-3">
        <div className="flex items-center gap-2 text-[13px] text-gold-300">
          <span className="text-gold-500 font-mono">第{fleet.day}天</span>
          {/* 金币也要带字——和粮/水/士气三个片保持同一种"图标 + 单字 + 数字"
              的读法，否则底栏右侧是一串无标签数字，玩家得靠位置去猜。 */}
          <span className="flex items-center gap-0.5" title="金币">
            <Coins size={13} className="text-gold-500" aria-hidden="true" />
            <span className="font-serif text-xs text-gold-500">金</span>
            <span className="font-mono tabular-nums">{fleet.gold}</span>
          </span>
        </div>
        {/* 常驻资源条：粮/水/士气带余量条、可撑天数与短缺预警。
            金币不在这里——它是货币不是消耗品，画成进度条没有意义。 */}
        <ResourceCluster />
        <div className="hidden md:block w-px h-4 bg-gold-700/30" />
      </div>

      {/*
        图层开关 + 声音 + 重开。
        【为什么单独拆出来，还带 order】
        这一组约 92px 宽，和"天数/资源"组（≈318px）加在一起是 410px，
        在 390px 的手机上放不下——flex-wrap 会把它挤到第四行，底栏变得很厚。
        用 order 把它挪到速度组那一行：
          移动端  状态 / 速度+图层开关 / 天数+资源     （三行）
          桌面端  状态 / 速度 / 天数+资源 / 图层开关  （一行，与原版一致）
        order 只影响 flex 容器的排列顺序，不影响内容，
        所以桌面端的观感完全没变。
      */}
      {/*
        ml-auto：折行时（xl 以下）图标组独占最后一行，没有它会贴在最左边，
        右边空出大半条——第一行两端撑满、第二行挤在左侧，看起来像"掉队"。
        ml-auto 把它推到右端，与第一行末尾的资源区对齐。
        单行时（xl 以上）它本来就是最后一项，再加 ml-auto 无副作用。
      */}
      {/*
        开关组要读作"一块嵌进木梁的开关板"。
        原来这 5 个图标是裸的 p-1.5 按钮 + 两根 w-px 的分隔线，
        分隔线在 #2e2212 的木纹上（bg-gold-700/30）几乎不存在，
        于是底栏右端看起来是"五个散落的小图标"，而不是一组仪表。
        给整组套一个凹陷槽：木头上挖下去、里面嵌着铜开关。
      */}
      <div
        /* gap-0.5 → gap-0：5 个间隔共省 10px（每个按钮自己带 p-1.5，图标不会贴在一起） */
        className="flex items-center gap-0 shrink-0 order-3 md:order-4 ml-auto rounded px-1 py-0.5"
        style={{
          background: 'rgba(0,0,0,0.26)',
          boxShadow: 'inset 0 1px 3px rgba(0,0,0,0.65), inset 0 -1px 0 rgba(255,238,186,0.055)',
        }}
      >
          <button
            onClick={toggleWindOverlay}
            className={`p-2 min-w-[32px] min-h-[32px] flex items-center justify-center rounded press transition-all ${
              showWindOverlay ? 'bg-gold-700/40 text-gold-200' : 'text-gold-400 hover:text-gold-200'
            }`}
            title="风向"
            aria-label="风向"
            aria-pressed={showWindOverlay}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M9.59 4.59A2 2 0 1 1 11 8H2m10.59 11.41A2 2 0 1 0 14 16H2m15.73-8.27A2.5 2.5 0 1 1 19.5 12H2"/></svg>
          </button>
          <button
            onClick={toggleCurrentOverlay}
            className={`p-2 min-w-[32px] min-h-[32px] flex items-center justify-center rounded press transition-all ${
              showCurrentOverlay ? 'bg-gold-700/40 text-gold-200' : 'text-gold-400 hover:text-gold-200'
            }`}
            title="洋流"
            aria-label="洋流"
            aria-pressed={showCurrentOverlay}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M2 12c1.5-2 3.5-2 5 0s3.5 2 5 0 3.5-2 5 0 3.5 2 5 0M2 18c1.5-2 3.5-2 5 0s3.5 2 5 0 3.5-2 5 0 3.5 2 5 0M2 6c1.5-2 3.5-2 5 0s3.5 2 5 0 3.5-2 5 0 3.5 2 5 0"/></svg>
          </button>
          <button
            onClick={togglePirateZones}
            className={`p-2 min-w-[32px] min-h-[32px] flex items-center justify-center rounded press transition-all ${
              showPirateZones ? 'bg-danger-700/40 text-danger-200' : 'text-gold-400 hover:text-gold-200'
            }`}
            title="海盗区域"
            aria-label="海盗区域"
            aria-pressed={showPirateZones}
          >
            {/*
              【海盗区域不能用"圆圈感叹号"】
              原来那个图标是 circle + "!", 在 15px 下和"信息 / 警告"完全同形，
              玩家看到底栏一排开关，认不出哪一个是海盗区。
              换成骷髅：形状辨识度高（两个眼窝 + 下颌），语义直接。
            */}
            <Skull size={15} aria-hidden="true" />
          </button>
          <button
            onClick={toggleVoyageRings}
            className={`p-2 min-w-[32px] min-h-[32px] flex items-center justify-center rounded press transition-all ${
              showVoyageRings ? 'bg-gold-700/40 text-gold-200' : 'text-gold-400 hover:text-gold-200'
            }`}
            /*
              【悬停文案会过期，和断言一样】
              这句原来写的是「约 5 / 10 天能到多远」——那是**第一版**的固定两圈。
              后来改成 `pickRingDays` 按缩放从 [1,2,3,5,7,10,15,20,30] 里挑
              "能看全的那几圈"（固定 5/10 天时 10 天圈整个跑出画面、连标签都看不见）。
              于是悬停提示在描述一个已经不存在的实现：玩家放大到能做近海决策时，
              画出来的可能是 1/2 天圈，而提示说 5/10。
              现在只说它会随缩放变，不写死天数。
            */
            title="航程圈（几天能到多远；天数随缩放变）"
            aria-label="航程圈"
            aria-pressed={showVoyageRings}
            data-testid="toggle-voyage-rings"
          >
            {/* 同心圆：与外圈开关的"风/洋流/骷髅"形状区分得开 */}
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <circle cx="12" cy="12" r="3" />
              <circle cx="12" cy="12" r="7.5" strokeDasharray="3 3" />
              <circle cx="12" cy="12" r="10.5" strokeDasharray="2 4" opacity="0.6" />
            </svg>
          </button>
          <div className="hidden md:block w-px h-4 bg-gold-600/45" />
          <SoundToggle />
          <div className="hidden md:block w-px h-4 bg-gold-600/45" />
          <QualityToggle />
          <button
            onClick={resetGame}
            className="p-2 min-w-8 min-h-8 inline-flex items-center justify-center rounded text-gold-400 hover:text-gold-200 hover:bg-gold-700/30 press transition-all"
            title="重新开始"
            aria-label="重新开始"
          >
            <RotateCcw size={15} aria-hidden="true" />
          </button>
      </div>

      {/* 船只详情浮层：挂在底栏正上方。
          底栏 z=40 > 面板 z=30，所以它会盖住面板底部——可以接受，它本来就是
          点开就走的临时浮层，Esc 或再点一次船图即收。 */}
      {showShipCard && (
        <div className="absolute bottom-full left-2 md:left-3 mb-1.5 z-10">
          <ShipCard onClose={() => setShowShipCard(false)} />
        </div>
      )}
    </div>
  )
}
