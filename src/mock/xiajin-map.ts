/**
 * 夏津县地图底图与真实乡镇街道行政区划坐标（汇报版风险一张图与监督态势驾驶舱使用）。
 * - 县界与 10 镇 2 乡 2 个街道边界：依据全国四级行政区划公开矢量库（夏津县 371427，WGS-84 经标准算法转换为 GCJ-02）
 *   固化在 xiajin-boundaries.ts 中，供高德 JS API 2.0 免费基础底图叠加与本地离线沙盘共用，零收费接口调用；
 * - 省级经济开发区（夏津经济开发区）叠加在银城街道东北部产城核心片区，不破坏 14 个法定镇街真实区划边界。
 */
import {
  REAL_GEO_BOUNDS,
  realCountyOutlineLngLat,
  realInternalBordersLngLat,
  realTownPolygonsLngLat,
  realTownCentersLngLat,
} from './xiajin-boundaries'
import { AMAP_TRUTH_RIVERS } from './xiajin-amap-truth'

export type MapPoint = [number, number]
export const MAP_W = 480
export const MAP_H = 350

/** 夏津县（adcode 371427）精确 GCJ-02 边界与 480×350 离线画布仿射参数 */
export const SVG_BOUNDS = { minX: 22, maxX: 458, minY: 20, maxY: 326 } as const
export const GEO_BOUNDS = REAL_GEO_BOUNDS

/** 夏津县几何中心、县纪委监委真实坐标（银城街道花园街49号，高德 PlaceSearch GCJ-02 核验）及省级经济开发区坐标 */
export const XIAJIN_CENTER: MapPoint = [116.015, 37.012]
export const XIAJIN_HQ_LNGLAT: MapPoint = [116.013001, 36.95478]
export const XIAJIN_HQ_ADDRESS = '山东省德州市夏津县银城街道花园街49号（锦纺街与体育街交叉口西北100米）'
export const XIAJIN_EDZ_LNGLAT: MapPoint = [116.05581, 36.97725]

/** 将 480×350 画布坐标还原为夏津县真实 GCJ-02 [lng, lat] 坐标 */
export function svgToLngLat(pt: MapPoint): MapPoint {
  const lng = GEO_BOUNDS.minLng + ((pt[0] - SVG_BOUNDS.minX) / (SVG_BOUNDS.maxX - SVG_BOUNDS.minX)) * (GEO_BOUNDS.maxLng - GEO_BOUNDS.minLng)
  const lat = GEO_BOUNDS.maxLat - ((pt[1] - SVG_BOUNDS.minY) / (SVG_BOUNDS.maxY - SVG_BOUNDS.minY)) * (GEO_BOUNDS.maxLat - GEO_BOUNDS.minLat)
  return [Number(lng.toFixed(5)), Number(lat.toFixed(5))]
}

/** 将夏津县真实 GCJ-02 [lng, lat] 投影到 480×350 离线画布坐标 */
export function lngLatToSvg(pt: MapPoint): MapPoint {
  const x = SVG_BOUNDS.minX + ((pt[0] - GEO_BOUNDS.minLng) / (GEO_BOUNDS.maxLng - GEO_BOUNDS.minLng)) * (SVG_BOUNDS.maxX - SVG_BOUNDS.minX)
  const y = SVG_BOUNDS.minY + ((GEO_BOUNDS.maxLat - pt[1]) / (GEO_BOUNDS.maxLat - GEO_BOUNDS.minLat)) * (SVG_BOUNDS.maxY - SVG_BOUNDS.minY)
  return [Number(x.toFixed(1)), Number(y.toFixed(1))]
}

/** 真实 GCJ-02 县界、14 镇街闭合多边形及唯一共享内部虚线边界 */
export const countyOutlineLngLat: MapPoint[] = realCountyOutlineLngLat
export const internalBordersLngLat: MapPoint[][] = realInternalBordersLngLat
export const townPolygonsLngLat: Record<string, MapPoint[]> = realTownPolygonsLngLat

