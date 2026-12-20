import { useMemo } from 'react'
import { Marker, Polyline, useMap } from 'react-leaflet'
import L from 'leaflet'
import { buildRhumbNetwork, RHUMB_CENTERS } from '@/utils/rhumbLines'

/**
 * 等角航线网。挂在自定义 rhumbPane(z=380)：
 * **低于** overlayPane(400) 的陆地填充，于是压到陆地上的那半截自动被盖住，
 * 只留海面上的部分——这比"逐条线判断有没有穿过陆地"简单得多，也不会漏。
 */
const RHUMB_PANE = 'rhumbPane'

/**
 * 三圈由近及远的透明度。
 *
 * 【为什么分圈、但档差必须很小】
 * 单条射线通篇同一透明度，末端就是一个硬切；分圈可以让远端淡下去。
 * 但第一版用了 0.10 / 0.07 / 0.04，档差太大：4 倍放大下每条射线的**圈界**
 * 都会露出一道亮度台阶，读起来像"线在中间折了一下"。几何其实完全共线
 * （实测偏离 1.8e-15），那个折角纯粹是透明度的硬跳变造成的错觉。
 * 现在三档只差 0.01~0.013，淡出还在，台阶看不出来了。
 *
 * 【为什么整体这么低】航线网是**底纹**，上面还压着海岸、港口、航路、船。
 */
const BAND_OPACITY = [0.125, 0.11, 0.092]

/**
 * 罗经玫瑰：航线网的**汇聚点**。
 *
 * 【为什么非要有它】没有玫瑰时，那一束射线在屏幕上只是几根斜线，
 * 看起来像划痕或者贴图噪点——因为看不出它们"从哪儿来"。加上玫瑰之后，
 * 眼睛会自动把线读成"从罗经点量出去的方位线"，整片海立刻成了海图。
 * 这是波托兰海图的构图逻辑：先有罗经点，才有线网。
 *
 * 用 divIcon + transform 居中：玫瑰必须骑在经纬点上，
 * 偏半个图标，那些"量出来的方位"在视觉上就不成立了。
 */
function roseIcon() {
  /*
   * 【为什么从「一个 32 角星 + 两个圈」换成真正的波托兰罗经花】
   * 原来那版只有一个轮廓多边形：32 个等色尖角 + 两道圆环，低倍看像一个齿轮。
   * 古海图上的罗经花是**明暗分半的 16 方位星**：主方位（N/E/S/W）最长、
   * 半方位次之、间方位最短，每个尖角由中心到尖顶分成一亮一暗两半，
   * 外面套一圈刻度环 —— 形状里自带"量方位"的语义。
   *
   * 全部用半透明海蓝（#a8c6dc）+ 一点点暖金（北向）画：它是**底纹**，
   * 压在航线网之上、陆地之下，不能比港口名或航路更抢眼。
   */
  const S = 140
  const c = S / 2
  const pt = (a: number, r: number) => `${(c + Math.cos(a) * r).toFixed(2)},${(c + Math.sin(a) * r).toFixed(2)}`

  // 16 方位：主方位(i%4==0)最长，半方位(i%2==0)次之，间方位最短
  let paths = ''
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 - Math.PI / 2
    const prime = i % 4 === 0
    const half = i % 2 === 0
    const r = prime ? 60 : half ? 44 : 30
    const shoulder = half ? 6.2 : 4.6
    const spread = half ? 0.155 : 0.115
    const tip = pt(a, r)
    const sl = pt(a - spread, shoulder)
    const sr = pt(a + spread, shoulder)
    const lit = prime ? 0.28 : half ? 0.17 : 0.10
    const dark = prime ? 0.08 : half ? 0.05 : 0.03
    // 左半（受光）与右半（背光）各一个三角
    paths += `<path d="M${c},${c} L${sl} L${tip} Z" fill="#a8c6dc" fill-opacity="${lit}" />`
    paths += `<path d="M${c},${c} L${tip} L${sr} Z" fill="#06121c" fill-opacity="${dark}" />`
    paths += `<path d="M${c},${c} L${sl} L${tip} L${sr} Z" fill="none" stroke="#a8c6dc" stroke-width="${prime ? 0.75 : 0.5}" opacity="${prime ? 0.58 : 0.42}" stroke-linejoin="round" />`
  }

  // 北向：尖顶外一颗小菱形（暖金，整张图里唯一的暖色点）
  const northTip = pt(-Math.PI / 2, 66)
  const northL = pt(-Math.PI / 2 - 0.085, 62)
  const northR = pt(-Math.PI / 2 + 0.085, 62)
  const northCore = pt(-Math.PI / 2, 62)

  // 刻度环：外圈 32 道短刻度（每 11.25° 一道），主方位那道略长
  let ticks = ''
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2 - Math.PI / 2
    const inner = i % 4 === 0 ? 62.5 : 64
    const cos = Math.cos(a)
    const sin = Math.sin(a)
    ticks += `<line x1="${(c + cos * inner).toFixed(2)}" y1="${(c + sin * inner).toFixed(2)}" x2="${(c + cos * 66).toFixed(2)}" y2="${(c + sin * 66).toFixed(2)}" stroke="#a8c6dc" stroke-width="${i % 4 === 0 ? 0.9 : 0.55}" opacity="${i % 4 === 0 ? 0.5 : 0.3}" />`
  }

  const html = `<div style="transform:translate(-50%,-50%)">
    <svg width="${S}" height="${S}" viewBox="0 0 ${S} ${S}" xmlns="http://www.w3.org/2000/svg">
      <circle cx="${c}" cy="${c}" r="64" fill="none" stroke="#a8c6dc" stroke-width="0.9" opacity="0.5" />
      <circle cx="${c}" cy="${c}" r="58" fill="none" stroke="#a8c6dc" stroke-width="0.5" opacity="0.28" />
      ${ticks}
      ${paths}
      <path d="M${northTip} L${northR} L${northCore} L${northL} Z" fill="#e2c98d" fill-opacity="0.55" stroke="#e2c98d" stroke-width="0.5" opacity="0.75" />
      <circle cx="${c}" cy="${c}" r="3.4" fill="#0d1a26" fill-opacity="0.35" stroke="#a8c6dc" stroke-width="0.9" opacity="0.75" />
      <circle cx="${c}" cy="${c}" r="1.2" fill="#e2c98d" fill-opacity="0.55" />
    </svg>
  </div>`

  return L.divIcon({ html, className: 'rhumb-rose-icon', iconSize: [0, 0], iconAnchor: [0, 0] })
}

