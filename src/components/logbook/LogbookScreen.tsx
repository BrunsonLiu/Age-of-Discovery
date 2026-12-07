import { useMemo, useState } from 'react'
import { BookOpen, Compass, Trophy, Newspaper, Calendar, ChevronDown } from 'lucide-react'
import { useGameStore, selectBuyPrice } from '@/store/useGameStore'
import { atlasBadge } from '@/utils/atlasProgress'
import { useModalFocus } from '@/hooks/useModalFocus'
import { useMapStore, type LogTab } from '@/store/useMapStore'
import { useShortViewport, useIsTouchPrimary } from '@/hooks/useIsMobile'
import { ports, portGoods } from '@/data/ports'
import { achievements, ACHIEVEMENT_GROUPS } from '@/data/achievements'
import { UI_ASSETS } from '@/data/uiAssets'
import { tasks } from '@/data/tasks'
import { goods } from '@/data/goods'
import { taskGold, escortRewardMul } from '@/utils/crewPerks'
import { ScrollText as ScrollIcon, CheckCircle2, Package, Coins } from 'lucide-react'
import VoyageNextCard from '@/components/panels/VoyageNextCard'
import { useBackLabel } from '@/components/ui/useBackLabel'
import PanelCloseButton from '@/components/ui/PanelCloseButton'
import { useFxStore as useFx } from '@/store/useFxStore'
import { rivalPortrait } from '@/data/portraits'
import type { Rival, Achievement, Task } from '@/types'
import type { LucideIcon } from 'lucide-react'
import { groupJournal, heaviestEntry } from '@/utils/captainLog'
import { splitLockedTasks } from '@/utils/taskOrdering'
import { routeFacts, voyageDays } from '@/utils/voyage'
import { standings } from '@/utils/rivalRank'
import { TITLES, currentTitle, dominantAxis } from '@/data/titles'
import { titleArt } from '@/data/artImages'
import { sceneImage } from '@/data/sceneImages'
import { EVENT_TYPE_COLORS, renderEventIcon } from '@/utils/eventTypeStyles'
import { AtlasView, SightingsView } from '@/components/panels/LogbookViews'
import ScrollFade from '@/components/ui/ScrollFade'
import { PageHead, PageSection } from '@/components/logbook/PageParts'

/**
 * 航海志：任务 / 日志 / 图鉴 / 成就 / 同代船长的**整屏界面**。
 *
 * 【为什么不再做侧板】
 * 这五样原来是 320px 宽的侧边浮窗 —— 一条窄柱，塞进十几项成就、
 * 二十几条任务、几十页日志，看起来像临时夹在侧栏的便条。
 * 它们是"长期积累、反复翻阅"的资料，不需要边看边点地图；
 * 与港口/贸易/造船（必须边看边操作海图）是两类东西。
 * 给它们一整个屏，才有版式可讲：成就铺成网格、任务分成三段、图鉴按轨道排。
 *
 * 【为什么像一张摊开的册子而不是暗色面板】
 * 项目里"看画"的屏（岸上）是暖色的，"算数字"的屏（面板）是深海的。
 * 航海志是"翻阅"，压一层羊皮纸色，与海图的深蓝分开，又不至于像弹窗。
 */

const TABS: { key: LogTab; label: string; en: string; icon: React.ReactNode }[] = [
  { key: 'task', label: '任务', en: 'COMMISSIONS', icon: <ScrollIcon size={16} /> },
  { key: 'journal', label: '日志', en: 'JOURNAL', icon: <BookOpen size={16} /> },
  { key: 'atlas', label: '图鉴', en: 'ATLAS', icon: <Compass size={16} /> },
  { key: 'achievement', label: '成就', en: 'HONOURS', icon: <Trophy size={16} /> },
  { key: 'rival', label: '船长', en: 'CAPTAINS', icon: <Newspaper size={16} /> },
]

export default function LogbookScreen() {
  const tab = useMapStore(s => s.logTab)
  const setLogTab = useMapStore(s => s.setLogTab)
  const closeRecords = useMapStore(s => s.closeRecords)
  const fleet = useGameStore(s => s.fleet)
  const discoveredPorts = useGameStore(s => s.discoveredPorts)
  const earned = useGameStore(s => s.achievements)
  const activeTasks = useGameStore(s => s.activeTasks)
  const logbook = useGameStore(s => s.logbook)
  const collectedDebris = useGameStore(s => s.collectedDebris)
  const collectedRelics = useGameStore(s => s.collectedRelics)
  /*
   * 844×390 这类横屏：桌面竖排目录（w-56）每枚 58px，五枚 + 页头 = 354px，
   * 第 5 枚「船长」底边落在 390 屏外——实测就是点不到。
   * 短视口把目录收紧（去英文行、缩内边距），五枚仍要全在首屏。
   */
  const shortViewport = useShortViewport()
  const isTouch = useIsTouchPrimary()
  /* 航行中打开册子 = 主循环暂停（SailingController 的 uiOpen 含 recordsOpen）。
     四块操作面板的脚注一直挂着「⏸ 海面暂停」徽标，册子这一条却没有 ——
     同一件事两处说法，玩家翻着册子会以为天数还在涨。 */
  const sailing = useGameStore(s => s.fleet.isSailing)

  const counts: Record<LogTab, string> = useMemo(() => ({
    task: `${activeTasks.length} 在办`,
    journal: `${logbook.length} 页`,
    /*
     * 图鉴徽标必须与页头「已点亮 N / M 格」同源（utils/atlasProgress）。
     * 原来这里只数港口（1/21），点进去页头写的是 1/51 —— 同一页两个分母。
     */
    atlas: atlasBadge({
      discoveredPorts,
      achievements: earned,
      collectedDebris,
      collectedRelics,
    }),
    achievement: `${earned.length}/${achievements.length}`,
    rival: '',
    /*
     * 依赖写**数组本身**而不是 `.length`：atlasBadge 收的是数组，
     * 而 eslint 的 exhaustive-deps 只认"用到的那个变量"。
     * 漏掉一项的表现是"拾到漂流物之后徽标不动"。
     */
  }), [activeTasks, logbook.length, discoveredPorts, earned, collectedDebris, collectedRelics])

  const close = () => closeRecords()
  // 与 FullScreenPanel 同一条：在岸上翻册子，退出后回到岸上而不是海图
  const backLabel = useBackLabel()

  /*
   * Esc 不在这里监听。
   * 全站的退路都在 hooks/useKeyboardControls 那一个 window 监听里排队
   * （面板 → 帮助 → 岸上 → …），册子只是其中一层。各挂一个监听时，
   * stopPropagation 拦不住同一节点上的其他监听，结果就是"关册子"和
   * "退出岸上"同时发生 —— 在岸上翻一次日志就被扔回海图。
   */

  /*
   * 焦点与 FullScreenPanel 同一条规矩：整屏一开，焦点跟进去（Tab 从册子里开始），
   * 关掉时还给原来的元素。否则按 2 打开任务页，Tab 走的是被盖住的海图按钮。
   */
  const rootRef = useModalFocus<HTMLDivElement>()

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      className="absolute inset-0 flex flex-col outline-none"
      data-testid="logbook-screen"
      role="dialog"
      aria-modal="true"
      aria-label="航海志"
      style={{ backgroundColor: 'var(--panel-bg)' }}
    >
      {/* 底纹：一层极淡的羊皮纸，让整屏不是一块纯色 */}
      <div
        className="absolute inset-0 pointer-events-none opacity-[0.07]"
        style={{
          backgroundImage: 'radial-gradient(circle at 30% 20%, #e8d5a8 0%, transparent 55%), radial-gradient(circle at 75% 80%, #c9a96e 0%, transparent 60%)',
        }}
      />

      {/* ── 顶部：标题与退出 ─────────────────────────────────── */}
      {/* 横屏（<520 高）页头收一档：pt-5/pb-3 → pt-3/pb-2、英文行让出。
          844×390 实测页头 60px，而这一屏总共只有 390 —— 同一页的侧栏页签
          早就按短视口收掉了英文行，页头这条一直没收。 */}
      <header className="relative shrink-0 flex items-end justify-between px-6 md:px-10 pt-5 pb-3 border-b border-gold-700/30 [@media(max-height:520px)]:pt-3 [@media(max-height:520px)]:pb-2">
        <div className="flex items-end gap-3">
          <h1 className="pirate-title text-2xl md:text-[28px] text-gold-300 leading-none">航海志</h1>
          <span className={`${shortViewport ? 'hidden' : 'hidden md:block'} text-xs tracking-[0.32em] text-gold-600 font-serif mb-0.5`}>LOG OF THE VOYAGE</span>
        </div>
        <div className="flex items-center gap-4">
          <span className="hidden sm:block text-xs font-serif text-gold-500">
            {fleet.name} · 第 {fleet.day} 天 · {discoveredPorts.length}/{ports.length} 港
          </span>
          <PanelCloseButton
            onClick={close}
            testId="logbook-close"
            label={backLabel}
            title={`${backLabel}（Esc）`}
          />
        </div>
      </header>

      {/* ── 主体：左标签 + 右内容 ─────────────────────────────── */}
      <div className="relative flex-1 min-h-0 flex flex-col md:flex-row">
        {/*
         * 标签列：桌面竖排（w-56），移动端**等分五列**。
         *
         * 原来移动端是"横排 + overflow-x-auto"，实测总宽 **577px / 视口 390**：
         * 「成就 0/17」被切掉一半，「船长」整个在屏幕外（rect.x=487）。
         * 而横滚没有任何视觉提示 —— 手机上玩家根本不知道还有第五页。
         * 入口看不见就等于没有（底部标签栏当初就是因为同样的理由改成两行）。
         *
         * 等分五列 = 每列 ~74px，放得下「图标 + 两个字」；计数与英文在
         * 手机上收起（点进去就看得到，而且竖排没地方放）。
         */}
        <nav
          className={`shrink-0 grid grid-cols-5 gap-0.5 px-2 py-2
            md:flex md:flex-col md:w-56 md:overflow-y-auto
            ${shortViewport ? 'md:gap-0 md:px-3 md:py-2' : 'md:gap-1 md:px-4 md:py-4'}
            border-b md:border-b-0 md:border-r border-gold-700/25`}
          aria-label="航海志页签"
          role="tablist"
        >
          {TABS.map(t => {
            const on = t.key === tab
            return (
              <button
                key={t.key}
                onClick={() => setLogTab(t.key)}
                data-testid={`logbook-tab-${t.key}`}
                role="tab"
                aria-selected={on}
                className={`group flex flex-col md:flex-row items-center md:items-start gap-1 md:gap-2.5
                  px-1 md:px-3 py-1.5 ${shortViewport ? 'md:py-1.5' : 'md:py-2.5'} rounded-sm text-center md:text-left transition-colors
                  md:w-full
                  ${on
                    ? 'bg-gold-700/20 text-gold-200 md:shadow-[inset_2px_0_0_0_rgba(212,168,56,0.9)]'
                    : 'text-gold-600 hover:text-gold-400 hover:bg-gold-700/10'}`}
              >
                <span className="shrink-0 md:self-start md:mt-0.5">{t.icon}</span>
                {/*
                  两行：第一行中文 + 计数，第二行英文。
                  原来三者挤在一行，208px 宽的导航里「COMMISSIONS」与「12 在办」
                  互相压字（实测截图上 "COMMIS2 在办 SIONS"）——
                  页签是这本册子的目录，读不清就不像目录了。
                */}
                <span className="min-w-0 leading-tight md:flex-1">
                  <span className="flex items-baseline justify-center md:justify-start gap-2 min-w-0">
                    <span className="font-serif text-xs md:text-sm whitespace-nowrap">{t.label}</span>
                    {/* 计数只在桌面上显示：手机五等分每列 ~74px，塞不下「0 在办 / 1/21」，
                        而且点进去第一行就是它 */}
                    {counts[t.key] && (
                      <span className={`hidden md:inline ml-auto shrink-0 text-xs font-mono tabular-nums ${on ? 'text-gold-400' : 'text-gold-600'}`}>
                        {counts[t.key]}
                      </span>
                    )}
                  </span>
                  {/* 短视口收起英文行：目录高度先保证五页都点得到，英文是装饰 */}
                  <span className={`hidden ${shortViewport ? 'md:hidden' : 'md:block'} text-xs tracking-[0.14em] text-gold-600 truncate mt-0.5`}>{t.en}</span>
                </span>
              </button>
            )
          })}
        </nav>

        {/* 内容区：一张大纸。max-w 限制的是**阅读行宽**，不是"窄卡片" */}
        <div className="flex-1 min-h-0 relative">
          {/*
            内容区必须自己滚（wrapperClassName="contents" 让 ScrollFade 那层不生成盒子，
            滚动区直接是 flex-1 的子元素，h-full 才有确定高度）。
            在这里踩过两次：内层 `h-full` 若相对 `height:auto` 的 wrapper，等于没设，
            内容按自身高度（实测 1054px）铺开、滚到底会露出根节点的 #0d1116 ——
            视觉上就是"页面下半截突然变蓝"。
          */}
          <ScrollFade wrapperClassName="contents" className="h-full overflow-y-auto">
            <div className="max-w-[1080px] mx-auto px-5 md:px-10 py-6 md:py-8" data-testid={`logbook-page-${tab}`}>
              {tab === 'task' && <TaskPage />}
              {tab === 'journal' && <JournalPage />}
              {tab === 'atlas' && <AtlasView />}
              {tab === 'achievement' && <AchievementPage />}
              {tab === 'rival' && <RivalPage />}
            </div>
          </ScrollFade>
        </div>
      </div>

      {/*
        脚注条：与另外六块整屏面板（FullScreenPanel）同一位置、同一高度。
        册子原来到这里就直接结束了，屏幕最下方是一条空底 —— 因为它的内容
        本来就不满（新开一局时「日志」只有一句「还没写下第一页」）。
        一条固定的底边让"空"读作留白，而不是"这页没渲染完"。
      */}
      <div className="relative shrink-0 h-9 md:h-10 flex items-center justify-between gap-3 px-6 md:px-10 border-t border-gold-700/25 bg-black/25">
        <span className="flex items-center gap-2 min-w-0 t-caption font-serif text-gold-600">
          {sailing && (
            <span
              className="shrink-0 inline-flex items-center gap-1 rounded-sm
                border border-dashed border-gold-600/45 bg-black/25 px-1.5 py-0.5
                text-gold-400 leading-none"
              title="打开册子时主循环暂停"
            >
              ⏸ 海面暂停
            </span>
          )}
          <span className="min-w-0 truncate">每靠一次岸，这册子就多一页</span>
        </span>
        {/* 【按"有没有键盘"判，不按宽度】原来是 `hidden md:flex`：844×390 的手机横屏
            宽度过了 md，于是底栏写着「1–8 换面板 · Esc 回海图」—— 这台设备上
            既没有 1–8 也没有 Esc（同甲板方向盘的坑）。 */}
        <span className={`${isTouch ? 'hidden' : 'hidden md:flex'} items-center gap-3 t-caption font-serif text-gold-600 tabular-nums shrink-0`}>
          <span>1–8 换面板</span>
          <span className="text-gold-600">·</span>
          <span>Esc {backLabel}</span>
        </span>
      </div>
    </div>
  )
}

