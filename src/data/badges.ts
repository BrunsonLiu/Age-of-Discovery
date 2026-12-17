/**
 * 派系徽记与船长特质图标。
 *
 * 派系徽记（4 枚）仍是第二批的手绘 SVG（`public/assets/ui/faction_*.svg`）。
 *
 * 船长特质（5 枚）在第七批（2026-12-17）换成了油画黄铜浮雕：
 *   `public/assets/traits/<id>.webp`（源 512² 透明底，转成 128×128 裁 alpha 边界，约 9KB/张）。
 *   原来的 5 枚手绘 SVG（`public/assets/ui/trait_*.svg`）**留着作兜底**：
 *   WebP 404（素材没发出去 / base 写错）时 `<Badge>` 会切到 SVG，
 *   不会出现一个 44px 的破图框。
 *   为什么换：开局「选择你的天赋」那五张卡上，徽章与第六批的 17 枚成就勋章 /
 *   5 枚称号徽记（黄铜浮雕圆章）不是同一套材质，换到同一屏对比就露馅。
 */

const BASE = (import.meta.env?.BASE_URL as string | undefined) || '/'

/** 派系徽记：四个势力各一枚 */
const FACTION_BADGES: Record<string, string> = {
  crown: `${BASE}assets/ui/faction_crown.svg`,
  guild: `${BASE}assets/ui/faction_guild.svg`,
  scholars: `${BASE}assets/ui/faction_scholars.svg`,
  brethren: `${BASE}assets/ui/faction_brethren.svg`,
}

/** 船长特质图标：五选一的五个特质各一枚（第七批油画黄铜浮雕） */
const TRAIT_ICONS: Record<string, string> = {
  merchant: `${BASE}assets/traits/merchant.webp`,
  bulwark: `${BASE}assets/traits/bulwark.webp`,
  leader: `${BASE}assets/traits/leader.webp`,
  explorer: `${BASE}assets/traits/explorer.webp`,
  surgeon: `${BASE}assets/traits/surgeon.webp`,
}

/** 特质图标的兜底（第二批手绘 SVG）：WebP 加载失败时切回这里 */
const TRAIT_ICON_FALLBACK: Record<string, string> = {
  merchant: `${BASE}assets/ui/trait_merchant.svg`,
  bulwark: `${BASE}assets/ui/trait_bulwark.svg`,
  leader: `${BASE}assets/ui/trait_leader.svg`,
  explorer: `${BASE}assets/ui/trait_explorer.svg`,
  surgeon: `${BASE}assets/ui/trait_surgeon.svg`,
}

/** 取派系徽记；未知 id 回退王室 */
export function factionBadge(id: string | undefined): string {
  return (id && FACTION_BADGES[id]) || FACTION_BADGES.crown
}

/** 取特质图标；未知 id 回退商界血脉 */
export function traitIcon(id: string | null | undefined): string {
  return (id && TRAIT_ICONS[id]) || TRAIT_ICONS.merchant
}

/** 取特质图标的 SVG 兜底（WebP 加载失败时用）；未知 id 同回退商界血脉 */
export function traitIconFallback(id: string | null | undefined): string {
  return (id && TRAIT_ICON_FALLBACK[id]) || TRAIT_ICON_FALLBACK.merchant
}
