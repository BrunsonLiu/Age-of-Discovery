import type { Port } from '@/types'

/**
 * 港口取图：**一个港只有一张画**。
 *
 * 三条取图路径（面板横幅 / 图鉴格子 / 岸上整屏）都从这里派生，
 * 所以同一个港在任何一屏上看见的都是同一张。历史沿革见下方那段注释。
 *
 * ⚠️ 质量声明（README）：第一批全景是"候选稿"，历史/地貌有偏差，不是各港实景。
 */

const BASE = (import.meta.env?.BASE_URL as string | undefined) || '/'

/*
 * 【2026-12-07：两套港口图合成一套】
 *
 * 此前这里有**两套并行**的映射，各管一处屏幕：
 *   · `portImage()`   —— 港口面板那条 96px 横幅、航海日志里的港口小画、图鉴的港口格；
 *   · `harborBackdrop()` —— 岸上整屏的背景。
 *
 * 前者按"区域 + 建筑风格"共用（塞维利亚/里斯本/加的斯 三港一张、伦敦/阿姆斯特丹 一张、
 * 马六甲/巴达维亚 一张、蒙巴萨/桑给巴尔 一张、托尔图加/圣胡安 一张），
 * 后者是第一批 21 张**一港一图**的全景。
 *
 * 后果是实测出来的：图鉴 21 个格子只出现 **15 张不同的画**（5 组重复），
 * 而且 **21/21 个港，图鉴那张与岸上那张不是同一张图**——
 * 同一个港，在册子里看是一张，靠岸后整屏是另一张。
 * 玩家从塞维利亚开两天到里斯本，册子里两格还是同一张大教堂。
 *
 * 那不是"素材不够"，是**同一座城有两副面孔**。现在只留一套：
 * 取图只有一个来源（`HARBOR_BACKDROP_BY_ID` 的 21 张全景），
 * `portImage` / `portThumb` / `harborBackdrop` 全部从它派生。
 * 旧的 16 张 `port_*.webp` 与按区域共用的三张已删除（git 里有）。
 *
 * 一条硬判据跟着收紧：**21 个港的取图必须两两不同**（单测 + e2e 各一条）。
 */

/**
 * 取港口场景图：传港口 id 或港口对象均可。
 *
 * 返回的是**这个港自己的那张全景**（`HARBOR_BACKDROP_BY_ID`）。
 * 没有它就不再退回"区域共用图"——退回一张**别的**城的画，
 * 正是上面那段注释里被撤掉的那种错。没有就是没有（`undefined`，渲染端不画图）。
 */
export function portImage(port: number | Pick<Port, 'id' | 'region'>): string | undefined {
  const id = typeof port === 'number' ? port : port.id
  const backdrop = HARBOR_BACKDROP_BY_ID[id]
  return backdrop ? `${BASE}assets/ports/${backdrop}.webp` : undefined
}

/**
 * 图鉴格子里的港口小画：400×225，每张 7~27KB（`scripts/make_port_thumbs.py`）。
 *
 * 【为什么不能直接拿 portImage 那张】大图一张 150~390KB。册子图鉴页一屏
 * 21 个港口格，直接塞大图 = 3.6MB —— 打开册子要先等四兆，这比"格子没图"
 * 更糟。缩略图全 17 张加起来 293KB（原图的 8.1%），且按 400×225 做，
 * 正好覆盖 195px 格宽 × DPR2。
 *
 * 【为什么按"同名"派生而不是另写一张表】取到哪张大图，就取同名小图 ——
 * 映射只有 portImage 那一份。新加一个港只要补大图 + 跑一次脚本，
 * 不会出现"大图换了、小图还指着旧的"。
 */
export function portThumb(port: number | Pick<Port, 'id' | 'region'>): string | undefined {
  const full = portImage(port)
  if (!full) return undefined
  const i = full.lastIndexOf('/')
  return `${full.slice(0, i)}/thumb/${full.slice(i + 1)}`
}

