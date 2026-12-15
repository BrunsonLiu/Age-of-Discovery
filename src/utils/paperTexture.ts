/**
 * 羊皮纸纹理：无缝纸纹 pattern。
 *
 * 【为什么要程序化生成，不用美工给的那张图】
 * 陆地在默认视角下占屏约 40%，是屏幕上面积最大的一块材质。原来用一张位图铺
 * SVG pattern 来表现羊皮纸，但那张图本身不可平铺：
 *
 *   · `preserveAspectRatio="xMidYMid slice"` 把 360px 的图裁成中心 240px，
 *     左右边缘来自原图的不同位置 → 每 240px 一道硬边。
 *     实测 `land-texture.mjs`：列接缝落在 **x=960、行接缝 y=480 —— 正好是
 *     240 的整数倍**（不是巧合，就是 pattern 单元边界），7 倍放大下是一条能看见的矩形轮廓。
 *   · 图比目标陆色亮一截，所以上面又盖了一层 0.42 的平色把它压回去，
 *     纹理跟着被压平：横向采样只有 ±3/255 的波动，等于**加了但看不见**。
 *     （和木纹那次是同一个坑：alpha 必须采样定，不能凭感觉。）
 *
 * 纹理用 canvas 按**环面**绘制（同一笔画在 3×3 的九个偏移上各画一遍，跨过边界的
 * 部分从对面接回来），所以任意一条边都能对折拼接；逐像素纤维噪点本身就不需要
 * 连续性，天然可平铺。尺寸精确等于 pattern 单元，不再有 slice、不再有接缝。
 *
 * 【层次】纸的质感不是单一频率的噪声：
 *   · 大斑驳（~110px）——纸浆厚薄不均，造成大块的深浅起伏；
 *   · 中斑点（~34px）——纤维团；
 *   · 细纤维（逐像素）——真正的"纸纹"，也是近距离唯一看得出的一种。
 * 三层都是低幅度叠起来，才像纸；只有一层高频噪点会像电视雪花。
 *
 * 【为什么改成预先烘焙的静态图，而不是运行时生成】
 * 2026-12-15 实测（本机 Chrome）：在地图挂载那一刻同步调老版 `buildPaperSprite()`
 * 生成 384² 纹理要 **191ms**（96 个径向渐变环面绘制 + 147k 像素噪声循环 +
 * `toDataURL('image/png')`），产出 331KB PNG / 442KB base64 dataURL 塞进 SVG `<image>`；
 * 而这张图正是 LCP 候选，PNG 解码也压在首帧窗口里。
 * 现在纹理由 `scripts/gen_paper_sprite.mjs` 烘焙成 384×384 WebP（约 34KB，q=0.88，
 * 均值/标准差与原图一致），`public/assets/ui/paper_tile.webp` 由 index.html preload；
 * 主线程零生成、浏览器异步解码。
 */

/**
 * pattern 单元边长（CSS px，不随地图缩放变化——纸纹不该跟着缩放）。
 *
 * 【为什么是 384 而不是更小】单元越小越省内存，但**大斑驳会周期性重复**：
 * 256 时一块陆地横向只放得下两格，同一团暗斑会在几百像素后再次出现，
 * 眼睛能认出来。逐像素的纤维噪点倒是无所谓（人记不住 6 万个随机数），
 * 所以真正决定单元尺寸的是大斑驳。384 下一屏大约只重复一次。
 */
export const PAPER_TILE = 384

/**
 * 预烘焙纸纹贴图的相对路径（相对 BASE_URL）。
 * 文件由 `scripts/gen_paper_sprite.mjs` 生成，尺寸必须等于 PAPER_TILE。
 */
export const PAPER_SPRITE = 'assets/ui/paper_tile.webp'

/**
 * pattern 的 SVG 标记。
 *
 * 单独抽出来是为了**可被单测断言**：这条「图片绘制尺寸必须精确等于单元尺寸、
 * 且不能用 slice」的约束在截图上测不出来（见下方注释），只能在这一层锁死。
 */
export function landPaperPatternMarkup(sprite: string): string {
  return `<pattern id="landPaper" patternUnits="userSpaceOnUse" width="${PAPER_TILE}" height="${PAPER_TILE}">`
    + `<image href="${sprite}" x="0" y="0" width="${PAPER_TILE}" height="${PAPER_TILE}" preserveAspectRatio="none" />`
    + `</pattern>`
}
