/**
 * 夏津县真实生态公园、湿地湖泊、平原水库、古桑森林、实景跨河路桥与城区行道树数据集。
 * - 全部 27 处公园/水域边界、6 座跨河桥梁与 525 棵城区主干道行道树均直接提取自高德地图 JS API 2.0 实景底图（zoom 14.0–15.8），
 *   1:1 严格贴合真实弯曲湖岸、道路红线与河道中心线，彻底消除建筑压河、假湖与裸露街区。
 */
import { waterwaysLngLat, type MapPoint } from './xiajin-map'
import { AMAP_TRUTH_POLYS, AMAP_TRUTH_BRIDGES, AMAP_STREET_TREES } from './xiajin-amap-truth'
import type { TreeClusterPoint } from './xiajin-buildings'

export interface DynamicLandscapeZone {
  id: string
  name: string
  kind: 'park' | 'meadow' | 'lake'
  center: MapPoint
  polygon: MapPoint[]
  showLabel?: boolean
  urbanOnly?: boolean
}

export interface ParkBridgeSpec {
  id: string
  center: MapPoint
  spanM: number
  widthM: number
  archHeightM: number
  angleRad: number
}

export interface ParkPavilionSpec {
  id: string
  center: MapPoint
  sizeM: number
  heightM: number
  angleRad?: number
}

export interface ParkDeckSpec {
  id: string
  center: MapPoint
  widthM: number
  depthM: number
  angleRad: number
}

export interface ParkPathSpec {
  id: string
  widthM: number
  points: MapPoint[]
  closed?: boolean
}

export interface ParkStreamSpec {
  id: string
  widthM: number
  speed: number
  points: MapPoint[]
}

const COS_LAT = Math.cos((36.98 * Math.PI) / 180)
const M_PER_LAT = 111320
const M_PER_LNG = 111320 * COS_LAT
const DEG_PER_M_LAT = 1 / M_PER_LAT
const DEG_PER_M_LNG = 1 / M_PER_LNG

function offsetLngLat(origin: MapPoint, dxM: number, dyM: number): MapPoint {
  return [
    Number((origin[0] + dxM * DEG_PER_M_LNG).toFixed(6)),
    Number((origin[1] + dyM * DEG_PER_M_LAT).toFixed(6)),
  ]
}

const polyOf = (id: string) => AMAP_TRUTH_POLYS[id]!

export const REAL_SHUCHENG_PARK: MapPoint = polyOf('shucheng-park').center
export const REAL_RENMIN_PARK: MapPoint = polyOf('renmin-park').center
export const REAL_QINGYI_PARK: MapPoint = polyOf('qingyi-park').center
export const REAL_CHAOYANG_PARK: MapPoint = polyOf('chaoyang-park').center
export const REAL_JIULONGKOU_PARK: MapPoint = polyOf('jiulongkou-wetland-west').center
export const REAL_LONGHU_PARK: MapPoint = polyOf('longhu-lake').center
export const REAL_HUIJIN_LAKE: MapPoint = polyOf('huijin-lake').center
export const REAL_XISHAHE_RES_N: MapPoint = polyOf('xishahe-res-north').center
export const REAL_XISHAHE_RES_S: MapPoint = polyOf('xishahe-res-south').center
export const REAL_GUSANG_CORE: MapPoint = polyOf('gusang-forest-south').center
export const REAL_HQ_GARDEN: MapPoint = [116.013001, 36.95478]

