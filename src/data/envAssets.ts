/**
 * 环境氛围资产路径（GPT 生成，来自 A-H 全集包 2026-10-24）。
 * B 组海面已由 MapView 直接以 sea-tile 文件名引用（ocean_waves/ocean_deep 真无缝平铺，
 * 实测接缝差 0.00/0.15），这里只放 G 组天气层与 H 组结局背景。
 *
 *   fx_rain   雨丝层 1024×1024 RGBA（G1，程序生成的周期性雨条）
 *   fx_fog    雾团层 1024×1024 RGBA（G2，程序生成的周期性雾团）
 *   fx_spray  浪花飞沫 1024×1024 RGBA（G3，透明底提取，沫集中在画面下方）
 *   clouds    云层 1024×1024 RGBA（B3，阴/雨/暴风雨的天空）
 *   bg_title   主标题背景 1920×1080（H1，夜景母港+银河；程序延展的天地交界有可见接缝）
 *   bg_victory 胜利结局背景 1920×1080（H2，金色夕阳凯旋）
 *   bg_defeat  失败结局背景 1920×1080（H3，暴风雨沉船）
 *
 * 【2026-12-17 小特效缩图】雨/雾是整屏平铺（1100 / 1200px），保留 1024²；
 * 下面 4 张瞬态小特效（船尾浪/炮口/水柱/中弹）屏幕上最大 84~118px，
 * 用 `scripts/shrink_images.mjs --only=fx` 从 1024² 重编码到 320²
 * （4 张 1080KB → 159KB，fx_bow_wave 单张 430KB → 57KB）。带 alpha 不变。
 *
 * 第 4 批（2026-10-25 收，5 张 1024×1024 RGBA，四角透明，
 * 已逐张合成到 sea-tile.png 上目检通过）：
 *   bowWave     船首分波与尾迹，V 尖在顶部、尾迹向下渐隐 → 随船 bearing 旋转
 *   cannonFlash 炮口火光，中心白热焰 + 外围琥珀火星与硝烟
 *   waterSpout  炮弹落水水柱，底部水花环 + 竖直喷柱 + 顶部飞沫
 *   hullBurst   船体中弹，偏向一侧的木屑碎块 + 火光 + 烟气
 *   smokePuff   硝烟团，可多层叠加（原图 alpha 封顶 174，
 *               已归一化到 235，否则叠海面上偏淡）
 *
 * ⚠️ 质量声明（README）：非原生分辨率、程序延展，可见接缝可能需要修图；
 *    均以压暗衬底方式使用（上叠 UI），接缝不明显。
 */

const BASE = (import.meta.env?.BASE_URL as string | undefined) || '/'

/*
 * 【2026-12-01：删了三个没人读的键】
 *
 * `spray`（fx_spray.webp，356KB）、`clouds`（weather_clouds.webp，192KB）、
 * `smokePuff`（fx_smoke_puff.webp，128KB）——三张 676KB 的贴图躺在 public 里，
 * 每次构建都跟着 dist 发出去，而 `FX_ASSETS.<key>` 全项目零读取。
 * 它们都是**被替换掉的旧方案**（WeatherFx 的注释里就写着"为什么不再用
 * weather_clouds 平铺""fx_spray 用 repeat-x 的那版已删"），
 * 只是素材和键没跟着清 —— 素材没有去处，就不该留在发布目录里。
 *
 * 同类问题现在由 `scripts/audit-asset-refs.mjs` 的 `unused-const` 一档盯着：
 * 键定义了、路径拼好了，但没有人 `FX_ASSETS.xxx`。
 */
export const FX_ASSETS = {
  rain: `${BASE}assets/fx/fx_rain.webp`,
  fog: `${BASE}assets/fx/fx_fog.webp`,
  bowWave: `${BASE}assets/fx/fx_bow_wave.webp`,
  cannonFlash: `${BASE}assets/fx/fx_cannon_flash.webp`,
  waterSpout: `${BASE}assets/fx/fx_water_spout.webp`,
  hullBurst: `${BASE}assets/fx/fx_hull_burst.webp`,
} as const

export const BG_ASSETS = {
  title: `${BASE}assets/bg/bg_title.webp`,
  victory: `${BASE}assets/bg/bg_victory.webp`,
  defeat: `${BASE}assets/bg/bg_defeat.webp`,
} as const
