import * as THREE from 'three'
import { texFrom } from './shipTextures'

/**
 * 天空的云 → **贴图 billboard**。
 *
 * 【为什么放弃 3D 噪声云】甲板的云原来是 fbm 噪声的等值线（三层 + domain warp +
 * 两层阈值），调了四轮：提高对比、收窄窗口、加内芯、压辉光阈值。它每一轮都
 * "更好一点"，但放大看永远是**一缕一缕的等值线**——噪声等值线在数学上就是
 * 一条连续曲线，做不出积云那种"圆鼓鼓的团 + 平底"。
 * 而云占画面 25%，是最大的一块"程序生成感"。
 *
 * 【为什么 billboard 能解决】积云的形状在**贴图**里已经画好了（几十个软圆叠加
 * 成一个土墩，底部压平、下沿压暗），billboard 只负责摆放与色调。
 * 代价是 1 次 draw call（InstancedMesh）+ 一张 256² 的贴图（程序生成，零外部资源）。
 *
 * 【第 12 轮：从"两朵棉花"到"三层天"】正午平视 1440×900 实测：视锥只露出
 * 地平线上方约 14°、横向约 73°，而旧布局把 18 片同种积云（角宽 10~22°）的仰角
 * 铺到 6°~34° —— 一屏里恰好两朵巨大的"棉花团"，其余都不在画面里。
 * 真实晴天的天是**有层次的**：低空贴海平线一层拉长的层云、中间几朵积云、
 * 高空几缕半透的卷云，且大小悬殊。这里改成 5 种贴图（2 积云 / 1 层云 / 2 卷云）、
 * 40 片，按仰角分布，一屏里同时有 6~8 片不同远近的云。贴图仍全是 canvas
 * 程序生成：**不新增任何下载字节**，也不新增每帧的 CPU 开销（仍是一组
 * InstancedMesh 绕 Y 转）。
 */

/** 固定种子的哈希（同一次启动永远是同一朵云，不会跳） */
function makeRnd(seed: number): () => number {
  let s = seed * 9301 + 49297
  return () => {
    s = (s * 9301 + 49297) % 233280
    return s / 233280
  }
}

