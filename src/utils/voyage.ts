import type { Fleet, OfficerId, WeatherState } from '@/types'
import { calculateDailyConsumption, computeWindFavor, dailyDistanceNm } from '@/utils/navigation'
import { dailyFoodUse, dailyWaterUse, forecastSegment, STANCES, type StanceId } from '@/utils/segment'
import { WEATHER_INFO, weatherFavorFactor } from '@/utils/weather'
import { getRouteGeometry } from '@/utils/routePath'
import { routePhenomenonFactor } from '@/data/seaPhenomena'
import { routeCurrentFactor } from '@/utils/seaCurrents'

/**
 * 航程测算的公共口径。
 *
 * 这个文件存在的唯一理由：**同一个数字不许算两遍。**
 *
 * 在它之前，「每天吃多少粮」在 store 的 advanceDay 里算一遍、
 * 在航段抉择面板的 forecastSegment 里再算一遍，两套取整公式最多差 1 份粮——
 * 于是面板预测「还剩 32 份」、实际扣 33 份。玩家发现自己信不过界面，
 * 而一个数字会说谎的界面，比没有数字更糟。
 *
 * 现在三处共用这里：
 *   1. store.advanceDay    —— 真正扣粮水的地方
 *   2. BottomBar           —— 「约 N 天」剩余航程
 *   3. ResourceCluster     —— 「粮还能撑 N 天」与「撑到目的港够不够」
 *
 * 改任何一处口径都必须改这里，否则立刻会有测试红掉。
 */

/** 港内消耗折扣：船员上岸自给一部分，海上消耗的 1/4 */
export const PORT_CONSUMPTION_DIVISOR = 4

export interface DailyRates {
  /** 每日食物消耗（份/天） */
  foodPerDay: number
  /** 每日淡水消耗（份/天） */
  waterPerDay: number
  /** 当前是否处于港内（影响口径与文案） */
  inPort: boolean
}

/**
 * 当前每日粮水消耗——与 store.advanceDay 的结算公式逐字对应。
 *
 * 注意调用方必须传**当前正在生效的方针**：航行中由 STANCES[stance].supplyMul
 * 决定（抢行 ×1.5、按部就班 ×1.0、谨慎 ×1.0），港内不乘方针倍率。
 *
 */
export function dailyRates(
  fleet: Fleet,
  stance: StanceId,
): DailyRates {
  const consumption = calculateDailyConsumption(fleet)
  const inPort = !fleet.isSailing

  if (inPort) {
    return {
      foodPerDay: Math.ceil(consumption.food / PORT_CONSUMPTION_DIVISOR),
      waterPerDay: Math.ceil(consumption.water / PORT_CONSUMPTION_DIVISOR),
      inPort: true,
    }
  }

  const supplyMul = STANCES[stance].supplyMul
  return {
    foodPerDay: dailyFoodUse(consumption.food, supplyMul),
    waterPerDay: dailyWaterUse(consumption.water, supplyMul),
    inPort: false,
  }
}

export interface VoyageInput {
  /** 航线总里程（海里）——必须是路径实际长度，不是直线距离 */
  routeDistanceNm: number
  /** 当前进度 0~1 */
  progress: number
  fleet: Fleet
  officers: OfficerId[]
  /** 航线的风力偏好（0.5~1.5）——**只含风与洋流** */
  windFavor: number
  /** 季节现象的整条等效乘数（RouteFacts.phenomenonFactor）；缺省 1 */
  phenomenonFactor?: number
  stance: StanceId
  weather: WeatherState
}

/**
 * 一趟航程的**路线事实**：走哪条线、实际多长、风顺不顺。
 *
 * 【为什么距离必须来自 getRouteGeometry，而不是大圆距离】
 *
 * 船走的是**避陆弧线**：塞维利亚在伊比利亚半岛内陆，大圆第一段就撞陆；
 * 去好望角的大圆横穿撒哈拉。水手的做法是沿海岸绕行，A* 就是把这件事算出来
 * （见 utils/routePath.ts）。
 *
 * 常驻「下一站」指引原先用 haversine 大圆距离报海里数，于是同一趟航主屏写
 * 「1956 海里 · 约 10 天」、出航计划面板写「航程 2917 海里 · 约 15 天可达」——
 * 两个数字差 49%。玩家照主屏备水备粮，到海上才发现差 5 天，
 * 而补给判定又是按面板那个数字算的。**界面自己打自己。**
 *
 * 现在这条弧长由本函数一处算出：出航计划（store.sailToWaypoint）与
 * 主屏指引（hooks/useVoyageNext）都调它，于是两屏必然同源。
 */