export const xiajinDynamicLandscapes: DynamicLandscapeZone[] = [
  // ── 一、高德实景像素级精准提取的真实绿地、湿地公园与黄河故道森林 ──────────────────
  {
    id: 'jiulongkou-wetland-west',
    name: '九龙口国家湿地公园',
    kind: 'park',
    ...polyOf('jiulongkou-wetland-west'),
    showLabel: true,
  },
  {
    id: 'jiulongkou-wetland-east',
    name: '九龙口湿地东区',
    kind: 'park',
    ...polyOf('jiulongkou-wetland-east'),
  },
  {
    id: 'shucheng-park',
    name: '鄃城公园',
    kind: 'park',
    ...polyOf('shucheng-park'),
    showLabel: true,
    urbanOnly: true,
  },
  {
    id: 'renmin-park',
    name: '人民公园',
    kind: 'park',
    ...polyOf('renmin-park'),
    showLabel: true,
    urbanOnly: true,
  },
  {
    id: 'qingyi-park',
    name: '清漪公园',
    kind: 'park',
    ...polyOf('qingyi-park'),
    showLabel: true,
    urbanOnly: true,
  },
  {
    id: 'qingyi-pond-park',
    name: '清漪滨水绿地',
    kind: 'park',
    ...polyOf('qingyi-pond-park'),
    urbanOnly: true,
  },
  {
    id: 'chaoyang-park',
    name: '朝阳公园',
    kind: 'park',
    ...polyOf('chaoyang-park'),
    showLabel: true,
    urbanOnly: true,
  },
  {
    id: 'longhu-park-green',
    name: '龙湖绿地',
    kind: 'park',
    ...polyOf('longhu-park-green'),
    urbanOnly: true,
  },
  {
    id: 'huimeng-park-green',
    name: '会盟公园',
    kind: 'park',
    ...polyOf('huimeng-park-green'),
    showLabel: true,
    urbanOnly: true,
  },
  {
    id: 'baimahu-park',
    name: '白马湖镇公园',
    kind: 'park',
    ...polyOf('baimahu-park'),
    urbanOnly: true,
  },
  {
    id: 'gusang-forest-south',
    name: '黄河故道森林公园',
    kind: 'meadow',
    ...polyOf('gusang-forest-south'),
    showLabel: true,
  },
  {
    id: 'gusang-forest-north',
    name: '黄河故道北林区',
    kind: 'meadow',
    ...polyOf('gusang-forest-north'),
  },

  // ── 二、高德实景 100% 真实水域（#B2CEFE 像素级弯曲岸线提取，已剔除白马湖非水域卫生院误标） ──
  {
    id: 'huijin-lake',
    name: '惠津湖',
    kind: 'lake',
    ...polyOf('huijin-lake'),
    showLabel: true,
  },
  {
    id: 'xishahe-res-north',
    name: '西沙河水库',
    kind: 'lake',
    ...polyOf('xishahe-res-north'),
    showLabel: true,
  },
  {
    id: 'xishahe-res-south',
    name: '西沙河水库南库',
    kind: 'lake',
    ...polyOf('xishahe-res-south'),
  },
  {
    id: 'jiulongkou-lake-nw',
    name: '九龙口湿地西北塘',
    kind: 'lake',
    ...polyOf('jiulongkou-lake-nw'),
    urbanOnly: true,
  },
  {
    id: 'jiulongkou-lake-west',
    name: '九龙口湿地西湖',
    kind: 'lake',
    ...polyOf('jiulongkou-lake-west'),
    urbanOnly: true,
  },
  {
    id: 'jiulongkou-lake-east',
    name: '九龙口湿地东湖',
    kind: 'lake',
    ...polyOf('jiulongkou-lake-east'),
    urbanOnly: true,
  },
  {
    id: 'renmin-park-pond',
    name: '人民公园池塘',
    kind: 'lake',
    ...polyOf('renmin-park-pond'),
    urbanOnly: true,
  },
  {
    id: 'qingyi-west-pond',
    name: '清漪西池',
    kind: 'lake',
    ...polyOf('qingyi-west-pond'),
    urbanOnly: true,
  },
  {
    id: 'longhu-lake',
    name: '龙湖公园',
    kind: 'lake',
    ...polyOf('longhu-lake'),
    showLabel: true,
    urbanOnly: true,
  },
  {
    id: 'huimeng-pond',
    name: '会盟公园水潭',
    kind: 'lake',
    ...polyOf('huimeng-pond'),
    urbanOnly: true,
  },
  {
    id: 'gusang-wetland-lake',
    name: '古桑湿地湖',
    kind: 'lake',
    ...polyOf('gusang-wetland-lake'),
  },
  {
    id: 'gusang-sw-pond',
    name: '古桑西南塘',
    kind: 'lake',
    ...polyOf('gusang-sw-pond'),
  },
  {
    id: 'liuwu-west-basin',
    name: '六五河西蓄水塘',
    kind: 'lake',
    ...polyOf('liuwu-west-basin'),
  },
  {
    id: 'debai-eco-lake',
    name: '德百温泉生态湖',
    kind: 'lake',
    ...polyOf('debai-eco-lake'),
  },
  {
    id: 'debai-north-lake',
    name: '德百北湖',
    kind: 'lake',
    ...polyOf('debai-north-lake'),
  },
]