/** 480×350 离线沙盘同步使用同一套真实行政区划投影边界 */
export const countyOutline: MapPoint[] = realCountyOutlineLngLat.map(lngLatToSvg)
export const internalBordersSvg: MapPoint[][] = realInternalBordersLngLat.map(arc => arc.map(lngLatToSvg))
export const townPolygonsSvg: Record<string, MapPoint[]> = Object.fromEntries(
  Object.entries(realTownPolygonsLngLat).map(([k, poly]) => [k, poly.map(lngLatToSvg)]),
)

/** 夏津县 10 镇 2 乡 2 个街道真实人民政府/街道办驻地坐标（高德 PlaceSearch GCJ-02 逐点核验） + 省级经开区核心 */
export const townLayoutLngLat: Record<string, MapPoint> = {
  ...realTownCentersLngLat,
  chengxi: [116.012074, 36.95993],      // 银城街道办事处（河津街北临）
  beichen: [115.99308, 37.003205],      // 北城街道办事处
  chengdong: [116.008038, 36.92121],    // 南城镇人民政府
  kaifaqu: XIAJIN_EDZ_LNGLAT,           // 夏津经济开发区（省级）
  qinghe: [116.149552, 36.981794],      // 东李官屯镇人民政府
  xinqiao: [115.897963, 36.979366],     // 双庙镇人民政府
  sangyuan: [116.141363, 37.092537],    // 苏留庄镇人民政府
  xilin: [116.031045, 37.08039],        // 新盛店镇人民政府
  donghe: [116.204057, 37.067939],      // 雷集镇人民政府
  qingyuan: [115.827229, 36.988281],    // 郑保屯镇人民政府
  baita: [115.944854, 36.907645],       // 宋楼镇人民政府
  maixiang: [116.108748, 36.915936],    // 香赵庄镇人民政府
  baimahu: [115.829277, 36.953263],     // 白马湖镇人民政府（邻真实白马湖生态水塘与干渠）
  liuwan: [115.852164, 37.045288],      // 渡口驿乡人民政府
  tianzhuang: [115.971346, 37.031591],  // 田庄乡人民政府
}

/** 15 个属地单元在 480×350 离线画布上的投影中心点 */
export const townLayout: Record<string, MapPoint> = Object.fromEntries(
  Object.entries(townLayoutLngLat).map(([k, p]) => [k, lngLatToSvg(p)]),
)

/** 县城与经开区微防重叠标牌落点（其余 13 镇街直接使用真实多边形几何中心） */
export const townLabelOffsetLngLat: Partial<Record<string, MapPoint>> = {
  chengxi: [116.019, 36.960],   // 银城城区偏东北微调，紧邻城中心且与花园街49号县纪委标牌自然分隔
  kaifaqu: [116.060, 36.980],   // 经开区落于省级园区片区核心
}

/** 县纪委监委监督中心画布坐标（银城街道县城核心） */
export const hqPoint: MapPoint = lngLatToSvg(XIAJIN_HQ_LNGLAT)

/** 夏津县真实主干河道与城区水渠 GCJ-02 动效水系（严格遵循西南高、东北低自然流向，按高德实景底图核验描点） */
export interface WaterwayGeo {
  id: string
  name: string
  widthM: number
  speed: number
  /** true 表示城区/灌区渠道（不额外绘制宽草岸，避免覆盖街道与湿地湖泊）；false 为乡野骨干干流 */
  urban?: boolean
  points: MapPoint[]
}

