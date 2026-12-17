import type { MiniGameId } from '@/types'

/**
 * 七个小游戏的开场横幅（第七批 A 组，2026-12-17）。
 *
 * 落点 `public/assets/minigames/mg_<id>.webp`，960×336（2.857:1 超宽横幅，
 * 与面板 480 宽时的显示 480×168 是 2 倍；源 2120×742 整幅缩下来零裁切），q0.80，
 * 单张 31~52KB。只在真正进了小游戏才请求，不进首屏。
 *
 * 两个地方用它（见 `MiniGameOverlay`）：
 *   · 开场屏：面板标题栏下的整宽横幅（`data-testid="minigame-banner"`）
 *   · 进行中：游戏区背后的压暗底图（`data-testid="minigame-bg"`），
 *     1/4 透明度 + 深褐渐变盖住，控件强度不受影响
 *
 * 画面里不出现刻度/数字/文字、底部 15% 不放主体（清单硬要求），
 * 所以横幅下缘压渐变、结算文字压在底部也不会读不清。
 */
const BASE = (import.meta.env?.BASE_URL as string | undefined) || '/'

export const MINI_GAME_ART: Record<MiniGameId, string> = {
  storm: `${BASE}assets/minigames/mg_storm.webp`,
  boarding: `${BASE}assets/minigames/mg_boarding.webp`,
  escape: `${BASE}assets/minigames/mg_escape.webp`,
  lookout: `${BASE}assets/minigames/mg_lookout.webp`,
  gamble: `${BASE}assets/minigames/mg_gamble.webp`,
  haggle: `${BASE}assets/minigames/mg_haggle.webp`,
  cannon: `${BASE}assets/minigames/mg_cannon.webp`,
}

export function miniGameArt(id: MiniGameId | null | undefined): string | undefined {
  return id ? MINI_GAME_ART[id] : undefined
}
