import { useEffect, useRef, useState } from 'react'
import { Skull } from 'lucide-react'
import {
  BOARDING_PLANKS,
  BOARDING_WAVES,
  type BoardingState,
  type MiniGameModifiers,
  advanceBoarding,
  boardingPerformance,
  createBoardingState,
  pushPlank,
} from '@/utils/miniGame'
import { useMiniGameLoop } from '@/hooks/useMiniGameLoop'
import { useIsTouchPrimary, useShortViewport } from '@/hooks/useIsMobile'
import { useFxStore as useFx } from '@/store/useFxStore'

/**
 * 接舷拦跳板：海盗从三条跳板爬上来，按 1/2/3 把人推回海里。
 */
export default function BoardingGame({ modifiers, onDone }: {
  modifiers: MiniGameModifiers
  onDone: (score: number) => void
}) {
  const stateRef = useRef<BoardingState | null>(null)
  const touch = useIsTouchPrimary()
  const short = useShortViewport()
  const [hint, setHint] = useState('')

  const plankRefs = useRef<(HTMLButtonElement | null)[]>([])
  const waveBarRef = useRef<HTMLDivElement>(null)
  const waveTextRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    stateRef.current = createBoardingState()
  }, [])

  useMiniGameLoop<BoardingState>({
    active: true,
    stateRef,
    runtime: {
      create: createBoardingState,
      step: (s, dt) => {
        advanceBoarding(s, dt, Math.random)
        return s.finished
      },
      onKey: (s, key) => {
        const n = Number.parseInt(key, 10)
        if (!Number.isFinite(n) || n < 1 || n > BOARDING_PLANKS) return false
        // 判据取在调用之前（pushPlank 无论如何都会设 cooldown，见按钮那条注释）
        const wasReady = s.cooldown <= 0
        const { repelled } = pushPlank(s, n - 1, modifiers)
        if (repelled) {
          setHint('那家伙被推回海里了')
          useFx.getState().cue('task')
        } else if (wasReady) {
          setHint('扑空了——那儿没人')
        }
        return true
      },
      score: (s) => boardingPerformance(s, modifiers),
    },
    onFinish: (score) => onDone(score),
    render: (s) => {
      for (let i = 0; i < s.planks.length; i++) {
        const el = plankRefs.current[i]
        if (!el) continue
        const p = s.planks[i]
        const fill = el.querySelector<HTMLDivElement>('.plank-fill')
        if (fill) {
          // 逼近条自下而上生长：高度 = 攀爬进度
          fill.style.height = `${Math.min(100, p.heat * 100)}%`
          fill.style.background = p.heat > 0.75
            ? 'linear-gradient(to top, rgba(248,113,113,0.55), rgba(248,113,113,0.15))'
            : 'linear-gradient(to top, rgba(251,191,36,0.42), rgba(251,191,36,0.1))'
        }
        const mark = el.querySelector<HTMLSpanElement>('.plank-mark')
        if (mark) {
          mark.style.opacity = p.active ? '1' : '0'
          mark.style.bottom = `calc(${Math.min(94, p.heat * 100)}% - 22px)`
        }
        el.classList.toggle('plank-threat', p.active && p.heat > 0.75)
        el.classList.toggle('plank-live', p.active)
      }
      if (waveBarRef.current) {
        waveBarRef.current.style.width = `${(s.repelled / s.total) * 100}%`
      }
      if (waveTextRef.current) {
        waveTextRef.current.textContent = `${s.repelled}/${s.total}`
      }
    },
  })

  /*
   * 【844×390 上这张卡比屏幕还高 7px】其它六个小游戏在横屏里都落在 362~389，
   * 只有接舷是 391：p-5 上下各 20 + 跳板 h-40（160）+ 三处 space-y-3 +
   * 进度行 + 两行说明 + 页脚 —— 卡片底边被屏幕切掉一条边框，
   * 「退出挑战」正好贴着最后一像素。
   * 短视口把内边距收一档、跳板从 160 降到 112：整卡 391→327，仍在 378 的可视区内，
   * 而跳板最窄也有 112px 高，点按区不受影响。
   */
  return (
    <div className={`space-y-3 ${short ? 'p-3' : 'p-5'}`}>
      {/* 三条跳板：上沿是甲板横线，下方是海，登船者从海里往上爬 */}
      <div className="grid grid-cols-3 gap-2">
        {Array.from({ length: BOARDING_PLANKS }, (_, i) => (
          <button
            tabIndex={-1}
            key={i}
            ref={el => { plankRefs.current[i] = el }}
            onClick={() => {
              const b = stateRef.current
              if (!b) return
              /*
               * 【2026-12-01：和收帆同一个形状的死回执】
               * `pushPlank` 无论推没推到人都会设 `s.cooldown`，所以
               * `else if (b.cooldown <= 0)` 恒为假 —— "扑空了"从来没显示过。
               */
              const wasReady = b.cooldown <= 0
              const { repelled } = pushPlank(b, i, modifiers)
              if (repelled) {
                setHint('被推回海里了')
                useFx.getState().cue('task')
              } else if (wasReady) {
                setHint('扑空了——那儿没人')
              }
            }}
            className={`plank relative rounded-lg border border-gold-700/30 bg-ocean-800/60 overflow-hidden press transition-all ${short ? 'h-28' : 'h-40'}`}
          >
            <div className="absolute inset-0 bg-gradient-to-b from-ocean-700/25 via-ocean-800/40 to-ocean-950/70" />
            <div className="absolute left-0 right-0 top-0 h-[3px] bg-gold-600/70 z-20" />
            <div className="absolute left-1.5 right-1.5 top-1 bottom-1 z-10 pointer-events-none">
              <div
                className="plank-fill absolute left-0 right-0 bottom-0 rounded-t-sm"
                style={{ height: '0%', background: 'linear-gradient(to top, rgba(248,113,113,0.5), rgba(248,113,113,0.12))' }}
              />
            </div>
            {/* 🏴‍☠️ 是彩色 emoji，且是"旗帜+骷髅"两个字形拼的，在 2xl 下边缘发虚。
                改成单个 Skull 线性图标，颜色跟着 gold-300 走。 */}
            <span className="plank-mark absolute left-1/2 -translate-x-1/2 opacity-0 transition-opacity z-30 text-gold-300" style={{ bottom: '4px' }}>
              <Skull size={26} strokeWidth={1.6} aria-hidden="true" />
            </span>
            <span className="absolute top-1.5 left-1/2 -translate-x-1/2 text-xs font-serif text-gold-400 z-10">
              {i + 1}
            </span>
          </button>
        ))}
      </div>

      <div className="flex items-center gap-2 text-xs font-serif">
        <span className="text-gold-500 w-14 shrink-0">击退</span>
        <div className="flex-1 h-2 bg-ocean-700 rounded-full overflow-hidden">
          <div ref={waveBarRef} className="h-full bg-safe-300/85 rounded-full" style={{ width: '0%' }} />
        </div>
        <span ref={waveTextRef} className="text-gold-300 w-12 text-right">0/{BOARDING_WAVES}</span>
      </div>

      <p className="text-gold-300 text-xs font-serif text-center h-4">{hint}</p>
      <p className="text-xs font-serif text-gold-600 text-center">
        {touch ? '直接点跳板 · 进度条见红时推他' : '按 1 / 2 / 3 或直接点跳板 · 进度条见红时推他'}
      </p>
    </div>
  )
}
