/**
 * `borders.pack.json` 的格式类型（由 scripts/pack_borders.mjs 生成）。
 *
 * 和 `landPack.ts` 同一个思路：差分整数传输，解码回 GeoJSON 交给渲染层，
 * 但国界只有线要素——`f[i][j]` 表示第 i 个要素的第 j 条线，
 * 每条线是 `[x0, y0, dx, dy, ...]`（整数 = 度 × s）。
 */
export interface BordersPack {
  v: number
  s: number
  /** f[要素][线] = 差分整数数组 */
  f: number[][][]
}