/** 一片积云的贴图（含水汽的软圆叠加 + 平底 + 下沿阴影） */
function makeCloudCanvas(seed: number, w = 768, h = 576): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  /** 固定种子的哈希（同一次启动永远是同一朵云，不会跳） */
  let s = seed * 9301 + 49297
  const rnd = () => {
    s = (s * 9301 + 49297) % 233280
    return s / 233280
  }
  /*
   * ① 主体：几十个软圆堆成一个"土墩"。
   * 圆心沿一条抛物线分布（中间高、两边低），半径从底部到顶部递减 ——
   * 这样顶上是几个圆鼓的团、底部连成一片，正是积云的轮廓。
   * 用 'lighter' 叠加：软圆的 alpha 相加，边缘自然变厚变实。
   */
  /*
   * ① 底盘：一个横向拉长的软椭圆（alpha 0.9 → 0）。
   * 【为什么要先铺这一层】只靠几十个小圆叠加时，核心的 alpha 会瞬间饱和到 1，
   * 而边缘在很窄的一条带上从 1 掉到 0 —— 屏幕上是**一块硬边的白板**
   * （第一版实测：整片天变成白色矩形，四边是四边形的边）。先铺一层**大而软**的
   * 底，边缘就有 25% 半径的过渡，小圆只负责把顶部堆出"花椰菜"的鼓包。
   */
  g.globalCompositeOperation = 'source-over'
  /*
   * 【底盘要**小**，不能是整朵云的形状】第一版 bw=0.40w 时，底盘本身就是一个
   * 大椭圆 —— 轮廓是椭圆，小圆只在里面加一点亮度，屏幕上永远是"一团棉花"。
   * 底盘只负责**下半部**的实体（积云的下半是连成一片的），上半部交给小圆去堆。
   */
  const cx0 = w * 0.5
  const cy0 = h * 0.62
  const bw = w * 0.30
  const bh = h * 0.20
  const base = g.createRadialGradient(cx0, cy0, 0, cx0, cy0, bw)
  /*
   * 底盘是**微冷灰**（226,232,242）而不是纯白：
   * 云的体积感靠"顶亮、底暗"的落差，纯白在 8bit 里没有上浮空间 —— 高光画不上去。
   * 底色压到 226 之后，鼓包的迎光面才能用 255 画出来（相差 29 级）。
   */
  /*
   * 【alpha 必须在轮廓之前保持 1】原来是 1 → 0.96(62%) → 0.5(88%) → 0：
   * 云**内部**的 alpha 一路在变，屏幕空间导数（银边靠它判轮廓）在云心里
   * 也非零 —— 结果是一道**穿过云心的亮弧**（截图实测，两轮才找到）。
   * 改成 1 一直到 80%，最后 20% 半径才收掉：内部平、只有轮廓有梯度。
   */
  base.addColorStop(0, 'rgba(214,223,237,1)')
  base.addColorStop(0.80, 'rgba(220,228,241,1)')
  base.addColorStop(0.92, 'rgba(226,234,245,0.72)')
  base.addColorStop(1, 'rgba(230,238,247,0)')
  g.save()
  g.translate(cx0, cy0)
  g.scale(1, bh / bw)
  g.translate(-cx0, -cy0)
  g.fillStyle = base
  g.fillRect(0, 0, w, h)
  g.restore()
  /*
   * ② 花椰菜：小圆的圆心**排在底盘的轮廓上**（一条压扁的上半椭圆 + 抖动），
   * 而不是随机撒在内部 —— 直径比间距略大，相邻的圆连成一片、外缘鼓出一串
   * 圆弧，这就是积云标志性的"菜花边"。随机撒在内部时，外缘仍由底盘决定。
   */
  /*
   * 【为什么用 source-over 而不是 'lighter'】'lighter' 是**加法**：给鼓包画
   * "背光侧的冷灰阴影"时，它反而把那块**加亮**了（rgb 相加不可能变暗），
   * 于是阴影和本体互相抵消，整朵云回到一片白。而且加法很快饱和到 255，
   * 8bit 里再也压不出层次。改成 source-over：本体是微冷灰、迎光面才用近白，
   * 暗部靠底色的深浅表达。
   */
  g.globalCompositeOperation = 'source-over'
  const puffs = 46
  for (let i = 0; i < puffs; i++) {
    const a = (-1.0 + 2.0 * (i / (puffs - 1))) * Math.PI * 0.82 + (rnd() - 0.5) * 0.25
    const ring = 0.80 + 0.20 * rnd()
    const px = cx0 + Math.sin(a) * bw * ring
    const py = cy0 - Math.cos(a) * bh * 1.35 * ring
    /*
     * 半径 0.055~0.095·w 且间距只有 0.04·w：**相邻的圆必须重叠**才连成一片。
     * 上一版半径 0.035~0.065 时，圆弧之间露着缝，屏幕上是一串**独立的泡泡**
     * 排成一条弧，不是一朵云。
     */
    const rr = w * (0.055 + 0.040 * rnd())
    const alpha = 0.72 + 0.22 * rnd()
    // ① 本体：微冷灰的球（比底盘亮一点点，鼓包才浮起来）
    const body = g.createRadialGradient(px, py, 0, px, py, rr)
    body.addColorStop(0, `rgba(238,243,250,${alpha})`)
    body.addColorStop(0.55, `rgba(226,233,244,${alpha * 0.86})`)
    // 外圈 alpha 收到 0 但要**短**（0.85→1 的 15%），内部才不会又有梯度
    body.addColorStop(0.85, `rgba(222,230,242,${alpha * 0.30})`)
    body.addColorStop(1, 'rgba(220,228,240,0)')
    g.fillStyle = body
    g.beginPath()
    g.arc(px, py, rr, 0, Math.PI * 2)
    g.fill()
    /*
     * ② 迎光面（左上）：近白。这是"球被斜上方照亮"唯一可见的证据 ——
     * 只画本体时，一朵云就是一堆同亮度的泡泡，屏幕上只有轮廓没有体积。
     */
    const hl = g.createRadialGradient(px - rr * 0.26, py - rr * 0.30, 0, px - rr * 0.26, py - rr * 0.30, rr * 0.95)
    hl.addColorStop(0, `rgba(253,254,255,${alpha * 0.62})`)
    hl.addColorStop(0.55, `rgba(250,252,255,${alpha * 0.26})`)
    hl.addColorStop(1, 'rgba(250,252,255,0)')
    g.fillStyle = hl
    g.beginPath()
    g.arc(px - rr * 0.26, py - rr * 0.30, rr * 0.95, 0, Math.PI * 2)
    g.fill()
  }
  /*
   * ② 平底：积云的底部是被逆温层"切"平的。
   * 用 destination-out 把底部擦掉 —— 直接画一条不透明横条会把整片云切死，
   * 所以用一条**渐变**擦除（下端全擦、上端不擦），接缝才不硬。
   */
  g.globalCompositeOperation = 'destination-out'
  const cut = g.createLinearGradient(0, h * 0.86, 0, h)
  cut.addColorStop(0, 'rgba(0,0,0,0)')
  cut.addColorStop(0.55, 'rgba(0,0,0,0.85)')
  cut.addColorStop(1, 'rgba(0,0,0,1)')
  g.fillStyle = cut
  g.fillRect(0, h * 0.86, w, h * 0.14)
  /*
   * ③ 下沿阴影：云底比云顶暗一到两档（水汽厚、透光少）。
   * 只在**底部 40%** 叠一层冷灰，且用 'source-atop' —— 只作用在已有云的像素上，
   * 不会在空白处留下灰斑。
   */
  g.globalCompositeOperation = 'source-atop'
  /*
   * 下沿阴影 0.42 → 0.62，色相再往冷蓝走一点：云底是天光透过厚水汽的颜色。
   * 0.42 时整朵云是"一片纯白"，读作棉花糖；压到 0.62 才有"上面白、下面灰"的
   * 体积感（真实积云最显眼的特征就是这条明暗分界）。
   */
  const shade = g.createLinearGradient(0, h * 0.46, 0, h * 0.98)
  shade.addColorStop(0, 'rgba(168,180,198,0)')
  shade.addColorStop(0.55, 'rgba(158,172,192,0.30)')
  shade.addColorStop(1, 'rgba(146,160,182,0.62)')
  g.fillStyle = shade
  /*
   * 填充矩形必须**与渐变的起点对齐**（都是 0.46h）：原来从 0.52h 开始填，
   * 265~300 这一段没画到，于是这一段的下边界上 alpha 从 0 直接跳到 0.13 ——
   * 整朵云中间横着一条**笔直的接缝**（导出贴图一眼就看见，画面上是云被切成两半）。
   */
  g.fillRect(0, h * 0.46, w, h * 0.52)
  g.globalCompositeOperation = 'source-over'
  return c
}