export const parkStreams: ParkStreamSpec[] = []

/** 6 座高德实景跨河道路交点精准桥梁（卫运河 G308、六五河中山/河津/G240/东环、马颊河 G308） */
export const parkBridges: ParkBridgeSpec[] = AMAP_TRUTH_BRIDGES

/** 真实公园陆地观景凉亭（全部安放在公园干爽绿地/湖岸陆地，严避公路与水体） */
export const parkPavilions: ParkPavilionSpec[] = [
  { id: 'pav-shucheng', center: [116.0070, 36.9606], sizeM: 8.8, heightM: 7.6, angleRad: 0.04 },
  { id: 'pav-renmin-e', center: [116.0085, 36.9739], sizeM: 9.6, heightM: 8.2, angleRad: 0.06 },
  { id: 'pav-jiulongkou', center: [116.0168, 36.9808], sizeM: 9.8, heightM: 8.4, angleRad: -0.14 },
  { id: 'pav-longhu-bank', center: [115.9788, 36.9514], sizeM: 9.4, heightM: 8.0, angleRad: 0.10 },
  { id: 'pav-huijin-bank', center: [116.0442, 37.0085], sizeM: 12.0, heightM: 9.8, angleRad: 0.14 },
  { id: 'pav-gusang-1', center: [116.1160, 37.0402], sizeM: 12.2, heightM: 10.0, angleRad: 0.12 },
]

/** 沿真实湖岸陆地边缘伸出的滨水亲水观景木平台 */
export const parkDecks: ParkDeckSpec[] = [
  { id: 'deck-huijin-west', center: [116.0458, 37.0076], widthM: 34, depthM: 13, angleRad: 0.18 },
  { id: 'deck-huijin-south', center: [116.0532, 37.0038], widthM: 38, depthM: 13, angleRad: 0.06 },
  { id: 'deck-longhu-east', center: [115.9822, 36.9534], widthM: 20, depthM: 9, angleRad: 1.45 },
]

export const parkPaths: ParkPathSpec[] = []

// ── 精准几何避水工具 ──
function pipLngLat(pt: MapPoint, poly: MapPoint[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i]![0], yi = poly[i]![1], xj = poly[j]![0], yj = poly[j]![1]
    if (((yi > pt[1]) !== (yj > pt[1])) && (pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi)) {
      inside = !inside
    }
  }
  return inside
}

function pointSegDistM(pt: MapPoint, a: MapPoint, b: MapPoint): number {
  const px = (pt[0] - a[0]) * M_PER_LNG
  const py = (pt[1] - a[1]) * M_PER_LAT
  const dx = (b[0] - a[0]) * M_PER_LNG
  const dy = (b[1] - a[1]) * M_PER_LAT
  const l2 = dx * dx + dy * dy
  if (l2 < 1e-6) return Math.hypot(px, py)
  const t = Math.max(0, Math.min(1, (px * dx + py * dy) / l2))
  return Math.hypot(px - dx * t, py - dy * t)
}

function distToPolyEdgeM(pt: MapPoint, poly: MapPoint[]): number {
  let best = Infinity
  for (let i = 0; i < poly.length; i++) {
    const d = pointSegDistM(pt, poly[i]!, poly[(i + 1) % poly.length]!)
    if (d < best) best = d
  }
  return best
}

function signedAreaLngLat(poly: MapPoint[]): number {
  let a = 0
  for (let i = 0; i < poly.length; i++) {
    const p0 = poly[i]!, p1 = poly[(i + 1) % poly.length]!
    a += p0[0] * p1[1] - p1[0] * p0[1]
  }
  return a * 0.5
}

