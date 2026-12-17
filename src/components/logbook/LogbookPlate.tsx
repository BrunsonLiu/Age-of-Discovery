import { logbookTabArt, type LogbookPlateTab } from '@/data/logbookArt'

/**
 * 航海志四个页头的「桌上一景」静物（第七批 D 组，2026-12-17）。
 *
 * 与成就页三张段头的 mark 同一套语言：贴在标题左侧、圆角、外一道细金线、
 * object-cover 不裁形（源图 16:10，240×150，与显示 96×60 同比例）。
 *
 * 尺寸：桌面 96×60 / 手机 72×45（清单硬要求）。
 * 短视口（横屏 844×390，`max-height:520px`）一律用手机那档 72×45 ——
 * 那时宽度虽然过了 sm（640），但高度只剩 390，60 高的图会把
 * 「首屏至少看到 3 天」这类首屏预算挤掉（journal-mobile 守着这一条）。
 *
 * 加载失败时不留破图框：隐藏自己（图没了，标题与底线照常成立）。
 */
export default function LogbookPlate({ tab }: { tab: LogbookPlateTab }) {
  const src = logbookTabArt(tab)
  if (!src) return null
  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      data-testid={`logbook-plate-${tab}`}
      width={96}
      height={60}
      decoding="async"
      onError={(e) => { e.currentTarget.style.visibility = 'hidden' }}
      className="shrink-0 w-[72px] h-[45px] sm:w-24 sm:h-[60px] [@media(max-height:520px)]:w-[72px] [@media(max-height:520px)]:h-[45px] rounded object-cover border border-gold-700/40"
    />
  )
}