/* ────────────────────────── 任务 ────────────────────────── */

/*
 * 徽章文字色用 .ink-bad / .ink-good，不用 danger-400 / safe-400：
 * 那两个是**色块**色，压在深褐底上只有 2.8~4.2:1 —— 11px 的小标签再暗一档就废了。
 */
const STYLE_BADGE: Record<Rival['style'], { label: string; cls: string }> = {
  aggressive: { label: '亡命徒', cls: 'ink-bad border-danger-700/40' },
  steady: { label: '稳健派', cls: 'ink-good border-safe-700/40' },
  explorer: { label: '探险家', cls: 'text-ocean-200 border-ocean-700/50' },
}

const TYPE_LABEL: Record<string, string> = {
  main: '主线', trade: '送货', escort: '护送', treasure: '寻宝',
}

/**
 * 「还没到火候」里的一行 —— 两段共用。
 *
 * 【这一行只放三样：标题 / 门槛 / 价码】原来是四样（多一个类型签），价码缺席。
 *
 * 加价码：这 21 行（13 条只差航程 + 8 条还差天数）原来只有「在哪接 / 第几天」，
 * **一个钱数都没有**；而同一页上方「眼下能接」的卡把「200 金 +10 声望」写得清清楚楚。
 * 于是同一批委托，站在本港是四要素（标题 / 说明 / 赏金 / 动作），
 * 站在别处只剩一要素（接单港）—— 而玩家对别处那 21 单要做的**唯一决策**
 * 恰恰是「值不值得为它专门跑一趟」，判据就是赏金。数字缺席 = 只能盲选。
 * 补上之后右端成一个可以竖着扫的价码列，跟账本最后那列一个道理。
 *
 * 声望不显示：40px 的行再放第二串数字，标题就没地方了，而声望只是赏金的附注。
 * 要看全的，接单之后「手上这单」里两样都有。
 *
 * 撤类型签：21 行里 18 行写「送货」。一个占 86% 的标签区分不了任何东西
 * （实测这一段类型签的信息量 0.82 bit，满量程 4.39 bit），却带着边框
 * 固定吃掉 48px —— 而 1440 的格子里只有 298px。实测（站在哈瓦那，
 * panel-audit 那套状态）留下的 3 行签把「东方的诱惑」挤到 70>66，
 * 让它换行成了「东方的诱 / 惑」：一个孤字吊在第二行，比省略号还难看。
 * 更要紧的是**这一行现在还动不了手**：类型要到能接的那一刻才有用，
 * 而那正是「眼下能接」的卡（那里签和说明都在）。
 *
 * 【价码在 <360 上让位】这一行只有 256px。类型签当年就是在这儿让位的，
 * 现在签没了，让位的是价码 —— 有赏金没标题等于没任务。
 * 实测（320，价码强制显示）21 行里**只有 1 行**截字：「东印度的账本」的标题框
 * 只剩 65px（要 78），超 13px —— 就是 wait 段右端最宽那行
 * （「第 40 天 · 在巴达维亚接」126px）。13px 靠收内距也能抠出来，但那是拿
 * 一个刚好够的排法去赌字宽；360 起标题最长的那条（「送一船生丝去满剌加」117px）
 * 实测仍有 40px 余量，所以门槛就卡在 360。
 * 代价说清楚：**320 上看不到价码**。这是这一屏唯一的退让，不是遗漏。
 *
 * 【标题不给 `truncate`，让它换行】撤掉签之后实测所有行都在 1 行内
 * （最挤的「送一船生丝去满剌加」+「第 3 天 · 在广州接」= 279/298）。
 * 但任务表会继续加条目，长度是数据说了算不是样式说了算：
 * 真挤了宁可长高 20px 也不要把标题吃掉半句（省略号读起来像"标题本来就这么长"）。
 *
 * `bucket` 是给判据用的（`sail` = 只差一趟航程 / `wait` = 还差天数），
 * 它同时决定了右端那行字：`sail` 只有「在X接」，`wait` 一定带「第 N 天」。
 */