export interface RouteFacts {
  /** 实际航线弧长（海里，避陆后）——玩家看到的「航程」 */
  distanceNm: number
  /** 这条航线的风力偏好（0.5~1.5）——**只含风与洋流** */
  windFavor: number
  /**
   * 季节性海上现象的整条等效乘数（调和加权，≤1）。
   *
   * 【为什么它不能像以前那样并进 windFavor】
   * 并进去只能得到"整条的等效乘数"，而船是**按位置**走的。要让船在带内
   * 真的慢，推进层得按位置乘 k；可 windFavor 里已经含了整条的一份，
   * 于是必须除回去 —— 而"除回去"会让带外跑到 1/kAvg 倍速。
   * 实测马尾藻（占航程 21.6%，kAvg 0.7）：出圈那半段比无现象时**快 43%**。
   * 总时长是对的，但玩家会看到"出了雾反而飙船"，那是补偿，不是风。
   *
   * 拆开之后两边都不用互相补偿：
   *   预览：T = L / (v₀ · windFavor · kAvg)
   *   实际：v(s) = v₀ · windFavor · k(s)  →  ∫ds/v = L/(v₀·windFavor·kAvg) ✓
   * 同一个 T，且带外**恰好**是 v₀·windFavor（不多不少）。
   */
  phenomenonFactor: number
}

/**
 * 算出两点之间的航线事实。
 *
 * 【为什么取整在这里做】出航计划面板显示的「航程 N 海里」用的是
 * `Math.round(geom.totalNm)`；主屏指引要显示同一个数，就不能在这里
 * 留下小数让两处各自取整（一个用 ceil 一个用 round 就会差 1 海里）。
 * 危险等级仍按取整前的值算——阈值是 500/1500/3000/5000，取整不会翻转档位。
 *
 * 【报数之前必须等航线几何就绪——第 33 轮实测】
 * 海陆掩码（810KB）是异步加载的。在它到位之前，`buildRouteGeometry` 找不到海路，
 * 会**退化成大圆弧**（见 routePath.ts 里那句「宁可穿陆也不要卡死玩家」）。
 * 船照样能开，但那条直线会直接穿过陆地：
 *   埃尔米纳 → 里斯本   掩码未到位：2157 海里（直线横穿撒哈拉）
 *                  掩码已到位：2903 海里（绕开陆地）   —— 差 35%
 *
 * 所以：**船的移动不等掩码，报给玩家的里程与天数必须等。**
 * 判据用 `useMapStore.landDataReady`（不是"掩码加载了没"）：
 * 掩码到位之后还要 `invalidateRouteGeometryCache()`，
 * 那一步没做完之前缓存里躺着的仍是旧的直线几何。
 */
export function routeFacts(
  from: [number, number],
  to: [number, number],
  day: number,
  /** 已识得的航路（拾到迪亚士的石十字之后，风暴带不再拖慢你） */
  knownPassages: readonly string[] = [],
): RouteFacts {
  const geom = getRouteGeometry(from, to)
  return {
    distanceNm: Math.round(geom.totalNm),
    windFavor: windFavorForRoute(from, to, day, geom.points),
    phenomenonFactor: routePhenomenonFactor(geom.points, day, knownPassages),
  }
}

/**
 * 一条航线的风力系数 —— **只含风与洋流**。
 *
 * 【为什么单独开一个函数，而不是在 computeWindFavor 里算】
 * `computeWindFavor` 只知道两个点，不知道船**实际走哪条弧线**。
 * 洋流与季节现象都是"沿着这条弧线"才说得清的东西，
 * 而绕好望角的航线与那条直线大圆根本不是同一条线——
 * 拿直线去判"有没有穿过风暴带"会得出相反的结论
 * （好望角那条真正的航线贴着海岸走，直线却从南大西洋正中穿过）。
 *
 * 【为什么必须传 day、不设默认值】
 * 默认值会让"某个调用方忘了传"变成**静默失效**：季节现象不生效，
 * 而界面上一切正常。宁可编译报错。
 *
 * 【季节现象为什么**不**乘在这里了（2026-11-16 拆出）】
 * 见 `RouteFacts.phenomenonFactor` 的注释：并进来只能拿到"整条等效值"，
 * 而船是按位置走的，除回去会让带外飙船 43%。现象现在是独立字段，
 * 由 `voyageDays` 乘进同一条链（预览）与推进层的 `k(位置)`（实际），
 * 两者数学上严格相等。
 */
