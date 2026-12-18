import { useMemo } from 'react'
import { Marker, Tooltip } from 'react-leaflet'
import L from 'leaflet'
import { useGameStore } from '@/store/useGameStore'
import { useMapStore } from '@/store/useMapStore'
import { ports } from '@/data/ports'
import { chooseLabelSides, type LabelSide } from '@/utils/portLabels'
import { portScaleOf, type PortScale } from '@/utils/portScale'

/**
 * 徽章直径按港口规模分级。
 *
 * 【为什么】20 个港口原来一模一样大，玩家在图上**无法区分大港和小补给站**，
 * 而这两者在玩法上差得很远（大港有船坞、能招募、货多）。古海图就是靠符号大小
 * 分级：大城画一座城，小村只有一个点。
 * 数值：小 21 / 中 26 / 大 32；当前所在港口再 +4 并带辉光。
 * 21px 是下限——再小锚的笔画就只有 1px 宽，糊成一团。
 */
const SCALE_SIZE: Record<PortScale, number> = { minor: 21, medium: 26, major: 32 }

/**
 * 统一的**命中框**尺寸（CSS px）。
 *
 * 【为什么不用徽章尺寸当命中框】按规模分级之后小港只有 21px，手机上点不中。
 * 视觉可以有大中小，可点区域不能——这里固定 40（比任何一档徽章都大，
 * 也超过 32px 的手指最小目标），徽章画在框中央。
 */
const HIT = 40

/*
 * 停泊时，当前港口的徽章要往上让位。
 *
 * 【为什么需要】船图标是 90×90、中心对准港口坐标，而锚徽只有 40×40 ——
 * 实测重叠 **40×40，100%**（船把徽章连那圈「当前港口 +4px 放大 / 金色辉光 /
 * 脉冲动画」一起盖死，这三样投入全白费）。港口名在船上方侥幸可见，
 * 但玩家看不出"这几个像素下面是个能点的港口"。
 *
 * 【为什么抬徽章而不是挪船】挪船会让"船在港口"这个位置承诺失真，
 * 而且不同港口的海侧方向不一样，固定往一个方向挪会把船挪到陆地上。
 * 抬徽章只动 34px、且是**当前港口独有**，其他港口一格没动。
 * 视觉上也说得通：锚插在码头上，船停在锚的下方。
 */
const DOCK_LIFT = 34

/** 徽章的视觉直径（当前港口 +4 放大） */
function badgeSize(isCurrent: boolean, scale: PortScale): number {
  return isCurrent ? SCALE_SIZE[scale] + 4 : SCALE_SIZE[scale]
}

/**
 * 图标实例按 (当前港?, 规模, 抬升) 缓存：同一参数复用同一个 L.DivIcon。
 * 每次渲染都 new 一个 divIcon 会让 react-leaflet 的 Marker 判定 icon 变了 → setIcon
 * 重建 DOM（并重播 portPulse 动画）。
 */
const PORT_ICON_CACHE = new Map<string, L.DivIcon>()

function createPortIcon(isCurrent: boolean, scale: PortScale, lift = 0) {
  const key = `${isCurrent ? 1 : 0}|${scale}|${lift}`
  const cached = PORT_ICON_CACHE.get(key)
  if (cached) return cached
  const size = badgeSize(isCurrent, scale)
  // 锚改用金色：徽章是深底，原来那个深褐锚在深底上等于没有。
  const color = isCurrent ? '#f0d88a' : '#d4b884'
  const glow = isCurrent
    ? 'box-shadow: 0 0 10px rgba(212,168,56,0.6), 0 2px 6px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,240,200,0.22);'
    : 'box-shadow: 0 1px 4px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,240,200,0.16);'
  const pulse = isCurrent
    ? 'animation: portPulse 2.5s ease-in-out infinite;'
    : ''

  const anchorSvg = `
    <svg width="${size * 0.5}" height="${size * 0.5}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="5" r="3"/>
      <line x1="12" y1="8" x2="12" y2="21"/>
      <path d="M5 12H2a10 10 0 0 0 20 0h-3"/>
    </svg>
  `

  /*
   * 【为什么把底色从近黑改成黄铜渐变】
   * 原来是 #3a2a18 → #1c130a，压在浅米色的陆地上就是一枚**黑孔**——
   * 1:1 看过去像地图被戳了个洞，不像图钉。真实海图上的港口记号是
   * 钉在图上的一枚铜钉/蜡封：外圈有厚度、面有受光。
   * 现在用暖褐渐变（#5a4225 → #2a1c0e）+ 一道顶部内高光，
   * 读作"黄铜"，而奶油色锚在它上面仍然是 8:1 以上的对比，不受影响。
   */
  const html = `
    <div style="width:${HIT}px;height:${HIT}px;display:flex;align-items:center;justify-content:center;">
    <div style="
      position:relative;
      width:${size}px;height:${size}px;
      background:radial-gradient(circle at 34% 26%, #6b5030 0%, #4a3520 42%, #2a1c0e 100%);
      border:1.5px solid #c9a96e;border-radius:50%;
      display:flex;align-items:center;justify-content:center;
      ${glow}${pulse}
      transition: all 0.3s ease;
    ">
      ${anchorSvg}
      ${scale === 'major' ? `<span style="position:absolute;inset:-4px;border-radius:50%;border:1px solid rgba(201,169,110,0.45);pointer-events:none;"></span>` : ''}
    </div>
    </div>
  `
  const icon = L.divIcon({
    html,
    className: 'port-marker-icon',
    iconSize: [HIT, HIT],
    // lift 把徽章整体画到坐标点上方：anchor 下移 -> div 上移 -> 徽章上移
    iconAnchor: [HIT / 2, HIT / 2 + lift],
  })
  PORT_ICON_CACHE.set(key, icon)
  return icon
}

