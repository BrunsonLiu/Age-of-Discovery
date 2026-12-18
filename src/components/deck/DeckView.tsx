import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { Footprints } from 'lucide-react'
import { useGameStore } from '@/store/useGameStore'
import { useMapStore } from '@/store/useMapStore'
import { STANCES, type StanceId } from '@/utils/segment'
import PanelCloseButton from '@/components/ui/PanelCloseButton'
import { cloudDriftRadPerSec, createCloudLayer } from './cloudBillboards'
import { skyAt } from '@/utils/skyClock'
import { useIsTouchPrimary } from '@/hooks/useIsMobile'
import { getPreset, getQuality, onQualityChange, setQuality } from '@/utils/quality'
import { decideQualityDowngrade, slowFrameShare, SLOW_SHARE } from '@/utils/adaptiveResolution'
import { createDeckShip, type DeckShip } from './shipModel'
import { DECK_WAVES, deckShipPose, deckWaveHeight } from './deckWaves'
import { findCoast, coastLayout, bearingWord, compassWord, wrapDeg, type CoastSighting } from './deckCoast'
import { createDeckHarbor, type DeckHarbor } from './harborModel'
import { harborCalm } from './deckHarbor'
import { createDeckCoast } from './coastModel'
import { deckEyeY, stepWalk, WALK_SPEED_M, type WalkPos } from './deckWalk'
import { CABIN_ENTER, CABIN_EXIT, cabinEyeY, stepInCabin } from './deckCabin'
import { SHIP_DRAFT_LIFT, SHIP_HALF_LENGTH, SHIP_SCALE } from './shipShape'
import { createMap3DPost, type Map3DPost } from '@/components/map3d/post'
import { createDeckRain, rainTiltFromWind } from './rainLayer'
import { BIRD_MAX, deckBirdFlock, deckBirdPose } from './deckBirds'
import { sailorCount } from './deckCrew'
import { bowWaveLength, bowWaveSpread, wakeStrength } from './deckWake'
import {
  approachLook, deckWeatherLook, lightningEnvelope, rainDropCount, type DeckWeatherLook,
} from './deckWeather'
import { calculateBearing } from '@/utils/navigation'
import { goods } from '@/data/goods'
import { WEATHER_INFO } from '@/utils/weather'
import { ports } from '@/data/ports'
import { useVoyageNext } from '@/hooks/useVoyageNext'

/**
 * 船上视角：贴着海面看自己的船（第三个空间）。
 *
 * 【为什么需要它】前两个空间都是"看地图"：2D 海图是俯视的纸，2.5D 是全球一块板。
 * 玩家从头到尾都站在地图外面，看不到"海有多高、船有多大"。这个视角把镜头
 * 降到水面上，船、浪、月亮同一个尺度——它是**换景别**，不是加弹窗。
 *
 * 【与 2.5D 海图的关系】同一个 three 版本、同一套后处理、同一套船模型，
 * 但**独立场景**：海图是"一块平板 + 贴图"，这里是"真海面 + 真船"。
 * 独立的好处是各自可以有自己的降级策略，坏处是资源要各管各的（见 cleanup）。
 *
 * 【这一版做到哪】深海：浪、月、星、船、灯火、辉光、随浪起伏、随航速流动。
 * 还没有：岸线/灯塔/港口建筑、雨雪、甲板行走。那些是后续几轮的事。
 */

/*
 * 【颜色一律写成 0xRRGGBB，不要用 setRGB 写裸数字】
 * three 的 `Color` 在 ColorManagement 开启时会把 hex 当 **sRGB** 转成线性工作空间；
 * 而 `setRGB(0.15, ...)` 是**直接当线性**写进去的 —— 同一个 0.15，前者显示约 0.15、
 * 后者显示约 0.42。第一版每帧 setRGB 写天空，结果"深夜"是灰蓝色（实测 rgb 104,129,150），
 * 整张图像阴天的下午。现在两端各给一个 hex，每帧按日相 lerp。
 */
const SKY_ZENITH_NIGHT = new THREE.Color(0x04080f)
/*
 * 【第 12 轮：白天两端各深一档】0x4478a6 / 0xb2cee2 在 1440×900 平视截图里
 * 是两段灰蓝（天顶 ~143,165,184，近地平线 ~180,200,215）：饱和度低到
 * 白云只剩十几级的亮度差（实测天空带亮度 std 16）。天顶往蓝里压、地平线
 * 那一端去掉一点灰（#a6c8e2），云与天的明暗/冷暖才分得开。夜里的两色不动。
 */
const SKY_ZENITH_DAY = new THREE.Color(0x3e74ab)
const SKY_HORIZON_NIGHT = new THREE.Color(0x112436)
const SKY_HORIZON_DAY = new THREE.Color(0xa6c8e2)
const SEA_DEEP_NIGHT = new THREE.Color(0x02060b)
const SEA_DEEP_DAY = new THREE.Color(0x0d2a3f)
const MOON_COLOR = new THREE.Color(0xdfe9ff)
/**
 * 太阳的直射光色（碎光与天空亮心共用）。
 * 暖白 0xfff2d8：偏到这个程度在海上正好（再黄一点白云会脏，再白一点
 * 与月光的 0xdfe9ff 分不出日夜）。
 */
const SUN_LIGHT = new THREE.Color(0xfff2d8)
/*
 * 黄昏的颜色：日出/日落时地平线偏橙、天顶偏紫。
 * 【为什么必须有】只有"夜蓝 ↔ 日蓝"两端时，`lit≈0.45` 的那一段是**灰的**
 * （两色线性插值的中点），读作"阴天"而不是黄昏 —— 傍晚截图就是这样。
 * 真实的黄昏是**第三种色**，不是两端的中点。
 */
const DUSK_HORIZON = new THREE.Color(0xc47a52)
/**
 * 云的"白"。
 *
 * 【为什么不是纯白】纯白 (1,1,1) 叠在有 ACES + 辉光的场景里会直接烧成一团
 * 发光的白斑（云的边缘与月亮的光晕糊在一起）。0xdfe6ea 略带天光的冷、亮度
 * 比天顶高一档 —— 这才是晴天的云。
 */
const CLOUD_WHITE = new THREE.Color(0xdfe6ea)
const DUSK_ZENITH = new THREE.Color(0x4e4a66)

/**
 * 甲板上被点开的物件面板。
 *
 * 【它为什么不是"又一个弹窗"】它是**贴着物件的回执**：点舱口看舱里有什么、
 * 点舵轮看往哪走。两个面板各自只有一组数，而且全部来自既有单一来源
 * （载重与货来自 `fleet`，下一站来自 `useVoyageNext`）—— 面板里不重新算账，
 * 否则甲板上写"约 12 天"、出航计划写"约 15 天"，玩家不知道该信哪个。
 */
function DeckSpotPanel({
  spot, fleet, weather, next, sighting, stance, onClose, onOpenChart,
}: {
  spot: 'hatch' | 'wheel' | 'crow' | 'chart'
  fleet: ReturnType<typeof useGameStore.getState>['fleet']
  weather: ReturnType<typeof useGameStore.getState>['weather']
  next: ReturnType<typeof useVoyageNext>
  /** 当前位置的最近陆地（`findCoast` 的结果，与 HUD 同一个来源） */
  sighting: CoastSighting | null
  /** 航段方针（`STANCES` 的唯一来源，与出航计划里选的是同一个字段） */
  stance: StanceId
  onClose: () => void
  /**
   * 「铺开海图」：退出甲板、回到 2D 海图、把海图对准船位。
   *
   * 【为什么船长室里不能直接开出航计划】出航计划要一个**目的地**，
   * 而目的地是在海图上点出来的（`planVoyage` 由 MapClickHandler 发起）。
   * 舱内既没有海图交互，也不该替玩家选一个目标。
   * 所以这张桌子的作用是把人送回能"定航路"的地方 —— 这一下点击本身就是回执。
   */
  onOpenChart: () => void
}) {
  const flagship = fleet.ships.find((s) => s.id === fleet.flagshipId) ?? fleet.ships[0]
  const capacity = flagship?.capacity ?? 0
  const used = fleet.cargo.reduce((sum, c) => sum + c.quantity, 0)
  const rows = [...fleet.cargo]
    .sort((a, b) => b.quantity - a.quantity)
    .slice(0, 5)
    .map((c) => ({ name: goods.find((g) => g.id === c.goodId)?.nameCn ?? `货 ${c.goodId}`, qty: c.quantity }))

  return (
    <div
      data-testid={`deck-spot-${spot}`}
      className="absolute bottom-24 left-1/2 w-[min(92vw,25rem)] -translate-x-1/2 rounded-lg border border-gold-600/40 bg-[#0a1420]/95 p-3 text-parchment-100 shadow-xl"
    >
      <div className="flex items-baseline justify-between">
        <div className="text-xs tracking-[0.3em] text-gold-400">
          {spot === 'hatch' ? '货舱口'
            : spot === 'wheel' ? '舵轮'
            : spot === 'crow' ? '桅顶瞭望台'
            : '海图桌'}
        </div>
        {/*
          * 【这是面板唯一的出口，触屏上必须够大】
          * 原来只有 `px-1.5 text-xs`，实测 **40×16** —— 12px 字加左右内边距，
          * 没有纵向内边距。手机上它是"关掉面板"的唯一按钮（方向键的空格子还会
          * 从上面吃掉点击，见下面 grid 里那四个 span），16px 高的可点区域
          * 远低于 32px 底线。min-h-8 + inline-flex 把它撑到 32，而不是靠 py 猜。
          */}
        <button
          type="button"
          onClick={onClose}
          className="inline-flex min-h-8 min-w-8 items-center justify-center rounded px-2 text-xs text-parchment-200/70 hover:text-parchment-100"
        >
          收起
        </button>
      </div>
      {spot === 'hatch' ? (
        <>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-lg leading-none">{used}</span>
            <span className="text-xs text-parchment-200/70">/ {capacity} 载重</span>
            <span className="ml-auto text-xs text-parchment-200/70">
              空 {Math.max(0, capacity - used)}
            </span>
          </div>
          <ul className="mt-2 space-y-0.5 text-xs">
            {rows.length ? (
              rows.map((r) => (
                <li key={r.name} className="flex justify-between border-b border-white/5 pb-0.5">
                  <span>{r.name}</span>
                  <span className="tabular-nums text-parchment-200/80">×{r.qty}</span>
                </li>
              ))
            ) : (
              <li className="text-parchment-200/60">舱里是空的 —— 只有压舱石与缆绳</li>
            )}
          </ul>
          <div className="mt-2 grid grid-cols-3 gap-2 text-center text-xs">
            {[['粮', fleet.food], ['水', fleet.water], ['士气', fleet.morale]].map(([k, v]) => (
              <div key={String(k)} className="rounded border border-white/10 py-1">
                <div className="text-parchment-200/60">{k}</div>
                <div className="tabular-nums">{Math.round(Number(v))}</div>
              </div>
            ))}
          </div>
        </>
      ) : spot === 'chart' ? (
        <>
          <div className="mt-1 text-sm">
            {next.suggest ? (
              <>
                图上画到 <span className="text-gold-300">{next.suggest.nameCn}</span>
                {next.suggest.distanceNm != null && (
                  <span className="ml-2 text-xs text-parchment-200/70">
                    {Math.round(next.suggest.distanceNm)} 海里
                  </span>
                )}
                {next.days != null && (
                  <span className="ml-2 text-xs text-parchment-200/70">约 {next.days} 天</span>
                )}
              </>
            ) : (
              <span className="text-parchment-200/70">图上还没有航线 —— 得先在海上挑一处目的地</span>
            )}
          </div>
          {/* 方针分两行：名字一行、取舍一行。挤成一行时后半句会被读成一串（实测截图里
              "按部就班 照常航行——不快不慢，什么都不额外发生" 连成一条，看不出哪里是名字哪里是说明）。 */}
          <div className="mt-2 text-xs">
            <div className="text-parchment-200/70">
              当前方针 <span className="text-gold-300">{STANCES[stance].name}</span>
            </div>
            <div className="mt-0.5 leading-snug text-parchment-200/60">{STANCES[stance].hint}</div>
          </div>
          <button
            type="button"
            onClick={onOpenChart}
            data-testid="deck-chart-open"
            className="mt-2.5 w-full rounded border border-gold-600/55 bg-gold-700/15 px-2.5 py-1.5 text-sm text-gold-100 transition hover:bg-gold-700/30"
          >
            铺开海图 · 定航路
          </button>
          <div className="mt-1.5 text-xs leading-snug text-parchment-200/60">
            桌上的图只画到你正要去的那一处。真正的航线、方针与补给，得在海图上点出来。
          </div>
        </>
      ) : spot === 'crow' ? (
        <>
          {/*
            * 瞭望台报的是**甲板上看不见的三样**：
            *   ① 最近陆地（方位 + 海里，与 HUD 同源）；
            *   ② 能见度（`WEATHER_INFO[kind].visibility` —— 它本来就在影响港口发现半径，
            *      只是从来没露到界面上）；
            *   ③ 风（`weather.windDir` 是"风吹去"的罗盘方位，所以写"往…去"）。
            * 这三样都不是新算的：全部来自既有单一来源，瞭望台只是换了个**站得高**的出口。
            */}
          <div className="mt-1 text-sm">
            {sighting ? (
              sighting.distNm < 0.5 ? (
                /* 停泊时"在左舷 0.0 海里"同样没有信息量（方位是合成的、距离是 0） */
                <>
                  最近的陆地就是脚下这座港 ——
                  <span className="text-gold-300"> {sighting.port.nameCn}</span>
                </>
              ) : (
                <>
                  最近的陆地在<span className="text-gold-300"> {bearingWord(sighting.relBearingDeg)}</span>
                  <span className="ml-1 text-parchment-200/70">
                    {sighting.distNm.toFixed(1)} 海里 · {sighting.port.nameCn}
                  </span>
                </>
              )
            ) : (
              <span className="text-parchment-200/70">四下皆是海 —— 视野里没有一片陆地</span>
            )}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
            <div className="rounded border border-white/10 px-2 py-1">
              <div className="text-parchment-200/60">能见度</div>
              <div className="tabular-nums">
                {WEATHER_INFO[weather.kind]?.label ?? '—'}
                <span className="ml-1 text-parchment-200/60">
                  {Math.round((WEATHER_INFO[weather.kind]?.visibility ?? 1) * 100)}%
                </span>
              </div>
            </div>
            <div className="rounded border border-white/10 px-2 py-1">
              <div className="text-parchment-200/60">风</div>
              <div className="tabular-nums">
                往{compassWord(weather.windDir)}去
                <span className="ml-1 text-parchment-200/60">{Math.round(weather.windSpeed)} 节</span>
              </div>
            </div>
          </div>
          <div className="mt-2 text-xs text-parchment-200/70">
            {next.suggest
              ? <>下一站 <span className="text-gold-300">{next.suggest.nameCn}</span>
                  {next.suggest.distanceNm != null && <> · {Math.round(next.suggest.distanceNm)} 海里</>}
                  {next.days != null && <> · 约 {next.days} 天</>}
                </>
              : '航路还没定 —— 回海图挑一处目的地'}
          </div>
          <div className="mt-1 text-xs leading-snug text-parchment-200/60">
            爬到这里，舷墙就挡不住视线了。能见度与风都不是新数：前者本来就决定你能在多远
            发现港口，后者决定这趟要走几天。
          </div>
        </>
      ) : (
        <>
          <div className="mt-1 text-sm">
            {next.suggest ? (
              <>
                下一站 <span className="text-gold-300">{next.suggest.nameCn}</span>
                {next.suggest.distanceNm != null && (
                  <span className="ml-2 text-xs text-parchment-200/70">
                    {Math.round(next.suggest.distanceNm)} 海里
                  </span>
                )}
                {next.days != null && (
                  <span className="ml-2 text-xs text-parchment-200/70">约 {next.days} 天</span>
                )}
              </>
            ) : (
              <span className="text-parchment-200/70">航路还没定 —— 回海图挑一处目的地</span>
            )}
          </div>
          <div className="mt-2 text-xs text-parchment-200/70">
            第 {fleet.day} 天 · {fleet.isSailing ? '航行中' : '系泊'}
            {fleet.currentPortId != null && (
              <> · {ports.find((p) => p.id === fleet.currentPortId)?.nameCn ?? ''}</>
            )}
          </div>
          <div className="mt-1 text-xs leading-snug text-parchment-200/60">
            舵轮只报读数：真正的航向在海图的「出航计划」里定，这里转不动它。
          </div>
        </>
      )}
    </div>
  )
}

/**
 * 船上视角的层级：压过底栏(40)/时间轴(50)/通知(60)的前一层，
 * 但**让位给通知与事件卡**——船上有海况，事件卡必须还能弹出来。
 */
const Z_DECK = 62

/**
 * 分段式 sRGB 编码（**船上视角的两个自定义着色器现在不用它**，留作参考）。
 *
 * 【为什么不再自己编码】第 66 轮查清了一条老账：船上视角接上后处理之后，画面
 * 先渲进**线性 HalfFloat** 的 RT，再由 `post.ts` 的合成 pass 统一做 srgbEncode。
 * 而天空/海面着色器当时**自己也编码了一遍** —— 双编码把 0.15 的线性值推到 0.68
 * （168/255），于是"海面永远是灰白的、天空永远发白"：这不是调参能救的，
 * 调 uSky 只能把双编码后的结果从 0.68 拉到 0.6。去掉自编码之后，uniform 里的
 * 线性颜色才等于最终显示色（正午海面实测从 135/155/168 落到 ~70/95/115）。
 *
 * 【为什么不用 three 的 colorspace_fragment】那个 chunk 在 ShaderMaterial 里
 * 生成的是纯 gamma 1/2.2，而画布是分段式 sRGB：暗部会差 7/255。
 */
const SRGB_ENCODE = /* glsl */ `
vec3 srgbEncode(vec3 c) {
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(hi, lo, vec3(lessThanEqual(c, vec3(0.0031308))));
}
`