/** 公园生态树阵 + 环湖垂柳 + 县纪委礼仪绿化 + 525 棵高德实景主干道人行道行道树（全量避水过滤，零树入水） */
export function buildParkTreeGroves(): TreeClusterPoint[] {
  const out: TreeClusterPoint[] = []
  let seed = 2468135
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }

  const lakes = xiajinDynamicLandscapes.filter(z => z.kind === 'lake')
  const riverCurves = waterwaysLngLat.map(w => ({
    pts: w.points,
    clearM: w.widthM * 0.55 + 8,
  }))

  const isInWater = (pt: MapPoint): boolean => {
    for (const lk of lakes) {
      if (pipLngLat(pt, lk.polygon)) return true
      if (distToPolyEdgeM(pt, lk.polygon) < 7) return true
    }
    for (const rv of riverCurves) {
      for (let i = 0; i < rv.pts.length - 1; i++) {
        if (pointSegDistM(pt, rv.pts[i]!, rv.pts[i + 1]!) < rv.clearM) return true
      }
    }
    return false
  }

  const tryPushTree = (pt: MapPoint, radius: number, height: number) => {
    if (isInWater(pt)) return
    out.push({
      center: [Number(pt[0].toFixed(6)), Number(pt[1].toFixed(6))],
      radius,
      height,
    })
  }

  for (const zone of xiajinDynamicLandscapes) {
    const poly = zone.polygon
    if (zone.kind === 'lake') {
      const bankCount = zone.id === 'huijin-lake' ? 28 : zone.id.startsWith('xishahe') ? 16 : zone.id === 'longhu-lake' ? 12 : 4
      const outSign = signedAreaLngLat(poly) >= 0 ? 1 : -1
      for (let i = 0; i < bankCount; i++) {
        const idx = Math.floor((i / bankCount) * poly.length) % poly.length
        const a = poly[idx]!
        const b = poly[(idx + 1) % poly.length]!
        const f = 0.20 + nextRand() * 0.60
        const bx = a[0] + (b[0] - a[0]) * f
        const by = a[1] + (b[1] - a[1]) * f
        const dxM = (b[0] - a[0]) * M_PER_LNG
        const dyM = (b[1] - a[1]) * M_PER_LAT
        const len = Math.hypot(dxM, dyM) || 1
        const nx = (dyM / len) * outSign
        const ny = (-dxM / len) * outSign
        const outDistM = 16 + nextRand() * 14
        const pt: MapPoint = [bx + nx * outDistM * DEG_PER_M_LNG, by + ny * outDistM * DEG_PER_M_LAT]
        tryPushTree(pt, 4.8 + nextRand() * 2.4, 8.2 + nextRand() * 3.8)
      }
      continue
    }

    let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity
    for (const p of poly) {
      if (p[0] < minLng) minLng = p[0]
      if (p[0] > maxLng) maxLng = p[0]
      if (p[1] < minLat) minLat = p[1]
      if (p[1] > maxLat) maxLat = p[1]
    }
    const targetCount = zone.kind === 'meadow'
      ? 36
      : zone.id.startsWith('jiulongkou') ? 18 : 16
    let placed = 0
    for (let attempt = 0; attempt < targetCount * 12 && placed < targetCount; attempt++) {
      const lng = minLng + nextRand() * (maxLng - minLng)
      const lat = minLat + nextRand() * (maxLat - minLat)
      const pt: MapPoint = [lng, lat]
      if (!pipLngLat(pt, poly)) continue
      if (isInWater(pt)) continue
      out.push({
        center: [Number(lng.toFixed(6)), Number(lat.toFixed(6))],
        radius: 4.4 + nextRand() * 2.6,
        height: 7.6 + nextRand() * 3.8,
      })
      placed++
    }
  }

  // 高德实景主干道人行道真实行道树（花园街/锦纺街/体育街/河津街/中山路/银城路/G308/G240/东环西环双侧树冠）
  for (let i = 0; i < AMAP_STREET_TREES.length; i++) {
    const pt = AMAP_STREET_TREES[i]!
    tryPushTree(pt, 4.4 + nextRand() * 1.6, 6.4 + nextRand() * 2.2)
  }

  // 县纪委监委院落（银城街道花园街49号）礼仪松柏与银杏围合绿化
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.16
    const dist = 38 + (i % 2) * 7
    tryPushTree(
      offsetLngLat(REAL_HQ_GARDEN, Math.cos(a) * dist, Math.sin(a) * dist * 0.85),
      4.2 + (i % 3) * 0.7,
      7.4 + (i % 3) * 1.2,
    )
  }

  return out
}
