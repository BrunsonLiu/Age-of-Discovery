/**
 * 岸上的"氛围底"：一条纯 CSS 渐变，不依赖任何素材。
 *
 * 【它有两个用途，必须是同一份】
 *   ① `HarborView` 里压在大图之下 —— 21 港各一张图，缺哪张都可能是它兜着，
 *      图 404 时屏幕上不能是一块纯色（实测水面带 sd 0.004，像渲染坏了）；
 *   ② `MainMap` 的岸上容器 —— 点「上岸走走」到 `HarborView` 挂载上屏之间
 *      有一个真实空窗：CDP 连拍实测（.workbuddy/probe-transition.mjs）
 *      0~80ms 内 DOM 里还没有岸上视图，容器只有 `#140d06` 一层，屏幕上
 *      是 6 帧纯色（L 16.1 / sd 7.3）。把它铺在容器上，那段时间看到的就是
 *      "黄昏的岸"，不是"空壳"。
 *
 * 【为什么两份必须取同一个值】这两层在切换时会短暂重叠（容器底 → 组件底），
 * 差一点点就会看到"底换了一下"。抽成常量之后只有一处可改。
 *
 * 【层次】上冷下暖再沉：地平线留一抹暖光（远处城里的灯 / 晚霞残留），
 * 近水一层冷调反光当"水面"，让脚底下的石砌码头有立足面。
 */
const LAYERS = [
  'radial-gradient(ellipse 62% 10% at 50% 43.5%, rgba(214,166,102,0.22), transparent 70%)',
  'linear-gradient(180deg, transparent 44%, rgba(7,10,14,0.72) 46.5%, rgba(7,10,14,0.72) 51%, transparent 53.5%)',
  'radial-gradient(ellipse 140% 32% at 50% 68%, rgba(86,112,124,0.34), transparent 76%)',
  'linear-gradient(180deg, #16202e 0%, #222c3a 26%, #363a40 45%, #332d26 56%, #1d1811 70%, #100c08 100%)',
]

export const HARBOR_FALLBACK_BG = LAYERS.join(',')
