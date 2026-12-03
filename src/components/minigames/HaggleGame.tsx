import { useEffect, useRef, useState } from 'react'
import {
  HAGGLE_CEILING,
  HAGGLE_DANGER_LINE,
  HAGGLE_FLOOR,
  HAGGLE_RAISE_STEP,
  HAGGLE_ROUNDS,
  HAGGLE_START_PRICE,
  type HaggleAction,
  type HaggleState,
  type MiniGameModifiers,
  advanceHaggle,
  createHaggleState,
  haggleAction,
  hagglePerformance,
} from '@/utils/miniGame'
import { useMiniGameLoop } from '@/hooks/useMiniGameLoop'
import { useIsTouchPrimary, useShortViewport } from '@/hooks/useIsMobile'
import { useFxStore as useFx } from '@/store/useFxStore'

/**
 * 贸易议价：价格拉锯。
 *
 * 对方每轮压价，玩家三选一：加价（↑，可能谈崩）／成交（↓，按当前价落袋）／
 * 收手（空格，对方因为你态度坚决而多让一步）。
 *
 * 这是四个新原型里唯一没有时间压力的——它考的是分寸感：
 * 什么时候该再顶一手、什么时候该见好就收。
 *
 * 视觉：一条价格标尺，滑块标出当前报价，底线标出对方的心理底价。
 */

/*
 * 【为什么界面上的数字不带"金"】
 * 标尺上的 60 / 118 / 130 是**这一单谈到哪儿了**的刻度，不是到手的钱：
 * 最终只折算成 0~1 的操作评分，由它去拨动事件结局的概率
 * （「西班牙珍宝船队·尝试贸易」那个事件无论谈成什么价，结算都是 +30 金，
 *  谈崩才是 -30 —— 与 124 还是 118 没有对应关系）。
 * 原来界面写「当前报价 124 金」「成交：124 金」，玩家会以为自己在谈这单的真金白银，
 * 结算完对不上 —— 屏幕数字必须等于实际变化，这条在这个项目里没有例外。
 */