export const waterwaysLngLat: WaterwayGeo[] = [
  {
    id: 'weiyun-canal',
    name: '卫运河（西界运河主干）',
    widthM: 88,
    speed: 1.0,
    urban: false,
    points: AMAP_TRUTH_RIVERS['weiyun-canal']!,
  },
  {
    id: 'majia-river',
    name: '马颊河（东翼干流水系）',
    widthM: 84,
    speed: 1.05,
    urban: false,
    points: AMAP_TRUTH_RIVERS['majia-river']!,
  },
  {
    id: 'liuwu-river',
    name: '六五河（穿城东北骨干水系）',
    widthM: 25,
    speed: 1.0,
    urban: true,
    points: AMAP_TRUTH_RIVERS['liuwu-river']!,
  },
  {
    id: 'liuwu-new',
    name: '六五新河（城西穿城水系）',
    widthM: 22,
    speed: 1.15,
    urban: true,
    points: AMAP_TRUTH_RIVERS['liuwu-new']!,
  },
  {
    id: 'qingnian-urban',
    name: '青年河（城北生态水系）',
    widthM: 18,
    speed: 1.15,
    urban: true,
    points: AMAP_TRUTH_RIVERS['qingnian-urban']!,
  },
  {
    id: 'qingnian-sw',
    name: '青年河南支（城西南支渠）',
    widthM: 18,
    speed: 1.1,
    urban: true,
    points: AMAP_TRUTH_RIVERS['qingnian-sw']!,
  },
  {
    id: 'shahe-river',
    name: '沙河（双庙—田庄水系）',
    widthM: 24,
    speed: 1.05,
    urban: false,
    points: AMAP_TRUTH_RIVERS['shahe-river']!,
  },
  {
    id: 'jiulongkou-feeder',
    name: '九龙口西引水渠（湿地西廊）',
    widthM: 10,
    speed: 1.2,
    urban: true,
    points: AMAP_TRUTH_RIVERS['jiulongkou-feeder']!,
  },
  {
    id: 'jiulongkou-outfall',
    name: '九龙口东退水渠（湿地东廊）',
    widthM: 9,
    speed: 1.2,
    urban: true,
    points: AMAP_TRUTH_RIVERS['jiulongkou-outfall']!,
  },
  {
    id: 'yincheng-south-canal',
    name: '银城南支渠（城区生态河渠）',
    widthM: 15,
    speed: 1.2,
    urban: true,
    points: AMAP_TRUTH_RIVERS['yincheng-south-canal']!,
  },
  {
    id: 'chengzhong-moat',
    name: '城中护城渠（花园街西侧河道）',
    widthM: 18,
    speed: 1.2,
    urban: true,
    points: AMAP_TRUTH_RIVERS['chengzhong-moat']!,
  },
  {
    id: 'downtown-south-canal',
    name: '城南排水渠（西城南北河渠）',
    widthM: 18,
    speed: 1.15,
    urban: true,
    points: AMAP_TRUTH_RIVERS['downtown-south-canal']!,
  },
  {
    id: 'baimahu-canal',
    name: '白马湖干渠（白马湖镇水系）',
    widthM: 14,
    speed: 1.1,
    urban: true,
    points: AMAP_TRUTH_RIVERS['baimahu-canal']!,
  },
  {
    id: 'gudao-east-canal',
    name: '故道东干渠（东北灌区主渠）',
    widthM: 22,
    speed: 1.0,
    urban: true,
    points: AMAP_TRUTH_RIVERS['gudao-east-canal']!,
  },
]

/** 离线沙盘与登录页同步使用同一套真实 GCJ-02 水系投影，按河宽比例分级渲染线宽 */
export const waterways: { id: string; name: string; d: string; widthPx: number }[] = waterwaysLngLat.map(w => ({
  id: w.id,
  name: w.name,
  widthPx: Number(Math.max(1.5, Math.min(4.8, 1.1 + w.widthM * 0.030)).toFixed(2)),
  d: 'M' + w.points.map(pt => {
    const [x, y] = lngLatToSvg(pt)
    return `${x.toFixed(1)},${y.toFixed(1)}`
  }).join('L'),
}))

