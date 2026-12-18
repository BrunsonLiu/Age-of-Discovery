import { useState, useEffect, useMemo } from 'react'
import { Eye } from 'lucide-react'
import { useGameStore } from '@/store/useGameStore'
import { useModalFocus } from '@/hooks/useModalFocus'
import { useShortViewport } from '@/hooks/useIsMobile'
import { selectOutcome } from '@/utils/eventEngine'
import { EVENT_TYPE_NAMES, renderEventIcon } from '@/utils/eventTypeStyles'
import { onUiCommand } from '@/utils/uiBus'
import { UI_ASSETS } from '@/data/uiAssets'
import { GAME_BALANCE } from '@/data/gameConfig'
import { STANCES } from '@/utils/segment'
import { adjustOutcome, clampOutcomeToFleet, outcomeAdjustDelta, traitEffect } from '@/utils/outcomeAdjust'
import { visibleChoices } from '@/utils/eventChoices'
import { NOTORIETY_LABELS } from '@/data/notoriety'
import { summarizeChoice, type ChoiceSummary } from '@/utils/eventSummary'
import EventChoiceComponent from './EventChoice'
import EventResult from './EventResult'
import EventScene from './EventScene'
import MiniGameOverlay from './MiniGameOverlay'
import { useFxStore as useFx } from '@/store/useFxStore'
import { useMapStore } from '@/store/useMapStore'
import type { EventOutcome, MiniGameId } from '@/types'