export function windFavorForRoute(
  from: [number, number],
  to: [number, number],
  day: number,
  /** 已经算好的航线点（不给就自己取，走缓存） */
  points?: { lat: number; lng: number }[],
): number {
  const base = computeWindFavor(from[0], from[1], to[0], to[1], day)
  const pts = points ?? getRouteGeometry(from, to).points
  // 洋流：顺流推你一把、逆流顶你回来
  return base * routeCurrentFactor(pts, day)
}

/**
 * 一趟航程「按部就班」要走几天 —— **全项目唯一的算法**。
 *
 * 【为什么必须是同一个函数】
 * 「下一站」常驻条与出航计划面板都报「约 N 天」。两处若各算一遍，
 * 玩家会在同一趟航上读到两个天数：主屏按**当前方针**算（抢行 ×1.7），
 * 面板按**按部就班**算（×1.0）。实测塞维利亚→埃尔米纳：主屏「约 10 天」，
 * 面板「约 15 天可达」——差 5 天，而补给够不够又是按面板那个天数判的。
 *
 * 口径固定为**按部就班**（STANCES.steady）：这正是出航计划结论句
 * 「约 N 天可达」用的基准，也是玩家默认会走的节奏。方针要到每段起点才选，
 * 不该在这一层参与天数计算。
 *
 * 军官（领航员 +15%）要算进来：出航计划面板用的是 `dailyDistanceNm(fleet, officers, …)`，
 * 漏掉军官就会让主屏比实际慢 15%。
 */
/**
 * 出发窗口对比：**现在走**与**等两周 / 等一个月**各要几天（R4）。
 *
 * 【要解决什么】季风存在（`phenomenonFactor` 半年反向），但玩家在出航计划里
 * 只看到一个 ×0.60，无法据此规划"等两个月再走"。UW2 的玩家会等季风，
 * 我们的玩家只会觉得"这趟不顺"。
 *
 * 【为什么是纯函数】它只是把既有链路（`routeFacts` + `voyageDays`）在**不同日**
 * 上跑几遍 —— 不新口径、不新常量。放在 utils 里，单测能直接打穿它，
 * 面板只负责显示，不参与计算。
 *
 * 【为什么返回"最好的一档"而不是全部】面板上只该有一句话：
 * "等 N 天，少 M 天"。给三行对比等于让玩家做算术（本项目的头号禁令）。
 * 只有**省 ≥ 2 天**才算值得等 —— 省 1 天是噪声，写出来反而像在骗人。
 */
export interface DepartureWindow {
  /** 现在走要几天（已经过 routeFacts 的弧长与两套乘数） */
  nowDays: number
  /** 值得等的那一档：等多少天、那时要几天、能省几天（不值得等时为 null） */
  better: { waitDays: number; days: number; saved: number } | null
}

export function departureWindows(
  from: [number, number],
  to: [number, number],
  day: number,
  compute: (facts: { distanceNm: number; windFavor: number; phenomenonFactor: number }, day: number) => number,
  knownPassages: readonly string[] = [],
  candidates: readonly number[] = [14, 30, 45, 60],
  minSaved = 2,
): DepartureWindow {
  const nowFacts = routeFacts(from, to, day, knownPassages)
  const nowDays = compute(nowFacts, day)
  let best: DepartureWindow['better'] = null
  for (const waitDays of candidates) {
    const facts = routeFacts(from, to, day + waitDays, knownPassages)
    const days = compute(facts, day + waitDays)
    const saved = nowDays - days
    if (saved >= minSaved && (!best || saved > best.saved)) {
      best = { waitDays, days, saved }
    }
  }
  return { nowDays, better: best }
}

export function voyageDays(input: {
  /** 航线弧长（海里）——来自 routeFacts，不要用大圆距离 */
  distanceNm: number
  /** 航线的风力偏好（**不含**季节现象） */
  windFavor: number
  /**
   * 季节现象的整条等效乘数（RouteFacts.phenomenonFactor）。
   *
   * 【为什么要有默认值 1】见 nextStationDays 一类的旧调用点：
   * 它们手上只有 windFavor。默认 1 的后果是"那处天数偏乐观 1~20%"，
   * 所以真正报给玩家的地方必须显式传（单测守着"哪几处在传"）。
   */
  phenomenonFactor?: number
  fleet: Fleet
  officers: OfficerId[]
  weather: WeatherState
}): number {
  const weatherMul = WEATHER_INFO[input.weather.kind].sailMul * weatherFavorFactor(input.weather.kind)
  // 方针固定 ×1（按部就班）：与出航计划面板的 steady 一份总账同口径。
  // 现象与风乘在同一条链上（两个都是"每天能走多远"的乘数，不是两笔账）。
  const nmPerDay = dailyDistanceNm(
    input.fleet, input.officers,
    input.windFavor * (input.phenomenonFactor ?? 1),
    1, weatherMul,
  )
  // 走 forecastSegment 而不是自己写 ceil：天数取整规则只留这一份实现
  return forecastSegment({
    segmentDistanceNm: input.distanceNm,
    nmPerDay,
    dailyFood: 0,
    dailyWater: 0,
    dailyEventRate: 0,
    stance: STANCES.steady,
  }).days
}

