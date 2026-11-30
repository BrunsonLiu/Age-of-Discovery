import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson'

/**
 * `public/data/land.pack.json` 的解码器（差分整数 → GeoJSON）。
 *
 * 【为什么要有这个格式】首屏最大的下载是海岸线：`land.geojson` gzip 368KB，
 * 而且它是 LCP 的闸门。按点写成 `[-63.401,-16.169]` 每个数字 7 个字符；
 * 相邻点只差 0.001~0.05 度，差分之后是 1~2 位整数。
 * 打包后 **gzip 172KB（-53%）**，逐点无损（数据本来只有 3 位小数）。
 * 见 `scripts/pack_land.mjs`。
 *
 * 【为什么解码放在这里而不是脚本里预生成两份】只留一份真相：
 * 仓库里 `land.geojson` 仍然是可读的源（单测、脚本、人工核对都用它），
 * 打包文件是**传输格式**，解码只在运行时的唯一入口（`landCheck`）做一次。
 *
 * 【结构】
 *   { v: 1, s: 1000, f: [ feature ][ polygon ][ ring ] = [x0,y0, dx,dy, ...] }
 *   feature 只有一个多边形时还原成 `Polygon`，多个还原成 `MultiPolygon`
 *   （原数据 1420 条里 1419 条是 Polygon、1 条是 MultiPolygon —— 判据在单测里）。
 */
export interface LandPack {
  v: number
  s: number
  f: number[][][][]
}

export function unpackLand(pack: LandPack): FeatureCollection {
  if (!pack || pack.v !== 1 || !Array.isArray(pack.f)) {
    throw new Error('land.pack.json 格式不符（v 或 f 不对）')
  }
  const scale = pack.s || 1000
  const features: Feature<Polygon | MultiPolygon>[] = []

  for (const polys of pack.f) {
    const coordinates = polys.map(poly =>
      poly.map(flat => {
        const ring: [number, number][] = []
        let x = 0
        let y = 0
        for (let i = 0; i < flat.length; i += 2) {
          if (i === 0) {
            x = flat[0]
            y = flat[1]
          } else {
            x += flat[i]
            y += flat[i + 1]
          }
          ring.push([x / scale, y / scale])
        }
        return ring
      }),
    )
    /*
     * properties 留空对象：渲染层与碰撞检测一个字段都没读过
     * （`grep properties` 在 map/ 下为空），带上是白占字节。
     * 真要恢复 featurecla 之类，应该在打包脚本里单独加一列，不要顺手塞回来。
     */
    features.push(
      coordinates.length === 1
        ? { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: coordinates[0] } }
        : { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates } },
    )
  }

  return { type: 'FeatureCollection', features }
}