function LockedList({ list, day, currentPortId, bucket, payOf }: {
  list: Task[]; day: number; currentPortId: number; bucket: 'sail' | 'wait'
  /** 赏金按**接单时那套倍率**算（商人 / 王室声望），与「当下能接」卡同一个函数 */
  payOf: (t: Task) => number
}) {
  return (
    /*
     * 【两列用 grid 不用 multicol】原来这里是 `columns-2`，理由是"清单按天数从上往下查，
     * 所以要列优先"。但那是**旧顺序根本没有顺序**时的说法：multicol 会把前一半塞进
     * 左列、后一半塞进右列，横着看第一眼是「第 3 天 | 第 20 天」，第二眼「第 5 天 | 第 25 天」——
     * 玩家横向扫一眼只能读到一串乱数。
     *
     * 现在清单有了真顺序（只差航程的在前、再按还差几天升序），要做到"怎么读都对"，
     * 必须用**行优先**的 grid：格 (r,c) 的序号是 r*2+c，所以横着读是 1,2 竖着读是 1,3，
     * 两条路都是升序。grid 还有个附带好处：行高一致，不会出现两列错位，
     * 也不必再写 `break-inside-avoid`（grid 的格子本来不会被劈开）。
     */
    <div className="grid grid-cols-1 gap-2 lg:grid-cols-2 lg:gap-x-4 lg:gap-y-2">
      {list.map(t => (
        <div
          key={t.id}
          data-testid={`task-locked-${t.id}`}
          data-bucket={bucket}
          data-pay={payOf(t)}
          className="flex items-center gap-2.5 rounded-sm border border-gold-700/15 bg-black/10 px-3 py-2"
        >
          <h3 className="min-w-0 font-serif t-body text-gold-500">{t.title}</h3>
          <span className="ml-auto shrink-0 t-caption font-serif text-gold-600 tabular-nums">
            {t.minDay !== undefined && day < t.minDay ? `第 ${t.minDay} 天` : ''}
            {t.portId != null && currentPortId !== t.portId
              ? `${t.minDay !== undefined && day < t.minDay ? ' · ' : ''}在${ports.find(p => p.id === t.portId)?.nameCn ?? '别处'}接`
              : ''}
          </span>
          <span
            data-testid={`task-pay-${t.id}`}
            className="hidden shrink-0 t-caption font-serif text-gold-400 tabular-nums min-[360px]:inline"
          >
            {payOf(t)} 金
          </span>
        </div>
      ))}
    </div>
  )
}

function TaskPage() {
  const fleet = useGameStore(s => s.fleet)
  const activeTasks = useGameStore(s => s.activeTasks)
  const completedTasks = useGameStore(s => s.completedTasks)
  const acceptTask = useGameStore(s => s.acceptTask)
  const completeTask = useGameStore(s => s.completeTask)
  const gameMode = useGameStore(s => s.gameMode)
  const crewRoster = useGameStore(s => s.crewRoster)
  const hasMerchant = crewRoster.some(m => m.id === 'merchant')
  // 王室声望 ≥30 的护送委托 +25%：与港口面板、store 结算同一个倍率函数
  const crownRep = useGameStore(s => s.factionRep.crown ?? 0)
  const gold = (g: number, type: string) => taskGold(g, hasMerchant, escortRewardMul(type, crownRep))
  const cargoOf = (goodId: number) => fleet.cargo.find(c => c.goodId === goodId)?.quantity ?? 0

  const available = tasks.filter(t => {
    if (t.status !== 'available') return false
    if (activeTasks.some(at => at.id === t.id)) return false
    if (completedTasks.includes(t.id)) return false
    if (t.minDay !== undefined && fleet.day < t.minDay) return false
    if (t.portId !== null && t.portId !== undefined && fleet.currentPortId !== t.portId) return false
    return true
  })
  const locked = tasks.filter(t => {
    if (t.status !== 'available') return false
    if (activeTasks.some(at => at.id === t.id)) return false
    if (completedTasks.includes(t.id)) return false
    return !available.includes(t)
  })
  // 分段与排序只有一处：utils/taskOrdering（组件只管画）
  const { sailNow, waiting } = splitLockedTasks(locked, fleet.day)

  /*
   * 「交付领赏」的判定必须和 TaskPanel 当年一模一样：到了目标港、且该带的货带够。
   * 侧板版本删掉之后，这个按钮一度在界面上消失了 —— 玩家把货送到港口，
   * 却只能看着任务挂在「手上这单」里不动。整屏改版最容易丢的就是这种"动作"。
   */
  const canComplete = (t: (typeof activeTasks)[number]) => {
    const target = t.targetPortId ?? t.portId
    if (fleet.currentPortId !== target) return false
    if (t.requiredGoods) {
      for (const req of t.requiredGoods) if (cargoOf(req.goodId) < req.quantity) return false
    }
    return true
  }

  const handIn = (t: (typeof activeTasks)[number]) => {
    const before = completedTasks.includes(t.id)
    completeTask(t.id)
    if (before) return
    const goldGot = gold(t.reward.gold, t.type)
    useFx.getState().fx({ kind: 'banner', tone: 'safe', text: '✦ 冒险达成 ✦', sub: t.title }, 'task')
    useFx.getState().fx({
      kind: 'float', tone: 'gold', text: `+${goldGot}`,
      sub: t.reward.fame ? `声望 +${t.reward.fame}` : undefined,
    })
  }

  return (
    /* 两栏：左边是委托清单，右边是"往哪开 / 进度 / 这一局的口径"三块常驻信息。
       整屏最容易犯的错是把一条窄列拉满 —— 一张卡横向铺 1000px，读起来眼睛要跑马拉松。 */
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_300px] gap-8 xl:gap-10">
      <div className="space-y-8 min-w-0">
        <Section title="眼下能接" count={available.length} hint="只在能接单的港口列出">
          {available.length === 0 ? (
            <Empty>这个港口此刻没有可接的委托。换个港，或者先把手上这单跑完。</Empty>
          ) : available.map(t => (
            <Row key={t.id}>
              <div className="flex-1 min-w-0">
                {/*
                  【320 上标题被截掉的正好是目的地】实测「送一船生丝去满剌加」
                  渲染成「送一船生丝去满…」—— 送货单最重要的两个字没了。
                  这一行右边有一颗「接下」按钮，标题可用宽只剩 122px；
                  截断在这里等于把任务目标砍掉半句。改成**换行**：
                  卡片本来就跟着说明文字长高，多一行不会压坏任何东西。
                  用 items-baseline 让类型签对齐标题第一行的基线。
                */}
                <div className="flex items-baseline gap-2">
                  <Tag>{TYPE_LABEL[t.type] ?? t.type}</Tag>
                  {/*
                    【标题 15 → md:16：级差不许随屏幕缩小】
                    标题原来写死 `text-[15px]`，而正文是 `.t-body`（手机 13 / 桌面 14）。
                    于是同一张卡，手机上标题比正文大 2px、**桌面上只大 1px** ——
                    越大的屏层级越弱，正好反了。实测（三档同一张卡）：
                      390  标题 15 / 正文 13 → 级差 2
                      768  标题 15 / 正文 14 → 级差 1
                      1440 标题 15 / 正文 14 → 级差 1
                    1px 在中文里读不出层级（同一张 1440 截图里标题与说明看起来一样大，
                    层级全靠颜色 gold-200 / gold-500 撑着）。现在桌面补 1px 到 16，
                    两档级差都回到 2 —— 规则跟着 `.t-body` 走，而不是又写死一个数。
                    其余 `text-[15px]` 不动：那些是数字（tab 读数、单价、天数）与主按钮，
                    与正文字号的级差不是同一件事。
                  */}
                  <h3 className="min-w-0 font-serif text-[15px] md:text-base text-gold-200 leading-snug [text-wrap:balance]">{t.title}</h3>
                </div>
                <p className="t-body font-serif text-gold-500 mt-1 leading-relaxed">{t.description}</p>
                {/* 目的地 + 航程 + 天数：说明之后、需货之前 —— 先看清"去哪、走多久"，再算"要花什么" */}
                <div className="mt-1.5">
                  <LegLine taskId={t.id} targetPortId={t.targetPortId ?? t.portId ?? 0} />
                </div>
                {/* 要自带的货写在赏金上面：先看到"要花什么"，再看到"能拿多少" */}
                {t.requiredGoods?.length ? (
                  <div className="mt-1 space-y-0.5">
                    {t.requiredGoods.map(req => (
                      <NeedsLine key={req.goodId} req={req} have={cargoOf(req.goodId)} atPort />
                    ))}
                  </div>
                ) : null}
                <Reward gold={gold(t.reward.gold, t.type)} fame={t.reward.fame} />
              </div>
              <button
                onClick={() => acceptTask(t.id)}
                className="shrink-0 px-4 py-2 rounded-sm border border-gold-600/50 text-gold-200 font-serif text-sm hover:bg-gold-700/20 transition-colors"
              >
                接下
              </button>
            </Row>
          ))}
        </Section>

        <Section title="手上这单" count={activeTasks.length} hint="到目标港才算完">
          {activeTasks.length === 0 ? (
            <Empty>勾当还没开张。到港口翻这一页，总能找到活。</Empty>
          ) : activeTasks.map(t => {
            const done = canComplete(t)
            return (
              <Row key={t.id}>
                <div className="flex-1 min-w-0">
                  {/* 同一件事：手上这单的标题也不许截（没有右侧按钮，但行更窄） */}
                  <div className="flex items-baseline gap-2">
                    <Tag>{TYPE_LABEL[t.type] ?? t.type}</Tag>
                    {/* 同上：桌面补到 16，与 `.t-body` 的 14 保持 2px 级差 */}
                    <h3 className="min-w-0 font-serif text-[15px] md:text-base text-gold-200 leading-snug [text-wrap:balance]">{t.title}</h3>
                  </div>
                  {/* 与可接的卡同一行、同一个来源：接单之后"还差多远"不能变成空白 */}
                  <div className="mt-1">
                    <LegLine taskId={t.id} targetPortId={t.targetPortId ?? t.portId ?? 0} />
                  </div>
                  {/* 需带的货逐件标出"现有 / 需要"：只写"需带 3 件火药"，
                      玩家还得自己去贸易面板数一遍 */}
                  {t.requiredGoods?.length ? (
                    <div className="mt-1 space-y-0.5">
                      {t.requiredGoods.map(req => (
                        <NeedsLine
                          key={req.goodId}
                          req={req}
                          have={cargoOf(req.goodId)}
                          atPort={fleet.currentPortId === t.portId}
                        />
                      ))}
                    </div>
                  ) : null}
                  <Reward gold={gold(t.reward.gold, t.type)} fame={t.reward.fame} />
                </div>
                {done ? (
                  <button
                    onClick={() => handIn(t)}
                    data-testid={`task-deliver-${t.id}`}
                    className="shrink-0 px-4 py-2 rounded-sm border border-safe-500/60 text-safe-300 font-serif text-sm hover:bg-safe-500/15 transition-colors"
                  >
                    ✓ 交付领赏
                  </button>
                ) : (
                  <span className="shrink-0 text-xs font-serif text-gold-600 whitespace-nowrap">到港再交付</span>
                )}
              </Row>
            )
          })}
        </Section>

        {locked.length > 0 && (
          <>
            {/*
              【不能接的单，不要给它和能接的一样大的卡】
              原来这一组用与「眼下能接」完全相同的 Row（15px 标题 + 说明占两行、
              上下各 12px 内距），22 条排下来是 1400px 的一堵暗墙 ——
              玩家滚三屏都滚不到底，而这三屏里没有一件是他现在能做的事。
              密度就是层级：**能动手的用大卡、还不能动的用一行**。
              现在标题与"几时/在哪能接"同排、右对齐，每条 40px。

              【还嫌长 → 两列】1440 实测 21 条 1000px，占整页三分之二。
              ≥1024 排两列，21 条变 11 行。这一版当时用的是 `columns-2`（multicol，
              列优先、按高度自动平衡），附带 `break-inside-avoid` 防卡片被劈开。
              选 multicol 的理由是"清单按天数从上往下查，所以要列优先"——
              理由本身是编的（见下一段），列的机制也跟着错了。

              【断点是 lg 不是 md：768 两列会把标题切掉】先按 md(768) 做过一版，
              768 下单栏正文 688 → 每列 336，减去类型签与「第 30 天 · 在开普敦接」
              之后标题只剩 38px —— 实测「香料合约」「丝路余晖」「要塞的火炮」
              全被省略号吃掉半截。1024 起主内容 944 → 每列 464，实测四种宽度
              1440/1280/1024 全部无截断；768 宁可再生 480px 滚动，也不截字。

              【2026-12-06：一条清单拆成两段，两列也从 multicol 换成 grid】
              原来只有一段「还没到火候 / 天数或港口不满足」，里面是 22 条
              **按任务表声明顺序**排的行 —— 全表最早能接的「第 3 天」在最后一行，
              最晚的「第 40 天」在中间。玩家从上往下读到的是"任务表的录入顺序"。
              拆成「一趟航程就能接」与「还要等些天」两段之后，两段各自回答一个
              具体问题（能不能动手 / 还要等几天），段头把答案直接说了出来。

              顺序成立之后 multicol 反而害了它：列优先会把前一半塞进左列，
              横着看第一眼就是「第 3 天 | 第 20 天」。改用**行优先的 grid**，
              格 (r,c) 的序号是 r*2+c —— 横读 1,2、竖读 1,3，两条路都升序。
              grid 顺带解决另一件事：行高一致，两列不会错位，也就不必再写
              `break-inside-avoid`（grid 的格子本来不会被劈开）。

              分段与排序在 `utils/taskOrdering.splitLockedTasks`（单一来源，单测直接调）。
            */}
            {sailNow.length > 0 && (
              <Section title="一趟航程就能接" count={sailNow.length} hint="天数够了，只差没在那个港">
                <LockedList list={sailNow} day={fleet.day} currentPortId={fleet.currentPortId} bucket="sail" payOf={t => gold(t.reward.gold, t.type)} />
              </Section>
            )}
            {waiting.length > 0 && (
              <Section title="还要等些天" count={waiting.length} hint="天数没到，在哪儿都接不了">
                <LockedList list={waiting} day={fleet.day} currentPortId={fleet.currentPortId} bucket="wait" payOf={t => gold(t.reward.gold, t.type)} />
              </Section>
            )}
          </>
        )}

        {completedTasks.length > 0 && (
          <Section title="已经交差" count={completedTasks.length}>
            <div className="flex flex-wrap gap-2">
              {completedTasks.map(id => {
                const t = tasks.find(x => x.id === id)
                if (!t) return null
                return (
                  <span key={id} className="px-2.5 py-1 rounded-sm border border-gold-700/30 text-xs font-serif text-gold-600">
                    ✓ {t.title}
                  </span>
                )
              })}
            </div>
          </Section>
        )}
      </div>

      {/* 右栏：常驻信息。窄屏（<1280）落到清单下方，不挤掉正文 */}
      <aside className="space-y-4 xl:pt-1">
        <VoyageNextCard />
        <div className="rounded-sm border border-gold-700/30 bg-black/20 p-3.5">
          {/* 两张右栏卡：标题行同字号同色、计数同落右端、下面都有同一条进度槽 */}
          <div className="flex items-center justify-between t-body font-serif text-gold-200">
            <span className="flex items-center gap-1.5"><CheckCircle2 size={13} /> 冒险进度</span>
            <span className="t-caption font-serif text-gold-500 tabular-nums">
              {completedTasks.length}/{tasks.length}
            </span>
          </div>
          <div className="mt-2 h-1 rounded-full bg-gold-700/20 overflow-hidden">
            <div
              className="h-full bg-gold-500/80"
              style={{ width: `${Math.round((completedTasks.length / Math.max(1, tasks.length)) * 100)}%` }}
            />
          </div>
          <p className="mt-2.5 t-caption font-serif text-gold-600 leading-relaxed">
            {gameMode === 'visitor'
              ? '参观模式：这些都是听说过的事，不接也没关系——船照开，世界照走。'
              : '这些只是建议，你可以自由探索任何地方。'}
          </p>
          {hasMerchant && (
            <p className="mt-2 flex items-center gap-1 t-caption font-serif text-safe-400">
              <Coins size={11} /> 商人在船：赏金 +25%（上面的数字已含）
            </p>
          )}
        </div>
      </aside>
    </div>
  )
}

