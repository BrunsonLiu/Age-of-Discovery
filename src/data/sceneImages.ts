/**
 * 事件场景真实插图映射（GPT 生成）。
 * 图内标签编号与《视觉资产Prompt清单.md》D 组一致：
 *   D1 风暴之夜 / D2 海盗接舷战 / D3 海怪 / D4 幽灵船（1200×675，来自事件大图包）
 *   D5 火山海岸 / D6 浓雾海域 / D7 港口庆典 / D8 沙滩藏宝 / D9 塞壬礁石 / D10 走私夜港
 *     （840×315，来自「六幕海上传奇.png」切分）
 *   D11 航海图室 / D12 王家舰队 / D13 新大陆海角 / D14 港口酒馆
 *     （第二批 P1，1200×675，补齐四个高频场景的空缺）
 *   D15 顺风而行 / D16 海豚护航 / D17 丰饶渔获 / D18 海上商队 / D19 鲸群邂逅
 *   D20 流星雨之夜 / D21 坏血病的阴影 / D22 暗礁危机 / D23 赤道无风带
 *   D24 好望角的风暴 / D25 叛乱的阴霾
 *     （第三批 P1，1200×420，补齐最后 11 个走手绘 SVG 兜底的场景）
 * 事件数据里的 sceneKey 命中此表时，EventScene 用真实插图替换手绘 SVG。
 * D1-D4 的上下缘为延展模糊背景、底部压暗，正好配合 400:140 容器 object-cover 裁切。
 *
 * 尺寸说明：容器是 400:140（2.857:1）。
 *   D1-D14 为 1200×675（1.778:1），浏览器 object-cover 会裁掉上下各 18.9%；
 *   D15-D25 为 1200×420（正好 2.857:1），浏览器零裁切——玩家看到 100% 内容。
 *   两种尺寸在同一容器里观感一致，只是后者不做二次裁剪。
 *
 * 图尚未交付时，<img> 会 404 → onError 触发 imgFailed → 回退手绘 SVG，不会白屏。
 */
const BASE = (import.meta.env?.BASE_URL as string | undefined) || '/'

