import { useEffect, useRef, useState } from 'react'
import { PersonStanding } from 'lucide-react'
import {
  ESCAPE_DIRS,
  ESCAPE_DIR_KEY,
  ESCAPE_WAVES,
  type EscapeDir,
  type EscapeState,
  type MiniGameModifiers,
  advanceEscape,
  createEscapeState,
  dodgeEscape,
  escapePerformance,
} from '@/utils/miniGame'
import { arrowToDir, useMiniGameLoop } from '@/hooks/useMiniGameLoop'
import { useIsTouchPrimary, useShortViewport } from '@/hooks/useIsMobile'
import { useFxStore as useFx } from '@/store/useFxStore'

/** 方向 → 实际派发的键盘 key（与 arrowToDir 认识的键完全一致） */
const DIR_KEY: Record<EscapeDir, string> = {
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
}

/**
 * 逃脱：方向键闪避。
 *
 * 屏幕上四个方向会亮起一个"来袭方向"，玩家必须在攻击落下前
 * 按下对应的方向键（↑↓←→ 或 WASD）格挡开。
 *
 * 视觉：中央一个"你"的位置，四个方向各有一个来袭指示箭头，
 * 箭头越亮 = 攻击越近。倒计时条同步收缩。
 */
export default function EscapeGame({ modifiers, onDone }: {
  modifiers: MiniGameModifiers
  onDone: (score: number) => void
}) {
  const stateRef = useRef<EscapeState | null>(null)
  const short = useShortViewport()
  const touch = useIsTouchPrimary()
  const [hint, setHint] = useState('')

  // DOM 直改引用
  const arrowRefs = useRef<(HTMLElement | null)[]>([])
  const timerBarRef = useRef<HTMLDivElement>(null)
  const countRef = useRef<HTMLSpanElement>(null)
  const dodgedRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    stateRef.current = createEscapeState()
  }, [])

  useMiniGameLoop<EscapeState>({
    active: true,
    stateRef,
    runtime: {
      create: createEscapeState,
      step: (s, dt) => {
        advanceEscape(s, dt, Math.random, modifiers)
        return s.finished
      },
      onKey: (s, key) => {
        const dir = arrowToDir(key)
        if (!dir) return false
        const { dodged, speed } = dodgeEscape(s, dir)
        if (dodged) {
          setHint(speed > 0.75 ? '漂亮——提前量十足' : '挡住了')
          useFx.getState().cue('sail')
        } else {
          setHint('方向按错了——挨了一下')
          useFx.getState().cue('impact')
        }
        return false
      },
      score: (s) => escapePerformance(s, modifiers),
    },
    onFinish: (score) => onDone(score),
    render: (s) => {
      // 四个箭头：来袭方向高亮 + 缩放，其他方向暗淡
      for (let i = 0; i < ESCAPE_DIRS.length; i++) {
        const el = arrowRefs.current[i]
        if (!el) continue
        const isTarget = s.dir === ESCAPE_DIRS[i]
        const urgent = isTarget && s.timer < 0.45
        el.style.opacity = isTarget ? '1' : '0.22'
        el.style.transform = `scale(${isTarget ? (urgent ? 1.25 : 1.05) : 0.9})`
        el.style.borderColor = isTarget
          ? (urgent ? 'rgba(248,113,113,0.95)' : 'rgba(251,191,36,0.9)')
          : 'rgba(201,169,110,0.25)'
        el.style.background = isTarget
          ? (urgent ? 'rgba(248,113,113,0.22)' : 'rgba(251,191,36,0.18)')
          : 'rgba(15,32,48,0.5)'
      }
      if (timerBarRef.current) {
        const ratio = s.window > 0 ? Math.max(0, s.timer / s.window) : 0
        timerBarRef.current.style.width = `${ratio * 100}%`
        timerBarRef.current.style.background = ratio < 0.32
          ? 'rgba(248,113,113,0.9)'
          : 'rgba(125,211,160,0.85)'
      }
      if (countRef.current) countRef.current.textContent = `${Math.min(ESCAPE_WAVES, s.wave + (s.dir ? 1 : 0))}/${ESCAPE_WAVES}`
      if (dodgedRef.current) dodgedRef.current.textContent = `${s.dodged}`
    },
  })

  return (
    <div className={short ? 'p-2 space-y-1.5' : 'p-5 space-y-3'}>
      {/* 方向键指示盘：中央是"你"，四周是来袭方向。
          横屏 390px 高时缩到 176px：224px 的盘 + 四行状态会把退出入口顶到屏外。 */}
      <div className={`relative mx-auto ${short ? 'w-44 h-44' : 'w-56 h-56'}`}>
        {/* 中央：你自己 */}
        <div className={`absolute inset-0 m-auto ${short ? 'w-14 h-14' : 'w-16 h-16'} rounded-full border-2 border-gold-600/60 bg-ocean-800/70 flex items-center justify-center`}>
          {/* 原来这里是一个彩色 emoji 🧍（Windows 上还带肤色），
              摆在罗盘环正中，是整屏唯一的非铜木颜色。
              换成同源的线性图标：1.6 描边、金色，与侧栏铭牌/小游戏角标一致。 */}
          <PersonStanding size={short ? 24 : 30} strokeWidth={1.6} className="text-gold-300" aria-hidden="true" />
        </div>
        {/* 四个来袭方向。
            触屏上直接点箭头即可：这里派发的就是方向键，
            与键盘玩家走同一条 onKey 路径，判定完全一致。 */}
        {ESCAPE_DIRS.map((dir, i) => {
          const pos: Record<EscapeDir, string> = {
            up: 'left-1/2 -translate-x-1/2 top-0',
            down: 'left-1/2 -translate-x-1/2 bottom-0',
            left: 'left-0 top-1/2 -translate-y-1/2',
            right: 'right-0 top-1/2 -translate-y-1/2',
          }
          return (
            <button
              tabIndex={-1}
              key={dir}
              type="button"
              data-testid={`escape-dir-${dir}`}
              aria-label={`${dir === 'up' ? '上' : dir === 'down' ? '下' : dir === 'left' ? '左' : '右'}方向格挡`}
              onPointerDown={(e) => {
                e.preventDefault()
                window.dispatchEvent(new KeyboardEvent('keydown', {
                  key: DIR_KEY[dir],
                  bubbles: true,
                  cancelable: true,
                }))
              }}
              onContextMenu={(e) => e.preventDefault()}
              ref={el => { arrowRefs.current[i] = el }}
              className={`absolute ${short ? 'w-12 h-12' : 'w-14 h-14'} rounded-lg border-2 flex items-center justify-center text-xl transition-none touch-none select-none active:scale-95 ${pos[dir]}`}
              style={{ opacity: '0.22' }}
            >
              {ESCAPE_DIR_KEY[dir]}
            </button>
          )
        })}
      </div>

      {/* 倒计时条 */}
      <div className="flex items-center gap-2 text-xs font-serif">
        <span className="text-gold-500 w-14 shrink-0">来袭</span>
        <div className="flex-1 h-2 bg-ocean-700 rounded-full overflow-hidden">
          <div ref={timerBarRef} className="h-full rounded-full" style={{ width: '0%' }} />
        </div>
        <span ref={countRef} className="text-gold-300 w-12 text-right">1/{ESCAPE_WAVES}</span>
      </div>

      <div className="flex items-center justify-between text-xs font-serif">
        <span className="text-gold-500">
          已格挡 <span ref={dodgedRef} className="ink-good">0</span> 次
        </span>
        <span className="text-gold-600">{touch ? '直接点亮的那一格' : '方向键或 WASD'}</span>
      </div>

      <p className="text-gold-300 text-xs font-serif text-center h-4">{hint}</p>
    </div>
  )
}
