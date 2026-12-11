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

/** 夏津县 10 镇 2 乡 2 个街道 + 1 个省级经济开发区真实多边形几何质心（GCJ-02） */
export const townLayoutLngLat: Record<string, MapPoint> = {
  ...realTownCentersLngLat,
  chengxi: [116.031, 36.956], // 银城街道城区核心（避免与东北侧省级经开区重合）
}

/** 15 个属地单元在 480×350 离线画布上的投影中心点 */
export const townLayout: Record<string, MapPoint> = Object.fromEntries(
  Object.entries(townLayoutLngLat).map(([k, p]) => [k, lngLatToSvg(p)]),
)

/** 县城与经开区微防重叠标牌落点（其余 13 镇街直接使用真实多边形几何中心） */
export const townLabelOffsetLngLat: Partial<Record<string, MapPoint>> = {
  chengxi: [116.033, 36.954],   // 银城城区偏东微调，与县纪委小印点保持自然呼吸感
  kaifaqu: [116.060, 36.980],   // 经开区落于省级园区片区核心
}

/** 县纪委监委监督中心画布坐标（银城街道县城核心） */
export const hqPoint: MapPoint = lngLatToSvg(XIAJIN_HQ_LNGLAT)

/** 示意水系廊道（离线政务沙盘使用：卫运河与马颊河脉络） */
export const waterways: { id: string; name: string; d: string }[] = [
  { id: 'canal-w', name: '卫运河示意带', d: 'M188,82 C164,120 124,148 88,176 C62,202 44,236 34,274' },
  { id: 'river-c', name: '古运河中轴水系', d: 'M324,26 C306,82 274,148 242,216 C224,254 220,286 226,316' },
  { id: 'river-e', name: '马颊河东侧水系', d: 'M430,118 C404,154 374,192 350,236 C332,268 318,294 308,316' },
]

/** 夏津县真实五大水系 GCJ-02 动效河道（高德 3D WebGL 实时流光水波渲染） */
export interface WaterwayGeo {
  id: string
  name: string
  widthM: number
  speed: number
  points: MapPoint[]
}

export const waterwaysLngLat: WaterwayGeo[] = [
  {
    id: 'weiyun-canal',
    name: '卫运河（西界运河主干）',
    widthM: 185,
    speed: 1.0,
    points: [
      [115.932, 37.078], [115.902, 37.048], [115.868, 37.018],
      [115.838, 36.990], [115.812, 36.960], [115.792, 36.925],
    ],
  },
  {
    id: 'qingnian-urban',
    name: '青年河（穿城清风生态水轴）',
    widthM: 76,
    speed: 1.25,
    points: [
      [115.984, 36.992], [115.993, 36.976], [116.001, 36.962],
      [116.008, 36.952], [116.013, 36.943], [116.011, 36.930], [116.005, 36.908],
    ],
  },
  {
    id: 'huijin-channel',
    name: '惠津渠（城区东西活水廊道）',
    widthM: 58,
    speed: 1.35,
    points: [
      [115.966, 36.946], [115.985, 36.947], [116.003, 36.948],
      [116.019, 36.954], [116.038, 36.964], [116.062, 36.979],
    ],
  },
  {
    id: 'liuwu-river',
    name: '六五河（县域东北主干水系）',
    widthM: 135,
    speed: 0.95,
    points: [
      [115.920, 36.915], [115.958, 36.952], [115.998, 36.988],
      [116.042, 37.022], [116.092, 37.054], [116.156, 37.078],
    ],
  },
  {
    id: 'qingliang-east',
    name: '清凉江（东翼生态水系）',
    widthM: 122,
    speed: 1.05,
    points: [
      [116.192, 37.045], [116.165, 37.008], [116.135, 36.972],
      [116.102, 36.938], [116.074, 36.906],
    ],
  },
]

/** 县域核心监督数据流光干道（沿干线流向县纪委中枢） */
export const trunkRoadsLngLat: MapPoint[][] = [
  [[116.168, 36.988], [116.112, 36.976], [116.058, 36.968], [116.0038, 36.9505]],
  [[115.845, 36.985], [115.905, 36.972], [115.955, 36.960], [116.0038, 36.9505]],
  [[116.060, 37.072], [116.036, 37.032], [116.018, 36.992], [116.0038, 36.9505]],
  [[116.152, 37.062], [116.098, 37.022], [116.048, 36.984], [116.0038, 36.9505]],
  [[115.935, 36.912], [115.965, 36.928], [115.986, 36.940], [116.0038, 36.9505]],
]

/** 示意县域干道骨架（离线政务沙盘使用：连通县城与各乡镇） */
export const trunkRoads: { id: string; d: string }[] = [
  { id: 'road-ns', d: 'M256,42 Q242,148 232,246 Q226,282 232,316' },
  { id: 'road-ew', d: 'M66,242 Q148,244 232,246 Q328,224 410,164' },
  { id: 'road-ne', d: 'M98,154 Q168,198 232,246 Q304,174 398,128' },
]

/** 示意聚落与城区白模体块（离线三维沙盘使用，围绕县城、省级经开区与 14 镇街真实质心布置） */
export interface BuildingBlock { x: number; y: number; w: number; h: number; elev: number; core?: boolean; edz?: boolean }

export const sandtableBlocks: BuildingBlock[] = [
  // 县城核心区高密度建筑群（银城/北城/南城全片区）
  { x: 204, y: 230, w: 8, h: 5, elev: 11, core: true }, { x: 213, y: 229, w: 10, h: 5, elev: 14, core: true },
  { x: 224, y: 228, w: 11, h: 6, elev: 17, core: true }, { x: 237, y: 231, w: 12, h: 6, elev: 19, core: true },
  { x: 250, y: 234, w: 9, h: 5, elev: 12, core: true }, { x: 206, y: 239, w: 9, h: 5, elev: 13, core: true },
  { x: 217, y: 240, w: 10, h: 6, elev: 16, core: true }, { x: 229, y: 241, w: 12, h: 6, elev: 21, core: true },
  { x: 243, y: 243, w: 10, h: 5, elev: 15, core: true }, { x: 255, y: 242, w: 8, h: 5, elev: 11, core: true },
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
  { x: 240, y: 98, w: 9, h: 5, elev: 10 }, { x: 251, y: 102, w: 10, h: 5, elev: 11 },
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
  { key: 'core', label: '县城3D', center: [116.0048, 36.9565], zoom: 16.0, pitch: 58, rotation: -18 },
  { key: 'edz', label: '经开区', center: XIAJIN_EDZ_LNGLAT, zoom: 15.8, pitch: 56, rotation: -12 },
  { key: 'top', label: '俯瞰', center: XIAJIN_CENTER, zoom: 10.75, pitch: 0, rotation: 0 },
]

export type LightMood = 'dawn' | 'day' | 'dusk' | 'night'
export const lightMoods: { key: LightMood; label: string }[] = [
  { key: 'dawn', label: '晨' },
  { key: 'day', label: '昼' },
  { key: 'dusk', label: '暮' },
  { key: 'night', label: '夜' },
]
