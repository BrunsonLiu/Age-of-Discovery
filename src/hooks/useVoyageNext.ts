import { useEffect, useMemo, useState } from 'react'
import { useGameStore } from '@/store/useGameStore'
import { useMapStore } from '@/store/useMapStore'
import { nextMilestone, suggestPortFor, voyageMilestones } from '@/data/voyageMilestones'
import { ports } from '@/data/ports'
import { voyageDays, type RouteFacts } from '@/utils/voyage'
import { peekRouteFacts, requestRouteFacts } from '@/utils/routeFactsAsync'
import type { VoyageMilestone } from '@/data/voyageMilestones'

export interface VoyageNextInfo {
  target: VoyageMilestone | null
  /**
   * 下一步的目的港。
   *
   * `distanceNm` 是**实际航线弧长**（避陆后），与出航计划面板的「航程」同源；
   * `null` 表示航线几何还没就绪（海陆掩码未加载），此时**不显示里程**，
   * 而不是显示一个少报近一半的直线距离。
   */
  suggest: { id: number; nameCn: string; distanceNm: number | null } | null
  /** 按部就班走到目标港约需几天；与出航计划面板的「约 N 天可达」同源 */
  days: number | null
  doneCount: number
}

/**
 * 「下一步往哪开」的**唯一计算来源**。
 *
 * 【为什么要抽出来】这段账原本只活在 `VoyageNextCard` 里。把指引做成主屏
 * 常驻条之后，如果新条自己再算一遍，两处迟早分叉：一张写「约 14 天」、
 * 另一张写「约 20 天」，玩家不知道该按哪张备水。这里让两个 UI 共用同一个
 * hook，天数、港名、海里数只能有一个值。
 *
 * 【里程与天数为什么必须与出航计划同源】这是第 33 轮修掉的硬伤：
 * 常驻条原先用 haversine **大圆距离**报里程、用**当前方针**算天数，
 * 而船实际走的是避陆弧线、天数按「按部就班」算。实测 20 条里程碑航线
 * **全部**少报：塞维利亚→埃尔米纳主屏写「1956 海里 · 约 10 天」，
 * 出航计划写「航程 2917 海里 · 约 15 天可达」——差 49%、差 5 天。
 * 补给够不够又是按出航计划那个天数判的，于是主屏在骗玩家备货。
 *
 * 现在里程走 `routeFacts`（与 store.sailToWaypoint 同一个 A* 几何），
 * 天数走 `voyageDays`（与出航计划面板的 steady 一份总账同一个函数），
 * 军官（领航员 +15%）也一并算进去。
 *
 * 【为什么等「几何已就绪」】海陆掩码是异步加载的。掩码没到位时 A* 只能给
 * 一条直线，算出来的弧长少报近一半。所以掩码到位前不给数字——
 * 空着比给个错的强。
 */
/**
 * 航行中船位的量化步长（度）。
 *
 * 【为什么不能直接用每帧船位】这个 hook 被主屏常驻条、航路卡、甲板面板三个地方
 * 调用；航行中 `shipPosition` 每帧都变，`here` 每帧都是新数组 → `routeFacts`
 * 每帧重算一次。实测剖析版 6 秒里触发 **227 次几何重建、合计 3709ms**
 * （每次 ~17ms），主线程一半以上被这一条吃掉，航行帧率掉到 ~30fps。
 *
 * 船位先量化到 0.25°（≈15~25 海里）网格再进 `here`：
 *  · 船上每走一格才换一次 key（三个调用点同一帧读到同一个网格点 → 同一个请求键
 *    → 去重成一次）；
 *  · 里程误差 ≤ 半格对角线（约 10 海里，相对跨洋航程 <1%），而且显示本来就是
 *    「约 N 天」的预估；船位/进度本身（存档、结算、到达判定）完全不走这里，仍是精确值。
 *
 * 【量化还不够：A* 要挪出主线程（2026-12-17 第 20 轮）】
 * 量化把频率从 60Hz 降到 ~3Hz，但默认航速 3× 下每跨一格仍要在**主线程**上跑一次
 * 13~35ms 的 A*：6 秒 17 次、合计 225ms，最慢一帧 100ms；CPU 限速 4× 时单次
 * 86~136ms（5 条 114~158ms 长任务）。玩家感受就是「航行中每隔一下卡一下」。
 * 现在 `routeFacts` 交给 `utils/routeFactsAsync` → `routeWorker`（后台线程），
 * 主线程只收结果；口径仍是同一个 `routeFacts`，这里只改「在哪算」，不改「怎么算」。
 * 请求在途时继续显示上一条（同一目的港）的数，不让数字闪空。
 */
const SAIL_HERE_GRID_DEG = 0.25

function quantizeHere(lat: number, lng: number): string {
  return `${(Math.round(lat / SAIL_HERE_GRID_DEG) * SAIL_HERE_GRID_DEG).toFixed(4)},${(Math.round(lng / SAIL_HERE_GRID_DEG) * SAIL_HERE_GRID_DEG).toFixed(4)}`
}