/** 县域核心监督数据流光干道（沿干线汇聚至花园街49号县纪委中枢） */
export const trunkRoadsLngLat: MapPoint[][] = [
  [[116.168, 36.988], [116.112, 36.976], [116.058, 36.968], XIAJIN_HQ_LNGLAT],
  [[115.845, 36.985], [115.905, 36.972], [115.955, 36.960], XIAJIN_HQ_LNGLAT],
  [[116.060, 37.072], [116.036, 37.032], [116.018, 36.992], XIAJIN_HQ_LNGLAT],
  [[116.152, 37.062], [116.098, 37.022], [116.048, 36.984], XIAJIN_HQ_LNGLAT],
  [[115.935, 36.912], [115.965, 36.928], [115.986, 36.940], XIAJIN_HQ_LNGLAT],
]

/** 示意县域干道骨架（离线政务沙盘使用：连通县城与各乡镇） */
export const trunkRoads: { id: string; d: string }[] = [
  { id: 'road-ns', d: 'M256,42 Q242,148 232,246 Q226,282 232,316' },
  { id: 'road-ew', d: 'M66,242 Q148,244 232,246 Q328,224 410,164' },
  { id: 'road-ne', d: 'M98,154 Q168,198 232,246 Q304,174 398,128' },
]

/** 示意聚落与城区白模体块（离线三维沙盘使用，围绕县城、省级经开区与 14 镇街真实质心布置） */
export interface BuildingBlock { x: number; y: number; w: number; h: number; elev: number; core?: boolean; edz?: boolean; hq?: boolean }