/**
 * 港口面板那张插图的取图（桌面列宽 18rem → 288×162，手机最多 max-w-md 448 宽）：
 *   · 人在港里（`atPort`）—— 用全景大图。面板挂载时本就在为「上岸走走」预取
 *     同一张 `harborBackdrop`（见 PortDetail 的 useEffect），这里是同一个 URL，
 *     命中缓存 = 零额外字节，DPR2 下也够清晰；
 *   · 只是在海图上点开远处港口看简介 —— 用 `portThumb`（400×225，12~29KB）。
 *     远处港口的「上岸走走」按钮根本不存在，没必要为一张 288px 宽的卡片
 *     拉 250~390KB 的全景图（还和地图请求抢带宽）。
 *
 * 两档都从 `HARBOR_BACKDROP_BY_ID` 那一份映射派生（`portImage` / `portThumb`），
 * 不新增映射表 —— 同一个港在任何一屏上仍是同一张画。
 */
export function portPanelImage(
  port: number | Pick<Port, 'id' | 'region'>,
  atPort: boolean,
): string | undefined {
  return atPort ? portImage(port) : portThumb(port)
}

/**
 * 岸上视角的**整屏**背景，与上面那套 96px 缩略图分开取。
 *
 * 【为什么必须分开】面板里那张图只显示 96px 高，原生 800×220 插值到 1600×900
 * 也看不出问题；可岸上视角是 `object-cover` 铺满整屏，同一张图会被放大到
 * 1500~2500px 宽，观感就是一团涂抹——玩家连"这地方长什么样"都看不出来，
 * 岸上这一屏就白做了。
 *
 * 【2026-12-06：21 张全景，一港一图】
 * 素材方分两批交付。第一批 `harbor_all_assets`（60 张生成原图 + 18 张按本单文件名
 * 转出的 WebP）当天晚些补了第 19 张伦敦，前 18 张是 **1670~1672 × 941 原生**、
 * q72、263~387KB，伦敦那张是 **1536×768**（2:1，比其余矮一档）。
 * 第二批（`art-assets-wave2`）补了 3 张：**1792×1024** 的巴达维亚重制、
 * 以及加的斯与桑给巴尔各自的那张 —— **这是第一次有图达到交付单的 ≥1792×1024**。
 *
 * 因此三处"共用"全部取消：此前加的斯借塞维利亚、桑给巴尔借蒙巴萨、
 * 伊比利亚三港曾共用 `harbor_europe`（后者第一批就删了）。
 * 现在的口径是**一港一图，21 张互不相同**，单测与 e2e 都按这个卡
 * （`files.length === 21`、`bySrc.size === 21`）。
 * 共用图的问题不在"省没省流量"，而在玩家从 A 港开一天到 B 港，
 * 看到的是**同一张画** —— 那比糊更出戏。
 *
 * ⚠️ **第一批是"候选稿"，不是验收过的成品**。素材方在 `港口验收清单.csv` 里逐港
 * 标注了问题（年代错位、欧式教堂混入、前景人物过大、底部安全区被压），
 * 所以这里只把它当"比放大缩略图强的过渡图"用，不对外声称史料准确。
 * 六条硬规格里未达的一条也记在这里：
 *   ① 尺寸：第一批实为 1672×941 —— 1440 屏是 0.86 倍（不放大），2K 屏才会被放大
 *      1.4 倍；第二批那 3 张（巴达维亚/加的斯/桑给巴尔）已是 1792×1024；
 *   ② 底部 15% 安全区：多数图下沿仍有主体（船、货堆、人物），靠 HarborView
 *      那条接缝暗带与石砌码头压住，不是靠图本身留白。
 */