export default function EventCard() {
  /* 模态焦点：事件卡盖住整屏，键盘焦点必须跟进来（见 hooks/useModalFocus） */
  const cardRef = useModalFocus<HTMLDivElement>()
  /*
   * 844×390 实测：整幅插图（400/140）+ 缎带标题就占掉 330px，
   * 正文与三个选项全在折叠线下，卡片看起来像"被裁了一半"。
   * 短视口把插图压成 400/74 的横幅——画还在，但决策能进首屏。
   */
  const shortViewport = useShortViewport()
  const currentEvent = useGameStore(s => s.currentEvent)
  const fleet = useGameStore(s => s.fleet)
  const stance = useGameStore(s => s.stance)
  const officers = useGameStore(s => s.officers)
  // 船员特长（水手长等）也参与结算：perk 文本写了就必须生效
  const crewRoster = useGameStore(s => s.crewRoster)
  /*
   * R3：取向决定**看得见哪些选项**。过滤只在这里做一次，下面渲染、摘要、点击取值
   * 全部用同一个 `choices` 列表 —— 否则"屏上少一个选项、按 index 却取到它"，
   * 是这类机制最难查的错。
   */
  const notoriety = useGameStore(s => s.notoriety)
  /* 四方好感：结算屏的 ± 要按"离 100 还剩多少"截断，否则屏上 +10 实际 +4 */
  const factionRep = useGameStore(s => s.factionRep)
  const applyEventOutcome = useGameStore(s => s.applyEventOutcome)
  const addEventLog = useGameStore(s => s.addEventLog)
  const clearCurrentEvent = useGameStore(s => s.clearCurrentEvent)
  const gameMode = useGameStore(s => s.gameMode)

  const [outcome, setOutcome] = useState<EventOutcome | null>(null)
  const [choiceIndex, setChoiceIndex] = useState<number | null>(null)
  const [bannerFailed, setBannerFailed] = useState(false)
  /** 待玩的小游戏：选了带 miniGame 的选项后，先玩再结算 */
  const [miniGame, setMiniGame] = useState<{ id: MiniGameId; choice: number; enemyShip?: 'pirate' | 'navy' } | null>(null)
  /** 天赋这一次具体做了什么（反事实差值）。结算屏上单独一行 */
  const [traitNote, setTraitNote] = useState<string | null>(null)
  /** 本次操作的表现分（0..1），用于结算提示 */
  const [performance, setPerformance] = useState<number | null>(null)
  /*
   * 【横屏事件卡必须告诉玩家"下面还有"】
   * 844×390 实测卡片 636 高、三条选项的最后一条底边在 610 —— 折叠线下，
   * 而卡片自带金色边框，被视口切断的样子读作"界面坏了"。
   * 这条只做一件事：滚不到底时，在视口下缘盖一道渐隐。
   */
  const [moreBelow, setMoreBelow] = useState(false)
  useEffect(() => {
    const el = cardRef.current
    if (!el) return
    const update = () => setMoreBelow(el.scrollHeight - el.scrollTop - el.clientHeight > 24)
    update()
    el.addEventListener('scroll', update, { passive: true })
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    ro?.observe(el)
    if (el.firstElementChild) ro?.observe(el.firstElementChild)
    return () => {
      el.removeEventListener('scroll', update)
      ro?.disconnect()
    }
  }, [currentEvent, outcome, cardRef])

  /**
   * 遮罩浓度：2D 用 70%，3D 用 45%。
   *
   * 【为什么要分】3D 视图下，事件发生地点的海面会做氛围联动
   * （海盗事件时海面泛红、远处有敌船驶近）。70% 的黑遮罩 + backdrop-blur
   * 会把 3D 背景压到接近纯黑——实测敌船在那层遮罩后**完全看不见**，等于演出白做。
   *
   * 减到 45% 不影响文字可读性：事件卡本身是深色实底（bg-gradient 不透明），
   * 遮罩只决定卡片**外面**的背景亮度。
   * 2D 保持 70%——羊皮纸底图本身很亮，减淡反而会干扰阅读。
   *
   * 【为什么这个 hook 必须放在这里】下面有 `if (!currentEvent) return null`，
   * hook 放在那之后就是"条件调用"，eslint 会直接报错（本轮踩到）。
   */
  const is3d = useMapStore(s => s.renderMode) === '3d'
  const scrim = is3d ? 'bg-black/45' : 'bg-black/70'
  /*
   * 【不再给整屏遮罩挂 backdrop-blur（2026-12-18 实测）】
   * 以前 2D 这里还带 `backdrop-blur-sm`。在 UHD 630 + 1920×1080 下，
   * 整屏背景模糊让事件卡弹出的帧率掉到中位 ~30ms（30fps）——
   * 光去掉 backdrop-filter 就回到中位 16.7ms / p99 18.4ms（60fps）。
   * 3D 本来就没挂（模糊会把敌船演出糊掉）。遮罩浓度保持不变。
   */

  // 键盘通道：1-9 选择选项，Enter/Space 继续（见 hooks/useKeyboardControls）
  // 钩子先于提前 return 注册；闭包在渲染完成后才执行，引用下方 const 安全
  useEffect(() => {
    const off = onUiCommand((cmd) => {
      if (cmd.type === 'event:choice' && !outcome && !miniGame) {
        handleSelectChoice(cmd.index)
      } else if (cmd.type === 'event:continue' && outcome) {
        handleContinue()
      }
    })
    return off
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentEvent, outcome, choiceIndex, miniGame])

  // 结构化摘要：每个选项的期望值芯片 + 风险等级。
  // 走的是与 resolveOutcome **完全相同**的调整流水线（姿态/特质/大副/截断），
  // 所以芯片上的数字就是掷骰后可能落到的数字的加权平均——
  // 预览与实际分裂是这个世界最忌讳的事，这里不例外。
  /* R3：取向决定看得见哪些选项。只在这里过滤一次，摘要/渲染/点击共用同一个列表。 */
  const choices = useMemo(() => visibleChoices(currentEvent?.choices ?? [], notoriety), [currentEvent, notoriety])
  /**
   * 被取向门槛挡在外面的选项，只报「有几条、要什么」。
   *
   * 字色用 gold-500 不是 gold-600：项目规矩是 **gold-600 只做描边、不当字色**
   * （12px 小字要 4.5:1，而卡顶那一段是 gold-900 起头的渐变，gold-600 落在 4.3 左右）。
   *
   * 【为什么要报】R3 让"你是哪种人"改变你能选什么，但被挡掉的那条**完全不可见**：
   * 同一事件别人四个选项、你三个，看起来像内容缺失（本项目的老毛病：
   * 玩家看不见的规则 = 看起来像 bug）。只报存在与门槛，不报内容 ——
   * 知道"另一条路要胆识 3"，比看见一条灰掉的选项更不剧透，也更能说明
   * 这局的选择真的在塑造你。
   */
  const gatedHints = useMemo(() => {
    const seen = new Set<string>()
    for (const c of currentEvent?.choices ?? []) {
      const need = c.requireAxis
      if (!need) continue
      if ((notoriety?.[need.axis] ?? 0) >= need.min) continue
      seen.add(`${need.axis}:${need.min}`)
    }
    return [...seen].map(k => {
      const [axis, min] = k.split(':')
      return `${NOTORIETY_LABELS[axis as keyof typeof NOTORIETY_LABELS] ?? axis} ${min}`
    })
  }, [currentEvent, notoriety])
  const summaries: ChoiceSummary[] = useMemo(() => {
    if (!currentEvent) return []
    const ctx = {
      stanceMagnitudeMul: STANCES[stance].eventMagnitudeMul,
      trait: fleet.trait,
      hasQuartermaster: officers.includes('quartermaster'),
      crewIds: crewRoster.map(m => m.id),
      eventType: currentEvent?.type,
    }
    return choices.map(c => summarizeChoice(c, ctx, fleet, GAME_BALANCE.MORALE_MAX, factionRep))
  }, [choices, currentEvent, stance, fleet, officers, crewRoster, factionRep])

  /**
   * 结果页的「继续」是否钉到视口底部。
   *
   * 【为什么不能只看"横屏"】最初只在 <520 高时钉，实测**竖屏也会掉出去**：
   * 390×844 的一条长结果（长描述 + 历史注 + 船员死亡 + 声望 + 派系）把按钮推到 882。
   * 判定改成量 overflow：卡片装不下才钉。
   *
   * 【为什么要滞回】钉住时卡内那枚按钮会隐藏（少 44px），"溢出量"随之变小：
   * 同一个阈值会来回翻。两个门限：没钉时 >8 就钉（按钮只要有一点被切就钉），
   * 已钉时只有溢出 < −50（装得下还多 50px）才松开 —— 松开后加回 44px 的按钮
   * 仍 < 0，不会再次越线。
   */
  const [resultPinned, setResultPinned] = useState(false)
  useEffect(() => {
    if (!outcome) { setResultPinned(false); return }
    const el = cardRef.current
    if (!el) return
    const measure = () => {
      const over = el.scrollHeight - el.clientHeight
      setResultPinned(prev => (prev ? over > -50 : over > 8))
    }
    measure()
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    if (el.firstElementChild) ro?.observe(el.firstElementChild)
    window.addEventListener('resize', measure)
    return () => { ro?.disconnect(); window.removeEventListener('resize', measure) }
  }, [outcome, currentEvent?.id, cardRef])

  if (!currentEvent) return null

  const handleSelectChoice = (index: number) => {
    const choice = choices[index]
    if (!choice) return
    setChoiceIndex(index)

    // 带小游戏的选项：先上手操作，玩完再据表现分掷结果。
    // 这样"选项"不再等价于"点一下然后看天意"。
    if (choice.miniGame) {
      /* enemyShip 一起带过去：炮战画面要画对面那艘船（见 EventChoice.enemyShip） */
      setMiniGame({ id: choice.miniGame, choice: index, enemyShip: choice.enemyShip })
      return
    }
    resolveOutcome(choice.outcomes, undefined, choice.miniGame)
  }

  /** 掷出最终结果；给了performance 就按操作表现修正概率 */
  const resolveOutcome = (outcomes: EventOutcome[], perf: number | undefined, miniGameId?: MiniGameId) => {
    const raw = selectOutcome(outcomes, perf)

    // 「什么」由随机数决定，「有多惨」由玩家的航段姿态决定。
    // 这一步在这里做（而不是等到结算），是为了让结算屏显示的数字
    // 与实际扣掉的数字完全一致——显示与实际不符会摧毁本作的因果承诺。
    const adjustCtx = {
      stanceMagnitudeMul: STANCES[stance].eventMagnitudeMul,
      trait: fleet.trait,
      hasQuartermaster: officers.includes('quartermaster'),
      crewIds: crewRoster.map(m => m.id),
      eventType: currentEvent?.type,
      /* 「击退海盗」与「掉头跑掉」都是 pirate，靠这个字段分 */
      choiceMiniGame: miniGameId,
    }
    const adjusted = adjustOutcome(raw, adjustCtx)

    /*
     * 天赋做了什么 —— 用**反事实**算：把 trait 摘掉，同一条流水线再跑一遍，取差值。
     * 这和姿态横幅（"风险被放大到 1.45 倍"）是同一套做法：
     * 玩家要看到的是"我的选择改变了什么"，而不是"系统有一堆系数"。
     * 差值算出来再 clamp 会失真，所以这里用未 clamp 的 adjustOutcome 结果比对。
     */
    setTraitNote(traitEffect(raw, adjustCtx)?.text ?? null)
    /*
     * 库存不足时按实际能扣的量显示（例如只剩 3 罐水，事件要 10 罐 → 显示 -3）；
     * 四方好感同理按「离 ±100 还剩多少」截断 —— 结算侧也有那两个夹取，
     * 两侧必须用同一组边界，否则屏上 +10、账上 +4。
     */
    const effective = clampOutcomeToFleet(adjusted, fleet, GAME_BALANCE.MORALE_MAX, factionRep)

    setOutcome(effective)

    // 结算即兑现：把"掷骰落地"这一刻做成可感知的瞬间。
    // 用加权伤害判断好坏——耐久最贵（修理 5 金币/点），其次掉人。
    const harm = effective.durabilityChange * 5 + effective.crewChange * 10 + effective.moraleChange + effective.goldChange
    if (harm <= -30) {
      useFx.getState().fx({ kind: 'flash', tone: 'danger', text: '' }, 'impact')
    } else if (harm >= 30) {
      useFx.getState().fx({ kind: 'flash', tone: 'safe', text: '' }, 'task')
    }

    // 姿态把结果放大了多少？值得让玩家知道——这正是"选择有代价"的可见化。
    const delta = outcomeAdjustDelta(raw, effective)
    if (delta.changed && STANCES[stance].eventMagnitudeMul !== 1) {
      useFx.getState().fx({
        kind: 'banner',
        tone: STANCES[stance].tone === 'hot' ? 'danger' : 'safe',
        text: `${STANCES[stance].icon} ${STANCES[stance].name}`,
        sub: STANCES[stance].eventMagnitudeMul > 1
          ? `这一段的风险被放大到 ${STANCES[stance].eventMagnitudeMul} 倍`
          : `这一段的风险只有 ${STANCES[stance].eventMagnitudeMul} 倍`,
      }, 'sail')
    }
  }

  /** 小游戏结束：带着表现分结算 */
  const handleMiniGameFinish = (perf: number) => {
    if (!miniGame) return
    // 必须从过滤后的列表取：choiceIndex 指向的是玩家看见的那个选项。
    // 直接读 currentEvent.choices 会在取向隐藏了前置选项时结算成另一条结局。
    const choice = choices[miniGame.choice]
    setPerformance(perf)
    setMiniGame(null)
    if (choice) resolveOutcome(choice.outcomes, perf, choice.miniGame)
  }

  /** 放弃挑战：回到同一张事件卡，不掷结果、不写日志、不扣资源 */
  const handleMiniGameCancel = () => {
    setMiniGame(null)
    setChoiceIndex(null)
    setPerformance(null)
    setTraitNote(null)
    setOutcome(null)
  }

  const handleContinue = () => {
    if (!outcome || choiceIndex === null) return
    applyEventOutcome(outcome)
    addEventLog({
      event: currentEvent,
      choiceIndex,
      outcome,
      day: fleet.day,
    })
    setOutcome(null)
    setChoiceIndex(null)
    setPerformance(null)
    setTraitNote(null)
    clearCurrentEvent()
  }

  /**
   * 袖手旁观：什么都不做，让这件事过去。
   *
   * 只在参观模式下提供。船长模式里每个事件都必须做个决定——
   * 那正是航海的核心张力；参观模式的人只是路过看风景，
   * 凭什么非得替一条陌生的商船做道德抉择？
   *
   * 旁观**不结算任何得失**（不加不减），也不写进航海日志——
   * 你没参与，就不该有战绩。
   */
  const handleObserve = () => {
    setOutcome(null)
    setChoiceIndex(null)
    setPerformance(null)
    setTraitNote(null)
    clearCurrentEvent()
  }

  /**
   * 卡片底色**不再随事件类型变化**。
   *
   * 原先每类一张渐变（风暴卡深蓝、庆典卡深粉、疾病卡深绿…），翻两页像换了三个
   * 游戏，而外层又是同一副金色雕花边框——牌是同一张牌，却每次换一种纸。
   * 底色统一成暖褐之后，类型只由标题上方的图标颜色表达（见 eventTypeStyles 的
   * 五个情绪族），信息没丢，材质统一了。
   *
   * 不透明度 92%：低于 85% 时底下的地图标签会透上来，在选项文字上变成重影。
   */
  const cardBg = 'from-gold-900/95 to-parchment-900/95'

  return (
    <>
      <div
        ref={cardRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={`事件：${currentEvent.title}`}
        className={`fixed inset-0 flex items-start justify-center ${scrim} animate-fade-in-scale p-3 md:p-4 overflow-y-auto outline-none`}
        /* 底部留出固定条的高度：**不能用 Tailwind 的 pb-28** —— `md:p-4` 是媒体查询变体，
           在样式表里排在 base 工具后面，844 宽会把 pb 覆盖回 16px（实测 padding-bottom 16）。 */
        style={{ zIndex: 80, paddingBottom: resultPinned ? 112 : undefined }}
      >
        {/* my-auto：内容比视口高时从顶部开始排（flex 居中会把超出部分裁到屏幕外，
            玩家就看不到事件标题了） */}
        {/*
          【宽度 26rem → 34rem】
          实测 1440 下这张卡是 [512,96,416,707]：**416 宽、707 高** ——
          竖着几乎顶满一屏，左右各空 500px。而正文只有 332px 可用宽：
          描述折成 3 行、每个选项的四项得失也折成 3 行（"食物 ~-11 耐久 ~-11 /
          淡水 ~-7 / 士气 ~-3"），选项被撑到 86px 高。
          加宽到 34rem(544) 后正文 460px：描述 2 行、得失 1~2 行，
          卡片整体矮 60~80px，两边的空白也窄了。上限仍是 92vw（手机照旧占满）。
        */}
        <div className={`relative my-auto w-[34rem] max-w-[calc(100vw-1rem)] border-[10px] min-[380px]:border-[16px] sm:border-[22px] border-solid bg-gradient-to-b ${cardBg} animate-fade-in-scale overflow-hidden`}
          style={{
            animationDelay: '0.05s',
            // 金质华丽边框（F2）：border-image 九宫格切片随卡片伸缩。
            // 用治愈版切片源（ui_frame_gold_slice）——原图的船徽/贝壳在上下边条带正中，
            // 9-slice 横向拉伸时会被拉长铺进内容区盖住选项按钮，治愈版已把中央填平。
            borderImage: `url(${UI_ASSETS.frameGoldSlice}) ${UI_ASSETS.frameGoldSliceSize} / 22px / 0 stretch`,
          }}
        >
          {/* 场景插图：事件被"看见"，而不只是被读到 */}
          <EventScene sceneKey={currentEvent.sceneKey} compact={!!outcome || shortViewport} ultraCompact={!outcome && shortViewport} />

          {/* 边框中央装饰（船徽/贝壳）：从原画框切出后独立叠加，
              绝对定位在边框上，不占据内容空间，因此不会压住选项文字。
              船徽落在场景图上沿，位置略偏上以避开插图主体。 */}
          <img
            src={UI_ASSETS.frameCrest}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 -translate-x-1/2 select-none"
            style={{ top: '-10px', width: '48px', zIndex: 2 }}
            onError={e => { (e.currentTarget as HTMLImageElement).style.display = 'none' }}
          />
          <img
            src={UI_ASSETS.frameShell}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 -translate-x-1/2 select-none"
            style={{ bottom: '-14px', width: '26px', zIndex: 2 }}
            onError={e => { (e.currentTarget as HTMLImageElement).style.display = 'none' }}
          />

          <div className="p-3 pt-2 sm:p-5 sm:pt-3">
            <div className="flex flex-col items-center mb-3">
              {/* 类型徽章：原来是一枚裸图标（34px）飘在插图和缎带之间，
                  上下都没有依托，看着像漏排。加一个暗底圆盘当"章"，
                  图标缩到 20px 落进圆里——位置不变，但读起来是徽记而不是残留。 */}
              {/*
                【徽记要带类型名，否则读作"转圈加载"】
                原来是一个 40px 的独立圆盘，只放图标：夹在插图和缎带之间、
                没有任何文字，圆盘 + 居中细图标在游戏里等于 loader。
                现在改成"图标 + 类型名"的横条标签（风暴 / 海盗 / 疾病…），
                它才读作这一张卡的分类，而不是一个还没转完的圈。
              */}
              <span
                className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-gold-700/45 bg-parchment-900/90 px-2.5 py-1"
                style={{ boxShadow: 'inset 0 1px 0 rgba(255, 238, 186, 0.12), 0 2px 6px rgba(0, 0, 0, 0.45)' }}
                data-testid="event-type-badge"
              >
                {renderEventIcon(currentEvent.type, 13)}
                <span className="font-serif text-[12px] tracking-[0.1em] text-gold-300">
                  {EVENT_TYPE_NAMES[currentEvent.type] ?? '遭遇'}
                </span>
              </span>
              {/*
                「天生探险家」留下的痕迹。

                【为什么需要】五个天赋里，其余四个（商界血脉/铁壁/魅力/医生）都会在
                结算屏上留一行"这一次它少损了什么"；只有探险家改的是**事件触发概率**，
                没有一个"这一刻"可以挂文案 —— 玩家开局花了一次点击选它，
                此后整局都看不到它起过作用，心理上等于没选。
                现在用同一个掷值反事实判定（getRandomEvents 的 markExplorerBonus），
                只在"没有天赋就不会撞上"时才显示，所以这句话永远是真的。
              */}
              {currentEvent.viaExplorer && (
                <span
                  className="mb-2 inline-flex items-center gap-1 rounded-full px-2 py-[3px] font-serif text-xs tracking-wide"
                  style={{
                    color: '#f0d88a',
                    background: 'rgba(61,44,16,0.72)',
                    border: '1px solid rgba(180,144,72,0.55)',
                  }}
                >
                  天生探险家 · 这场遭遇只有你会撞上
                </span>
              )}
              {/*
                结算态不再挂缎带：那面 131px 高的绸带是"事件登场"的仪式，
                同一次遭遇里第二次出现就只是重复。结算时把标题压成一行小字，
                让「结果」两个字成为这一屏的主标题（判据：h3 结果 20px > 这行 14px）。
              */}
              {outcome ? (
                <p className="text-center font-serif text-[13px] tracking-[0.08em] text-gold-400">
                  {currentEvent.title}
                </p>
              ) : bannerFailed ? (
                <h2 className="pirate-title text-2xl text-center">{currentEvent.title}</h2>
              ) : (
                /* 横幅缎带（F4）托标题：绸带上是深棕墨字，像通缉令/号外 */
                /* 横屏（844×390）把缎带缩到 13rem：131px 高的绸带在这一屏太贵，
                   缩一档能多露出一个选项，仪式感仍在。 */
                <div className={shortViewport ? 'relative w-[13rem] max-w-full' : 'relative w-[19rem] max-w-full'}>
                  <img
                    src={UI_ASSETS.banner}
                    alt=""
                    aria-hidden="true"
                    className="w-full h-auto block drop-shadow-lg"
                    onError={() => setBannerFailed(true)}
                  />
                  <h2
                    /* 缎带缩到 13rem 后 px-12 只剩 ~112px，20px 的六字标题会折成两行
                       （实测「风暴前的寂 / 静」）——横屏同步收字号与内边距。 */
                    className={`pirate-title absolute inset-0 flex items-center justify-center text-center leading-tight tracking-[0.06em] ${
                      shortViewport ? 'px-6 text-[16px]' : 'px-12 text-[20px]'
                    }`}
                    style={{
                      /*
                       * 墨字 + 纸色描边（与地图港口名同一套做法）。
                       * 缎带中间压着深红的纹样，纯深棕字在花纹上会糊掉；
                       * 反过来给纸色描边，字在浅米色缎带与深红纹样上都立得住。
                       * 另外自托管字体的子集只有一种很细的字重（CDP 实测
                       * postScriptName = NotoSerifSC-ExtraLight），20px 下笔画偏轻，
                       * 用 0.35px 的 currentColor 描边加一点肉，不改变字形。
                       */
                      color: '#2a1a08',
                      WebkitTextStroke: '0.35px #2a1a08',
                      textShadow: [
                        '1px 0 0 #f3e2ba', '-1px 0 0 #f3e2ba',
                        '0 1px 0 #f3e2ba', '0 -1px 0 #f3e2ba',
                        '0 0 4px rgba(247, 236, 208, 0.65)',
                      ].join(', '),
                    }}
                  >
                    {currentEvent.title}
                  </h2>
                </div>
              )}
            </div>

            {!outcome ? (
              <>
                <p data-testid="event-description" className="text-gold-200 font-serif text-sm leading-relaxed text-center mb-5">
                  {currentEvent.description}
                </p>
                {gatedHints.length > 0 && (
                  /* 【位置在描述下方，不在选项下面】844×390 实测：卡片 600+ 高，
                     放在选项后面时提示底边 608 —— 掉出 390 的屏，等于没写。
                     放在描述与选项之间，任何一档都在首屏。 */
                  <p
                    data-testid="event-gated-hint"
                    className="-mt-3 mb-4 text-center text-[12px] font-serif text-gold-500"
                  >
                    另有 {gatedHints.length} 条路，要「{gatedHints.join('」「')}」才看得见
                  </p>
                )}
                <div className="space-y-2">
                  {choices.map((choice, idx) => (
                    <EventChoiceComponent
                      key={idx}
                      choice={choice}
                      index={idx}
                      summary={summaries[idx]}
                      onSelect={handleSelectChoice}
                    />
                  ))}
                  {/* 参观模式：一条"我不管"的路。站着看热闹也是参与世界的方式。 */}
                  {gameMode === 'visitor' && (
                    <button
                      onClick={handleObserve}
                      className="w-full flex items-center justify-center gap-1.5 mt-1 py-2 text-xs font-serif text-gold-500 hover:text-gold-300 border border-gold-700/25 rounded-lg press transition-all"
                    >
                      <Eye size={12} aria-hidden="true" />
                      站在一边看（不参与，也不结算得失）
                    </button>
                  )}
                </div>
              </>
            ) : (
              <EventResult outcome={outcome} performance={performance} traitNote={traitNote} onContinue={handleContinue} pinned={resultPinned} />
            )}
          </div>
        </div>
        {/* 折叠线提示：只盖视口下缘，不接点击（滚动、点选项都不受影响） */}
        {moreBelow && (
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/85 via-black/40 to-transparent"
          />
        )}
      </div>

      {/* 小游戏覆盖层：选中有 miniGame 的选项后弹出，玩完才结算 */}
      {miniGame && (
        <MiniGameOverlay
          gameId={miniGame.id}
          enemyShip={miniGame.enemyShip}
          onFinish={handleMiniGameFinish}
          onCancel={handleMiniGameCancel}
        />
      )}

      {/*
        横屏结果页的「继续」固定条：844×390 实测结果内容到 526 —— 按钮在屏外，
        玩家读完后果找不到出口（卡片可滚，但没有明显理由去滚）。
        这一条放在 dialog 这一层（卡片带 transform 动画与 overflow-hidden，
        里面写 fixed 会被当成相对卡片定位、还可能被裁）；只在 <520 高时出现，
        同时 EventResult 里那一行按同一断点隐藏，避免两个「继续」。
      */}
      {outcome && resultPinned && (
        <div className="fixed inset-x-0 bottom-0 z-[85] px-4 pb-4 pt-8
          bg-gradient-to-t from-black/85 via-black/55 to-transparent pointer-events-none">
          <button
            type="button"
            onClick={handleContinue}
            data-testid="event-result-continue"
            className="pointer-events-auto mx-auto flex w-full max-w-[30rem] min-h-[44px] items-center justify-center
              rounded-lg bg-gold-700/80 text-gold-100 font-serif text-sm py-2.5 press hover:bg-gold-600/80"
          >
            继续
          </button>
        </div>
      )}
    </>
  )
}