/**
 * 一个鼓包：本体微冷灰 + 迎光面近白（层云用的小号版本）。
 * 只画一个均匀的圆 = 一堆同亮度的泡泡，所以两笔。
 */
function drawPuff(g: CanvasRenderingContext2D, px: number, py: number, rr: number, alpha: number): void {
  const body = g.createRadialGradient(px, py, 0, px, py, rr)
  body.addColorStop(0, `rgba(233,238,247,${alpha})`)
  body.addColorStop(0.55, `rgba(222,229,241,${alpha * 0.86})`)
  body.addColorStop(0.85, `rgba(218,226,239,${alpha * 0.30})`)
  body.addColorStop(1, 'rgba(216,224,238,0)')
  g.fillStyle = body
  g.beginPath()
  g.arc(px, py, rr, 0, Math.PI * 2)
  g.fill()
  const hl = g.createRadialGradient(px - rr * 0.26, py - rr * 0.30, 0, px - rr * 0.26, py - rr * 0.30, rr * 0.95)
  hl.addColorStop(0, `rgba(252,253,255,${alpha * 0.55})`)
  hl.addColorStop(0.55, `rgba(248,251,255,${alpha * 0.22})`)
  hl.addColorStop(1, 'rgba(248,251,255,0)')
  g.fillStyle = hl
  g.beginPath()
  g.arc(px - rr * 0.26, py - rr * 0.30, rr * 0.95, 0, Math.PI * 2)
  g.fill()
}

/**
 * 低空的**层云**（拉长、扁平、贴海平线）：晴天的天贴地平线那一圈从来不是空的。
 *
 * 贴图占满 768×576 的横向，但 billboard 的宽高比是 4~5.5:1（w/h = 1/0.2），
 * 所以这里画的 y 是被压到 0.3h~0.75h 的一条扁带 —— 横向铺开、顶部只有
 * 一排很小的鼓包（不是积云那种圆顶）。
 */