/**
 * 抵达目的港还需几天。
 *
 * 口径与 BottomBar 原先的内联实现完全一致：
 *   剩余里程 ÷（船速 × 风 × 方针航速倍率 × 天候倍率 × 24）
 *
 * 为什么天气要乘两次（WEATHER_INFO.sailMul × weatherFavorFactor）：
 * sailMul 是天候种类的固有影响（暴风雨 0.5），favorFactor 是
 * 「这一天的风相对于航向是顺是逆」。少乘任何一个都会让预估偏离实际。
 */
export function daysToDestination(input: VoyageInput): number {
  const remainingNm = input.routeDistanceNm * (1 - input.progress)
  if (remainingNm <= 0) return 0

  const stanceMul = STANCES[input.stance].speedMul
  const weatherMul = WEATHER_INFO[input.weather.kind].sailMul * weatherFavorFactor(input.weather.kind)
  const nmPerDay = dailyDistanceNm(
    input.fleet,
    input.officers,
    // 现象与风乘在同一条链上：两者都是"每天能走多远"的乘数，不是两笔账
    input.windFavor * (input.phenomenonFactor ?? 1),
    stanceMul,
    weatherMul,
  )
  return nmPerDay > 0 ? Math.max(0, Math.ceil(remainingNm / nmPerDay)) : 0
}

/**
 * 按当前消耗速率，某项补给还能撑几天。
 *
 * 返回 Infinity 表示「不消耗」（没有船员时），调用方应显示为「∞」而不是 0——
 * 把「够用」显示成「0 天」会让玩家以为要断粮了。
 */
export function supplyDaysRemaining(amount: number, perDay: number): number {
  if (perDay <= 0) return Infinity
  if (amount <= 0) return 0
  return amount / perDay
}

/** 补给水位：ok=充裕 / warn=开始紧张 / critical=会出人命 */
export type SupplyLevel = 'ok' | 'warn' | 'critical'

/** 紧张线（天）：少于这么多天就黄字提醒 */
export const LOW_DAYS = 3
/** 士气告警线——与 store 里 lowMorale 的判定线一致 */
export const LOW_MORALE = 45

/**
 * 补给该显示成什么颜色。
 *
 * 三档各自的含义必须分清，否则预警就只是装饰：
 *   critical —— 已经断（amount=0），或按当前速率**撑不到目的港**
 *   warn     —— 还够走到，但余量已不到 3 天
 *   ok       —— 其余
 *
 * 「撑不到目的港」是最高优先级的判据：它不是「有点紧张」，
 * 而是「不改方针或不补给就一定会在海上断粮」——那意味着
 * 断粮当天士气开始崩，且每天 12% 概率死船员。
 *
 * @param needDays 到目的港所需天数；0 表示不在航行，不做抵达判定
 */
export function supplyLevel(amount: number, perDay: number, needDays: number): SupplyLevel {
  if (amount <= 0) return 'critical'
  const days = supplyDaysRemaining(amount, perDay)
  if (needDays > 0 && days < needDays) return 'critical'
  if (days <= LOW_DAYS) return 'warn'
  return 'ok'
}

/** 士气水位：低于 45 会连锁拖垮忠诚度，必须显眼 */
export function moraleLevel(morale: number): SupplyLevel {
  if (morale < LOW_MORALE) return 'critical'
  if (morale < 60) return 'warn'
  return 'ok'
}

/**
 * 天数的人类可读形式。
 *
 * `cap` 默认 30：**紧凑读数**（顶栏资源簇、aria-label）里"87 天"是噪音，
 * 30+ 就够表达"很充裕"。
 *
 * 但「很充裕」不等于「够走到那」。舰队面板要拿它跟推荐航线的「约 40 天」
 * 对照 —— 那时 30+ 会把 33 天和 66 天抹成同一句（2026-12-04 审计抓到的
 * "两行数值不同、提示一模一样"就是这个截断造成的）。所以舰队面板传
 * `Infinity`，显示真实天数，让两个数真的能读出差。
 */
export function formatSupplyDays(days: number, cap = 30): string {
  if (!Number.isFinite(days)) return '∞'
  if (days >= cap) return `${cap}+`
  if (days >= 10) return String(Math.round(days))
  return days.toFixed(1).replace(/\.0$/, '')
}
