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

/** 夏津县几何中心、县城核心坐标及省级经济开发区坐标（GCJ-02） */
export const XIAJIN_CENTER: MapPoint = [116.015, 37.012]
export const XIAJIN_HQ_LNGLAT: MapPoint = [116.003816, 36.950501]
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

/** 示意县域干道骨架（离线政务沙盘使用：连通县城与各乡镇） */
export const trunkRoads: { id: string; d: string }[] = [
  { id: 'road-ns', d: 'M256,42 Q242,148 232,246 Q226,282 232,316' },
  { id: 'road-ew', d: 'M66,242 Q148,244 232,246 Q328,224 410,164' },
  { id: 'road-ne', d: 'M98,154 Q168,198 232,246 Q304,174 398,128' },
]

/** 示意聚落与城区白模体块（离线三维沙盘使用） */
export interface BuildingBlock { x: number; y: number; w: number; h: number; elev: number; core?: boolean }

export const sandtableBlocks: BuildingBlock[] = [
  { x: 222, y: 236, w: 10, h: 6, elev: 11, core: true },
  { x: 235, y: 238, w: 12, h: 7, elev: 14, core: true },
  { x: 226, y: 248, w: 11, h: 7, elev: 13, core: true },
  { x: 240, y: 250, w: 9, h: 6, elev: 10, core: true },
  { x: 218, y: 200, w: 9, h: 5, elev: 9, core: true },
  { x: 228, y: 208, w: 8, h: 5, elev: 8, core: true },
  { x: 258, y: 220, w: 10, h: 6, elev: 10, core: true },
  { x: 247, y: 106, w: 8, h: 5, elev: 7 }, { x: 258, y: 114, w: 6, h: 4, elev: 5 },
  { x: 335, y: 95, w: 8, h: 5, elev: 7 }, { x: 346, y: 103, w: 7, h: 4, elev: 6 },
  { x: 393, y: 125, w: 8, h: 5, elev: 7 }, { x: 404, y: 133, w: 6, h: 4, elev: 5 },
  { x: 352, y: 211, w: 8, h: 5, elev: 7 }, { x: 363, y: 220, w: 7, h: 5, elev: 6 },
  { x: 313, y: 277, w: 8, h: 5, elev: 7 }, { x: 324, y: 285, w: 6, h: 4, elev: 5 },
  { x: 172, y: 290, w: 8, h: 5, elev: 6 }, { x: 183, y: 298, w: 6, h: 4, elev: 5 },
  { x: 132, y: 215, w: 8, h: 5, elev: 7 }, { x: 143, y: 223, w: 7, h: 5, elev: 6 },
  { x: 67, y: 199, w: 7, h: 5, elev: 6 }, { x: 78, y: 207, w: 6, h: 4, elev: 5 },
  { x: 73, y: 243, w: 7, h: 5, elev: 6 }, { x: 84, y: 251, w: 6, h: 4, elev: 5 },
  { x: 91, y: 144, w: 7, h: 5, elev: 6 }, { x: 102, y: 152, w: 6, h: 4, elev: 5 },
  { x: 193, y: 158, w: 7, h: 5, elev: 6 }, { x: 204, y: 166, w: 6, h: 4, elev: 5 },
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
  { key: 'overview', label: '全景', rotateX: 30, rotateZ: -5, scale: 1.02, tx: 0, ty: -4 },
  { key: 'core', label: '县城', rotateX: 38, rotateZ: -10, scale: 1.24, tx: 6, ty: -24 },
  { key: 'south', label: '东北', rotateX: 34, rotateZ: 8, scale: 1.18, tx: -26, ty: 16 },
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

/** 高德真实地图镜头预设（“县城3D”直接俯冲银城街道查看免费 3D 楼宇白模） */
export const amapCameraPresets: AmapCameraPreset[] = [
  { key: 'overview', label: '全景', center: XIAJIN_CENTER, zoom: 10.95, pitch: 42, rotation: -6 },
  { key: 'core', label: '县城3D', center: [116.004, 36.9535], zoom: 15.2, pitch: 58, rotation: -18 },
  { key: 'northeast', label: '东北片区', center: [116.125, 37.048], zoom: 11.4, pitch: 44, rotation: 8 },
  { key: 'top', label: '正射俯瞰', center: XIAJIN_CENTER, zoom: 10.75, pitch: 0, rotation: 0 },
]

export type LightMood = 'dawn' | 'day' | 'dusk' | 'night'
export const lightMoods: { key: LightMood; label: string }[] = [
  { key: 'dawn', label: '晨' },
  { key: 'day', label: '昼' },
  { key: 'dusk', label: '暮' },
  { key: 'night', label: '夜' },
]