export default function HaggleGame({ modifiers, onDone }: {
  modifiers: MiniGameModifiers
  onDone: (score: number) => void
}) {
  const stateRef = useRef<HaggleState | null>(null)
  const short = useShortViewport()
  const touch = useIsTouchPrimary()
  const [price, setPrice] = useState(HAGGLE_START_PRICE)
  const [hint, setHint] = useState('对方开口报价了。')
  const [broken, setBroken] = useState(false)

  const markerRef = useRef<HTMLDivElement>(null)
  const floorRef = useRef<HTMLDivElement>(null)
  const roundRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    stateRef.current = createHaggleState()
  }, [])

  useMiniGameLoop<HaggleState>({
    active: true,
    stateRef,
    runtime: {
      create: createHaggleState,
      step: (s) => {
        // 玩家还没动作时，停在当前轮；动作后由 UI 显式推进
        return s.finished
      },
      onKey: (s, key) => {
        if (s.finished) return false
        if (key === 'ArrowUp' || key === 'w' || key === 'W') {
          act(s, 'raise')
          return true
        }
        if (key === 'ArrowDown' || key === 's' || key === 'S') {
          act(s, 'concede')
          return true
        }
        if (key === ' ' || key === 'Enter') {
          act(s, 'accept')
          return true
        }
        return false
      },
      score: (s) => hagglePerformance(s, modifiers),
    },
    onFinish: (score) => onDone(score),
    render: (s) => {
      // 标尺范围：底线 → 对方上限（超出上限就是贪心区）
      const span = HAGGLE_CEILING + 20 - HAGGLE_FLOOR
      const ratio = Math.max(0, Math.min(1, (s.price - HAGGLE_FLOOR) / span))
      if (markerRef.current) {
        markerRef.current.style.left = `${ratio * 100}%`
        markerRef.current.style.background = s.broken
          ? '#e07b5a'
          : s.price >= HAGGLE_DANGER_LINE ? '#f0d88a' : '#7dd3a0'
      }
      if (floorRef.current) {
        const fr = Math.max(0, Math.min(1, (s.floor - HAGGLE_FLOOR) / span))
        floorRef.current.style.left = `${fr * 100}%`
      }
      /*
       * 【2026-12-01 实测到的一处重复】外层 JSX 已经写了「第 <span ref>/{HAGGLE_ROUNDS} 轮」，
       * 这里又拼了一遍 `/${HAGGLE_ROUNDS}` —— 屏幕上读作「第 0/8/8 轮」。
       * ref 只负责当前第几轮（s.round 从 0 起，所以 +1），分母归外层。
       */
      if (roundRef.current) roundRef.current.textContent = String(Math.min(HAGGLE_ROUNDS, s.round + 1))
    },
  })

  function act(s: HaggleState, action: HaggleAction) {
    const { broke, closed } = haggleAction(s, action, Math.random, modifiers)
    setPrice(s.broken ? 0 : (closed ? s.finalPrice : s.price))
    if (broke) {
      setBroken(true)
      setHint('对方拂袖而去——这笔生意黄了')
      useFx.getState().cue('impact')
      return
    }
    if (closed) {
      setHint(`成交：价码 ${s.finalPrice}，这一步谈得漂亮`)
      useFx.getState().cue('milestone')
      return
    }
    // 加价成功但还没成交：对方继续压价
    setHint('对方再加价了一轮……')
    useFx.getState().cue('sail')
    window.setTimeout(() => {
      const st = stateRef.current
      if (!st || st.finished) return
      advanceHaggle(st, 0.016, Math.random)
      setPrice(st.price)
      if (st.broken) {
        setBroken(true)
        setHint('对方拂袖而去——这笔生意黄了')
        useFx.getState().cue('impact')
      } else {
        setHint(`对方压价到 ${st.price}`)
      }
    }, 450)
  }

  return (
    <div className={short ? 'p-2 space-y-2' : 'p-5 space-y-4'}>
      {/* 价格标尺 */}
      <div>
        <div className="flex items-center justify-between text-xs font-serif text-gold-600 mb-2">
          <span>价码标尺（刻度，不是金币）</span>
          <span>第 <span ref={roundRef}>1</span>/{HAGGLE_ROUNDS} 轮</span>
        </div>
        <div className={`relative ${short ? 'h-8' : 'h-10'} rounded-lg border border-gold-700/30 bg-ocean-800/60 overflow-hidden`}>
          {/* 刻度 */}
          <div className="absolute inset-0 flex justify-between px-1 pointer-events-none">
            {[0, 1, 2, 3, 4, 5, 6, 7].map(i => (
              <span key={i} className="w-px bg-gold-700/25" />
            ))}
          </div>
          {/* 危险线：报价越过这里，对方开始翻脸 */}
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-amber-500/60"
            style={{ left: `${((HAGGLE_DANGER_LINE - HAGGLE_FLOOR) / (HAGGLE_CEILING + 20 - HAGGLE_FLOOR)) * 100}%` }}
            title="危险线"
          />
          {/* 对方底线 */}
          <div
            ref={floorRef}
            className="absolute top-0 bottom-0 w-0.5 bg-rose-500/70"
            style={{ left: '0%' }}
            title="对方底线"
          />
          {/* 当前报价滑块 */}
          <div
            ref={markerRef}
            className="absolute top-1 bottom-1 w-2 -ml-1 rounded-full shadow-[0_0_10px_rgba(240,216,138,0.8)] transition-none"
            style={{ left: '50%', background: '#7dd3a0' }}
          />
        </div>
        {/*
          * 【320 上三段标签挤成一句话】三段的实宽是 86 + 54 + 103 = 243，
          * 而行内只有 254 —— 相邻只隔 5px，读起来是
          * 「他肯卖的最低 60 危险线 118 他能接受的最高 130」一整句。
          * 窄屏只省掉两个「他」：主语在这一屏里只有一个人（对手），
          * 省下 24px 后两处间隙 5→17px，三段各自成段；≥380 文案一字不动。
          */}
        <div className="flex justify-between text-xs font-serif text-gold-600 mt-1">
          <span className="text-danger-300"><span className="max-[379px]:hidden">他</span>肯卖的最低 {HAGGLE_FLOOR}</span>
          <span className="text-gold-500">危险线 {HAGGLE_DANGER_LINE}</span>
          <span><span className="max-[379px]:hidden">他</span>能接受的最高 {HAGGLE_CEILING}</span>
        </div>
      </div>

      {/* 当前报价 */}
      <div className={`text-center rounded-lg border border-gold-700/30 bg-ocean-800/40 ${short ? 'py-2' : 'py-3'}`}>
        <p className="text-xs font-serif text-gold-600">当前价码</p>
        <p className={`${short ? 'text-2xl' : 'text-3xl'} font-serif text-gold-200`}>
          {broken ? '谈崩' : `${price}`}
        </p>
        <p className="text-xs font-serif text-gold-600 mt-0.5">
          开价 {HAGGLE_START_PRICE} · 对方上限 {HAGGLE_CEILING} · 每加一次 +{HAGGLE_RAISE_STEP}
        </p>
      </div>

      <p className="text-gold-300 text-xs font-serif text-center h-4">{hint}</p>

      {/* 三个动作 */}
      <div className="grid grid-cols-3 gap-2">
        <button
          tabIndex={-1}
          data-testid="haggle-raise"
          onClick={() => { const s = stateRef.current; if (s && !s.finished) act(s, 'raise') }}
          className={`${short ? 'py-2' : 'py-3'} rounded-lg border border-gold-700/40 bg-ocean-800/60 hover:bg-gold-700/30 press transition-all`}
        >
          <div className="text-base text-gold-200">加价 ↑</div>
          <div className="text-xs font-serif text-gold-500 mt-0.5">+{HAGGLE_RAISE_STEP}</div>
        </button>
        <button
          tabIndex={-1}
          onClick={() => { const s = stateRef.current; if (s && !s.finished) act(s, 'concede') }}
          className={`${short ? 'py-2' : 'py-3'} rounded-lg border border-gold-700/40 bg-ocean-800/60 hover:bg-gold-700/30 press transition-all`}
        >
          <div className="text-base text-gold-200">成交 ↓</div>
          <div className="text-xs font-serif text-gold-500 mt-0.5">按这个价成交</div>
        </button>
        <button
          tabIndex={-1}
          onClick={() => { const s = stateRef.current; if (s && !s.finished) act(s, 'accept') }}
          className={`${short ? 'py-2' : 'py-3'} rounded-lg border border-gold-700/40 bg-ocean-800/60 hover:bg-gold-700/30 press transition-all`}
        >
          <div className="text-base text-gold-200">{touch ? '收手' : '收手 ␣'}</div>
          <div className="text-xs font-serif text-gold-500 mt-0.5">对方再让一步</div>
        </button>
      </div>
    </div>
  )
}
