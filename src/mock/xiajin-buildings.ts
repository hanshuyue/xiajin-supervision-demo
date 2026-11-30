/**
 * 夏津县全域完整三维楼宇与微缩景观沙盘数据集（纯前端确定性生成，零外部接口/零费用）。
 * 参考长河街道智慧社区三维实景沙盘风格，实现县域级完整立体建模：
 * 1. 全县城主城区完整街区组团（银城街道全片、北城街道、南城镇北片，覆盖华夏新城/天意小区/德达壹号院/
 *    玫瑰园/长兴名门世家/前后七里屯/纪庄/三里庄/杨楼等全部建成片区，按真实小区成排成组布置，消除大片留白）；
 * 2. 重点地标复合体（县纪委监委监督中心朱砂金院落、市民中心、银龙中心广场、德百广场、亿丰商贸城、
 *    夏津一中东西校区、双语中学、中贸商贸园等裙房+塔楼/合院式多段建模）；
 * 3. 夏津经济开发区（省级）高密度双跨厂房带采光屋脊 + 管委会科创研发楼群；
 * 4. 其余 11 个建制镇/乡驻地完整镇区 + 全县 60+ 行政村聚落组团，全部经真实行政边界 point-in-polygon 校验；
 * 5. 立体沙盘环境基底：惠津湖/九龙口湿地公园/人民公园/鄃城公园/清馨公园/龙湖水面与绿地台基 + 立体微缩树阵。
 */
import { realTownPolygonsLngLat, type LngLatPoint } from './xiajin-boundaries'
import { townLayoutLngLat, XIAJIN_HQ_LNGLAT, XIAJIN_EDZ_LNGLAT } from './xiajin-map'

/**
 * 建筑体块类型：
 * 0 住宅/通用白模楼宇 · 1 商业/城镇标杆高层 · 2 省级经开区厂房/科创楼
 * 3 县纪委监委监督中心朱砂金地标 · 4 公建/学校/政务院落楼宇
 */
export type BuildingKind = 0 | 1 | 2 | 3 | 4

/** 屋顶与立面细化形态：flat 平顶带女儿墙 · penthouse 顶层退台机房 · ridge 工业厂房双坡采光脊 · crown 政务礼仪冠顶 */
export type RoofStyle = 'flat' | 'penthouse' | 'ridge' | 'crown'

export interface BuildingFootprint {
  townId: string
  center: LngLatPoint
  /** 建筑底面四顶点 GCJ-02（逆时针） */
  corners: [LngLatPoint, LngLatPoint, LngLatPoint, LngLatPoint]
  /** 建筑高度（米） */
  height: number
  /** 起始标高（米，用于裙房之上的塔楼或屋顶退台叠加） */
  baseHeight?: number
  kind: BuildingKind
  roofStyle: RoofStyle
}

export interface LandscapeZone {
  id: string
  kind: 'park' | 'water'
  /** 多边形顶点（逆时针凸多边形或近似椭圆） */
  polygon: LngLatPoint[]
  /** 立体微抬高度（米） */
  elevation: number
}

export interface TreeClusterPoint {
  center: LngLatPoint
  radius: number
  height: number
}

export interface XiajinSceneData {
  buildings: BuildingFootprint[]
  zones: LandscapeZone[]
  trees: TreeClusterPoint[]
  /** 独立建筑单体总数（不含裙房叠加附加段） */
  buildingCount: number
}

const DEG_PER_M_LAT = 1 / 111320
const DEG_PER_M_LNG = 1 / (111320 * Math.cos((36.98 * Math.PI) / 180))

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pip(pt: LngLatPoint, poly: LngLatPoint[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i]![0], yi = poly[i]![1], xj = poly[j]![0], yj = poly[j]![1]
    if (((yi > pt[1]) !== (yj > pt[1])) && (pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi)) {
      inside = !inside
    }
  }
  return inside
}

function rectFootprint(
  lng: number,
  lat: number,
  wMeters: number,
  dMeters: number,
  angleRad: number,
): [LngLatPoint, LngLatPoint, LngLatPoint, LngLatPoint] {
  const hw = wMeters / 2
  const hd = dMeters / 2
  const ca = Math.cos(angleRad)
  const sa = Math.sin(angleRad)
  const local: [number, number][] = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ]
  return local.map(([lx, ly]) => {
    const rx = lx * ca - ly * sa
    const ry = lx * sa + ly * ca
    return [
      Number((lng + rx * DEG_PER_M_LNG).toFixed(6)),
      Number((lat + ry * DEG_PER_M_LAT).toFixed(6)),
    ] as LngLatPoint
  }) as [LngLatPoint, LngLatPoint, LngLatPoint, LngLatPoint]
}

