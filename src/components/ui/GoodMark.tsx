import type { ReactNode } from 'react'

/**
 * 货物图形标记。
 *
 * 【为什么要有这个组件】
 * 2026-12-06 用探针量了全项目每一屏的「文字重量」（`.workbuddy/_probe-textweight.mjs`）：
 * 贸易面板 219 个可见中文字、文字墨迹只占屏幕 **1.9%**，常态主界面 130 字 / 1.1%。
 * 所以「文字太多」在体积上不成立 —— 94% 的屏幕是空的。
 * 真正的问题是**通道单一**：十件货、五个价格、三个库存全部走文字这一条通道，
 * 眼睛必须逐条解码才能比较；而形状/位置/长度是可以并行扫的（前注意加工）。
 * 账本已经是列对齐的，缺的那一样就是「我一眼认出这是朗姆酒还是火炮」。
 *
 * 【画法：24 栅格上的单色线稿，不描边不填充】
 * 与 lucide 同一套语法（stroke=currentColor、1.7、圆头、无填充），
 * 因为它要贴在 14px 的中文名左边，任何第二种画风都会读成贴纸。
 * 每件货最多 4 笔，20px 下才不糊 —— 这也是收购芯片里那个 10px 图标被删掉的原因
 * （见 TradePanel 里「品类图标在 10px 下糊成一团」那段），所以这里最小 20。
 *
 * 【真图从哪来】
 * `src/assets/goods/` 下按 `1.png`…`10.png`（或 .webp）命名即可，`import.meta.glob`
 * 在构建期把存在的文件收进来，**没有文件就是空对象，不会 404、不会白屏**。
 * 用户把 512px 透明 PNG 放进那个目录，屏幕上就换成真图，一行代码都不用动；
 * 那时线稿自动退成占位。判据 `test/e2e/goods-mark.mjs` 两类都认，但要求：
 * 每行都有、左边、20px 上下、**十件货不许是同一个符号**。
 */
export type GoodMarkKind = 'art' | 'glyph'

/** 关键词 → 文件名的映射在构建期展开；目录不存在时得到 `{}`。 */
const ART = import.meta.glob('../../assets/goods/*.{png,webp,avif}', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>

/** `/src/assets/goods/3.png` → `3` */
const ART_BY_ID: Record<number, string> = {}
for (const [path, url] of Object.entries(ART)) {
  const m = /\/(\d+)\.(png|webp|avif)$/.exec(path)
  if (m) ART_BY_ID[Number(m[1])] = url
}

const S = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
}

/**
 * 十件货的线稿。每笔都在 3~21 的范围内，四周留 3 栅格给圆头；
 * `data-glyph` 让判据能给每个符号取指纹（跨货不同、同类货相同都靠它）。
 */
