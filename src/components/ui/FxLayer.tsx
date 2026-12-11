import { useEffect, useState } from 'react'
import { useFxStore, type FxEvent } from '@/store/useFxStore'
import { playCue } from '@/utils/audio'
import { EASE_STANDARD } from '@/utils/motion'

/**
 * 「兑现层」：把游戏里原本只是数字变化的结果，变成看得见、听得到的瞬间。
 *
 * 订阅 useFxStore 的一次性队列。为保证音效全部同步触发、且不会被
 * React 批处理吞掉，组件常驻挂载并自持渲染队列。
 */

interface Toast extends FxEvent {
  born: number
}

const TOAST_MS = 1600
const FLASH_MS = 460
const BANNER_MS = 2600

const TONE_TEXT: Record<string, string> = {
  gold: 'text-gold-300',
  /*
   * danger 用 300 而不是 400：这一层现在自带 `bg-black/80` 的底衬，
   * 400 压在那块底上只有 2.44:1（它是中间调，底色越暗越接近它反而越糊）；
   * 300 在最坏位置实测 4.30:1，过 18px 粗体的 3.0 线。理由详见下面飘字的注释。
   */
  danger: 'text-danger-300',
  safe: 'text-safe-300',
  plain: 'text-gold-100',
}

export default function FxLayer() {
  const [toasts, setToasts] = useState<Toast[]>([])
  const [flash, setFlash] = useState<{ id: string; tone: string } | null>(null)
  const [banner, setBanner] = useState<Toast | null>(null)

  useEffect(() => {
    const apply = (events: FxEvent[]) => {
      if (events.length === 0) return
      const now = Date.now()
      const newToasts: Toast[] = []

      for (const e of events) {
        // 音效逐条触发，多个音同时响起时天然形成和声
        if (e.sound) playCue(e.sound)

        if (e.kind === 'float') {
          newToasts.push({
            ...e,
            id: e.id,
            x: e.x ?? 50 + (Math.random() * 10 - 5),
            y: e.y ?? 44,
            born: now + newToasts.length * 110,
          })
        } else if (e.kind === 'flash') {
          setFlash({ id: e.id, tone: e.tone })
        } else if (e.kind === 'banner') {
          setBanner({ ...e, born: now })
        }
      }

      if (newToasts.length > 0) {
        setToasts((prev) => [...prev, ...newToasts].slice(-14))
      }
    }

    apply(useFxStore.getState().consume())
    return useFxStore.subscribe((state, prev) => {
      if (state.events === prev.events) return
      apply(useFxStore.getState().consume())
    })
  }, [])

  useEffect(() => {
    if (!flash) return
    const t = setTimeout(() => setFlash(null), FLASH_MS)
    return () => clearTimeout(t)
  }, [flash])

  useEffect(() => {
    if (!banner) return
    const t = setTimeout(() => setBanner(null), BANNER_MS)
    return () => clearTimeout(t)
  }, [banner])

  return (
    <>
      {/* 飘字：金币 / 声望 / 消耗，出现在场地中部 */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" style={{ zIndex: 65 }}>
        {toasts.map((t) => (
          <div
            key={t.id}
            className="absolute animate-float-up"
            style={{ left: `${t.x}%`, top: `${t.y}%`, transform: 'translate(-50%, -50%)', animationDelay: `${Math.max(0, t.born - Date.now())}ms` }}
            onAnimationEnd={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
          >
            {/*
              【飘字必须自带底色，光靠文字色救不了】
              这一层是全项目唯一没有底的地方：字直接压在海图上，同一句「无法买入」
              可能落在深海上、也可能落在亮羊皮纸的陆地上。2026-12-11 实测：
                danger-400 在羊皮纸 rgb(211,189,154) 上 2.97:1
                danger-400 在深海 rgb(18,42,64) 上 2.71:1   ← 连"深色底更安全"都不成立
              而且**降不透明度会越调越糟**：danger-400 自己是中间调（L=0.144），
              底色越接近它，比值越接近 1（黑 55% 压羊皮纸上只剩 1.35:1）。
              所以方向只能是"给它一块固定的暗底"，不是"换个更亮/更暗的红"：

              底衬取 black/80 而不是 /75，是算出来的，不是审美：
                最坏位置（地图最亮那片北非羊皮纸 rgb(202,181,144)）实测
                /75 → 3.85:1    /80 → 4.30:1（18px 粗体，门槛 3.0）
              单看 3.85 也过线，但把不透明度代进合成公式就能看出差别：
                /75 遇纯白底 → rgb(64,64,64)，danger-300 只剩 2.96:1，**差 0.04 破线**；
                /80 遇纯白底 → rgb(51,51,51)，是 3.60:1。
              也就是说 /80 之后，**地图上不存在能把这块字压到 3.0 以下的背景**，
              这条不再是"这次刚好压在亮陆地上也过了"，而是关了顶。
              顺带把 sub 那行也罩进去 —— 它是 12px，门槛 4.5，最坏位置 6.78:1。
              底衬已经足够暗之后，原来那圈 drop-shadow 就不需要了（省一次合成）。
            */}
            <div className="rounded bg-black/80 px-2.5 py-1 text-center">
              <div className={`text-lg font-serif font-bold whitespace-nowrap ${TONE_TEXT[t.tone] ?? TONE_TEXT.plain}`}>
                {t.text}
              </div>
              {t.sub && (
                <div className="text-xs font-serif text-gold-400 text-center">
                  {t.sub}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* 全屏闪光：遭遇 / 发现 / 里程碑 */}
      {flash && (
        <div
          key={flash.id}
          className={`pointer-events-none fixed inset-0 animate-fx-flash ${
            flash.tone === 'danger' ? 'bg-danger-500/25' : flash.tone === 'safe' ? 'bg-safe-400/20' : 'bg-gold-300/20'
          }`}
          style={{ zIndex: 66 }}
        />
      )}

      {/* 屏下横幅：里程碑 / 胜利这类值得停一下的时刻 */}
      {banner && (
        <div
          data-testid="fx-banner-rack"
          className="pointer-events-none fixed inset-x-0 fx-banner-rack flex justify-center"
          style={{ zIndex: 67 }}
        >
          <div
            key={banner.id}
            className={`animate-banner-in parchment-bg border-2 rounded-xl px-6 py-3 text-center shadow-2xl ${
              banner.tone === 'safe' ? 'border-safe-400/60' : 'border-gold-400/60'
            }`}
          >
            {/* 
              标题必须用**深墨**，不能用 TONE_TEXT 里的金色。
              实测：横幅底是羊皮纸 #efdcb0，而 gold-300 是 #e5c35c，
              两者对比度只有 **1.27:1**（可读性下限 4.5:1）——标题几乎看不见，
              只剩一圈金边和一团模糊的浅黄。而横幅在每次选方针时都会弹，
              是全场最高频的一条反馈，"看不清"等于没有反馈。
              语气（gold / safe / danger）仍然保留在边框上，不丢信息。
            */}
            <div className="pirate-title text-xl text-[#2b1e0e]">{banner.text}</div>
            {banner.sub && <div className="font-serif text-xs mt-0.5 text-[#5a4526]">{banner.sub}</div>}
          </div>
        </div>
      )}

      <style>{`
        @keyframes fxFloatUp {
          0%   { opacity: 0; transform: translate(-50%, 6px) scale(0.9); }
          18%  { opacity: 1; transform: translate(-50%, -6px) scale(1.06); }
          70%  { opacity: 1; transform: translate(-50%, -30px) scale(1); }
          100% { opacity: 0; transform: translate(-50%, -52px) scale(1); }
        }
        /* 曲线取 utils/motion.ts 的 EASE_STANDARD（全项目一条通用曲线） */
        .animate-float-up { animation: fxFloatUp ${TOAST_MS}ms ${EASE_STANDARD} forwards; }

        @keyframes fxFxFlash {
          0%   { opacity: 0; }
          12%  { opacity: 1; }
          100% { opacity: 0; }
        }
        .animate-fx-flash { animation: fxFxFlash ${FLASH_MS}ms ease-out forwards; }

        @keyframes fxBannerIn {
          0%   { opacity: 0; transform: translateY(24px) scale(0.94); }
          12%  { opacity: 1; transform: translateY(0) scale(1); }
          86%  { opacity: 1; transform: translateY(0) scale(1); }
          100% { opacity: 0; transform: translateY(-8px) scale(0.99); }
        }
        .animate-banner-in { animation: fxBannerIn ${BANNER_MS}ms ${EASE_STANDARD} forwards; }
      `}</style>
    </>
  )
}
