import { useEffect, useState } from 'react'
import { Anchor, Compass, Flag, Lock, MapPin, ScrollText, Sparkles } from 'lucide-react'
import { useGameStore } from '@/store/useGameStore'
import { useMapStore } from '@/store/useMapStore'
import { ports } from '@/data/ports'
import { achievements, ACHIEVEMENT_GROUPS } from '@/data/achievements'
import { DEBRIS_INFO } from '@/data/debris'
import { RELICS, relicDistanceNm, relicInSeason } from '@/data/relics'
import { ALL_SEASONS } from '@/utils/season'
import { REGION_CN, countEchoes, echoDayFor } from '@/data/logbook'
import { logbookArt } from '@/data/logbookArt'
import { debrisArt, legendArt, relicArt } from '@/data/artImages'
import { clueCenter } from '@/utils/harbor'
import { legendDistanceNm, nationById, storyStep } from '@/data/nations'
import { portThumb } from '@/data/portImages'
import { atlasTally } from '@/utils/atlasProgress'
import { PageHead, PageSection } from '@/components/logbook/PageParts'
import LogbookPlate from '@/components/logbook/LogbookPlate'
import type { Port } from '@/types'
import type { DebrisKind } from '@/data/debris'

/**
 * 航海日志的三页内容：见闻 / 图鉴 / 记事（记事在 EventLog.tsx）。
 *
 * 【为什么把「见闻」放在第一页】
 * 玩家点开日志通常是刚靠岸，想看"这趟带回了什么"。
 * 把累计统计放第一页会立刻变成第二张报表——日志的价值是它不记账。
 *
 * 【为什么每个格子都能点】
 * 最初的反馈就是"点了没反应"。图鉴里未点亮的格子如果按下去毫无回执，
 * 玩家会以为是坏的。所以统一给一条详情行：要么讲这是什么，要么把地图移过去。
 */

/** 点击详情行的统一回执文案 */
function useDetail() {
  const [detail, setDetail] = useState<string | null>(null)
  return { detail, setDetail }
}

