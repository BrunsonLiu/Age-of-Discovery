/**
 * 航海日志里"这趟带回来一张画"的唯一取图口。
 *
 * 为什么单独抽一层：图标/插图以后会换（`ASSET-PROMPTS.md` P2 的
 * `sighting_<region>.png` 是线描速写，比港口油画更适合当页首插图）。
 * 组件里直接写 `portImage(...)` 的话，换素材要改渲染代码；这里换就只改一处。
 *
 * 现在用港口图：20 港都有（按区域回落），显示在 296px 宽、72px 高的横条里，
 * 源图 3.6:1、显示 4.1:1，只上下裁一点，构图基本不丢。
 */
import { portImage } from '@/data/portImages'
import { ports } from '@/data/ports'

const BASE = (import.meta.env?.BASE_URL as string | undefined) || '/'

/** 传港口 id；没有港口（称号页/应验页）返回 undefined，调用方据此不出图 */
export function logbookArt(portId: number | null | undefined): string | undefined {
  if (portId == null) return undefined
  if (!ports.some(p => p.id === portId)) return undefined
  return portImage(portId)
}

/**
 * 页头静物（第七批 D 组，2026-12-17）：四个页签各一张「桌上一景」。
 *
 *   task    木桌上的委托单、印蜡与钱袋
 *   journal 摊开的航海日志、羽毛笔与墨水瓶
 *   atlas   摊开的海图、分规与罗盘
 *   rival   酒馆桌上的酒杯、牌与蜡烛
 *
 * 【为什么四个页签里只有这四个】成就页（achievement）本来就有三张段头静物
 * （`src/assets/logbook/lore|trade|voyage.webp`），这一组只补其余四页。
 *
 * 【为什么走 public】这四张与成就那三张同规格（240×150，桌面显示 96×60）：
 * 四张合计 44.5KB，只在翻开对应页签时才请求；留在 `src/assets` 反而会被
 * 打进册子那个 chunk，和首屏抢带宽。
 */
export type LogbookPlateTab = 'task' | 'journal' | 'atlas' | 'rival'

const LOGBOOK_PLATES: Record<LogbookPlateTab, string> = {
  task: `${BASE}assets/logbook/task.webp`,
  journal: `${BASE}assets/logbook/journal.webp`,
  atlas: `${BASE}assets/logbook/atlas.webp`,
  rival: `${BASE}assets/logbook/rival.webp`,
}

export function logbookTabArt(tab: LogbookPlateTab | null | undefined): string | undefined {
  return tab ? LOGBOOK_PLATES[tab] : undefined
}
