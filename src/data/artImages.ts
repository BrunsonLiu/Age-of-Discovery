/**
 * 第六批素材（2026-12-07）的地址表：国徽 / 遗物 / 漂流物 / 称号 / 传说。
 *
 * 【为什么放 public 而不是 src/assets】
 * 这 23 张图标是**按 id 取图**的（遗物 id、称号 id 都是数据里的字符串），
 * 放进 src 就得用 `import.meta.glob(..., eager)`，那会把 23×8KB 全塞进主包——
 * 而它们只在图鉴 / 船长页出现，首屏一个字都用不上。
 * 走 `public/` + 路径，等于按需取：打开册子才拉那几张。
 * 代价是缺文件会 404，所以每个使用点都保留原来的图标兜底（见各组件）。
 *
 * 【为什么尺寸这么定】
 *   国徽  显示 36px → 落 96（DPR2 是 72，留 1.3 倍余量）
 *   遗物  显示 64px → 落 128（正好 2 倍）
 *   漂流物 显示 48~56 → 落 128
 *   称号  显示 56px → 落 128
 *   传说  显示约 180 宽 → 落 640×360
 * 源图都是 512²（传说 768×432），转换脚本是 `scripts/batch06_to_webp.mjs`：
 * 带 alpha 的按 alpha 边界裁掉留白（否则同样 64px 格里"谁留白多谁看着小"）。
 *
 * 【文件名约定】
 *   · 国徽：落成 `<nation.id>.webp`（源文件名是 crest_portugal.png）
 *   · 其余：与数据里的 id 一一对应，不加前缀 —— 和勋章（`achievements/<id>.webp`）一致
 */
const BASE = (import.meta.env?.BASE_URL as string | undefined) || '/'

const art = (dir: string, id: string) => `${BASE}assets/${dir}/${id}.webp`

/** 五国国徽（选旗页卡片，36px） */
const CREST_ART: Record<string, string> = {
  portugal: art('crest', 'portugal'),
  spain: art('crest', 'spain'),
  england: art('crest', 'england'),
  netherlands: art('crest', 'netherlands'),
  china: art('crest', 'china'),
}

/** 九件海上遗物（图鉴 64px；海图上仍是程序化线描，见 SeaRelics） */
const RELIC_ART: Record<string, string> = {
  dias_mast: art('relics', 'dias_mast'),
  mozambique_padrao: art('relics', 'mozambique_padrao'),
  san_salvador_anchor: art('relics', 'san_salvador_anchor'),
  blackbeard_wheel: art('relics', 'blackbeard_wheel'),
  zhenghe_anchor: art('relics', 'zhenghe_anchor'),
  galleon_compass: art('relics', 'galleon_compass'),
  kraken_rib: art('relics', 'kraken_rib'),
  siren_lyre: art('relics', 'siren_lyre'),
  dias_padrao: art('relics', 'dias_padrao'),
}

/** 四种海面漂流物（图鉴 48~56px） */
const DEBRIS_ART: Record<string, string> = {
  barrel: art('debris', 'barrel'),
  crate: art('debris', 'crate'),
  coins: art('debris', 'coins'),
  bottle: art('debris', 'bottle'),
}

/** 五枚称号徽记（船长页 56px；与勋章同一套黄铜浮雕语言，但不带绶带） */
const TITLE_ART: Record<string, string> = {
  ironhand: art('titles', 'ironhand'),
  mercyful: art('titles', 'mercyful'),
  gambler: art('titles', 'gambler'),
  keeper: art('titles', 'keeper'),
  hoarder: art('titles', 'hoarder'),
}

/** 五张国别传说（图鉴 / 日志，约 180px 宽） */
const LEGEND_ART: Record<string, string> = {
  'sao-brandao': art('legends', 'sao-brandao'),
  'fountain-youth': art('legends', 'fountain-youth'),
  'hy-brasil': art('legends', 'hy-brasil'),
  'flying-dutchman': art('legends', 'flying-dutchman'),
  guixu: art('legends', 'guixu'),
}

export const crestArt = (nationId?: string | null): string | undefined =>
  (nationId ? CREST_ART[nationId] : undefined)
export const relicArt = (id: string): string | undefined => RELIC_ART[id]
export const debrisArt = (kind: string): string | undefined => DEBRIS_ART[kind]
export const titleArt = (id: string): string | undefined => TITLE_ART[id]
export const legendArt = (id: string): string | undefined => LEGEND_ART[id]
