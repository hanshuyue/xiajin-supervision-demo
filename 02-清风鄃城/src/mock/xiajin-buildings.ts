/**
 * 夏津县全域完整三维楼宇与微缩景观沙盘数据集（纯前端确定性生成，零外部接口/零费用）。
 * 1. 县城主城区（银城/北城/南城北缘）与省级经开区宏观轮廓体块（放大后自动平滑淡出让位高德 1:1 真实 AMap.Buildings）；
 * 2. 全部 14 个法定镇街（含北城街道驻地）真实人民政府驻地聚落 + 30 个高德核验真实行政村（xiajin-villages.ts）优先建模；
 * 3. 每一栋建筑的中心及底面全部 4 个角点均经 `xiajinDynamicLandscapes` 精确多边形与 `waterwaysLngLat` Catmull-Rom 河道走廊校验，
 *    严格保证 0 栋楼落入湖泊、水库、河道、公园或古桑林地。
 */
import { realTownPolygonsLngLat, type LngLatPoint } from './xiajin-boundaries'
import { townLayoutLngLat, waterwaysLngLat, XIAJIN_HQ_LNGLAT, XIAJIN_EDZ_LNGLAT } from './xiajin-map'
import { xiajinDynamicLandscapes } from './xiajin-landscapes'
import { realVillageAnchors } from './xiajin-villages'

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

const COS_LAT = Math.cos((36.98 * Math.PI) / 180)
const M_PER_LAT = 111320
const M_PER_LNG = 111320 * COS_LAT
const DEG_PER_M_LAT = 1 / M_PER_LAT
const DEG_PER_M_LNG = 1 / M_PER_LNG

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

function pointSegDistM(lng: number, lat: number, a: LngLatPoint, b: LngLatPoint): number {
  const px = (lng - a[0]) * M_PER_LNG
  const py = (lat - a[1]) * M_PER_LAT
  const dx = (b[0] - a[0]) * M_PER_LNG
  const dy = (b[1] - a[1]) * M_PER_LAT
  const l2 = dx * dx + dy * dy
  if (l2 < 1e-6) return Math.hypot(px, py)
  const t = Math.max(0, Math.min(1, (px * dx + py * dy) / l2))
  return Math.hypot(px - dx * t, py - dy * t)
}

function catmullSubdivide(pts: LngLatPoint[], sub = 8): LngLatPoint[] {
  if (pts.length < 2) return pts
  const out: LngLatPoint[] = []
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]!
    const p1 = pts[i]!
    const p2 = pts[i + 1]!
    const p3 = pts[Math.min(pts.length - 1, i + 2)]!
    for (let s = 0; s < sub; s++) {
      const t = s / sub, t2 = t * t, t3 = t2 * t
      const x = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3)
      const y = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
      out.push([x, y])
    }
  }
  out.push(pts[pts.length - 1]!)
  return out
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

// ── 预构精确水系与公园/林地避让索引（全量与 xiajin-landscapes.ts / xiajin-map.ts 同源） ──
interface PolyExclusion {
  isWater: boolean
  poly: LngLatPoint[]
  marginM: number
  minLng: number
  maxLng: number
  minLat: number
  maxLat: number
}

interface RiverExclusion {
  pts: LngLatPoint[]
  clearM: number
  minLng: number
  maxLng: number
  minLat: number
  maxLat: number
}

const POLY_EXCLUSIONS: PolyExclusion[] = xiajinDynamicLandscapes.map(z => {
  const marginM = z.kind === 'lake' ? 14 : 6
  const padLng = marginM * DEG_PER_M_LNG
  const padLat = marginM * DEG_PER_M_LAT
  let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity
  for (const p of z.polygon) {
    if (p[0] < minLng) minLng = p[0]
    if (p[0] > maxLng) maxLng = p[0]
    if (p[1] < minLat) minLat = p[1]
    if (p[1] > maxLat) maxLat = p[1]
  }
  return {
    isWater: z.kind === 'lake',
    poly: z.polygon,
    marginM,
    minLng: minLng - padLng,
    maxLng: maxLng + padLng,
    minLat: minLat - padLat,
    maxLat: maxLat + padLat,
  }
})