export default function RhumbLines() {
  const map = useMap()

  /*
   * 【必须在渲染期就把 pane 建好，不能放进 useEffect】
   * 第一版在 useEffect 里 createPane，结果整张地图崩在
   * `Cannot read properties of undefined (reading '_removePath')`：
   * 子组件的 Polyline 在**父组件渲染时**就创建了，那时 pane 还不存在，
   * Leaflet 拿不到这个 pane 的 renderer，等到卸载/重绘时就报 _removePath。
   * useMemo 在渲染期间同步执行、且早于子元素创建，正好卡在这个顺序上。
   * 阻塞点写在这里，免得以后有人"顺手把它挪回 effect 里更干净"。
   */
  const paneReady = useMemo(() => {
    if (!map.getPane(RHUMB_PANE)) {
      const pane = map.createPane(RHUMB_PANE)
      pane.style.zIndex = '380'
      // 装饰层不接指针事件，否则会挡住"点海面出航"
      pane.style.pointerEvents = 'none'
    }
    return !!map.getPane(RHUMB_PANE)
  }, [map])

  const rings = useMemo(() => RHUMB_CENTERS.map((c) => buildRhumbNetwork(c)), [])
  const icon = useMemo(() => roseIcon(), [])

  if (!paneReady) return null

  return (
    <>
      {rings.map((bandList, ci) =>
        bandList.map((ring, bi) => (
          <Polyline
            key={`rhumb-${ci}-${bi}`}
            positions={ring}
            pane={RHUMB_PANE}
            interactive={false}
            pathOptions={{
              color: '#9fc0d8',
              weight: 1,
              opacity: BAND_OPACITY[bi] ?? 0.072,
              // 长方形接头会在交叉点堆出深色小结，圆接头才像锉出来的刻线
              lineCap: 'round',
              lineJoin: 'round',
            }}
          />
        )),
      )}
      {RHUMB_CENTERS.map((c, i) => (
        <Marker key={`rose-${i}`} position={c} icon={icon} interactive={false} keyboard={false} />
      ))}
      <style>{`
        .rhumb-rose-icon { background: none !important; border: none !important; }
      `}</style>
    </>
  )
}