export const sandtableBlocks: BuildingBlock[] = [
  // 县城核心区高密度建筑群（银城/北城/南城全片区，含花园街49号县纪委中枢主楼）
  { x: 204, y: 230, w: 8, h: 5, elev: 11, core: true }, { x: 213, y: 229, w: 10, h: 5, elev: 14, core: true },
  { x: 224, y: 228, w: 11, h: 6, elev: 17, core: true }, { x: 237, y: 231, w: 12, h: 6, elev: 19, core: true },
  { x: 250, y: 234, w: 9, h: 5, elev: 12, core: true }, { x: 206, y: 239, w: 9, h: 5, elev: 13, core: true },
  { x: 217, y: 240, w: 10, h: 6, elev: 16, core: true }, { x: 233, y: 243, w: 9, h: 5, elev: 23, core: true, hq: true },
  { x: 244, y: 243, w: 9, h: 5, elev: 15, core: true }, { x: 255, y: 242, w: 8, h: 5, elev: 11, core: true },
  { x: 210, y: 249, w: 9, h: 5, elev: 12, core: true }, { x: 221, y: 251, w: 10, h: 6, elev: 15, core: true },
  { x: 234, y: 252, w: 10, h: 5, elev: 14, core: true }, { x: 246, y: 253, w: 9, h: 5, elev: 11, core: true },
  { x: 215, y: 220, w: 9, h: 5, elev: 12, core: true }, { x: 227, y: 219, w: 10, h: 5, elev: 15, core: true },
  { x: 240, y: 222, w: 9, h: 5, elev: 12, core: true }, { x: 196, y: 236, w: 8, h: 5, elev: 10, core: true },
  { x: 198, y: 246, w: 9, h: 5, elev: 10, core: true }, { x: 226, y: 261, w: 10, h: 5, elev: 11, core: true },
  // 北城街道聚落群
  { x: 218, y: 192, w: 9, h: 5, elev: 11, core: true }, { x: 228, y: 195, w: 10, h: 5, elev: 13, core: true },
  { x: 240, y: 197, w: 10, h: 5, elev: 12, core: true }, { x: 252, y: 193, w: 8, h: 5, elev: 10 },
  { x: 224, y: 204, w: 9, h: 5, elev: 11, core: true }, { x: 236, y: 206, w: 9, h: 5, elev: 11 },
  { x: 214, y: 204, w: 8, h: 4, elev: 9 }, { x: 246, y: 205, w: 8, h: 4, elev: 9 },
  // 夏津经济开发区（省级）高密度标准厂房与科创楼群
  { x: 257, y: 211, w: 12, h: 5, elev: 11, edz: true }, { x: 271, y: 210, w: 14, h: 6, elev: 11, edz: true },
  { x: 287, y: 212, w: 13, h: 5, elev: 10, edz: true }, { x: 259, y: 219, w: 12, h: 6, elev: 14, edz: true },
  { x: 273, y: 219, w: 14, h: 6, elev: 11, edz: true }, { x: 289, y: 220, w: 12, h: 5, elev: 10, edz: true },
  { x: 262, y: 228, w: 12, h: 5, elev: 10, edz: true }, { x: 276, y: 228, w: 13, h: 5, elev: 9, edz: true },
  { x: 266, y: 235, w: 11, h: 5, elev: 9, edz: true },
  // 南城镇
  { x: 242, y: 276, w: 9, h: 5, elev: 10 }, { x: 253, y: 280, w: 10, h: 5, elev: 11 },
  { x: 265, y: 283, w: 10, h: 5, elev: 10 }, { x: 247, y: 288, w: 9, h: 5, elev: 9 },
  { x: 276, y: 279, w: 8, h: 4, elev: 8 },
  // 新盛店镇
  { x: 244, y: 105, w: 9, h: 5, elev: 10 }, { x: 251, y: 102, w: 10, h: 5, elev: 11 },
  { x: 263, y: 99, w: 9, h: 5, elev: 9 }, { x: 246, y: 110, w: 9, h: 5, elev: 9 },
  { x: 258, y: 111, w: 8, h: 4, elev: 8 }, { x: 232, y: 108, w: 7, h: 4, elev: 7 },
  // 苏留庄镇
  { x: 322, y: 108, w: 9, h: 5, elev: 10 }, { x: 334, y: 112, w: 10, h: 5, elev: 11 },
  { x: 346, y: 109, w: 9, h: 5, elev: 9 }, { x: 328, y: 120, w: 9, h: 5, elev: 9 },
  { x: 340, y: 122, w: 8, h: 4, elev: 8 }, { x: 354, y: 118, w: 7, h: 4, elev: 7 },
  // 雷集镇
  { x: 385, y: 109, w: 9, h: 5, elev: 10 }, { x: 397, y: 113, w: 10, h: 5, elev: 11 },
  { x: 409, y: 110, w: 8, h: 5, elev: 9 }, { x: 391, y: 121, w: 9, h: 5, elev: 9 },
  { x: 403, y: 123, w: 8, h: 4, elev: 8 }, { x: 377, y: 118, w: 7, h: 4, elev: 7 },
  // 东李镇
  { x: 355, y: 206, w: 10, h: 5, elev: 12, core: true }, { x: 367, y: 210, w: 11, h: 5, elev: 12, core: true },
  { x: 379, y: 212, w: 9, h: 5, elev: 10 }, { x: 361, y: 218, w: 10, h: 5, elev: 10 },
  { x: 373, y: 221, w: 9, h: 5, elev: 9 }, { x: 346, y: 215, w: 8, h: 4, elev: 8 },
  // 香赵庄镇
  { x: 320, y: 268, w: 9, h: 5, elev: 10 }, { x: 331, y: 272, w: 10, h: 5, elev: 10 },
  { x: 343, y: 269, w: 8, h: 5, elev: 8 }, { x: 327, y: 280, w: 9, h: 4, elev: 8 },
  { x: 339, y: 279, w: 7, h: 4, elev: 7 },
  // 宋楼镇
  { x: 160, y: 276, w: 9, h: 5, elev: 10 }, { x: 171, y: 280, w: 10, h: 5, elev: 11 },
  { x: 183, y: 277, w: 9, h: 5, elev: 9 }, { x: 166, y: 288, w: 9, h: 4, elev: 8 },
  { x: 178, y: 288, w: 8, h: 4, elev: 8 },
  // 双庙镇
  { x: 142, y: 218, w: 10, h: 5, elev: 12, core: true }, { x: 154, y: 222, w: 10, h: 5, elev: 11, core: true },
  { x: 147, y: 230, w: 9, h: 5, elev: 10 }, { x: 133, y: 225, w: 8, h: 5, elev: 9 },
  { x: 161, y: 232, w: 8, h: 4, elev: 8 },
  // 郑保屯镇
  { x: 70, y: 190, w: 9, h: 5, elev: 10 }, { x: 81, y: 194, w: 10, h: 5, elev: 10 },
  { x: 75, y: 202, w: 8, h: 5, elev: 9 }, { x: 91, y: 198, w: 8, h: 4, elev: 8 },
  { x: 65, y: 200, w: 7, h: 4, elev: 7 },
  // 白马湖镇
  { x: 74, y: 252, w: 9, h: 5, elev: 10 }, { x: 85, y: 256, w: 10, h: 5, elev: 10 },
  { x: 79, y: 264, w: 8, h: 5, elev: 8 }, { x: 94, y: 261, w: 8, h: 4, elev: 8 },
  // 渡口驿乡
  { x: 115, y: 151, w: 9, h: 5, elev: 9 }, { x: 126, y: 155, w: 10, h: 5, elev: 10 },
  { x: 120, y: 163, w: 8, h: 5, elev: 8 }, { x: 135, y: 160, w: 7, h: 4, elev: 7 },
  // 田庄乡
  { x: 175, y: 167, w: 9, h: 5, elev: 9 }, { x: 186, y: 171, w: 10, h: 5, elev: 10 },
  { x: 180, y: 179, w: 8, h: 5, elev: 8 }, { x: 195, y: 175, w: 7, h: 4, elev: 7 },
]