function makeStratusCanvas(seed: number, w = 768, h = 576): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  const rnd = makeRnd(seed + 977)
  g.globalCompositeOperation = 'source-over'
  /** 椭圆径向渐变（radialGradient 只能画圆，用 scale 压成椭圆） */
  const ell = (cx: number, cy: number, rx: number, ry: number, stops: Array<[number, string]>) => {
    g.save()
    g.translate(cx, cy)
    g.scale(1, ry / rx)
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx)
    for (const [p, col] of stops) gr.addColorStop(p, col)
    g.fillStyle = gr
    g.beginPath()
    g.arc(0, 0, rx, 0, Math.PI * 2)
    g.fill()
    g.restore()
  }
  /*
   * ① 不等厚的带：三个错位、大小不一的扁椭圆连在一起。
   * 【为什么不是一个大椭圆】第一版是一个正椭圆 + 顶部一排圆珠 ——
   * 导出图一眼就是"一枚透镜上摆了一串珠子"（截图里像顶棚 / UFO），
   * 因为真实层云的厚薄是**断续**的：一段厚、一段薄、两端散开。
   */
  const lobes: Array<[number, number, number, number, number]> = [
    // [cx, cy, rx, ry, alpha]
    [0.30, 0.56, 0.26, 0.16, 0.92],
    [0.52, 0.53, 0.32, 0.19, 0.95],
    [0.74, 0.57, 0.22, 0.13, 0.88],
    [0.90, 0.60, 0.12, 0.09, 0.70],
  ]
  for (const [cx, cy, rx, ry, a] of lobes) {
    const jx = (rnd() - 0.5) * 0.04
    ell(w * (cx + jx), h * cy, w * rx, h * ry * (0.85 + 0.3 * rnd()), [
      [0, `rgba(212,220,234,${a})`],
      [0.60, `rgba(218,226,240,${a})`],
      [0.84, `rgba(224,232,244,${a * 0.6})`],
      [1, 'rgba(228,235,246,0)'],
    ])
  }
  // ② 顶部边缘的碎鼓包：位置 / 高度 / 大小都随机（不是等距珠串）
  const puffs = 46
  for (let i = 0; i < puffs; i++) {
    const u = rnd()
    const cxr = 0.14 + 0.74 * u
    // 中段略厚、两端略薄
    const thick = 0.5 + 0.5 * Math.cos((u - 0.5) * Math.PI)
    const px = w * cxr
    const py = h * (0.55 - (0.06 + 0.09 * thick) * (0.5 + 0.8 * rnd()))
    const rr = w * (0.016 + 0.024 * rnd()) * (0.8 + 0.4 * thick)
    drawPuff(g, px, py, rr, 0.36 + 0.26 * rnd())
  }
  // ③ 平底 + 下沿冷影（与积云同一套切法，起止对齐）
  g.globalCompositeOperation = 'destination-out'
  const cut = g.createLinearGradient(0, h * 0.78, 0, h * 0.98)
  cut.addColorStop(0, 'rgba(0,0,0,0)')
  cut.addColorStop(1, 'rgba(0,0,0,1)')
  g.fillStyle = cut
  g.fillRect(0, h * 0.78, w, h * 0.22)
  g.globalCompositeOperation = 'source-atop'
  const shade = g.createLinearGradient(0, h * 0.48, 0, h * 0.92)
  shade.addColorStop(0, 'rgba(168,182,200,0)')
  shade.addColorStop(1, 'rgba(150,164,186,0.56)')
  g.fillStyle = shade
  g.fillRect(0, h * 0.48, w, h * 0.44)
  g.globalCompositeOperation = 'source-over'
  return c
}

/**
 * 高空的**卷云**：不是团，是一缕缕纤维（冰晶被高空风拉出来的丝）。
 *
 * 【为什么值得单独做一种】前两种都是"白团"，晴天的天缺的是**透光的细丝** ——
 * 它给天空一层纹理，又不挡住蓝；半透明材质比积云轻，能铺在上半屏。
 *
 * 画法：几条主脊（二次贝塞尔曲线）+ 每条主脊上几十根细纤维（梭形分布：
 * 中间长、两侧短），每根画两遍（宽而淡 → 细而实）叠出羽化边。
 * 颜色近白微冷，单根 alpha 只有 0.04~0.13，几十根叠起来才是一缕。
 */
