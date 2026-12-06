import { ports } from '@/data/ports'
import type { Port } from '@/types'

/**
 * 港口场景插图（C 组，GPT 生成 1600×900，来自 A-H 全集包）。
 * 五张图按"区域+建筑风格"对位到 20 个港口——同名港用专属图，
 * 同区域其他港共用区域图（伊比利亚三港共用塞维利亚场景，北欧两港共用北欧场景）：
 *
 *   port_seville         塞维利亚(6)/里斯本(7)/加的斯(20)——伊比利亚母港，大教堂钟楼
 *   port_northern_europe 伦敦(8)/阿姆斯特丹(15)——雪山北欧港
 *   port_caribbean       哈瓦那/皇家港/拿骚/托尔图加/圣胡安/卡塔赫纳/韦拉克鲁斯——热带加勒比
 *   port_west_africa     埃尔米纳/开普敦/蒙巴萨/桑给巴尔——沙漠城堡商站
 *   port_southeast_asia  果阿/马六甲/澳门/巴达维亚——东方帆船与金顶
 *
 * ⚠️ 质量声明（README）：测试级放大裁切，有历史/地貌偏差；非各港口实景。
 */

const BASE = (import.meta.env?.BASE_URL as string | undefined) || '/'

const PORT_BY_ID = new Map(ports.map(p => [p.id, p]))

/** 区域 → 场景图（region 见 data/ports.ts：europe/africa/asia/caribbean） */
const REGION_IMAGES: Record<string, string> = {
  caribbean: `${BASE}assets/ports/port_caribbean.webp`,
  africa: `${BASE}assets/ports/port_west_africa.webp`,
  asia: `${BASE}assets/ports/port_southeast_asia.webp`,
}

/** 欧洲按建筑风格再分：伊比利亚（塞维利亚场景）vs 北欧（北欧场景） */
const IBERIA_IDS = new Set([6, 7, 20])      // 塞维利亚/里斯本/加的斯
const NORTHERN_EUROPE_IDS = new Set([8, 15]) // 伦敦/阿姆斯特丹

/**
 * 第四批：8 个港口的**专属**立绘（GPT 生成，1792×1024）。
 *
 * 【为什么先做这 8 个】上一轮巡检（`.workbuddy/port-shot-all.mjs`）数出来的结果：
 * 20 个港口实际只有 5 张画——加勒比 7 港共用一张，等于跑完一圈只看过 5 张图。
 * 这 8 个是"同一张图被最多港口共用"的那几组里的代表：
 * 加勒比（哈瓦那/皇家港/拿骚/卡塔赫纳/韦拉克鲁斯）、非洲（开普敦）、
 * 亚洲（果阿/澳门）。做完之后 5 张变 13 张。
 *
 * ⚠️ 素材说明书自己标注了：生成器输出的原图约 800×220，1792×1024 是插值放大，
 * 不是原生分辨率。面板里只显示 96px 高的一条，实测观感没问题；
 * 但**放大看会软**，将来有原生尺寸时应直接替换同名文件。
 */
const PORT_SPECIFIC: Record<number, string> = {
  1: 'port_havana',        // 哈瓦那
  2: 'port_port_royal',    // 皇家港
  3: 'port_nassau',        // 拿骚
  10: 'port_cape_town',    // 开普敦
  11: 'port_goa',          // 果阿
  13: 'port_cartagena',    // 卡塔赫纳
  14: 'port_veracruz',     // 韦拉克鲁斯
  18: 'port_macau',        // 澳门
  /*
   * 广州（大明母港）单独一张。
   *
   * 【为什么必须单独做】它原来落到 `port_southeast_asia` —— 那是**泰式**港口
   * （金色佛塔、红瓦寺庙、阿瑜陀耶式的尖顶），大明的市舶司被画成了暹罗。
   * 这是史实错误，而广州是选大明时**第一眼看到的地方**。
   * 新图是 2026-11-13 生成的明代广州（城墙城门楼 + 山上砖塔 + 灰瓦硬山屋面
   * + 红帆沙船 + 栈桥货堆），1600×900、q72、147KB。
   * ⚠️ 生成图右下角原带水印，导出时切掉了底部 104px（那一带在游戏里也被前景码头压住）。
   */
  21: 'port_guangzhou',
  /*
   * 马六甲 / 巴达维亚：马来河港（2026-11-13 生成）。
   *
   * 【为什么不再用 `port_southeast_asia`】那张画的是**泰式**港口（金色佛塔、
   * 红瓦寺庙、chofa 弯檐）—— 马来半岛与爪哇的河口港不长那样。
   * 新图是 15 世纪马来河口：高脚屋 + 直脊茅顶 + prahu 与沙船 + 椰林雨林。
   * 巴达维亚（雅加达）在 1492 年的语境里也是巽他王国的河口港，共用这张
   * 比"泰式寺庙"近得多；真要分开，得再补一张荷兰运河城（那是 17 世纪的事，
   * 与本作 1492 的开局本来就错位）。
   */
  12: 'port_malay_river',   // 马六甲
  19: 'port_malay_river',   // 巴达维亚
  /*
   * 蒙巴萨 / 桑给巴尔：斯瓦希里珊瑚石港（2026-11-13 生成）。
   *
   * 【为什么不能继续用 `port_west_africa`】那张画的是**沙漠城堡商站**（土黄、
   * 带雉堞的堡垒）—— 那是埃尔米纳（西非黄金海岸的葡萄牙城堡）的样子。
   * 东非海岸是另一回事：白石珊瑚墙、平顶、雕花木门、白色宣礼塔、缝板三角帆船。
   * 埃尔米纳保留原图（它本来就是那座城堡）。
   */
  16: 'port_swahili_coast',  // 蒙巴萨
  17: 'port_swahili_coast',  // 桑给巴尔
}

/** 取港口场景图：传港口 id 或港口对象均可（传 id 时自动反查区域） */
export function portImage(port: number | Pick<Port, 'id' | 'region'>): string | undefined {
  const id = typeof port === 'number' ? port : port.id
  const region = typeof port === 'number' ? (PORT_BY_ID.get(id)?.region ?? '') : port.region
  const specific = PORT_SPECIFIC[id]
  if (specific) return `${BASE}assets/ports/${specific}.webp`
  if (IBERIA_IDS.has(id)) return `${BASE}assets/ports/port_seville.webp`
  if (NORTHERN_EUROPE_IDS.has(id)) return `${BASE}assets/ports/port_northern_europe.webp`
  return REGION_IMAGES[region]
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

export function harborBackdrop(port: number | Pick<Port, 'id' | 'region'>): string | undefined {
  const id = typeof port === 'number' ? port : port.id
  const backdrop = HARBOR_BACKDROP_BY_ID[id]
  if (backdrop) return `${BASE}assets/ports/${backdrop}.webp`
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
