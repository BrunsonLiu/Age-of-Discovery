import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Anchor, ChevronDown, Sailboat, Swords, Star, Waves, X } from 'lucide-react'
import MiniGameGlyph from '@/components/ui/MiniGameGlyph'
import { useGameStore } from '@/store/useGameStore'
import { useFxStore as useFx } from '@/store/useFxStore'
import { setMiniGameActive } from '@/utils/uiBus'
import { useModalFocus } from '@/hooks/useModalFocus'
import { useIsTouchPrimary, useShortViewport } from '@/hooks/useIsMobile'
import {
  MINI_GAME_COPY,
  MINI_GAME_GRADE_COLOR,
  MINI_GAME_GRADE_LABEL,
  type MiniGameContext,
  type MiniGameId,
  computeModifiers,
  describeModifiers,
  describePerformance,
  miniGameGrade,
} from '@/utils/miniGame'
import StormGame from '@/components/minigames/StormGame'
import BoardingGame from '@/components/minigames/BoardingGame'
import EscapeGame from '@/components/minigames/EscapeGame'
import LookoutGame from '@/components/minigames/LookoutGame'
import GambleGame from '@/components/minigames/GambleGame'
import HaggleGame from '@/components/minigames/HaggleGame'
import CannonGame from '@/components/minigames/CannonGame'
import { miniGameArt } from '@/data/miniGameArt'

type Phase = 'intro' | 'running' | 'done'

interface MiniGameOverlayProps {
  /** 玩哪个小游戏 */
  gameId: MiniGameId
  /** 炮战时对面是谁（见 EventChoice.enemyShip） */
  enemyShip?: 'pirate' | 'navy'
  /** 结算回调：score 0..1 */
  onFinish: (score: number) => void
  /** 放弃挑战，回到事件选项；不掷结果、不扣任何资源 */
  onCancel: () => void
}

/** 从 store 读出经营状况 → 折算成小游戏加成 */
function useMiniGameContext(): MiniGameContext {
  const fleet = useGameStore(s => s.fleet)
  const officers = useGameStore(s => s.officers)
  return useMemo(() => {
    const flagship = fleet.ships.find(sh => sh.id === fleet.flagshipId) ?? fleet.ships[0]
    const hullRatio = flagship && flagship.maxDurability > 0
      ? flagship.durability / flagship.maxDurability
      : 0.5
    const crewRatio = flagship && flagship.maxCrew > 0
      ? flagship.crew / flagship.maxCrew
      : 0.5
    return { hullRatio, crewRatio, officers }
  }, [fleet.ships, fleet.flagshipId, officers])
}

/**
 * 事件小游戏通用容器。
 *
 * 本组件只做三件事：
 *   1. 三阶段编排（intro → running → done）
 *   2. 开场说明与结算屏（含"操作评分"，让玩家看见因果）
 *   3. portal 到 body 压过一切图层
 *
 * 各原型的实时逻辑与界面在 src/components/minigames/ 下各自独立，
 * 共享 useMiniGameLoop（ref + 60fps + DOM 直改，不触发 React 重渲染）。
 */