export const SCENE_IMAGES: Record<string, string> = {
  storm: `${BASE}assets/scenes/d01.webp`,
  pirate: `${BASE}assets/scenes/d02.webp`,
  kraken: `${BASE}assets/scenes/d03.webp`,
  ghostship: `${BASE}assets/scenes/d04.webp`,
  volcano: `${BASE}assets/scenes/d05.webp`,
  fog: `${BASE}assets/scenes/d06.webp`,
  festival: `${BASE}assets/scenes/d07.webp`,
  treasure: `${BASE}assets/scenes/d08.webp`,
  siren: `${BASE}assets/scenes/d09.webp`,
  smuggle: `${BASE}assets/scenes/d10.webp`,
  chart: `${BASE}assets/scenes/d11.webp`,
  navy: `${BASE}assets/scenes/d12.webp`,
  island: `${BASE}assets/scenes/d13.webp`,
  tavern: `${BASE}assets/scenes/d14.webp`,
  /* 第三批：补齐最后 11 个手绘兜底场景 */
  fairwind: `${BASE}assets/scenes/d15.webp`,
  dolphin: `${BASE}assets/scenes/d16.webp`,
  school: `${BASE}assets/scenes/d17.webp`,
  market: `${BASE}assets/scenes/d18.webp`,
  whale: `${BASE}assets/scenes/d19.webp`,
  meteor: `${BASE}assets/scenes/d20.webp`,
  disease: `${BASE}assets/scenes/d21.webp`,
  reef: `${BASE}assets/scenes/d22.webp`,
  doldrums: `${BASE}assets/scenes/d23.webp`,
  cape: `${BASE}assets/scenes/d24.webp`,
  mutiny: `${BASE}assets/scenes/d25.webp`,
  /*
   * 第六批（2026-12-07）：d26-d33 不是"补空缺"，是**拆重复**。
   *
   * 原来 25 个 key 撑 63 处引用：`chart` 一个场景被 9 个事件共用、`pirate` 6 个、
   * `smuggle` 4 个、`navy` 4 个、`island` 4 个 —— 同一张画在一局里反复出现，
   * 是这套插图现在最容易被看穿的地方（玩家第三次看到"航海图室"就明白了）。
   *
   * 拆法只按**画面本身说了什么**，不按事件类型：
   *   chart_night   灯下的海图桌，星盘与分规 → 学者委托 / 发现物的归属
   *   chart_unknown 海图边缘一片空白，烛光     → 三块海图残片 / 漂流瓶的密信
   *   pirate_board  两船并排、接舷白刃         → 黑旗飘扬 / 南洋海盗 / 黑胡子 / 俘虏的处置
   *   navy_board    军官提灯登船               → 王室的密令（宫务官登船传令）
   *   smuggle_night 夜里小船靠舷、遮灯交接     → 午夜走私者 / 老朋友 / 胡安的老关系
   *   island_water  荒岛溪流取水               → 海岛补给站
   *   treasure_dig  沙坑里挖出的箱子           → 意外之财
   *   market_stall  港口集市摊位               → 伊斯梅尔的两句 / 多娜的舱位
   * 剩下的仍用原 key（通缉令、独眼玛格、舰队、岛民宴席…）：那些画面本来就对。
   *
   * 尺寸与 d01-d14 同为 1200×675（容器 400:140 会上下裁 18.9%），
   * 所以构图要求同一条：**底部 15% 不放重要主体**（事件卡下沿会压字）。
   */
  chart_night: `${BASE}assets/scenes/d26.webp`,
  chart_unknown: `${BASE}assets/scenes/d27.webp`,
  pirate_board: `${BASE}assets/scenes/d28.webp`,
  navy_board: `${BASE}assets/scenes/d29.webp`,
  smuggle_night: `${BASE}assets/scenes/d30.webp`,
  island_water: `${BASE}assets/scenes/d31.webp`,
  treasure_dig: `${BASE}assets/scenes/d32.webp`,
  market_stall: `${BASE}assets/scenes/d33.webp`,
  /*
   * 第七批（2026-12-17）：d34-d48 继续**拆重复**。
   *
   * 第六批拆到 8 个 key 后仍有 8 个 key 各被 3~5 条事件共用：
   * pirate_board 5、chart_unknown 4、island/navy/chart/ghostship/smuggle_night/festival 各 3。
   * 这一批把其中 15 条分流到各自专属的新画上；拆完 64 条事件 / 48 个 key，
   * **同一张图最多只出现在 2 条事件里**（剩下 16 个 key 各 2 次，属偶发撞图，不再拆）。
   *
   * 尺寸与 d01-d14 / d26-d33 同为 1200×675（q0.78，80~120KB），
   * 容器 400:140 会上下裁 18.9%；构图同一条要求：底部 15% 不放重要主体。
   * 每条的「画面说什么」见《视觉资产Prompt清单_第七批.md》B 组表。
   */
  pirate_redsail: `${BASE}assets/scenes/d34.webp`,
  blackbeard: `${BASE}assets/scenes/d35.webp`,
  merchant_chase: `${BASE}assets/scenes/d36.webp`,
  message_bottle: `${BASE}assets/scenes/d37.webp`,
  chart_east: `${BASE}assets/scenes/d38.webp`,
  island_feast: `${BASE}assets/scenes/d39.webp`,
  coral_starchart: `${BASE}assets/scenes/d40.webp`,
  treasure_fleet: `${BASE}assets/scenes/d41.webp`,
  armada_wreck: `${BASE}assets/scenes/d42.webp`,
  rotten_planks: `${BASE}assets/scenes/d43.webp`,
  home_letter: `${BASE}assets/scenes/d44.webp`,
  priest_confession: `${BASE}assets/scenes/d45.webp`,
  juan_skiff: `${BASE}assets/scenes/d46.webp`,
  chef_spice: `${BASE}assets/scenes/d47.webp`,
  brethren_bonfire: `${BASE}assets/scenes/d48.webp`,
}

export function sceneImage(sceneKey?: string): string | undefined {
  return sceneKey ? SCENE_IMAGES[sceneKey] : undefined
}

/**
 * 判断当前该显示真图还是回退手绘 SVG。
 *
 * 规则只有一条：**失败是 URL 的属性，不是场景的属性**。
 * 所以要记住的是「哪个地址加载不出来」，而不是「哪个场景失败过」——
 * 后者会让一次失败污染所有场景（早期版本用全局布尔值 imgFailed，
 * 风暴那张图一失败，海盗/海怪/幽灵船也一起退化成手绘 SVG）。
 *
 * 按 URL 记还带来两个好处：
 *   · 别的场景用的是别的地址，不受牵连；
 *   · 素材补齐后地址一变，新地址不在失败名单里，真图自动恢复，
 *     玩家不必刷新页面。
 *
 * @param failedSrc 最近一次加载失败的地址（null 表示还没失败过）
 * @param src 当前要加载的地址
 */
export function shouldUseSceneImage(failedSrc: string | null, src?: string): boolean {
  return !!src && failedSrc !== src
}
