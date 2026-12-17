import type { ReactElement } from 'react'
import { useState } from 'react'
import { DefaultScene } from './sceneKit'
import { sceneImage, shouldUseSceneImage } from '@/data/sceneImages'
import {
  StormScene, FairwindScene, DoldrumsScene, CapeScene, FogScene, MeteorScene,
  IslandScene, WhaleScene, DolphinScene, SchoolScene, VolcanoScene, SirenScene, KrakenScene,
} from './scenes/natureScenes'
import {
  PirateScene, GhostShipScene, MarketScene, NavyScene, TreasureScene, ReefScene,
  DiseaseScene, FestivalScene, MutinyScene, SmuggleScene, ChartScene, TavernScene,
} from './scenes/humanScenes'

/**
 * 事件场景注册表：事件数据里的 sceneKey 映射到具体插图。
 * 每个场景都是 400×140 viewBox 的 SVG 片段。
 */
const SCENE_REGISTRY: Record<string, () => ReactElement> = {
  /* 天气与海洋 */
  storm: StormScene,
  fairwind: FairwindScene,
  doldrums: DoldrumsScene,
  cape: CapeScene,
  fog: FogScene,
  meteor: MeteorScene,
  reef: ReefScene,
  /* 生物与岛屿 */
  island: IslandScene,
  whale: WhaleScene,
  dolphin: DolphinScene,
  school: SchoolScene,
  kraken: KrakenScene,
  siren: SirenScene,
  volcano: VolcanoScene,
  /* 人与船 */
  pirate: PirateScene,
  ghostship: GhostShipScene,
  market: MarketScene,
  navy: NavyScene,
  treasure: TreasureScene,
  disease: DiseaseScene,
  festival: FestivalScene,
  mutiny: MutinyScene,
  smuggle: SmuggleScene,
  chart: ChartScene,
  tavern: TavernScene,
  /*
   * 第六批（2026-12-07）：d26-d33 拆出来的 8 个 key 也要有兜底画。
   *
   * 【为什么必须注册】`sceneImages` 只给**地址**；这里给的是"地址挂掉时画什么"。
   * 不注册的话，这 8 类事件一旦插图 404（素材没发出去、base 写错），
   * 玩家看到的不是"同一场景的手绘图"，而是 `DefaultScene` 那片通用海面——
   * 一条事件卡上写着"接舷白刃"，配图却是一片平静的海。
   * 兜底画按**场景类型**选最近的现成 SVG，不必新画：
   *   夜航定位/空白海图 → ChartScene；接舷/查验 → PirateScene / NavyScene；
   *   夜间接驳 → SmuggleScene；荒岛取水 → IslandScene；
   *   挖沙坑 → TreasureScene；集市摊 → MarketScene。
   */
  chart_night: ChartScene,
  chart_unknown: ChartScene,
  pirate_board: PirateScene,
  navy_board: NavyScene,
  smuggle_night: SmuggleScene,
  island_water: IslandScene,
  treasure_dig: TreasureScene,
  market_stall: MarketScene,
  /*
   * 第七批（2026-12-17）：d34-d48 拆出来的 15 个 key 的兜底画。
   * 同第六批那条规矩：兜底画按**场景类型**选最近的现成 SVG，不必新画 ——
   * 红帆海盗 / 黑胡子 / 追商队 → PirateScene；信瓶 / 东洋残图 / 珊瑚星图 / 家信 → ChartScene；
   * 岛民宴席 → IslandScene；宝船队 / 无敌舰队残骸 → NavyScene；朽板舱底 → DiseaseScene（木舱底）；
   * 神甫告解 → FogScene；雾夜小艇 → SmuggleScene；香料配方 → MarketScene；兄弟会篝火 → FestivalScene。
   */
  pirate_redsail: PirateScene,
  blackbeard: PirateScene,
  merchant_chase: PirateScene,
  message_bottle: ChartScene,
  chart_east: ChartScene,
  island_feast: IslandScene,
  coral_starchart: ChartScene,
  treasure_fleet: NavyScene,
  armada_wreck: NavyScene,
  rotten_planks: DiseaseScene,
  home_letter: ChartScene,
  priest_confession: FogScene,
  juan_skiff: SmuggleScene,
  chef_spice: MarketScene,
  brethren_bonfire: FestivalScene,
}

