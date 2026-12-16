import * as THREE from 'three'
import {
  COAST_HIDE_BEHIND_DEG, coastLayout, coastScenePos, hash01, ridgeHeightAt, ridgeHeights, wrapDeg,
  type CoastSighting,
} from './deckCoast'
import { texFrom } from './shipTextures'

/**
 * 船上视角的"近岸"：一条山脊剪影 + 一座灯塔 + 沿岸窗光 + 几个礁石。
 *
 * 【来源】灯塔的构图（岩基 + 塔身 + 发光舱室 + 加法光晕 + 两片交叉渐变面片做光束）
 * 取自用户另一个项目的 `harbor.js`；山脊与窗光是这里新写的——那个项目是固定机位
 * 的小岛，我们这边岸线要能随船位换边、随距离变景别。
 *
 * 【为什么山脊用 MeshBasicMaterial 而不是等月亮打光】夜里的岸是背光的：平行光从
 * 月亮（船头方向）打过来，岸朝镜头这一面全在阴影里，只吃环境光就是一块纯黑。
 * 这里改成"顶点色 × 昼夜系数"，颜色直接跟地平线色走，于是岸永远像**空气里的剪影**，
 * 而不是一块贴上去的黑板。
 */

function buildRidgeGeometry(segments: number): THREE.BufferGeometry {
  const pos: number[] = []
  const col: number[] = []
  const idx: number[] = []
  /*
   * 五排色带：湿沙 → 干沙 → 草坡 → 灌丛 → 树线。
   * 三排那次在 30 单位的距离上读成了"三条横纹蛇皮"（实测截图）—— 色带太宽、
   * 层间没有过渡。排数加到五、且越往上越窄，才像坡面而不是等高线。
   */
  const BANDS: readonly [number, [number, number, number]][] = [
    [0.0, [0.46, 0.49, 0.44]],
    [0.16, [0.7, 0.7, 0.58]],
    /*
     * 草坡 1.02/1.06/0.94 → 0.86/0.86/0.64。
     * 【为什么非压不可】原来那条是近白的黄绿，乘上天光之后在屏幕上是一片
     * **亮绿平涂**（右侧岸占画面 8%，与白墙红瓦抢视线，也是"贴纸感"的来源）。
     * 真实的地中海夏日山坡是干草黄绿（南欧的草在 6 月就黄了），蓝分量压到 0.64
     * 之后，岸从"草坪"变成"旱地"，白墙才显出来。
     */
    [0.46, [0.86, 0.86, 0.64]],
    [0.74, [0.7, 0.74, 0.54]],
    [1.0, [0.55, 0.61, 0.5]],
  ]
  const ROWS = BANDS.length
  const heights = ridgeHeights(segments)
  for (let i = 0; i <= segments; i++) {
    const u = i / segments
    const x = u - 0.5
    const h = heights[i]
    // 每段的横向色差：同一层里也有一块块深浅（草地/裸岩/树丛）
    const patch = 0.9 + 0.12 * hash01(i * 5.3 + 7)
    for (let r = 0; r < ROWS; r++) {
      const [t, c] = BANDS[r]
      pos.push(x, h * t, 0.06 - 0.11 * t)
      col.push(c[0] * patch, c[1] * patch, c[2] * patch)
    }
    if (i < segments) {
      const a = i * ROWS
      for (let r = 0; r < ROWS - 1; r++) {
        idx.push(a + r, a + r + 1, a + ROWS + r, a + r + 1, a + ROWS + r + 1, a + ROWS + r)
      }
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  return geo
}

/** 加法光晕贴图（与港口灯火同一套写法：内核占半径 1/3，中段够亮） */
function makeGlowTexture(): THREE.Texture {
  const S = 64
  const c = document.createElement('canvas')
  c.width = S
  c.height = S
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2)
  grad.addColorStop(0, 'rgba(255,252,240,1)')
  grad.addColorStop(0.20, 'rgba(255,244,214,1)')
  grad.addColorStop(0.40, 'rgba(255,226,168,0.82)')
  grad.addColorStop(0.64, 'rgba(255,204,136,0.30)')
  grad.addColorStop(1, 'rgba(255,180,110,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, S, S)
  return texFrom(c)
}

/** 灯塔光束贴图：沿 +x 由亮到透明，上下两端软收（比圆锥更像体积光） */
function makeBeamTexture(): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 64
  const g = c.getContext('2d')!
  const h = g.createLinearGradient(0, 0, 256, 0)
  h.addColorStop(0, 'rgba(255,238,204,1)')
  h.addColorStop(0.20, 'rgba(255,216,158,0.62)')
  h.addColorStop(0.58, 'rgba(255,192,122,0.16)')
  h.addColorStop(1, 'rgba(255,172,96,0)')
  g.fillStyle = h
  g.fillRect(0, 0, 256, 64)
  g.globalCompositeOperation = 'destination-in'
  const v = g.createLinearGradient(0, 0, 0, 64)
  v.addColorStop(0, 'rgba(0,0,0,0)')
  v.addColorStop(0.26, 'rgba(0,0,0,1)')
  v.addColorStop(0.74, 'rgba(0,0,0,1)')
  v.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = v
  g.fillRect(0, 0, 256, 64)
  return texFrom(c)
}

/*
 * 岸的颜色：写成 hex，让 three 走 sRGB→线性。
 * 【为什么不能用"线性 0.3 的灰"】`Color.setRGB(0.3,...)` 是**线性**值，显示出来
 * 约 0.58（148/255）—— 第一版的海岸就是这样一块浅灰白，像纸上贴的纸片。
 * 目标是"白天 90/255 左右的暗绿灰、夜里 30/255 的近黑"，那对应的线性值只有
 * 0.09 与 0.012。写 hex 就不用自己算这个换算。
 */
const RIDGE_DAY = new THREE.Color(0x5c6b53)
const RIDGE_NIGHT = new THREE.Color(0x0a0e12)
const ROCK_DAY = new THREE.Color(0x45483f)
const ROCK_NIGHT = new THREE.Color(0x07090b)
const TOWER_DAY = new THREE.Color(0xb8b9b0)
const TOWER_NIGHT = new THREE.Color(0x181b1e)

export interface DeckCoast {
  group: THREE.Group
  /** null = 看不见（远洋） */
  setSighting(s: CoastSighting | null): void
  /**
   * 每帧：night 0..1；horizon 做大气透视（远岸往天色里退）；
   * fogK 0..1 + fogColor：浓雾时岸线要**真的淡出**（否则"能见度 100 米"的
   * 时候 7 海里外的灯塔还清清楚楚，与文字读数自相矛盾）。
   */
  update(t: number, night: number, horizon: THREE.Color, fogK: number, fogColor: THREE.Color): void
  dispose(): void
}

export function createDeckCoast(): DeckCoast {
  const group = new THREE.Group()
  group.name = 'deck-coast'
  /*
   * 【group 永远 visible；可见性只切 inner（第 13 轮）】
   * 灯塔的点光挂在 group 上、**不放进 inner** —— three 的光源表是按
   * `scene.traverseVisible` 收的：group 一隐藏，这盏灯就从光源表里消失，
   * `numPointLights` 从 5 变回 4，**场景里每个材质的 program key 都跟着变**，
   * 于是"岸进视野"那一帧要把甲板 69 个 program 全部重新编译（实测航行中
   * 切到近岸：1 次 860ms 长任务，programs 43 → 69）。
   * 灯永远在场（隐藏时 intensity=0），program key 里的灯光数就再也不变。
   */
  const inner = new THREE.Group()
  inner.name = 'deck-coast-visual'
  inner.visible = false
  group.add(inner)

  const ridgeGeo = buildRidgeGeometry(72)
  const ridgeMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 1,
  })
  const ridge = new THREE.Mesh(ridgeGeo, ridgeMat)
  inner.add(ridge)

  /*
   * ---- 滩线（碎浪）----
   * 陆地剪影直接切进海面会读作"贴上去的纸"：真实的岸在水线处总有一条浅色浪线，
   * 正是它把"岸"和"水面"缝在一起。用山脊几何的水线顶点画一条线，
   * 于是它天然跟着海岸起伏，不需要第二份数据。
   */
  /*
   * 三条平行线而不是一条：LineBasicMaterial 的线宽在多数 WebGL 实现里恒为 1px，
   * 一条线在 24 单位外只剩"海面上的一道亮痕"，读不出宽度。三条错开 0.012 单位，
   * 加起来约 3px，才有"浪带"的感觉；代价是 3 次 draw call（可以接受）。
   */
  const linePos: number[] = []
  for (let k = 0; k < 3; k++) {
    for (let i = 0; i <= 72; i++) {
      const u = i / 72
      linePos.push(u - 0.5, 0.006 + k * 0.004, 0.055 + k * 0.014)
    }
  }
  const foamGeo = new THREE.BufferGeometry()
  foamGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePos, 3))
  const foamMat = new THREE.LineBasicMaterial({
    /*
     * 滩线亮度 0.62/0.35 → 0.5/0.16：去掉天空的双重 sRGB 编码之后，这几条用加法
     * 混合的白线相对亮了一档，远看像沿岸挂了一条断断续续的白栅栏（实测截图）。
     * 碎浪本来就该是"隐约一线"，不是硬线。
     */
    color: new THREE.Color(0.5, 0.55, 0.58),
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const foamLine = new THREE.Line(foamGeo, foamMat)
  inner.add(foamLine)

  /*
   * ---- 山脊上的月光轮廓 ----
   * 夜里岸就是一块纯黑剪影，与夜空几乎没有边界（实测截图：岸"消失"了，只剩窗光
   * 和灯塔悬在黑暗里）。真实的夜里，山脊会被月光勾出一条细边 —— 极弱的一条线，
   * 但它让"岸在哪里"重新成立，而且不破坏剪影的暗。
   * 用加法混合 + 只随夜色淡入，白天完全不出现。
   */
  const rimGeo = new THREE.BufferGeometry()
  {
    const hs = ridgeHeights(72)
    const pts: number[] = []
    for (let i = 0; i < hs.length; i++) pts.push(i / 72 - 0.5, hs[i], -0.05)
    rimGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
  }
  const rimMat = new THREE.LineBasicMaterial({
    // 0.42/0.52/0.62 时它像沿着岸拉了一根灰色电线；压到 0.26/0.33/0.42 才只是"月光的边"
    color: new THREE.Color(0.26, 0.33, 0.42),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const rim = new THREE.Line(rimGeo, rimMat)
  rim.name = 'deck-coast-rim'
  inner.add(rim)

  /*
   * ---- 岸上的树 ----
   *
   * 【为什么要有】远岸只要一条色带就够了，但船**开近**（7 海里以内）时，岸上
   * 什么都没有，读作"一块绿坡" —— 玩家看不到任何可以判断远近的实物。
   * 树是海岸上最直观的尺度参照：一棵树的高度、成片的疏密，让人立刻知道"岸有多大"。
   *
   * 【为什么用 InstancedMesh】160 棵树逐个 Mesh 就是 160 次 draw call；实例化之后
   * 只有 1 次。它们全是同一个锥体（用不着各自不同），只差位置与缩放。
   */
  /*
   * 两种树：
   *   cypress（锥形）：地中海柏/松的窄剪影，高而瘦；
   *   pine（扁圆顶）：伞松的树冠，矮而宽。
   * 【为什么要两种】全是同一种锥体时，一排树在屏幕上是**同一个形状重复几十次**，
   * 而且它们全站在脊线上、间距均匀 —— 这是整幅画面里最明显的"程序生成"痕迹。
   * 两种剪影（尖的、圆的）+ 成丛成片（有疏有密）立刻把这条规律打散。
   */
  const TREES = 96
  const PINES = 54
  const treeGeo = new THREE.ConeGeometry(1, 1, 6)
  // 扁圆顶：二十面体压扁一半，正面看是"伞松"的团块树冠（6 个面够远看）
  const pineGeo = new THREE.IcosahedronGeometry(1, 0)
  // 树的颜色跟山脊的树线接近，夜里一起变暗（不做光照：远处的小树不需要明暗）
  const treeMat = new THREE.MeshBasicMaterial({ color: 0x2a3326 })
  const trees = new THREE.InstancedMesh(treeGeo, treeMat, TREES)
  trees.name = 'deck-coast-trees'
  trees.frustumCulled = false
  inner.add(trees)
  const pineMat = new THREE.MeshBasicMaterial({ color: 0x33402a })
  const pines = new THREE.InstancedMesh(pineGeo, pineMat, PINES)
  pines.name = 'deck-coast-pines'
  pines.frustumCulled = false
  inner.add(pines)
  const treeSpots: { u: number, t: number, h: number, w: number, pine: boolean }[] = []
  {
    // 用固定种子撒点：每次启动同一片林子（船在动、岸已定，树不该跳来跳去）
    /*
     * 【树必须长在**脊线上**】第一版把树撒在坡面中部（t 0.52~0.94）、高 0.16~0.46，
     * 结果一颗都看不见：远岸的树是靠**打破天际线**才被认出来的，长在坡面中间
     * 只是一块和草地同色的斑点（实测截图：岸还是那条光滑的绿坡）。改成 60% 站在
     * 脊线上（t 0.9~1.0，会突出轮廓）、40% 在坡中，并且整体加大到 0.3~0.9，
     * 颜色也压得更深，才读得出"岸上有林子"。
     */
    /*
     * 【成丛，不是等距】原来的 u 是 `0.06 + 0.88·hash01(k)` —— 均匀随机，
     * 屏幕上是**等间距的一排**。改成 9 丛：每丛一个中心 u、一个 ±0.02~0.07 的
     * 半径、5~13 棵，丛与丛之间留出**空档**（真实的海岸就是一丛一丛的）。
     * 再加 8 棵孤树填在空档里（不然空档太齐，像被人扫过）。
     */
    const addTree = (u: number, k: number, pine: boolean) => {
      const onRidge = hash01(k * 2.9 + 7) < 0.72
      const t = onRidge ? 0.88 + 0.12 * hash01(k * 7.9 + 5) : 0.5 + 0.34 * hash01(k * 7.9 + 5)
      const h = pine
        ? (onRidge ? 0.22 + 0.16 * hash01(k * 11.3 + 9) : 0.16 + 0.1 * hash01(k * 11.3 + 9))
        : (onRidge ? 0.34 + 0.52 * hash01(k * 11.3 + 9) : 0.2 + 0.24 * hash01(k * 11.3 + 9))
      const w = pine ? 1.5 + 1.1 * hash01(k * 5.1 + 3) : 0.6 + 0.6 * hash01(k * 5.1 + 3)
      treeSpots.push({ u: Math.min(0.985, Math.max(0.015, u)), t, h, w, pine })
    }
    let k = 0
    for (let g = 0; g < 9 && k < TREES + PINES - 8; g++) {
      const cu = 0.07 + 0.86 * hash01(g * 4.1 + 1)
      const spread = 0.018 + 0.05 * hash01(g * 6.3 + 2)
      const n = 4 + Math.floor(9 * hash01(g * 8.7 + 3))
      for (let j = 0; j < n && k < TREES + PINES - 8; j++, k++) {
        const u = cu + (hash01(k * 3.7 + 11) - 0.5) * spread * 2
        // 每丛里约 1/3 是伞松（真实的海岸林是混的，但柏树占多数）
        addTree(u, k, hash01(k * 13.1 + 17) < 0.34)
      }
    }
    // 孤树：填在丛与丛之间
    for (let j = 0; j < 8 && k < TREES + PINES; j++, k++) {
      addTree(0.05 + 0.9 * hash01(k * 6.9 + 23), k, hash01(k * 9.7 + 29) < 0.4)
    }
  }

  /*
   * ---- 水线边的礁石 ----
   * 岸与海之间如果是一条干净的直线，读作"纸剪的岸"。几块露出水面的黑石头
   * 把两者缝在一起 —— 它们也提供近岸的尺度参照（石头比树更贴近水面）。
   */
  const shoreMat = new THREE.MeshBasicMaterial({ color: 0x22262b, transparent: true })
  const rocksShore: THREE.Mesh[] = []
  for (let k = 0; k < 7; k++) {
    const r = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 0), shoreMat)
    r.name = 'deck-shore-rock'
    inner.add(r)
    rocksShore.push(r)
  }

  /*
   * ---- 灯塔 ----
   * 单独一个 group，位置在岸线靠海一侧（z 略小），高度由 coastLayout 给。
   * 它的岩基比塔身宽，才能在剪影上读成"塔站在石头上"。
   */
  const tower = new THREE.Group()
  inner.add(tower)

  const rockMat = new THREE.MeshBasicMaterial({ color: 0x11161c, transparent: true })
  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 0), rockMat)
  rock.scale.set(0.30, 0.15, 0.24)
  tower.add(rock)

  const wallMat = new THREE.MeshBasicMaterial({ color: 0x2b3038, transparent: true })
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.135, 1, 10), wallMat)
  wall.position.y = 0.5
  tower.add(wall)

  // 舱室：真正的发光体（不受光照影响，直接给亮色）
  const LAMP_DAY = new THREE.Color(0.55, 0.5, 0.42)
  const LAMP_NIGHT = new THREE.Color(2.6, 1.9, 1.1)
  const lampMat = new THREE.MeshBasicMaterial({ color: LAMP_NIGHT.clone(), transparent: true })
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.12, 0.09, 10), lampMat)
  lamp.position.y = 1.03
  tower.add(lamp)

  /*
   * 灯塔不能只是一根柱子加个盖（放大看就是一根插着黄饼的圆柱，实测）。
   * 补三件小东西就成"塔"：观景廊（一圈挑出的栏杆）、灯室（比塔身细一点的玻璃罩）、
   * 锥顶，再给塔身一道深色箍 —— 它们加起来不到 10 行，但剪影立刻可读。
   */
  {
    const gallery = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.02, 12), wallMat)
    gallery.position.y = 0.955
    tower.add(gallery)
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.06, 0.008), wallMat)
      post.position.set(Math.cos(a) * 0.142, 0.99, Math.sin(a) * 0.142)
      tower.add(post)
    }
    const rail = new THREE.Mesh(new THREE.TorusGeometry(0.142, 0.006, 4, 14), wallMat)
    rail.rotation.x = Math.PI / 2
    rail.position.y = 1.018
    tower.add(rail)
    // 灯室：比塔身细，玻璃罩本身用灯材质（夜里就是光源）
    const lanternRoom = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.104, 0.11, 10), lampMat)
    lanternRoom.position.y = 1.035
    tower.add(lanternRoom)
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.125, 0.1, 10), wallMat)
    roof.position.y = 1.135
    tower.add(roof)
    // 塔身一道深色箍（红白相间的灯塔在远处只是"一道深色"）
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.102, 0.06, 10), rockMat)
    band.position.y = 0.62
    tower.add(band)
  }

  const glowTex = makeGlowTexture()
  const haloMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: new THREE.Color(1.7, 1.25, 0.75),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0.9,
    fog: false,
    toneMapped: false,
  })
  const halo = new THREE.Sprite(haloMat)
  halo.position.y = 1.04
  halo.scale.set(4, 4, 1)
  tower.add(halo)

  const beamTex = makeBeamTexture()
  const beamMat = new THREE.MeshBasicMaterial({
    map: beamTex,
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    toneMapped: false,
  })
  const beamGeo = new THREE.PlaneGeometry(1.9, 0.2, 1, 1)
  beamGeo.translate(0.95, 0, 0)
  const beam = new THREE.Group()
  beam.name = 'deck-beam'
  beam.position.y = 1.03
  // 两片交叉：单片面片在侧视时会变成一条线
  const beamA = new THREE.Mesh(beamGeo, beamMat)
  const beamB = new THREE.Mesh(beamGeo, beamMat)
  beamB.rotation.x = Math.PI / 2
  // 抬一点仰角：水平的白光会被读成"画面上的划痕"，斜着才像扫过海面的光束
  beamA.rotation.z = 0.05
  beamB.rotation.z = -0.05
  beam.add(beamA, beamB)
  tower.add(beam)

  /*
   * 灯塔的点光：只在近处开（远处那点光对画面没贡献，却要占一盏灯的计算）。
   * 挂 `group` 不挂 `tower` —— 它必须在 `inner` 隐藏时仍留在光源表里（见 group 顶部注释）；
   * 位置由 setSighting 按塔的景别抄一份（塔在 inner 里，带自己的 position/scale）。
   */
  const lampLight = new THREE.PointLight(0xffb066, 0, 60, 2)
  group.add(lampLight)

  /*
   * ---- 沿岸窗光 ----
   * 一排小暖点。它们是"这里有人住"的证据，也是远景里唯一能读出岸线走向的东西
   * （夜里山脊只剩一条黑边，靠这排灯才知道岸往哪边延伸）。
   */
  const WINDOW_N = 46
  const winGeo = new THREE.BufferGeometry()
  const winPos = new Float32Array(WINDOW_N * 3)
  for (let i = 0; i < WINDOW_N; i++) {
    const u = (i + 0.5) / WINDOW_N
    /*
     * 【为什么要"熄灭"一部分】等距排开的 46 个亮点读作"一串小灯泡"，不是村落。
     * 真实海岸的灯火是**几处聚落**，中间隔着黑的一段。这里用 hash 数量级地
     * 抽掉 45%，再给位置加抖动，剩下的自然聚成三五处。
     * 熄灭用"把 y 挪到 −100"（与港口灯火未发现时同一手法），不重建 buffer。
     */
    const lit = hash01(i * 3.7 + 5) > 0.35
    const cluster = 0.55 + 0.45 * Math.sin(u * 21.7)
    winPos[i * 3] = u - 0.5 + (hash01(i * 11.3) - 0.5) * 0.006
    /*
     * 【高度与 z 都是量出来的】第一版取 y=0.12~0.33、z=0.04（乘缩放后 z=0.27）：
     * 而岸线是一个斜平面（水线 z=+0.4、脊线 z=−0.33），在 z=0.27 处的表面高度
     * 约 0.19 —— 窗光正好埋在坡面以下，一个都看不到（探针量过包围盒才明白，
     * 屏幕上只会显示"岸边没有灯"）。
     * 第二次改：z 放到**海侧**（负值 = 更靠近相机）。岸是斜平面，把灯放在 z 更大
     * （更远）的一侧时，同一屏幕位置上坡面比它更近，深度测试直接把它裁掉 ——
     * 中间那一段一个点都看不见，只有两端（岸脊被 edgeFade 压平的地方）剩下两三个。
     */
    winPos[i * 3 + 1] = lit ? 0.26 + 0.26 * hash01(i * 5.3) * cluster : -100
    winPos[i * 3 + 2] = -0.07
  }
  winGeo.setAttribute('position', new THREE.BufferAttribute(winPos, 3))
  const winMat = new THREE.PointsMaterial({
    map: glowTex,
    color: new THREE.Color(1.5, 1.05, 0.6),
    size: 1,
    sizeAttenuation: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0,
    fog: false,
    toneMapped: false,
  })
  const windows = new THREE.Points(winGeo, winMat)
  windows.frustumCulled = false
  inner.add(windows)

  /* ---- 礁石：水线外的几块暗石，给岸线一点"深度前哨" ---- */
  const rocks: THREE.Mesh[] = []
  for (let i = 0; i < 5; i++) {
    const m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.5, 0), rockMat)
    m.position.set(-0.42 + 0.21 * i + 0.05 * hash01(i * 9.1), -0.02, 0.14 + 0.2 * hash01(i * 4.4))
    m.scale.set(0.6 + hash01(i * 2.2) * 0.8, 0.4 + hash01(i * 6.6) * 0.5, 0.7)
    m.rotation.y = hash01(i) * 6.28
    inner.add(m)
    rocks.push(m)
  }

  let lastPort = -1
  let cur: CoastSighting | null = null
  let layout = coastLayout(0)

  /*
   * 光束扫掠：灯塔的光是转的。
   * 【为什么值得做】静态的两片交叉面片在夜里就是"贴着塔的一道亮痕"，看两秒就死；
   * 让它绕塔轴慢慢转（约 12 秒一圈），画面立刻有"有人在守着这片海"的意思，
   * 而且转动时两条光带交替正对镜头，亮度会自然呼吸 —— 不用额外做动画曲线。
   */
  const BEAM_RAD_PER_SEC = (Math.PI * 2) / 12

  return {
    group,
    setSighting(s) {
      cur = s
      if (!s) {
        inner.visible = false
        lampLight.intensity = 0
        lastPort = -1
        return
      }
      /*
       * 岸在正后方时不画：视野里本来就看不到，硬画一块会变成"前方凭空出现陆地"。
       * HUD 仍然报方位与距离（文字说"正后方 6 海里"，画面没有岸——不矛盾）。
       */
      if (Math.abs(wrapDeg(s.relBearingDeg)) > COAST_HIDE_BEHIND_DEG) {
        inner.visible = false
        lampLight.intensity = 0
        lastPort = -1
        return
      }
      inner.visible = true
      layout = coastLayout(s.presence)
      const { x, z } = coastScenePos(s.relBearingDeg, layout.radius)
      group.position.set(x, 0, z)
      // 不旋转：岸是一条横带，转过去会把长边转成竖边（见 deckCoast 的注释）
      group.rotation.y = 0

      ridge.scale.set(layout.width, layout.ridgeHeight, layout.width * 0.14)
      rim.scale.copy(ridge.scale)
      // 灯塔：放在岸线偏一侧（正中会挡住船），高度随景别
      const tw = layout.towerHeight
      tower.position.set(layout.width * 0.1, 0, layout.width * 0.02)
      /*
       * 【为什么塔身几何一开始就建得瘦，而不是在这里做非均匀缩放】
       * 试过 `scale.set(tw*0.26, tw, tw*0.26)`：塔身比例对了，但**光晕 sprite
       * 被父级的非均匀矩阵拉成一条竖带**（截图里塔顶冲出一道直通天顶的白光）。
       * Sprite 永远面向相机，它的 4 个顶点用父级矩阵变换，非均匀缩放必然扭曲。
       * 所以塔身半径写在几何里（底 0.135 / 顶 0.085，高 1 → 高宽比约 7:1），
       * 这里只做均匀缩放，sprite 与光束都不会变形。
       */
      tower.scale.setScalar(tw)
      // 灯在塔顶（塔局部 y=1.03，随 tw 缩放）：lampLight 挂在 group 上，得自己抄一遍
      lampLight.position.set(tower.position.x, 1.03 * tw, tower.position.z)
      /*
       * 0.52 → 0.38：夜里那个光晕被后处理的辉光再放大一次，整块变成一只大黄盘
       * （实测截图：灯塔顶上顶着一轮"第二个太阳"，比灯还抢眼）。
       */
      halo.scale.set(tw * 0.38, tw * 0.38, 1)
      beam.scale.setScalar(tw)
      windows.scale.set(layout.width, layout.ridgeHeight, layout.width * 0.14)
      foamLine.scale.set(layout.width, 1, 1)

      /*
       * 树与礁石的位置随景别重算（岸的宽度/高度每次 setSighting 都可能不同）。
       * 树高用**同一份高度剖面**插值，所以它们一定落在坡面上 —— 不会浮空、不会埋进去。
       */
      {
        const depth = layout.width * 0.14
        const m = new THREE.Matrix4()
        const zeroM = new THREE.Matrix4().makeScale(0, 0, 0)
        let ti = 0
        let pi = 0
        for (let k = 0; k < treeSpots.length; k++) {
          const sp = treeSpots[k]
          // 与山脊几何共用同一份高度剖面：树一定落在坡面上
          const y = ridgeHeightAt(sp.u) * layout.ridgeHeight * sp.t
          const x = (sp.u - 0.5) * layout.width
          const z = (0.06 - 0.11 * sp.t) * depth - 0.02 * depth
          if (sp.pine) {
            /*
             * 伞松：扁圆顶。二十面体是**以中心为原点**的球，所以要把球心抬到
             * `y + 0.30·h`（半高约 0.375·h），树冠才坐在地上而不是埋一半。
             */
            m.makeScale(sp.w * 0.12, sp.h * 0.75, sp.w * 0.12)
            m.setPosition(x, y + sp.h * 0.30, z)
            pines.setMatrixAt(pi++, m)
          } else {
            m.makeScale(sp.w * 0.13, sp.h, sp.w * 0.13)
            m.setPosition(x, y, z)
            trees.setMatrixAt(ti++, m)
          }
        }
        for (let i = ti; i < TREES; i++) trees.setMatrixAt(i, zeroM)
        for (let i = pi; i < PINES; i++) pines.setMatrixAt(i, zeroM)
        trees.instanceMatrix.needsUpdate = true
        pines.instanceMatrix.needsUpdate = true
        for (let k = 0; k < rocksShore.length; k++) {
          const u = 0.14 + 0.72 * hash01(k * 13.7 + 2)
          const sc = 0.16 + 0.30 * hash01(k * 9.3 + 4)
          const r = rocksShore[k]
          r.position.set((u - 0.5) * layout.width, -0.02 + 0.10 * hash01(k * 7.1), 0.075 * depth + 0.02 * depth * hash01(k * 3.3))
          r.scale.set(sc * 1.5, sc * 0.8, sc)
          r.rotation.y = hash01(k * 5.9) * Math.PI
        }
      }
      // 窗光尺寸按景别给（远处要让点可见，否则整排灯消失）
      winMat.size = Math.max(0.55, layout.radius * 0.011)
      for (const r of rocks) r.scale.multiplyScalar(1)
      lampLight.distance = layout.radius * 0.55
      lastPort = s.port.id
      void lastPort
    },
    update(t, night, horizon, fogK, fogColor) {
      if (!cur) return
      beam.rotation.y = t * BEAM_RAD_PER_SEC
      /*
       * 岸色：白天偏绿的暗调，夜里几乎是黑的（比夜空更深，读作剪影）。
       * 再用 horizon 做大气透视——远岸往天色里退，近岸保留自身颜色。
       */
      const far = Math.min(1, Math.max(0, (layout.radius - 42) / 16))
      ridgeMat.color.copy(RIDGE_NIGHT).lerp(RIDGE_DAY, 1 - night)
      ridgeMat.color.lerp(horizon, 0.30 * far)
      rockMat.color.copy(ROCK_NIGHT).lerp(ROCK_DAY, 1 - night)
      rockMat.color.lerp(horizon, 0.26 * far)
      // 岸树与礁石跟着一起退到天色里（否则远岸的树是"贴在雾上的黑点"）
      treeMat.color.copy(RIDGE_NIGHT).lerp(RIDGE_DAY, 1 - night).multiplyScalar(0.42)
      // 伞松比柏树亮一档（阔叶树冠的受光面积更大），夜里同样压暗
      pineMat.color.copy(RIDGE_NIGHT).lerp(RIDGE_DAY, 1 - night).multiplyScalar(0.50)
      treeMat.color.lerp(horizon, 0.30 * far)
      shoreMat.color.copy(ROCK_NIGHT).lerp(ROCK_DAY, 1 - night)
      shoreMat.color.lerp(horizon, 0.26 * far)
      wallMat.color.copy(TOWER_NIGHT).lerp(TOWER_DAY, 1 - night)
      wallMat.color.lerp(horizon, 0.22 * far)

      /*
       * 雾：颜色退到雾色 + 整体降不透明度。
       * 只退颜色不够 —— 浓雾里岸的**边缘**也不该清楚，所以两个一起做。
       */
      const fog = Math.min(1, Math.max(0, Number.isFinite(fogK) ? fogK : 0))
      if (fog > 0.01) {
        const k = fog * 0.92
        ridgeMat.color.lerp(fogColor, k * 0.85)
        rockMat.color.lerp(fogColor, k * 0.9)
        wallMat.color.lerp(fogColor, k * 0.8)
        /*
         * 1.05 而不是 0.75：岸线几何的**水线那一排顶点**比脊线亮（模拟湿岩反光），
         * 保留 25% 不透明度时它在灰雾里会读成"海面上几条白色短线"（实测截图 3× 放大）。
         * 浓雾本来就该看不见岸。
         */
        ridgeMat.opacity = Math.max(0, 1 - fog * 1.05)
        /*
         * 灯塔尤其要淡：它是**纯白塔身**，在灰雾里比在晴天还显眼 ——
         * 而"浓雾里 7 海里外的灯塔"恰恰应该看不见。颜色退到雾色不够，
         * 它的亮度和雾差太多，必须一起降不透明度。
         */
        const towerFade = Math.max(0, 1 - fog * 1.25)
        wallMat.opacity = towerFade
        rockMat.opacity = towerFade
        lampMat.opacity = Math.max(0.15, 1 - fog)
      } else {
        ridgeMat.opacity = 1
        wallMat.opacity = 1
        rockMat.opacity = 1
        lampMat.opacity = 1
      }

      /*
       * 灯：夜里才亮，但**不能全灭**——白天远看灯塔也该有个白色塔身，
       * 只是在日光下灯不是光源。所以舱室给一点常亮，光晕与光束跟夜色走。
       */
      const lampK = 0.25 + 0.75 * night
      lampMat.color.setRGB(2.6 * lampK, 1.9 * lampK, 1.1 * lampK)
      haloMat.opacity = 0.02 + 0.68 * night
      /*
       * 灯室的玻璃也要跟着日相：正午的灯塔应该是"一块暗玻璃 + 塔身"，
       * 只有夜里才亮成一颗星。常数亮色等于白天点着灯（实测截图：正午塔顶一团黄）。
       */
      lampMat.color.copy(LAMP_DAY).lerp(LAMP_NIGHT, night)
      // 月光轮廓：只在夜里出现，浓雾时也一起退掉（否则"雾里的山脊"会自己发光）
      rimMat.opacity = 0.24 * night * Math.max(0, 1 - fogK)
      beamMat.opacity = 0.22 * night * night
      winMat.opacity = 0.06 + 0.8 * night
      /*
       * 碎浪：夜里更亮（黑底上的一条亮线才读得出来），正午收到 0.09 ——
       * 0.16 的加法白线在正午读作"沿岸一排白色虚线"（实测截图）。
       */
      foamMat.opacity = 0.08 + 0.11 * night
      lampLight.intensity = 6 * night
      /*
       * 雾对"发光物"的削弱必须放在**所有基础赋值之后**。
       * 第一版写在颜色那一段里（在 winMat/foamMat/haloMat 赋值之前），
       * 结果每帧都被后面的 base 值覆盖回去 —— 雾里窗光与滩线一点没淡，
       * 屏幕上只剩"海面上几段白色短线 + 一排暖点"（3× 放大才看清是它们）。
       */
      if (fog > 0.01) {
        const glowFade = Math.max(0, 1 - fog * 1.4)
        winMat.opacity *= glowFade
        foamMat.opacity *= glowFade
        haloMat.opacity *= Math.max(0, 1 - fog)
        beamMat.opacity *= Math.max(0, 1 - fog)
      }

      // 光束缓慢旋转：真实灯塔是转的，这一条让画面"活着"
      beam.rotation.y = t * 0.55
    },
    dispose() {
      ridgeGeo.dispose()
      ridgeMat.dispose()
      winGeo.dispose()
      winMat.dispose()
      glowTex.dispose()
      beamTex.dispose()
      beamMat.dispose()
      beamGeo.dispose()
      foamGeo.dispose()
      foamMat.dispose()
      haloMat.dispose()
      rockMat.dispose()
      wallMat.dispose()
      lampMat.dispose()
      beamA.geometry.dispose()
      rimGeo.dispose()
      rimMat.dispose()
      // 岸树（实例化）与礁石的材质也要释放；几何由 sceneDispose 统一收
      treeMat.dispose()
    pineMat.dispose()
    pineGeo.dispose()
      shoreMat.dispose()
      trees.dispose()
      sceneDispose(group)
    },
  }
}

/** 释放 group 里剩下的几何（礁石与灯罩等） */
function sceneDispose(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (m.geometry) m.geometry.dispose()
  })
}
