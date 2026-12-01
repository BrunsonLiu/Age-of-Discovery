import { useEffect, useRef, useState } from 'react'
import { Coins } from 'lucide-react'
import {
  GAMBLE_ROUNDS,
  GAMBLE_STAKE,
  type GambleSide,
  type GambleState,
  type MiniGameModifiers,
  cashOutGamble,
  createGambleState,
  dealGamble,
  gamblePerformance,
  nextGambleRound,
  placeGambleBet,
  skipGambleRound,
} from '@/utils/miniGame'
import { useMiniGameLoop } from '@/hooks/useMiniGameLoop'
import { useIsTouchPrimary, useShortViewport } from '@/hooks/useIsMobile'
import { useFxStore as useFx } from '@/store/useFxStore'

/**
 * 赌博：押注对赌。
 *
 * 庄家摇一个点数，但只报出一个含而不露的区间。
 * 玩家选「押大」「押小」「不押」——或者见好就收，把筹码收进兜里。
 *
 * 【为什么写"筹码"而不是"金币"】这一局的钱**不进玩家钱袋**：
 * bankroll 只在 0..100 之间记分，最终折成 0~1 的操作评分，
 * 由它去拨动事件结局的概率（庄家狂欢那个事件结算的是士气，一分钱不给）。
 * 原来界面上写「赌本 / 盈亏 +20 / 带着 120 走人」，玩家以为自己的金币在动，
 * 结算完发现金币没变 —— 屏幕数字和实际变化对不上，是这个项目最不能容忍的一种。
 * 改成"甲板上的彩头"，单位不再是金，界面就与机制一致了。
 *
 * 视觉：中间是庄家的区间牌，下方是彩头数，右侧三个下注按钮。
 */