export interface CameraPreset {
  key: string
  label: string
  rotateX: number
  rotateZ: number
  scale: number
  tx: number
  ty: number
}

export const cameraPresets: CameraPreset[] = [
  { key: 'overview', label: '全景', rotateX: 0, rotateZ: 0, scale: 1, tx: 0, ty: 0 },
  { key: 'core', label: '县城3D', rotateX: 0, rotateZ: 0, scale: 1, tx: 0, ty: 0 },
  { key: 'edz', label: '经开区', rotateX: 0, rotateZ: 0, scale: 1, tx: 0, ty: 0 },
  { key: 'top', label: '俯瞰', rotateX: 0, rotateZ: 0, scale: 1.0, tx: 0, ty: 0 },
]

export interface AmapCameraPreset {
  key: string
  label: string
  center: MapPoint
  zoom: number
  pitch: number
  rotation: number
}

/** 高德真实地图镜头预设（县城3D 与 经开区直达高德 1:1 真实 3D 矢量建筑层，全景俯瞰全域立体沙盘） */
export const amapCameraPresets: AmapCameraPreset[] = [
  { key: 'overview', label: '全景', center: XIAJIN_CENTER, zoom: 10.95, pitch: 44, rotation: -6 },
  { key: 'core', label: '县城3D', center: [116.0130, 36.9555], zoom: 17.1, pitch: 58, rotation: -18 },
  { key: 'edz', label: '经开区', center: XIAJIN_EDZ_LNGLAT, zoom: 17.0, pitch: 56, rotation: -12 },
  { key: 'top', label: '俯瞰', center: XIAJIN_CENTER, zoom: 10.75, pitch: 0, rotation: 0 },
]

export type LightMood = 'dawn' | 'day' | 'dusk' | 'night'
export const lightMoods: { key: LightMood; label: string }[] = [
  { key: 'dawn', label: '晨' },
  { key: 'day', label: '昼' },
  { key: 'dusk', label: '暮' },
  { key: 'night', label: '夜' },
]