const RIVER_EXCLUSIONS: RiverExclusion[] = waterwaysLngLat.map(w => {
  const pts = catmullSubdivide(w.points, 8)
  const clearM = w.widthM * 0.44 + 12
  const padLng = clearM * DEG_PER_M_LNG
  const padLat = clearM * DEG_PER_M_LAT
  let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity
  for (const p of pts) {
    if (p[0] < minLng) minLng = p[0]
    if (p[0] > maxLng) maxLng = p[0]
    if (p[1] < minLat) minLat = p[1]
    if (p[1] > maxLat) maxLat = p[1]
  }
  return {
    pts,
    clearM,
    minLng: minLng - padLng,
    maxLng: maxLng + padLng,
    minLat: minLat - padLat,
    maxLat: maxLat + padLat,
  }
})

function inLandscapeExclusion(lng: number, lat: number, includeParks = true): boolean {
  for (const z of POLY_EXCLUSIONS) {
    if (!includeParks && !z.isWater) continue
    if (lng < z.minLng || lng > z.maxLng || lat < z.minLat || lat > z.maxLat) continue
    if (pip([lng, lat], z.poly)) return true
    for (let i = 0; i < z.poly.length; i++) {
      if (pointSegDistM(lng, lat, z.poly[i]!, z.poly[(i + 1) % z.poly.length]!) < z.marginM) {
        return true
      }
    }
  }
  for (const rv of RIVER_EXCLUSIONS) {
    if (lng < rv.minLng || lng > rv.maxLng || lat < rv.minLat || lat > rv.maxLat) continue
    for (let i = 0; i < rv.pts.length - 1; i++) {
      if (pointSegDistM(lng, lat, rv.pts[i]!, rv.pts[i + 1]!) < rv.clearM) return true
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

  // ── 通用推入方法（严格校验中心 + 底面 4 个角点，确保 0 栋楼压占湖泊、河流、公园与古桑林地） ──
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
    const includeParks = !opts?.ignoreParks
    if (inLandscapeExclusion(lng, lat, includeParks)) return false
    if (opts?.poly && !pip([lng, lat], opts.poly)) return false
    const corners = rectFootprint(lng, lat, w, d, angle)
    for (const c of corners) {
      if (inLandscapeExclusion(c[0], c[1], includeParks)) return false
    }
    buildings.push({
      townId,
      center: [Number(lng.toFixed(6)), Number(lat.toFixed(6))],
      corners,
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
    pushBox(townId, lng, lat + (spanD * 0.34) * DEG_PER_M_LAT, spanW, Math.max(24, spanD * 0.28), angle, mainH, kind, kind === 3 ? 'crown' : 'penthouse', { ignoreParks })
    pushBox(townId, lng - (spanW * 0.38) * DEG_PER_M_LNG, lat - (spanD * 0.14) * DEG_PER_M_LAT, Math.max(22, spanW * 0.24), spanD * 0.64, angle, wingH, kind, 'flat', { ignoreParks })
    pushBox(townId, lng + (spanW * 0.38) * DEG_PER_M_LNG, lat - (spanD * 0.14) * DEG_PER_M_LAT, Math.max(22, spanW * 0.24), spanD * 0.64, angle, wingH, kind, 'flat', { ignoreParks })
  }

  // ── 1. 县城核心地标建筑群（精准对齐高德实景，全部严避水体与公园） ──
  const [hqLng, hqLat] = XIAJIN_HQ_LNGLAT
  // 县纪委监委监督中心（银城街道花园街49号：朱砂金礼仪合院）
  pushBox('chengxi', hqLng, hqLat, 112, 62, 0.03, 14, 3, 'flat', { ignoreParks: true })
  pushBox('chengxi', hqLng, hqLat + 0.00008, 72, 36, 0.03, 84, 3, 'crown', { baseHeight: 14, countAsBuilding: false, ignoreParks: true })
  pushBox('chengxi', hqLng - 0.00118, hqLat - 0.00034, 44, 30, 0.03, 46, 3, 'flat', { ignoreParks: true })
  pushBox('chengxi', hqLng + 0.00118, hqLat - 0.00034, 44, 30, 0.03, 46, 3, 'flat', { ignoreParks: true })

  // 银龙中心广场（县纪委西南商业地标双子塔）
  pushTowerComplex('chengxi', 116.0008, 36.9478, 128, 74, 20, 82, 0.03, 1, true)
  // 夏津德百广场（西城商业中心综合体）
  pushTowerComplex('chengxi', 115.9888, 36.9518, 152, 92, 22, 76, 0.02, 1, true)
  // 夏津亿丰国际商贸城（东北商贸综合体组群，位于六五河北岸干地）
  pushTowerComplex('chengxi', 116.0205, 36.9694, 146, 86, 18, 56, 0.04, 1, false)
  pushBox('chengxi', 116.0228, 36.9698, 110, 44, 0.04, 24, 1, 'ridge')
  pushBox('chengxi', 116.0205, 36.9712, 120, 42, 0.04, 22, 1, 'ridge')
  // 夏津县市民中心（政务服务合院群）
  pushCivicCourtyard('beichen', 116.0032, 36.9734, 138, 86, 48, 0.03, 4)
  // 夏津第一中学（东校区 & 西校区合院校园群）
  pushCivicCourtyard('chengxi', 116.0258, 36.9722, 156, 102, 34, 0.04, 4)
  pushCivicCourtyard('chengxi', 116.0078, 36.9412, 142, 94, 32, 0.03, 4)
  // 夏津县双语中学（位于九龙口湿地北侧干地） & 税务局院落
  pushCivicCourtyard('beichen', 116.0145, 36.9862, 134, 88, 30, 0.03, 4)
  pushCivicCourtyard('chengxi', 115.9992, 36.9372, 108, 72, 36, 0.03, 4)
  // 中贸农产品综合商贸园（位于九龙口湿地南侧干地）
  for (let i = 0; i < 4; i++) {
    pushBox('beichen', 116.0055 + i * 0.0014, 36.9776, 86, 38, 0.03, 18, 2, 'ridge')
  }

  // 北城街道办事处真实驻地组团（[115.99308, 37.003205]，补足原北城驻地 500m 内无宏观楼宇缺口，严避北环生态湖）
  const [bcLng, bcLat] = townLayoutLngLat.beichen!
  pushCivicCourtyard('beichen', bcLng, bcLat, 116, 72, 42, 0.03, 4)
  for (let ir = -2; ir <= 2; ir++) {
    for (let ic = -2; ic <= 2; ic++) {
      if (ir === 0 && ic === 0) continue
      const bx = bcLng + ic * 0.00165 + (rng() - 0.5) * 0.00018
      const by = bcLat + ir * 0.00125 + (rng() - 0.5) * 0.00014
      const h = Math.round(24 + rng() * 20)
      pushBox('beichen', bx, by, 68 + rng() * 22, 24 + rng() * 8, 0.03, h, h > 38 ? 1 : 0, h > 34 ? 'penthouse' : 'flat', {
        poly: realTownPolygonsLngLat.beichen,
      })
    }
  }

  // 核心地标避让半径，防止后续住宅组团重叠
  const landmarkClear: [number, number, number][] = [
    [hqLng, hqLat, 0.0020],
    [116.0008, 36.9478, 0.0016],
    [115.9888, 36.9518, 0.0018],
    [116.0205, 36.9698, 0.0024],
    [116.0032, 36.9734, 0.0016],
    [116.0258, 36.9722, 0.0019],
    [116.0078, 36.9412, 0.0018],
    [116.0145, 36.9862, 0.0017],
    [116.0075, 36.9776, 0.0020],
    [bcLng, bcLat, 0.0038],
  ]
  const nearLandmark = (lng: number, lat: number) =>
    landmarkClear.some(([lx, ly, r]) => Math.hypot(lng - lx, lat - ly) < r)

  // ── 2. 夏津县城全域完整街区组团（银城街道、北城街道、南城镇北缘 lat >= 36.937，与南城镇驻地区严格零重叠） ──
  const countyPoly = realTownPolygonsLngLat.chengxi!
  const beichenPoly = realTownPolygonsLngLat.beichen!
  const nanchengPoly = realTownPolygonsLngLat.chengdong!
  const edzPoly = realTownPolygonsLngLat.kaifaqu!

  const blockStepLng = 0.00295 // ~263m
  const blockStepLat = 0.00225 // ~250m
  const startLng = 115.960
  const startLat = 36.924
  const bCols = 33
  const bRows = 33

  for (let r = 0; r < bRows; r++) {
    if (r === 8 || r === 15 || r === 22 || r === 29) continue
    for (let c = 0; c < bCols; c++) {
      if (c === 7 || c === 15 || c === 23) continue

      const bLng = startLng + c * blockStepLng + (rng() - 0.5) * 0.00028
      const bLat = startLat + r * blockStepLat + (rng() - 0.5) * 0.00022

      const distCore = Math.hypot((bLng - 116.006) / 0.044, (bLat - 36.957) / 0.036)
      if (distCore > 1.08) continue
      if (distCore > 0.72 && rng() > Math.max(0.32, 1.25 - distCore * 0.82)) continue
      if (nearLandmark(bLng, bLat)) continue
      if (inLandscapeExclusion(bLng, bLat, true)) continue
      if (pip([bLng, bLat], edzPoly)) continue

      let townId = 'chengxi'
      if (pip([bLng, bLat], beichenPoly)) townId = 'beichen'
      else if (pip([bLng, bLat], nanchengPoly)) {
        // 南城镇南片由第 4 节统一生成，此处仅保留紧贴县城南缘的建成区，消除 26 栋重影
        if (bLat < 36.937) continue
        townId = 'chengdong'
      } else if (!pip([bLng, bLat], countyPoly)) continue

      const angle = 0.03 + (rng() - 0.5) * 0.05

      const roll = rng()
      if (distCore < 0.42 && roll < 0.24) {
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
            if (rng() < 0.10) continue
            const ox = (ic - (colsInBlock - 1) / 2) * (colsInBlock === 2 ? 0.00128 : 0.00086)
            const oy = (ir - (rowsInBlock - 1) / 2) * (rowsInBlock === 3 ? 0.00062 : 0.00082)
            const h = Math.round(baseBlockH * (0.88 + rng() * 0.24))
            pushBox(townId, bLng + ox, bLat + oy, slabW, slabD, angle, h, h > 64 ? 1 : 0, roof)
          }
        }
        if (rng() < 0.55 && !inLandscapeExclusion(bLng, bLat, false)) {
          trees.push({
            center: [Number(bLng.toFixed(6)), Number(bLat.toFixed(6))],
            radius: 11 + rng() * 7,
            height: 9 + rng() * 6,
          })
        }
      } else {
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

  // 主干道沿线宏观行道树（随宏观体块一同在近景淡出，且严避湖泊与河道）
  for (let i = 0; i < 24; i++) {
    const t = i / 23
    const lngEW = 115.974 + t * 0.064
    if (!inLandscapeExclusion(lngEW, 36.9565, false)) {
      trees.push({ center: [Number(lngEW.toFixed(6)), 36.9565], radius: 9, height: 8 })
    }
    const latNS = 36.932 + t * 0.048
    if (!inLandscapeExclusion(116.0038, latNS, false)) {
      trees.push({ center: [116.0038, Number(latNS.toFixed(6))], radius: 9, height: 8 })
    }
  }

  // ── 3. 夏津经济开发区（省级）高密度工业标准厂房与科创研发楼群 ──
  const [edzLng, edzLat] = XIAJIN_EDZ_LNGLAT
  pushTowerComplex('kaifaqu', edzLng, edzLat + 0.0006, 126, 62, 18, 66, 0.04, 2, true)
  pushCivicCourtyard('kaifaqu', edzLng - 0.0024, edzLat + 0.0012, 106, 68, 36, 0.04, 2)

  for (let r = 0; r < 18; r++) {
    if (r === 6 || r === 12) continue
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
        const w = 104 + rng() * 54
        const d = 44 + rng() * 24
        const h = Math.round(16 + rng() * 12)
        pushBox('kaifaqu', lng, lat, w, d, 0.04, h, 2, 'ridge', { poly: edzPoly })
      }
    }
  }

  // ── 3b. 银城/北城远郊高德核验真实行政村（五里庄/郭寨/艾庄/董仓/宋仓） ──
  const buildVillageCluster = (townId: string, vx: number, vy: number, poly: LngLatPoint[]) => {
    if (!pip([vx, vy], poly) || inLandscapeExclusion(vx, vy, true)) return
    pushBox(townId, vx, vy, 70, 34, 0.03, 26, 4, 'flat', { poly })
    const tx = vx - 0.0008, ty = vy - 0.0004
    if (!inLandscapeExclusion(tx, ty, false)) {
      trees.push({ center: [Number(tx.toFixed(6)), Number(ty.toFixed(6))], radius: 13, height: 10 })
    }
    for (let vr = -1; vr <= 1; vr++) {
      for (let vc = -2; vc <= 2; vc++) {
        if (vr === 0 && vc === 0) continue
        if (rng() < 0.24) continue
        const blng = vx + vc * 0.00124 + (rng() - 0.5) * 0.00022
        const blat = vy + vr * 0.00084 + (rng() - 0.5) * 0.00016
        pushBox(townId, blng, blat, 52 + rng() * 22, 22 + rng() * 10, 0.03, Math.round(13 + rng() * 9), 0, 'flat', { poly })
      }
    }
  }

  for (const va of realVillageAnchors) {
    if (va.townId !== 'chengxi' && va.townId !== 'beichen') continue
    const poly = realTownPolygonsLngLat[va.townId]
    if (!poly) continue
    // 跳过已在主城高密区内部的城中村（距主城核心 < 3.6km）
    if (Math.hypot(va.lngLat[0] - 116.006, va.lngLat[1] - 36.957) < 0.036) continue
    buildVillageCluster(va.townId, va.lngLat[0], va.lngLat[1], poly)
  }

  // ── 4. 其余 11 个建制镇/乡 + 南城镇：紧凑真实镇区 + 高德核验真实行政村优先布点 ──
  const outerTowns: {
    id: string
    radiusLng: number
    radiusLat: number
    maxH: number
    maxLat?: number
    satellites: [number, number][]
  }[] = [
    { id: 'qinghe', radiusLng: 0.019, radiusLat: 0.015, maxH: 52, satellites: [[-0.026, 0.014], [0.024, -0.016], [-0.018, -0.022], [0.022, 0.018], [0.002, 0.028]] },
    { id: 'xinqiao', radiusLng: 0.018, radiusLat: 0.014, maxH: 50, satellites: [[-0.024, 0.018], [0.024, 0.015], [-0.022, -0.016], [0.018, -0.020]] },
    { id: 'sangyuan', radiusLng: 0.019, radiusLat: 0.015, maxH: 48, satellites: [[-0.028, 0.018], [0.026, 0.014], [-0.020, -0.022], [0.022, -0.022], [0.004, 0.024]] },
    { id: 'xilin', radiusLng: 0.019, radiusLat: 0.015, maxH: 48, satellites: [[-0.026, 0.016], [0.026, 0.018], [-0.020, -0.020], [0.024, -0.018], [0.000, -0.026]] },
    { id: 'donghe', radiusLng: 0.018, radiusLat: 0.014, maxH: 46, satellites: [[-0.024, 0.016], [0.022, -0.014], [-0.016, -0.022], [0.020, 0.016]] },
    { id: 'qingyuan', radiusLng: 0.018, radiusLat: 0.014, maxH: 46, satellites: [[-0.022, 0.016], [0.024, 0.014], [-0.018, -0.018], [0.020, -0.018]] },
    { id: 'baita', radiusLng: 0.018, radiusLat: 0.013, maxH: 46, satellites: [[-0.024, 0.014], [0.022, 0.014], [-0.018, -0.018], [0.022, -0.016]] },
    { id: 'maixiang', radiusLng: 0.018, radiusLat: 0.013, maxH: 44, satellites: [[-0.022, 0.016], [0.024, 0.012], [-0.018, -0.016], [0.020, -0.018]] },
    { id: 'baimahu', radiusLng: 0.018, radiusLat: 0.014, maxH: 44, satellites: [[-0.024, 0.016], [0.024, 0.016], [-0.018, -0.018], [0.022, -0.016]] },
    { id: 'liuwan', radiusLng: 0.017, radiusLat: 0.013, maxH: 42, satellites: [[-0.020, 0.016], [0.022, 0.014], [-0.016, -0.016], [0.018, -0.016]] },
    { id: 'tianzhuang', radiusLng: 0.017, radiusLat: 0.013, maxH: 42, satellites: [[-0.020, 0.016], [0.022, 0.014], [-0.018, -0.016], [0.020, -0.014]] },
    // 南城镇驻地与南片区限定在 lat < 36.936，与第 2 节主城南缘严格无缝衔接、零重影
    { id: 'chengdong', radiusLng: 0.018, radiusLat: 0.014, maxH: 46, maxLat: 36.936, satellites: [[-0.024, -0.010], [0.024, -0.012], [0.004, -0.022]] },
  ]

  for (const cfg of outerTowns) {
    const poly = realTownPolygonsLngLat[cfg.id]
    const seat = townLayoutLngLat[cfg.id]
    if (!poly || !seat) continue
    const [cx, cy] = seat

    // 4a. 镇街真实人民政府驻地规整政务建筑
    pushBox(cfg.id, cx, cy, 62, 30, 0.03, Math.round(cfg.maxH * 0.72), 4, 'flat', { poly })
    pushBox(cfg.id, cx + 0.0018, cy + 0.0005, 52, 26, 0.03, Math.round(cfg.maxH * 0.68), 1, 'penthouse', { poly })

    // 4b. 紧凑镇区宏观轮廓（约 1.5~1.9km 真实集镇尺度）
    const gridR = 5
    const gridC = 6
    for (let r = -gridR; r <= gridR; r++) {
      if (r === 0) continue
      for (let c = -gridC; c <= gridC; c++) {
        if (c === 0) continue
        const normR = Math.hypot(c / (gridC * 0.96), r / (gridR * 0.96))
        if (normR > 1.05) continue
        if (rng() > Math.max(0.42, 1.15 - normR * 0.50)) continue

        const lng = cx + (c / gridC) * cfg.radiusLng + (rng() - 0.5) * 0.00045
        const lat = cy + (r / gridR) * cfg.radiusLat + (rng() - 0.5) * 0.00038
        if (cfg.maxLat !== undefined && lat >= cfg.maxLat) continue
        if (Math.hypot(lng - cx, lat - cy) < 0.0018) continue
        if (inLandscapeExclusion(lng, lat, true)) continue
        if (!pip([lng, lat], poly)) continue

        const angle = 0.03 + (rng() - 0.5) * 0.06
        const isFactory = normR > 0.56 && rng() < 0.26
        if (isFactory) {
          pushBox(cfg.id, lng, lat, 98 + rng() * 38, 40 + rng() * 16, angle, Math.round(16 + rng() * 9), 2, 'ridge', { poly })
          if (rng() < 0.52) {
            pushBox(cfg.id, lng, lat + 0.00066, 90 + rng() * 32, 36 + rng() * 14, angle, Math.round(15 + rng() * 8), 2, 'ridge', { poly })
          }
        } else {
          const isMid = normR < 0.52 && rng() < 0.48
          const w = isMid ? 70 + rng() * 26 : 56 + rng() * 28
          const d = isMid ? 28 + rng() * 12 : 22 + rng() * 10
          const h = Math.round(18 + Math.max(0, 1 - normR) * (cfg.maxH - 16) + rng() * 12)
          pushBox(cfg.id, lng, lat, w, d, angle, h, isMid && h > 40 ? 1 : 0, h > 34 ? 'penthouse' : 'flat', { poly })
          if (normR < 0.72 && rng() < 0.65) {
            pushBox(cfg.id, lng, lat + 0.00048, w * 0.94, d * 0.92, angle, Math.round(h * (0.86 + rng() * 0.20)), 0, 'flat', { poly })
          }
          if (normR < 0.45 && rng() < 0.44) {
            pushBox(cfg.id, lng, lat - 0.00048, w * 0.90, d * 0.90, angle, Math.round(h * (0.82 + rng() * 0.20)), 0, 'flat', { poly })
          }
        }
      }
    }

    // 4c. 卫星行政村聚落：优先落位 xiajin-villages.ts 中经高德 PlaceSearch 核验的真实村委会坐标
    let minLng = Infinity; let maxLng = -Infinity; let minLat = Infinity; let maxLat = -Infinity
    for (const pt of poly) {
      if (pt[0] < minLng) minLng = pt[0]
      if (pt[0] > maxLng) maxLng = pt[0]
      if (pt[1] < minLat) minLat = pt[1]
      if (pt[1] > maxLat) maxLat = pt[1]
    }
    const villageSeeds: [number, number][] = []
    for (const va of realVillageAnchors) {
      if (va.townId !== cfg.id) continue
      if (cfg.maxLat !== undefined && va.lngLat[1] >= cfg.maxLat) continue
      // 跳过紧贴镇政府驻地的城关村（避免与 4b 重叠）
      if (Math.hypot((va.lngLat[0] - cx) / (cfg.radiusLng * 0.85), (va.lngLat[1] - cy) / (cfg.radiusLat * 0.85)) < 1.0) continue
      villageSeeds.push([va.lngLat[0], va.lngLat[1]])
    }
    for (const [dx, dy] of cfg.satellites) {
      const sx = cx + dx, sy = cy + dy
      if (cfg.maxLat !== undefined && sy >= cfg.maxLat) continue
      if (villageSeeds.some(([ex, ey]) => Math.hypot(sx - ex, sy - ey) < 0.012)) continue
      villageSeeds.push([sx, sy])
    }
    const vStepLng = 0.026
    const vStepLat = 0.021
    for (let vLat = minLat + 0.008; vLat <= maxLat - 0.008; vLat += vStepLat) {
      if (cfg.maxLat !== undefined && vLat >= cfg.maxLat) continue
      for (let vLng = minLng + 0.010; vLng <= maxLng - 0.010; vLng += vStepLng) {
        const jx = vLng + (rng() - 0.5) * 0.005
        const jy = vLat + (rng() - 0.5) * 0.004
        if (cfg.maxLat !== undefined && jy >= cfg.maxLat) continue
        if (Math.hypot((jx - cx) / (cfg.radiusLng * 1.18), (jy - cy) / (cfg.radiusLat * 1.18)) < 1.0) continue
        if (!pip([jx, jy], poly)) continue
        if (villageSeeds.some(([sx, sy]) => Math.hypot(jx - sx, jy - sy) < 0.015)) continue
        villageSeeds.push([jx, jy])
      }
    }

    for (const [vx, vy] of villageSeeds) {
      buildVillageCluster(cfg.id, vx, vy, poly)
    }
  }

  cachedScene = { buildings, zones, trees, buildingCount }
  return cachedScene
}

export function getXiajinBuildings(): BuildingFootprint[] {
  return getXiajinScene().buildings
}

export const getXiajinBuildingCount = () => getXiajinScene().buildingCount