export default function GambleGame({ modifiers, onDone }: {
  modifiers: MiniGameModifiers
  onDone: (score: number) => void
}) {
  const stateRef = useRef<GambleState | null>(null)
  const short = useShortViewport()
  const touch = useIsTouchPrimary()
  const [hint, setHint] = useState('')
  const [bankroll, setBankroll] = useState(0)
  const [round, setRound] = useState(1)
  const [revealed, setRevealed] = useState(false)

  const rangeRef = useRef<HTMLSpanElement>(null)
  const dealerRef = useRef<HTMLSpanElement>(null)
  const playerRef = useRef<HTMLSpanElement>(null)
  const pnlRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const s = dealGamble(createGambleState(), modifiers, Math.random)
    stateRef.current = s
    setBankroll(s.bankroll)
    setHint('庄家报了区间——押大还是押小？')
  }, [modifiers])

  // 下注后延迟推进到下一手（给玩家看结果的时间）
  const pendingRef = useRef<number | null>(null)

  useMiniGameLoop<GambleState>({
    active: true,
    stateRef,
    runtime: {
      create: createGambleState,
      step: (s) => s.finished,
      onKey: (s, key) => {
        if (s.finished) return false
        if (s.revealed) return false

        if (key === 'ArrowUp' || key === 'w' || key === 'W') {
          bet(s, 'high')
          return true
        }
        if (key === 'ArrowDown' || key === 's' || key === 'S') {
          bet(s, 'low')
          return true
        }
        if (key === ' ' || key === 'Enter') {
          // 收手：保住当前赌本
          cashOutGamble(s)
          setHint('见好就收，把彩头洗了牌（这一局不进钱袋）')
          setBankroll(s.bankroll)
          useFx.getState().cue('task')
          return true
        }
        if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'a' || key === 'A' || key === 'd' || key === 'D') {
          // 跳过这一手
          skipGambleRound(s)
          setHint('这一手不押')
          setRevealed(true)
          scheduleNext(s)
          return true
        }
        return false
      },
      score: (s) => gamblePerformance(s, modifiers),
    },
    onFinish: (score) => onDone(score),
    render: (s) => {
      if (rangeRef.current) {
        rangeRef.current.textContent = s.revealed && s.dealer > 0
          ? `${s.dealer}`
          : `${s.low} ~ ${s.high}`
      }
      /*
       * 庄家的点数**开牌之后才能露**。
       *
       * 【2026-12-01 实测】原来这里只判 `s.dealer > 0`，而 dealGamble 一发牌
       * 就把真实点数写进了 s.dealer —— 于是牌还没押，界面上就写着「庄家 4」，
       * 旁边还配着「区间 2 ~ 6」。玩家直接读答案：押大押小一算就知道，
       * 赌局彻底没有赌的成分。判据必须和 rangeRef 一样挂在 s.revealed 上。
       */
      if (dealerRef.current) {
        dealerRef.current.textContent = s.revealed && s.dealer > 0 ? String(s.dealer) : '?'
      }
      if (playerRef.current) playerRef.current.textContent = s.player > 0 ? String(s.player) : '?'
      if (pnlRef.current) {
        pnlRef.current.textContent = `${s.pnl >= 0 ? '+' : ''}${s.pnl}`
        pnlRef.current.style.color = s.pnl >= 0 ? '#7dd3a0' : '#e07b5a'
      }
    },
  })

  function bet(s: GambleState, side: GambleSide) {
    const { won } = placeGambleBet(s, side, modifiers, Math.random)
    setHint(won ? `押中了！庄家 ${s.dealer} 点，你 ${s.player} 点` : `没押中——庄家 ${s.dealer} 点，你 ${s.player} 点`)
    setBankroll(s.bankroll)
    setRevealed(true)
    useFx.getState().cue(won ? 'milestone' : 'impact')
    scheduleNext(s)
  }

  function scheduleNext(s: GambleState) {
    if (pendingRef.current !== null) window.clearTimeout(pendingRef.current)
    pendingRef.current = window.setTimeout(() => {
      pendingRef.current = null
      nextGambleRound(s)
      if (s.finished) return
      dealGamble(s, modifiers, Math.random)
      setBankroll(s.bankroll)
      setRevealed(false)
      setRound(s.round + 1)
      setHint('庄家报了区间——押大还是押小？')
    }, 1100)
  }

  useEffect(() => () => {
    if (pendingRef.current !== null) window.clearTimeout(pendingRef.current)
  }, [])

  return (
    <div className={short ? 'p-2 space-y-1.5' : 'p-5 space-y-3'}>
      {/* 庄家的区间牌。横屏 390px 高时压低上下留白与字号，
          保证「见好就收」也在首屏内，而不是要滚动才找得到。 */}
      <div className={`rounded-lg border-2 border-gold-700/40 bg-ocean-800/60 ${short ? 'p-2' : 'p-4'} text-center`}>
        <p className="text-xs font-serif text-gold-600 mb-1">
          {revealed ? '庄家开牌' : '庄家报了区间（点数在此范围内）'}
        </p>
        <div className={`${short ? 'text-2xl' : 'text-3xl'} font-serif text-gold-200 tracking-widest`}>
          <span ref={rangeRef}>{'--'}</span>
        </div>
        <div className="flex items-center justify-center gap-4 mt-2 text-xs font-serif">
          <span className="text-gold-500">庄家 <span ref={dealerRef} className="text-gold-200">?</span></span>
          <span className="text-gold-500">你 <span ref={playerRef} className="text-gold-200">?</span></span>
        </div>
      </div>

      {/* 赌本 */}
      <div className="flex items-center justify-between text-xs font-serif">
        <span className="text-gold-500">
          筹码 <span className="text-gold-200 text-base">{bankroll}</span> 枚
        </span>
        <span className="text-gold-500">
          净胜 <span ref={pnlRef} className="text-base">+0</span>
        </span>
        <span className="text-gold-500">第 {round}/{GAMBLE_ROUNDS} 手</span>
      </div>

      <p className="text-gold-300 text-xs font-serif text-center h-4">{hint}</p>

      {/* 下注按钮 */}
      <div className="grid grid-cols-3 gap-2">
        <button
          tabIndex={-1}
          data-testid="gamble-bet-high"
          onClick={() => { const s = stateRef.current; if (s && !s.revealed) bet(s, 'high') }}
          className={`${short ? 'py-2' : 'py-3'} rounded-lg border border-gold-700/40 bg-ocean-800/60 hover:bg-gold-700/30 press transition-all`}
        >
          <div className="text-lg text-gold-200">押大 ↑</div>
          <div className="text-xs font-serif text-gold-500 mt-0.5">赢 {GAMBLE_STAKE} 枚</div>
        </button>
        <button
          tabIndex={-1}
          onClick={() => { const s = stateRef.current; if (s && !s.revealed) bet(s, 'low') }}
          className={`${short ? 'py-2' : 'py-3'} rounded-lg border border-gold-700/40 bg-ocean-800/60 hover:bg-gold-700/30 press transition-all`}
        >
          <div className="text-lg text-gold-200">押小 ↓</div>
          <div className="text-xs font-serif text-gold-500 mt-0.5">赢 {GAMBLE_STAKE} 枚</div>
        </button>
        <button
          tabIndex={-1}
          onClick={() => { const s = stateRef.current; if (s && !s.revealed) { skipGambleRound(s); setRevealed(true); scheduleNext(s) } }}
          className={`${short ? 'py-2' : 'py-3'} rounded-lg border border-gold-700/40 bg-ocean-800/60 hover:bg-gold-700/30 press transition-all`}
        >
          <div className="text-lg text-gold-200">不押 ←→</div>
          <div className="text-xs font-serif text-gold-500 mt-0.5">观望一手</div>
        </button>
      </div>

      <button
        tabIndex={-1}
        onClick={() => { const s = stateRef.current; if (s && !s.finished) { cashOutGamble(s); setBankroll(s.bankroll); setHint('见好就收，把彩头洗了牌（这一局不进钱袋）') } }}
        className="w-full flex items-center justify-center gap-1.5 py-2 text-xs font-serif text-gold-300 bg-ocean-800/60 hover:bg-gold-700/25 rounded-lg press transition-all"
      >
        <Coins size={12} aria-hidden="true" />
        {touch ? '见好就收' : '见好就收（空格）'} · 带着 {bankroll} 枚筹码
      </button>
    </div>
  )
}