export function SightingsView() {
  const logbook = useGameStore(s => s.logbook)
  const markLogbookRead = useGameStore(s => s.markLogbookRead)
  const setActivePanel = useGameStore(s => s.setActivePanel)
  const setCenter = useMapStore(s => s.setCenter)
  const closeRecords = useMapStore(s => s.closeRecords)

  /*
   * mount 那一刻记下哪些是新的：effect 马上会把 read 标成 true，
   * 但不该让"这次刚带回的那一页"在玩家眼前瞬间失去高亮。
   */
  const [fresh] = useState(() => new Set(logbook.filter(e => !e.read).map(e => e.id)))
  useEffect(() => {
    if (logbook.some(e => !e.read)) markLogbookRead()
  }, [logbook, markLogbookRead])

  const followClue = (targetPortId: number | null) => {
    /*
     * 与岸上视角的「在地图上看看」共用 clueCenter：
     * 只把地图移过去，不替玩家出航、不承诺奖励、不设期限。
     *
     * 【必须同时退出航海志】这一页现在是整屏，`setActivePanel(null)` 只清 panel，
     * 视图还停在资料页上 —— 玩家点了"在地图上看看"，屏幕一点变化都没有，
     * 地图在整屏底下悄悄移了。这类"点了没反应"是本作最不能留的。
     */
    const center = clueCenter(targetPortId)
    if (!center) return
    setCenter(center)
    setActivePanel(null)
    // 合上整屏（不是"回海图"：岸上翻的册子，合上还该站在岸上）
    closeRecords()
  }

  return (
    <div className="space-y-2">
      {logbook.length === 0 ? (
        /* 空册子也要说清"接下来会发生什么"，不能只摆一个图标 */
        <div className="text-center py-6">
          <ScrollText size={30} className="mx-auto text-gold-500/60 mb-2" />
          <p className="text-gold-300 t-body font-serif">这本册子还是空的</p>
          {/* textWrap: balance —— 320 实测第一句断在「一句去 / 处。」，末字落单 */}
          <p className="text-gold-400 t-body font-serif mt-1 leading-relaxed"
            style={{ textWrap: 'balance' }}>
            每靠一次岸，就多一页见闻和一句去处。<br />不赶时间，也没人催。
          </p>
        </div>
      ) : (
        <>
          <PageSection
            title="见闻"
            hint="新的一页在最上面"
            right={`共 ${logbook.length} 页`}
          />

          <div className="space-y-2">
            {logbook.map((entry, idx) => {
              const isFresh = fresh.has(entry.id)
              // 旧页不改写：那句话当时确实"没人催"。只在下面补一行真实的下文，
              // 天数从应验页读（不是拿今天算），册子才不会自己改口。
              const echoDay = echoDayFor(logbook, entry.targetPortId)
              /*
               * 只有最上面那一页配画。
               *
               * 理由不是省流量，是"层级"：每页都配图会变成一本画册在滚动，
               * 反而没有重点；只给最新一页，玩家翻开就知道"这趟从哪儿回来"，
               * 往下翻是旧账，本来就只需要字。
               *
               * 72px 高是量出来的：面板内容宽约 296，296/72≈4.1:1，与港口图的
               * 3.6:1 只差一点上下裁切；再高就开始抢正文，再矮看不出是哪个城。
               */
              const art = idx === 0
                ? (entry.kind === 'legend'
                  ? legendArt(entry.id.replace(/^legend-/, ''))
                  : logbookArt(entry.portId))
                : undefined
              /*
               * 【传说页的横幅要按 16:9 走，不能套港口那条 72px】
               * 港口图是 3.6:1、横幅 296×72 是 4.1:1，只上下裁一点；
               * 传说是 16:9（1.78:1），塞进 4.1:1 等于只留 43% 的高度——
               * 归墟那个漩涡的旋心正好会被裁掉。
               * 所以传说页用满幅 16:9：那是"一幅画"，不是"一条横幅"。
               */
              const artWide = entry.kind === 'legend'
              return (
                <article
                  key={entry.id}
                  data-testid={
                    entry.kind === 'echo' ? 'echo-entry'
                      : entry.kind === 'legend' ? 'legend-entry'
                        : entry.kind === 'tribute' ? 'tribute-entry'
                          : undefined
                  }
                  className={`rounded px-2.5 py-2 border ${
                    entry.kind === 'title' || entry.kind === 'echo' || entry.kind === 'legend' || entry.kind === 'tribute'
                      ? 'border-gold-400/60 bg-gold-700/15'
                      : isFresh
                        ? 'border-gold-400/45 bg-gold-700/10'
                        : 'border-gold-700/25'
                  }`}
                >
                  {art && (
                    <div
                      className={`relative -mx-2.5 -mt-2 mb-2 overflow-hidden rounded-t-[5px] ${
                        artWide ? 'aspect-[16/9]' : 'h-[72px]'
                      }`}
                      style={{
                        // 与港口面板同一套"装裱"：外金线 + 内暗卡纸 + 内侧暗角。
                        // 不装裱的话，这张写实油画贴在羊皮纸上会读成"贴图"，
                        // 而不是"舱壁上挂着的一幅画"。
                        boxShadow:
                          'inset 0 0 0 1px rgba(206,172,108,0.5), inset 0 0 0 3px rgba(18,12,5,0.82), inset 0 0 16px rgba(0,0,0,0.42)',
                      }}
                    >
                      <img
                        src={art}
                        alt=""
                        aria-hidden="true"
                        data-testid="logbook-art"
                        className="w-full h-full object-cover"
                        style={{ objectPosition: artWide ? 'center' : 'center 42%' }}
                        onError={e => { (e.currentTarget.parentElement as HTMLElement).style.display = 'none' }}
                      />
                    </div>
                  )}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {entry.kind === 'title'
                      ? <Sparkles size={13} className="text-gold-300 shrink-0" aria-hidden="true" />
                      : entry.kind === 'echo'
                        ? <MapPin size={13} className="text-gold-300 shrink-0" aria-hidden="true" />
                        : entry.kind === 'legend'
                          /* 传说页用罗盘：它不是"到了某座港"，是"开进了那片海" */
                          ? <Compass size={13} className="text-gold-300 shrink-0" aria-hidden="true" />
                          : entry.kind === 'tribute'
                            /* 朝贡页用卷轴：一份递进市舶司的文书 */
                            ? <ScrollText size={13} className="text-gold-300 shrink-0" aria-hidden="true" />
                          : <Anchor size={13} className="text-gold-400 shrink-0" aria-hidden="true" />}
                    <h4 className="text-gold-200 text-[14px] font-serif tracking-wide">{entry.title}</h4>
                    {isFresh && (
                      <span className="text-xs text-gold-300 border border-gold-500/40 rounded px-1 leading-4">新</span>
                    )}
                    <span className="ml-auto text-gold-500 t-caption font-serif tabular-nums">第 {entry.day} 天</span>
                  </div>

                  <p className="text-gold-300 t-body font-serif leading-relaxed mt-1.5">{entry.text}</p>
                  <p className="text-gold-500 t-caption font-serif mt-1 pl-2 border-l border-gold-700/40">
                    {entry.aside}
                  </p>

                  {entry.hint && (
                    <div className="mt-2 pt-2 border-t border-gold-700/25">
                      <p className="text-gold-400 t-caption font-serif leading-relaxed">{entry.hint}</p>
                      {echoDay != null && (
                        <p data-testid="clue-fulfilled" className="text-gold-200 t-caption font-serif mt-1.5">
                          这句已应验 · 第 {echoDay} 天到的
                        </p>
                      )}
                      {entry.targetPortId != null && (
                        <button
                          type="button"
                          onClick={() => followClue(entry.targetPortId)}
                          className="mt-1.5 inline-flex items-center gap-1 t-caption font-serif text-gold-200 hover:text-gold-100 border border-gold-600/40 rounded px-2 py-1 press"
                        >
                          <MapPin size={12} aria-hidden="true" />
                          在地图上看看
                        </button>
                      )}
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

/**
 * 图鉴的一格：视觉可以分大小，命中区域统一 ≥40px。
 *
 * 【heard 是"双轨"的分界】没找到的东西不是一回事：
 *   · 港口、成就、漂流物、遗物 —— 玩家**没见过**，名字必须藏起来（`？`），
 *     否则等于剧透"西边还有个岛"；
 *   · 传说 —— 开局在国别介绍里就**听说过**它（`rumor`），地图上还钉着一个标记。
 *     这时候再把它写成 `？`，等于把玩家已经知道的事瞒起来。
 * 所以 `heard` 的格子：名字照写、状态写"还没到过那片海"，图标用罗盘不用锁。
 */
function AtlasCell({
  label, sub, found, onClick, icon, heard = false, testId,
}: {
  label: string
  sub: string
  found: boolean
  onClick: () => void
  icon?: React.ReactNode
  /** 玩家已经听说过它（传说）：名字照写，只是标"未寻见" */
  heard?: boolean
  /** 给 e2e 一个能精确命中的把手（未发现的格都是「区域 · 还没见过」，靠文字定位会撞车） */
  testId?: string
}) {
  const showName = found || heard
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={found ? label : heard ? `${label} · ${sub}` : `${sub} · 还没见过`}
      data-found={found ? '1' : '0'}
      data-testid={testId}
      className={`min-h-[44px] w-full text-left rounded px-2 py-1.5 border press transition-colors ${
        found
          ? 'border-gold-500/45 bg-gold-700/15 hover:bg-gold-700/25'
          : heard
            ? 'border-gold-600/40 bg-black/20 hover:border-gold-500/60'
            : 'border-gold-700/25 hover:border-gold-600/40'
      }`}
    >
      <span className="flex items-center gap-1.5">
        <span className={`shrink-0 ${found ? 'text-gold-300' : heard ? 'text-gold-400' : 'text-gold-500/70'}`}>
          {found || heard ? (icon ?? <Compass size={13} />) : <Lock size={13} />}
        </span>
        <span className={`t-caption font-serif truncate ${found ? 'text-gold-200' : heard ? 'text-gold-300' : 'text-gold-500'}`}>
          {showName ? label : '？'}
        </span>
      </span>
      <span className="block text-xs font-serif text-gold-500 mt-0.5 truncate">{sub}</span>
    </button>
  )
}

/**
 * 图鉴里"有画"的那种格：一张图 + 一行名 + 一行注。
 *
 * 【为什么单开一个组件，不往 AtlasCell 里加个 art 参数】
 * AtlasCell 是一行「13px 图标 + 名字 + 注」，高度 44px；
 * 这里要的是「64px 物件 + 名字 + 注」，是**卡**不是行。
 * 硬塞进同一个组件，等于让所有格子都跟着长高 —— 成就、区域那些格子
 * 本来就不需要画（它们代表"一类"，没有具体物件可画）。
 *
 * 【没拾到的格子不显示图】
 * 遗物/漂流物在册子里是"你见过没有"的问题，不是线索题。
 * 提前把图漏出来，等于把"海面上那根白骨长什么样"先剧透了，
 * 而它本来该在你开过去、看见它的那一秒才第一次出现。
 * 所以未拾到只留一个同样大小的暗位 + 锁 —— 格子高度不变，
 * 拾到之后是从"空位"变成"画"，不是整页重排。
 *
 * 【尺寸】遗物 64px、漂流物 56px（素材按 2 倍落盘，见 scripts/batch06_to_webp.mjs）。
 * 传说不走这个格子 —— 它是整幅插画，见下面 LegendCard。
 */
function AtlasArtCell({
  label, sub, found, art, heard = false, onClick, testId, px = 64,
}: {
  label: string
  sub: string
  found: boolean
  art?: string
  heard?: boolean
  onClick: () => void
  testId?: string
  px?: number
}) {
  const showName = found || heard
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={found ? label : heard ? `${label} · ${sub}` : `${sub} · 还没见过`}
      data-found={found ? '1' : '0'}
      data-testid={testId}
      className={`w-full overflow-hidden rounded border text-left press transition-colors ${
        found
          ? 'border-gold-500/45 bg-gold-700/15 hover:bg-gold-700/25'
          : heard
            ? 'border-gold-600/40 bg-black/20 hover:border-gold-500/60'
            : 'border-gold-700/25 hover:border-gold-600/40'
      }`}
    >
      <span
        className="relative flex w-full items-center justify-center overflow-hidden bg-black/35"
        style={{ height: px }}
      >
        {found && art ? (
          <img
            src={art}
            alt=""
            aria-hidden="true"
            data-testid="atlas-art"
            loading="lazy"
            decoding="async"
            className="h-full w-auto max-w-full object-contain"
            style={{ height: px - 8 }}
            onError={e => { (e.currentTarget.style.display = 'none') }}
          />
        ) : (
          <Lock size={found ? 13 : 15} className="text-gold-500/50" aria-hidden="true" />
        )}
      </span>
      <span className="block px-2 py-1.5">
        <span className={`block t-caption font-serif truncate ${found ? 'text-gold-100' : heard ? 'text-gold-300' : 'text-gold-500'}`}>
          {showName ? label : '？'}
        </span>
        <span className="block text-xs font-serif text-gold-500 mt-0.5 truncate">{sub}</span>
      </span>
    </button>
  )
}

/**
 * 图鉴的传说格：横幅大卡（图在左，名在右）。
 *
 * 【为什么它不能和遗物一样做成小方格】
 * 传说的素材是 640×360 的整幅插画（`assets/legends/`），
 * 而遗物/漂流物是 128 的画布图标。第一版把它也塞进 4 列网格里，
 * 一格只有 244px 宽 —— 16:9 落到 244×137，一张横构图的插画缩成了邮票，
 * 画的是什么根本看不出，"应验了"这件事反而比一句文字还没有分量。
 * 量的数：1440 宽下 244×137；手机 390 下更小。
 * 所以它是这一页唯一破格的元素：横向卡片，图占 46%、按 16:9 自己定高。
 *
 * 【为什么未应验时连图框都不留】
 * 别的格子未拾到是"同样大小的暗位 + 锁"，因为格子高度不变才不会重排。
 * 这里反过来：给一张空画框等于在册子里摆一块 500×280 的空白，
 * 比不摆更难看；而传说"没寻见"本来就只需要一行字（名字从一开始就写着）。
 * 所以未应验 = 纯文字行，应验后才长出画来。
 */
function LegendCard({
  id, name, sub, note, found, art, onClick,
}: {
  id: string
  name: string
  sub: string
  note?: string
  found: boolean
  art?: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={found ? `${name} · 已应验` : `${name} · 还没应验`}
      data-found={found ? '1' : '0'}
      data-testid={`atlas-legend-${id}`}
      className={`flex w-full flex-col overflow-hidden rounded border text-left press transition-colors sm:flex-row ${
        found
          ? 'border-gold-500/45 bg-gold-700/15 hover:bg-gold-700/25'
          : 'border-gold-600/40 bg-black/20 hover:border-gold-500/60'
      }`}
    >
      {found && art && (
        <span className="relative block aspect-[16/9] w-full shrink-0 overflow-hidden bg-black/35 sm:w-[46%]">
          <img
            src={art}
            alt=""
            aria-hidden="true"
            data-testid="atlas-art"
            loading="lazy"
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover"
            onError={e => { (e.currentTarget.style.display = 'none') }}
          />
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col justify-center gap-1 px-3 py-3">
        <span className="flex items-center gap-1.5">
          {!found && <Lock size={13} className="shrink-0 text-gold-500/50" aria-hidden="true" />}
          <span className={`truncate font-serif t-body ${found ? 'text-gold-100' : 'text-gold-300'}`}>{name}</span>
        </span>
        <span className="font-serif t-caption text-gold-500">{sub}</span>
        {/*
          已应验时把"当时那句话"也放进卡里（两行截断）。
          【为什么】图占 46%，右半边如果只放名字和一行副标题，
          在 1080 正文里就是一大片空铜板 —— 量的数：右栏 560×258 只有两行字。
          这句话本来就是应按验后该读到的原文（点开回执是全文），放在这里不算剧透。
        */}
        {note && (
          <span className="line-clamp-2 font-serif t-body leading-snug text-gold-400">{note}</span>
        )}
      </span>
    </button>
  )
}

/**
 * 图鉴的港口格：一张画 + 一行字。只用于**已经靠过岸**的港口。
 *
 * 【为什么港口格与别的格长得不一样】遗物、漂流物、成就问的是"有没有这件东西"
 * ——一个图标一格就够。港口问的是"那片岸长什么样"，而项目里已经有 17 张
 * 港口场景图。只写「⚓ 马六甲 / 东方」，21 个格子排下来就是一本通讯录，
 * 这就是册子「整屏了但里面还是表格」的那种没意思。
 *
 * 【为什么没靠过的港不进这里】带图等于把"那边是座什么样的城"提前给了。
 * 它们留在下面一组小格里（见 AtlasView 的港口段）。
 *
 * 【图是缩略图不是原图】见 data/portImages 的 portThumb：一张大图
 * 150~390KB，21 格就是 3.6MB；小图全 17 张共 293KB。
 */
function PortAtlasCard({ port, onClick }: { port: Port; onClick: () => void }) {
  const src = portThumb(port.id)
  const region = REGION_CN[port.region] ?? ''
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={port.nameCn}
      data-testid={`atlas-port-${port.id}`}
      className="w-full overflow-hidden rounded border border-gold-500/45 bg-gold-700/10 text-left press transition-colors hover:border-gold-400/70"
    >
      <span className="relative block aspect-[16/9] w-full overflow-hidden bg-black/40">
        {src && (
          <img
            src={src}
            alt={port.nameCn}
            loading="lazy"
            decoding="async"
            data-testid={`atlas-port-img-${port.id}`}
            className="h-full w-full object-cover"
          />
        )}
      </span>
      <span className="flex items-baseline gap-1.5 px-1.5 py-1">
        <Anchor size={11} className="shrink-0 text-gold-300" aria-hidden="true" />
        {/*
          【卡名要比地区大一号】原来港名与地区同为 12px，只靠颜色分 —— 图鉴是全站
          12px 占比最高的一屏（实测 84% 的汉字），"这是哪座港"和"它在哪个海域"
          读起来是同一层。xl 起（4 列、每格 246px 宽）名提到 14px；
          手机不动 —— 390 下两列每格 172，长港名（韦拉克鲁斯）再大就要截断。
        */}
        <span className="t-caption xl:text-[14px] font-serif truncate text-gold-200">{port.nameCn}</span>
        <span className="ml-auto shrink-0 text-xs font-serif text-gold-500">{region}</span>
      </span>
    </button>
  )
}

/*
 * 这一段原来自己画标题：13px + **没有线**，而成就页同一级的标题是 13px + 底线。
 * 现在统一走 PageSection（与任务/成就/船长三页同一套）——
 * 见 logbook/PageParts：全册两级标题只有那两个组件。
 */
function SectionTitle({ children, right, className = '!mt-7' }: {
  children: React.ReactNode
  right?: string
  className?: string
}) {
  return (
    <div className={className}>
      <PageSection title={children} right={right} />
    </div>
  )
}

/**
 * 图鉴的列网格。
 *
 * 【为什么只能有一个】实测（DOM）：同一页里航路是 3 列 329px、传说是 2 列 497px、
 * 其余五段是 4 列 246px —— 一页三套列宽，"格子"这件事就不成立了。
 * 图鉴的全部意义是"同一批格子，点亮了哪些"，格子必须等大。
 * 手机上 3 列（246 在 390 屏里太窄，读不出港名），桌面 4 列。
 *
 * 【420 以下必须 2 列】三列时每格 390 下只有 ~112px：
 * 「⚓ 韦拉克鲁斯 欧洲」要 ~113px，港名被压到 40px（实测 60>40）——
 * 已点亮的那一格反而读不出是哪座港。320 的 88px 更糟（48>28）。
 * 2 列时每格 ~140~172px，港名与地区都完整；420 以上再回到 3 列。
 */
const ATLAS_GRID = 'grid grid-cols-2 min-[420px]:grid-cols-3 xl:grid-cols-4 gap-1.5'

/**
 * 图鉴里「港口」一段的海域陈列顺序 = `REGION_CN` 的键顺序（加勒比 / 欧洲 / 非洲 / 东方）。
 * 未点亮的格子按它分组后再按 id 排：副标题是海域名，交错排列时同一个标签隔一格就断一次，
 * 等于没标（成就那一段早就按"墙"排过，港口这一段 2026-12-08 才补上）。
 */
const REGION_ORDER = Object.keys(REGION_CN) as (keyof typeof REGION_CN)[]

export function AtlasView() {
  const discoveredPorts = useGameStore(s => s.discoveredPorts)
  const earned = useGameStore(s => s.achievements)
  const collected = useGameStore(s => s.collectedDebris)
  const collectedRelics = useGameStore(s => s.collectedRelics)
  const collectedLegends = useGameStore(s => s.collectedLegends)
  const shipPosition = useGameStore(s => s.shipPosition)
  const logbook = useGameStore(s => s.logbook)
  const setActivePanel = useGameStore(s => s.setActivePanel)
  const setCenter = useMapStore(s => s.setCenter)
  const closeRecords = useMapStore(s => s.closeRecords)
  const { detail, setDetail } = useDetail()

  const gotPorts = new Set(discoveredPorts)
  const gotAchievements = new Set(earned)
  const gotDebris = new Set(collected)
  const gotRelics = new Set(collectedRelics)
  const gotLegends = new Set(collectedLegends ?? [])
  /*
   * 航路：只有选了国别的这一局才有。老存档 / 参观模式 `nation` 是 null，
   * 这一段就整块不出现 —— 缺省不显示，好过显示一个空的三格。
   */
  const nation = useGameStore(s => s.nation)
  const storyDone = useGameStore(s => s.storyDone)
  const gotStory = new Set(storyDone ?? [])
  const routesNation = nationById(nation)
  const step = storyStep(nation, storyDone ?? [])
  const storyLen = nation ? routesNation.story.length : 0
  // 航季：图鉴要如实标「此季在 / 此季不在」
  const day = useGameStore(s => s.fleet.day)
  const debrisKinds = Object.keys(DEBRIS_INFO) as DebrisKind[]

  /*
   * 「已点亮」的口径只有一处实现（utils/atlasProgress）：
   * 侧栏徽标与页头必须给出同一个数，否则就是"左边 1/21、右边 1/51"。
   */
  const { lit: litCount, total: totalCount } = atlasTally({
    discoveredPorts,
    achievements: earned,
    collectedDebris: collected,
    collectedRelics,
  })

  return (
    <div className="space-y-2">
      {/* 只给一个"点亮了多少"的完成感，不做进度考核、不写任何差额计算 */}
      {/* 页头：与记事/已得/座次同一个字号、同一条底线、计数同落右端 */}
      <PageHead
        title="已点亮"
        right={`${litCount} / ${totalCount} 格`}
        note="缺的格子慢慢来"
        mark={<LogbookPlate tab="atlas" />}
      />

      {/*
        【航路】三段是**国别故事线**（见 data/nations 的 story）：
        每一格是一个目的地港，走到那一格才点亮；点已点亮的那格，它会说出当时那句话。
        把故事线放进册子而不是飘在屏幕上，是因为它的性质与遗物、成就一样——
        "这一局我真的做过"。
      */}
      {nation && (
        <>
          <SectionTitle right={`${step}/${storyLen}`}>航路</SectionTitle>
          <div className={ATLAS_GRID}>
            {routesNation.story.map((c, i) => {
              const got = gotStory.has(c.id)
              const port = ports.find(p => p.id === c.portId)
              return (
                <AtlasCell
                  key={c.id}
                  label={c.name}
                  /* 格子只有三列宽（约 170px）：「第 N 段 · 港口」会被截成
                     「第 1 段 · 马…」，所以副标题只放目的地港名（4 字内一定放得下），
                     段号与来历放到点击后的详情行里 */
                  sub={port?.nameCn ?? ''}
                  found={got}
                  icon={<Flag size={13} />}
                  onClick={() => setDetail(
                    got
                      ? c.line
                      : `第 ${i + 1} 段：${c.name}（${port?.nameCn ?? '那座港'}）。开过去，靠上码头才算过。`,
                  )}
                />
              )
            })}
          </div>
        </>
      )}

      {/*
        【传说】国别故事线是"走到哪"，传说是"听说过什么"。
        这两件事在玩家脑子里是一起的（同一个国别介绍里说出来的），
        所以在册子里也挨着放。

        【为什么它不并进上面那个"已点亮 N / M 格"】那一行数的是**可收集的格子**；
        传说每国只有一条、且"没寻见"时名字也必须写出来（见 AtlasCell 的 heard），
        与"藏起名字的格子"不是一类。航路也是这样处理的（自己带 3 段的进度）。
        判据：全局那一行只数 ports/achievements/debris/relics，不数 legend。
      */}
      {nation && (
        <>
          <SectionTitle right={gotLegends.has(routesNation.legend.id) ? '已应验' : '未应验'}>传说</SectionTitle>
          <LegendCard
            id={routesNation.legend.id}
            name={routesNation.legend.name}
            art={legendArt(routesNation.legend.id)}
            sub={gotLegends.has(routesNation.legend.id)
              ? `传说 · ${routesNation.short}人说的那件事，你亲眼见到了`
              : '传说 · 还没到过那片海'}
            note={gotLegends.has(routesNation.legend.id) ? routesNation.legend.line : undefined}
            found={gotLegends.has(routesNation.legend.id)}
            onClick={() => {
              const lg = routesNation.legend
              if (gotLegends.has(lg.id)) {
                /*
                 * 【已应验的传说：翻到那句话，而不是关掉册子】
                 * 原来这里和港口/遗物一样 closeRecords()——册子一关，
                 * 刚写进 detail 的那句原文跟着整页卸载，玩家点了只看见
                 * 海图挪了一下，"当时那句话"根本没出现（e2e 两条红）。
                 * 传说这一格的价值就是那句原文，所以停在册子里读，
                 * 海图中心也一起挪过去，合上册子人已经在那片海。
                 */
                setDetail(lg.line)
                setCenter([lg.lat, lg.lng])
                return
              }
              /*
               * 没应验的传说：给**真实距离**并把海图挪过去，但不关册子
               * （与未拾到的遗物同一套回执，见下方 relic 分支）。
               * 距离是玩家判断"这趟值不值得绕"的那个数，必须给。
               */
              const pos = shipPosition
              const nm = pos ? Math.round(legendDistanceNm(pos[0], pos[1], lg)) : null
              setDetail(nm != null
                ? `传说还在那片海上。离你 ${nm.toLocaleString('zh-CN')} 海里。`
                : '传说还在那片海上——开过去，进 90 海里就能看见。')
              setCenter([lg.lat, lg.lng])
            }}
          />
        </>
      )}

      {/*
        【港口分成两段：靠过的岸带画，没靠过的只占一行】
        21 个格子全部做成 16:9 大卡时，未发现的那 13 个就是 13 块同样大小的
        暗格 —— 一屏里六成面积是空的，翻起来像看一张"还没下载完"的列表。
        已靠过的岸才配得上那格画（这是玩家真的看见过的地方），
        没靠过的仍旧是一行小格，与下面的成就、遗物同一密度。
        光标那一行的总数（8/21）数的是全部港口，不是画廊里那几张。

        【2026-12-08：未点亮的格子按海域排，并在上面给一行「每个海域点亮了几个」】
        原来这 20 格按 `ports` 表的原始顺序排，副标题是海域名，于是网格读出来是
        「加勒比 / 加勒比 / 欧洲 / 加勒比 / 欧洲 / 非洲 …」——**同一个标签隔一格就断一次，
        等于没标**。这正是成就那一段早就修过的同一个问题（见下方"按墙排序"的注释），
        港口这一段的排序当时漏了。
        排序不改任何判定，只改陈列顺序；海域进度那一行回答的是"我还差多少"，
        这是图鉴作为收集册唯一该给的压力，且它不给任何"往哪开"的指引
        （与「不去也没关系」同一立场）。
      */}
      <SectionTitle right={`${discoveredPorts.length}/${ports.length}`}>港口</SectionTitle>
      {discoveredPorts.length > 0 && (
        <div className={ATLAS_GRID}>
          {ports.filter(p => gotPorts.has(p.id)).map(p => (
            <PortAtlasCard
              key={p.id}
              port={p}
              onClick={() => {
                setCenter([p.latitude, p.longitude])
                setActivePanel(null)
                closeRecords()
              }}
            />
          ))}
        </div>
      )}
      {ports.some(p => !gotPorts.has(p.id)) && (
        <>
          <p className="!mt-5 text-gold-600 t-caption font-serif">
            还没靠过的岸 · 去了自然就点亮，不去也没关系
          </p>
          {/*
            【一个海域一个块，块头带本海域的点亮进度】
            只按海域排序还不够：四列网格是连续流，第二行照样会读成
            「加勒比 · 加勒比 · 加勒比 · 欧洲」—— 边界落在行中间，分组等于没分。
            现在每个海域自己一块，块头写「加勒比 · 已点亮 0 / 7」：
            玩家问的是"这片海我还差几个"，而 20 个一模一样的「？」回答不了这个问题。
            进度只写"已点亮 / 总数"，不再写"还剩 N 座" —— 剩下的就是下面那些格子，
            把 7−0 再算一遍印出来，等于让玩家做一次没必要的算术。
          */}
          {REGION_ORDER.map((r) => {
            const all = ports.filter(p => p.region === r)
            const missing = all.filter(p => !gotPorts.has(p.id)).sort((a, b) => a.id - b.id)
            if (missing.length === 0) return null
            const lit = all.length - missing.length
            return (
              <div key={r} data-testid={`atlas-region-${r}`} data-got={lit} data-all={all.length}>
                <p className="!mt-3 mb-1 flex items-baseline gap-2 t-caption font-serif">
                  <span className="text-gold-300 tracking-[0.1em]">{REGION_CN[r] ?? r}</span>
                  <span className="text-gold-500">已点亮</span>
                  <span className="tabular-nums">
                    <span className={lit > 0 ? 'text-gold-200' : 'text-gold-400'}>{lit}</span>
                    {/* 分隔符降到 gold-600：gold-700(#8a6c2a) 在深底上只有 3.7:1，
                        撞对比度 AA 4.5（对照度审计实测 3.68 / 3.75 两段）。
                        gold-600 实测 5.8:1，仍比「已点亮」(gold-500) 暗一档。 */}
                    <span className="text-gold-600"> / </span>
                    <span className="text-gold-400">{all.length}</span>
                  </span>
                </p>
                <div className={ATLAS_GRID}>
                  {missing.map((p) => (
                    <AtlasCell
                      key={p.id}
                      label={p.nameCn}
                      /*
                       * 副标题原来只写海域名 —— 分块之后块头已经写着「加勒比」，
                       * 格子里再写 7 遍同一个词，就是项目里批评过的那种噪点
                       * （成就那 17 格曾经 17 次写「成就」）。改成**这片海里的第几座**：
                       * 一格一个身份，册子读起来才是"还差几格"，不是七块一样的灰。
                       *
                       * 序号取的是**这个海域全表**里的位置，不是"未点亮列表"里的位置：
                       * 欧洲已点亮第 1 座，剩下四格若标成「第 1~4 座」，屏上的数就与
                       * 实际不符（真实是第 2~5 座）。空出来的号本身就是"这座已经有了"。
                       */
                      sub={`${REGION_CN[p.region] ?? ''} · 第 ${all.findIndex(x => x.id === p.id) + 1} 座`}
                      found={false}
                      testId={`atlas-unfound-${p.id}`}
                      icon={<Anchor size={13} />}
                      onClick={() => setDetail(
                        `${REGION_CN[p.region] ?? '那片海'}还有没靠过的岸。去了自然就点亮，不去也没关系。`,
                      )}
                    />
                  ))}
                </div>
              </div>
            )
          })}
        </>
      )}

      <SectionTitle right={`${earned.length}/${achievements.length}`}>成就</SectionTitle>
      <div className={ATLAS_GRID}>
        {/*
          按墙（group）排序再看：格子的副标题现在是分组名，
          不排序的话网格里是「商路 / 航速 / 见闻 / 商路」交错 ——
          同一个标签隔一格就断一次，等于没标。
          排序只改**陈列顺序**，不改任何判定（成就本身没有先后）。
        */}
        {[...achievements]
          .sort((a, b) => ACHIEVEMENT_GROUPS.findIndex(g => g.key === a.group)
            - ACHIEVEMENT_GROUPS.findIndex(g => g.key === b.group))
          .map(a => {
          const Icon = a.icon
          return (
            /*
             * 副标题原来写死「成就」—— 17 个格子、17 次同一个词，
             * 而上面那行段落标题本来就写着「成就」。重复 17 遍的标签不是信息，是噪点。
             * 换成**它属于哪一面墙**（商路 / 航速 / 见闻）：未点亮的格子也能看出
             * "这一类我一件都没拿到"，而不是一片一模一样的"？成就"。
             */
            <AtlasCell
              key={a.id}
              label={a.title}
              sub={ACHIEVEMENT_GROUPS.find(g => g.key === a.group)?.label ?? '成就'}
              found={gotAchievements.has(a.id)}
              icon={<Icon size={13} />}
              onClick={() => setDetail(gotAchievements.has(a.id) ? a.description : '还没发生的事，册子先空着一格。')}
            />
          )
        })}
      </div>

      <SectionTitle right={`${collected.length}/${debrisKinds.length}`}>海上拾遗</SectionTitle>
      <div className={ATLAS_GRID}>
        {debrisKinds.map(kind => (
          /*
           * 2026-12-07：四个格子原来是同一个 Package 图标 —— 桶、箱、钱、瓶
           * 长得一模一样，玩家捞到第四种也看不出是新东西。换成真图（56px）。
           */
          <AtlasArtCell
            key={kind}
            testId={`atlas-debris-${kind}`}
            label={DEBRIS_INFO[kind].label}
            sub="漂流物"
            found={gotDebris.has(kind)}
            art={debrisArt(kind)}
            px={56}
            onClick={() => setDetail(gotDebris.has(kind) ? DEBRIS_INFO[kind].hint : '海面上还会漂来东西，看见捞起来就是。')}
          />
        ))}
      </div>

      {/*
        海上遗物：历史与神话在册子里的位置。
        点开写的是那件东西的来历（note），不是一段通用说明——
        没拾到的格子只说一句"还没路过那里"，不剧透、也不催促。
      */}
      <SectionTitle right={`${gotRelics.size}/${RELICS.length}`}>海上遗物</SectionTitle>
      <div className={ATLAS_GRID}>
        {RELICS.map(r => (
          /*
           * 2026-12-07：从 13px 的通用罗盘图标换成真图（64px）。
           * 九件遗物原来在册子里长得几乎一样，玩家收齐了也分不清哪件是哪件 ——
           * 而"我认得那根白骨"正是这套东西存在的理由。
           */
          <AtlasArtCell
            key={r.id}
            testId={`atlas-relic-${r.id}`}
            label={r.name}
            art={relicArt(r.id)}
            px={64}
            /*
             * 不在此季的遗物：格子里写「此季不在」。
             * 这不是提示语，是事实——海面上此刻真的没有它（换季才回来）。
             */
            sub={r.seasons && r.seasons.length > 0
              ? `${r.lore === 'history' ? '史迹' : '传说'} · ${relicInSeason(r, day) ? '此季在' : '此季不在'}`
              : (r.lore === 'history' ? '史迹' : '传说')}
            found={gotRelics.has(r.id)}
            onClick={() => {
              if (!gotRelics.has(r.id)) {
                if (!relicInSeason(r, day)) {
                  // 换季才有它：说清"什么时候回来"，比一句"还没路过"诚实
                  const names = (r.seasons ?? []).map(id => ALL_SEASONS.find(x => x.id === id)?.name ?? '').join('、')
                  setDetail(`这一季的海面上没有它。${names}才会出现——那时再来这片海。`)
                  setCenter([r.lat, r.lng])
                  return
                }
                /*
                 * 没拾到的：告诉玩家它**还在原处、离你多远**，
                 * 并把海图挪过去——但**不关掉册子**，
                 * 否则这句距离提示刚写出来就跟着面板一起没了。
                 * 拾取有半径（RELIC_PICKUP_NM），所以"还差多少海里"是玩家
                 * 能不能去、值不值得去的那个数，必须给。
                 */
                const pos = shipPosition
                const nm = pos ? Math.round(relicDistanceNm(pos[0], pos[1], r)) : null
                setDetail(nm != null
                  ? `它还在原处。离你 ${nm.toLocaleString('zh-CN')} 海里。`
                  : '它还在原处等着——路过那片海的时候，认准它。')
                setCenter([r.lat, r.lng])
                return
              }
              /*
               * 【2026-12-15 已拾起的：把那一段来历（note）留在册子里读】
               * 原来这里只做 `setCenter → setActivePanel(null) → closeRecords()` ——
               * 点已点亮的遗物 = 合上册子，什么字都不给。可 `note`（那件东西的
               * 史实 / 神话，最长近百字）在此之前只在拾起瞬间那条 3.5 秒通知里闪过一次
               * （discovery 类还被截成一行），之后常驻可读的地方只剩"报呈公会后的档案"。
               * 册子里点开是玩家**主动来读**的时刻，与上面传说"已应验翻到原文"、
               * 漂流物"已捞给出 hint"同一套写法：不关册子，把文字交给底部回执条。
               */
              setDetail(r.note)
              setCenter([r.lat, r.lng])
            }}
          />
        ))}
      </div>

      {/*
       * 个人纪录只陈列、不比较、不排名：这是从 4399 那套"破自己纪录"借来的钩子，
       * 纯本地、零算术、零服务器，也不制造"明天必须回来"的债务。
       */}
      {/*
        【个人纪录是落款，不是又一批格子】
        它原来是 4 列网格里的 6 张卡 —— 与上面六段"收藏格"长得一模一样，
        于是读作"还有 6 件东西没收"。可它陈列的是**汇总**（你靠过几座岸、
        册子里攒了几页），不是可以点亮的东西。收藏页的最后一段用网格，
        等于把"账本"混进"相册"。

        【只留三样，另三样搬去成就页】
        原六样里有三样与成就页的生涯统计**是同一个数**（同一个 `stats` 字段）：
        海上的日子 = 航行天数、最大一笔买卖 = 最大单笔、经历过的风浪 = 经历事件。
        同一个数字在册子里有两个名字、两处位置 —— 玩家对不上账。
        生涯统计归成就页（那一页整块就是"你做过什么"），
        图鉴只留"和看图鉴有关"的：画了多少格、应验几句、册子多厚。
      */}
      <SectionTitle>个人纪录</SectionTitle>
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 px-1">
        {[
          { k: '靠过的岸', v: `${discoveredPorts.length} 座` },
          // 只陈列已经写进册子的事，不设目标、不显示"还差多少"
          { k: '应验的线索', v: `${countEchoes(logbook)} 句` },
          { k: '册子攒下', v: `${logbook.length} 页` },
        ].map(r => (
          <span key={r.k} className="flex items-baseline gap-1.5">
            <span className="text-xs font-serif text-gold-500">{r.k}</span>
            <span className="text-gold-200 text-[15px] font-serif tabular-nums">{r.v}</span>
          </span>
        ))}
      </div>

      {/*
        【回执条必须停在视口底】detail 是"你刚点的这一格说了什么"，
        原来它排在整页最后：在图鉴上半部分点一格，回执出现在几屏之下，
        读起来还是"点了没反应"。改成 sticky bottom，滚动时一直贴在底边，
        点哪一格都能当场读到，且不遮住格子（半透明底 + 上边框）。
      */}
      {detail && (
        <div className="sticky bottom-0 z-10 mt-3 -mx-2 px-2">
          <p className="rounded border border-gold-700/35 bg-[#171310]/95 px-2.5 py-2 text-gold-200 t-caption font-serif shadow-[0_-4px_16px_rgba(0,0,0,0.45)]">
            {detail}
          </p>
        </div>
      )}
    </div>
  )
}