export default function DeckView() {
  const hudRef = useRef<HTMLDivElement>(null)
  /*
   * 提示文案要按**输入方式**换，不是按屏幕宽度。
   *
   * 【为什么】这一屏在手机上给了右下角一个方向键盘（`md:hidden`），
   * 而底部那行提示一直写着「WASD 走动 ｜ 拖拽转头 ｜ F 回看船」——
   * 手机玩家会在屏幕上找 WASD 和 F。上一轮只修了这行字的**对比度**（2.85:1），
   * 没发现它指的是一套不存在的键。操舵挑战那边早就是这套写法（见 HelmModal），
   * 这里漏了。判定用 `pointer: coarse`，与操舵同一把尺子。
   */
  const isTouch = useIsTouchPrimary()
  const flashRef = useRef<HTMLDivElement>(null)
  /*
   * 甲板行走开关。
   *
   * 【为什么用 ref + 一个只读 state】effect 的依赖是 `[open]`：把 walking 放进
   * 依赖会让整个 3D 场景（船的几何、雨、岸线）在切换时重建一次 —— 那是几百毫秒
   * 的黑屏。ref 存"真正生效的开关"，state 只负责让按钮文案与 HUD 重渲染。
   */
  const walkingRef = useRef(false)
  const [walking, setWalking] = useState(false)
  /*
   * 是否在船长室里。ref 给帧循环读（每帧都要判），state 只驱动 UI ——
   * 与甲板行走同一套写法：state 进 effect 依赖会重建整个场景。
   */
  const inCabinRef = useRef(false)
  const [inCabin, setInCabin] = useState(false)
  /*
   * 甲板上被点开的物件（舱口 / 舵轮）。null = 没点开。
   * 用 React state 而不是 ref：它要驱动一个 DOM 面板，跟 3D 场景重建无关。
   */
  const [spot, setSpot] = useState<null | 'hatch' | 'wheel' | 'crow' | 'chart'>(null)
  /*
   * 海图桌上的那一下：合上甲板、回到海图、把海图对准船位。
   *
   * 【为什么不是"直接打开出航计划"】那个弹窗要一个目的地，而目的地是在海图上
   * 点出来的（planVoyage 由 MapClickHandler 发起）。舱里既没有海图交互，
   * 也不该替玩家挑一处港 —— 所以这张桌子负责把人送回"能定航路"的那张图上。
   * 三件事的顺序也有讲究：先退甲板再设 viewMode，否则会闪一下两张屏。
   */
  const openChart = () => {
    setSpot(null)
    setDeckView(false)
    const { setViewMode, setCenter } = useMapStore.getState()
    setViewMode('chart')
    const pos = useGameStore.getState().shipPosition
    if (pos) setCenter(pos)
  }
  /*
   * 「正在上甲板」——第一次进这个视角时，98 个着色器程序要在这一下编译完。
   * 实测（Intel UHD 630 / D3D11，真实核显）**主线程连续占用 1512ms**，
   * 期间画面完全冻住，退出再进只要 53ms（驱动有缓存）。
   * 这一屏不是装饰：它让那 1.5 秒变成"有标注的等待"而不是"画面卡死了"。
   */
  const [booting, setBooting] = useState(false)
  /*
   * 瞭望台面板要的"最近陆地"是在帧循环里每 8 帧算一次（与 HUD 同一次计算）。
   * 用 ref 存：面板打开的那一刻读到的就是**最新一次真实计算的结果**，
   * 不需要为了一个弹窗再跑一遍 haversine，也不会出现"HUD 与面板各算一遍"。
   */
  const sightingRef = useRef<CoastSighting | null>(null)
  /*
   * 帧循环里要读"下一站剩多少海里"，但 hook 不能在循环里调用 —— 每帧把最新的
   * `useVoyageNext()` 结果写进 ref。**里程仍然只有这一个来源**（不在这里另算
   * 大圆距离，否则海图上的线会和出航计划面板对不上）。
   */
  const nextRef = useRef<ReturnType<typeof useVoyageNext> | null>(null)
  /** 移动端方向键与键盘共用这一份状态（effect 里读、JSX 里写） */
  const keysRef = useRef({ f: false, b: false, l: false, r: false })
  const setWalk = (v: boolean) => {
    walkingRef.current = v
    setWalking(v)
    // 离开甲板行走时一并退出舱内，否则下次进来会"开在舱里"
    if (!v) {
      inCabinRef.current = false
      setInCabin(false)
    }
  }
  const open = useMapStore((s) => s.deckView)
  /*
   * 甲板物件面板要用的真实数据。全部走既有单一来源：
   *  · 载重/货/粮水士气 ← `fleet`（与交易面板同一个 store 字段）
   *  · 下一站港名/海里/天数 ← `useVoyageNext`（与出航计划、主屏指引同一个 hook）
   * 面板里**不允许自己再算一遍**里程或天数。
   */
  const fleet = useGameStore((s) => s.fleet)
  const weather = useGameStore((s) => s.weather)
  const stance = useGameStore((s) => s.stance)
  const next = useVoyageNext()
  nextRef.current = next
  const setDeckView = useMapStore((s) => s.setDeckView)
  const mountRef = useRef<HTMLDivElement>(null)

  // 快捷键：V 开/关，Esc 关
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.key === 'v' || e.key === 'V') {
        const { deckView, viewMode: vm } = useMapStore.getState()
        if (vm === 'harbor') return
        useMapStore.getState().setDeckView(!deckView)
      } else if (e.key === 'Escape' && useMapStore.getState().deckView) {
        useMapStore.getState().setDeckView(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (!open) return
    const mount = mountRef.current
    if (!mount) return

    const width = mount.clientWidth || window.innerWidth
    const height = mount.clientHeight || window.innerHeight

    /*
     * 阶段计时（与 Map3DView 的 `3d-boot:*` 同一套做法，前缀换成 `deck-boot:*`）。
     * 甲板冷进实测有一个 **1447ms 的连续长任务**，粗粒度打点说不出它花在哪几段，
     * 所以这里按"建完一坨就记一笔"切：mount → clouds → ship → coast → harbor
     * → compiled → firstframe → secondframe。读法同 `.workbuddy/probe-3d-programs.mjs`。
     *
     * `secondframe` 是 2026-12-10 加的：首帧的 1.2 秒到底是不是"每帧都这样"，
     * 只有拿第二帧来比才能回答（实测 21ms，就此结案，见 tick 里那段长注释）。
     */
    const mark = (name: string) => {
      try { performance.mark(`deck-boot:${name}`) } catch { /* 老环境没有 */ }
    }
    mark('mount')

    const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' })
    /*
     * 同 Map3DView：生产构建不查编译日志。甲板有 60 个 program，
     * 实测 getProgramInfoLog + getShaderInfoLog 合计约 400ms，全落在进场那一下。
     */
    renderer.debug.checkShaderErrors = import.meta.env.DEV
    /*
     * 着色器编译失败时，three 默认只在 console 打印**出错行附近**的源码，看不到
     * 前面的声明是否真的进了编译单元。这里把完整的 shader 源码与 info log 存到
     * window 上 —— 排查"明明声明了却说 undeclared"这类问题只能靠它。
     */
    renderer.debug.onShaderError = (gl, _program, vs, fs) => {
      const dump = (shader: WebGLShader | null) => shader
        ? { log: gl.getShaderInfoLog(shader) || '', source: gl.getShaderSource(shader) || '' }
        : { log: '', source: '' }
      const w = window as unknown as { __shaderError?: unknown[] }
      w.__shaderError = [...(w.__shaderError ?? []), { vs: dump(vs), fs: dump(fs) }]
    }
    /*
     * 分辨率上限由**画质档位**决定，不再写死 1.5：
     * 低档 0.85（核显：1440×900 → 1224×765，像素少 30%）、中 1.15、高 1.5。
     */
    let preset = getPreset()
    /*
     * 分辨率与自适应状态提到这里（而不是帧循环里）：`applyPreset` 定义在
     * post 创建处，早于帧循环 —— 放在后面会撞 TDZ（Cannot access before init）。
     */
    let basePR = Math.min(window.devicePixelRatio, preset.pixelCap)
    let prScale = 1
    renderer.setPixelRatio(basePR)
    renderer.setSize(width, height)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05
    renderer.outputColorSpace = THREE.SRGBColorSpace
    mount.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.05, 400)
    camera.position.set(-2.5, 1.75, -4.3)
    // 注视点略高于水线：让船占画面中下部，天空留白给月亮
    camera.lookAt(-0.25, 1.15, 1.4)

    /*
     * ---- 月亮方向 ----
     * 与 2.5D 海图共用 `skyAt` 的日相，但这里**不跟随**主光的摆动：
     * 海图是俯视，光摆动看得出影子换边；这里镜头贴着水面，月亮应该稳稳挂在那。
     */
    /*
     * 月亮必须**在画面里**：它偏低、偏右前方，于是海面上的反光带从月亮脚下
     * 一路铺到镜头前——那是"月夜海面"最有说服力的一笔。
     * 第一版把月亮放在左上方画面外，结果只剩船尾一团无主的白光（实测截图）。
     */
    const moonDir = new THREE.Vector3(0.34, 0.20, 0.92).normalize()
    /*
     * ---- 太阳方向 ----
     *
     * 【方位角与月亮相同、仰角压到 5°~15°】这是刻意的取舍：
     *   · 仰角照真实日相走（正午 70°）的话，太阳会**跑到画面外**（视野顶边
     *     只在海平线上方 18°），碎光也落到镜头背后 —— 玩家永远看不到它；
     *   · 压到 15° 以内，太阳永远挂在小镇右上方，海面那条碎光带从它脚下铺到
     *     镜头前。代价是"正午的太阳偏低"，但这个视角的观感比天文严谨重要。
     * 仰角仍随日相在 5°~15° 之间起伏，黄昏时它会压到屋脊上（那一幕很好看）。
     */
    const sunAz = new THREE.Vector3(0.34, 0, 0.92).normalize()
    const sunDir = new THREE.Vector3()

    // ---- 天空：一个内表面球，渐变 + 月亮盘与光晕（不要贴图）----
    const skyGeo = new THREE.SphereGeometry(180, 32, 20)
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uZenith: { value: SKY_ZENITH_NIGHT.clone() },
        uHorizon: { value: SKY_HORIZON_NIGHT.clone() },
        uMoonDir: { value: moonDir.clone() },
        uMoonColor: { value: MOON_COLOR.clone() },
        uSunDir: { value: sunDir.clone() },
        uSunColor: { value: SUN_LIGHT.clone() },
        uSunK: { value: 1 },
        // 月亮亮度：白天该淡到只剩一个白盘，夜里才是光源（见 fragment）
        uMoonK: { value: 1 },
        uDusk: { value: 0 },
        uDuskColor: { value: DUSK_HORIZON.clone() },
        uFogK: { value: 0 },
        uDark: { value: 1 },
        uFogColor: { value: new THREE.Color(0xb4bdc2) },
        /*
         * 云：白天是云的强度，夜里压到很低（月光下只有一层淡淡的影）。
         * `uCloudDrift` 让云极慢地横向漂（0.004/秒，一分钟挪 0.24 个单位 ——
         * 屏幕上大约每 10 秒挪一个像素，看得出"天在动"但不会像快进）。
         */
        uCloud: { value: 0.6 },
        uCloudDrift: { value: new THREE.Vector2(0, 0) },
        uCloudColor: { value: new THREE.Color(0xdfe6ea) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uMoonDir;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uSunK;
        uniform vec3 uMoonColor;
        uniform float uMoonK;
        uniform float uDusk;
        uniform vec3 uDuskColor;
        uniform float uFogK;
        uniform float uDark;
        uniform vec3 uFogColor;
        uniform float uCloud;
        uniform vec2 uCloudDrift;
        uniform vec3 uCloudColor;
        varying vec3 vDir;
        ${SRGB_ENCODE}
        float hash21(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
            u.y);
        }
        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, -1.0, 1.0);
          // 地平线附近偏亮、天顶偏暗；下半个球压到海色，避免出现"天在下"
          /*
           * 【第 12 轮：指数 0.55 → 0.50】平视时画面上沿只到仰角 ~14°（h≈0.24），
           * 0.55 的幂在那里只混进 44% 的天顶色 —— 上面那截还是浅色。
           * 0.50 让天顶蓝压下来一点（注意方向：指数越小、pow 越大、越多 zenith）。
           */
          vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.50));
          col = mix(col, uHorizon * 0.55, smoothstep(0.0, -0.35, h));
          /*
           * ---- 云 ----
           *
           * 【为什么天空必须有东西】实测这一块的亮度标准差只有 15，而它占了
           * 画面上方五分之一 —— 一整片渐变蓝加一个白盘，是"低模"最直接的观感来源。
           *
           * 【投影方式】d.xz / max(d.y, 0.22) 是把半球方向投到一张水平面上：
           * 越靠地平线拉得越开。直接拿 d.xz 取噪声的话，云在头顶会聚成一团、
           * 在地平线挤成一条线（球面的固有畸变）。下限 0.22 而不是 0.05：
           * 太接近地平线时噪声频率会爆掉（那里已被下面的 smoothstep 淡出，
           * 但先夹住更稳）。
           *
           * 【两层不同频率】单层噪声的云团大小一样、边缘一样碎 —— 读作"污渍"。
           * 低频给大块、高频给边缘的细节，两层权重 0.58/0.42。
           */
          /*
           * 【投影必须避免"除以 d.y"】第一版用 d.xz / max(d.y, 0.22)（标准平面投影）：
           * 屏幕横向对应的是 d.x 的变化、纵向对应 d.y，除以 d.y 之后横向梯度被放大
           * 好几倍，云被拉成一**条条竖直的幕布**（像极光，实测截图）。
           * 直接拿 d.xz 取噪声就没有这个畸变：半球压扁成盘，天顶小、地平线大，
           * 而真实的云在地平线附近本来就被横向拉长。
           */
          /*
           * 【必须用方位角 + 仰角，不能用 d.xz】这是第三次改投影：
           * ① d.xz / d.y —— 横向梯度被放大，云拉成**竖幕**；
           * ② d.xz 直接取 —— 天顶与地平线的比例失衡，屏幕上是一块块模糊的雾；
           * ③ 方位角 az、仰角 el —— 屏幕横向就是 az、纵向就是 el，**各向同性**，
           *    云团才是圆的。az 的接缝在 ±π（船尾方向），视野只有 ±45°，看不到。
           */
          float az = atan(d.z, d.x);
          float el = asin(clamp(d.y, -1.0, 1.0));
          /*
           * az 与 el 用**同一个系数**：两者都是弧度，等角度采样在球面上才各向同性。
           * 上一版 el 用 12（az 的 2 倍）→ 纵向被压缩一半，云全是**扁的横条**。
           */
          /*
           * 【6.2 → 9.5】6.2 时一团云横跨 500~700px（视野 70° 里 15°以上），
           * 而屏幕上它同时是**模糊的**（cn 的空间梯度只有 0.15/单位）——
           * 大 + 边缘软 = 一片雾。抬到 9.5 之后云团 12~20°、梯度也大了一倍半，
           * 才能在同一块天上读出"几团云"而不是"一层白气"。
           */
          vec2 cp = vec2(az * 9.5, el * 9.5) + uCloudDrift;
          /*
           * 频率：cp 是"半球压扁"后的坐标（天顶 ≈ 0、地平线 ≈ 3 个单位），
           * 乘 2.6 大约是 8 个云团横跨整个天、乘 6.4 给团内的细节。
           * 1.35 时只有三四个巨大的渐变斑（屏幕上就是一坨浅色，读不出是云）。
           */
          /*
           * 【第 114 轮：三层 fbm + 云内明暗】之前是两层加权 + 一个 smoothstep：
           * 形状是**圆斑**、颜色是一块均匀浅色 —— 屏幕上读作"镜头上糊了几团白"
           * （1440×900 截图实测，云占画面上方四成）。三处改动都只加常量、不加采样：
           * ① 第三层高频（5.7×）把边缘打毛，云不再是一个个圆；
           * ② 厚度 → 亮度：厚处提亮、薄处压向阴影，一坨平色变成有受光面与背光面的堆；
           * ③ 云底：仰角越低看到的越是云的底面，压暗一档。
           */
          /*
           * 【domain warp】三层叠加出来的是"噪声的等值线"：形状是舌状/环状，
           * 因为它严格沿着 0.62 那条等高线走，屏幕上读作"抹上去的白漆"（截图实测）。
           * 真实云的边界是被**另一个尺度的气流**揉过的，所以先用一层低频噪声
           * 把采样坐标推歪（0.55 个单位；1.6 那版把云揉成了丝带状，实测）
           * "卷进来/鼓出去"的团块感 —— 这是唯一一次额外采样，值得。
           */
          vec2 wq = vec2(vnoise(cp * 0.75 + 3.1), vnoise(cp * 0.75 + 19.7)) - 0.5;
          vec2 cq = cp + wq * 0.55;
          /*
           * 第三层 0.18 → 0.14：0.18 时等值线上挂着一堆**细触须**（放大截图里
           * 云像泼出来的颜料），因为高频层的幅度刚好够把轮廓撕成一缕一缕。
           * 压到 0.14 之后边缘是"鼓包"，不是"触须"。
           */
          float cn = 0.50 * vnoise(cq)
                   + 0.36 * vnoise(cq * 2.35 + 17.0)
                   + 0.14 * vnoise(cq * 5.70 + 41.0);
          /*
           * 覆盖率 0.45~0.66。两层噪声的加权和集中在 0.5 附近（std 约 0.2），
           * 阈值给到 0.52~0.80 时只遮住约 15% 的天、再乘 0.33 的强度，
           * 屏幕上几乎看不见（实测：只剩几块比天稍亮的色斑）。
           */
          /*
           * 阈值 0.594~0.602（窗口只 0.008）。
           *
           * 【为什么窗口这么窄】云的形状是噪声的**等值线**，边缘在屏幕上的宽度
           * = 窗口 / cn 的空间梯度。原来 0.55~0.67（0.12 宽）时，cn 每单位只变
           * 0.15、cp 每单位约 150px —— 边缘跨 **80px**，整片天读作"一层白气"
           * （放大截图实测：云与天之间没有任何可见的边界）。0.025 时还有 25px；
           * 收到 0.008 之后边缘 ≈ 8px，才是积云的轮廓。
           */
          /*
           * ---- 两层轮廓：外圈薄雾 + 内核实心 ----
           *
           * 【为什么单层轮廓读作"剪纸"】一个阈值只给出**一条**等高线：云就是一块
           * 边缘干净的白片，和纸剪的没区别。真实的积云边缘是一段**渐稀的雾**
           * （水汽密度从核心往外降），外圈半透、内核实。
           * 这里用同一个 cn 取两个阈值：宽窗（0.560~0.600）当稀薄外圈、
           * 窄窗（0.600~0.616）当实心核。零额外采样，云立刻有"体积边界"。
           */
          /*
           * 【窗口宽度决定"模糊"还是"云"】0.560~0.600（宽 0.04）时，cn 的空间
           * 梯度约 0.15/单位、cp 每单位约 150px —— 外圈过渡跨 **40 像素**，
           * 整片天读作"JPEG 糊掉的白斑"（放大实测）。收到 0.012 之后约 12px，
           * 外圈才是"边缘在散开的雾"，而不是一层虚焦。
           */
          float coverWide = smoothstep(0.588, 0.600, cn);
          float coverCore = smoothstep(0.600, 0.608, cn);
          /* 贴着地平线的一圈不画云（那里是雾/大气），天顶也留一点空 */
          /*
           * 低空起云、高空留白：0.35/0.86 → 0.55/0.50~0.95。
           * 上一版云大片堆在天顶（h > 0.6），屏幕上半部被糊住、地平线附近反而空 ——
           * 真实的积云是**低空一层**，抬头看天顶是清的。
           */
          {
            float hm = smoothstep(0.02, 0.18, h) * (1.0 - 0.55 * smoothstep(0.50, 0.95, h));
            coverWide *= hm;
            coverCore *= hm;
          }
          /* 云边：厚度中段的一条亮边（云心厚、云边薄而透光） */
          /*
           * 只做"实心的云"，不加亮边：上一版那条 cloudEdge 在屏幕上是一圈
           * 比云心更亮的描边，读作"发光的贴纸"（云的亮边该由体积厚度给出，
           * 不是画一条线）。
           */
          /*
           * 云体色：厚处（cn 大）向白提、薄处压到 0.74 —— 一层明暗就够把
           * "白斑"读成"一团有体积的东西"。再乘一条按仰角的云底阴影。
           */
          /*
           * 亮度区间 0.86~1.16（原来 0.74~1.08）。
           * 【为什么这是"云像雾"的真正原因】分区实测：云团区亮度 174、旁边纯天 169
           * —— 只差 5 级。真实积云比蓝天亮 40~70 级（白云的漫反射远高于瑞利散射的
           * 天光）。0.74 的暗部甚至比天还暗，于是"云"读成一块**灰气**。
           */
          /*
           * 亮度区间按**阈值之后的区间**给（0.596~0.73）：原来的 smoothstep(0.50,0.78)
           * 横跨整个 cn 值域，而云里 cn 只在 0.60~0.70 之间变 —— 实际只用到
           * mix 的 1/3，云心与云边差 8%，仍然是一块平白。按真实区间铺开之后，
           * 厚的地方能到 1.24、薄的边缘落到 0.80，云才开始"有受光面"。
           */
          /*
           * 亮度区间 0.596~0.690（不是 0.730）：cn 在云里很少超过 0.70，
           * 上限给 0.730 时整个云体只用上混色的 60%，云心与云边只差一档。
           */
          /*
           * 【不能再往上顶了】mix 到 1.26 时，uCloudColor 本身已接近白（0.90 的白度），
           * 乘完直接**削顶**：云面全是 1.0，内部那层絮状噪声（±14%）被裁掉 ——
           * 放大实测是一片纯白的硬边纸片。上限压到 1.04，留出 30% 的余量，
           * 絮状明暗才落在可见区间里。
           */
          vec3 cloudCol = uCloudColor * mix(0.70, 1.04, smoothstep(0.596, 0.690, cn));
          /*
           * 云面的絮状明暗：一层高频噪声（+14%）把"一块平白"变成"有棉絮的团"。
           * 只靠 cn 的坡度时，云内 cn 变化很小 —— 云心到云边几乎同色，
           * 一块 400px 的白斑没有任何内部结构（放大截图就是这个观感）。
           */
          // ±12% → ±22%：削顶之后这点幅度在屏幕上不足 4 级，云面读作一块平白
          cloudCol *= 0.88 + 0.24 * vnoise(cq * 7.3 + 61.0);
          cloudCol *= mix(0.80, 1.0, smoothstep(0.02, 0.30, h));
          /* 外圈半透（0.45）+ 内核实心：两层叠出"边缘在散开"的体积感 */
          col = mix(col, cloudCol * 0.92, coverWide * uCloud * 0.38);
          col = mix(col, cloudCol, coverCore * uCloud * 0.98);
          float m = max(dot(d, uMoonDir), 0.0);
          // 月亮：盘（~1.2°）+ 两圈光晕。加起来比贴图省一次采样
          // 盘：smoothstep 的下限决定直径。0.9994 对应 4°（屏幕上 60~80px，像太阳），
          // 0.9999 对应 1.6°（约 26px）——那才是一轮月亮
          /*
           * 地平线暖带：黄昏时只有贴着海平线的一条是橙的，天顶仍然冷。
           * 【为什么要单独一条带】只把 horizon 色往橙里混 25% 时，整片天是"灰紫"，
           * 看不出日落（实测截图）；真实黄昏的暖是**集中在低空**的，
           * 用 smoothstep 按仰角压成一条带，强度可以给足而不脏。
           */
          float band = smoothstep(0.30, 0.0, h);
          col = mix(col, uDuskColor, uDusk * 0.55 * band);
          /*
           * 白天的地板值 0.03（原 0.10）：正午蓝天上一个淡白圆盘，读作
           * "镜头上的脏点"而不是月亮（截图实测）。夜里 0.03+2.10 不影响。
           */
          /*
           * 白天的地板值 0.03 → 0：太阳方向与月亮方向只差十几度，白天在太阳下面
           * 紧挨着一个淡淡的**小圆盘**（实测截图里像镜头上的脏点）。月亮在白昼
           * 本来就该完全看不见，地板值删掉。
           */
          col += uMoonColor * smoothstep(0.99988, 0.99994, m) * (2.18 * uMoonK);
          /*
           * 月亮的两圈光晕。指数越大半径越小：
           * 240/26 时外圈直径约 300px，夜里读成"月亮周围一大块灰白"（截图实测）；
           * 收到 300/70 之后外圈剩约 120px，剩下的柔光交给后处理的辉光去补 ——
           * 光晕画在天空里是**死的**（不随亮度变化），交给 bloom 才自然。
           */
          col += uMoonColor * pow(m, 300.0) * 0.16 * uMoonK;
          col += uMoonColor * pow(m, 70.0) * 0.030 * uMoonK;
          /*
           * ---- 太阳：盘 + 前向散射的亮区 ----
           *
           * 【为什么这一条比加云、加雾、调渐变都重要】在这之前，这个视角的天空
           * **没有光源**：只有一条从上到下的渐变，云是浮在上面的白块。真实的天空
           * 有一处明显的亮心（太阳周围的前向散射），整片天是**绕着它**亮的；
           * 海面上的碎光也是从那一处铺过来的。
           *
           * 三层，全部只靠一个 dot：
           *   ① 盘：smoothstep(0.9995, 0.9998)（约 1.5°），加满到过曝的白；
           *   ② 内晕 pow(24)：太阳附近 30° 内整片提亮 —— 这是"天绕着一处亮"；
           *   ③ 外晕 pow(4)：整半个天空的柔和暖调，让渐变有方向。
           * 强度乘 uSunK（夜里为 0），所以月亮那一套完全不受影响。
           */
          float sunDot = max(dot(d, uSunDir), 0.0);
          /*
           * 内晕 0.55 → 0.16、外晕 0.13 → 0.05：第一版把半个天顶糊成一片白
           * （截图里太阳成了"一团雾"）。太阳的亮区应该集中在 15° 以内，
           * 外面靠天空本身的渐变就够了。
           *
           * 【第 12 轮：太阳盘从"一枚白硬币"改成一团有光晕的光球】
           * 实测正午截图：盘是 smoothstep(0.99950, 0.99988)—— 盘沿到 0.9° 才
           * 开始衰减、0.9°→1.8° 就掉到 0，再乘 2.20 直接削顶成纯白圆片，
           * 而周围的内晕（pow 60 × 0.30）只比天亮了十几级 —— 屏幕上就是一枚
           * 边缘锋利的白币。真实太阳的盘沿是软的（大气散射把 0.5° 的盘抹成
           * 一两度的光球），紧贴盘沿还有一圈亮得多的日冕。
           * 改两处（只加一条 pow，仍是一个 dot）：
           *   ① 盘沿窗口放宽一倍（0.99940→0.99985，约 1.0°→2.0° 渐隐），峰值 2.20→1.95；
           *   ② 新增一条**窄日冕** pow(sunDot, 220) × 0.55（半亮半径约 4.5°），
           *      把盘沿那圈光接住；同时内晕 0.30→0.24、外晕 0.16→0.13 收窄一点
           *      （否则日晕半径 10° 内全是 236 的削顶白，挨着它的云反被衬成灰影）。
           */
          col += uSunColor * smoothstep(0.99940, 0.99985, sunDot) * 1.95 * uSunK;
          col += uSunColor * pow(sunDot, 220.0) * 0.55 * uSunK;
          col += uSunColor * pow(sunDot, 60.0) * 0.24 * uSunK;
          col += uSunColor * pow(sunDot, 12.0) * 0.13 * uSunK;
          // 黄昏整体压暗：日落时天比白天暗，不压的话"黄昏"会亮成一盏粉灯
          col *= 1.0 - 0.30 * uDusk;
          /*
           * 雾：越低空越被灰白吃掉（天空整体变白是"浓雾"最直接的信号）。
           * 用仰角调制而不是整体混，否则天顶也会白成一块布。
           */
          col = mix(col, uFogColor, uFogK * (0.35 + 0.55 * smoothstep(0.45, 0.0, h)));
          col *= uDark;
          gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
        }
      `,
    })
    const sky = new THREE.Mesh(skyGeo, skyMat)
    // 命名：取色/遮挡巡检要按名字开关某一层做 A/B（与海图的 'map3d-sea' 同一约定）
    sky.name = 'deck-sky'
    sky.frustumCulled = false
    scene.add(sky)

    /*
     * ---- 云：贴图 billboard（不是噪声等值线）----
     * 见 `cloudBillboards.ts` 的注释：噪声云调了四轮，永远是"一缕一缕的等值线"，
     * 而云占画面 25%。改成 16 片朝向球心的四边形，形状写在贴图里，
     * 代价 1 次 draw call + 一张 256² 的程序生成贴图。
     */
    const clouds = createCloudLayer()
    scene.add(clouds.group)
    mark('clouds')

    // ---- 星：固定屏幕尺寸的小点，只在上半球 ----
    const starCount = 420
    const starPos = new Float32Array(starCount * 3)
    for (let i = 0; i < starCount; i++) {
      // 均匀分布在上半球：cos 采样避免堆在极点
      const u = Math.random()
      const phi = Math.acos(0.06 + u * 0.94)
      const theta = Math.random() * Math.PI * 2
      const r = 170
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta)
      starPos[i * 3 + 1] = r * Math.cos(phi)
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta)
    }
    const starGeo = new THREE.BufferGeometry()
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3))
    const starMat = new THREE.PointsMaterial({
      color: 0xd9e4ff,
      size: 1.4,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    })
    const stars = new THREE.Points(starGeo, starMat)
    stars.frustumCulled = false
    scene.add(stars)

    // ---- 海面：Gerstner 顶点位移 + 月光镜面 + 距离淡出 ----
    // 与 deckWaves 共用同一组参数（船的姿态也从那里算，不允许两套）
    const seaGeo = new THREE.PlaneGeometry(140, 140, 200, 200)
    seaGeo.rotateX(-Math.PI / 2)
    const seaUniforms = {
      uTime: { value: 0 },
      uFlow: { value: 0 },
      uMoonDir: { value: moonDir.clone() },
      uDeep: { value: SEA_DEEP_NIGHT.clone() },
      uSky: { value: SKY_HORIZON_NIGHT.clone().multiplyScalar(0.9) },
      uMoon: { value: MOON_COLOR.clone() },
      uMoonK: { value: 1 },
      uSunDir: { value: sunDir.clone() },
      uSunColor: { value: SUN_LIGHT.clone() },
      uSunK: { value: 1 },
      uWaveScale: { value: 1 },
      uFogNear: { value: 28 },
      uFogFar: { value: 62 },
      uFogK: { value: 0 },
      uFogColor: { value: new THREE.Color(0xb4bdc2) },
      uDark: { value: 1 },
      uFoam: { value: 0.16 },
      uFoamLight: { value: 1 },
      /*
       * 开尔文波的三个人参：船首 z、船尾 z、强度。前两个是**世界坐标**（船在原点、
       * 船首朝 +z、半长 1.8 → 船首 0.83、船尾 −0.83），第三个由航迹强度给。
       */
      uBowZ: { value: 0.83 },
      uSternZ: { value: -0.83 },
      uWakeK: { value: 0 },
      /*
       * 岸线（世界坐标）：海面要用它画**近岸浅水**与**岸边浪花**。
       * 只在有岸时有效（uShoreK = 1）；远洋时 0，海面保持原样。
       */
      uShoreZ: { value: -1 },
      uShoreHalfW: { value: 0 },
      uShoreK: { value: 0 },
      uAmp: { value: DECK_WAVES.map((w) => w.amp) },
      uLen: { value: DECK_WAVES.map((w) => w.len) },
      uSteep: { value: DECK_WAVES.map((w) => w.steep) },
      uDir: { value: DECK_WAVES.map((w) => new THREE.Vector2(w.dir[0], w.dir[1]).normalize()) },
    }
    const seaMat = new THREE.ShaderMaterial({
      uniforms: seaUniforms,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uFlow;
        uniform vec2 uDir[4];
        uniform float uAmp[4];
        uniform float uLen[4];
        uniform float uSteep[4];
        uniform float uWaveScale;
        varying vec3 vWorld;
        varying vec3 vNormal;
        varying float vCrest;
        void main() {
          vec3 p = position;
          vec3 nrm = vec3(0.0, 1.0, 0.0);
          for (int i = 0; i < 4; i++) {
            vec2 d = normalize(uDir[i]);
            float k = 6.2831853 / uLen[i];
            float c = sqrt(9.8 / k);
            float f = k * dot(d, p.xz) - c * uTime - uFlow * uTime;
            p.y += uAmp[i] * uWaveScale * sin(f);
            // 解析法线：与 deckWaves.deckWaveNormal 逐项对应（含 ampScale）
            nrm.x -= d.x * k * uAmp[i] * uWaveScale * cos(f);
            nrm.z -= d.y * k * uAmp[i] * uWaveScale * cos(f);
            nrm.y -= uSteep[i] * k * uAmp[i] * uWaveScale * sin(f);
          }
          vNormal = normalize(nrm);
          /*
           * 浪高（相对静水面，世界单位）传给片元：白沫只应该长在浪尖上。
           * 用**位移后的 y** 而不是法线：法线在缓坡上也很"平"，判不出浪尖。
           */
          vCrest = p.y;
          vec4 world = modelMatrix * vec4(p, 1.0);
          vWorld = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uMoonDir;
        /*
         * 值噪声（哈希 + 双线性 + smoothstep 插值）。只给"月光的碎光"用。
         * 为什么不用纹理：海面没有 uv（位置在顶点里算），而且 0.3 单位级的噪声
         * 用 4 个 sin 就够，省一张贴图的带宽与采样。
         */
        float hash21(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
            u.y);
        }
        uniform vec3 uDeep;
        uniform vec3 uSky;
        uniform vec3 uMoon;
        uniform float uMoonK;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uSunK;
        uniform float uFogNear;
        uniform float uFogFar;
        uniform float uFogK;
        uniform vec3 uFogColor;
        uniform float uDark;
        uniform float uFoam;
        uniform float uFoamLight;
        uniform float uTime;
        uniform float uBowZ;
        uniform float uSternZ;
        uniform float uWakeK;
        uniform float uShoreZ;
        uniform float uShoreHalfW;
        uniform float uShoreK;
        varying vec3 vWorld;
        varying vec3 vNormal;
        varying float vCrest;
        ${SRGB_ENCODE}
        /*
         * 开尔文波 + 船尾尾迹的强度场（与 deckWake.kelvinStrength 同一套公式）。
         * 船首朝 +z、船在世界原点；船首之后是 z < uBowZ。
         * 两条 V 脊的判据是 |x|/d ≈ tan(19.47°) —— 这是开尔文波的理论半角，
         * 不是随手挑的斜率。
         */
        float wakeField(vec2 p) {
          float d = uBowZ - p.y;
          if (d <= 0.9 || uWakeK <= 0.01) return 0.0;
          float r = abs(p.x) / d;
          // 波脊（V 的两条边）：宽度 0.035 + 0.003d，收窄之后才像"脊"而不是"带"
          float w = 0.045 + 0.0035 * d;
          float ridge = exp(-pow((r - 0.354) / w, 2.0));
          float decay = exp(-d * 0.095);
          /*
           * V 形**内部**的横向波列：真实开尔文波不是两条线，而是两线之间一片
           * 有横向波纹的扰动区（波长几米、峰线大致平行于两条边）。
           * 用 d 与 |x| 的组合做一组斜向条纹，强度只有波脊的 1/4 —— 它给的是
           * "水被搅过"的质地，不是另一条亮线。
           */
          float inside = step(r, 0.354) * decay;
          float ripples = 0.5 + 0.5 * sin((d * 5.2 - abs(p.x) * 2.4) * 6.2831);
          float stern = p.y < uSternZ
            ? exp(-pow(abs(p.x) / (0.45 + 0.02 * (uSternZ - p.y)), 2.0)) * exp(-(uSternZ - p.y) * 0.03)
            : 0.0;
          return clamp((ridge * decay * 0.95 + inside * ripples * 0.22 + stern * 0.8) * uWakeK, 0.0, 1.0);
        }
        void main() {
          vec3 n = normalize(vNormal);
          /*
           * ---- 毛细波：只改法线，不改几何 ----
           *
           * 【为什么必须有】港内把 uWaveScale 压到 0.34 之后，实测「海面-左」那一块
           * 的亮度标准差只有 **1.87**（同一张图里港口带是 35）—— 画面近一半面积是
           * 一块纯色塑料板。防波堤挡得住涌浪，挡不住风在堤内吹起的**细波**：
           * 波长 0.2~0.6 单位（4~11 米），比顶点间距（0.7 单位）还小，做不出位移，
           * 但**法线**可以逐像素算出来。
           * 幅度 0.12/0.05：低于 0.06 在掠射角下看不出来，高于 0.3 是一格格的砂纸。
           */
          {
            vec2 rq = vWorld.xz;
            float r1 = vnoise(rq * 4.1 + vec2(uTime * 0.09, -uTime * 0.07));
            float r2 = vnoise(rq * 7.3 - vec2(uTime * 0.05, uTime * 0.11));
            n.x += (r1 - 0.5) * 0.12 + (r2 - 0.5) * 0.05;
            n.z += (r2 - 0.5) * 0.12 + (r1 - 0.5) * 0.05;
            n = normalize(n);
          }
          vec3 v = normalize(cameraPosition - vWorld);
          // 菲涅尔：正视是深水，掠视反天光
          /*
           * 菲涅尔上限 0.82：相机贴着水面，**几乎整片海都是掠射角**，
           * 上限给 1.0 时每一处都混成天光色，海面读作"浅灰的地板"（正午截图）。
           * 留 18% 的深色底，近处才有水色、远处才反天光。
           */
          float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
          /*
           * 【上限 0.70 而不是 0.82】这是"海为什么白得像天"的直接原因：
           * 相机贴着水面，20 米以外的海面几乎全是掠射角，菲涅尔接近 1，
           * 混进去的 82% 都是天光色；而天光色本身又亮，于是海面 = 天空
           * （实测正午 205/221/233 vs 天空 200/217/231，肉眼就是"一片白"）。
           * 真实的海即使在掠射角下也比天空暗一档、且更蓝（水体本身的吸收）。
           * 上限压到 0.70，配合 uSky 的压暗（见 JS 侧），才有水的分量。
           */
          vec3 col = mix(uDeep, uSky, clamp(fres * 1.05, 0.0, 0.55));
          // 月光镜面（Blinn-Phong 的高光半径收得很紧，海面才不会整片发白）
          /*
           * ---- 高光用的高频法线 ----
           * 网格 200×200 铺 140 单位，近处一格约 0.7 单位；月光高光半径收窄之后，
           * 每一格会被整块点亮，月光道读成"锯齿状的白折线"（实测截图）。这里在
           * **只影响镜面项**的法线上叠两组不成比例的正弦，把高光打碎成鳞片状碎光。
           * 注意：它只进高光，不动顶点位移，所以船不会浮在浪外，也不会变成布纹。
           */
          vec3 nn = n;
          /*
           * 【为什么从"两个正弦相加"改成"两个乘积"】
           * 相加的两个正弦在屏幕上是一条条**互相平行又能干涉的条纹**（波长约 1 单位
           * = 20 米），高光被它们切成一段段的波浪带 —— 实测夜航截图里月光道是一条
           * 边缘起伏的白绸带，读作"贴在水面上的一块布"。
           * 取**乘积**再叠三个互不成比例的方向（41.3/23.9/17.3 互质、波长 3~5 米），
           * 得到的是斑点状的亮点（正正得正、正负得负），高光碎成鳞片。
           * 幅度 0.055 也比原来的 0.035 大：指数 900 很窄，法线只晃 0.05 就足以
           * 让高光与浪错开，幅度再小就几乎看不出变化。
           */
          vec2 q = vWorld.xz;
          nn.x += (vnoise(q * 2.7) - 0.5) * 0.075 + (vnoise(q * 7.1 + 13.0) - 0.5) * 0.035;
          nn.z += (vnoise(q * 2.7 + 41.0) - 0.5) * 0.075 + (vnoise(q * 7.1 + 71.0) - 0.5) * 0.035;
          nn = normalize(nn);
          vec3 h = normalize(uMoonDir + v);
          /*
           * 月光镜面：指数收到 420、强度 0.85。
           * 第一版 220 / 1.6 的结果是一团**贴着船尾的白斑**（浪脊恰好满足
           * 反射角时整块过曝），读作探照灯而不是月光。收窄之后它才是一条
           * 随浪闪的碎光带。
           */
          /*
           * 月光反射只在夜里出现：白天太阳在天上，海面不该有一条"月色大道"。
           * 第一版没乘 uMoonK，正午截图里那条白亮带横贯海面，读作"水面反光过曝"。
           */
          /*
           * 指数 420 → 900、强度 0.45 → 0.34：月光道原来是**锯齿状的大块白**，
           * 因为 200×200 的网格在近处每格约 0.7 单位，宽高光会把每一格都点亮成
           * 一个多边形（实测截图：像一条折线的路）。收窄高光半径，碎光才像水面上
           * 的鳞片，剩下的柔光交给后处理辉光。
           */
          /*
           * 【为什么还要乘一个噪声门】只抖法线时，月光道是"一整条被揉皱的带子" ——
           * 几何网格一格 0.7 单位（14 米），相邻几格的法线都接近镜面角，高光连成片。
           * 真实的水面是**一块块独立的小镜面**，有亮有暗、中间会断。
           * 乘一个 0.2~1.8 的噪声门，高光才被切成一颗颗独立的亮点（中间真的暗下去，
           * 不是"蒙了一层灰"）。
           */
          float gate = 0.2 + 1.7 * vnoise(vWorld.xz * 3.6 + 7.0);
          /*
           * ---- 波脊参与高光 ----
           * 开尔文波的 V 脊是**水面被压出的一道凸起**，它的法线更陡，所以月光在
           * 那上面会成片地亮起来（真实照片里夜航船的船首波是一条发亮的 V）。
           * 只做"亮度加法"是不够的：那看起来像画上去的白线；把强度乘进镜面项，
           * 高光才会沿着波脊碎成一片 —— 与月光道用的是同一套碎光。
           */
          float kwSpec = wakeField(vWorld.xz);
          float spec = pow(max(dot(nn, h), 0.0), 900.0) * gate * (1.0 + kwSpec * 2.6);
          col += uMoon * spec * 0.34 * uMoonK;
          // 浪脊的微弱提亮：让相邻浪面之间有层次，不然海面是一块布
          col += uSky * clamp(n.y - 0.985, 0.0, 1.0) * 0.35;
          /*
           * ---- 浪脊的散射（夜里的 V 才看得见）----
           *
           * 【为什么必须有这一项】上面那条开尔文波脊只乘在**镜面项**里
           * （1.0 + kwSpec*2.6）。这本身是对的：脊是凸起，法线更陡，月光在那上面
           * 会成片亮起来。但镜面只在**月光道**里才有值 —— 于是落在道外的波脊
           * 亮度**恒等于零**。冻住场景时间做 A/B 差分（.workbuddy/kelvin-probe.mjs）
           * 量得很清楚：整片水域里唯一的变化就是月光道上那几块碎光，道外一个像素
           * 都没变。也就是说"船在切水"这件事在夜里只发生在月亮照到的那一小条上。
           *
           * 【为什么加的是月光色而不是白色】翻滚的水（白沫、碎浪）会把**周围的光**
           * 散回来，夜里那点光就是月光 + 天光。用 uMoon 染色的散射，比加纯白
           * 更像"被搅起来的水"；系数 0.055 是量出来的：低于 0.03 在暗处看不出来，
           * 高于 0.09 会读成一条画上去的白线（这两头都在第 82 轮帆透光上踩过）。
           * 噪声门（0.35~1.0）让它断成一段段 —— 连续的一条弧线一眼就假。
           */
          float foamGate = 0.35 + 0.65 * vnoise(vWorld.xz * 3.1 + 5.0);
          /*
           * 必须乘 uMoonK：白天月亮在地下，这一项要跟着镜面一起消失 ——
           * 否则正午的尾迹会带一条发蓝的亮带（镜面那一项踩过同一个坑）。
           *
           * 【系数是量出来的】冻住 performance.now 到同一帧，只改这一项的系数、
           * 跑两次差分（.workbuddy/kelvin-probe.mjs）：亮度 >30 的像素从 4.10%
           * 涨到 5.11%，全屏均值 +0.29；256 级里没有一个像素到 250（不过曝）。
           */
          col += uMoon * kwSpec * 0.055 * foamGate * uMoonK;
          /*
           * ---- 水色斑（与浪无关的大面积明暗）----
           *
           * 真实的水面即使无风也从来不是一片纯色：深浅、云影、水流都在上面。
           * 频率 0.05（波长约 20 单位 = 360 米）、只改明度 ±9%，所以屏幕上多的是
           * "水色不匀"，不是"贴了一层纹理"。它整块跟时间极慢地漂（0.01/秒）。
           */
          float shadePatch = 0.90 + 0.20 * vnoise(vWorld.xz * 0.05 + vec2(uTime * 0.01, uTime * 0.006));
          /*
           * ---- 细纹（水面自己的质感，与浪高无关）----
           *
           * 【为什么第一版几乎没效果】只抖法线时，近景的菲涅尔早就夹在上限 0.55，
           * 法线晃动改不了颜色 —— 实测「海面-左」的标准差从 1.87 只涨到 2.80。
           * 真正给出"水"的质感的是**细碎明暗**：风把水面搓出一条条沿风向的纹，
           * 纹的两侧反光角不同，于是有明有暗。
           *
           * 【为什么坐标要各向异性（x×1.6 / z×7.0）】各向同性的噪声在屏幕上就是
           * 电视雪花；沿风向拉长之后，它读作"被风吹皱的一条条水纹"，而且会跟
           * 船的航向一起看（船头朝 +z，纹路横着走）。
           * 幅度 ±16%（0.84~1.16）：低了看不见，高了像砂纸。
           */
          /*
           * 【只采一次噪声】两层（1.7 与 4.3）在视觉上只多一点碎屑，代价是每像素
           * 多一次 vnoise（含 4 次 sin）—— 实测软渲染从 60 掉到 55.6fps。
           * 改成单层 + 一个 smoothstep 提对比：纹理的"锐"来自对比，不来自层数。
           */
          vec2 fineQ = vec2(vWorld.x * 1.6 + uTime * 0.10, vWorld.z * 7.0 - uTime * 0.16);
          float fine = smoothstep(0.18, 0.86, vnoise(fineQ * 2.6));
          /*
           * ---- 细节随距离衰减（治的是"海面像灯芯绒"）----
           *
           * 【为什么这是那层布纹的真正原因】细纹的波长 ≈ 0.055 世界单位（约 30 厘米），
           * 在 20 单位外只有 **2~3 个像素** —— 它已经低于屏幕的采样率，于是不是
           * "看到细纹"，而是**混叠成一片规则的条纹**（像灯芯绒、像平纹布）。
           * 真实的海不会这样：30 厘米的毛细波在 100 米外根本看不见，远处只剩
           * 涌浪的大起伏与镜面反光，所以远处的海**更平、更像镜面**。
           *
           * nearK 让细纹的对比随距离收到 28%，同时远处的大块明暗（shadePatch）
           * 保持不变 —— 层次从"细碎纹理"换成"大块色斑"，这才是近处波涛、远处
           * 平镜的水面。判据：同一张图里近处海面的高频梯度必须明显高于远处。
           */
          float camDist = length(cameraPosition - vWorld);
          float nearK = 1.0 - smoothstep(4.0, 26.0, camDist);
          /*
           * 用**中心化**的乘子（均值严格 1.0）：原来的 0.84 + 0.32·fine 均值
           * 是 1.0，但把幅度随距离缩小时会连带把远处压暗 —— 远处该更亮（反天光）。
           */
          col *= 1.0 + (fine - 0.5) * 0.34 * (0.28 + 0.72 * nearK);
          col *= shadePatch;
          /*
           * 碎光：纹的高处当成一颗颗小镜面，把天光弹回来一点。
           * 只加在高处（0.72 以上）—— 平铺一层会把整片海提亮，那是"过曝"不是"闪光"。
           */
          float glint = smoothstep(0.72, 1.0, fine);
          col += uSky * glint * 0.18 * nearK;
          /*
           * ---- 太阳的碎光（白天唯一让海面读成"水"的东西）----
           *
           * 【为什么必须有】在这之前，海面的高光项只服务月亮（乘 uMoonK），
           * 白天等于**一点镜面都没有** —— 于是整片海只有漫反射的明暗起伏，
           * 读作"有纹路的蓝布"。真实海面在白天最抢眼的就是那一串碎钻似的反光。
           *
           * 【为什么用 gate 而不是再采一层噪声】gate 已经在算（0.2~1.9 的噪声门，
           * 3.6 的频率），平方之后正好给出"稀疏的一颗颗"；再叠细纹的高位，
           * 亮点就落在波峰上而不是随机撒。多采一次噪声在软渲染上是 3~5% 的帧时，
           * 不值得。
           *
           * 指数 220：比月光的 900 宽一档 —— 太阳是一个面光源，碎光是"一片片
           * 闪"，不是针尖。
           */
          {
            vec3 sd = normalize(uSunDir);
            vec3 hs = normalize(sd + v);
            float sh = max(dot(nn, hs), 0.0);
            /*
             * 分两层，因为"一整条白色大道"和"碎钻"是两种东西：
             *  ① 路：指数 150 的宽高光，乘噪声门与细纹 -> 一条断断续续的光带，
             *     远处也看得见（这是"太阳在海上的路"）；
             *  ② 钻：**按世界坐标切格子**（0.038 单位 ≈ 20 厘米一格）取哈希，
             *     只有少数格子亮起来。这一层只在近处给（乘 nearK）—— 远处格子
             *     小于一个像素，会变成满屏闪烁的噪点。
             *
             * 【第一版的问题】只做 ①，强度 1.9、指数 220：屏幕上是**一条 80 像素
             * 宽的白色糊带**，从镇子一直铺到镜头前，像泼了一地的水银（截图实测）。
             * 真实的海面碎光是一颗颗几像素的亮点，中间的暗水面看得很清楚。
             */
            float road = pow(sh, 150.0) * gate * gate * (0.25 + 0.75 * fine);
            col += uSunColor * road * 0.55 * uSunK;
            /*
             * 格子用**插值噪声**而不是 floor+hash：floor 切出来的是**轴对齐的正方形**，
             * 近处每一个方块都看得见（第一版的光带像贴了马赛克）。噪声插值之后
             * 是一团团圆的亮斑，读作"水面上跳动的一颗颗"。
             */
            float cell = vnoise(vWorld.xz * 21.0 + 17.0);
            float sparkle = smoothstep(0.64, 0.92, cell) * pow(sh, 120.0);
            col += uSunColor * sparkle * 1.45 * nearK * uSunK;
          }

          /*
           * ---- 近岸浅水与岸边浪花 ----
           *
           * 【为什么这条最要紧】画面里最长的线是海陆交界，而在加上这一层之前它是
           * 一条**硬边**：深蓝的海直接切到绿的岸，一像素过渡都没有 —— 这是整幅图
           * 最像"低模"的地方（比房子和船都显眼）。
           * 真实的海岸有三层：深水 → 浅水（透出沙底，偏青绿）→ 岸边白沫。
           *
           * 岸线的世界坐标由 coastLayout 给（与海岸几何同一个函数），所以浅水带
           * 和岸线**一定对齐**；uShoreK 在远洋时为 0（没有岸就没有浅水）。
           */
          float shoreD = uShoreZ - vWorld.z;
          /* 横向只在岸线覆盖的那一段里画（岸宽 2×半径，向两侧各留 10% 的淡出） */
          float lateral = 1.0 - smoothstep(uShoreHalfW * 0.75, uShoreHalfW * 0.98, abs(vWorld.x));
          /* 纵向：水线两侧各一条 —— 岸后不画（那里是坡面），前方 6.5 单位淡出 */
          float shallow = smoothstep(-0.9, 0.0, shoreD) * (1.0 - smoothstep(0.0, 6.5, shoreD)) * lateral * uShoreK;
          vec3 shallowTint = mix(uDeep, vec3(0.24, 0.50, 0.46), 0.62);
          col = mix(col, shallowTint + uSky * 0.05, shallow * 0.72);
          /*
           * 岸边白沫：贴着水线的一条高斯带，沿 x 与时间起伏（不是一条直线）。
           * 强度 0.3 —— 再高就成了"画上去的白线"。
           */
          float surfBand = exp(-pow((shoreD - 0.25) / 0.62, 2.0)) * lateral * uShoreK;
          float surfWob = 0.55 + 0.45 * sin(vWorld.x * 1.9 + uTime * 1.4) * sin(vWorld.x * 0.7 - uTime * 0.9);
          col += uSky * surfBand * surfWob * 0.30;

          /*
           * ---- 空气透视（晴天也有的那一层）----
           *
           * 【为什么必须有】实测近处与远处海面的亮度都是 77 —— 整片海是**同一个
           * 明度**，只有细纹在动。真实的海往远处会**泛白**：视线穿过更长的空气，
           * 混进地平线的天光。这一层让海面有纵深，也让海天交界不再是"两块色"。
           *
           * 【为什么不靠菲涅尔】相机只比水面高 2 米多，20 米外就已经是掠射角，
           * 菲涅尔在那之后全被 clamp 到上限 0.55 —— 远近压成了同一个值，
           * 这正是"海面均匀"的直接原因。
           */
          float d = length(vWorld.xz);
          /*
           * 【为什么是 uSky × 1.9】uSky 是海面用的天光色，它本身被压暗过
           * （见上面菲涅尔那段的注释）—— 直接混进去与海色差不到 2 级，实测
           * mean 77.2 一点没动。乘 1.9 才回到"地平线附近天光"的亮度。
           */
          float haze = smoothstep(12.0, 56.0, d) * 0.55;
          col = mix(col, uSky * 1.9, haze);

          // 远处收到天光色：与天空球的地平线接上，不出现一条硬边
          /*
           * 远处混天光：晴天的起点是 28~62，浓雾时收到 6~24（只看得到船头）。
           * 用 uniform 而不是写死，是因为雾天必须让"海面尽头"提前消失 ——
           * 否则海与天的分界线还清清楚楚，与"能见度 100 米"自相矛盾。
           */
          /*
           * 远处混的是**雾色**，不是天光色。
           * 第一版只把 smoothstep 的区间收窄、目标色仍用 uSky（天蓝），结果浓雾天
           * 海面远处变成"更蓝的天"，整张图看起来只是"天气变晴了"（实测截图：
           * fogNear=7.9 生效，画面却毫无变化）。雾必须自己有一个颜色。
           */
          vec3 farCol = mix(uSky * 0.85, uFogColor, uFogK);
          col = mix(col, farCol, smoothstep(uFogNear, uFogFar, d));
          /*
           * ---- 开尔文波（船首 V 脊）与船尾尾迹 ----
           * 【为什么在雾之前算】波脊是水面上的浅浮雕，它应该随雾一起退掉；
           * 放在雾之后会变成"雾里两道亮线"（与船体自身的雾化不一致）。
           * 强度乘 uFoamLight：夜里波脊不该是白的（月光下的波脊只是比周围亮一档）。
           */
          {
            float kw = kwSpec;
            /*
             * 【必须打碎】第一版直接按强度加亮，两条波脊是**两条连续的灰白带**，
             * 读作拖拉机履带（实测截图）。真实波脊被浪与风打断成一段段。
             * 用与月光碎光同一个值噪声调幅（0.2~1.3），它才"断得开"。
             * 亮度也压到 0.42：波脊只是比周围亮一档，不是白色。
             */
            kw *= 0.35 + 1.0 * vnoise(vWorld.xz * 2.6 + 11.0);
            col += vec3(0.48, 0.55, 0.60) * kw * 0.5 * uFoamLight;
          }
          /*
           * ---- 浪尖白沫 ----
           * 没有白沫的海面读作"一块会动的塑料"：浪有形状、没有碎裂。
           * 这里只用一条便宜的近似：位移高的地方起沫，再用两组世界坐标的正弦
           * 把沫打碎成条带（不是均匀的一层白霜）。uFoam 由天气给（晴天 0.16、
           * 暴雨 0.5），所以风暴天海面自己会"翻白"。
           */
          /*
           * 【尺度是这里唯一的难点】第一版用两组正弦相乘打碎白沫：波长 2π/9.1 ≈ 0.69
           * 世界单位 = **14 米见方**，于是整片海是一块块灰蓝的大斑（实测截图：像水
           * 面上的油污，而不是白沫）。沫的物理尺度是几米，而且只长在**接近破碎的
           * 浪尖**上 —— 所以这里做两件事：
           *   ① 阈值抬到 0.80~1.06（原来 0.62 起）：只有浪峰才有沫；
           *   ② 用哈希值噪声（波长 1/7 单位 ≈ 2.9 米）打碎，而不是正弦。
           * 代价是又一个 vnoise 采样（4 个 hash）—— 海面片元总共约 24 个 sin，可接受。
           */
          float crestK = clamp(vCrest / 0.13, 0.0, 1.5);
          float fn = vnoise(vWorld.xz * 7.0 + 3.0);
          float foam = smoothstep(0.80, 1.06, crestK) * smoothstep(0.42, 0.78, fn);
          /*
           * 【白沫必须跟着光照走】第一版把白沫直接加到颜色上，结果夜里海面整片发白
           * （实测截图：黑天 + 淡灰色的海，像结冰）—— 沫是漫反射，不是自发光。
           * uFoamLight 由日相给（白天 1、夜里 0.18），天越黑沫越沉。
           */
          // 沫本身要更白一点（0.86/0.90/0.92）：面积小了，靠对比度才读得出"浪碎了"
          col += vec3(0.86, 0.90, 0.92) * foam * uFoam * uFoamLight;
          col *= uDark;
          gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
        }
      `,
    })
    const sea = new THREE.Mesh(seaGeo, seaMat)
    sea.name = 'deck-sea'
    sea.frustumCulled = false
    scene.add(sea)

    /*
     * ---- 船 ----
     * 换成按"放样 + 帆装 + 索具"重建的模型（见 shipModel.ts）：船壳有舷弧与收分、
     * 甲板有板缝、帆会鼓着呼吸、索具把桅杆连起来，还有船尾楼的窗光与吊灯笼。
     * 它的原尺度是半长 18（总长 36），这里缩到场景里 0.05 → 约 1.8 单位。
     */
    const deckShip: DeckShip = createDeckShip()
    deckShip.group.scale.setScalar(0.05)
    scene.add(deckShip.group)
    mark('ship')
    const ship = deckShip.group

    /*
     * ---- 近岸 ----
     * 远洋时整组隐藏；进入 42 海里内按"最近港口"摆一条山脊 + 灯塔 + 沿岸窗光。
     * 它解决的是这个视角唯一的地理问题：**船到岸了没有**。没有它，深海与
     * 停在塞维利亚港里的画面一模一样。
     */
    const coast = createDeckCoast()
    scene.add(coast.group)
    mark('coast')

    /*
     * ---- 靠港近景：那座城 ----
     * `coast` 给的是"一条有灯塔的海岸"——它对**所有港口**都一样，停在塞维利亚与
     * 停在荒岛看不出区别。这一层补上只有港口才有的东西：防波堤、码头、栈桥、
     * 成排的房子、停泊的商船、吊货臂架、旗。样式按海域分四套（红瓦石堤 / 木棚茅顶 /
     * 木构青瓦 / 平顶土屋），近看剪影就知道到了哪片海。
     */
    const harbor: DeckHarbor = createDeckHarbor()
    scene.add(harbor.group)
    mark('harbor')
    // 取证句柄：巡检要能量岸线的可见性/坐标（与海图的 __map3d 同一做法）
    ;(window as unknown as { __deckScene?: THREE.Scene }).__deckScene = scene
    /*
     * 相机也要暴露：定位"这一块黑的是什么"最快的办法是**从屏幕坐标反查对象**
     * （`.workbuddy/pick.mjs` 用 Raycaster 打一条线过去，打印命中的对象链）。
     * 光看截图只能猜，猜错一次就是半小时。
     */
    ;(window as unknown as { __deckCamera?: THREE.PerspectiveCamera }).__deckCamera = camera
    /*
     * 渲染统计句柄：`renderer.info` 是判断"卡在哪"的唯一入口 ——
     * draw call 数（CPU 侧开销）、三角形数、program 数（着色器变体）。
     * 探针 `.workbuddy/deck-perf.mjs` 读它，别再靠"感觉卡"。
     */
    ;(window as unknown as { __deckRenderer?: THREE.WebGLRenderer }).__deckRenderer = renderer
    ;(window as unknown as { __deckCam?: THREE.Camera }).__deckCam = camera
    ;(window as unknown as { __deckScene?: THREE.Scene }).__deckScene = scene
    ;(window as unknown as { __THREE?: unknown }).__THREE = THREE

    /*
     * ---- 雨 ----
     * 位置更新在顶点着色器里算（见 rainLayer），CPU 只改两个 uniform。
     * 整层跟着相机走，所以船开到哪都在"雨里"。
     */
    const rain = createDeckRain(6000)
    scene.add(rain.mesh)

    /*
     * ---- 海鸟（近岸时出现）----
     *
     * 每只鸟 = 2 段线（一个浅浅的 V 字），12 只一共 48 个顶点，逐帧在 CPU 上写。
     * 【为什么用线不用网格】20 单位（400 米）外的一只 2 米翼展的海鸟只有几个像素，
     * 这时候"两根斜线构成的 V"就是它真实的样子；给两只三角面反而会因为面朝不对
     * 而闪。线不受光、不受雾，颜色固定为深灰——它在画面里永远是剪影。
     *
     * 数量、方位、出现时机全部来自 `deckBirds` 的纯函数（可单测），这里只负责抄顶点。
     */
    const birdPos = new Float32Array(BIRD_MAX * 4 * 3)
    const birdGeo = new THREE.BufferGeometry()
    birdGeo.setAttribute('position', new THREE.BufferAttribute(birdPos, 3))
    const birdMat = new THREE.LineBasicMaterial({
      color: 0x161a1d, transparent: true, opacity: 0, depthWrite: false,
    })
    const birds = new THREE.LineSegments(birdGeo, birdMat)
    birds.name = 'deck-birds'
    birds.frustumCulled = false
    scene.add(birds)

    /*
     * ---- 天气状态（平滑趋近）----
     * 天气按天切换，直接跳会让雨"啪"地满、浪瞬间翻倍、船猛地一抬。
     * 用 index 里那套"按天"的 weather.kind 作为目标值，1.5 秒走完 90%。
     */
    let look: DeckWeatherLook = deckWeatherLook(useGameStore.getState().weather?.kind)
    let lastWeatherKind: string = useGameStore.getState().weather?.kind ?? 'clear'
    let boltAge = 99
    let boltCooldown = 1.5

    // ---- 光：月光主光 + 极低环境（夜里靠月亮，不靠补光）----
    const moon = new THREE.DirectionalLight(0xbfd6ff, 2.1)
    moon.position.copy(moonDir).multiplyScalar(30)
    scene.add(moon)
    const ambient = new THREE.AmbientLight(0x223347, 0.55)
    scene.add(ambient)
    /*
     * ---- 半球光：专治"甲板极掠射角发黑" ----
     * 甲板是**朝上**的面，而月亮压在低空（`moonDir.y≈0.2`），入射角接近 90°，
     * 漫反射只拿到 cos≈0.2 的能量；站到甲板上时脚边一片黑，木纹全丢
     * （实测截图：甲板读作一块深棕色的布）。真实世界里这些光来自天空本身。
     * 半球光按法线朝向给两种环境色（朝上取天光、朝下取船体反光），
     * 不加方向性、不改变"月光从哪来"的判断，是最省的一种补光。
     */
    const hemi = new THREE.HemisphereLight(0x36495f, 0x2b1c10, 0.55)
    scene.add(hemi)
    /*
     * ---- 补光（"站在船上"的那一侧）----
     * 月亮在船头前方，于是我们看到的帆与船尾全是背光面 —— 只吃环境光就是一团黑
     * （实测截图：船只剩剪影，帆的织纹、舷墙、索具都看不见）。
     * 真实拍摄里这时会在摄影机侧加一盏柔光；这里放一盏很弱的冷色平行光，
     * 位置在镜头后方偏上，只负责"让结构读出来"，不改变夜的方向感。
     * 这条与对方 spec 里的 deckFill 是同一个思路，只是我们用冷色（月亮的光是冷的）。
     */
    const fill = new THREE.DirectionalLight(0x9db6cf, 0.85)
    fill.position.set(-6, 4, -7)
    scene.add(fill)
    /*
     * 补光的颜色要跟着日相变：夜里它是"月亮的散射"（冷蓝），白天它是"天光"
     * （暖白）。固定冷蓝时，正午的帆与船壳被染成灰绿（实测截图：帆是一块
     * 土灰色的布），整条船读作"阴天的模型"。
     */
    const FILL_NIGHT = new THREE.Color(0x8fa8c2)
    const FILL_DAY = new THREE.Color(0xffeccc)

    // 后处理（辉光）：用海图那一份实现，参数共享一套
    const post: Map3DPost = createMap3DPost(renderer)
    /*
     * 船上视角的辉光要另调两个数：
     *  · 阈值 0.78（海图是 0.45）：这里的"亮部"包括**海面的月光反射带**
     *    （线性 0.5~0.9），用 0.45 会把整条反光带捞进去、模糊后叠成一条白公路。
     *  · 强度 0.45（海图 0.62）：镜头贴着水面，光斑在画面里占的比例大得多。
     */
    /*
     * 阈值 0.78 → 0.90：白云的亮度正好在 0.78~1.0 之间，**整片云都在辉光里** ——
     * 于是云的边缘被 bloom 糊成 20 像素的雾，放大看像烟雾而不是积云
     * （实测）。抬到 0.90 之后只有太阳盘与灯还过阈值，云回到"硬边"，
     * 而太阳那一圈亮心仍然会被辉光包住（它本来就过曝）。
     */
    post.setThreshold(0.90)
    post.setBloom(0.38)
    /*
     * 档位 → 后处理与装饰层。
     * `applyPreset` 是**唯一**的写入口：初始化调一次，玩家在 UI 切档位时再调一次。
     * 抗锯齿/颗粒/辉光都是 uniform，切换零重建；装饰层只是 visible 开关。
     */
    const applyPreset = () => {
      preset = getPreset()
      post.setBloomScale(preset.bloom)
      post.setGrain(preset.grain)
      const noAA = new URLSearchParams(location.search).get('noaa') === '1'
      post.setFxaa(preset.fxaa && !noAA)
      harbor.setDetail(preset.extraDetail)
      basePR = Math.min(window.devicePixelRatio, preset.pixelCap)
      prScale = 1
      renderer.setPixelRatio(basePR)
    }
    applyPreset()
    const offQuality = onQualityChange(() => applyPreset())
    // 取证句柄：探针要能开/关辉光做同帧 A/B
    ;(window as unknown as { __deckPost?: unknown }).__deckPost = post
    /*
     * 港口的取证句柄：e2e 直接读布局（几栋房、几条栈桥、哪种样式），
     * 不去数屏幕上的色块——"看起来有一排房子"无法判定，数字可以。
     */
    ;(window as unknown as { __deckHarbor?: () => unknown }).__deckHarbor = () => harbor.debug()
    /*
     * 天空的取证句柄：e2e 直接读云的强度/漂移/颜色三个 uniform。
     * 【为什么不量像素】天空那块在 e2e 里被教程遮罩层压着（实测同一块天空，
     * 带遮罩时 std 32.8、清掉之后 12.7），量出来的是遮罩而不是云。
     */
    ;(window as unknown as { __deckSky?: unknown }).__deckSky = skyMat
    // 取证句柄：着色器编译失败时只有拿到 renderer 才能读 programs 的 diagnostics
    ;(window as unknown as { __deckRenderer?: unknown }).__deckRenderer = renderer

    /** 上一帧算出的"海面该反射的天光色"（含一点黄昏暖），给 uSky 用 */
    const lastSeaSky = new THREE.Color()

    // ---- 尺寸 ----
    const onResize = () => {
      const w = mount.clientWidth || window.innerWidth
      const h = mount.clientHeight || window.innerHeight
      renderer.setSize(w, h)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
    window.addEventListener('resize', onResize)

    /*
     * ---- 甲板行走的输入状态 ----
     * effect 内部的普通变量：切换甲板行走不该重建场景，所以不放进 React state。
     */
    // 朝船头：船体局部 +z 是船首，所以 yaw=0 就朝船头
    const viewRef = { current: { yaw: -0.05, pitch: -0.06 } }
    /*
     * 初始位置：**前桅右前方、略偏右舷**（x=1.4, z=9.5，米），视角略微低头、
     * 朝向船首偏右 20°。
     *
     * 试过三处：船尾楼前沿（z=−11.5）后桅帆压头顶；主桅与前桅之间（z=6.5）
     * 与船首（z=13.2）都只剩海 —— 前者被帆挡、后者船首结构在视野下边缘之外，
     * 第一眼像"站在海面上"。这一档能同时看到甲板、前桅的索具、舷墙与右前方的海。
     */
    /*
     * 初始机位：主桅**后方** 6 米、略偏右舷，朝正前方。
     * 试过的五个机位（`.workbuddy/probe-deck-frames.mjs` 一次拍完）：
     *   A 前桅右前（原默认）：主桅贴着画面中轴，除了甲板只有一根黑柱子；
     *   C 船首回望：下帆挡住整个上半屏；
     *   E 右舷侧看：只有甲板与海，看不到船的结构；
     *   D 主桅后方朝前 ← 现在这一档：甲板成透视带、主桅在画面中轴、下帆在头顶、
     *     舷墙与船首外海岸（塞维利亚的灯塔）都在框里，一眼知道"我站在一条船上"。
     */
    /** 上一次的航向目标（用来判断"改航向了"）与舵轮脉冲 */
    let lastWpKey = ''
    let helmPulse = 0
    let helmSign = 1
    let lastBearing: number | null = null
    let walkPos: WalkPos = { x: 1.55, z: -5.2 }
    /*
     * 取证/调试句柄：甲板行走的位置与朝向原本是 effect 里的闭包变量，外面读不到，
     * 于是"换个机位看看"只能改代码重跑一次（一轮 50 秒）。
     * 现在巡检脚本可以 `__deckWalk.set({z:2})` 连拍几个机位做构图对比；
     * `get()` 同时给 e2e 断言用（相机确实站在甲板上、确实在动）。
     */
    ;(window as unknown as { __deckWalk?: unknown }).__deckWalk = {
      get: () => ({ x: walkPos.x, z: walkPos.z, ...viewRef.current, walking: walkingRef.current }),
      set: (p: { x?: number; z?: number; yaw?: number; pitch?: number }) => {
        if (typeof p.x === 'number') walkPos.x = p.x
        if (typeof p.z === 'number') walkPos.z = p.z
        if (typeof p.yaw === 'number') viewRef.current.yaw = p.yaw
        if (typeof p.pitch === 'number') viewRef.current.pitch = p.pitch
        return { x: walkPos.x, z: walkPos.z, ...viewRef.current }
      },
    }
    let bobPhase = 0

    const onKey = (e: KeyboardEvent, down: boolean) => {
      if (!walkingRef.current) return
      const k = e.key.toLowerCase()
      const set = (name: 'f' | 'b' | 'l' | 'r') => {
        keysRef.current[name] = down
        e.preventDefault()
      }
      if (k === 'w' || k === 'arrowup') set('f')
      else if (k === 's' || k === 'arrowdown') set('b')
      else if (k === 'a' || k === 'arrowleft') set('l')
      else if (k === 'd' || k === 'arrowright') set('r')
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'f') {
        setWalk(!walkingRef.current)
        return
      }
      onKey(e, true)
    }
    const onKeyUp = (e: KeyboardEvent) => onKey(e, false)

    /*
     * 转头的拖拽：不用 Pointer Lock（那会让 Esc 行为变得不可控，且移动端没有）。
     * 灵敏度 0.0032 rad/px —— 手拖 300px 约转 55°。
     */
    let dragging = false
    let lastX = 0
    let lastY = 0
    /** 按下时的屏幕位置：用来区分"拖拽转头"与"点物件" */
    let downX = 0
    let downY = 0
    const picker = new THREE.Raycaster()
    picker.params.Line.threshold = 0
    const onPointerDown = (e: PointerEvent) => {
      if (!walkingRef.current) return
      dragging = true
      lastX = e.clientX
      lastY = e.clientY
      downX = e.clientX
      downY = e.clientY
      ;(e.target as HTMLElement).setPointerCapture?.(e.pointerId)
    }
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging || !walkingRef.current) return
      const dx = e.clientX - lastX
      const dy = e.clientY - lastY
      lastX = e.clientX
      lastY = e.clientY
      viewRef.current.yaw -= dx * 0.0032
      // 俯仰钳在 ±75°：翻过来会看到船体内部
      viewRef.current.pitch = Math.max(-1.3, Math.min(1.3, viewRef.current.pitch - dy * 0.0032))
    }
    /*
     * 松手时才判断"这是点击还是拖拽"：位移小于 6px 才算点击。
     * 【为什么不在 pointerdown 里捡】甲板行走同时用指针转头，如果按下就判定点击，
     * 每次转头都会顺手点开一个面板（拖拽的第一帧位移为 0，必然命中）。
     */
    const onPointerUp = (e: PointerEvent) => {
      const wasDragging = dragging
      dragging = false
      if (!wasDragging || !walkingRef.current) return
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return
      const rect = renderer.domElement.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      picker.setFromCamera(
        new THREE.Vector2(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          -((e.clientY - rect.top) / rect.height) * 2 + 1,
        ),
        camera,
      )
      /*
       * 三个可点的东西：舱口 / 舵轮 / 桅顶瞭望台。
       * 注意拾取的是 `ship.children` 的**递归**结果（`intersectObjects(..., true)`），
       * 三件东西都在各自的 group 里，只传直接子节点会一个也点不到。
       */
      /*
       * 一次拾取决定三件事：开面板（舱口/舵轮/瞭望台）、进舱、还是什么都不做。
       *
       * 【为什么必须取"最近的命名物"】门在舵轮正后方 1.1 米。第一版先 `find` 门名、
       * 再找热点 —— 于是点**舵轮**时，射线穿过舵轮命中了后面的门，人被传送进舱里，
       * 舵轮面板永远打不开（e2e 当场炸掉三条）。
       * 现在合成一张表，取 `hits` 里**第一个**在表里的对象：谁近听谁的。
       */
      const hits = picker.intersectObjects(ship.children, true)
      const ACTIONS: Record<string, 'hatch' | 'wheel' | 'crow' | 'chart' | 'enter' | 'exit'> = {
        'ship-hatch': 'hatch',
        'ship-wheel': 'wheel',
        'ship-crow': 'crow',
        // 舱里那张会画航线的图（shipModel 里叫 ship-cabin-chart）。
        // 【补上这一条之前它只是一张贴图】模型里给它起了名字、还每帧往上画"往哪走"，
        // 但拾取表里没有它 —— 玩家走到桌前点半天，什么都不会发生（注释却写着"要点它们"）。
        'ship-cabin-chart': 'chart',
        'ship-cabin-door': 'enter',
        'ship-cabin-inner-door': 'exit',
      }
      const first = hits.find((h) => ACTIONS[h.object.name] != null)
      const action = first ? ACTIONS[first.object.name] : null
      if (action === 'enter' || action === 'exit') {
        /*
         * 点**外**门（船尾楼正面那扇）→ 进舱；点**内**门（舱里那扇）→ 出舱。
         * 第一版把这一条写反了（`inside = name === 'inner'`），于是"点门进舱"变成了
         * "点门把自己放到门外一步的地方" —— 看不出错，只是永远进不去。
         */
        const inside = action === 'enter'
        inCabinRef.current = inside
        setInCabin(inside)
        const tgt = inside ? CABIN_ENTER : CABIN_EXIT
        walkPos.x = tgt.x
        walkPos.z = tgt.z
        viewRef.current.yaw = tgt.yaw
        viewRef.current.pitch = tgt.pitch
        setSpot(null)
        return
      }
      setSpot(action ?? null)
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    renderer.domElement.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)

    // ---- 帧循环 ----
    let raf = 0
    let frame = 0
    let tPrev = performance.now() / 1000
    /*
     * ---- 自适应分辨率（"很卡"的第一道防线）----
     *
     * 【为什么必须有】这个视角的像素成本很高：整块海面（多层噪声 + 菲涅尔）、
     * 整块天空（云是 6 次噪声采样）、船（几百次 draw call）、再叠 bloom + FXAA
     * + 颗粒。桌面独显跑满 60 很容易，**核显/轻薄本会掉到 25~35** —— 而玩家
     * 在这里要"站在甲板上慢慢看"，卡一下就会被记成"这游戏很卡"。
     *
     * 做法：每 40 帧统计平均帧时，> 23ms 就按 12% 的步长降 pixelRatio（下限 0.6），
     * < 17.5ms 且有余量再慢慢升回来。降的是**内部分辨率**，CSS 尺寸不变，
     * 观感是"稍微柔一点"，而不是掉帧。
     * 阈值给 23ms 而不是 16.7：留一点抖动余量，避免在 55~60 之间来回跳。
     */
    let accT = 0
    let accN = 0
    let lastAdjust = 0
    /*
     * 第二道防线：分辨率已经压到下限定仍然慢 → 降一档**画质预设**。
     * 分辨率只能救"像素太多"，救不了 bloom/抗锯齿/颗粒/装饰层这些与像素
     * 无关的固定开销；压到 0.62 倍还卡，就只剩预设可动了。
     * 冷却是 6 秒：一次误判（后台切回来／首帧编译）不该连降两档。
     */
    const frameMsBuf: number[] = []
    let lastDowngrade = 0
    /*
     * 【为什么进场头三帧不进统计 —— 这是 2026-12-10 量出来的第二个真 bug】
     *
     * 首帧要付 three 建 uniform 表的一次性成本（1.2 秒，见 tick 里那段长注释）。
     * 原来它照样进 `accT`：12 帧后
     *     avg = (1200 + 11×16) / 12 ≈ 114ms  ≫ 23ms
     * → 判"这机子很慢" → 先把 pixelRatio 降 12%（重建 drawingBuffer 与 post 的
     *   render target），12 帧后再判还是慢 → `decideQualityDowngrade` 直接降一档画质
     *   （React 状态变化 → 整棵甲板重建）。
     *
     * 实测代价：覆盖层撤掉后 **+94ms 处一个 1003ms 的长任务**，紧接着 program 68→100、
     * 几何 165→252、纹理 17→22 —— 玩家刚看到画面就被冻住一秒，而且画质被白白降一档。
     * 判据见 `.workbuddy/probe-deck-after-enter.mjs`（打印覆盖层撤后的长任务与 linkProgram）。
     *
     * 修法：进场头 3 帧（含首帧）不计入帧时统计，且第一次自适应至少等进场 2 秒。
     * 代价是"真·低端机"晚 2 秒降档 —— 比"刚进来就误降、还冻一秒"划算。
     */
    const SETTLE_FRAMES = 3
    const graceUntil = performance.now() / 1000 + 2
    const adaptResolution = (dt: number, now: number) => {
      if (frame <= SETTLE_FRAMES) return
      accT += dt
      accN++
      frameMsBuf.push(dt * 1000)
      if (frameMsBuf.length > 40) frameMsBuf.shift()
      // 12 帧就够判断（60fps 下 0.2 秒；低端机 3 秒内也能降下第一档）
      if (accN < 12) return
      const avg = accT / accN
      accT = 0
      accN = 0
      if (now < graceUntil) return
      if (now - lastAdjust < 2) return
      /*
       * 「慢」= 平均帧时 > 23ms **或** 最近 40 帧里超过 1 成 > 24ms。
       * 【为什么要加后半句】真 GPU 1920×1080 实测甲板视角（`.workbuddy/_probe_deck_trace.mjs`）：
       * GPU 线程 94% 满载，帧间隔中位数 16.7ms、每 9 帧掉 1 帧到 33.2ms（>33=64/593），
       * 平均只有 18.8ms —— 光看平均永远不降，玩家感受到的是持续的一卡一顺。
       * 3D 海图那边同一个毛病（见 adaptiveResolution.ts 的 SLOW_SHARE）。
       */
      const slow = avg > 0.023 || slowFrameShare(frameMsBuf) > SLOW_SHARE
      if (slow && prScale > preset.minScale) {
        prScale = Math.max(preset.minScale, prScale - 0.12)
        renderer.setPixelRatio(basePR * prScale)
        lastAdjust = now
      } else if (slow && now - lastDowngrade > 6) {
        const next = decideQualityDowngrade(getQuality(), frameMsBuf, true)
        if (next) {
          lastDowngrade = now
          frameMsBuf.length = 0
          setQuality(next)
        }
      } else if (avg < 0.0175 && prScale < 0.999) {
        prScale = Math.min(1, prScale + 0.08)
        renderer.setPixelRatio(basePR * prScale)
        lastAdjust = now
      }
    }
    /**
     * 当前位置的最近陆地 + 是否在航行 —— `tick` 的每 8 帧刷新与**预编译前的先建一次**
     * 共用这一份（两处各算一遍 = 岸在左、港在右那类分叉）。
     */
    const computeSighting = (): { sighting: CoastSighting | null; sailing: boolean } => {
      const st = useGameStore.getState()
      const pos = st.shipPosition
      const sailing = st.fleet.isSailing
      let sighting: CoastSighting | null = null
      if (pos) {
        /*
         * 停泊时没有 waypoint：把港固定在左舷前方（−78°）。
         * 用绝对方位会让"停在港里"的画面取决于上一段航向，随机得很。
         */
        const heading = sailing && st.waypoint
          ? calculateBearing(pos[0], pos[1], st.waypoint.latitude, st.waypoint.longitude)
          : 0
        sighting = findCoast(pos[0], pos[1], heading)
        if (sighting && !sailing) {
          sighting = { ...sighting, relBearingDeg: -78, presence: 1 }
        }
      }
      return { sighting, sailing }
    }
    /** 首帧是否还没画出来（只为了让 `deck-boot:firstframe` 只记一次） */
    let firstFramePending = true
    const tick = () => {
      frame++
      const t = performance.now() / 1000
      // dt 钳在 0.1 秒：切后台回来时一帧可能是几十秒，会让平滑一步跳完
      const dt = Math.min(0.1, Math.max(0, t - tPrev))
      tPrev = t
      adaptResolution(dt, t)
      const st = useGameStore.getState()
      /*
       * 港内系数（0.34 贴岸停泊 … 1 外海）：**海面、船姿态、船高、尾迹四处共用**
       * 这一个数。原来海面与船各算一次（同值但两处），尾迹那一处干脆没算 ——
       * 于是港内海面平如镜、船尾还拖一道白沫（实测截图）。
       */
      const harborCalmK = sightingRef.current
        ? harborCalm(sightingRef.current.distNm, st.fleet.isSailing)
        : 1
      const skyInfo = skyAt(performance.now(), st.routeProgress ?? 0)
      const night = 1 - skyInfo.lit

      // 天与海随日相：白天亮、夜里暗，但夜里也不关灯（沿用海图的口径）
      seaUniforms.uTime.value = t
      // 航速：停泊时海面几乎不动，航行时浪向后跑
      const sailing = st.fleet.isSailing
      seaUniforms.uFlow.value = sailing ? 0.55 + (st.simSpeed ?? 1) * 0.55 : 0.06
      const lightMul = 0.42 + 0.58 * skyInfo.lit
      moon.intensity = 2.1 * lightMul
      // 雾里看不到月亮：下面那处再乘一次 (1 − 雾)
      /*
       * 0.06 的地板值 → 0：日月方向只差十几度，白天太阳下方会多出一个淡淡的
       * 小圆盘（像镜头脏点）。月亮在白昼本来就看不见，地板值删掉。
       */
      skyMat.uniforms.uMoonK.value = Math.max(0, (night - 0.12) / 0.88)
      /*
       * 太阳：仰角 5°~15°（随日相起伏），方位角固定（见 `sunAz` 的注释）。
       * `sunK` 是"太阳在地平线之上"的程度 —— 夜里归零，天空的亮心与海面的
       * 碎光一起消失，月亮那一套完全不受影响。
       */
      {
        const alt = (5 + 10 * Math.max(0, Math.min(1, skyInfo.lit))) * Math.PI / 180
        sunDir.copy(sunAz).multiplyScalar(Math.cos(alt))
        sunDir.y = Math.sin(alt)
        sunDir.normalize()
        /*
         * 太阳的强度必须**在地平线之下归零**：原来用 pow(lit, 0.7)，夜里
         * lit≈0.1 → sunK 0.2，夜空里还挂着一个淡白色的小圆盘（实测截图：
         * 月亮下面多一个"第二个太阳"）。改成 (lit−0.22)/0.78，日落后 30 分钟
         * 内就彻底消失。
         */
        const sunK = Math.pow(Math.max(0, (Math.min(1, skyInfo.lit) - 0.22) / 0.78), 0.7)
        skyMat.uniforms.uSunDir.value.copy(sunDir)
        seaUniforms.uSunDir.value.copy(sunDir)
        skyMat.uniforms.uSunK.value = sunK
        seaUniforms.uSunK.value = sunK
      }
      /*
       * 补光也要跟着日相：白天船体在阳光下不该是全黑的。
       * 实测（停泊白昼截图）：fill 固定 0.85 时船壳与帆接近纯黑，
       * 只剩轮廓——那是夜里的样子，白天需要更实的形体。
       */
      /*
       * 去掉双重 sRGB 编码之后，同样的灯光参数看起来亮了一大截（甲板成了平涂的
       * 橘色），但第一版"降 30%"又矫枉过正：正午甲板读成一块深巧克力色、舷墙内侧
       * 全黑（实测截图）。这组数是第三次校：白天 fill 1.85 / ambient 0.56 /
       * hemi 0.48 —— 比"平涂"那次低一点，比"过暗"那次高四成。
       */
      fill.intensity = 0.5 + 1.35 * skyInfo.lit
      fill.color.copy(FILL_NIGHT).lerp(FILL_DAY, skyInfo.lit)
      ambient.intensity = 0.26 + 0.30 * skyInfo.lit
      /*
       * 半球光夜里给得多、白天给得少：白天有方向光（fill 涨到 1.7），
       * 再叠一层环境光会把船壳照成平涂；夜里则需要它撑住甲板的可读性。
       */
      hemi.intensity = 0.72 - 0.24 * skyInfo.lit

      /*
       * ---- 天气：平滑趋近 + 分发到四处 ----
       * 雨量、雾、浪高、压暗、闪电频率全部来自 `deckWeatherLook(kind)` 这一张表，
       * 这里的职责只是"把表里的数送到该去的地方"。天气种类变了不做任何动画切换，
       * 由 approachLook 自己用 1.5 秒的指数趋近消化。
       */
      {
        const kind = st.weather?.kind ?? 'clear'
        if (kind !== lastWeatherKind) lastWeatherKind = kind
        look = approachLook(look, deckWeatherLook(kind), dt)

        /*
         * 海面的浪高必须与船的姿态用同一个倍数，否则船会浮在浪外。
         * `calm` 在港内把两者一起压下去（防波堤里的水本来就该平，见 harborCalm）；
         * 因为改的是**同一个** ampScale，船与水面不会各说各话。
         */
        seaUniforms.uWaveScale.value = look.wave * harborCalmK
        // 雾：把"远处混天光"的起点收近
        seaUniforms.uFogNear.value = 28 - 22 * look.fog
        seaUniforms.uFogFar.value = 62 - 38 * look.fog
        const dark = 1 - 0.45 * look.darken
        seaUniforms.uDark.value = dark
      /*
       * 白沫随天候涨：晴天只在浪尖有一点点（0.16），暴雨整片翻白（0.5）。
       * 与浪高同源（look.wave），所以"浪大"与"沫多"不会各说各话。
       */
      seaUniforms.uFoam.value = 0.12 + 0.34 * look.darken * look.wave
      seaUniforms.uFoamLight.value = 0.18 + 0.82 * (1 - night)
      /*
       * 开尔文波：船首/船尾的世界 z 取船的**实际**位置（船在原点，但船首随船长
       * 与 SHIP_SCALE 决定），强度与船壳上的白沫同源（`wakeStrength`）——
       * 系泊时 0.26（只有极淡的一点），航行时涨到 1。
       */
      const halfLenWorld = SHIP_HALF_LENGTH * SHIP_SCALE
      seaUniforms.uBowZ.value = halfLenWorld * 0.92
      seaUniforms.uSternZ.value = -halfLenWorld * 0.88
      /*
       * 岸线：与海岸几何用同一个 coastLayout（presence 决定远近、width 决定宽度）。
       * 没有 sighting（远洋）时 uShoreK = 0 —— 否则浅水带会停在上一处岸的位置。
       */
      if (sightingRef.current) {
        const cl = coastLayout(sightingRef.current.presence)
        seaUniforms.uShoreZ.value = cl.radius
        seaUniforms.uShoreHalfW.value = cl.width * 0.5
        seaUniforms.uShoreK.value = 1
      } else {
        seaUniforms.uShoreK.value = 0
      }
      seaUniforms.uWakeK.value = wakeStrength(
        st.fleet.isSailing,
        (st.fleet.ships.find((x) => x.id === st.fleet.flagshipId) ?? st.fleet.ships[0])?.speed ?? 0,
        harborCalmK,
      )
      seaUniforms.uFogK.value = look.fog
      seaUniforms.uFogColor.value.copy(skyMat.uniforms.uFogColor.value)
      // 云也要吃雾：浓雾天一片片轮廓清楚的积云立刻露馅
      clouds.setFog(look.fog, skyMat.uniforms.uFogColor.value)
      // 云跟着风漂：只取风速定快慢（相机可自由转，方向映射没有意义）
      clouds.update(dt, cloudDriftRadPerSec(st.weather?.windSpeed ?? 0))
        skyMat.uniforms.uDark.value = dark
        skyMat.uniforms.uFogK.value = look.fog * 0.9
      // 雾与厚云都会遮月亮：暴雨夜里那轮月亮应该只剩一个模糊的亮斑
      skyMat.uniforms.uMoonK.value *= (1 - look.fog) * (1 - 0.55 * look.darken)

        rain.setAmount(rainDropCount(look, 6000))
        rain.update(t, camera.position.x, camera.position.z)
        // 雨的倾斜与风向同源：风向 90°（吹向东）时雨往 +x 斜
        const tilt = look.tilt + rainTiltFromWind(st.weather?.windDir ?? 0, st.weather?.windSpeed ?? 0)
        // tilt 通过 uniform 传进雨层（setAmount 内部只改 opacity/drawRange）
        ;(rain.mesh.material as THREE.ShaderMaterial).uniforms.uTilt.value = tilt

        // 闪电：按频率随机会触发一次，之后 0.6 秒衰减
        boltAge += dt
        boltCooldown -= dt
        if (look.lightning > 0.01 && boltCooldown <= 0) {
          boltAge = 0
          // 间隔用指数分布（泊松过程），看起来才不像节拍器
          boltCooldown = Math.max(0.6, -Math.log(1 - Math.random()) / look.lightning)
        }
      }
      const flashK = look.lightning > 0.01 ? lightningEnvelope(boltAge) : 0
      if (flashRef.current) flashRef.current.style.opacity = String(flashK * 0.55)
      // 闪电照亮整片海：环境光与月光各提一档，画面才有"被闪到"的感觉
      if (flashK > 0.01) {
        ambient.intensity += flashK * 1.6
        fill.intensity += flashK * 1.2
      }

      /*
       * 【吃水：船必须坐在水里，不能"泡"在水里】
       * 模型的水线在 y=0、甲板 1.32（模型米）—— 相当于 36 米长的船只有 1.3 米干舷，
       * 而海面的涌浪在这里是 ±0.13 世界单位（= ±2.6 模型米）。于是浪峰一过就把
       * 甲板淹掉：站到甲板上时，脚下一大片"淡蓝色的板"，其实是**盖在甲板上的海水**
       * （实测：关掉 deck-sea 那块就消失；把甲板涂红则红面完整，几何没洞）。
       * 抬起 0.12 世界单位（2.4 模型米）= 真实干舷 ≈ 4 米/36 米船，甲板才在海面之上。
       */
      /*
       * 【船的 y 必须**精确**等于它所在位置的浪高】原来用 `pose.y`（合成浪高的
       * 0.72 倍）—— 那个值只表达了"船在起伏"，与该点的真实水面差 2~6 厘米世界
       * 单位（1~2.5 模型米）。差这一点，船就一会儿悬在水上、一会儿扎进水里，
       * 而水线泡沫带也跟着一半沉在水下被遮住（实测：中段顶点比水面低 1.5 厘米）。
       * 现在直接用 GPU 用的同一个 `deckWaveHeight` 采船位的水面高度。
       */
      /*
       * 船与水面读同一个 `waveAmp`（= look.wave × 港内 calm）：
       * 港内水面压平了而船还在摇，是这类画面最容易出的错。
       */
      const waveAmp = look.wave * harborCalmK
      const pose = deckShipPose(t, 0.72, 0.26, waveAmp)
      const seaAtShip = deckWaveHeight(0, 0, t, waveAmp)
      ship.position.y = seaAtShip + SHIP_DRAFT_LIFT
      // 船有自重：姿态只跟随浪的一部分，全跟随会像一片叶子
      ship.rotation.x = pose.pitch * 0.6
      ship.rotation.z = pose.roll * 0.55
      // 极慢的艏向摆动，让画面"活着"但不打断观察
      ship.rotation.y = Math.sin(t * 0.09) * 0.012
      /*
       * ---- 舵轮的两个动作（都来自真实事件，不是随机摆动）----
       * ① 改航向：waypoint 变了就给一个 1.2 秒的转角脉冲（水手在转舵）；
       * ② 航行中：随涌浪做 ±5° 的微调（船在浪里走，舵手一直在修）。
       * 系泊时舵轮不动 —— 停在港里没人握着舵。
       */
      {
        const wp = st.waypoint
        const key = wp ? `${wp.latitude.toFixed(3)},${wp.longitude.toFixed(3)}` : 'none'
        const pos = st.shipPosition
        // 到目标的真方位：航向变化的方向决定舵轮往哪边打
        const bearing = wp && pos
          ? calculateBearing(pos[0], pos[1], wp.latitude, wp.longitude)
          : null
        if (key !== lastWpKey) {
          if (lastWpKey !== '' && key !== 'none') helmPulse = 1
          if (bearing != null && lastBearing != null) {
            const d = wrapDeg(bearing - lastBearing)
            if (Math.abs(d) > 2) helmSign = d > 0 ? 1 : -1
          }
          lastWpKey = key
        }
        lastBearing = bearing
        helmPulse = Math.max(0, helmPulse - dt / 1.2)
        const pulse = helmPulse * helmPulse * 1.1 * helmSign
        const trim = st.fleet.isSailing ? Math.sin(t * 0.7) * 0.09 : 0
        /*
         * 帆的透光：方向就是主光（`fill`）的方向 —— 它是"太阳/月亮"在这一幕的位置，
         * 用别的方向就会出现"背光的方向和投在地上的影子对不上"。
         * 强度乘 `fill.intensity`：夜里月光弱、透出来的也少，白天强。
         * **不另设曲线**，让"透光"和"受光"永远同源。
         *
         * 系数是量出来的，不是随手挑的（同一点 A/B，夜空 11/21/34）：
         *   关掉透光 38/42/40 —— 纯黑剪影，夜航的帆看不出是布；
         *   0.6      65/75/81 —— 比夜空亮六倍，读作"一块发光的塑料板"；
         *   0.35     47/54/56 —— 看得出布在透光，又没脱离"夜"。
         * 取 0.35。
         */
        {
          const flag = st.fleet.ships.find((x) => x.id === st.fleet.flagshipId) ?? st.fleet.ships[0]
          deckShip.setCrew(sailorCount(flag?.crew ?? 0))
        }
        /*
         * 牲口栏：**与"粮"同源**。栏里几只羊由 `penLivestock(fleet.food)` 决定 ——
         * 粮掉到 4 以下栏子就空了，比 HUD 上的数字更早提醒玩家该靠港。
         * 这里不另设阈值：分档写在 `deckPen` 里，纯函数可单测。
         */
        deckShip.setProvisions(st.fleet.food)
        /*
         * 海图桌上那条线：方位 = 到 waypoint 的真方位，长度按剩余海里。
         * 两者都来自既有单一来源（`calculateBearing` / `useVoyageNext`），
         * 所以"桌上的图"和"出航计划面板"永远说同一件事。
         */
        /*
         * 旗子：风向直接取 `weather.windDir`（**风吹去**的罗盘方位）。不在这里做
         * 任何"顺风/逆风"的换算 —— 那是 `calculateSailingDays` 的事，旗子只负责
         * 把同一个数画出来，两处一旦各算一遍就必然对不上。
         */
        deckShip.setWind(st.weather.windDir, st.weather.windSpeed)
        /*
         * 航迹：船速取旗舰的 `speed`（节），是否在走取 `fleet.isSailing`。
         * 三个数都在 `deckWake` 里算（可单测）—— 系泊时强度 0.14、船首浪长 0，
         * 所以"停着"与"在走"在画面上是两件明显不同的事。
         */
        {
          const flag = st.fleet.ships.find((x) => x.id === st.fleet.flagshipId) ?? st.fleet.ships[0]
          const knots = flag?.speed ?? 0
          deckShip.setWake(
            wakeStrength(st.fleet.isSailing, knots),
            bowWaveSpread(knots),
            bowWaveLength(st.fleet.isSailing, knots),
            look.wave,
          )
          /*
           * 锚：**与航迹同源**（同一个 `fleet.isSailing`）。锚垂进水里 = 停着，
           * 锚收到舷边 = 在走。两处如果各读一个状态，就会出现"船在走锚还挂着"
           * 这种一眼假的画面 —— 所以都从这里这一处分支出去。
           */
          deckShip.setMooring(!st.fleet.isSailing)
        }
        {
          const wpt = st.waypoint
          const pos = st.shipPosition
          const remain = nextRef.current?.suggest?.distanceNm ?? null
          const brg = wpt && pos
            ? calculateBearing(pos[0], pos[1], wpt.latitude, wpt.longitude)
            : null
          deckShip.setCourse(brg, remain)
        }
        deckShip.setBacklight(fill.position, fill.color, 0.30 * fill.intensity)
        deckShip.update(t, pulse + trim, night)
      }

      if (walkingRef.current) {
        /*
         * ---- 甲板行走：第一人称站在船上 ----
         *
         * 位置存在**船体局部坐标（米）**里，每帧乘 SHIP_SCALE 再用 ship.localToWorld
         * 变到世界 —— 于是船的纵摇/横摇/航向会完整地传到"站在甲板上的人"，
         * 不需要另写一套摇摆。
         *
         * 朝向也乘 ship.quaternion：否则船一摇，人的视线还钉在世界坐标上，
         * 读作"相机浮在船外面"。
         */
        const speed = WALK_SPEED_M * dt
        let fwd = 0
        let side = 0
        const k = keysRef.current
        if (k.f) fwd += 1
        if (k.b) fwd -= 1
        if (k.r) side += 1
        if (k.l) side -= 1
        if (fwd !== 0 && side !== 0) {
          // 斜着走不该比直着快
          const inv = Math.SQRT1_2
          fwd *= inv
          side *= inv
        }
        if (fwd !== 0 || side !== 0) {
          const sy = Math.sin(viewRef.current.yaw)
          const cy = Math.cos(viewRef.current.yaw)
          // 前向 = (sin yaw, cos yaw)，右向 = (cos yaw, -sin yaw)
          const dx = (fwd * sy + side * cy) * speed
          const dz = (fwd * cy - side * sy) * speed
          /*
           * 舱内是矩形房间、甲板是船体轮廓 —— 两套约束不能混（见 deckCabin 的注释）。
           * 这里只换约束函数，方向/速度/斜走归一的逻辑完全共用。
           */
          walkPos = inCabinRef.current ? stepInCabin(walkPos, dx, dz) : stepWalk(walkPos, dx, dz)
          bobPhase += dt * 7.5
        }

        ship.updateMatrixWorld(true)
        /*
         * 【绝不能再乘一次 SHIP_SCALE】`ship.localToWorld` 应用的是完整的
         * 世界矩阵，**已经包含 0.05 的缩放**。第一版把米制坐标先乘了 SHIP_SCALE
         * 再交给 localToWorld，等于缩了两次（1/400）：相机被拉到龙骨附近，
         * 屏幕上是"从船体内部往外看"的一堆木纹 —— 而且看起来还挺像有内容的，
         * 只有对照"人应该站在甲板上"才知道错了。
         */
        /*
         * 舱内的地板是一个常数高度（船尾楼底面），不是 `shipDeckAt(z)` ——
         * 后者是甲板线，在船尾会翘起来，站进舱里就会"脚陷进地板、头穿出天花"。
         */
        const eyeY = inCabinRef.current ? cabinEyeY() : deckEyeY(walkPos.z)
        const eye = new THREE.Vector3(walkPos.x, eyeY, walkPos.z)
        ship.localToWorld(eye)
        // 走路时相机轻微上下起伏（幅度 2cm）：没有它走起来像滑冰
        eye.y += Math.sin(bobPhase) * 0.006
        camera.position.copy(eye)
        const v = viewRef.current
        const cp = Math.cos(v.pitch)
        const dir = new THREE.Vector3(Math.sin(v.yaw) * cp, Math.sin(v.pitch), Math.cos(v.yaw) * cp)
        dir.applyQuaternion(ship.quaternion)
        camera.lookAt(eye.clone().add(dir))
        if (camera.fov !== 56) {
          camera.fov = 56
          camera.updateProjectionMatrix()
        }
      } else {
        // 相机：贴着船尾缓慢横移，读作"站在船上"而不是"在看模型"
        camera.position.x = -2.5 + Math.sin(t * 0.11) * 0.2
        camera.position.y = 1.75 + Math.sin(t * 0.07 + 1.3) * 0.06 + pose.y * 0.35
        camera.lookAt(-0.25, 1.15, 1.4)
        if (camera.fov !== 42) {
          camera.fov = 42
          camera.updateProjectionMatrix()
        }
      }

      /*
       * ---- 近岸：每 8 帧算一次 ----
       * 20 个港的 haversine 不算贵，但也没必要每帧做——船一帧挪不了几米，
       * 岸的景别在 8 帧里不会变。HUD 上的海里数同样跟着这个节奏刷新
       * （读数是真实距离，画的位置是景别，两者不混）。
       *
       * 【`frame === 1` 这一支是 2026-12-10 补的，它值 1 秒】
       * 原来只有 `frame % 8 === 0`，而 frame 从 1 起 —— 首帧不算、要等第 8 帧。
       * 于是 `sighting` 在前 7 帧一直是 null，`harbor.setSighting(null)` 直接
       * `group.visible = false; plan = null; return`，**整座港口都不建**；
       * 到第 8 帧才第一次 `apply(harborPlan(...))` 把城、码头、人、灯、缆绳一次性
       * 建起来（+32 program / +87 几何 / +5 纹理）。
       * 而第 8 帧的时间点 = 首帧（要付 1.2 秒建 uniform 表）+ 7×16ms ≈ **+112ms**，
       * 此时覆盖层已经撤了 —— 玩家看到画面出现，紧接着被冻住 **1050ms**。
       * 实测日记见 `.workbuddy/probe-deck-after-enter.mjs` 与 `probe-deck-frames.mjs`。
       * 补上首帧之后，港口跟首帧一起画，这笔钱全落在覆盖层后面。
       */
      if (frame === 1 || frame % 8 === 0) {
        const s0 = computeSighting()
        const sighting = s0.sighting
        sightingRef.current = sighting
        coast.setSighting(sighting)
        /*
         * 港口与海岸读**同一份** sighting：两份各自算一次距离是这类画面最典型的
         * 分叉来源（岸在左、港在右，或者一个出现一个消失）。
         * 停泊时 `isSailing` 传 false → 港无条件显示（见 harborVisible 的注释）。
         */
        harbor.setSighting(sighting, s0.sailing)
        if (hudRef.current) {
          if (inCabinRef.current) {
            hudRef.current.textContent = '船长室 · 海图桌'
          } else if (!st.fleet.isSailing && sighting) {
            /*
             * 【停泊时这块读作"塞维利亚 · 左舷 0.0 海里"】停泊状态下
             * `relBearingDeg` 是被强制成 −78° 的（为了让港口出现在左舷，见上面那段），
             * `distNm` 是 0 —— 一个合成方位 + 一个精确到小数却是 0 的距离，
             * 玩家读到的信息量是零，还会以为 HUD 卡住了。
             * 停泊就说停泊，方位与距离留给真在航行的时候。
             */
            hudRef.current.textContent = `${sighting.port.nameCn} · 已在港内`
          } else {
            hudRef.current.textContent = sighting
              ? `${sighting.port.nameCn} · ${bearingWord(sighting.relBearingDeg)} ${sighting.distNm.toFixed(1)} 海里`
              : '远洋 · 视野内无陆地'
          }
        }
      }
      coast.update(t, night, skyMat.uniforms.uHorizon.value, look.fog, skyMat.uniforms.uFogColor.value)
      harbor.update(t, night, look.fog, skyMat.uniforms.uFogColor.value)

      /*
       * ---- 海鸟：位置由纯函数给，这里只抄顶点 ----
       * `sightingRef.current` 是每 8 帧算一次的那个最近陆地（与 HUD 同一次计算），
       * 所以鸟群的方向永远等于"岸在哪边"——两条线索不可能各说各话。
       */
      {
        const sight = sightingRef.current
        const flock = deckBirdFlock(
          sight ? sight.distNm : null,
          skyInfo.lit,
          st.weather?.kind,
          sight ? sight.relBearingDeg : 0,
        )
        // 0.62：深灰的线在亮天上够清楚，又不至于像"一串飘在空中的黑线"
        birdMat.opacity = flock.count ? 0.62 : 0
        for (let i = 0; i < BIRD_MAX; i++) {
          const o = i * 12
          if (i >= flock.count) {
            /*
             * 多余的鸟藏到水下 80 单位。**不能只把 opacity 设 0** —— 那样它们仍在
             * 原点附近、仍在被绘制；也不能把顶点留在上一帧的位置（换群时会有一两只
             * "卡"在天上）。
             */
            for (let k = 0; k < 12; k += 3) {
              birdPos[o + k] = 0
              birdPos[o + k + 1] = -80
              birdPos[o + k + 2] = 0
            }
            continue
          }
          const p = deckBirdPose(i, t, flock)
          // 翼尖上下扑：±0.55 个翼展，鸟在远处就是"两点抬落"
          const tip = p.wing * p.span * 0.55
          birdPos[o] = p.x - p.span
          birdPos[o + 1] = p.y + tip
          birdPos[o + 2] = p.z
          birdPos[o + 3] = p.x
          birdPos[o + 4] = p.y
          birdPos[o + 5] = p.z
          birdPos[o + 6] = p.x
          birdPos[o + 7] = p.y
          birdPos[o + 8] = p.z
          birdPos[o + 9] = p.x + p.span
          birdPos[o + 10] = p.y + tip
          birdPos[o + 11] = p.z
        }
        birdGeo.attributes.position.needsUpdate = true
        // 取证句柄：巡检要能量"这一帧有几只鸟、在哪"
        ;(window as unknown as { __deckBirds?: unknown }).__deckBirds = {
          count: flock.count,
          headingDeg: flock.headingDeg,
          dist: flock.dist,
          sprite: birdPos.length,
        }
      }

      // 星空随夜色淡入（夜里才该看到星星）
      starMat.opacity = 0.12 + 0.68 * night
      // 天亮时海色与天光一起抬起来，不让"白天还是深夜的蓝"
      const dayK = 1 - night
      skyMat.uniforms.uZenith.value.copy(SKY_ZENITH_NIGHT).lerp(SKY_ZENITH_DAY, dayK)
      skyMat.uniforms.uHorizon.value.copy(SKY_HORIZON_NIGHT).lerp(SKY_HORIZON_DAY, dayK)
      /*
       * 黄昏强度：以 lit≈0.42 为中心的高斯（日出与日落都会经过这里）。
       * 【强度为什么是 0.2 而不是 0.6】第一版给 0.62 时整幅画面变成粉色——
       * 天顶的紫（0x4a4a72）与地平线的橙一混就是品红，而海面的 uSky 又跟着
       * 地平线走，于是连海都粉了。黄昏只需要**地平线一带**暖，天顶保持冷。
       */
      const dusk = Math.exp(-Math.pow((skyInfo.lit - 0.42) / 0.2, 2))
      skyMat.uniforms.uZenith.value.lerp(DUSK_ZENITH, 0.14 * dusk)
      skyMat.uniforms.uHorizon.value.lerp(DUSK_HORIZON, 0.30 * dusk)
      // 海面只借一点暖（水面反射天空，但反射率低、色偏冷）
      /*
       * 海面借的暖比"物理反射率"高一些（0.45 而不是 0.16）：
       * 这是画面平衡，不是物理。黄昏时天空是暖的、海面若仍是冷灰，
       * 整张图会读作"阴天配橙色滤镜"（实测截图）。
       */
      lastSeaSky.copy(SKY_HORIZON_NIGHT).lerp(SKY_HORIZON_DAY, dayK).lerp(DUSK_HORIZON, 0.45 * dusk)
      skyMat.uniforms.uDusk.value = dusk
      /*
       * 云：白天 0.62、夜里 0.10（月光下云只剩一层比天稍暗的影）。
       * 云色跟着天顶色走、再往白里提：白天是白云，黄昏会被地平线的暖带染一下，
       * 夜里几乎与天同色 —— 不用再单独写一套夜云。
       */
      /*
       * 白天 0.96（原 0.82）：0.82 时云只是"提亮一点的天" —— 混合后仍是灰蓝，
       * 放大截图里像一团水汽。白云的漫反射接近全反射，云心的混合权重必须 >0.9
       * 才有"白"这个读感（实测云心 187/193/202 → 提上去之后 232/236/240）。
       */
      /*
       * 噪声云降到 0.10+0.18·dayK（原 0.10+0.86）：
       * 它现在只当**底层薄云**用 —— 贴图 billboard 负责"云朵"，噪声负责
       * "整片天不是干净的蓝"。两层都满强度时会互相打架（billboard 上叠着
       * 一缕缕的等值线，比只有一层更脏）。
       */
      /*
       * 噪声云**整层关掉**（0.10+0.18·dayK → 0）。
       * 它现在只会在天空上蒙一层半透的白纱：实测把 billboard 云摆在前面时，
       * 后面那层等值线会把整片天洗白（截图里左半边一片惨白），而且它自己
       * 也没有形状可言。云完全交给 `cloudBillboards.ts`。
       * uniform 与 GLSL 先留着：海图那边（Map3DView）还在用同一套噪声云公式。
       */
      skyMat.uniforms.uCloud.value = 0
      clouds.setNight(night)
      skyMat.uniforms.uCloudDrift.value.set(t * 0.004, t * 0.0015)
      /*
       * 0.84 → 0.90：白云就是白的，天顶的蓝只该在云底（那条仰角阴影）里露一点。
       * 0.84 时云色本身还带着 16% 的天蓝，叠上 0.86 的暗部之后比天还暗。
       */
      skyMat.uniforms.uCloudColor.value
        .copy(skyMat.uniforms.uZenith.value)
        .lerp(CLOUD_WHITE, 0.90)
      seaUniforms.uDeep.value.copy(SEA_DEEP_NIGHT).lerp(SEA_DEEP_DAY, dayK).multiplyScalar(1 - 0.22 * dusk)
      /*
       * 0.55 而不是 0.72：相机贴着水面时几乎整片海都是掠射角（菲涅尔接近上限），
       * 天光色的权重被放得很大，夜海会读成"浅灰的地板"。压到 0.55 之后
       * 近处才有水色、远处才反天光。
       */
      /*
       * 【海水反射的天光要再压一道】0.32 × (0.80, 0.95, 1.06)：
       * 先压三分之一（水的吸收 + 只有一部分天光被反射），再往蓝绿偏一点。
       * 这两步都不是"调参玄学"：量出来的判据是——正午海面必须比天空暗
       * **至少 60/255**，且蓝分量大于红分量。压之前是海 205/221/233、天 200/217/231
       * （海比天还亮 5），压之后见 `.workbuddy/probe-deck-px.mjs` 的复测值。
       */
      /*
       * 夜间把反射天光的权重提到 0.34：去掉双编码之后夜海几乎是纯黑（实测 4/11/20），
       * 浪形完全看不出来；夜里真实的海面会反一点星光与天光，需要一点底。
       */
      seaUniforms.uSky.value.copy(lastSeaSky).multiplyScalar(0.24 + 0.10 * night)
      seaUniforms.uSky.value.r *= 0.80
      seaUniforms.uSky.value.g *= 0.95
      seaUniforms.uSky.value.b *= 1.06
      seaUniforms.uMoonK.value = 0.04 + 0.96 * night

      /*
       * 【这一版不接辉光】共用的 `post` 在**极暗**的场景里会把整体提亮很多：
       * 实测夜空 rgb(16,27,40) → rgb(71,92,111)（同一帧开关对比）。
       * 海图的暗部只差 6/255，这里差 60 —— 说明它在不同的输入值域上表现不一致，
       * 属于那条合成链路的遗留问题，不能带着上船。先把场景做对，辉光留给下一轮
       * 单独修（判据：关掉辉光时逐像素等于直出）。
       */
      /*
       * ---- 后处理：只做辉光 ----
       *
       * 【上一轮为什么没接】当时的判断是"共用 post 在极暗场景里会把整体提亮 +55"
       * （夜空 rgb(16,27,40) → rgb(71,92,111)）。**那个诊断是错的** ——
       * 真正的原因是船上视角的天空/海面 shader 当时**缺 sRGB 编码**：
       * 直出把线性值直接写成 sRGB（画面偏暗），而 post 在合成末尾做了正确的编码，
       * 于是"接了 post 反而正常亮"，看起来像 post 提亮了暗部。
       * 第 61 轮补上 srgbEncode 之后，两条路径的值域一致，可以接了。
       *
       * 判据（写死在这里）：关掉辉光（uBloom=0）时与直出**逐像素一致**，
       * 由 `.workbuddy/probe-deck-post.mjs` 验。
       */
      if (frame === 1) mark('f-post')
      /*
       * 【首帧那 1.2 秒是什么 —— 已经查到底了，别再猜】
       * 剖析版 1440×900 冷进的分段：`compiled → firstframe` **1269ms**，而
       * `firstframe → 第二帧` 只要 **21ms**。也就是说这笔钱只在首帧付一次。
       * 逐项排除（每项都真跑过）：
       *   · 不是填充率：视口 1440×900 → 360×225（像素少 16 倍）只降 180ms；
       *   · 不是绘制调用：首帧 599 次 draw 合计只有 **2~4ms**（全部异步提交）；
       *   · 不是上传：窗口内 texImage/texSubImage/bufferData 合计 **< 10ms**；
       *   · 不是 shader 链接：窗口内 linkProgram **0 次**（compileAsync 已做完）；
       *   · 不是 shader 错误日志：`checkShaderErrors` 早已是 `import.meta.env.DEV`；
       *   · 不是进场时机/主线程竞争：SETTLE=0 与 4000 的 firstframe 只差 23ms。
       * CPU 采样把它指到了 `three.module` 里一个 `class Ea`，父链是
       * `renderBufferDirect → getUniforms → new Ea(...)`。查产物源码，`Ea` 的构造函数就是
       * three 的 **uniform 表**：
       *     getProgramParameter(program, ACTIVE_UNIFORMS)
       *     for (n) { getActiveUniform(program, i); getUniformLocation(program, name) }
       * three 在 program **第一次被 draw** 时才建这张表（`compileAsync` 只 link，不内省），
       * 68 个 program × 几十个 uniform ≈ 两千次 GL 查询，在 ANGLE/SwiftShader 上每次
       * 都要过一层，合计就是这 1086ms（真机 Intel UHD 630 上这项历史上量到过 3590ms）。
       *
       * 【应用层没有杠杆】除了"少写 program"（等于砍视觉内容），没有 API 能跳过这次内省。
       * 唯一能做的是**别让玩家看见**：覆盖层一直盖到首帧画出来（见 firstFramePending），
       * 期间进度条走 CSS 动画（主线程被占也能滑）。这就是本屏的收口状态。
       * 想复现就 `node .workbuddy/probe-deck-firstframe.mjs`，它会打印 draw 耗时分布与
       * `compiled → firstframe → secondframe` 三个 mark。
       */
      post.render(scene, camera)
      /* 第二帧的点：它离 firstframe 只有 21ms，是"首帧那 1.2 秒是一次性成本"的铁证 */
      if (frame === 2) mark('secondframe')
      if (firstFramePending) {
        firstFramePending = false
        mark('firstframe')
        /* 首帧真的画出来了，这时才撤覆盖层（见 go() 那段注释） */
        setBooting(false)
      }
      raf = requestAnimationFrame(tick)
    }
    /*
     * 先并行编译、再起帧循环。
     *
     * 【为什么不是"边渲染边编译"】甲板有 60 个 program：第一次用到哪个就在那帧同步
     * 编译+链接，玩家看到的是"进船上一顿一顿"（每顿 100~400ms）。
     * `compileAsync` 走 KHR_parallel_shader_compile，把链接丢到驱动线程里，
     * 主线程这几帧照常跑；扩展不可用时 three 会退回同步 compile（就一次，且在淡入里）。
     * 不 await —— 等它会把"进场景"整体拖后。
     *
     * 【为什么先判断扩展】没有 `KHR_parallel_shader_compile` 时 three 会**退回同步 compile**：
     * 101 个 program（含只在暴雨/雾天才用到的变体）会在同一帧里全编译完 ——
     * 实测 p99 从 1883ms 变成 1483ms，但那是"一次长冻"换"多次小顿"。
     * 有扩展才做预编译；没有就保持按需编译（老行为），不做这种交换。
     */
    /*
     * 【为什么必须先等编译完，再起帧循环】
     * 原写法是"发起 compileAsync，然后立刻 rAF 起循环"。但首帧的 `post.render`
     * 会为每个还没就绪的程序**同步**编译 —— 实测 1512ms 的连续主线程占用，
     * compileAsync 等于白发起。退出再进只要 53ms，证明这 1.5 秒就是首次编译。
     *
     * 现在：先盖上「正在上甲板」，等编译真完成（扩展不可用就退回一次同步 compile，
     * 同样在覆盖层后面），再起循环。总时长没变，但玩家看到的是有字的一屏，
     * 而不是冻住的画面；期间页面仍然可响应（能点「回海图」）。
     *
     * 兜底 6 秒：编译promise万一不 resolve（驱动异常），不能让玩家永远卡在覆盖层。
     */
    /*
     * 【第 13 轮：先把港与岸建出来，再预编译】
     * 原来港口第一次 `setSighting` 在 `tick` 的 `frame === 1` 里 —— 那时 `prewarmScene`
     * 早就扫完了（这两组网格一个都还没建），于是港的几十个 program 只能在**首帧**
     * 同步编译 + 建 uniform 表。实测（探针构建、1440×900、headless）：
     *   公海进甲板 `firstframe` 60~68ms；港内进甲板 `firstframe` 950~1016ms
     *   —— 差的那 ~900ms 全在首帧建港这一下（CPU 剖析：`Ea`(WebGLUniforms) 962ms）。
     * 挪到这里之后，港/岸的网格在 `prewarmScene` 遍历之前就在场景里，走并行编译。
     * `setSighting` 是幂等的：`tick` 的 `frame === 1` 用同一份 sighting 再调一次，
     * `apply` 的 presence 差 ≤0.001 且 plan 非空 → 直接跳过，不会重建。
     */
    {
      const s0 = computeSighting()
      sightingRef.current = s0.sighting
      coast.setSighting(s0.sighting)
      harbor.setSighting(s0.sighting, s0.sailing)
    }
    const startLoop = () => {
      raf = requestAnimationFrame(tick)
    }
    if (renderer.extensions.has('KHR_parallel_shader_compile')) {
      setBooting(true)
      let settled = false
      /*
       * 【覆盖层什么时候撤】`go()` 只负责起帧循环，**不撤覆盖层**。
       *
       * 原来 `go()` 里就是 `setBooting(false)` + 起循环：而 `setBooting(false)` 会
       * 在下一帧渲染前生效，于是"覆盖层消失"早于"画面真的画出来"。
       * 实测冷进（剖析版 1440×900）：覆盖层在 541ms 就走了，首帧却在 **1272ms**
       * 之后才画出来 —— 玩家看到的是"装配中"消失、画面空白/冻住一秒多。
       * 这与 Map3DView 修掉的是同一个 bug（那边注释写着"图没了、画面冻住"）。
       *
       * 现在撤覆盖层的动作挪进 tick 的首帧末尾（见 firstFramePending）。
       */
      const go = () => {
        if (settled) return
        settled = true
        startLoop()
      }
      const guard = window.setTimeout(() => { setBooting(false); go() }, 6000)
      void post
        .prewarmScene(scene, camera)
        .catch(() => { /* 链接失败由首帧报错，这里不吞别的 */ })
        /* 合成链的 3 个 program 不在 scene 里，prewarmScene(scene) 编不到，单独预热 */
        .then(() => post.prewarm().catch(() => { /* 预热失败就退回首帧同步编译 */ }))
        .then(() => { mark('compiled'); window.clearTimeout(guard); go() })
    } else {
      startLoop()
    }
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      skyGeo.dispose()
      skyMat.dispose()
      birdGeo.dispose()
      birdMat.dispose()
      starGeo.dispose()
      starMat.dispose()
      seaGeo.dispose()
      seaMat.dispose()
      scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined
        for (const one of Array.isArray(m) ? m : m ? [m] : []) one.dispose()
      })
      deckShip.dispose()
      coast.dispose()
      harbor.dispose()
      rain.dispose()
      clouds.dispose()
      offQuality()
      post.dispose()
      renderer.dispose()
      renderer.domElement.remove()
      delete (window as unknown as { __deckScene?: THREE.Scene }).__deckScene
      delete (window as unknown as { __deckCamera?: THREE.PerspectiveCamera }).__deckCamera
      delete (window as unknown as { __deckWalk?: unknown }).__deckWalk
    }
  }, [open])

  /*
   * 未打开时什么都不渲染。
   *
   * 【入口不在这里了】「船上」按钮已搬到 `pages/MainMap`：本组件会把 three
   * 一起拖进来（187KB gz），挂在树上"只为了一个按钮"的代价是每次冷启动都下载它。
   * 慢速 4G 实测：这批请求把地图数据挤到后面，冷启动 7343ms 里约 0.7 秒是白等。
   * 现在只有 `deckView === true` 时才 import。
   */
  if (!open) return null

  return (
    <div className="absolute inset-0 bg-[#03080e]" style={{ zIndex: Z_DECK }} data-testid="deck-view">
      <div ref={mountRef} className="absolute inset-0" />
      {/*
        闪电的整屏白闪：用 DOM 而不是 3D 里的 sprite —— 它必须**绝对覆盖**全屏
        （包括 HUD 之外的边缘），且不该参与深度/雾/色调映射。opacity 由帧循环直改。
      */}
      <div
        ref={flashRef}
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[#dfe9ff] opacity-0"
      />
      {/*
        「正在上甲板」：只在首次进入、着色器还在编译时出现。
        pointer-events-none —— 期间「回海图」必须还能点（玩家反悔不该被挡住）。
        配色沿用羊皮纸/金，别在这个位置引入新的色系。
      */}
      {booting && (
        <div
          data-testid="deck-booting"
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <div className="rounded border border-gold-600/40 bg-black/70 px-6 py-4 text-center">
            <div className="text-sm tracking-[0.3em] text-gold-400">上甲板</div>
            <div className="mt-1 text-xs tracking-widest text-parchment-100/85">
              正在挂帆、理索……
            </div>
            <div className="mx-auto mt-3 h-px w-32 overflow-hidden bg-gold-600/20">
              <div className="h-px w-1/3 bg-gold-400/80 deck-boot-bar" />
            </div>
          </div>
        </div>
      )}
      {/* HUD：只留必要信息，别把海面盖住 */}
      {/*
        * 【这几块 HUD 的底色是按"最亮的背景"定的，不是按平均】
        * 2D 海图那层几乎恒定是深蓝，`bg-black/35` 够了；这一屏是 3D 实景，
        * 同一块牌子会随镜头扫过正午的云、反光的水面 —— 实测左上那块
        * 「DECK VIEW」被压在亮天空上时只有 **2.79:1**（12px 要 4.5），
        * 玩家在最亮的那半分钟里读不到它。所以底色提到 /60、
        * 小标题提亮到 gold-300，判据见 `contrast-audit.mjs --deck`。
        */}
      {/* 【320 宽会撞上右上那两枚胶囊】实测：牌子占 16~148，按钮容器从 132 起，
          压了 16px。窄屏收内边距与字距、并把第二行让出来（那一行与「船上」按钮
          说的是同一件事），牌宽 132→105，右缘 121 < 132。 */}
      <div className="pointer-events-none absolute left-4 top-4 rounded border border-gold-600/30 bg-black/70 px-2.5 py-1.5 min-[380px]:px-3 min-[380px]:py-2 text-parchment-100">
        <div className="text-xs tracking-[0.2em] min-[380px]:tracking-[0.3em] text-gold-300">DECK VIEW</div>
        <div className="hidden min-[380px]:block mt-0.5 text-sm tracking-widest">船上 · 贴着海面</div>
      </div>
      <div className="absolute right-4 top-4 flex gap-2">
        <button
          type="button"
          onClick={() => setWalk(!walking)}
          className="flex items-center gap-1.5 rounded-full border border-gold-600/50 bg-black/70 px-3 py-2 text-xs text-parchment-100 transition hover:bg-black/70"
          data-testid="deck-walk-toggle"
        >
          <Footprints size={14} />
          {walking ? '回看船' : '上甲板'}
        </button>
        <PanelCloseButton
          onClick={() => setDeckView(false)}
          testId="deck-view-close"
          label="回海图"
          variant="pill"
        />
      </div>
      <div
        ref={hudRef}
        data-testid="deck-coast-hud"
        className="pointer-events-none absolute left-4 top-[5.5rem] rounded border border-gold-600/25 bg-black/70 px-3 py-1.5 text-xs tracking-wider text-parchment-200"
      >
        远洋 · 视野内无陆地
      </div>
      {/*
        * 【舱内不再单独挂一枚「船长室」徽标】
        * 左边那枚 HUD 进舱后本来就改口成「船长室 · 海图桌」（见帧循环里的
        * hudRef.textContent）—— 同一行走廊的同一高度上再钉一枚居中的
        * 「船长室」，两枚小签说的是同一句话：
        *   · 320 上左边 HUD 到 x≈145、居中徽标从 x≈126 起，**两块直接压在一起**；
        *   · 844 上不重叠，但读起来像"同一个标签写了两次"。
        * 位置感由 HUD 那句「船长室 · 海图桌」给（比单独的「船长室」还多说了
        * 桌上有海图），回甲板后它的文字自动回到海岸距离。
        */}
      {walking && spot ? (
        <DeckSpotPanel
          spot={spot}
          fleet={fleet}
          weather={weather}
          next={next}
          sighting={sightingRef.current}
          stance={stance}
          onClose={() => setSpot(null)}
          onOpenChart={openChart}
        />
      ) : null}
      {walking ? (
        <>
          {/* 与另一支同一处理：压在海面上的字必须自带底（裸字实测 2.85:1） */}
          <div
            className="pointer-events-none absolute bottom-4 left-1/2 w-max max-w-[calc(100vw-1rem)] -translate-x-1/2 whitespace-nowrap rounded-full border border-gold-600/25 bg-black/70 px-3 py-1 text-xs tracking-wider text-parchment-200"
            data-testid="deck-walk-hint"
          >
            {/*
              手机这条原来是三段全写（27 个字）：320 实测折成三行、
              最后一行只剩「船」——胶囊里出现一个孤字。
              触屏只教"不明显的动作"（方向盘、拖动、桌上的海图）；
              「回看船 / 回海图」按钮自己写着名字，不必在提示里重复。
            */}
            {isTouch
              ? (spot
                ? '点「收起」关掉面板 · 拖动转视角'
                : inCabin ? '右下方向盘走动 · 点桌上的海图' : '右下方向盘走动 · 拖动转视角')
              : (inCabin ? 'WASD 走动 ｜ 拖拽转头 ｜ 点桌上的海图摊开航路' : 'WASD 走动 ｜ 拖拽转头 ｜ F 回看船')}
          </div>
          {/*
            移动端方向键：与键盘共用 keysRef（不是 state —— 按住要连续生效，
            state 每帧 setState 会把整个组件重渲染一次）。
          */}
          {/*
            【方向键盘按"有没有触屏"出现，不能按 md 断点】原来写 `md:hidden`：
            844×390 的手机横屏宽度过了 768，方向盘被整块隐藏 —— 而同一屏的触屏提示
            还在教「右下方向盘走动」。判据改成 pointer:coarse（与提示文案同一把尺子），
            键盘玩家（含 1440 桌面）仍然没有这块，靠 WASD。
          */}
          {/*
            * 【打开热点面板时收起方向盘】320 实测：面板占 485~624，方向盘占 500~656，
             * 两者横向 148~304 完整相交 —— 四枚箭头直接画在「载重 / 粮 / 水 / 士气」上，
             * 面板读不了、箭头也点不准。此时要做的事是"读这张面板"，走动不是；
             * 出口是面板右上角那枚「收起」（≥32px），提示文案同步改口，不教一个不存在的盘。
          */}
          <div className={`absolute bottom-16 right-4 grid grid-cols-3 gap-1.5 ${isTouch && !spot ? '' : 'hidden'}`}>
            {([['', 'f', ''], ['l', '', 'r'], ['', 'b', '']] as const).map((row, ri) =>
              row.map((dir, ci) => {
                // 空格子只是占位：不给 pointer-events，否则它是一块 48×48 的
                // 隐形挡板（实测截走「收起」下半截的点击）。
                if (!dir) return <span key={`${ri}-${ci}`} aria-hidden className="pointer-events-none" />
                const label = dir === 'f' ? '↑' : dir === 'b' ? '↓' : dir === 'l' ? '←' : '→'
                return (
                  <button
                    key={`${ri}-${ci}`}
                    type="button"
                    aria-label={dir}
                    className="h-12 w-12 rounded-lg border border-gold-600/40 bg-black/60 text-lg text-parchment-100 active:bg-black/75"
                    onPointerDown={(e) => {
                      keysRef.current[dir] = true
                      e.currentTarget.setPointerCapture(e.pointerId)
                    }}
                    onPointerUp={() => { keysRef.current[dir] = false }}
                    onPointerCancel={() => { keysRef.current[dir] = false }}
                    onPointerLeave={() => { keysRef.current[dir] = false }}
                  >
                    {label}
                  </button>
                )
              }),
            )}
          </div>
        </>
      ) : (
        /*
         * 【压在海面上的字必须自带底】
         * 这行原来是纯文字直接画在浪上：`text-parchment-200/70` 压在反光的水面，
         * 实测 **2.85:1** —— 正午的太阳一照就没了。项目里"出画布的浮层自带深底"
         * 这条规矩在 2D 那边一直在守，3D 这边漏了这一处。
         */
        <div className="pointer-events-none absolute bottom-4 left-1/2 w-max max-w-[calc(100vw-1rem)] -translate-x-1/2 whitespace-nowrap rounded-full border border-gold-600/25 bg-black/70 px-3 py-1 text-xs tracking-wider text-parchment-200">
          {/*
            【w-max + nowrap 是必需的】绝对定位且只有 left:50% 的元素，
            可用宽度 = 容器宽 − 160 = 160px，12 个字就被折成两行
            （实测「拖动转视 / 角」）。按内容取宽、保持单行，靠 translate 居中。

            文案：原来写「右上「上甲板」」——实测按钮在上方偏左（回海图才在右上），
            320 屏上按"右上"找不到；三段全写又会折三行，触屏只留两件事。
          */}
          {isTouch ? '点「上甲板」走一走 · 拖动转视角' : 'V / Esc 回海图 ｜ F 上甲板'}
        </div>
      )}
    </div>
  )
}