function makeCirrusCanvas(seed: number, w = 768, h = 576): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  const rnd = makeRnd(seed + 311)
  g.globalCompositeOperation = 'source-over'
  g.lineCap = 'round'
  const streaks = 3
  for (let s = 0; s < streaks; s++) {
    /*
     * 主脊：方向 / 倾角 / 弯曲度各不相同。
     * 【为什么不能全是"左下→右上"】第一版四条脊都朝同一方向斜升，
     * 导出图是一排平行排线（像铅笔阴影）；真实卷云的丝是**几缕方向不一、
     * 各自弯开**的羽毛。
     */
    const x0 = w * (0.06 + 0.14 * rnd())
    const x1 = w * (0.74 + 0.18 * rnd())
    const y0 = h * (0.34 + 0.40 * rnd())
    const y1 = h * (0.24 + 0.36 * rnd())
    const lift = h * (0.04 + 0.16 * rnd())
    const ySpine = (t: number) => {
      // 二次贝塞尔，控制点在弦中点上提 lift
      const ym = (y0 + y1) * 0.5 - lift
      return (1 - t) * (1 - t) * y0 + 2 * t * (1 - t) * ym + t * t * y1
    }
    const fibers = 26
    for (let f = 0; f < fibers; f++) {
      const v = (f + 0.5) / fibers - 0.5 // -0.5..0.5
      const spread = h * (0.17 + 0.10 * rnd())
      const dy = v * spread * (0.7 + 0.6 * rnd())
      // 梭形：靠外的纤维短
      const k = 1 - Math.abs(v) * 1.15
      const t0 = 0.5 - 0.5 * k * (0.78 + 0.20 * rnd())
      const t1 = 0.5 + 0.5 * k * (0.78 + 0.20 * rnd())
      const xa = x0 + (x1 - x0) * t0
      const xb = x0 + (x1 - x0) * t1
      const ya = ySpine(t0) + dy
      const yb = ySpine(t1) + dy
      const xm = (xa + xb) * 0.5 + (rnd() - 0.5) * w * 0.03
      const ym = (ya + yb) * 0.5 - (rnd() - 0.35) * h * 0.05
      const alpha = (0.040 + 0.075 * rnd()) * (0.45 + 0.55 * k)
      // 两遍：宽而淡（羽化）+ 细而实（丝）
      for (let pass = 0; pass < 2; pass++) {
        g.strokeStyle = `rgba(247,250,255,${(alpha * (pass === 0 ? 0.42 : 0.85)).toFixed(3)})`
        g.lineWidth = (pass === 0 ? 8.5 : 2.6) * (0.7 + 0.6 * rnd())
        g.beginPath()
        g.moveTo(xa, ya)
        g.quadraticCurveTo(xm, ym, xb, yb)
        g.stroke()
      }
    }
  }
  /*
   * 最后整体羽化（canvas 2D filter 的 blur —— 仍不产生任何资源）：
   * 笔触再细，不模糊的话近看是**一根根硬线**（导出图实测像铅笔排线）。
   * 遮罩用 drawImage 自拷贝一次，blur(3px) 把线吃掉一半、留一缕雾；
   * 浏览器不支持 filter 时只是少这一步（线还在，略硬），不会画错。
   */
  try {
    const tmp = document.createElement('canvas')
    tmp.width = w
    tmp.height = h
    tmp.getContext('2d')!.drawImage(c, 0, 0)
    g.clearRect(0, 0, w, h)
    g.filter = 'blur(3px)'
    g.drawImage(tmp, 0, 0)
    g.filter = 'none'
  } catch {
    /* 忽略：没有 filter 就是少一道羽化 */
  }
  return c
}

/**
 * 太阳的方位角（与 DeckView 的 `sunAz` 同一份朝向：(0.34, 0, 0.92) 归一化）。
 * 云只需要"哪一侧朝向太阳"，不需要太阳的仰角，所以这里只存方位角。
 */
const SUN_AZ = Math.atan2(0.34, 0.92)

/** 一片云的摆放（方位角 / 仰角 / 尺寸，全部是弧度） */
interface CloudSpot {
  az: number
  el: number
  /** 横向角宽 */
  w: number
  /** 纵向角高 */
  h: number
  /** 自转（贴图平转，避免同一朵云被认出来） */
  rot: number
  /** 明暗（0.86~1.08） */
  tone: number
  /** 偏色（乘在贴图上）：低空层云偏冷，卷云近中性 */
  tint: [number, number, number]
}

type CloudKind = 'cumulus' | 'stratus' | 'cirrus'

/** 一种云的贴图 + 片数 + 整层透明度倍率 */
interface CloudVariant {
  kind: CloudKind
  seed: number
  count: number
  opacity: number
}

/**
 * **五种贴图、三层高度**（第 12 轮）：
 *   · 积云 ×2：低中空的主角，角宽 8~15°，仰角 3°~29°（pow 2.4 压向 3°~14° 可见带）；
 *   · 层云 ×1：贴海平线，角宽 12~22°、高只有宽的 0.2 左右，被屋顶挡掉下半；
 *   · 卷云 ×2：高空细丝，角宽 16~30°，半透明（0.62），铺在画面上方。
 * 合计 40 片：一屏（横向 73°）约 6~8 片，大小 / 亮度 / 形态都不一样 ——
 * 旧版 18 片同种积云只有 2 片在画面里，且两片都横跨 10° 以上。
 */
const VARIANTS: CloudVariant[] = [
  { kind: 'cumulus', seed: 7, count: 10, opacity: 1.00 },
  { kind: 'cumulus', seed: 20, count: 10, opacity: 1.00 },
  { kind: 'stratus', seed: 33, count: 8, opacity: 0.82 },
  { kind: 'cirrus', seed: 46, count: 6, opacity: 0.58 },
  { kind: 'cirrus', seed: 59, count: 6, opacity: 0.58 },
]