export default function MiniGameOverlay({ gameId, onFinish, onCancel, enemyShip }: MiniGameOverlayProps) {
  const touch = useIsTouchPrimary()
  const short = useShortViewport()
  const ctx = useMiniGameContext()
  const modifiers = useMemo(() => computeModifiers(ctx), [ctx])

  /*
   * 焦点：小游戏是第五个整屏模态（z=200 压过一切），却一直没接焦点管理 ——
   * 上一轮给整屏面板/航海志/事件卡/出航计划都接了 `useModalFocus`，漏了这个。
   * 它盖住整屏、而且**就是纯键盘玩法**，焦点留在下面那张事件卡上说不通。
   * `aria-modal` 之前也缺：读屏软件不知道底下的界面已经不可操作。
   */
  const rootRef = useModalFocus<HTMLDivElement>()

  const [phase, setPhase] = useState<Phase>('intro')
  const [score, setScore] = useState(0)
  // 开场只留「按哪个键」这一句；轮数、秒数、加成百分比都是想算才算的细账，
  // 默认收起（信息一条不删，展开后仍是改前那份完整说明）。
  const [showFinePrint, setShowFinePrint] = useState(false)
  const copy = MINI_GAME_COPY[gameId]
  const art = miniGameArt(gameId)

  // 占用全局键盘：挂载期间空格/数字键/方向键归小游戏，其余通道一律不响应
  useEffect(() => {
    setMiniGameActive(true)
    return () => setMiniGameActive(false)
  }, [])

  const startRun = () => {
    setScore(0)
    useFx.getState().cue('sail')
    setPhase('running')
  }

  const finishRun = (perf: number) => {
    setScore(perf)
    setPhase('done')
    useFx.getState().cue(perf >= 0.6 ? 'milestone' : 'impact')
  }

  /* ---------------- 开场：Enter / 空格 开始，Esc 返回事件 ---------------- */
  useEffect(() => {
    if (phase !== 'intro') return
    const kd = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onCancel()
        return
      }
      // 按钮自己会响应 Enter/Space；这里只接管没有聚焦控件的全局快捷键，
      // 否则键盘玩家 Tab 到「返回事件」后按 Enter 会反而开始挑战。
      if (e.target instanceof HTMLElement && e.target.closest('button, a, input, select, textarea')) return
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        startRun()
      }
    }
    window.addEventListener('keydown', kd)
    return () => window.removeEventListener('keydown', kd)
  }, [phase, onCancel])

  /* ---------------- 结算屏：Enter 继续 ---------------- */
  useEffect(() => {
    if (phase !== 'done') return
    const kd = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest('button, a, input, select, textarea')) return
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        onFinish(score)
      }
    }
    window.addEventListener('keydown', kd)
    return () => window.removeEventListener('keydown', kd)
  }, [phase, score, onFinish])

  /* 游戏中也能用 Esc 返回事件；结算后不提供逃生口，避免玩完又放弃结果。 */
  useEffect(() => {
    if (phase !== 'running') return
    const kd = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      onCancel()
    }
    window.addEventListener('keydown', kd)
    return () => window.removeEventListener('keydown', kd)
  }, [phase, onCancel])

  const grade = miniGameGrade(score)

  // 用 portal 挂到 body：小游戏是玩家正在操作的模态，必须压过一切图层
  // （剧情对白层 z-index 75 会盖住事件卡，若小游戏挂在事件卡内部同样会被遮）
  return createPortal(
    <div
      ref={rootRef}
      tabIndex={-1}
      className={`fixed inset-0 flex items-start justify-center bg-black/80 backdrop-blur-sm overflow-y-auto outline-none ${short ? 'p-1.5' : 'p-3 md:p-4'}`}
      style={{ zIndex: 200 }}
      role="dialog"
      aria-modal="true"
      aria-label="事件小游戏"
    >
      <div className="my-auto w-full max-w-[30rem] border border-gold-700/40 rounded-xl shadow-2xl overflow-hidden animate-fade-in-scale"
        style={{ backgroundColor: '#14100b' }} data-testid="minigame-panel">
        {/* 标题栏 */}
        <div className={`flex items-start gap-2 px-3 border-b border-gold-700/30 bg-black/25 sm:px-4 ${short ? 'py-1.5' : 'py-2.5 sm:py-3'}`}>
          <div className="min-w-0 flex-1">
            <h2 className="pirate-title flex items-center gap-1.5 text-lg text-gold-300">
              <MiniGameGlyph icon={copy.icon} size={16} />
              {copy.title}
            </h2>
            <p className="text-gold-500 font-serif text-xs mt-0.5 leading-snug">
              {phase === 'intro' && copy.intro}
              {phase === 'running' && (touch ? copy.touchRunning : copy.running)}
              {phase === 'done' && copy.done}
            </p>
          </div>
          {phase !== 'done' && (
            <button
              type="button"
              onClick={onCancel}
              data-testid="minigame-cancel"
              aria-label="放弃挑战，返回事件选项"
              title="返回事件选项（Esc）"
              className="press -mr-1 -mt-1 grid h-8 w-8 shrink-0 place-items-center rounded text-gold-500 hover:bg-gold-700/25 hover:text-gold-200"
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>

        {/*
          开场屏横幅（第七批 A 组，2026-12-17）：面板标题栏下的整宽油画横幅。
          在文档流里（不是绝对定位压在字上）：横幅多高，下面的说明就往下一格，
          「横幅不压正文」由结构保证；短视口放不下时由外层 `overflow-y-auto` 滚。
          比例 1200:420（与源同比例）→ 480 宽面板上是 478×167，零裁切。
        */}
        {phase === 'intro' && art && (
          <div
            className="relative w-full overflow-hidden border-b border-gold-700/30 aspect-[1200/420]"
            data-testid="minigame-banner"
          >
            <img
              src={art}
              alt=""
              aria-hidden="true"
              className="block h-full w-full object-cover"
            />
            {/* 下缘融进面板底色，别让横幅像一张贴上去的卡片 */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3"
              style={{ background: 'linear-gradient(180deg, rgba(20,16,11,0) 0%, rgba(20,16,11,0.85) 100%)' }}
            />
          </div>
        )}

        {/* ---------- 开始前 ---------- */}
        {phase === 'intro' && (
          <div className="p-4 space-y-3 sm:p-5">
            {/* 唯一必读的一句：键盘讲按键，触屏讲屏幕上该点哪里 */}
            <div data-testid="minigame-brief" className="bg-black/25 border border-gold-700/20 rounded p-3 text-xs font-serif leading-relaxed">
              <p
                className="text-gold-200"
                dangerouslySetInnerHTML={{ __html: touch ? copy.touchBrief : copy.brief }}
              />
            </div>

            <button
              type="button"
              aria-expanded={showFinePrint}
              data-testid="minigame-fine-print-toggle"
              onClick={() => setShowFinePrint(v => !v)}
              className="w-full min-h-[36px] flex items-center justify-center gap-1 text-gold-400 hover:text-gold-200 text-xs font-serif press transition-colors"
            >
              {showFinePrint ? '收起细则' : '怎么算分 · 船况加成'}
              <ChevronDown size={12} aria-hidden="true" className={`transition-transform ${showFinePrint ? 'rotate-180' : ''}`} />
            </button>

            {showFinePrint && (
              <div className="space-y-3" data-testid="minigame-fine-print">
                <div className="bg-black/25 border border-gold-700/20 rounded p-3 text-xs font-serif">
                  <ul className="space-y-1.5 text-gold-400">
                    {copy.bullets.map((b, i) => (
                      <li key={i}>· {b}</li>
                    ))}
                  </ul>
                </div>

                <div className="bg-gold-900/10 border border-gold-700/25 rounded p-3 text-xs font-serif">
                  <p className="flex items-center gap-1 text-gold-300 mb-1">
                    <Anchor size={11} aria-hidden="true" />
                    你的船况
                  </p>
                  <ul className="space-y-1 text-gold-500">
                    {describeModifiers(modifiers, ctx, gameId).map(line => (
                      <li key={line}>· {line}</li>
                    ))}
                  </ul>
                </div>

                <p className="text-gold-400 text-xs font-serif text-center">
                  这一段的操作会决定结局概率往哪边偏——手稳的人拿好结果。
                </p>
              </div>
            )}

            <button
              onClick={startRun}
              data-testid="minigame-start"
              className="w-full min-h-[40px] py-2.5 text-sm font-serif text-gold-100 bg-gold-700/70 hover:bg-gold-600/80 rounded-lg press transition-all"
            >
              {touch ? copy.touchStart : copy.start}
            </button>
          </div>
        )}

        {/* ---------- 游戏中 ---------- */}
        {phase === 'running' && (
          /*
            进行中的压暗底图（第七批 A 组）：绝对定位盖在游戏区背后（-z 不靠 z-index，
            靠 DOM 顺序 + 内层 relative），不占一行高度 —— 844×390 的
            「整张卡必须落在屏内」判据靠的就是它不涨高度。
            pointer-events-none：不抢控件点击。深褐渐变压到 12% 透明度，
            控件（金线、数字、提示）的对比度不受影响。
          */
          <div className="relative">
            {art && (
              <>
                <img
                  src={art}
                  alt=""
                  aria-hidden="true"
                  data-testid="minigame-bg"
                  className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-[0.22]"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  style={{ background: 'linear-gradient(180deg, rgba(20,16,11,0.45) 0%, rgba(20,16,11,0.86) 100%)' }}
                />
              </>
            )}
            <div className="relative">
              {gameId === 'storm' && <StormGame modifiers={modifiers} onDone={finishRun} />}
              {gameId === 'boarding' && <BoardingGame modifiers={modifiers} onDone={finishRun} />}
              {gameId === 'escape' && <EscapeGame modifiers={modifiers} onDone={finishRun} />}
              {gameId === 'lookout' && <LookoutGame modifiers={modifiers} onDone={finishRun} />}
              {gameId === 'gamble' && <GambleGame modifiers={modifiers} onDone={finishRun} />}
              {gameId === 'haggle' && <HaggleGame modifiers={modifiers} onDone={finishRun} />}
              {gameId === 'cannon' && <CannonGame modifiers={modifiers} onDone={finishRun} enemyShip={enemyShip} />}
              <div className="border-t border-gold-700/20 px-3 py-1.5 text-center">
                <button
                  type="button"
                  onClick={onCancel}
                  data-testid="minigame-exit"
                  className="min-h-[32px] px-3 font-serif text-[12px] text-gold-500 hover:text-gold-200 press transition-colors"
                >
                  退出挑战，返回事件选项
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ---------- 结算 ---------- */}
        {phase === 'done' && (
          <div className="p-4 space-y-4 sm:p-5">
            <div className="text-center">
              {/* 结算评级图标：原来是 🌟 / 🌀 / ⚔️ 三个彩色 emoji，
                  30px 摆在结算页正中，是整局最显眼的一块彩色，
                  和铜木金边的配色完全无关。改用描边图标 + 评级色。 */}
              <div className="flex justify-center mb-1" style={{ color: MINI_GAME_GRADE_COLOR[grade] }}>
                {grade === 'excellent'
                  ? <Star size={30} strokeWidth={1.4} fill="currentColor" aria-hidden="true" />
                  : grade === 'disaster'
                    ? <Waves size={30} strokeWidth={1.4} aria-hidden="true" />
                    : <Swords size={30} strokeWidth={1.4} aria-hidden="true" />}
              </div>
              <h3 className="pirate-title text-2xl" style={{ color: MINI_GAME_GRADE_COLOR[grade] }}>
                {MINI_GAME_GRADE_LABEL[grade]}
              </h3>
              <p className="text-gold-400 font-serif text-sm mt-1">{describePerformance(score)}</p>
            </div>

            <div className="grid grid-cols-2 gap-2 text-center bg-black/25 rounded p-2.5">
              <div>
                <div className="text-gold-500 text-xs font-serif">操作评分</div>
                <div className="text-gold-200 text-lg font-serif">{score.toFixed(2)}</div>
              </div>
              <div>
                <div className="text-gold-500 text-xs font-serif">加成修正</div>
                <div className="text-gold-200 text-lg font-serif">
                  {modifiers.windowBonus > 0 ? `+${Math.round(modifiers.windowBonus * 100)}%` : '基准'}
                </div>
              </div>
            </div>

            <button
              onClick={() => onFinish(score)}
              className="w-full min-h-[40px] flex items-center justify-center gap-1.5 py-2.5 text-sm font-serif text-gold-100 bg-gold-700/70 hover:bg-gold-600/80 rounded-lg press transition-all"
            >
              <Sailboat size={13} aria-hidden="true" />
              {touch ? '看结果' : '看结果（Enter）'}
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