const HARBOR_BACKDROP_BY_ID: Record<number, string> = {
  1: 'harbor_havana',
  2: 'harbor_port_royal',
  3: 'harbor_nassau',
  4: 'harbor_tortuga',
  5: 'harbor_san_juan',
  6: 'harbor_seville',
  7: 'harbor_lisbon',
  // 8 伦敦：2026-12-06 补到（`harbor_london.webp`，1536×768）。这是唯一一张 2:1 的，
  // 另外 18 张是 1670~1672×941 —— 1440×900 上 object-cover 会被放大 1.17 倍，
  // 分辨率这一条没达到交付单的 ≥1792×1024（其余 18 张也没达到，同属候选稿）。
  // 从补齐这一刻起，「伦敦回落缩略图」的例外不再成立，两条判据同步收紧：
  // `test/logic.test.ts` 的逐港检查把它纳入 HB_IDS、文件尺寸给它单列一档；
  // `test/e2e/harbor-backdrop.mjs` 的「回落必须正好是伦敦」改成「回落必须为 0」。
  8: 'harbor_london',
  9: 'harbor_elmina',
  10: 'harbor_cape_town',
  11: 'harbor_goa',
  12: 'harbor_malacca',
  13: 'harbor_cartagena',
  14: 'harbor_veracruz',
  15: 'harbor_amsterdam',
  16: 'harbor_mombasa',
  // 17 桑给巴尔：2026-12-06 第二批补到自己的图（`harbor_zanzibar.webp`，1792×1024），
  // 不再和蒙巴萨共用。原来共用是交付单允许的（同一段斯瓦希里海岸），
  // 但玩家从蒙巴萨开一天到桑给巴尔会看到**一模一样的岸**，那不是"同一条海岸"，
  // 那是同一张画。
  17: 'harbor_zanzibar',
  18: 'harbor_macau',
  19: 'harbor_batavia',  // 2026-12-06 换成 1792×1024 的重制版（原 1672×941）
  // 20 加的斯：同上，补到自己的图（`harbor_cadiz.webp`）。原来借用塞维利亚，
  // 理由是同一条瓜达尔基维尔河口 —— 两港相距 60 海里，可画面上的大教堂
  // 是塞维利亚主座教堂，加的斯人不会认。
  20: 'harbor_cadiz',
  21: 'harbor_guangzhou',
}

/**
 * 岸上整屏的背景 —— 与 `portImage` 是**同一张图**（同一个映射），
 * 保留这个函数名只是为了让调用点读起来是"背景"而不是"图"。
 */
export function harborBackdrop(port: number | Pick<Port, 'id' | 'region'>): string | undefined {
  return portImage(port)
}

/**
 * 整屏背景的取景位置（`object-position`）。默认 `center 38%`：竖向抬高一点，
 * 让城墙/塔落在顶栏下方的可见带里，水面留在码头后面。
 *
 * 【为什么要有"按港口覆盖"这一档】手机竖屏 390×844 上 `object-cover` 只露出
 * 源图**中间 435px（26% 宽）**。交付的 18 张里有几张主体不在正中：
 * 卡塔赫纳（13）居中裁出来几乎只剩海与远岸，城与山顶堡垒在偏右 29% 处；
 * 哈瓦那（1）居中是一片空沙滩，吊脚屋与棕榈在偏右 45% 处。
 * 这两个数字是量出来的（`.workbuddy` 里的裁切对比图 + 列边缘能量），
 * 只对"居中窗口里没有建筑"的港生效；其余港居中就有主体，不覆盖
 * （埃米纳、蒙巴萨等按能量最大窗口反而更差：会切到摊贩和前景人物）。
 */
const HARBOR_FOCUS: Record<number, string> = {
  13: '58% 38%',  // 卡塔赫纳：城与堡垒在右
  1: '78% 38%',   // 哈瓦那：吊脚屋/棕榈在右侧（居中只剩沙滩与海）
}

export function harborBackdropFocus(port: number | Pick<Port, 'id' | 'region'>): string {
  const id = typeof port === 'number' ? port : port.id
  return HARBOR_FOCUS[id] ?? 'center 38%'
}