function ellipsePoly(lng: number, lat: number, rxM: number, ryM: number, angleRad = 0, segments = 14): LngLatPoint[] {
  const ca = Math.cos(angleRad)
  const sa = Math.sin(angleRad)
  const pts: LngLatPoint[] = []
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2
    const lx = Math.cos(a) * rxM
    const ly = Math.sin(a) * ryM
    const rx = lx * ca - ly * sa
    const ry = lx * sa + ly * ca
    pts.push([
      Number((lng + rx * DEG_PER_M_LNG).toFixed(6)),
      Number((lat + ry * DEG_PER_M_LAT).toFixed(6)),
    ])
  }
  return pts
}

function rectPoly(lng: number, lat: number, wM: number, dM: number, angleRad = 0): LngLatPoint[] {
  return [...rectFootprint(lng, lat, wM, dM, angleRad)]
}

/** 真实县城公园绿地与水域范围（建筑避让、水系/绿地立体建模） */
interface ExclusionZone {
  id: string
  kind: 'park' | 'water'
  lng: number
  lat: number
  rxM: number
  ryM: number
  angle?: number
  shape?: 'ellipse' | 'rect'
}

const CORE_LANDSCAPES: ExclusionZone[] = [
  // 水系湖泊（精准对齐高德实景水面坐标）
  { id: 'huijin-lake', kind: 'water', lng: 116.0505, lat: 37.0018, rxM: 640, ryM: 430, angle: 0.18 },
  { id: 'jiulongkou-lake-w', kind: 'water', lng: 116.0115, lat: 36.9765, rxM: 310, ryM: 185, angle: -0.18 },
  { id: 'jiulongkou-lake-e', kind: 'water', lng: 116.0175, lat: 36.9752, rxM: 240, ryM: 150, angle: 0.22 },
  { id: 'longhu-water', kind: 'water', lng: 115.9865, lat: 36.9535, rxM: 230, ryM: 165, angle: 0.1 },
  { id: 'renmin-pond', kind: 'water', lng: 116.0048, lat: 36.9685, rxM: 120, ryM: 88, angle: 0.05 },
  // 城市公园绿地台基
  { id: 'jiulongkou-park', kind: 'park', lng: 116.0145, lat: 36.976, rxM: 760, ryM: 390, angle: -0.05 },
  { id: 'huijin-greenbelt', kind: 'park', lng: 116.0505, lat: 37.0015, rxM: 840, ryM: 580, angle: 0.18 },
  { id: 'renmin-park', kind: 'park', lng: 116.0052, lat: 36.9688, rxM: 320, ryM: 220, angle: 0.03, shape: 'rect' },
  { id: 'shucheng-park', kind: 'park', lng: 116.0072, lat: 36.9602, rxM: 250, ryM: 190, angle: 0.03, shape: 'rect' },
  { id: 'qingxin-park', kind: 'park', lng: 116.0046, lat: 36.9565, rxM: 210, ryM: 165, angle: 0.03, shape: 'rect' },
  { id: 'longhu-park', kind: 'park', lng: 115.9865, lat: 36.9535, rxM: 360, ryM: 250, angle: 0.08 },
  { id: 'hq-plaza', kind: 'park', lng: XIAJIN_HQ_LNGLAT[0], lat: XIAJIN_HQ_LNGLAT[1] - 0.0005, rxM: 240, ryM: 170, angle: 0.03, shape: 'rect' },
  { id: 'deying-park', kind: 'park', lng: 116.085, lat: 37.018, rxM: 520, ryM: 360, angle: 0.12 },
  { id: 'edz-central-green', kind: 'park', lng: XIAJIN_EDZ_LNGLAT[0], lat: XIAJIN_EDZ_LNGLAT[1] - 0.0014, rxM: 260, ryM: 145, angle: 0.04, shape: 'rect' },
]

function inLandscapeExclusion(lng: number, lat: number, includeParks = true): boolean {
  for (const z of CORE_LANDSCAPES) {
    if (!includeParks && z.kind !== 'water') continue
    const dx = (lng - z.lng) / (z.rxM * DEG_PER_M_LNG)
    const dy = (lat - z.lat) / (z.ryM * DEG_PER_M_LAT)
    if (z.shape === 'rect') {
      if (Math.abs(dx) < 0.54 && Math.abs(dy) < 0.54) return true
    } else if (dx * dx + dy * dy < 0.92) {
      return true
    }
  }
  return false
}

let cachedScene: XiajinSceneData | null = null