/** 一种云的摆放表（同一种云自身的方位角均匀铺满一圈，抖一点避免对称） */
function spotsFor(v: CloudVariant): CloudSpot[] {
  const rnd = makeRnd(v.seed * 31 + 17)
  const out: CloudSpot[] = []
  const deg = Math.PI / 180
  for (let i = 0; i < v.count; i++) {
    const step = (Math.PI * 2) / v.count
    const az = (i + 0.5) * step + (rnd() - 0.5) * step * 0.55
    /*
     * 明暗跟着**离太阳的角距**走：向着太阳那一侧的云被前向散射照亮（亮、
     * 略暖），背对太阳那一侧的云是"逆光的灰团"。全体一个 tone 时，天上
     * 每朵云都是同一个亮度，完全没有光的来向。
     */
    const sunSide = 0.5 + 0.5 * Math.cos(az - SUN_AZ)
    /*
     * 【第 12 轮：朝着太阳那一侧的云必须**比日晕还亮**】
     * 实测正午放大截图：紧挨太阳光晕的那朵积云读成一块**灰褐色剪影** ——
     * 云贴图最亮处（线性 ≈0.9）经 ACES 映射后是 ~204 级，而它身后的日晕
     * 早已削顶成 255 的纯白，于是"逆光的云"真的比天暗了。真实积云在太阳
     * 旁边是**过曝的白**（前向散射 + 透射）。所以向阳系数从 +0.28 提到
     * +1.05，并且向阳那段用 pow(sunSide, 4) 把提亮集中在太阳 30° 以内
     * （1.6 次方时 60° 外也被抬到 1.3，整片天都发白）。
     */
    const lit = Math.pow(sunSide, 4)
    if (v.kind === 'cumulus') {
      /*
       * 仰角 3°~14° 为主（pow 2.4 压向低空）：平视时地平线上方只露出约 14°，
       * 旧版 6°~34° 有四成云落在画面外。留到 29° 是给"抬头"（甲板行走）用的。
       */
      const el = (3 + 26 * Math.pow(rnd(), 2.4)) * deg
      const w = (8 + 7 * rnd()) * deg
      out.push({
        az, el, w,
        h: w * (0.50 + 0.14 * rnd()),
        rot: (rnd() - 0.5) * 0.10,
        tone: (0.86 + 0.14 * rnd()) * (0.88 + 1.05 * lit),
        tint: [1, 1, 1],
      })
    } else if (v.kind === 'stratus') {
      const el = (5.5 + 8 * Math.pow(rnd(), 1.4)) * deg
      const w = (12 + 10 * rnd()) * deg
      out.push({
        az, el, w,
        h: w * (0.18 + 0.08 * rnd()),
        rot: (rnd() - 0.5) * 0.08,
        tone: (0.80 + 0.10 * rnd()) * (0.88 + 0.85 * lit),
        // 低空远处的云偏冷灰（天光穿过更厚的水汽）
        tint: [0.93, 0.965, 1.0],
      })
    } else {
      const el = (9 + 22 * rnd()) * deg
      const w = (16 + 14 * rnd()) * deg
      out.push({
        az, el, w,
        h: w * (0.35 + 0.15 * rnd()),
        rot: (rnd() - 0.5) * 0.14,
        tone: (0.92 + 0.10 * rnd()) * (0.92 + 0.36 * lit),
        tint: [0.97, 0.985, 1.0],
      })
    }
  }
  return out
}

/**
 * 云层：一圈朝向球心的四边形。
 *
 * 【为什么不用 Sprite】Sprite 每片一次 draw call，16 片就是 16 次；
 * 而且 Sprite 的 4 个顶点用父级矩阵变换，父级一有非均匀缩放就被拉成面条
 * （船上的灯塔光晕踩过这个坑）。这里用 InstancedMesh + 手动朝向球心。
 */
/**
 * 云的漂移角速度（弧度/秒）。
 *
 * 【为什么要动】云是贴图 billboard，位置建层时算一次就再也不变 ——
 * 甲板上空占屏幕三成，**一分钟不动**就等于一张贴纸。而玩家在船上待得最久。
 *
 * 【为什么不按风向严格映射】甲板相机可以自由绕船转，屏幕里的"左右"
 * 与罗盘方向没有固定关系；硬按 `windDir` 转，玩家转个视角会发现云往反方向跑。
 * 所以只取**风速**定快慢：0 节 0.002、10 节 0.008、**上限 0.016 rad/s**
 * （≈ 0.9°/s，整层绕一圈 6.5 分钟；23 节以上不再加速 —— 再快就是"天在转"），
 * 方向固定，慢到看不出方向，只看出"在动"。
 */