const GLYPHS: Record<number, ReactNode> = {
  // 1 朗姆酒：酒桶（三道箍）
  1: (
    <>
      <path {...S} d="M8 4.5h8c1.4 0 2.2 1 2.2 2.3v10.4c0 1.3-.8 2.3-2.2 2.3H8c-1.4 0-2.2-1-2.2-2.3V6.8c0-1.3.8-2.3 2.2-2.3z" />
      <path {...S} d="M5.8 9.2h12.4M5.8 14.8h12.4" />
    </>
  ),
  // 2 象牙：两根交叉的牙（单根弧线在 20px 下读成钩子，交叉才立得住）
  2: (
    <>
      <path {...S} d="M5.6 4.4c3.6 2 5.8 5.2 5.8 9.2 0 2.4-.6 4.4-1.7 5.9" />
      <path {...S} d="M18.4 4.4c-3.6 2-5.8 5.2-5.8 9.2 0 2.4.6 4.4 1.7 5.9" />
      <path {...S} d="M6 4.4h2M16 4.4h2" />
    </>
  ),
  // 3 烟草：带主脉的烟叶
  3: (
    <>
      <path {...S} d="M12 20.2c-.4-6.6 2.6-12.4 8.4-14.6.6 6.9-3 12-8.4 14.6z" />
      <path {...S} d="M12 20.2c1.4-5.2 3.6-8.6 6.8-10.8" />
    </>
  ),
  // 4 火炮：斜置炮管 + 车轮（正面平放的炮管在 20px 下读成一张桌子）
  4: (
    <>
      <path {...S} d="M3.4 15.4l9.8-6.4 2.8 3.6-9.8 6.4z" />
      <path {...S} d="M15.8 8.4l2.8-1.8" />
      <path {...S} d="M6.4 15a2.6 2.6 0 1 0 2.7 2.7" />
      <path {...S} d="M9.1 15l2.6 2.7" />
    </>
  ),
  // 5 蔗糖：糖锥（上小下大的截锥）
  5: (
    <>
      <path {...S} d="M9.6 5.8h4.8l2.6 12.4a1.4 1.4 0 0 1-1.4 1.7H8.4a1.4 1.4 0 0 1-1.4-1.7z" />
      <path {...S} d="M8.6 12h6.8M9.8 5.8c0-1 .9-1.6 2.2-1.6s2.2.6 2.2 1.6" />
    </>
  ),
  // 6 木材：三根端面朝外的原木
  6: (
    <>
      <path {...S} d="M4.4 8.6a3.1 3.1 0 1 0 6.2 0 3.1 3.1 0 1 0-6.2 0z" />
      <path {...S} d="M13.4 8.6a3.1 3.1 0 1 0 6.2 0 3.1 3.1 0 1 0-6.2 0z" />
      <path {...S} d="M8.8 15.6a3.1 3.1 0 1 0 6.2 0 3.1 3.1 0 1 0-6.2 0z" />
      <path {...S} d="M6.6 8.6h1.8M15.6 8.6h1.8M11 15.6h1.8" />
    </>
  ),
  // 7 火枪：长枪管 + 下弯枪托 + 枪机
  7: (
    <>
      <path {...S} d="M3.8 20.2l3-3" />
      <path {...S} d="M6.6 17.2L17.2 6.6" />
      <path {...S} d="M6.6 17.2c-1 1.7-.7 3.1.6 3.7" />
      <path {...S} d="M11 12.6l-1.6 2.2" />
      <path {...S} d="M9.4 14.8v1.8" />
    </>
  ),
  // 8 雪茄：斜置雪茄 + 烟带 + 一缕烟
  8: (
    <>
      <path {...S} d="M6.4 17.6l8.6-8.6 2.6 2.6-8.6 8.6z" />
      <path {...S} d="M11.2 12.8l2.6 2.6" />
      <path {...S} d="M17.8 8.4c1.4-.6 2-1.8 1.6-3.2" />
    </>
  ),
  // 9 香料：香料罐（宽口 + 盖子 + 两颗籽）
  9: (
    <>
      <path {...S} d="M7.6 9.4h8.8v8.2a2.2 2.2 0 0 1-2.2 2.2h-4.4a2.2 2.2 0 0 1-2.2-2.2z" />
      <path {...S} d="M6.6 6.2h10.8v3.2H6.6z" />
      <path {...S} d="M10.4 12.4h.01M13.6 14.6h.01" />
    </>
  ),
  // 10 丝绸：卷起的布匹（卷边 + 折痕）
  10: (
    <>
      <path {...S} d="M4.4 8.2h11.4a3.1 3.1 0 0 1 0 6.2H4.4z" />
      <path {...S} d="M7.4 8.2v6.2M10.8 8.2v6.2" />
      <path {...S} d="M4.4 14.4l1.8 2.4h9.6" />
    </>
  ),
}

export default function GoodMark({
  goodId,
  size = 20,
  className = '',
}: {
  goodId: number
  /**
   * 只允许 20 / 24 / 28 三档。
   * 实测（`.workbuddy/_goods-sizes.png`，同一批货在 20/24/28/32 四档并排）：
   * 手绘 512 源图缩到 20px 只剩色块，24px 能认出轮廓，28px 连炮轮都清楚；
   * 32px 会开始抢名字。行高 60px，28px 不挤。20 留给窄屏与小字场景。
   */
  size?: 20 | 24 | 28
  className?: string
}) {
  const art = ART_BY_ID[goodId]
  if (art) {
    return (
      <img
        src={art}
        alt=""
        aria-hidden="true"
        width={size}
        height={size}
        data-good-mark="art"
        data-good-id={goodId}
        className={`shrink-0 object-contain ${className}`}
        style={{ width: size, height: size }}
      />
    )
  }
  const glyph = GLYPHS[goodId]
  if (!glyph) return null
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      role="presentation"
      aria-hidden="true"
      data-good-mark="glyph"
      data-good-id={goodId}
      data-glyph={goodId}
      className={`shrink-0 ${className}`}
      style={{ width: size, height: size }}
    >
      {glyph}
    </svg>
  )
}