export function getXiajinScene(): XiajinSceneData {
  if (cachedScene) return cachedScene

  const rng = mulberry32(37142709)
  const buildings: BuildingFootprint[] = []
  const zones: LandscapeZone[] = []
  const trees: TreeClusterPoint[] = []
  let buildingCount = 0

  // ── 0. 生成立体沙盘绿地台基、湖泊水系与公园树阵 ──
  // 先放公园再放水面，保证湖面自然叠在公园绿地之上
  for (const z of CORE_LANDSCAPES) {
    if (z.kind !== 'park') continue
    const poly = z.shape === 'rect'
      ? rectPoly(z.lng, z.lat, z.rxM, z.ryM, z.angle || 0)
      : ellipsePoly(z.lng, z.lat, z.rxM, z.ryM, z.angle || 0, 16)
    zones.push({ id: z.id, kind: 'park', polygon: poly, elevation: 1.2 })

    // 在公园与湿地周边布置低多边形微缩树冠（避让湖泊水面）
    const treeCount = Math.min(44, Math.max(12, Math.round((z.rxM * z.ryM) / 4800)))
    for (let i = 0; i < treeCount; i++) {
      const a = rng() * Math.PI * 2
      const rad = Math.sqrt(rng()) * 0.85
      const scale = z.shape === 'rect' ? 0.45 : 0.92
      const tLng = z.lng + Math.cos(a) * rad * z.rxM * scale * DEG_PER_M_LNG
      const tLat = z.lat + Math.sin(a) * rad * z.ryM * scale * DEG_PER_M_LAT
      if (inLandscapeExclusion(tLng, tLat, false)) continue
      trees.push({
        center: [Number(tLng.toFixed(6)), Number(tLat.toFixed(6))],
        radius: 10 + rng() * 11,
        height: 9 + rng() * 9,
      })
    }
  }
  for (const z of CORE_LANDSCAPES) {
    if (z.kind !== 'water') continue
    zones.push({
      id: z.id,
      kind: 'water',
      polygon: ellipsePoly(z.lng, z.lat, z.rxM, z.ryM, z.angle || 0, 18),
      elevation: 1.8,
    })
  }

  // ── 通用推入方法（支持单体/多段复合建筑） ──
  const pushBox = (
    townId: string,
    lng: number,
    lat: number,
    w: number,
    d: number,
    angle: number,
    height: number,
    kind: BuildingKind,
    roofStyle: RoofStyle = 'flat',
    opts?: { baseHeight?: number; countAsBuilding?: boolean; poly?: LngLatPoint[]; ignoreParks?: boolean },
  ): boolean => {
    if (!opts?.ignoreParks && inLandscapeExclusion(lng, lat, true)) return false
    if (opts?.ignoreParks && inLandscapeExclusion(lng, lat, false)) return false
    if (opts?.poly && !pip([lng, lat], opts.poly)) return false
    buildings.push({
      townId,
      center: [Number(lng.toFixed(6)), Number(lat.toFixed(6))],
      corners: rectFootprint(lng, lat, w, d, angle),
      height,
      baseHeight: opts?.baseHeight ?? 0,
      kind,
      roofStyle,
    })
    if (opts?.countAsBuilding !== false) buildingCount++
    return true
  }

  /** 复合商业/地标综合体：宽阔裙房 + 居中/双子塔楼 + 退台机房 */
  const pushTowerComplex = (
    townId: string,
    lng: number,
    lat: number,
    podiumW: number,
    podiumD: number,
    podiumH: number,
    towerH: number,
    angle: number,
    kind: BuildingKind = 1,
    twin = false,
  ) => {
    if (!pushBox(townId, lng, lat, podiumW, podiumD, angle, podiumH, kind, 'flat', { ignoreParks: kind === 3 })) return
    if (twin) {
      const off = (podiumW * 0.26) * DEG_PER_M_LNG
      pushBox(townId, lng - off, lat, podiumW * 0.34, podiumD * 0.62, angle, towerH, kind, 'penthouse', { baseHeight: podiumH, countAsBuilding: false, ignoreParks: kind === 3 })
      pushBox(townId, lng + off, lat, podiumW * 0.34, podiumD * 0.62, angle, Math.round(towerH * 0.88), kind, 'penthouse', { baseHeight: podiumH, countAsBuilding: false, ignoreParks: kind === 3 })
    } else {
      pushBox(townId, lng, lat, podiumW * 0.56, podiumD * 0.62, angle, towerH, kind, 'penthouse', { baseHeight: podiumH, countAsBuilding: false, ignoreParks: kind === 3 })
    }
  }

  /** 合院式政务/学校/医院公建群（U型主楼 + 两侧配楼） */
  const pushCivicCourtyard = (
    townId: string,
    lng: number,
    lat: number,
    spanW: number,
    spanD: number,
    mainH: number,
    angle: number,
    kind: BuildingKind = 4,
    ignoreParks = false,
  ) => {
    const wingH = Math.round(mainH * 0.72)
    // 主楼
    pushBox(townId, lng, lat + (spanD * 0.34) * DEG_PER_M_LAT, spanW, Math.max(24, spanD * 0.28), angle, mainH, kind, kind === 3 ? 'crown' : 'penthouse', { ignoreParks })
    // 西配楼
    pushBox(townId, lng - (spanW * 0.38) * DEG_PER_M_LNG, lat - (spanD * 0.14) * DEG_PER_M_LAT, Math.max(22, spanW * 0.24), spanD * 0.64, angle, wingH, kind, 'flat', { ignoreParks })
    // 东配楼
    pushBox(townId, lng + (spanW * 0.38) * DEG_PER_M_LNG, lat - (spanD * 0.14) * DEG_PER_M_LAT, Math.max(22, spanW * 0.24), spanD * 0.64, angle, wingH, kind, 'flat', { ignoreParks })
  }

  // ── 1. 县城核心地标建筑群（精准对齐高德地图真实地标坐标） ──
  const [hqLng, hqLat] = XIAJIN_HQ_LNGLAT
  // 县纪委监委监督中心（朱砂金礼仪合院：底层基座 + 主体指挥楼 + 冠顶 + 东西配楼）
  pushBox('chengxi', hqLng, hqLat, 118, 66, 0.03, 14, 3, 'flat', { ignoreParks: true })
  pushBox('chengxi', hqLng, hqLat + 0.00008, 76, 38, 0.03, 84, 3, 'crown', { baseHeight: 14, countAsBuilding: false, ignoreParks: true })
  pushBox('chengxi', hqLng - 0.00125, hqLat - 0.00036, 46, 32, 0.03, 46, 3, 'flat', { ignoreParks: true })
  pushBox('chengxi', hqLng + 0.00125, hqLat - 0.00036, 46, 32, 0.03, 46, 3, 'flat', { ignoreParks: true })

  // 银龙中心广场（县纪委西南商业地标双子塔）
  pushTowerComplex('chengxi', 116.0008, 36.9478, 128, 74, 20, 82, 0.03, 1, true)
  // 夏津德百广场（西城商业中心综合体）
  pushTowerComplex('chengxi', 115.9888, 36.9518, 152, 92, 22, 76, 0.02, 1, true)
  // 夏津亿丰国际商贸城（东北商贸综合体组群）
  pushTowerComplex('chengxi', 116.0205, 36.9688, 146, 86, 18, 56, 0.04, 1, false)
  pushBox('chengxi', 116.0228, 36.9685, 110, 44, 0.04, 24, 1, 'ridge')
  pushBox('chengxi', 116.0205, 36.9668, 120, 42, 0.04, 22, 1, 'ridge')
  // 夏津县市民中心（政务服务合院群）
  pushCivicCourtyard('beichen', 116.0032, 36.9734, 138, 86, 48, 0.03, 4)
  // 夏津第一中学（东校区 & 西校区合院校园群）
  pushCivicCourtyard('chengxi', 116.0258, 36.9722, 156, 102, 34, 0.04, 4)
  pushCivicCourtyard('chengxi', 116.0078, 36.9412, 142, 94, 32, 0.03, 4)
  // 夏津县双语中学 & 税务局院落
  pushCivicCourtyard('beichen', 116.0145, 36.9828, 134, 88, 30, 0.03, 4)
  pushCivicCourtyard('chengxi', 115.9992, 36.9372, 108, 72, 36, 0.03, 4)
  // 中贸农产品综合商贸园（成排规整市场大棚）
  for (let i = 0; i < 4; i++) {
    pushBox('beichen', 116.0055 + i * 0.0014, 36.9806, 86, 38, 0.03, 18, 2, 'ridge')
  }

  // 核心地标避让半径，防止后续住宅组团重叠
  const landmarkClear: [number, number, number][] = [
    [hqLng, hqLat, 0.0020],
    [116.0008, 36.9478, 0.0016],
    [115.9888, 36.9518, 0.0018],
    [116.0205, 36.9688, 0.0022],
    [116.0032, 36.9734, 0.0016],
    [116.0258, 36.9722, 0.0019],
    [116.0078, 36.9412, 0.0018],
    [116.0145, 36.9828, 0.0017],
    [116.0075, 36.9806, 0.0020],
  ]
  const nearLandmark = (lng: number, lat: number) =>
    landmarkClear.some(([lx, ly, r]) => Math.hypot(lng - lx, lat - ly) < r)

  // ── 2. 夏津县城全域完整街区组团（覆盖 115.958..116.058, 36.918..36.998 全部住宅小区与城中村） ──
  const countyPoly = realTownPolygonsLngLat.chengxi!
  const beichenPoly = realTownPolygonsLngLat.beichen!
  const nanchengPoly = realTownPolygonsLngLat.chengdong!
  const edzPoly = realTownPolygonsLngLat.kaifaqu!

  // 以“完整城市街区（约 260m × 230m）”为单位生成小区建筑组团，每块街区内含 4~9 栋成排规整住宅/商住楼！
  const blockStepLng = 0.00295 // ~263m
  const blockStepLat = 0.00225 // ~250m
  const startLng = 115.960
  const startLat = 36.920
  const bCols = 33
  const bRows = 35

  for (let r = 0; r < bRows; r++) {
    // 预留全县城真实东西向主干道走廊（泰和街/南城街/银城路/308国道/北环路）
    if (r === 8 || r === 15 || r === 22 || r === 29) continue
    for (let c = 0; c < bCols; c++) {
      // 预留全县城真实南北向主干道走廊（西环路/中山路/银山路/东环路）
      if (c === 7 || c === 15 || c === 23) continue

      const bLng = startLng + c * blockStepLng + (rng() - 0.5) * 0.00028
      const bLat = startLat + r * blockStepLat + (rng() - 0.5) * 0.00022

      // 距主城核心（116.006, 36.957）的椭圆衰减覆盖整个城区及近郊（前后七里屯/纪庄/三里庄/长兴/杨楼全覆盖！）
      const distCore = Math.hypot((bLng - 116.006) / 0.044, (bLat - 36.957) / 0.036)
      if (distCore > 1.08) continue
      // 外围保留自然农田肌理，核心与中环高密度满铺无大块空白
      if (distCore > 0.72 && rng() > Math.max(0.32, 1.25 - distCore * 0.82)) continue
      if (nearLandmark(bLng, bLat)) continue
      if (inLandscapeExclusion(bLng, bLat, true)) continue
      if (pip([bLng, bLat], edzPoly)) continue

      let townId = 'chengxi'
      if (pip([bLng, bLat], beichenPoly)) townId = 'beichen'
      else if (pip([bLng, bLat], nanchengPoly)) townId = 'chengdong'
      else if (!pip([bLng, bLat], countyPoly)) continue

      const angle = 0.03 + (rng() - 0.5) * 0.05

      // 按地段决定该街区的建筑组团形态（高层商住小区 / 多层板楼小区 / 塔楼商业综合街区 / 近郊聚落院落）
      const roll = rng()
      if (distCore < 0.42 && roll < 0.24) {
        // 商业综合体或高层点式住宅群（带裙房/退台机房）
        const subOffsets: [number, number][] = [
          [-0.00072, -0.00052], [0.00072, -0.00052],
          [-0.00072, 0.00052], [0.00072, 0.00052],
        ]
        for (const [ox, oy] of subOffsets) {
          if (rng() < 0.14) continue
          const th = Math.round(52 + (1 - distCore) * 34 + rng() * 24)
          if (rng() < 0.35) {
            pushTowerComplex(townId, bLng + ox, bLat + oy, 64 + rng() * 18, 42 + rng() * 14, 14, th, angle, 1, false)
          } else {
            pushBox(townId, bLng + ox, bLat + oy, 48 + rng() * 18, 32 + rng() * 14, angle, th, th > 72 ? 1 : 0, 'penthouse')
          }
        }
      } else if (distCore < 0.78) {
        // 规整住宅小区组团（2列×3排 或 3列×2排 平行南北朝向板楼，复刻长河街道真实小区密度！）
        const rowsInBlock = rng() < 0.65 ? 3 : 2
        const colsInBlock = rowsInBlock === 3 ? 2 : 3
        const slabW = colsInBlock === 2 ? 78 + rng() * 22 : 52 + rng() * 16
        const slabD = 22 + rng() * 9
        const baseBlockH = distCore < 0.52
          ? (rng() < 0.55 ? 42 + rng() * 26 : 24 + rng() * 14)
          : (rng() < 0.35 ? 34 + rng() * 18 : 18 + rng() * 12)
        const roof: RoofStyle = baseBlockH >= 42 ? 'penthouse' : 'flat'

        for (let ir = 0; ir < rowsInBlock; ir++) {
          for (let ic = 0; ic < colsInBlock; ic++) {
            if (rng() < 0.10) continue // 留出小区中心活动广场
            const ox = (ic - (colsInBlock - 1) / 2) * (colsInBlock === 2 ? 0.00128 : 0.00086)
            const oy = (ir - (rowsInBlock - 1) / 2) * (rowsInBlock === 3 ? 0.00062 : 0.00082)
            const h = Math.round(baseBlockH * (0.88 + rng() * 0.24))
            pushBox(townId, bLng + ox, bLat + oy, slabW, slabD, angle, h, h > 64 ? 1 : 0, roof)
          }
        }
        // 在小区中庭偶尔点缀 1–2 棵绿化树
        if (rng() < 0.55) {
          trees.push({
            center: [Number(bLng.toFixed(6)), Number(bLat.toFixed(6))],
            radius: 11 + rng() * 7,
            height: 9 + rng() * 6,
          })
        }
      } else {
        // 城乡结合部与近郊规整村庄院落群（低层高密度排屋）
        for (let ir = -1; ir <= 1; ir++) {
          for (let ic = -1; ic <= 1; ic++) {
            if (rng() < 0.28) continue
            const ox = ic * 0.00084 + (rng() - 0.5) * 0.00018
            const oy = ir * 0.00060 + (rng() - 0.5) * 0.00014
            const w = 44 + rng() * 24
            const d = 18 + rng() * 9
            const h = Math.round(11 + rng() * 10)
            pushBox(townId, bLng + ox, bLat + oy, w, d, angle, h, 0, 'flat')
          }
        }
      }
    }
  }

  // 主干道沿线行道微缩绿树（沿银城路、中山路、北环路增强街道骨架可读性）
  for (let i = 0; i < 24; i++) {
    const t = i / 23
    // 东西向银城路绿带
    const lngEW = 115.974 + t * 0.064
    if (!inLandscapeExclusion(lngEW, 36.9565, false)) {
      trees.push({ center: [Number(lngEW.toFixed(6)), 36.9565], radius: 9, height: 8 })
    }
    // 南北向中山路绿带
    const latNS = 36.932 + t * 0.048
    if (!inLandscapeExclusion(116.0038, latNS, false)) {
      trees.push({ center: [116.0038, Number(latNS.toFixed(6))], radius: 9, height: 8 })
    }
  }

  // ── 3. 夏津经济开发区（省级）高密度工业标准厂房（带双坡采光脊）与科创研发楼群 ──
  const [edzLng, edzLat] = XIAJIN_EDZ_LNGLAT
  // 管委会科创综合体（裙房 + 研发双塔）
  pushTowerComplex('kaifaqu', edzLng, edzLat + 0.0006, 126, 62, 18, 66, 0.04, 2, true)
  pushCivicCourtyard('kaifaqu', edzLng - 0.0024, edzLat + 0.0012, 106, 68, 36, 0.04, 2)

  for (let r = 0; r < 18; r++) {
    if (r === 6 || r === 12) continue // 园区主干道
    for (let c = 0; c < 22; c++) {
      if (c === 7 || c === 15) continue
      const lng = 116.030 + c * 0.00218 + (rng() - 0.5) * 0.00022
      const lat = 36.9605 + r * 0.00168 + (rng() - 0.5) * 0.00018
      if (Math.hypot(lng - edzLng, lat - edzLat) < 0.0022) continue
      if (inLandscapeExclusion(lng, lat, true)) continue
      if (!pip([lng, lat], edzPoly)) continue
      if (rng() > 0.86) continue

      const isOffice = rng() < 0.22
      if (isOffice) {
        const h = Math.round(34 + rng() * 24)
        pushBox('kaifaqu', lng, lat, 56 + rng() * 24, 34 + rng() * 14, 0.04, h, 2, 'penthouse', { poly: edzPoly })
      } else {
        // 标准双跨工业厂房（配屋顶采光天窗脊）
        const w = 104 + rng() * 54
        const d = 44 + rng() * 24
        const h = Math.round(16 + rng() * 12)
        pushBox('kaifaqu', lng, lat, w, d, 0.04, h, 2, 'ridge', { poly: edzPoly })
      }
    }
  }

  // ── 4. 其余 11 个建制镇/乡 + 南城镇：完整镇区核心街区 + 周边卫星行政村聚落（全县域零留白！） ──
  const outerTowns: {
    id: string
    radiusLng: number
    radiusLat: number
    maxH: number
    satellites: [number, number][]
  }[] = [
    { id: 'qinghe', radiusLng: 0.025, radiusLat: 0.019, maxH: 52, satellites: [[-0.028, 0.014], [0.026, -0.016], [-0.018, -0.022], [0.022, 0.018], [0.002, 0.028]] },       // 东李镇
    { id: 'xinqiao', radiusLng: 0.024, radiusLat: 0.018, maxH: 50, satellites: [[-0.024, 0.018], [0.024, 0.015], [-0.022, -0.016], [0.018, -0.020]] },                      // 双庙镇
    { id: 'sangyuan', radiusLng: 0.026, radiusLat: 0.020, maxH: 48, satellites: [[-0.028, 0.018], [0.028, 0.014], [-0.020, -0.022], [0.022, -0.022], [0.004, 0.026]] },     // 苏留庄镇
    { id: 'xilin', radiusLng: 0.025, radiusLat: 0.019, maxH: 48, satellites: [[-0.026, 0.016], [0.028, 0.018], [-0.020, -0.020], [0.024, -0.018], [0.000, -0.028]] },       // 新盛店镇
    { id: 'donghe', radiusLng: 0.023, radiusLat: 0.017, maxH: 46, satellites: [[-0.024, 0.016], [0.022, -0.014], [-0.016, -0.022], [0.020, 0.016]] },                        // 雷集镇
    { id: 'qingyuan', radiusLng: 0.022, radiusLat: 0.017, maxH: 46, satellites: [[-0.022, 0.016], [0.024, 0.014], [-0.018, -0.018], [0.020, -0.018]] },                      // 郑保屯镇
    { id: 'baita', radiusLng: 0.022, radiusLat: 0.016, maxH: 46, satellites: [[-0.024, 0.014], [0.022, 0.014], [-0.018, -0.018], [0.022, -0.016]] },                         // 宋楼镇
    { id: 'maixiang', radiusLng: 0.022, radiusLat: 0.016, maxH: 44, satellites: [[-0.022, 0.016], [0.024, 0.012], [-0.018, -0.016], [0.020, -0.018]] },                      // 香赵庄镇
    { id: 'baimahu', radiusLng: 0.023, radiusLat: 0.017, maxH: 44, satellites: [[-0.024, 0.016], [0.024, 0.016], [-0.018, -0.018], [0.022, -0.016]] },                       // 白马湖镇
    { id: 'liuwan', radiusLng: 0.021, radiusLat: 0.016, maxH: 42, satellites: [[-0.020, 0.016], [0.022, 0.014], [-0.016, -0.016], [0.018, -0.016]] },                        // 渡口驿乡
    { id: 'tianzhuang', radiusLng: 0.021, radiusLat: 0.016, maxH: 42, satellites: [[-0.020, 0.016], [0.022, 0.014], [-0.018, -0.016], [0.020, -0.014]] },                    // 田庄乡
    { id: 'chengdong', radiusLng: 0.022, radiusLat: 0.016, maxH: 46, satellites: [[-0.024, -0.010], [0.024, -0.012], [0.004, -0.022], [0.026, 0.010]] },                     // 南城镇南片
  ]

  for (const cfg of outerTowns) {
    const poly = realTownPolygonsLngLat[cfg.id]
    const seat = townLayoutLngLat[cfg.id]
    if (!poly || !seat) continue
    const [cx, cy] = seat

    // 4a. 镇街驻地政务中心合院 + 广场绿地 + 核心商住街区
    zones.push({
      id: `town-green-${cfg.id}`,
      kind: 'park',
      polygon: rectPoly(cx, cy - 0.0012, 320, 180, 0.03),
      elevation: 1.0,
    })
    pushCivicCourtyard(cfg.id, cx, cy, 134, 80, cfg.maxH + 8, 0.03, 4, true)
    pushTowerComplex(cfg.id, cx + 0.0032, cy + 0.0006, 112, 62, 16, cfg.maxH + 4, 0.03, 1, false)
    for (let t = 0; t < 10; t++) {
      trees.push({
        center: [Number((cx + (rng() - 0.5) * 0.0032).toFixed(6)), Number((cy - 0.0012 + (rng() - 0.5) * 0.0016).toFixed(6))],
        radius: 13 + rng() * 7,
        height: 10 + rng() * 6,
      })
    }

    // 4b. 镇区完整密集街区网格（成组住宅小区 + 沿街商铺 + 乡镇工业厂房群）
    const gridR = 6
    const gridC = 7
    for (let r = -gridR; r <= gridR; r++) {
      if (r === 0) continue // 东西镇街主干道
      for (let c = -gridC; c <= gridC; c++) {
        if (c === 0) continue // 南北镇街主干道
        const normR = Math.hypot(c / (gridC * 0.96), r / (gridR * 0.96))
        if (normR > 1.08) continue
        if (rng() > Math.max(0.38, 1.12 - normR * 0.52)) continue

        const lng = cx + (c / gridC) * cfg.radiusLng + (rng() - 0.5) * 0.0006
        const lat = cy + (r / gridR) * cfg.radiusLat + (rng() - 0.5) * 0.0005
        if (Math.hypot(lng - cx, lat - cy) < 0.0022) continue
        if (!pip([lng, lat], poly)) continue

        const angle = 0.03 + (rng() - 0.5) * 0.06
        const isFactory = normR > 0.54 && rng() < 0.28
        if (isFactory) {
          pushBox(cfg.id, lng, lat, 108 + rng() * 44, 44 + rng() * 20, angle, Math.round(16 + rng() * 10), 2, 'ridge', { poly })
          if (rng() < 0.55) {
            pushBox(cfg.id, lng, lat + 0.00072, 98 + rng() * 36, 40 + rng() * 16, angle, Math.round(15 + rng() * 9), 2, 'ridge', { poly })
          }
        } else {
          const isMid = normR < 0.52 && rng() < 0.48
          const w = isMid ? 74 + rng() * 30 : 60 + rng() * 32
          const d = isMid ? 30 + rng() * 14 : 24 + rng() * 12
          const h = Math.round(18 + Math.max(0, 1 - normR) * (cfg.maxH - 16) + rng() * 12)
          pushBox(cfg.id, lng, lat, w, d, angle, h, isMid && h > 40 ? 1 : 0, h > 34 ? 'penthouse' : 'flat', { poly })
          // 成组排布 2~3 栋住宅楼增强镇区实体密度
          if (normR < 0.72 && rng() < 0.68) {
            pushBox(cfg.id, lng, lat + 0.00052, w * 0.94, d * 0.92, angle, Math.round(h * (0.86 + rng() * 0.22)), 0, 'flat', { poly })
          }
          if (normR < 0.45 && rng() < 0.45) {
            pushBox(cfg.id, lng, lat - 0.00052, w * 0.90, d * 0.90, angle, Math.round(h * (0.82 + rng() * 0.22)), 0, 'flat', { poly })
          }
        }
      }
    }

    // 4c. 全镇域自动网格扫描卫星行政村聚落（根据每个乡镇真实多边形外包框，确保镇内各片区都有完整村落建模！）
    let minLng = Infinity; let maxLng = -Infinity; let minLat = Infinity; let maxLat = -Infinity
    for (const pt of poly) {
      if (pt[0] < minLng) minLng = pt[0]
      if (pt[0] > maxLng) maxLng = pt[0]
      if (pt[1] < minLat) minLat = pt[1]
      if (pt[1] > maxLat) maxLat = pt[1]
    }
    const villageSeeds: [number, number][] = cfg.satellites.map(([dx, dy]) => [cx + dx, cy + dy])
    const vStepLng = 0.024
    const vStepLat = 0.019
    for (let vLat = minLat + 0.008; vLat <= maxLat - 0.008; vLat += vStepLat) {
      for (let vLng = minLng + 0.010; vLng <= maxLng - 0.010; vLng += vStepLng) {
        const jx = vLng + (rng() - 0.5) * 0.006
        const jy = vLat + (rng() - 0.5) * 0.005
        if (Math.hypot((jx - cx) / (cfg.radiusLng * 1.15), (jy - cy) / (cfg.radiusLat * 1.15)) < 1.0) continue
        if (!pip([jx, jy], poly)) continue
        if (villageSeeds.some(([sx, sy]) => Math.hypot(jx - sx, jy - sy) < 0.014)) continue
        villageSeeds.push([jx, jy])
      }
    }

    for (const [vx, vy] of villageSeeds) {
      if (!pip([vx, vy], poly)) continue
      // 村党群服务中心 + 规整村居院落排屋 + 2 棵村口绿化树
      pushBox(cfg.id, vx, vy, 74, 36, 0.03, 28, 4, 'flat', { poly })
      trees.push({ center: [Number((vx - 0.0008).toFixed(6)), Number((vy - 0.0004).toFixed(6))], radius: 13, height: 10 })
      for (let vr = -1; vr <= 1; vr++) {
        for (let vc = -2; vc <= 2; vc++) {
          if (vr === 0 && vc === 0) continue
          if (rng() < 0.22) continue
          const blng = vx + vc * 0.00128 + (rng() - 0.5) * 0.00024
          const blat = vy + vr * 0.00088 + (rng() - 0.5) * 0.00018
          pushBox(cfg.id, blng, blat, 54 + rng() * 24, 24 + rng() * 10, 0.03, Math.round(13 + rng() * 10), 0, 'flat', { poly })
        }
      }
    }
  }

  cachedScene = { buildings, zones, trees, buildingCount }
  return cachedScene
}

export function getXiajinBuildings(): BuildingFootprint[] {
  return getXiajinScene().buildings
}

export const XIAJIN_BUILDING_COUNT = getXiajinScene().buildingCount