export function useVoyageNext(): VoyageNextInfo {
  const discoveredPorts = useGameStore(s => s.discoveredPorts)
  const fleet = useGameStore(s => s.fleet)
  // 已识得的航路：拾到迪亚士的石十字之后，风暴带不再拖慢这一站
  const knownPassages = useGameStore(s => s.knownPassages)
  /*
   * 船位只在「航行中的量化网格」变化时才通知本 hook 重渲染。
   * 停泊时返回空串——不订阅逐帧船位，常驻条不会因为船在动每帧重渲染。
   */
  const hereKey = useGameStore(s => {
    if (!s.fleet.isSailing || !s.shipPosition) return ''
    const [lat, lng] = s.shipPosition
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return ''
    return quantizeHere(lat, lng)
  })
  const officers = useGameStore(s => s.officers)
  const weather = useGameStore(s => s.weather)
  const landDataReady = useMapStore(s => s.landDataReady)
  // 注意这里**不订阅方针**：天数固定按「按部就班」算（与出航计划面板同口径），
  // 方针要到每段起点才选，不该在这一层参与天数计算。

  const here = useMemo<[number, number] | null>(() => {
    if (hereKey) {
      const [lat, lng] = hereKey.split(',').map(Number)
      return [lat, lng]
    }
    const p = ports.find(p => p.id === fleet.currentPortId)
    return p ? [p.latitude, p.longitude] : null
  }, [hereKey, fleet.currentPortId])

  const target = useMemo(() => nextMilestone(discoveredPorts), [discoveredPorts])
  // 挑选目的港只按大圆距离排序（便宜，且同一批候选的绕行代价量级相近），
  // 显示用的真实航程在下面用航线弧长重算。
  const picked = useMemo(
    () => (target ? suggestPortFor(target, discoveredPorts, here) : null),
    [target, discoveredPorts, here],
  )
  const pickedPort = useMemo(
    () => (picked ? ports.find(x => x.id === picked.id) ?? null : null),
    [picked],
  )
  const to = useMemo<[number, number] | null>(
    () => (pickedPort ? [pickedPort.latitude, pickedPort.longitude] : null),
    [pickedPort],
  )

  /*
   * 请求键：起终点按 4 位小数（与 geomKey 同精度）+ 天数 + 已知航路。
   * 与 routeFacts 的输入一一对应 —— 键相同，数字必然相同。
   */
  const wantKey = useMemo(() => {
    if (!picked || !here || !to || !landDataReady) return ''
    return `${here[0].toFixed(4)},${here[1].toFixed(4)}->${to[0].toFixed(4)},${to[1].toFixed(4)}|${fleet.day}|${knownPassages.join('+')}`
  }, [picked, here, to, landDataReady, fleet.day, knownPassages])

  /**
   * 最近一次拿到的航线事实（按目的港 id 归属）。
   * 初始值从同步缓存里取：常驻条已算过这一对起终点时，航路卡/甲板面板
   * 首帧就拿到同一个对象，不会先空一帧。
   */
  const [routeState, setRouteState] = useState<{ portId: number; key: string; value: RouteFacts } | null>(() => {
    if (!wantKey || !picked || !here || !to) return null
    const hit = peekRouteFacts(here, to, fleet.day, knownPassages)
    return hit ? { portId: picked.id, key: wantKey, value: hit } : null
  })

  useEffect(() => {
    if (!wantKey || !picked || !here || !to) return
    const portId = picked.id
    let cancelled = false
    // 数字仍由 utils/voyage.routeFacts 算（Worker 里同一函数），这里只负责订阅结果
    requestRouteFacts(here, to, fleet.day, knownPassages)
      .then((value) => {
        if (cancelled) return
        setRouteState(prev => (prev && prev.key === wantKey ? prev : { portId, key: wantKey, value }))
      })
      .catch(() => {
        /* 拿不到就保持上一条（或空着）——与掩码未就绪同一条规则：宁可空着不给错的 */
      })
    return () => { cancelled = true }
  }, [wantKey, picked, here, to, fleet.day, knownPassages])

  /** 真实航线弧长 + 这条航线的风向（含季风：印度洋半年反向） */
  const route = useMemo<RouteFacts | null>(() => {
    if (!picked || !landDataReady || !here || !to) return null
    // 目的港换了就先用空值，别把上一个港的里程挂在新港名下面
    if (!routeState || routeState.portId !== picked.id) return null
    return routeState.value
  }, [picked, landDataReady, here, to, routeState])

  const suggest = useMemo(
    () => (picked ? { id: picked.id, nameCn: picked.nameCn, distanceNm: route ? route.distanceNm : null } : null),
    [picked, route],
  )

  const days = useMemo(() => {
    if (!route || route.distanceNm <= 0) return null
    return voyageDays({
      distanceNm: route.distanceNm,
      windFavor: route.windFavor,
      phenomenonFactor: route.phenomenonFactor,
      fleet,
      officers,
      weather,
    })
  }, [route, fleet, officers, weather])

  const doneCount = voyageMilestones.filter(m => m.atPorts.some(id => discoveredPorts.includes(id))).length

  return { target, suggest, days, doneCount }
}