/*
 * 【第 30 轮：港口名（Tooltip）等地图首帧之后再挂】
 *
 * 冷启动剖析（生产包 1440×900，CDP Profiler）里，地图挂载那一个长任务
 * （桌面 114~123ms、4G 109~135ms）中自耗时最大的 JS 函数是 Leaflet 的
 * `_setPosition`（桌面 28.7~29.4ms、4G 12.6~24.4ms）——它来自 Tooltip 的
 * `onAdd → update → _updatePosition`：在 React 刚插完陆地/浅滩/港口 DOM 的同一任务里
 * 读 `offsetWidth` 强制同步布局，把整片刚变脏的子树（8 层 SVG + 标记）当场排一遍。
 * 同一函数在地图稳定后再触发（换缩放/改属性）只要 1~5ms（实测 4.8 / 2.9 / 1.1ms）。
 * 所以把「名字图层」挪到 stage2（与地形/小地图同一拍：地图首帧画出后的下一个宏任务），
 * 初始提交不再包含这次强制布局；代价是首帧只显示港口徽章、港名晚一帧（~16ms）出现，
 * 悬停提示同理。徽章本身仍按时挂载（`.port-marker-icon` 判据不变）。
 */
export function PortMarker({ namesReady = true }: { namesReady?: boolean }) {
  const discoveredPorts = useGameStore((s) => s.discoveredPorts)
  const currentPortId = useGameStore((s) => s.fleet.currentPortId)
  const isSailing = useGameStore((s) => s.fleet.isSailing)
  const setSelectedPortId = useMapStore((s) => s.setSelectedPortId)
  const setActivePanel = useGameStore((s) => s.setActivePanel)
  const discoverPort = useGameStore((s) => s.discoverPort)

  /*
   * 每个港口名写在哪一侧：按"最近的邻居"决定，背离它写。
   * 见 utils/portLabels.ts —— 挨着的港口（塞维利亚/加的斯、伦敦/阿姆斯特丹）
   * 会因此天然分开，不需要碰撞消解。
   * 偏移必须跟着方向走，否则文字会压在图标上。
   */
  const sides = useMemo(() => chooseLabelSides(ports), [])
  /*
   * 拉远到 zoom ≤3 时，20 个港口名会挤成一团（实测 zoom 3 下
   * 「哈瓦那 × 韦拉克鲁斯」重叠 21×12px、「托尔图加 × 圣胡安」17×11px）。
   * 那一级缩放下名字本来也读不动，留着只是噪声。
   * 所以只让**当前所在港口**常显名字，其余港口改成悬停才显示——
   * 信息没有减少，只是把"一直挂着"换成"要的时候出现"。
   * 默认缩放是 5，所以这条只在玩家主动拉远时生效。
   */
  // 只订阅「是否 >3」这个布尔值：每缩放一级都重渲染整组港口（重建图标 + Tooltip.update
  // 强制布局）没必要，只有跨过 3 这一档名字显示规则真正变了才需要重渲染。
  const namesAlwaysOn = useMapStore((s) => s.zoom > 3)
  /*
   * 标签偏移必须按**徽章半径**算，不能用固定 16。
   * 徽章现在按规模 21/26/32（当前港口再 +4），而 Leaflet 的 tooltip 偏移是
   * 相对图标锚点（= 命中框中心）量的：固定 16 会让大港的标签压在徽章上。
   * 留 4px 间隙，读起来是"贴在图钉旁边"而不是"叠在图钉上"。
   */
  const offsetFor = (side: LabelSide, scale: PortScale, isCurrent: boolean, lift = 0): [number, number] => {
    const r = badgeSize(isCurrent, scale) / 2 + 4
    if (side === 'top') return [0, -r - lift]
    if (side === 'bottom') return [0, r]
    if (side === 'left') return [-r - 4, 0]
    return [r + 4, 0]
  }

  return (
    <>
      {ports.map((port) => {
        const isCurrent = port.id === currentPortId
        // 停在这个港时，船会把锚徽整个盖住 -> 徽章上抬让位（见 DOCK_LIFT）
        const dockLift = isCurrent && !isSailing ? DOCK_LIFT : 0
        const side = sides[port.id] ?? 'top'
        const isDiscovered = discoveredPorts.includes(port.id)
        const showDiscoveredMarker = isCurrent || isDiscovered

        // 未发现的港口不渲染任何标记——"未知海域"的位置应当保密，
        // 直到船的瞭望范围（SailingController 的 SIGHT_RANGE）真正看到它
        if (!showDiscoveredMarker) {
          return null
        }

        return (
          <Marker
            key={port.id}
            position={[port.latitude, port.longitude]}
            icon={createPortIcon(isCurrent, portScaleOf(port), dockLift)}
            eventHandlers={{
              click: () => {
                setSelectedPortId(port.id)
                setActivePanel('port')
                discoverPort(port.id)
              },
            }}
          >
            {namesReady && (
            <Tooltip
              direction={side}
              offset={offsetFor(side, portScaleOf(port), isCurrent, dockLift)}
              className="port-tooltip"
              permanent={namesAlwaysOn || isCurrent}
            >
              {/* 港口名是地图上最常被读的字，12px → 13px。
                  当前港口原先用 fontWeight:bold 强调——中文只有 400 字重，
                  那是浏览器合成的假粗体（笔画横向涂抹），在 13px 上会糊。
                  改用"提亮 + 加宽字距"：字距是排印里最干净的强调手段，
                  而且不会改变字形本身。 */}
              <span className="font-serif text-[13px]" style={{
                /*
                 * 【墨字 + 纸色描边，而不是奶油字 + 墨色描边】
                 *
                 * 原来是"奶油字 #f0dfb4 + 深褐 1px 描边"。在深蓝海面上很好，
                 * 但港口大多**骑在海岸线上**，名字总有一侧压在羊皮纸上 ——
                 * 奶油字压奶油纸，实测字 vs 底只有 **1.63:1**，可读性完全靠那圈描边，
                 * 13px 中文的四向 1px 描边会把笔画填满，放大看是一团带边的色块。
                 *
                 * 反过来：墨字 #2b1e0e + 纸色描边 #f5e9cb。
                 *  · 压在羊皮纸上 → 墨对纸 ≈ 8:1，描边只是收边；
                 *  · 压在海面上   → 纸色描边提供亮环，墨字在环内仍然最暗。
                 * 这是纸质地图标注地名的通行做法，两种底色都成立。
                 * 当前港口不用加粗（只有 400 字重，bold 是合成假粗体），
                 * 改用**金色描边 + 字距**表示"你在这里"。
                 */
                color: '#2b1e0e',
                letterSpacing: isCurrent ? '0.08em' : '0.05em',
                /*
                 * 描边只做上下左右四个方向，**不做对角**。
                 * 八向版本在 5 倍放大下是"气泡字"：对角的两份描边把衬线的
                 * 细笔画（横画两端、撇捺收笔）整片糊掉，13px 的中文直接读成
                 * 一团带边的色块。四向 + 一层模糊阴影就够了：模糊负责让字
                 * 从花哨的纸纹里脱开，方向描边负责给深蓝海面上的字一个边界。
                 */
                textShadow: [
                  `1px 0 0 ${isCurrent ? '#f6d684' : '#f5e9cb'}`,
                  `-1px 0 0 ${isCurrent ? '#f6d684' : '#f5e9cb'}`,
                  `0 1px 0 ${isCurrent ? '#f6d684' : '#f5e9cb'}`,
                  `0 -1px 0 ${isCurrent ? '#f6d684' : '#f5e9cb'}`,
                  '0 0 4px rgba(247, 236, 208, 0.75)',
                ].join(', '),
              }}>
                {port.nameCn}
              </span>
            </Tooltip>
            )}
          </Marker>
        )
      })}
      <style>{`
        .port-marker-icon {
          background: none !important;
          border: none !important;
        }
        /*
         * 【为什么把底板整个去掉】
         * 原来港口名是一块深色圆角牌子 + 金色细边 + 一个指向图标的小三角，
         * 那是网页 tooltip 的做法。而这张图上真正像"海图"的文字（大西洋、
         * 加勒比海）是**直接印在纸上**的衬线字，没有任何底板。
         * 两者并排时，港口名看起来像浮在地图上的控件，地名反倒像地图本身。
         * 现在港口名也走"印在图上"：奶油色字 + 深褐描边，没有底板、没有箭头。
         *
         * 【为什么需要描边而不是只用阴影】
         * 港口骑在海岸线上，标签一侧压在陆地（浅米色）、另一侧压在海面（深蓝）。
         * 只靠一种文字颜色，总有一半读不出来：深墨在海上消失，浅奶在陆上发虚。
         * 描边（四向 1px + 对角 1px）同时给两边提供边界对比，
         * 这是纸质地图标注地名的常规做法。
         */
        .port-tooltip {
          background: transparent !important;
          border: none !important;
          border-radius: 0 !important;
          padding: 0 !important;
          box-shadow: none !important;
          white-space: nowrap !important;
        }
        .port-tooltip::before { display: none !important; }
        @keyframes portPulse {
          0%, 100% { transform: scale(1); box-shadow: 0 0 10px rgba(212,168,56,0.7), 0 0 20px rgba(212,168,56,0.3); }
          50% { transform: scale(1.1); box-shadow: 0 0 15px rgba(212,168,56,0.9), 0 0 30px rgba(212,168,56,0.4); }
        }
      `}</style>
    </>
  )
}