export function cloudDriftRadPerSec(windSpeed: number): number {
  const kn = Math.max(0, Math.min(60, Number.isFinite(windSpeed) ? windSpeed : 0))
  return Math.min(0.016, 0.002 + kn * 0.0006)
}

export function createCloudLayer(): {
  group: THREE.Group
  setNight(night: number): void
  setFog(k: number, color: THREE.Color): void
  /** 随风缓慢漂移（整层绕 Y 转；40 片 billboard 不用逐片改矩阵） */
  update(dt: number, rate: number): void
  dispose(): void
} {
  const group = new THREE.Group()
  group.name = 'deck-clouds'
  /*
   * renderOrder 1：天空穹顶是 0，先画天再画云。
   * depthTest **必须开着**：云在半径 118 上，比港口(20)和船(5)都远 ——
   * 关掉深度测试，云会盖在房子上。depthWrite 关掉，云之间不互相遮挡边缘
   * （它们的 alpha 会让前后关系看不出来，但写深度会把后画的云切掉一条）。
   */
  group.renderOrder = 1

  const R = 118
  const texes: THREE.Texture[] = []
  const mats: THREE.MeshBasicMaterial[] = []
  const meshes: THREE.InstancedMesh[] = []
  const geo = new THREE.PlaneGeometry(1, 1)
  const dump: HTMLCanvasElement[] = []
  /*
   * 每组一种贴图、一次 draw call（程序 canvas，零外部资源）。
   * 五种贴图而不是三种：一屏里 6~8 片云若共用 3 个模子，左右两片一眼同轮廓
   * （旧版实测：画面左右各一朵，轮廓一模一样）。
   */
  for (let v = 0; v < VARIANTS.length; v++) {
    const spec = VARIANTS[v]
    const spots = spotsFor(spec)
    const canvas = spec.kind === 'cumulus' ? makeCloudCanvas(spec.seed)
      : spec.kind === 'stratus' ? makeStratusCanvas(spec.seed)
      : makeCirrusCanvas(spec.seed)
    dump.push(canvas)
    const tex = texFrom(canvas)
    tex.wrapS = THREE.ClampToEdgeWrapping
    tex.wrapT = THREE.ClampToEdgeWrapping
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
    })
    /*
     * ---- 银边（silver lining）----
     *
     * 真实积云最美的一笔是朝向太阳那一侧的边被照透，一圈发亮 —— 静态贴图里
     * 做不出来（它不知道镜头朝哪、太阳在哪）。这里在片元里补一次采样：
     * 往**太阳方向**偏移 1.8% 再取一次 alpha，
     *   `aHere - aSun > 0` 说明"这一像素不透明、朝太阳那一侧是空的"
     *   → 那就是轮廓朝光的一侧，加一圈暖白。
     *
     * 偏移方向在 uv 空间是常数（billboard 都朝镜头、太阳方位固定），
     * 一次纹理采样换一圈光，比再加一张贴图便宜得多。
     */
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uSunUv = { value: new THREE.Vector2(0.32, 0.95).normalize() }
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec2 uSunUv;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          /*
           * 【为什么用屏幕空间导数，不额外采一张】第一版是"往太阳方向偏移
           * 1.8% 再取 alpha，差值 >0 就加亮"：云的**内部**只要 alpha 有一点
           * 起伏（底盘与鼓包的交界）就满足条件，屏幕上是一道**穿过云心的亮弧**
           * （截图实测）。dFdx/dFdy 拿的是"这一像素 alpha 的真实梯度"，只在
           * 轮廓上非零；再用"梯度方向背离太阳"判朝向 —— 这一侧才是迎光边。
           * 代价 0 次采样。
           */
          vec2 grad = vec2(dFdx(diffuseColor.a), dFdy(diffuseColor.a));
          float gm = length(grad);
          float facing = gm > 1e-5 ? clamp(-dot(grad / gm, uSunUv), 0.0, 1.0) : 0.0;
          /*
           * 【必须再乘一道 alpha 门】鼓包的 alpha 在**云心**也是渐变的，
           * 只靠梯度会在云里画出一整条亮弧（两轮都没绕过去）。加一道
           * "只在半透明的轮廓像素上"的掩码：内部 alpha≈1 被排除，
           * 银边只剩最外那 1~2 像素 —— 那正是真实银边的宽度。
           */
          float edgeOnly = 1.0 - smoothstep(0.78, 0.95, diffuseColor.a);
          /*
           * 【第 12 轮：夜里必须把银边关掉】rim 加的是**常数**亮色（1.0,0.95,0.84），
           * 不随日相变暗 —— 白天云是白的看不出来，夜里云整体压到 0x20262f、
           * opacity 0.34，银边却照旧 +1.3×alpha，于是夜空里的云全变成
           * "灰白色的空心轮廓"（12-15 夜航截图实测）。按 diffuseColor 的亮度
           * 做闸门：白天 ≈1、黄昏 ≈0、夜里 0，零额外 uniform。
           * （闸门不能太松：*2.5 时黄昏的云 rgb 长度约 0.5 仍过闸，云变成
           *  "白描边灰片"——黄昏实测；smoothstep(0.55, 0.95) 把黄昏也关掉。）
           */
          float rimLit = smoothstep(0.55, 0.95, length(diffuseColor.rgb));
          float rim = smoothstep(0.0012, 0.008, gm) * facing * edgeOnly * rimLit;
          diffuseColor.rgb += vec3(1.0, 0.95, 0.84) * rim * 1.30 * diffuseColor.a;
        `)
    }
    const mesh = new THREE.InstancedMesh(geo, mat, spots.length)
    mesh.name = `deck-cloud-quads-${v}`
    mesh.frustumCulled = false
    group.add(mesh)
    texes.push(tex)
    mats.push(mat)
    meshes.push(mesh)

    const dummy = new THREE.Object3D()
    const tone = new THREE.Color()
    for (let i = 0; i < spots.length; i++) {
      const sp = spots[i]
      // 球面坐标 → 世界位置（相机在原点附近，云在半径 118 上）
      const ce = Math.cos(sp.el)
      dummy.position.set(
        Math.sin(sp.az) * ce * R,
        Math.sin(sp.el) * R,
        Math.cos(sp.az) * ce * R,
      )
      dummy.lookAt(0, dummy.position.y * 0.55, 0)
      dummy.rotateZ(sp.rot)
      // 角宽 → 世界尺寸：弦长 ≈ 2·R·tan(角/2)
      dummy.scale.set(2 * R * Math.tan(sp.w * 0.5), 2 * R * Math.tan(sp.h * 0.5), 1)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
      tone.setScalar(sp.tone)
      tone.setRGB(tone.r * sp.tint[0], tone.g * sp.tint[1], tone.b * sp.tint[2])
      mesh.setColorAt(i, tone)
    }
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }
  ;(window as unknown as { __cloudCanvases?: HTMLCanvasElement[]; __cloudCanvas?: HTMLCanvasElement }).__cloudCanvases = dump
  // 旧句柄（`dump-cloud.mjs` 用）：保留"最后生成的那张"，值仍是一张云贴图
  ;(window as unknown as { __cloudCanvas?: HTMLCanvasElement }).__cloudCanvas = dump[dump.length - 1]

  /*
   * 云的底色：白天是**暖白**（太阳照亮的一面偏暖），夜里压到很暗的蓝灰
   * （月光下的云只剩一层淡影）。`setNight` 只改材质色，不重建任何东西。
   */
  const DAY = new THREE.Color(0xfdf6e8)
  const NIGHT = new THREE.Color(0x20262f)
  /*
   * 【为什么要有 apply()】`setFog` 每帧都调，如果它在 `mat.opacity` 上做乘法，
   * 一秒钟就乘成 0（透明度指数衰减）。所以两路输入各自存起来，**每次都从
   * night 重新算一遍**再来叠雾。
   */
  let nightK = 1
  let fogK = 0
  const fogColor = new THREE.Color(0xb4bdc2)
  const apply = () => {
    const col = DAY.clone().lerp(NIGHT, nightK).lerp(fogColor, fogK * 0.9)
    // 夜里云几乎看不见：alpha 也要压下去，不然是一圈贴在夜空上的灰斑
    const op = (0.96 - 0.62 * nightK) * (1 - fogK * 0.85)
    for (let v = 0; v < mats.length; v++) {
      mats[v].color.copy(col)
      // 卷云（纤维贴图）本身是半透的，再乘一档层倍率；积云满透
      mats[v].opacity = op * VARIANTS[v].opacity
    }
  }
  return {
    group,
    setNight(night: number) {
      nightK = Math.min(1, Math.max(0, night))
      apply()
    },
    setFog(k: number, color: THREE.Color) {
      fogK = Math.min(1, Math.max(0, k))
      fogColor.copy(color)
      apply()
    },
    update(dt: number, rate: number) {
      // 整层绕 Y 转：位置与朝向都还在同一个球面上，不会漂出天空
      group.rotation.y = (group.rotation.y + rate * Math.min(0.1, Math.max(0, dt))) % (Math.PI * 2)
    },
    dispose() {
      geo.dispose()
      for (const m of mats) m.dispose()
      for (const t of texes) t.dispose()
    },
  }
}