export const SCENE_KEYS = Object.keys(SCENE_REGISTRY)

interface EventSceneProps {
  sceneKey?: string
  className?: string
}

/**
 * 事件插图容器：渲染对应场景，无匹配时回退到默认海景。
 * 外层 div 负责圆角与高度，SVG 自适应填充。
 */
export default function EventScene({ sceneKey, className = '', compact = false, ultraCompact = false }: EventSceneProps & { compact?: boolean; ultraCompact?: boolean }) {
  // 有 GPT 真实插图的场景优先用插图（风暴/海盗/海怪/幽灵船 + 火山/浓雾/庆典/藏宝/塞壬/走私），
  // 其余仍走手绘 SVG；插图加载失败时回退 SVG，两条路都不空。
  const imgSrc = sceneImage(sceneKey)
  /**
   * 记录「加载失败的是哪个 URL」，而不是场景键，也不是一个全局布尔值。
   *
   * 失败是 URL 的属性，不是场景的属性——同一个地址 404，换个场景来用也一样拿不到。
   * 所以按 URL 记最贴合实际：
   *   · 不会跨场景污染：别的场景用的是别的 URL，不受影响；
   *   · 素材补齐后能自动恢复：路径一变（开发时补图、或 CDN 换资源），
   *     新 URL 不在失败名单里，真图重新生效，不必刷新整页。
   * 早期版本用的是全局布尔值 imgFailed，一旦某个场景加载失败就会置 true，
   * 之后**所有**场景都被误判为失败而退化成手绘 SVG（风暴/海盗/海怪这些
   * 本来有真图的场景也一起受害）。
   */
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const Scene = (sceneKey && SCENE_REGISTRY[sceneKey]) || DefaultScene
  const useImage = shouldUseSceneImage(failedSrc, imgSrc)
  return (
    <div
      className={`relative overflow-hidden ${className}`}
      /*
       * compact：结算态把插图压成一条（400/74 ≈ 500×92）。
       * 结算屏原来沿用 175px 高的整幅插画 + 131px 的缎带标题 —— 卡片 701 高，
       * 其中 330px 是"上一秒刚看过的同一张图同一个标题"，而真正要读的
       * 结果与五项得失只分到下半屏。压成一条横幅，卡片矮 220px。
       */
      /*
       * ultraCompact：844×390 这一档专用。标题、缎带、徽章、插图四块加起来
       * 240px，四个选项里连**第一个**都露不全（实测首选项 321~409，屏幕 390）。
       * 插图在这一档只承担"这是哪类场景"的提示，压到 400/50（此处 64px）
       * 就能让第一个选项完整落在首屏，剩下的靠底部渐隐提示可以滚。
       */
      style={{ aspectRatio: ultraCompact ? '400 / 50' : compact ? '400 / 74' : '400 / 140' }}
    >
      {useImage ? (
        <img
          // key 让场景切换时重建 <img> 节点：否则 React 复用同一节点，
          // 换 src 不会重新解码（且旧图的失败状态会跟着节点走）
          key={`${sceneKey ?? 'none'}-${imgSrc}`}
          src={imgSrc}
          alt=""
          aria-hidden="true"
          className="w-full h-full block object-cover"
          onError={() => setFailedSrc(imgSrc)}
        />
      ) : (
        <svg
          viewBox="0 0 400 140"
          className="w-full h-full block"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
        >
          <Scene />
        </svg>
      )}
      {/* 底部压暗，让标题文字无论场景明暗都清晰 */}
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2"
        /* 暖褐而不是 navy：这块压暗是**卡片的一部分**，不归"海" */
        style={{ background: 'linear-gradient(180deg, rgba(20,16,11,0) 0%, rgba(20,16,11,0.72) 100%)' }}
      />
    </div>
  )
}