/* ────────────────────────── 日志 ────────────────────────── */

function JournalPage() {
  /**
   * 记事来自 `eventLog`（每天一行的那种），不是 `logbook`（带回的整页见闻）。
   * 两者是两本账：`logbook` 的 kind 只有 arrival/title/echo/legend/tribute，
   * 一页一页的「带回了什么」；`eventLog` 才是流水账。
   *
   * 【为什么按天折叠、而不是把所有条目摊开】
   * 摊开之后一屏里是十几条「我选了…／于是…」，像调试日志；而日志是这游戏里
   * 唯一能成为「回忆」的地方。一天一行（≤24 字），点开才是当天的账；
   * 默认展开最新一天 —— 翻开日志的人通常想知道「刚才那次到底怎么回事」。
   *
   * 【为什么排成时间轴】原来是一列卡片，卡片自己写「第 63 天」。整屏之后
   * 它只是「一堆卡」，看不出日子在走。现在日期挪到左边成一列，中间一条竖线
   * 串起来（当天展开时那个点会亮），读起来才像一本按天翻的册子。
   *
   * 【为什么展开时配一张场景图】项目里有 25 张事件插图（`data/sceneImages`，
   * 63 个事件里 64 处带 `sceneKey`），原来只在事件弹窗里出现一次，进册子就没了。
   * 展开那天在顶部放一条 400:140 的横幅（与事件卡同一个裁切比例，零二次裁剪），
   * 用的是**当天最重那条**的场景 —— 这一天到底怎么回事，一张图就说清了。
   */
  const eventLog = useGameStore(s => s.eventLog)
  const fleetName = useGameStore(s => s.fleet.name)
  const logbook = useGameStore(s => s.logbook)
  const days = groupJournal(eventLog)
  /**
   * 默认展开最新一天 —— 但**横屏（<520 高）不展开**。
   * 844×390 实测：展开那天（场景图 + 三条正文）一个人就占满 390 的屏，
   * 时间轴本身（这一页的读法）一天也看不见。横屏先给六行日子，
   * 想读哪天点哪天；标题行本来就有一句摘要，信息没被藏起来。
   */
  const shortViewport = useShortViewport()
  const [openDays, setOpenDays] = useState<number[]>(() => (days.length && !shortViewport ? [days[0].day] : []))
  const toggle = (day: number) =>
    setOpenDays(prev => (prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day]))
  /*
   * 没有见闻时不要留一根 420px 的空柱：左栏整块收掉，让记事占满整屏。
   * 判据用 logbook.length —— SightingsView 自己也是从这本账里挑页的。
   */
  const hasSightings = logbook.length > 0

  const journal = (
    <div className="min-w-0">
      <PageHead
        title="记事"
        note={<span className="text-gold-500">{fleetName}</span>}
        right={days.length > 0 ? `共 ${days.length} 天有记载` : '还没写下第一页'}
      />

      {days.length === 0 ? (
        <Empty>出海吧，笔在后面追着你。</Empty>
      ) : (
        <div className="relative">
          {/* 贯穿整条时间轴的竖线 */}
          <span
            aria-hidden="true"
            data-testid="journal-axis"
            className="absolute left-[2.9rem] top-3 bottom-3 w-[1.5px] bg-gradient-to-b from-gold-500/55 via-gold-600/30 to-transparent"
          />
          <div className="space-y-2">
            {days.map(({ day, headline, entries }) => {
              const open = openDays.includes(day)
              const top = heaviestEntry(entries)
              const scene = sceneImage(top?.event.sceneKey)
              return (
                <div key={day} className="relative">
                  {/* 左边一列只有日子 */}
                  <span className="absolute left-0 top-[0.6rem] w-11 text-right font-serif leading-none">
                    <span className="text-[15px] tabular-nums text-gold-300">{day}</span>
                    <span className="text-xs text-gold-600 ml-0.5">天</span>
                  </span>
                  {/* 竖线上的点：当天展开时亮起来 */}
                  <span
                    aria-hidden="true"
                    className={`absolute left-[2.72rem] top-[0.72rem] h-[7px] w-[7px] rounded-full ring-2 ring-[#0d0f11]
                      ${open ? 'bg-gold-300' : 'bg-gold-600'}`}
                  />
                  <div className="ml-14 rounded-sm border border-gold-700/20 bg-black/15 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => toggle(day)}
                      aria-expanded={open}
                      data-testid={`journal-day-${day}`}
                      className="w-full min-h-[40px] flex items-start gap-2.5 px-3 py-2 text-left press hover:bg-gold-700/10 transition-colors"
                    >
                      <Calendar size={13} className="mt-1 shrink-0 text-gold-600" aria-hidden="true" />
                      <span className="flex-1 text-gold-200 t-body font-serif leading-snug">
                        {headline ?? '（这一天没有记载）'}
                      </span>
                      <ChevronDown
                        size={14}
                        aria-hidden="true"
                        className={`shrink-0 mt-0.5 text-gold-600 transition-transform ${open ? 'rotate-180' : ''}`}
                      />
                    </button>

                    {open && (
                      <>
                        {scene && (
                          <div className="relative aspect-[400/140] w-full overflow-hidden border-y border-gold-700/20">
                            <img
                              src={scene}
                              alt=""
                              aria-hidden="true"
                              loading="lazy"
                              decoding="async"
                              data-testid={`journal-scene-${day}`}
                              className="h-full w-full object-cover"
                            />
                            <span
                              aria-hidden="true"
                              className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/85 to-transparent"
                            />
                            <span className="absolute left-3 bottom-1.5 text-gold-200 text-xs font-serif">
                              {top?.event.title}
                            </span>
                          </div>
                        )}
                        <div className="px-3 pb-3 pt-2 space-y-2.5">
                          {entries.map((entry, i) => (
                            <div
                              key={`${entry.day}-${entry.event.id}-${entry.choiceIndex}-${i}`}
                              className={`pl-2.5 border-l-2 ${EVENT_TYPE_COLORS[entry.event.type] || 'border-l-gold-500/50'}`}
                            >
                              <div className="flex items-center gap-1.5">
                                {renderEventIcon(entry.event.type, 13)}
                                <span className="text-gold-200 t-body font-serif">{entry.event.title}</span>
                              </div>
                              <p className="text-gold-300 t-body font-serif mt-0.5 leading-snug">
                                我选了：{entry.event.choices[entry.choiceIndex]?.text}
                              </p>
                              <p className="text-gold-400 t-body font-serif leading-snug mt-0.5">
                                {entry.outcome.description}
                              </p>
                              {entry.outcome.historicalNote && (
                                <p className="mt-1 pl-2 border-l border-gold-700/40 t-caption leading-relaxed text-gold-500 font-serif">
                                  {entry.outcome.historicalNote}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )

  /*
   * 两栏：左边是「带回来的那一页」（见闻卡本来就该像册子的一页），
   * 右边是按天折叠的流水账。没有见闻时不排两栏 —— 否则左栏是一根 420px
   * 宽的空柱，里面只有一句「这本册子还是空的」，整屏左边三分之一是空的。
   */
  if (!hasSightings) {
    return (
      <div className="space-y-8">
        {journal}
        {/*
          【这里原来是一个"盒子里装着空态"】
          外层 border + 标题行 + 里面又是 SightingsView 自己的图标 + 三行字 ——
          一个空格子套一个空格子，读起来像"这块没加载出来"。
          现在只有一段标题 + 一句空话，与页面上其它段落同一个规矩（PageSection）：
          标题在上、底下一道线，内容在下面。
        */}
        {/*
          【段头不许缩进】原来整块套了 ml-14（与时间轴的日期列对齐）——
          于是「见闻」这一行比上面的「记事」右移 56px，看着像缩进错了。
          缩进只属于**内容**（时间轴上让出日期那一列），标题永远是页边。
        */}
        <div>
          <PageSection title="见闻" hint="靠了岸，才多一页" right={`${logbook.length} 页`} />
          <div className="ml-14">
            <SightingsView />
          </div>
        </div>
      </div>
    )
  }
  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)] gap-8 xl:gap-10">
      <div className="min-w-0">
        <SightingsView />
      </div>
      {journal}
    </div>
  )
}
/* ────────────────────────── 成就 ────────────────────────── */

/**
 * 勋章图：`src/assets/achievements/<成就 id>.webp`（构建期收，缺文件得到 `{}`，
 * 不 404、不白屏）。2026-12-06 素材方交付 17 枚，文件名就是 `ach_<id>`，
 * 改成 `<id>.webp` 之后与本表一一对应，不需要手写映射。
 */
const MEDAL_ART: Record<string, string> = (() => {
  const files = import.meta.glob('../../assets/achievements/*.webp', {
    eager: true, query: '?url', import: 'default',
  }) as Record<string, string>
  const out: Record<string, string> = {}
  for (const [path, url] of Object.entries(files)) {
    const m = /\/([a-z0-9_]+)\.webp$/.exec(path)
    if (m) out[m[1]] = url
  }
  return out
})()

/**
 * 一枚勋章：圆盘 + 绶带。
 *
 * 【2026-12-06：从"画一枚"换成"贴一枚"】原来这里用 SVG 画圆盘 + 绶带，
 * 中间放一枚 24px 的 lucide 图标 —— 理由写在旧注释里：「项目里没有 17 张勋章素材」。
 * 素材到了（`art-assets-wave2/ach_*.png`，17 枚，112×128 带 alpha），
 * 于是改成真图：**112×128 正好是显示尺寸 56×64 的 2 倍**，DPR2 屏不糊，
 * 也不用再算盘心坐标、不用再给 17 个 id 各配一个 lucide 图标。
 *
 * 【已得/未得的区分不能靠描边了，靠"滤镜 + 亮度"】
 * 描的了环，描不了整幅画。现在的做法：已得保持原色 + 一圈暖光 drop-shadow；
 * 未得 `grayscale(1) brightness(.5)` 压成暗铜色 —— 实测平均亮度差 3 倍以上，
 * 隔着两米也分得清，而"看图就知道是哪一枚"这件事在未得状态下仍然成立
 * （形状没变，只是褪色），这正是这一页要的。
 *
 * 【为什么保留 SVG 那条路】`MEDAL_ART` 是构建期 glob：素材漏交一枚、
 * 文件名拼错、以后再加新成就而没配图 —— 都不会报错，只会让那一格空着。
 * 缺图时退回原来那枚自绘盘（配 `icon` 字段），一格都不许空。
 */
function AchievementMedal({ id, icon: Icon, earned }: { id: string; icon: LucideIcon; earned: boolean }) {
  const art = MEDAL_ART[id]
  if (art) {
    return (
      <span
        className="relative block h-16 w-14 shrink-0"
        data-testid={`medal-${id}`}
        data-earned={earned ? '1' : '0'}
        aria-hidden="true"
      >
        <img
          src={art}
          alt=""
          width={56}
          height={64}
          loading="lazy"
          decoding="async"
          className="block h-16 w-14 object-contain"
          style={{
            filter: earned
              ? 'drop-shadow(0 0 7px rgba(230,198,122,0.42))'
              : 'grayscale(1) brightness(0.5) contrast(1.04)',
          }}
        />
      </span>
    )
  }
  return (
    <span className="relative block h-16 w-14 shrink-0" aria-hidden="true">
      <svg
        viewBox="0 0 56 64"
        className="absolute inset-0 h-full w-full"
        style={earned ? { filter: 'drop-shadow(0 0 7px rgba(230,198,122,0.42))' } : undefined}
      >
        {/* 绶带：两条带子 + 剪口。先画，压在盘下面 */}
        <path
          d="M19 38 H37 L34 58 L28 54 L22 58 Z"
          fill={earned ? 'rgba(198,156,64,0.85)' : 'rgba(58,46,28,0.75)'}
        />
        {/* 盘面：已得带一点暖光，未得是个凹进去的暗圆 */}
        <circle cx="28" cy="26" r="24" fill={earned ? 'rgba(232,200,120,0.13)' : 'rgba(0,0,0,0.45)'} />
        <circle
          cx="28" cy="26" r="24" fill="none"
          stroke={earned ? '#e6c67a' : 'rgba(122,94,44,0.5)'}
          strokeWidth={earned ? 2 : 1.2}
          strokeDasharray={earned ? undefined : '3 4'}
        />
        <circle
          cx="28" cy="26" r="18.5" fill="none"
          stroke={earned ? 'rgba(230,198,122,0.32)' : 'rgba(122,94,44,0.2)'}
          strokeWidth="1"
        />
      </svg>
      <span className="absolute inset-x-0 top-0 grid h-[52px] place-items-center">
        <Icon size={24} className={earned ? 'text-gold-100' : 'text-gold-600'} />
      </span>
    </span>
  )
}

function AchievementCard({ a, earned }: { a: Achievement; earned: boolean }) {
  return (
    <div
      data-testid={`achievement-${a.id}`}
      data-earned={earned ? '1' : '0'}
      className={`flex items-start gap-3 rounded-sm border p-3 transition-colors
        ${earned ? 'border-gold-600/55 bg-gold-700/12' : 'border-gold-700/20 bg-black/20'}`}
    >
      <AchievementMedal id={a.id} icon={a.icon} earned={earned} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <h3 className={`font-serif t-body ${earned ? 'text-gold-200' : 'text-gold-600'}`}>{a.title}</h3>
          {earned && <span className="ml-auto shrink-0 text-xs tracking-wider text-gold-500">已得</span>}
        </div>
        <p className={`mt-1 text-xs font-serif leading-relaxed ${earned ? 'text-gold-500' : 'text-gold-600'}`}>
          {a.description}
        </p>
      </div>
    </div>
  )
}

/**
 * 三面墙的段头版面：一边一块「桌上一景」。
 *
 * 【为什么要有它】分组本身是有的（`ACHIEVEMENT_GROUPS` + 三行段头），但三行
 * 段头在**形状上完全一样** —— 同字重、同颜色、同一条 30% 金线，区别只在
 * 「商路 / 航迹 / 见闻」两个字上。扫读（pre-attentive）走的是形状通道，
 * 汉字必须逐条解码，所以滚到哪一组要停下来读一眼才知道。
 * 换成三块明暗分布不同的版面之后，三行的**亮度签名**立刻分开：
 * 实测 96×60 显示尺寸下两两平均亮度差 12.7 / 14.0 / 13.5（满量程 255）。
 *
 * 【为什么是 16:10 且不裁】三张源图是 1024×640 = 16:10，段头版面也是 16:10
 * （桌面 96×60、手机 72×45），按比例直接缩，主体一个不丢。
 * 前两轮的图标要裁 alpha 边界，是因为它们留白比例各不相同；这三张是全幅静物，
 * 四周暗角是构图的一部分，裁掉会让主体顶到框边。
 *
 * 【图是数据】`import.meta.glob` 缺文件时得到 `{}`，不 404、不白屏；
 * 缺哪一组就那一组没有徽记（段头照常显示），单测里对账三个 key 必须都在。
 */
const GROUP_PLATE: Record<string, string> = (() => {
  const files = import.meta.glob('../../assets/logbook/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
  const out: Record<string, string> = {}
  for (const [path, url] of Object.entries(files)) {
    const m = /\/([a-z]+)\.webp$/.exec(path)
    if (m) out[m[1]] = url
  }
  return out
})()

function AchievementPage() {
  const earned = useGameStore(s => s.achievements)
  const stats = useGameStore(s => s.stats)
  const got = new Set(earned)
  const pct = Math.round((earned.length / Math.max(1, achievements.length)) * 100)

  return (
    <div className="space-y-7">
      {/*
        门面 + 总进度。
        标题那一行与其它页的页头**同一条基线**：18px 标题在左、计数在最右端、
        底下一道 30% 金线（这里那道线由进度条自己担任 —— 它是同一条水平线，
        不必再加一根）。
      */}
      {/*
        页头那一道线由**进度条自己担任**：其它四页的页头是 30% 金线，
        这里换成同一条位置的空槽（0% 时就是一根极淡的线），多出来的信息只有"填了多少"。
        原来线在 y、条在 y-8，两条并排 8px —— 一条是"分隔"、一条是"进度"，
        同一条水平位置上不该有两条线。
      */}
      <div className="pb-3">
      <div className="flex items-center gap-5">
        {/*
          门面那张 ui_medal 是红色缎带勋章，和下面自绘的金色圆盘勋章**不是一套**。
          不换素材（换了它就成了孤儿资源，审计会红），而是把它压成同一色系：
          去饱和 → 上棕金 → 提亮，读起来像同一块铜。
        */}
        <img
          src={UI_ASSETS.medal}
          alt=""
          aria-hidden="true"
          className="h-14 w-auto object-contain shrink-0 drop-shadow-[0_0_14px_rgba(212,168,56,0.4)]"
          style={{ filter: 'grayscale(1) sepia(0.62) saturate(1.7) brightness(1.12)' }}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-3">
            <h2 className="shrink-0 font-serif text-[18px] leading-none text-gold-300">已得</h2>
            {/* 320 下这一行只剩 139px，截断会丢掉「判定都在你做过的事上」——手机折行、桌面单行 */}
            <span className="min-w-0 t-caption font-serif leading-snug text-gold-600 sm:truncate">
              生涯里程碑，判定都在你做过的事上
            </span>
            {/* 计数与下面三面墙的「0 / 7」落在同一个右端 */}
            <span
              data-testid="ach-head-count"
              className="ml-auto shrink-0 t-caption font-serif tabular-nums text-gold-500"
            >
              {earned.length} / {achievements.length}
            </span>
          </div>
        </div>
      </div>
      {/*
        进度槽放在**整行下方、通栏**：它同时是这一页页头那道分隔线。
        原来它在右侧文字块里（max-w-420），线从勋章右边才开始 ——
        别的四页那道线都是从页面左边界拉到右边界，唯独这一页从中途起笔，
        读作"标题下面划了一道下划线"而不是"这一页从这里开始"。
      */}
      <div className="mt-3 h-[2px] rounded-full bg-gold-700/25 overflow-hidden">
        <div className="h-full bg-gold-500/80" style={{ width: `${pct}%` }} />
      </div>
      </div>

      {/* 生涯统计：原来在侧板里是两列小格，整屏铺成六格正好一行 */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2">
        {[
          /*
           * 【每个数都要有单位】六格里原来两格带单位（"金"）、四格裸数字：
           *   经历事件 0 / 击退海盗 0 / 历史目击 0 —— "0 什么？"
           * 而"航行天数 0""交易笔数 0"的标签里已经含了量词（天/笔），不用再加。
           * 这条与"声望 0 → 0 点"是同一条规矩：裸数字读起来像没填完的占位。
           */
          { key: 'days', label: '航行天数', value: stats.daysSailed, unit: '' },
          { key: 'trades', label: '交易笔数', value: stats.trades, unit: '' },
          { key: 'events', label: '经历事件', value: stats.eventsSurvived, unit: '件' },
          { key: 'pirates', label: '击退海盗', value: stats.pirateWins, unit: '次' },
          { key: 'deal', label: '最大单笔', value: stats.bestDeal, unit: '金' },
          { key: 'history', label: '历史目击', value: stats.historySeen, unit: '处' },
        ].map(item => (
          <div
            key={item.key}
            data-testid={`stat-${item.key}`}
            className="rounded-sm border border-gold-700/20 bg-black/20 px-2.5 py-2"
          >
            <div className="text-gold-600 text-xs font-serif">{item.label}</div>
            <div className="text-gold-200 text-[15px] font-serif tabular-nums leading-tight">
              {item.value}
              {item.unit && <span className="text-gold-500 text-xs ml-0.5">{item.unit}</span>}
            </div>
          </div>
        ))}
      </div>

      {/*
        【三面墙】17 枚勋章平铺成一片网格时，玩家只看得见"还差 11 个"，
        看不出还差**哪一类** —— 是生意没做大，还是海没走远，还是见闻太少。
        分组之后每面墙自己带进度；三个数加起来必须等于 17（单测里对账）。
        分组与顺序都从 ACHIEVEMENT_GROUPS 来，不在这里写死中文。
      */}
      {ACHIEVEMENT_GROUPS.map(g => {
        const list = achievements.filter(a => a.group === g.key)
        const on = list.filter(a => got.has(a.id)).length
        const plate = GROUP_PLATE[g.key]
        return (
          <section key={g.key} data-testid={`ach-group-${g.key}`} className="space-y-2.5">
            <PageSection
              title={g.label}
              en={g.en}
              mark={plate && (
                <img
                  src={plate}
                  alt=""
                  aria-hidden="true"
                  data-group-plate={g.key}
                  width={128}
                  height={80}
                  loading="lazy"
                  decoding="async"
                  className="shrink-0 mr-1 w-20 h-[50px] sm:w-32 sm:h-20 rounded object-cover border border-gold-700/40"
                />
              )}
              right={<span data-testid={`ach-group-count-${g.key}`}>{on} / {list.length}</span>}
            />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {list.map(a => (
                <AchievementCard key={a.id} a={a} earned={got.has(a.id)} />
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}

/* ─────────────────────── 同代船长 ─────────────────────── */

/** 座次表一行里，除数字之外要显示的身份：谁、叫什么、是不是你 */
interface RivalSeat {
  key: string
  name: string
  you: boolean
}

function RivalPage() {
  const fleet = useGameStore(s => s.fleet)
  const discoveredPorts = useGameStore(s => s.discoveredPorts)
  const rivals = useGameStore(s => s.rivals)
  const news = useGameStore(s => s.rivalNews)
  const notoriety = useGameStore(s => s.notoriety)

  const myPorts = discoveredPorts.length
  /*
   * 座次表：你 + 三位对手，三项各自算名次（规则见 utils/rivalRank）。
   *
   * 【为什么行序是金币】排名本身没法"不排序"—— 排行榜就是给人看顺序的。
   * 既然一定要有顺序，就把这条规则**写在表头上**（"按金币排"），
   * 而不是留在代码里让玩家猜。同分按声望、再按探索。
   */
  const board = standings<RivalSeat>([
    { item: { key: 'you', name: '你', you: true }, gold: fleet.gold, fame: fleet.fame, ports: myPorts },
    ...rivals.map(r => ({
      item: { key: r.id, name: r.name, you: false },
      gold: r.gold, fame: r.fame, ports: r.portsFound,
    })),
  ])
  const total = board.length
  /* 取向：主导轴只用来点亮一格「正在成为」，不给玩家编一个加权总分 */
  const lead = dominantAxis(notoriety)
  const leadTitle = currentTitle(notoriety)

  return (
    <div className="space-y-7">
      <p className="text-gold-500 font-serif t-body -mt-2">
        酒馆的传闻比海风跑得快——这几个人和你抢着同一片海。
      </p>

      {/* ── 座次表 ── */}
      <section data-testid="rival-standings">
        <PageSection
          title="座次"
          hint="按金币排 · 三项各自算名次，同分并列"
          right={`${total} 位船长`}
        />
        <div className="mt-2" />
        <div className="rounded-sm border border-gold-700/25 bg-black/20 overflow-hidden">
          {/*
            【768 这一档名字列只剩 33px，五个字的名字全被截成「"白银】实测。
            五列固定宽 5.6+4.4+6.2+5 = 21.2rem（339px）+ 4 个 16px 间距 = 403，
            加上左右 padding 24 —— 456 已经比 768 下可用的 462 只剩 6px，
            留给 `minmax(0,1fr)` 的名字列只有 32.8px（截图里是「"白银」「"黑帆」
            「"星眸」三行残字，这一页唯一要回答的"谁排第几"直接没了）。
            做法：md 用紧凑列宽（60.8/51.2/67.2/62.4，刚好放下「6000 #1」这档），
            名字列 `minmax(6.5rem,1fr)` → 768 实测 132px；xl 回到原列宽。
          */}
          <div className="hidden md:grid grid-cols-[minmax(6.5rem,1fr)_3.8rem_3.2rem_4.2rem_3.9rem] xl:grid-cols-[minmax(0,1fr)_5.6rem_4.4rem_6.2rem_5rem] gap-4 px-3 py-1.5 border-b border-gold-700/20 text-xs font-serif text-gold-600">
            <span>船长</span>
            <span className="text-right pr-[26px]">金币</span>
            <span className="text-right pr-[26px]">声望</span>
            <span className="text-right pr-[26px]">探索</span>
            {/* 「比你」说了"和谁"，没说"比什么"：这一列只给金币差 */}
            <span className="text-right">金币差</span>
          </div>
          {board.map(b => {
            /*
             * 「比你」这一列只给金币差：玩家真正要的那个数是"还差多少"，
             * 不是"他有多少" —— 后者表里已经有，前者要他心算。
             * 正数 = 他比你多。你自己那一行没有"比你自己"，写一道撇。
             */
            const gap = b.gold - fleet.gold
            const gapText = b.item.you ? '—' : gap === 0 ? '持平' : gap > 0 ? `+${gap}` : `${gap}`
            return (
              <div
                key={b.item.key}
                data-testid={`standing-${b.item.key}`}
                data-you={b.item.you ? '1' : '0'}
                className={`grid grid-cols-2 gap-x-3 gap-y-1 px-3 py-2 t-body font-serif
                  md:grid-cols-[minmax(6.5rem,1fr)_3.8rem_3.2rem_4.2rem_3.9rem] xl:grid-cols-[minmax(0,1fr)_5.6rem_4.4rem_6.2rem_5rem] md:items-center md:gap-4 md:py-1.5
                  ${b.item.you ? 'bg-gold-700/15 border-l-2 border-l-gold-500' : 'border-l-2 border-l-transparent'}`}
              >
                <span
                  data-field="name"
                  data-value={b.item.name}
                  className={`col-span-2 flex min-w-0 items-center md:col-span-1 md:truncate ${b.item.you ? 'text-gold-100' : 'text-gold-300'}`}
                >
                  {b.item.you && <span className="text-gold-500 mr-1">▶</span>}
                  {b.item.name}
                </span>
                {/*
                  【名次紧挨数字右侧，表头右缩一个名次格】
                  先试过把名次挪到数字左边（数字右边界就能和表头齐），
                  但那样「#2」离前一列的 600 比离自己的 10 更近 —— 读起来串列。
                  真正要同时满足两条：
                    · 数字右边紧跟着它的名次（邻近性）；
                    · 表头压在它那一列的数字上（对齐）。
                  做法是给三个数字列的表头加 `pr-[26px]`（= ml-1.5 的 6px + 名次格 20px），
                  于是「表头右边界 = 数字右边界」，名次仍在数字右侧。
                  ⚠️ 改名次格宽度（w-5）或间距（ml-1.5）时，这个 pr 必须同步改。
                */}
                <span data-field="gold" data-value={b.gold} data-rank={b.goldRank} className="text-right tabular-nums text-gold-200">
                  <span className="mr-1 text-gold-600 md:hidden">金币</span>
                  {b.gold}
                  <span className={`ml-1.5 inline-block w-5 text-right text-xs ${b.goldRank === 1 ? 'text-gold-300' : 'text-gold-600'}`}>
                    #{b.goldRank}
                  </span>
                </span>
                <span data-field="fame" data-value={b.fame} data-rank={b.fameRank} className="text-right tabular-nums text-gold-200">
                  <span className="mr-1 text-gold-600 md:hidden">声望</span>
                  {b.fame}
                  <span className={`ml-1.5 inline-block w-5 text-right text-xs ${b.fameRank === 1 ? 'text-gold-300' : 'text-gold-600'}`}>
                    #{b.fameRank}
                  </span>
                </span>
                <span data-field="ports" data-value={b.ports} data-total={ports.length} data-rank={b.portsRank} className="text-right tabular-nums text-gold-200">
                  <span className="mr-1 text-gold-600 md:hidden">探索</span>
                  {b.ports}/{ports.length}
                  <span className={`ml-1.5 inline-block w-5 text-right text-xs ${b.portsRank === 1 ? 'text-gold-300' : 'text-gold-600'}`}>
                    #{b.portsRank}
                  </span>
                </span>
                {/*
                  【同表四列同字号】座次表前三列的数字都是 13px（继承行字号），
                  只有这一列（与第一名的差距）写了 `text-xs` → 12px。
                  实测右边缘四列都对齐（932/1037/1124/1239），所以不是对不齐，
                  是"同一行里有一个数字比别人小一号"。去掉 text-xs 即可。
                */}
                <span data-field="gap" data-text={gapText} className={`text-right tabular-nums ${b.item.you ? 'text-gold-600' : gap > 0 ? 'text-gold-400' : 'text-gold-600'}`}>
                  <span className="mr-1 text-gold-600 md:hidden">金币差</span>
                  {gapText}
                </span>
              </div>
            )
          })}
        </div>
      </section>

      {/* ── 三位竞争船长：脸比数字更快被认出来 ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {rivals.map(r => {
          const badge = STYLE_BADGE[r.style]
          const portrait = rivalPortrait(r.id)
          const rk = board.find(x => x.item.key === r.id)
          const items = [
            { k: '金', n: rk?.goldRank ?? 0 },
            { k: '声', n: rk?.fameRank ?? 0 },
            { k: '探', n: rk?.portsRank ?? 0 },
          ]
          return (
            <div key={r.id} data-testid={`rival-card-${r.id}`} className="rounded-sm border border-gold-700/25 bg-black/20 p-3">
              <div className="flex items-start gap-3">
                {portrait && (
                  <img
                    src={portrait}
                    alt=""
                    aria-hidden="true"
                    className="w-14 h-[72px] object-cover object-top rounded-sm shrink-0"
                    style={{
                      // 与港口面板的立绘同一套装裱：1px 金线 + 2px 暗卡纸 + 内侧暗角
                      boxShadow:
                        'inset 0 0 0 1px rgba(206,172,108,0.6), inset 0 0 0 2px rgba(18,12,5,0.88), 0 1px 4px rgba(0,0,0,0.5)',
                    }}
                    onError={(e) => { e.currentTarget.style.visibility = 'hidden' }}
                  />
                )}
                <div className="flex-1 min-w-0">
                  {/*
                    844 两列卡时文字区只剩 ~238px，称号徽标是 shrink-0，
                    把「“黑帆”杰克」挤到 56px、显示成「“黑…」——名字被缩写，
                    而这一页正是"认人"的页。允许徽标折到下一行，名字不截。
                  */}
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <span className="min-w-0 text-gold-200 font-serif text-sm">{r.name}</span>
                    <span className={`shrink-0 text-xs font-serif px-1.5 py-0.5 rounded border ${badge.cls}`}>
                      {r.title} · {badge.label}
                    </span>
                  </div>
                  {/*
                    卡里只写**三项各自的座次**，不重复座次表里的数字：
                    表回答"多少"，卡回答"这人哪项强"。
                  */}
                  <div className="mt-2 flex items-center gap-2 text-xs font-serif">
                    {items.map(it => (
                      <span
                        key={it.k}
                        className={`px-1.5 py-0.5 rounded-sm border tabular-nums
                          ${it.n === 1
                            ? 'border-gold-500/60 bg-gold-700/20 text-gold-200'
                            : 'border-gold-700/30 text-gold-600'}`}
                      >
                        {it.k} 第 {it.n}
                      </span>
                    ))}
                    {/*
                      原来写「共 4」——同一页页头已经有「4 位船长」，这个 4 没有名词，
                      读起来像"共 4 次 / 共 4 项"。补上单位，让它说的是"这一榜共几个人"。
                    */}
                    <span className="ml-auto text-gold-600">共 {total} 人</span>
                  </div>
                </div>
              </div>
              <p className="text-gold-500 text-xs font-serif mt-2.5 leading-relaxed">「{r.lastAction}」</p>
            </div>
          )
        })}
      </div>

      {/* ── 酒馆里传的话 ── */}
      <div>
        {/* 裸数字必须有单位：这一格原来只写「0」，读不出是"0 条"还是"0 天" */}
        <PageSection title="酒馆里传的话" right={`${news.length} 条`} />
        <div className="mt-2" />
        {news.length === 0 ? (
          <Empty>还没人提起这一代的船长。等几天，传闻自己会飘过来。</Empty>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-1.5">
            {[...news].reverse().slice(0, 14).map(n => {
              const rival = rivals.find(r => r.id === n.rivalId)
              return (
                <div key={n.id} className="rounded-sm border border-gold-700/20 border-l-2 border-l-gold-700/60 bg-black/15 px-3 py-2">
                  <div className="flex items-center justify-between mb-0.5">
                    <span className="text-gold-500 text-xs font-serif">{rival?.name ?? '某位船长'}</span>
                    <span className="text-gold-600 text-xs font-serif tabular-nums">第 {n.day} 天</span>
                  </div>
                  <p className="text-gold-400 t-body font-serif leading-snug">{n.text}</p>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/*
        ── 你会被记成哪种船长 ──
        【为什么这一页需要有它】取向值（`notoriety`）从第 29 轮起就在累积：
        每个两难选项都会往某一轴加 1（events.ts 里 30 多处 `notoriety:{...}`）。
        但玩家只在**舰队面板**上看到最终的称号 —— 中途是完全看不见的，
        于是"我这一路选了什么"没有回看的地方，称号也像是凭空掉下来的。

        这里给五条并排的路，每条走到头就是那个称号（`TITLES.threshold`）。
        三条规则：
        · 只说"再走一格"，不写"好结局概率+4%"那种没实现的承诺（titles.ts 的教训）；
        · 主导轴（`dominantAxis`）只标一个「正在成为」，不替他算加权；
        · 一格都没走时明说"还没定"——不编造一个默认性格。
      */}
      <section data-testid="captain-leanings" className="pt-2">
        <PageSection
          title="你会被记成哪种船长"
          hint="每个两难选择往某一栏里加一格"
          right={leadTitle ? `正在成为 · ${leadTitle.name}` : '还没定'}
        />
        <p className="text-gold-500 font-serif t-caption mb-3">
          后世的记载只留一条。你还能改。
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-2">
          {TITLES.map(t => {
            const v = notoriety[t.axis] ?? 0
            const done = v >= t.threshold
            const isLead = lead?.axis === t.axis && lead.value > 0
            return (
              <div
                key={t.id}
                data-testid={`leaning-${t.axis}`}
                data-done={done ? '1' : '0'}
                data-lead={isLead ? '1' : '0'}
                data-value={v}
                className={`rounded-sm border px-3 py-2.5 transition-colors ${
                  done
                    ? 'border-gold-600/60 bg-gold-700/15'
                    : isLead
                      ? 'border-gold-600/40 bg-black/20'
                      : 'border-gold-700/20 bg-black/15'
                }`}
              >
                <div className="flex items-center gap-2">
                  {/*
                    称号徽记（2026-12-07）：56px 黄铜浮雕，与勋章同一套语言、不带绶带。
                    未得的用 grayscale + 压暗 —— 与成就墙同一套判据（形状还在，
                    只是褪色），所以"我离哪一枚最近"一眼就看得出来。
                    图挂了就整块撤掉（onError），退回成纯文字卡，不留一个空洞。
                  */}
                  <img
                    src={titleArt(t.id)}
                    alt=""
                    aria-hidden="true"
                    data-testid={`title-art-${t.id}`}
                    loading="lazy"
                    decoding="async"
                    className={`h-14 w-14 shrink-0 object-contain transition-[filter,opacity] ${
                      done ? '' : 'opacity-45 grayscale'
                    }`}
                    onError={e => { (e.currentTarget as HTMLImageElement).style.display = 'none' }}
                  />
                  <div className="flex min-w-0 flex-1 items-baseline justify-between gap-1">
                    <span className={`font-serif t-body truncate ${done ? 'text-gold-200' : 'text-gold-400'}`}>
                      {t.name}
                    </span>
                    <span className={`shrink-0 text-xs font-serif tabular-nums ${done ? 'text-gold-300' : 'text-gold-600'}`}>
                      {done ? '已成' : `${v}/${t.threshold}`}
                    </span>
                  </div>
                </div>
                {/* 点阵：一格 = 一次选择。满格即授称号，比"还差 2"更快读。 */}
                <div className="flex gap-1 mt-1.5" aria-hidden="true">
                  {Array.from({ length: t.threshold }).map((_, i) => (
                    <span
                      key={i}
                      className={`h-1.5 flex-1 rounded-full ${
                        i < v
                          ? done ? 'bg-gold-300' : 'bg-gold-500'
                          : 'bg-black/45 ring-1 ring-inset ring-gold-700/40'
                      }`}
                    />
                  ))}
                </div>
                <p className={`mt-1.5 t-caption font-serif leading-snug ${done ? 'text-gold-500' : 'text-gold-600'}`}>
                  {t.effect}
                </p>
              </div>
            )
          })}
        </div>
      </section>
    </div>
  )
}

/* ────────────────────────── 小件 ────────────────────────── */

/*
 * 任务页的三段（眼下能接 / 手上这单 / 还没到火候）。
 *
 * 【为什么它不再自己画一套标题】这里是全书唯一还在用 18px 段落标题的地方 ——
 * 而 18px 在这一册里是**页头**的字号（记事 / 已点亮 / 已得 / 座次）。
 * 于是"任务"这一页的段落比别的页大一号，翻页时层级会跳。
 * 现在它只是 PageSection 的薄壳：13px + 底部金线 + 计数在右端。
 * 卡片里的 15px 委托名才是内容，段落只是标签 —— 标签比内容小是对的。
 */
function Section({ title, count, hint, children }: {
  title: string; count?: number; hint?: string; children: React.ReactNode
}) {
  return (
    <section>
      <PageSection
        title={title}
        hint={hint}
        right={count === undefined ? undefined : `${count}`}
      />
      <div className="mt-2.5 space-y-2">{children}</div>
    </section>
  )
}

function Row({ children, dim }: { children: React.ReactNode; dim?: boolean }) {
  return (
    <div className={`flex items-center gap-4 rounded-sm border px-4 py-3
      ${dim ? 'border-gold-700/15 bg-black/10' : 'border-gold-700/25 bg-black/20'}`}>
      {children}
    </div>
  )
}

function Tag({ children }: { children: React.ReactNode }) {
  return (
    <span className="shrink-0 px-1.5 py-0.5 rounded-sm border border-gold-700/40 text-xs font-serif text-gold-500">
      {children}
    </span>
  )
}

function Reward({ gold, fame }: { gold: number; fame?: number }) {
  return (
    <div className="mt-1.5 flex items-center gap-3 text-xs font-serif text-gold-400">
      <span className="font-mono tabular-nums">{gold} 金</span>
      {!!fame && <span className="font-mono tabular-nums">+{fame} 声望</span>}
    </div>
  )
}

/**
 * 「这一趟要跑多远、要几天」—— 可接的委托卡专用。
 *
 * 【为什么非报不可】赏金 900 金去马六甲是 12 天，赏金 900 金去澳门是 27 天，
 * 而在卡上这两张长得**一模一样**：标题、说明、赏金、接下。
 * 于是"值不值得为它跑一趟"这个唯一的决策，卡上没有任何一个数字能回答 ——
 * 玩家要么背下 21 个港的距离，要么瞎点。同一条页面上，「第 N 天 · 在X接」
 * 已经在帮他排"哪趟能顺路接"，却没有一处告诉他"接了要走多久"。
 *
 * 【为什么必须是这两个函数】航程与天数在全项目只有一处算法：
 * `routeFacts`（避陆后的真实弧长）与 `voyageDays`（含天候与军官）。
 * 出航计划面板的「航程 2903 海里 · 约 17 天可达」就是它们算的。
 * 卡上另算一个数，必然出现"卡上写 12 天、点进面板写 17 天"——
 * 这正是第 33 轮掮客卡抓到的那个 bug（当时卡片用不含天候的 calculateSailingDays）。
 *
 * 【几何没就绪时一个数都不报】海陆掩码是异步加载的，它到位之前 `getRouteGeometry`
 * 退化成大圆直线：埃尔米纳 → 里斯本 会报 2157 海里（横穿撒哈拉），
 * 真值是绕开陆地的 2903 海里，差 35%。宁可让这一行只剩「目的地 马六甲」，
 * 也不报一个少 35% 的里程 —— 否则玩家照它备粮，到海上才发现要多走三分之一的日子。
 * 就绪后 `landDataReady` 翻真、依赖变了，自动补上真值。
 * 主屏常驻条与掮客卡是同一条规则（见 hooks/useVoyageNext、components/map/BrokerTip）。
 *
 * 【为什么从「这港」算，不是从接单港算】「眼下能接」本来就只列本港的委托
 * （筛选条件 `t.portId === fleet.currentPortId`），两个港此刻是同一个。
 * 从 `fleet.currentPortId` 取坐标，是为了让这一行在"人已经离港"时也不会报错港 ——
 * 而「手上这单」恰恰就是那个"已经离港"的场景：接了这一单跑到半路，册子里
 * 原来只写「目的地：马六甲」，不说还差多远、还要几天。玩家想确认"补给够不够撑到"
 * 只能自己开一遍出航计划。
 *
 * 【已经在目的港就不报数】同一港到同一港，routeFacts 会算出 0 海里 / 约 1 天。
 * 「约 1 天」是取整的下限，不是真的还差一天 —— 那是一个会骗人的数。
 * 到了就只剩地名，动作交给旁边那颗「交付领赏」。
 */
function LegLine({ taskId, targetPortId }: { taskId: number; targetPortId: number }) {
  const landDataReady = useMapStore(s => s.landDataReady)
  const fleet = useGameStore(s => s.fleet)
  const officers = useGameStore(s => s.officers)
  const weather = useGameStore(s => s.weather)
  const knownPassages = useGameStore(s => s.knownPassages)
  const to = ports.find(p => p.id === targetPortId)
  const here = ports.find(p => p.id === fleet.currentPortId)
  /*
   * 依赖里给 `fleet` 整个对象而不是 `fleet.day`：天数也吃船速，而船速随载重变
   * （玩家在贸易面板买一船货回来，同一趟就要多走几天）。
   * 每帧重算的风险不用担心：航行中打开册子会让主循环暂停（recordsOpen ∈ uiOpen），
   * 那时 fleet 引用本来就不再变；而且可接的委托通常只有 1~4 条。
   */
  const leg = useMemo(() => {
    if (!landDataReady || !to || !here) return null
    // 人就在目的港：0 海里 / 约 1 天 没有信息量，还会让人以为还要再走一天
    if (here.id === to.id) return null
    const facts = routeFacts(
      [here.latitude, here.longitude],
      [to.latitude, to.longitude],
      fleet.day,
      knownPassages,
    )
    return {
      nm: facts.distanceNm,
      days: voyageDays({ ...facts, fleet, officers, weather }),
    }
  }, [landDataReady, to, here, fleet, officers, weather, knownPassages])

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
 * 「这单要自带什么货」—— 可接的卡与「手上这单」共用同一行。
 *
 * 【为什么可接的卡也得写】原来只有「手上这单」写需货。于是玩家站在巴达维亚看见
 * 「东印度的账本 · 价值 3400 金 · 接下」，**接下之后才知道要自备 8 箱香料**。
 * 而这一单的全部决策恰恰是"值不值得买这批货去跑"—— 少了货量与货价，
 * 3400 就是一个悬空的数（2026-12-07 赏金按"这批货自己卖能拿多少"重定之后更是如此）。
 *
 * 【价码只在"人就在接单港"时报】「眼下能接」本来就只列本港的委托
 * （筛选条件是 `t.portId === fleet.currentPortId`），所以那里的价就是玩家**此刻**
 * 要付的价 —— 与贸易面板同一个 `selectBuyPrice`，同一个库存键，一分不差。
 * 在别处（「手上这单」跑到半路）就不报价：报的是接单港的价，人却不在那儿，
 * 那是拿一个玩家用不上的数占地方。
 *
 * 【库存 0 不报价】买不到的东西没有价。写「此港暂缺」，
 * 而不是给一个玩家按它算完账、走过去却买不成的数。
 */
function NeedsLine({ req, have, atPort }: {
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


function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-xs font-serif text-gold-600 py-4 leading-relaxed">{children}</p>
}
