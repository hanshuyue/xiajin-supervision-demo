<script setup lang="ts">
import './map-hud.css'
import { fitProjectedMap } from './map-screen-fit'
import { computed, onActivated, onBeforeUnmount, onMounted, onDeactivated, ref, watch } from 'vue'
import { Radio, LoaderCircle, ChevronRight, MapPin, Layers, RotateCcw, Plus, Minus, Compass, RefreshCw } from 'lucide-vue-next'
import { loadAmap } from '@/app/amap'
import { towns, divisionLabel, townName } from '@/mock/geo'
import {
  countyOutlineLngLat, internalBordersLngLat, townPolygonsLngLat,
  townLayoutLngLat, townLabelOffsetLngLat, waterwaysLngLat, XIAJIN_HQ_LNGLAT, XIAJIN_HQ_ADDRESS,
  type MapPoint,
} from '@/mock/xiajin-map'
import {
  createAmapBuildingLayer,
  type AmapBuildingLayerHandle,
  type RiskBeaconInput,
  type ArcTargetInput,
} from './amap-buildings-gl'
import {
  buildFallbackForecast, fetchXiajinWeather, weatherVisualParams,
  type WeatherKind, type WeatherSimMode, type XiajinWeatherForecast,
} from '@/services/weather'
import WeatherCanvas from './WeatherCanvas.vue'
import SolarWeatherHud from './SolarWeatherHud.vue'
import RiskPointDrawer from './RiskPointDrawer.vue'
import MapCameraControls from './MapCameraControls.vue'
import MapPanControls from './MapPanControls.vue'
import { useMapKeyboard } from './useMapKeyboard'
import { bindMapMouseCamera } from './map-mouse-camera'
import { riskLocation } from '@/mock/risk-location'
import { businessPlaceLabels } from '@/mock/risk-geo'
import { geographicBounds, observeMapViewport, readMapViewport, viewportMargins } from './map-viewport'
import { applyMapCameraPose, DEFAULT_MAP_TILT } from './map-camera-pose'
import { groupTownIssues } from './map-issues'
import { domainColors, type RiskItem } from '@/stores/risk'
import type { RiskLevel } from '@/types'

/**
 * 高德地图 JS API 2.0 免费底图 + 内置 3D 楼块（showBuildingBlock） + 轻量化 WebGL 建筑绿植沙盘。
 * - 街区级采用高德免费版内置瞬时 3D 楼块（随矢量瓦片同步出图，零额外插件加载延迟）。
 * - 县域宏观级（zoom < 15.7）：由原生 GLCustomLayer 渲染轻量化建筑体块、水系树阵与最外围 GPU 贴地柔光圈，
 *   拉近后平滑让位给高德内置 3D 楼块，确保缩放与平移始终流畅。
 * - 三级空间穿透：全县态势 → 镇街片区 → 村社/点位可疑标位（点击定位并弹出站内穿透处置抽屉）。
 */
export type AmapLayerMode = 'amap-3d' | 'amap-sat' | 'amap-road' | 'amap-night'

export interface AmapTownMeta {
  overdue?: number
  pending?: number
  topDomain?: string
}

const props = withDefaults(defineProps<{
  data: Record<string, { count: number; level: RiskLevel | null }>
  items?: RiskItem[]
  selected?: string
  focusedRiskId?: string
  showDetail?: boolean
  selectedVillage?: string
  mode: AmapLayerMode
  forceDark?: boolean
  compact?: boolean
  compactHud?: boolean
  showWeather?: boolean
  defaultHeat?: boolean
  defaultCleanPoi?: boolean
  autoArcs?: boolean
  autoRadar?: boolean
  cameraScope?: 'hq' | 'county'
  hudTarget?: string
  weatherTarget?: string
  fullbleed?: boolean
  legend?: boolean
  dispatchTowns?: string[]
  townMeta?: Record<string, AmapTownMeta>
}>(), {
  items: () => [],
  showDetail: true,
  forceDark: false,
  compact: false,
  compactHud: false,
  showWeather: true,
  defaultHeat: false,
  defaultCleanPoi: false,
  autoArcs: false,
  autoRadar: false,
  cameraScope: 'county',
  fullbleed: false,
  legend: true,
})

const emit = defineEmits<{
  select: [townId: string]
  'focus-risk': [riskId: string]
  'select-village': [village: string]
  'update:mode': [mode: AmapLayerMode | 'offline']
  'update:cameraScope': [scope: 'hq' | 'county']
  fallback: []
}>()

const mapEl = ref<HTMLDivElement | null>(null)
const ready = ref(false)
const orbiting = ref(false)
const basemapSwitching = ref(false)
let basemapTimer: number | null = null
let cameraAnimRaf = 0
let hasPositionedOnce = false
const mouseRotate = defineModel<boolean>('mouseRotate', { default: false })
const mouseDragging = ref(false)
let ignoreMouseClicksUntil = 0
let unbindMouseCamera: (() => void) | undefined
function ignoreMouseClick() { return mouseDragging.value || performance.now() < ignoreMouseClicksUntil }
const hoverId = ref('')
const hoverPos = ref({ x: 50, y: 50 })
const currentZoom = ref(10.9)
const cameraTilt = defineModel<number>('tilt', { default: DEFAULT_MAP_TILT }), cameraBearing = defineModel<number>('bearing', { default: 0 })
let viewIntent: 'scope' | 'manual' | 'preset' = 'scope'
let lastScopeKey = ''
let stopViewportObserver: (() => void) | undefined
let disposing = false
const focusedRiskIdLocal = ref(props.focusedRiskId || '')
const showBuildings = defineModel<boolean>('showBuildings', { default: true })
const showPlaceNames = defineModel<boolean>('showPlaceNames', { default: true })

const layers = ref({
  buildings: showBuildings.value,
  borders: true,
  heat: props.defaultHeat,
  arcs: props.autoArcs,
  radar: props.autoRadar,
  rivers: true,
  pins: true,
  riskPoints: true,
  placeNames: showPlaceNames.value,
})
const telemetryCenter = ref<MapPoint>([...XIAJIN_HQ_LNGLAT])
const hudDrawerOpen = ref(false)
const modeLabel = computed(() => ({ 'amap-3d': '三维实景', 'amap-sat': '卫星影像', 'amap-road': '电子路网', 'amap-night': '暗夜态势' })[props.mode] || '三维实景')
function onDocClickHud(e: MouseEvent) {
  if (!hudDrawerOpen.value) return
  if (!(e.target as HTMLElement)?.closest?.('.hud-bar.is-compact-hud')) hudDrawerOpen.value = false
}
watch(() => props.autoArcs, on => { layers.value.arcs = Boolean(on) })
watch(() => props.autoRadar, on => { layers.value.radar = Boolean(on) })
watch([showBuildings, showPlaceNames], ([buildings, placeNames]) => { layers.value.buildings = buildings; layers.value.placeNames = placeNames })
watch(() => [layers.value.buildings, layers.value.placeNames], ([buildings, placeNames]) => { showBuildings.value = buildings!; showPlaceNames.value = placeNames! })

const isDark = computed(() => props.forceDark || props.mode === 'amap-night' || props.mode === 'amap-sat')

const focusedRisk = computed<RiskItem | null>(() => {
  if (!focusedRiskIdLocal.value) return null
  return props.items.find(i => i.id === focusedRiskIdLocal.value) || null
})

// ── 夏津县气象系统与天气预报 ──
const weatherLocId = ref<string>(props.selected || 'county')
const forecast = ref<XiajinWeatherForecast | null>(buildFallbackForecast(weatherLocId.value))
const loadingWeather = ref(false)
const weatherSim = ref<WeatherSimMode>('auto')

const activeWeather = computed<WeatherKind>(() =>
  weatherSim.value === 'auto' ? (forecast.value?.current.kind || 'clear') : weatherSim.value,
)
const weatherFog = computed(() => weatherVisualParams(activeWeather.value).fog)

async function loadWeather(locId = weatherLocId.value, force = false) {
  loadingWeather.value = true
  try {
    forecast.value = await fetchXiajinWeather(locId, force)
  } finally {
    loadingWeather.value = false
  }
}

// 夏津县 14 镇街真实行政区划多边形 + 省级经开区轮廓（GCJ-02）
const geoCells = computed(() => towns.map(t => {
  const seat = townLayoutLngLat[t.id]!
  const pinPos = townLabelOffsetLngLat[t.id] || seat
  const path = townPolygonsLngLat[t.id] || []
  const info = props.data[t.id] || { count: 0, level: null }
  const meta = props.townMeta?.[t.id]
  return { ...t, center: seat, pinPos, path, info, meta }
}))

const hot = computed(() => geoCells.value.find(c => c.id === hoverId.value))
const total = computed(() => geoCells.value.reduce((s, c) => s + c.info.count, 0))
const highCount = computed(() => geoCells.value.filter(c => c.info.level === 'high').length)
const midCount = computed(() => geoCells.value.filter(c => c.info.level === 'mid').length)

// 当前应展示的村社/点位级可疑标位（宏观展示高危红点直达入口，镇街选中或放大后展示完整带标签标位）
const visibleRiskPoints = computed(() => focusedRisk.value && layers.value.riskPoints ? [focusedRisk.value] : [])
const riskGroups = computed(() => layers.value.riskPoints ? groupTownIssues(props.items, props.selected).filter(g => !props.selectedVillage || g.key === props.selectedVillage) : [])
const showDetailedRiskLabels = computed(() => Boolean(focusedRisk.value))
const focusedLocation = computed(() => focusedRisk.value ? riskLocation(focusedRisk.value) : undefined)
const placeLabels = computed(() => businessPlaceLabels(props.selected))
const placeNameMarkers: any[] = []

// AMap 实例及图层引用
let AMapRef: any = null
let map: any = null
let satLayer: any = null
let roadNetLayer: any = null
let buildingGl: AmapBuildingLayerHandle | null = null
let countyBackdrop: any = null
let countyHalo: any = null
let countyBorder: any = null
let internalBorderLines: any[] = []
let internalBordersBuilt = false
let internalBorderDark: boolean | null = null
let lastFeaturesKey = ''
let heatPolygons: any[] = []
let markerOverlays: any[] = []
let riverLabelMarkers: any[] = []
let riskPointMarkers: any[] = []
let focusRing: any = null
let hqMarker: any = null
let orbitRaf = 0
let interactTimer: number | null = null
const mapInteracting = ref(false)

function markInteracting() {
  mapInteracting.value = true
  buildingGl?.setInteracting(true)
  if (interactTimer) clearTimeout(interactTimer)
  interactTimer = window.setTimeout(() => {
    interactTimer = null
    mapInteracting.value = false
    buildingGl?.setInteracting(false)
  }, 220)
}

function levelColor(level: RiskLevel | null, dark: boolean) {
  // 温和通透的宣瓷/暗夜分级着墨，既有空间热力层次又不遮挡底图肌理
  if (level === 'high') return { fill: dark ? '#DC2626' : '#C91519', opacity: dark ? 0.16 : 0.11, stroke: dark ? '#F87171' : '#B8232A' }
  if (level === 'mid') return { fill: dark ? '#F59E0B' : '#DF792B', opacity: dark ? 0.13 : 0.085, stroke: dark ? '#FBBF24' : '#C87228' }
  if (level === 'low') return { fill: dark ? '#EAB308' : '#CFA94E', opacity: dark ? 0.09 : 0.055, stroke: dark ? '#FDE047' : '#B58D32' }
  return { fill: dark ? '#1E3A5F' : '#8C7A65', opacity: dark ? 0.055 : 0.025, stroke: dark ? '#67B8C8' : '#7B7368' }
}

function pinDot(level: RiskLevel | null) {
  return level === 'high' ? '#EF4444' : level === 'mid' ? '#F59E0B' : level === 'low' ? '#EAB308' : '#22C55E'
}

function resolveMapStyle() {
  if (props.mode === 'amap-night' || props.forceDark) return 'amap://styles/darkblue'
  if (props.mode === 'amap-road') return 'amap://styles/whitesmoke'
  // 采用高德官方标准真实底图：自然绿地、湛蓝水系、清晰彩色路网与完整高对比度路标（避免草色青县道空白白框）
  return 'amap://styles/normal'
}

function cancelCameraAnim() {
  if (cameraAnimRaf) {
    window.cancelAnimationFrame(cameraAnimRaf)
    cameraAnimRaf = 0
  }
}

function readMapCenterPoint(): MapPoint | null {
  if (!map || typeof map.getCenter !== 'function') return null
  const c = map.getCenter()
  if (!c) return null
  if (Array.isArray(c) && c.length >= 2) return [Number(c[0]), Number(c[1])]
  if (typeof c.getLng === 'function' && typeof c.getLat === 'function') return [Number(c.getLng()), Number(c.getLat())]
  if (typeof c.lng === 'number' && typeof c.lat === 'number') return [c.lng, c.lat]
  return null
}

function toLngLatPair(center: any): MapPoint | null {
  if (!center) return null
  if (Array.isArray(center) && center.length >= 2) return [Number(center[0]), Number(center[1])]
  if (typeof center.getLng === 'function' && typeof center.getLat === 'function') return [Number(center.getLng()), Number(center.getLat())]
  if (typeof center.lng === 'number' && typeof center.lat === 'number') return [center.lng, center.lat]
  return null
}

function applyBaseMode() {
  if (!map || !AMapRef) return
  basemapSwitching.value = true
  if (basemapTimer) clearTimeout(basemapTimer)
  basemapTimer = window.setTimeout(() => { basemapSwitching.value = false; basemapTimer = null }, 320)

  const isSat = props.mode === 'amap-sat'
  if (satLayer) satLayer[isSat ? 'show' : 'hide']()
  if (roadNetLayer) roadNetLayer[isSat ? 'show' : 'hide']()
  if (!isSat) map.setMapStyle(resolveMapStyle())

  // 切换 2D 电子路网 / 3D 实景时平滑过渡俯仰角，避免生硬弹跳
  orbiting.value = false
  const curCenter = readMapCenterPoint()
  if (hasPositionedOnce && curCenter) {
    const desiredTilt = props.mode === 'amap-road' ? 0 : (cameraTilt.value < 15 ? DEFAULT_MAP_TILT : cameraTilt.value)
    if (Math.abs(desiredTilt - Number(map.getPitch() || 0)) > 1) {
      moveCamera(Number(map.getZoom() || currentZoom.value), curCenter, { bearing: Number(map.getRotation() || 0), tilt: desiredTilt }, true, 560)
    }
  }
  redrawOverlays()
}

function calcDefaultZoom() {
  return 10
}

function moveCamera(
  zoom: number,
  center: any,
  pose = { bearing: Number(map?.getRotation() || 0), tilt: Number(map?.getPitch() || 0) },
  smooth = false,
  duration = 840,
) {
  if (!map) return
  cancelCameraAnim()
  const reduced = typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const fromCenter = readMapCenterPoint()
  const toCenter = toLngLatPair(center)

  // 首次定位、无实时中心（单测 mock）或开启减少动态效果时走同步直达；其余所有切换走丝滑 cubic-ease-in-out 飞行
  if (!smooth || !hasPositionedOnce || reduced || !fromCenter || !toCenter || typeof window.requestAnimationFrame !== 'function') {
    applyMapCameraPose(map, zoom, center, pose)
    cameraBearing.value = normalizeBearing(pose.bearing); cameraTilt.value = pose.tilt
    currentZoom.value = zoom
    if (toCenter) telemetryCenter.value = [toCenter[0], toCenter[1]]
    hasPositionedOnce = true
    return
  }

  const fromZoom = Number(map.getZoom?.() ?? currentZoom.value)
  const fromPitch = Number(map.getPitch?.() ?? cameraTilt.value)
  const fromBearing = normalizeBearing(Number(map.getRotation?.() ?? cameraBearing.value))
  const toBearing = normalizeBearing(pose.bearing)
  let deltaBearing = toBearing - fromBearing
  if (deltaBearing > 180) deltaBearing -= 360
  if (deltaBearing < -180) deltaBearing += 360

  const start = performance.now()
  markInteracting()
  const step = (now: number) => {
    if (disposing || !map) { cameraAnimRaf = 0; return }
    const raw = Math.min(1, (now - start) / duration)
    // 四次平滑缓入缓出（仿长河丝滑航拍弧线：柔和起飞 + 沉稳落位，零弹跳）
    const t = raw < 0.5 ? 8 * raw * raw * raw * raw : 1 - Math.pow(-2 * raw + 2, 4) / 2
    const curLng = fromCenter[0] + (toCenter[0] - fromCenter[0]) * t
    const curLat = fromCenter[1] + (toCenter[1] - fromCenter[1]) * t
    const curZ = fromZoom + (zoom - fromZoom) * t
    const curP = fromPitch + (pose.tilt - fromPitch) * t
    const curB = normalizeBearing(fromBearing + deltaBearing * t)
    applyMapCameraPose(map, curZ, [curLng, curLat], { bearing: curB, tilt: curP })
    cameraBearing.value = curB
    cameraTilt.value = curP
    currentZoom.value = curZ
    telemetryCenter.value = [curLng, curLat]
    if (raw < 1) {
      cameraAnimRaf = window.requestAnimationFrame(step)
    } else {
      cameraAnimRaf = 0
      hasPositionedOnce = true
      redrawOverlays()
    }
  }
  cameraAnimRaf = window.requestAnimationFrame(step)
}

function fitGeography(points: MapPoint[], maxZoom = 14, targetPose?: { bearing: number; tilt: number }, smooth = true) {
  if (!map || !AMapRef || !mapEl.value || !points.length) return
  const bounds = geographicBounds(points)
  const viewport = readMapViewport(mapEl.value.parentElement!, props.fullbleed)
  const pose = targetPose || { bearing: Number(map.getRotation() || 0), tilt: Number(map.getPitch() || 0) }
  const fromCenter = readMapCenterPoint()
  const fromZoom = Number(map.getZoom?.() ?? currentZoom.value)
  const fromPitch = Number(map.getPitch?.() ?? cameraTilt.value)
  const fromBearing = Number(map.getRotation?.() ?? cameraBearing.value)

  const [zoom, center] = map.getFitZoomAndCenterByBounds(new AMapRef.Bounds(bounds.southWest, bounds.northEast), viewportMargins(viewport), maxZoom)
  if (smooth && hasPositionedOnce && fromCenter && map.lngLatToContainer && map.panBy && map.setZoom) {
    // 先同步测算精准落点（考虑 3D 倾角投影），再恢复起点进行丝滑飞行，落点既精准又不弹跳
    applyMapCameraPose(map, zoom, center, pose)
    fitProjectedMap(map, points, viewport, maxZoom)
    const exactZoom = Number(map.getZoom())
    const exactCenter = readMapCenterPoint() || center
    applyMapCameraPose(map, fromZoom, fromCenter, { bearing: fromBearing, tilt: fromPitch })
    moveCamera(exactZoom, exactCenter, pose, true, 880)
    return
  }
  moveCamera(zoom, center, pose, smooth && hasPositionedOnce, 880)
  if (!smooth || !hasPositionedOnce) {
    if (map.lngLatToContainer && map.panBy && map.setZoom) {
      fitProjectedMap(map, points, viewport, maxZoom)
      currentZoom.value = Number(map.getZoom())
    }
  }
}

function fitHq(smooth = true) {
  if (!map) return
  viewIntent = 'scope'
  orbiting.value = false
  const targetTilt = props.mode === 'amap-road' ? 0 : 56
  moveCamera(15.1, XIAJIN_HQ_LNGLAT, { bearing: -10, tilt: targetTilt }, smooth, 900)
}

function fitCounty(tilt = DEFAULT_MAP_TILT, smooth = true) {
  if (!map) return
  viewIntent = 'scope'
  orbiting.value = false
  const targetTilt = props.mode === 'amap-road' ? 0 : tilt
  if (!smooth || !hasPositionedOnce) {
    map.setPitch(targetTilt, true)
    map.setRotation(0, true)
    cameraTilt.value = targetTilt; cameraBearing.value = 0
  }
  fitGeography(countyOutlineLngLat, 13, { bearing: 0, tilt: targetTilt }, smooth)
}


function flyToTown(id: string) {
  if (!map) return
  orbiting.value = false
  if (!id) {
    clearFocusedRisk()
    if (props.cameraScope === 'hq') fitHq(true)
    else fitCounty(DEFAULT_MAP_TILT, true)
    return
  }
  // 切换至另一镇街时若当前聚焦可疑点不属该镇则自动收起
  if (focusedRisk.value && focusedRisk.value.town !== id) {
    clearFocusedRisk()
  }
  const cell = geoCells.value.find(c => c.id === id)
  if (!cell) return
  viewIntent = 'scope'
  // Frame the administrative boundary rather than centering on invented village offsets.
  fitGeography(cell.path.length ? cell.path : [cell.center], 14.3, undefined, true)
}

function flyToRisk(item: RiskItem) {
  focusedRiskIdLocal.value = item.id
  emit('focus-risk', item.id)
  if (item.town && props.selected !== item.town) {
    emit('select', item.town)
  }
  const position = riskLocation(item)
  if (!map || !position) return
  orbiting.value = false
  viewIntent = 'scope'
  const targetZoom = item.locationTarget?.kind === 'building' ? 17.4 : item.locationAccuracy === 'verified' ? 16.5 : 15.2
  moveCamera(targetZoom, position, { bearing: Number(map.getRotation() || 0), tilt: Number(map.getPitch() || 0) }, true, 820)
  redrawOverlays()
}

function flyToVillage(name: string) {
  const group = groupTownIssues(props.items, props.selected).find(g => g.key === name)
  const position = group?.position || placeLabels.value.find(p => p.village === name)?.lngLat
  if (!map || !position) return
  orbiting.value = false
  viewIntent = 'scope'
  moveCamera(15.2, position, { bearing: Number(map.getRotation() || 0), tilt: Number(map.getPitch() || 0) }, true, 760)
}

function clearFocusedRisk() {
  if (!focusedRiskIdLocal.value) return
  focusedRiskIdLocal.value = ''
  emit('focus-risk', '')
  orbiting.value = false
  redrawOverlays()
}

function backToCounty() {
  clearFocusedRisk()
  emit('select', '')
  emit('update:cameraScope', 'county')
  lastScopeKey = 'county'
  fitCounty(DEFAULT_MAP_TILT, true)
}

function switchScope(next: 'hq' | 'county') {
  clearFocusedRisk()
  if (props.selected) emit('select', '')
  emit('update:cameraScope', next)
  lastScopeKey = next
  if (next === 'hq') fitHq(true)
  else fitCounty(DEFAULT_MAP_TILT, true)
}

function backToTown() {
  const tid = focusedRisk.value?.town || props.selected || ''
  clearFocusedRisk()
  emit('select-village', '')
  lastScopeKey = `town:${tid}`
  if (tid) flyToTown(tid)
}

function syncScopeCamera(force = false, smooth = true) {
  if (!map) return
  focusedRiskIdLocal.value = props.focusedRiskId || ''
  const item = focusedRisk.value
  const key = item ? `risk:${item.id}` : props.selectedVillage ? `village:${props.selected}:${props.selectedVillage}` : props.selected ? `town:${props.selected}` : props.cameraScope
  weatherLocId.value = props.selected || 'county'
  if (!force && key === lastScopeKey) return
  lastScopeKey = key
  if (item) flyToRisk(item)
  else if (props.selectedVillage) flyToVillage(props.selectedVillage)
  else if (props.selected) flyToTown(props.selected)
  else if (props.cameraScope === 'hq') fitHq(smooth)
  else fitCounty(DEFAULT_MAP_TILT, smooth)
  redrawOverlays()
}

function startManualCamera() { cancelCameraAnim(); orbiting.value = false; viewIntent = 'manual' }

function normalizeBearing(value: number) { return ((value + 180) % 360 + 360) % 360 - 180 }
function setTilt(value: number) { startManualCamera(); cameraTilt.value = value; map?.setPitch(value, true) }
function setBearing(value: number) { startManualCamera(); const target = normalizeBearing(value); cameraBearing.value = target; map?.setRotation(target, true) }
function changeZoom(delta: number) { startManualCamera(); if (map) map.setZoom(Math.max(8, Math.min(20, Number(map.getZoom()) + delta))) }
function panMap(x: number, y: number) { startManualCamera(); map?.panBy(x, y) }
useMapKeyboard(() => mapEl.value, panMap)
function resetView() {
  orbiting.value = false
  map?.setRotation(0, true); map?.setPitch(DEFAULT_MAP_TILT, true)
  cameraBearing.value = 0; cameraTilt.value = DEFAULT_MAP_TILT
  syncScopeCamera(true)
}

function clearList(arr: any[]) {
  if (map && arr.length) map.remove(arr)
  arr.length = 0
}

function updateHoverScreenPos(lnglat: MapPoint) {
  if (!map || !mapEl.value) return
  try {
    const px = map.lngLatToContainer(lnglat)
    const w = mapEl.value.clientWidth || 1
    const h = mapEl.value.clientHeight || 1
    hoverPos.value = {
      x: Math.min(82, Math.max(18, (px.getX() / w) * 100)),
      y: Math.min(76, Math.max(20, (px.getY() / h) * 100)),
    }
  } catch { /* 坐标转换未就绪时忽略 */ }
}

function shortRiskLabel(item: RiskItem) {
  const loc = item.village || item.siteName || item.domain
  if (item.amount && item.amount >= 10000) return `${loc} · ${(item.amount / 10000).toFixed(1)}万`
  if (item.amount) return `${loc} · ${item.amount.toLocaleString('zh-CN')}元`
  return `${loc} · ${item.domain}`
}

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function syncWebglFx() {
  if (!buildingGl) return
  const beacons: RiskBeaconInput[] = []
  const arcs: ArcTargetInput[] = []

  if (focusedRisk.value && focusedLocation.value) {
    // 聚焦具体可疑点：投放高精度点位光柱与县纪委直连 3D 抛物线流光飞线
    beacons.push({
      id: focusedRisk.value.id,
      lngLat: focusedLocation.value,
      level: focusedRisk.value.processStage === '已办结' ? 'done' : focusedRisk.value.level,
      heightWeight: 1.55,
      focused: true,
    })
    arcs.push({ lngLat: focusedLocation.value, level: 'focus' })
  }

  for (const c of geoCells.value) {
    const isSel = props.selected === c.id
    if (c.info.level === 'high' || c.info.level === 'mid' || isSel) {
      const lv = c.info.level || 'low'
      beacons.push({
        id: c.id,
        lngLat: c.center,
        level: lv,
        heightWeight: Math.min(1.65, 0.55 + c.info.count * 0.14),
        focused: isSel && !focusedRisk.value,
      })
    }
  }

  const targetIds = props.dispatchTowns?.length
    ? new Set(props.dispatchTowns)
    : new Set(geoCells.value.filter(c => c.info.level === 'high').map(c => c.id))
  for (const c of geoCells.value) {
    if (!targetIds.has(c.id)) continue
    arcs.push({
      lngLat: c.center,
      level: c.info.level === 'high' ? 'high' : 'mid',
    })
  }

  buildingGl.setFxOptions({
    wall: layers.value.borders,
    pillars: layers.value.radar,
    arcs: layers.value.arcs,
    rivers: layers.value.rivers,
  })
  buildingGl.setDynamicFx(beacons, arcs)
}

function redrawOverlays() {
  if (!map || !AMapRef) return
  const dark = isDark.value
  const feat: string[] = ['bg', 'road']
  if (layers.value.buildings) feat.push('building')
  // 驾驶舱全县宏观视图默认隐去高德日常杂项 POI，避免与监督标位争抢焦点；下钻镇街后完整显示
  if (layers.value.placeNames && (!props.defaultCleanPoi || Boolean(props.selected))) feat.push('point')
  const featuresKey = feat.join(',')
  if (featuresKey !== lastFeaturesKey) {
    map.setFeatures(feat)
    lastFeaturesKey = featuresKey
  }
  clearList(placeNameMarkers)
  if (layers.value.placeNames) for (const place of placeLabels.value) {
    if (riskGroups.value.some(g => g.key === place.village) || focusedRisk.value?.village === place.village) continue
    const marker = new AMapRef.Marker({ position: place.lngLat, content: `<button class="amap-place-label" aria-label="定位${escapeHtml(place.village)}村庄位置">${escapeHtml(place.village)}<small>村级定位</small></button>`, anchor: 'bottom-center', zIndex: 120 })
    marker.on('click', () => { if (!ignoreMouseClick()) emit('select-village', place.village) })
    placeNameMarkers.push(marker)
  }
  if (placeNameMarkers.length) map.add(placeNameMarkers)

  // 0. 宏观 WebGL 建筑体块 + 水系树阵 + 最外围 GPU 贴地光圈
  const highIds = new Set(geoCells.value.filter(c => c.info.level === 'high').map(c => c.id))
  buildingGl?.sync(dark, weatherFog.value, props.selected || '', highIds, layers.value.buildings)
  buildingGl?.setFocusedBuilding(focusedRisk.value?.locationTarget?.modelBuilding || null)
  syncWebglFx()

  // 县域聚光灯反向蒙版：县界之外柔和压暗/宣纸淡化，将夏津版图作为核心沙盘托出
  const backdropStyle = {
    fillColor: dark ? '#070C18' : '#F2ECE3',
    fillOpacity: props.selected ? (dark ? 0.48 : 0.44) : (dark ? 0.72 : 0.68),
    strokeOpacity: 0,
  }
  if (countyBackdrop) countyBackdrop.setOptions(backdropStyle)
  else {
    countyBackdrop = new AMapRef.Polygon({ path: [[[110, 42], [122, 42], [122, 32], [110, 32]], countyOutlineLngLat], ...backdropStyle, zIndex: 9, bubble: true })
    map.add(countyBackdrop)
  }

  // 1. 夏津县外轮廓礼仪微光环 + 精准赤红县界（与底层 GPU 环县朱砂流光带同频叠映）
  const haloOpts = {
    strokeColor: dark ? '#E24A4A' : '#CC3B32',
    strokeWeight: 6.2,
    strokeOpacity: dark ? 0.24 : 0.20,
  }
  if (countyHalo) {
    countyHalo.setOptions(haloOpts)
  } else {
    countyHalo = new AMapRef.Polygon({
      path: countyOutlineLngLat,
      fillColor: 'transparent',
      fillOpacity: 0,
      ...haloOpts,
      lineJoin: 'round',
      zIndex: 34,
      bubble: true,
    })
    map.add(countyHalo)
  }

  const borderOpts = {
    strokeColor: dark ? '#F05A5E' : '#B8232A',
    strokeWeight: 2.1,
    strokeOpacity: dark ? 0.84 : 0.78,
  }
  if (countyBorder) {
    countyBorder.setOptions(borderOpts)
  } else {
    countyBorder = new AMapRef.Polygon({
      path: countyOutlineLngLat,
      fillColor: 'transparent',
      fillOpacity: 0,
      ...borderOpts,
      lineJoin: 'round',
      zIndex: 35,
      bubble: true,
    })
    map.add(countyBorder)
  }

  // 1b. 县内 14 镇街之间真实行政边界（持久化缓存，只做显示切换与换色，不重复销毁重建）
  const borderColor = dark ? '#F2CF8D' : '#8E2429'
  const borderOpacity = dark ? 0.56 : 0.58
  if (!internalBordersBuilt) {
    for (const arc of internalBordersLngLat) {
      const pl = new AMapRef.Polyline({
        path: arc,
        strokeColor: borderColor,
        strokeWeight: 1.3,
        strokeOpacity: borderOpacity,
        strokeStyle: 'dashed',
        strokeDasharray: [5, 4],
        lineJoin: 'round',
        lineCap: 'round',
        zIndex: 31,
        bubble: true,
      })
      internalBorderLines.push(pl)
    }
    if (internalBorderLines.length) map.add(internalBorderLines)
    internalBordersBuilt = true
    internalBorderDark = dark
  } else if (internalBorderDark !== dark) {
    for (const pl of internalBorderLines) pl.setOptions?.({ strokeColor: borderColor, strokeOpacity: borderOpacity })
    internalBorderDark = dark
  }
  for (const pl of internalBorderLines) pl[layers.value.borders ? 'show' : 'hide']?.()

  // 2. 14 镇街真实行政边界交互多边形 + 省级经开区轮廓
  clearList(heatPolygons)
  for (const c of geoCells.value) {
    if (!c.path.length) continue
    const isEdz = c.kind === '开发区'
    const style = isEdz
      ? { fill: dark ? '#10B981' : '#0F766E', opacity: 0.08, stroke: dark ? '#34D399' : '#0F766E' }
      : levelColor(c.info.level, dark)
    const isSel = props.selected === c.id
    const baseFillOpacity = isSel
      ? (focusedRisk.value ? 0.015 : 0.04)
      : isEdz
        ? (layers.value.borders ? 0.025 : 0.004)
        : layers.value.heat
          ? style.opacity
          : 0.004
    const baseStrokeOpacity = isSel ? 0.92 : (isEdz && layers.value.borders ? 0.72 : 0)
    const baseStrokeWeight = isSel ? 2.1 : (isEdz ? 1.35 : 1.3)
    const baseStrokeStyle = isSel && !isEdz ? 'solid' : 'dashed'

    const poly = new AMapRef.Polygon({
      path: c.path,
      fillColor: style.fill,
      fillOpacity: baseFillOpacity,
      strokeColor: isSel ? (isEdz ? (dark ? '#6EE7B7' : '#0F766E') : (dark ? '#E8C984' : '#B8282E')) : style.stroke,
      strokeWeight: baseStrokeWeight,
      strokeOpacity: baseStrokeOpacity,
      strokeStyle: baseStrokeStyle,
      strokeDasharray: isEdz ? [4, 3] : [5, 4],
      cursor: 'pointer',
      zIndex: isSel ? 34 : isEdz ? 32 : 20,
    })
    poly.on('mouseover', () => {
      if (mouseDragging.value || mapInteracting.value || currentZoom.value >= 14.8) return
      hoverId.value = c.id
      updateHoverScreenPos(c.center)
      poly.setOptions({
        fillOpacity: isSel ? 0.05 : 0.045,
        strokeOpacity: isSel ? 0.95 : 0.78,
        strokeWeight: isSel ? 2.1 : 1.6,
      })
    })
    poly.on('mouseout', () => {
      if (hoverId.value === c.id) hoverId.value = ''
      if (mouseDragging.value || mapInteracting.value) return
      const selNow = props.selected === c.id
      poly.setOptions({
        fillOpacity: selNow ? (focusedRisk.value ? 0.015 : 0.04) : isEdz ? (layers.value.borders ? 0.025 : 0.004) : (layers.value.heat ? style.opacity : 0.004),
        strokeOpacity: selNow ? 0.92 : (isEdz && layers.value.borders ? 0.72 : 0),
        strokeWeight: selNow ? 2.1 : (isEdz ? 1.35 : 1.3),
      })
    })
    poly.on('click', () => {
      if (ignoreMouseClick()) return
      if (currentZoom.value >= 15.2) return
      emit('select', c.id)
    })
    heatPolygons.push(poly)
  }
  if (heatPolygons.length) map.add(heatPolygons)

  // 3. 10 镇 2 乡 2 街道 + 1 省级经济开发区无框轻注记
  clearList(markerOverlays)
  if (focusRing) { map.remove(focusRing); focusRing = null }
  if (layers.value.pins) {
    for (const c of geoCells.value.filter(() => !props.selected)) {
      const isSel = props.selected === c.id
      const lv = c.info.level || 'none'
      const kindCls = c.kind === '开发区' ? 'is-edz' : c.kind === '街道' ? 'is-sub' : ''
      const dotClr = c.kind === '开发区' ? (dark ? '#34D399' : '#0F766E') : pinDot(c.info.level)
      const label = isSel ? c.name : c.short
      const badge = c.info.count > 0 ? `<sup class="ap-cnt ${lv}">${c.info.count}</sup>` : ''
      const content = `<div class="amap-town-pin ${kindCls} ${isSel ? 'sel' : ''} ${dark ? 'dark' : ''} lv-${lv}"><span class="ap-pt" style="--pt:${dotClr}"><i class="ap-dot"></i></span><span class="ap-nm">${label}</span>${badge}</div>`
      // 中心城区避让：银城/南城微偏，避免与县纪委印章注记重叠
      const pinOffset = c.short === '银城'
        ? new AMapRef.Pixel(22, 8)
        : c.short === '北城'
          ? new AMapRef.Pixel(0, -10)
          : new AMapRef.Pixel(0, 0)
      const mk = new AMapRef.Marker({
        position: c.pinPos,
        content,
        anchor: 'center',
        offset: pinOffset,
        zIndex: isSel ? 130 : c.kind === '开发区' ? 105 : 90,
        cursor: 'pointer',
      })
      mk.on('mouseover', () => { if (mouseDragging.value || mapInteracting.value) return; hoverId.value = c.id; updateHoverScreenPos(c.pinPos) })
      mk.on('mouseout', () => { if (hoverId.value === c.id) hoverId.value = '' })
      mk.on('click', () => { if (!ignoreMouseClick()) emit('select', c.id) })
      markerOverlays.push(mk)
    }
    map.add(markerOverlays)
  }

  // 4. 村社/小区/项目点位级可疑标位（点击直接飞转进入 1:1 实景建筑并弹出穿透处置抽屉）
  clearList(riskPointMarkers)
  const detailed = showDetailedRiskLabels.value
  if (!focusedRisk.value) for (const group of riskGroups.value) {
    const label = escapeHtml(group.label)
    const content = `<button type="button" class="amap-issue-group" aria-label="查看${label}${group.items.length}条问题"><span>${label}</span><b>${group.items.length}条</b></button>`
    const mk = new AMapRef.Marker({ position: group.position, content, anchor: 'bottom-center', zIndex: 150, cursor: 'pointer' })
    mk.on('click', (ev: any) => { if (ignoreMouseClick()) return; ev?.originEvent?.stopPropagation?.(); emit('select-village', group.key) })
    riskPointMarkers.push(mk)
  }
  for (const item of visibleRiskPoints.value) {
    const position = riskLocation(item)
    if (!position) continue
    const isFocused = focusedRisk.value?.id === item.id
    const dc = domainColors[item.domain] || '#C91519'
    const stCls = item.processStage === '已办结'
      ? 'st-done'
      : item.processStage === '核查中' || item.processStage === '已立案'
        ? 'st-doing'
        : `lv-${item.level}`
    const lbl = escapeHtml(shortRiskLabel(item))
    const titleTip = escapeHtml(`${item.town ? townName(item.town) : '夏津县'}${item.village ? ' · ' + item.village : ''}：${item.title}（点击进入点位穿透）`)
    const html = detailed || isFocused
      ? `<div class="amap-risk-pin ${stCls} ${isFocused ? 'focused' : ''} ${dark ? 'dark' : ''}" title="${titleTip}" style="--rc:${dc}"><span class="rp-dot"><i /></span><span class="rp-txt">${lbl}</span></div>`
      : `<div class="amap-risk-dot ${stCls} ${dark ? 'dark' : ''}" title="${titleTip}" style="--rc:${dc}"><i /></div>`
    const mk = new AMapRef.Marker({
      position,
      content: html,
      anchor: detailed || isFocused ? 'bottom-center' : 'center',
      zIndex: isFocused ? 185 : item.level === 'high' ? 150 : 138,
      cursor: 'pointer',
    })
    mk.on('click', (ev: any) => {
      if (ignoreMouseClick()) return
      ev?.originEvent?.stopPropagation?.()
      flyToRisk(item)
    })
    riskPointMarkers.push(mk)
  }
  if (riskPointMarkers.length) map.add(riskPointMarkers)

  // 5. 优雅纤细焦点定位环（无重色块遮罩）
  if (focusedRisk.value && focusedLocation.value) {
    const isDone = focusedRisk.value.processStage === '已办结'
    focusRing = new AMapRef.Circle({
      center: focusedLocation.value,
      radius: focusedRisk.value.locationTarget?.kind === 'building' ? 42 : 200,
      fillColor: isDone ? '#237853' : '#C59A45',
      fillOpacity: 0.04,
      strokeColor: isDone ? '#237853' : (dark ? '#E8C984' : '#B8282E'),
      strokeWeight: 1.8,
      strokeOpacity: 0.88,
      zIndex: 62,
      bubble: true,
    })
    map.add(focusRing)
  } else if (props.selected) {
    const target = geoCells.value.find(c => c.id === props.selected)
    if (target) {
      focusRing = new AMapRef.Circle({
        center: target.center,
        radius: 1100,
        fillColor: dark ? '#E8C984' : '#C59A45',
        fillOpacity: 0.025,
        strokeColor: dark ? '#E8C984' : '#B8282E',
        strokeWeight: 1.3,
        strokeStyle: 'dashed',
        strokeDasharray: [6, 5],
        strokeOpacity: 0.72,
        zIndex: 60,
        bubble: true,
      })
      map.add(focusRing)
    }
  }

  // 6b. 水系雅致测绘微标（随动态水系图层显示，宣瓷水蓝斜体微字，不遮挡镇街）
  clearList(riverLabelMarkers)
  if (layers.value.rivers && !focusedRisk.value) {
    for (const ww of waterwaysLngLat) {
      const mid = ww.points[Math.floor(ww.points.length / 2)]
      if (!mid) continue
      const shortName = ww.name.replace(/（.*$/, '')
      const html = `<span class="amap-river-lbl ${dark ? 'dark' : ''}">${escapeHtml(shortName)}</span>`
      const mk = new AMapRef.Marker({
        position: mid,
        content: html,
        anchor: 'center',
        zIndex: 72,
        bubble: true,
      })
      riverLabelMarkers.push(mk)
    }
    if (riverLabelMarkers.length) map.add(riverLabelMarkers)
  }

  // 6. 县纪委监委监督中心印点（真实地址：银城街道花园街49号，点击丝滑飞回聚焦）
  const showAddr = props.cameraScope === 'hq' && !props.selected
  const hqHtml = `<div class="amap-hq-pin ${dark ? 'dark' : ''} ${showAddr ? 'active' : ''}" title="${escapeHtml(XIAJIN_HQ_ADDRESS)} · 点击聚焦夏津县纪委监委"><span class="ah-seal">纪</span><span class="ah-wrap"><span class="ah-txt">县纪委</span>${showAddr ? '<small class="ah-addr">花园街49号</small>' : ''}</span></div>`
  if (hqMarker) {
    hqMarker.setPosition?.(XIAJIN_HQ_LNGLAT)
    hqMarker.setContent(hqHtml)
  } else {
    hqMarker = new AMapRef.Marker({
      position: XIAJIN_HQ_LNGLAT,
      content: hqHtml,
      anchor: 'center',
      offset: new AMapRef.Pixel(-14, -4),
      zIndex: 145,
      cursor: 'pointer',
    })
    hqMarker.on('click', () => {
      if (ignoreMouseClick()) return
      switchScope('hq')
    })
    map.add(hqMarker)
  }
}

async function initMap() {
  const AMap = await loadAmap()
  if (!AMap || !mapEl.value) {
    emit('fallback')
    return
  }
  AMapRef = AMap
  try {
    satLayer = new AMap.TileLayer.Satellite({ visible: props.mode === 'amap-sat', zIndex: 2 })
    roadNetLayer = new AMap.TileLayer.RoadNet({ visible: props.mode === 'amap-sat', zIndex: 3 })

    const initZoom = calcDefaultZoom()
    currentZoom.value = initZoom
    const initCenter: MapPoint = props.fullbleed ? [116.012, 37.002] : [116.012, 36.996]
    const initPitch = cameraTilt.value

    // 关闭高德底图零散延迟弹出的内置灰白楼块，保留底图清晰 2D 建筑轮廓；
    // 全缩放三维建筑由 GLCustomLayer 连续稳定绘制（零断崖消失、零瓦片等待）
    const baseLayers = [AMap.createDefaultLayer(), satLayer, roadNetLayer]

    map = new AMap.Map(mapEl.value, {
      viewMode: '3D',
      center: initCenter,
      zoom: initZoom,
      pitch: initPitch,
      rotation: cameraBearing.value,
      showBuildingBlock: false,
      buildingAnimation: false,
      mapStyle: resolveMapStyle(),
      features: ['bg', 'road', 'building', 'point'],
      showLabel: true,
      layers: baseLayers,
      resizeEnable: true,
      dragEnable: true, zoomEnable: true, rotateEnable: true, pitchEnable: true, keyboardEnable: true,
      jogEnable: true, animateEnable: true,
    })
    lastFeaturesKey = 'bg,road,building,point'
    unbindMouseCamera = bindMapMouseCamera(mapEl.value, map, {
      rotateWithLeft: () => mouseRotate.value,
      onStart: () => { startManualCamera(); markInteracting(); hoverId.value = ''; ignoreMouseClicksUntil = 0 },
      onDragging: value => {
        if (value) { markInteracting(); hoverId.value = '' }
        if (mouseDragging.value && !value) ignoreMouseClicksUntil = performance.now() + 180
        mouseDragging.value = value
      },
      onChange: (tilt, bearing) => {
        const nextBearing = normalizeBearing(bearing)
        if (Math.abs(tilt - cameraTilt.value) > 0.05) cameraTilt.value = tilt
        if (Math.abs(nextBearing - cameraBearing.value) > 0.05) cameraBearing.value = nextBearing
      },
    })

    // 挂载原生 WebGL 全域三维数字孪生层（宏观白模 + 水系树阵 + 低矮浮雕界边）
    buildingGl = createAmapBuildingLayer(AMap, map, isDark.value, weatherFog.value)
    if (buildingGl) {
      map.add(buildingGl.layer)
    }

    for (const event of ['zoomstart', 'zoomchange', 'movestart']) map.on(event, () => { if (!disposing) markInteracting() })
    for (const event of ['rotatechange', 'pitchchange', 'moveend']) {
      map.on(event, () => {
        if (disposing || !map) return
        const nextTilt = Number(map.getPitch() || 0)
        const nextBearing = normalizeBearing(Number(map.getRotation() || 0))
        if (Math.abs(nextTilt - cameraTilt.value) > 0.05) cameraTilt.value = nextTilt
        if (Math.abs(nextBearing - cameraBearing.value) > 0.05) cameraBearing.value = nextBearing
        const c = readMapCenterPoint()
        if (c) telemetryCenter.value = c
      })
    }
    map.on('zoomend', () => {
      currentZoom.value = Number(map?.getZoom?.() || calcDefaultZoom())
    })

    redrawOverlays()
    ready.value = true

    map.on('complete', () => {
      ready.value = true
      redrawOverlays()
      if (viewIntent === 'scope' && !cameraAnimRaf) syncScopeCamera(true, false)
    })

    syncScopeCamera(true, false)
    stopViewportObserver = observeMapViewport(mapEl.value.parentElement!, props.fullbleed, () => {
      map?.resize?.()
      if (viewIntent === 'scope' && !cameraAnimRaf) syncScopeCamera(true, false)
    })
  } catch {
    emit('fallback')
  }
}

watch(() => props.mode, () => applyBaseMode())
watch(() => props.forceDark, () => applyBaseMode())
watch([isDark, weatherFog], () => {
  buildingGl?.setAppearance(isDark.value, weatherFog.value)
})
watch(weatherLocId, id => { void loadWeather(id, false) })
watch(
  [() => props.data, () => props.selected, () => props.dispatchTowns, () => props.items, () => props.selectedVillage, layers],
  () => redrawOverlays(),
  { deep: true },
)
watch([() => props.selected, () => props.selectedVillage, () => props.focusedRiskId, () => props.cameraScope], () => syncScopeCamera(false, true), { flush: 'post' })

watch(orbiting, on => {
  if (orbitRaf) { window.cancelAnimationFrame(orbitRaf); orbitRaf = 0 }
  if (!on || !map || typeof window.requestAnimationFrame !== 'function') return
  let rot = normalizeBearing(Number(map.getRotation?.() ?? cameraBearing.value))
  let lastTs = performance.now()
  let lastPush = 0
  const tickOrbit = (now: number) => {
    if (!orbiting.value || disposing || !map) { orbitRaf = 0; return }
    orbitRaf = window.requestAnimationFrame(tickOrbit)
    const dt = Math.min(0.1, Math.max(0, (now - lastTs) * 0.001))
    lastTs = now
    rot = normalizeBearing(rot + dt * 2.8)
    cameraBearing.value = rot
    if (now - lastPush >= 32) {
      lastPush = now
      map.setRotation(rot, true)
    }
  }
  orbitRaf = window.requestAnimationFrame(tickOrbit)
})

onMounted(() => {
  void initMap()
  if (props.showWeather) void loadWeather(weatherLocId.value, false)
  document.addEventListener('click', onDocClickHud)
})
onActivated(() => { buildingGl?.resume(); map?.resize?.(); if (viewIntent === 'scope') syncScopeCamera(true) })
onDeactivated(() => { orbiting.value = false; buildingGl?.pause() })
onBeforeUnmount(() => {
  disposing = true
  cancelCameraAnim()
  if (basemapTimer) clearTimeout(basemapTimer)
  document.removeEventListener('click', onDocClickHud)
  stopViewportObserver?.()
  unbindMouseCamera?.()
  if (interactTimer) clearTimeout(interactTimer)
  if (orbitRaf) { window.cancelAnimationFrame(orbitRaf); orbitRaf = 0 }
  if (buildingGl) { buildingGl.destroy(); buildingGl = null }
  if (map) { map.destroy(); map = null }
  countyBackdrop = null
  countyHalo = null
  countyBorder = null
  internalBordersBuilt = false
  internalBorderDark = null
  lastFeaturesKey = ''
})
</script>

<template>
  <div class="amap-wrap" :class="{ 'is-dark': isDark, compact, fullbleed }">
    <div ref="mapEl" class="amap-canvas" :class="{ 'mouse-rotate': mouseRotate, 'mouse-dragging': mouseDragging, 'mode-fading': basemapSwitching }" @wheel.passive="startManualCamera(); markInteracting()" />
    <WeatherCanvas :weather="activeWeather" :enabled="!mapInteracting && !mouseDragging" :is-dark-base="isDark" />
    <div v-if="mode === 'amap-3d' || mode === 'amap-night'" class="amap-horizon" aria-hidden="true" />

    <!-- 加载过渡提示 -->
    <div v-if="!ready" class="amap-loading">
      <LoaderCircle :size="18" class="spin" />
      <span>正在载入夏津县高德地图 真实地图底图…</span>
    </div>

    <!-- 气象胶囊与夏津县天气预报查询浮窗（常驻可查） -->
    <Teleport v-if="showWeather" defer :to="weatherTarget || 'body'" :disabled="!weatherTarget">
    <SolarWeatherHud
      v-if="ready"
      :forecast="forecast"
      :loading-weather="loadingWeather"
      :weather-sim="weatherSim"
      :active-weather="activeWeather"
      :location-id="weatherLocId"
      :dark="isDark"
      :fullbleed="fullbleed"
      :compact="compact"
      @update:weather-sim="w => { weatherSim = w; buildingGl?.setAppearance(isDark, weatherFog) }"
      @update:location-id="id => { weatherLocId = id }"
      @refresh-weather="loadWeather(weatherLocId, true)"
    />
    </Teleport>

    <!-- 三级空间穿透面包屑（仅下钻至镇街或具体村社疑点时显示） -->
    <nav v-if="ready && (selected || focusedRisk)" class="amap-crumb" :class="{ fullbleed }" aria-label="地图三级穿透路径">
      <button type="button" @click="backToCounty">镇街总览</button>
      <ChevronRight :size="12" />
      <button
        type="button"
        :class="{ cur: !focusedRisk }"
        @click="backToTown"
      >{{ (focusedRisk?.town || selected) ? townName(focusedRisk?.town || selected || '') : '县直部门' }}</button>
      <template v-if="focusedRisk">
        <ChevronRight :size="12" />
        <span class="cur-pt"><MapPin :size="11" />{{ focusedRisk.village || focusedRisk.siteName || focusedRisk.domain }}</span>
      </template>
      <template v-else-if="selectedVillage"><ChevronRight :size="12" /><span>{{ selectedVillage }}</span></template>
    </nav>
    <div v-if="focusedRisk && focusedLocation" class="map-arrival" :class="{ fullbleed }" role="status">
      <MapPin :size="14" /><span><strong>已定位到{{ focusedRisk.locationTarget?.name || focusedRisk.village || '事件位置' }}</strong><small>{{ focusedRisk.locationTarget?.buildingId ? `示意楼栋 ${focusedRisk.locationTarget.buildingId} · 红色模型为当前目标` : '村社近景 · 可用鼠标继续调整视角' }}</small></span>
      <button @click="flyToRisk(focusedRisk)">重新定位</button>
    </div>

    <!-- 右上角轻提示 -->
    <div v-if="!fullbleed && !compact && ready && !focusedRisk" class="amap-hint">
      <Radio :size="12" class="hint-ic" />
      <span>10镇2乡2街道+经开区 · 点击镇街查看具体问题</span>
    </div>

    <!-- 悬停悬浮详情提示卡 -->
    <div v-if="hot && !focusedRisk" class="tip" :style="{ left: `${hoverPos.x}%`, top: `${hoverPos.y}%` }">
      <div class="tip-h">
        <strong>{{ hot.name }}<small class="tip-kind">{{ divisionLabel(hot.kind) }}</small></strong>
        <span class="tip-lv" :class="hot.info.level || 'none'">
          {{ hot.info.level === 'high' ? '红色预警' : hot.info.level === 'mid' ? '橙色预警' : hot.info.level === 'low' ? '黄色关注' : '运行平稳' }}
        </span>
      </div>
      <div class="tip-body">
        <span>疑点线索 <b class="num">{{ hot.info.count }}</b> 条（占全县 {{ total ? Math.round((hot.info.count / total) * 100) : 0 }}%）</span>
        <span v-if="hot.meta?.topDomain">高发领域：{{ hot.meta.topDomain }}</span>
        <span v-if="hot.meta?.overdue" class="tip-warn">超期督办 {{ hot.meta.overdue }} 项</span>
        <small>样例片区：{{ hot.villages.join('、') }} · 点击飞转并展开村社疑点</small>
      </div>
    </div>

    <!-- 站内可疑点穿透处置抽屉 -->
    <RiskPointDrawer
      v-if="showDetail"
      :item="focusedRisk"
      :dark="isDark"
      :orbiting="orbiting"
      :fullbleed="fullbleed"
      @close="clearFocusedRisk"
      @toggle-orbit="orbiting = !orbiting"
      @dispatched="() => redrawOverlays()"
    />

    <!-- 视角快切胶囊（驾驶舱全幅未选镇街时：县纪委 ⇄ 全县全域 丝滑飞转） -->
    <div v-if="ready && fullbleed && !selected && !focusedRisk" class="amap-scope-switch" :class="{ dark: isDark }" role="group" aria-label="视角范围快切">
      <button type="button" :class="{ on: cameraScope === 'hq' }" @click="switchScope('hq')">县纪委中心</button>
      <button type="button" :class="{ on: cameraScope === 'county' }" @click="switchScope('county')">全县全域</button>
    </div>

    <!-- 原创设计①：鄃城清风·四角纤巧鎏金指挥景框 -->
    <div v-if="ready && fullbleed" class="dt-reticle" :class="{ dark: isDark }" aria-hidden="true">
      <i class="tl" /><i class="tr" /><i class="bl" /><i class="br" />
    </div>

    <!-- 原创设计②：实时动态方位罗盘仪（随地图旋转联动，点击丝滑归北） + 实时数字孪生姿态微码 -->
    <div v-if="ready && fullbleed" class="dt-compass-dock" :class="{ dark: isDark }">
      <button type="button" class="dt-compass" :title="`方位角 ${Math.round(cameraBearing)}° · 点击丝滑归北`" aria-label="地图方位罗盘，点击归北" @click="setBearing(0)">
        <svg viewBox="0 0 44 44" width="42" height="42" aria-hidden="true">
          <circle cx="22" cy="22" r="19" class="dc-ring" />
          <circle cx="22" cy="22" r="14.5" class="dc-inner" />
          <text x="22" y="9.5" text-anchor="middle" class="dc-n">N</text>
          <g :transform="`rotate(${(-cameraBearing).toFixed(1)} 22 22)`" class="dc-needle">
            <polygon points="22,11 24.8,22 22,20.5 19.2,22" class="dc-north" />
            <polygon points="22,33 24.8,22 22,23.5 19.2,22" class="dc-south" />
            <circle cx="22" cy="22" r="2.1" class="dc-pivot" />
          </g>
        </svg>
      </button>
      <div class="dt-telemetry num" aria-hidden="true">
        <span>{{ telemetryCenter[0].toFixed(4) }}°E · {{ telemetryCenter[1].toFixed(4) }}°N</span>
        <small>倾角 {{ Math.round(cameraTilt) }}° · {{ currentZoom.toFixed(1) }}x</small>
      </div>
    </div>

    <!-- 底部悬浮 HUD：左图例/图层 + 右镜头/底图模式切换 -->
    <Teleport defer :to="hudTarget || 'body'" :disabled="!hudTarget">
    <div v-if="legend" class="hud-bar map-hud" :class="{ 'is-compact-hud': compactHud, 'drawer-open': hudDrawerOpen, 'is-dark': isDark }">
      <div class="hud-legend">
        <div class="hl-head">
          <strong>风险分级</strong>
          <span class="num">红警镇街 {{ highCount }} · 橙警镇街 {{ midCount }}</span>
        </div>
        <div class="hl-ramp">
          <span title="镇街疑点数量达到 5 条及以上"><i class="h" />红 ≥5 条</span>
          <span><i class="m" />橙 3–4 条</span>
          <span><i class="l" />黄 1–2 条</span>
          <span><i class="n" />平稳</span>
        </div>
      </div>

      <div v-if="compactHud" class="hud-compact-bar">
        <button type="button" class="hc-pill" :class="{ on: hudDrawerOpen }" :aria-expanded="hudDrawerOpen" @click.stop="hudDrawerOpen = !hudDrawerOpen">
          <Layers :size="13" /><span>{{ modeLabel }} · 图层</span>
        </button>
        <div class="hc-mini-nav" role="group" aria-label="快捷镜头控制">
          <button type="button" :class="{ on: mouseRotate }" :title="mouseRotate ? '当前左键旋转，点击切回左键平移' : '当前左键平移，点击切换左键旋转'" @click.stop="mouseRotate = !mouseRotate">
            <Compass :size="13" /><span>{{ mouseRotate ? '旋转' : '平移' }}</span>
          </button>
          <button type="button" :class="{ on: orbiting }" :title="orbiting ? '停止全景缓速环绕' : '开启长河同款全景缓速环绕'" @click.stop="orbiting = !orbiting">
            <RefreshCw :size="12" :class="{ 'spin-slow': orbiting }" /><span>环绕</span>
          </button>
          <button type="button" title="还原当前视角" aria-label="还原视角" @click.stop="resetView"><RotateCcw :size="13" /></button>
          <button type="button" title="放大" @click.stop="changeZoom(1)"><Plus :size="13" /></button>
          <button type="button" title="缩小" @click.stop="changeZoom(-1)"><Minus :size="13" /></button>
        </div>
      </div>

      <MapCameraControls v-model:mouse-rotate="mouseRotate" :tilt="cameraTilt" :bearing="cameraBearing" @tilt="setTilt" @bearing="setBearing" @zoom="changeZoom" @pan="panMap" @reset="resetView" />
      <section v-show="!compactHud || hudDrawerOpen" class="hud-ctrl map-settings-panel" aria-label="地图工具">
        <div class="map-settings-row"><strong class="map-settings-title">地图底图</strong>
          <div class="hc-seg primary" role="group" aria-label="底图切换">
            <button type="button" :class="{ on: mode === 'amap-3d' }" @click="emit('update:mode', 'amap-3d')">三维实景</button>
            <button type="button" :class="{ on: mode === 'amap-sat' }" @click="emit('update:mode', 'amap-sat')">卫星影像</button>
            <button type="button" :class="{ on: mode === 'amap-road' }" @click="emit('update:mode', 'amap-road')">电子路网</button>
            <button type="button" :class="{ on: mode === 'amap-night' }" @click="emit('update:mode', 'amap-night')">暗夜态势</button>
            <button type="button" @click="emit('update:mode', 'offline')">离线沙盘</button>
          </div>
        </div>
        <div v-if="!compact" class="map-settings-row"><span class="map-settings-label">图层显示</span>
        <div class="hl-layers">
          <button type="button" :class="{ on: layers.rivers }" :aria-pressed="layers.rivers" @click="layers.rivers = !layers.rivers"><i class="d-riv" />动态水系</button>
          <button type="button" :class="{ on: layers.buildings }" :aria-pressed="layers.buildings" @click="layers.buildings = !layers.buildings"><i class="d-bld" />建筑绿植</button>
          <button type="button" :class="{ on: layers.borders }" :aria-pressed="layers.borders" @click="layers.borders = !layers.borders"><i class="d-bdr" />浮雕界线</button>
          <button type="button" :class="{ on: layers.riskPoints }" :aria-pressed="layers.riskPoints" @click="layers.riskPoints = !layers.riskPoints"><i class="d-pt" />疑点标位</button>
          <button type="button" :class="{ on: layers.placeNames }" :aria-pressed="layers.placeNames" title="显示高德小区、村庄地名与真实村庄定位标签" @click="layers.placeNames = !layers.placeNames">地名标注</button>
          <button type="button" :class="{ on: layers.arcs }" :aria-pressed="layers.arcs" @click="layers.arcs = !layers.arcs"><i class="d-arc" />督办细弧</button>
          <button type="button" :class="{ on: layers.radar }" :aria-pressed="layers.radar" @click="layers.radar = !layers.radar"><i class="d-rad" />预警波纹</button>
          <button type="button" :class="{ on: layers.heat }" :aria-pressed="layers.heat" @click="layers.heat = !layers.heat"><i class="d-heat" />轻度分区</button>
        </div>
        </div>
        <div class="map-navigation-dock">
          <MapPanControls v-model:mouse-rotate="mouseRotate" @pan="panMap" @reset="resetView" />
          <div class="map-zoom-tools"><button type="button" aria-label="放大地图" @click="changeZoom(1)">＋</button><button type="button" aria-label="缩小地图" @click="changeZoom(-1)">−</button></div>
        </div>
      </section>
    </div>
    </Teleport>
  </div>
</template>

<style scoped>
.amap-wrap{position:relative;width:100%;height:100%;min-height:420px;overflow:hidden;border-radius:var(--r-md);border:1px solid var(--line);background:var(--map-stage-bg)}
.amap-wrap.fullbleed{border:0;border-radius:0;min-height:100%}
.amap-wrap.compact{min-height:320px}
.amap-canvas{position:absolute;inset:0;width:100%;height:100%;z-index:1;isolation:isolate;transition:opacity 280ms ease}
.amap-canvas.mode-fading{opacity:.76}
.amap-scope-switch{position:absolute;left:var(--ck-map-left,20px);top:var(--ck-map-top,156px);z-index:16;display:inline-flex;align-items:center;padding:2px;gap:2px;border-radius:999px;background:rgba(255,253,249,.92);border:1px solid rgba(184,28,40,.24);box-shadow:0 4px 14px rgba(24,14,12,.14);backdrop-filter:blur(10px)}
.amap-scope-switch.dark{background:rgba(14,20,34,.92);border-color:rgba(242,207,141,.32)}
.amap-scope-switch button{height:24px;padding:0 10px;border-radius:999px;font-size:11.5px;font-weight:700;color:var(--text-2);cursor:pointer;transition:all 180ms;white-space:nowrap}
.amap-scope-switch.dark button{color:#CBD5E1}
.amap-scope-switch button.on{background:linear-gradient(135deg,#C91519,#96111B);color:#FFF8EB;box-shadow:0 2px 8px rgba(158,20,32,.32)}
.amap-scope-switch.dark button.on{background:linear-gradient(135deg,#C91519,#8E1019);color:#FFF8EB;box-shadow:0 0 0 1px rgba(242,207,141,.5)}
.amap-wrap :deep(.amap-place-label){display:flex;align-items:center;gap:5px;padding:4px 7px;border:1px solid #d8b1ab;border-radius:5px;background:#fffdf9eF;box-shadow:0 2px 5px #55181818;color:#6b3430;font:600 12px var(--font);white-space:nowrap}.amap-wrap :deep(.amap-place-label small){font-size:9px;font-weight:400;color:#95635f}
.map-arrival{position:absolute;left:50%;top:48px;transform:translateX(-50%);z-index:16;display:flex;align-items:center;gap:8px;padding:8px 10px;background:var(--map-hud-bg);border:1px solid var(--map-hud-border);border-radius:8px;box-shadow:0 3px 12px #57161616;color:var(--red);max-width:90%;font-size:12px}.map-arrival.fullbleed{top:190px}.map-arrival span{display:flex;flex-direction:column;gap:3px}.map-arrival small{font-size:11px;color:var(--text-2)}.map-arrival button{white-space:nowrap;padding:4px 6px;border:1px solid var(--red-line);border-radius:5px}
.amap-canvas.mouse-rotate :deep(canvas){cursor:grab!important}.amap-canvas.mouse-dragging :deep(canvas){cursor:grabbing!important}
.amap-horizon{position:absolute;left:0;right:0;top:0;height:44px;pointer-events:none;z-index:2;background:linear-gradient(180deg,var(--ck-stage-bg,#EFEAE2) 0%,transparent 100%);opacity:.65}
.amap-wrap.is-dark .amap-horizon{background:linear-gradient(180deg,#0A101C 0%,transparent 100%);opacity:.75}

.amap-loading{position:absolute;inset:0;z-index:8;display:flex;align-items:center;justify-content:center;gap:8px;background:rgba(243,240,235,.82);color:var(--text-2);font-size:13px;font-weight:500;backdrop-filter:blur(4px)}
.amap-wrap.is-dark .amap-loading{background:rgba(10,16,28,.82);color:#DDE6F3}
.spin{animation:spin 1s linear infinite}

/* 三级穿透面包屑 */
.amap-crumb{position:absolute;left:50%;top:12px;transform:translateX(-50%);z-index:16;display:inline-flex;align-items:center;gap:4px;padding:4px 11px;border-radius:999px;background:var(--map-hud-bg);border:1px solid var(--map-hud-border);color:var(--map-hud-ink);font-size:11.5px;font-weight:600;box-shadow:0 4px 14px rgba(0,0,0,.12);white-space:nowrap}
.amap-crumb.fullbleed{top:154px}
.amap-wrap.is-dark .amap-crumb{background:rgba(12,18,32,.95);border-color:rgba(242,207,141,.32);color:#E5EDF8}
.amap-crumb button{font-size:11.5px;font-weight:600;color:inherit;opacity:.78;transition:opacity 140ms,color 140ms;cursor:pointer}
.amap-crumb button:hover,.amap-crumb button.cur{opacity:1;color:var(--red)}
.amap-wrap.is-dark .amap-crumb button:hover,.amap-wrap.is-dark .amap-crumb button.cur{color:#F2CF8D}
.amap-crumb .cur-pt{display:inline-flex;align-items:center;gap:3px;color:var(--red);font-weight:700}
.amap-wrap.is-dark .amap-crumb .cur-pt{color:#F2CF8D}

.amap-hint{position:absolute;right:12px;top:10px;z-index:5;display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:var(--map-hud-bg);border:1px solid var(--map-hud-border);color:var(--map-hud-ink);font-size:11.5px;font-weight:500;box-shadow:0 2px 8px rgba(0,0,0,.08)}
.amap-wrap.is-dark .amap-hint{background:rgba(14,20,32,.94);border-color:rgba(232,204,154,.24);color:#E2E8F0}
.hint-ic{color:var(--red)}
.amap-wrap.is-dark .hint-ic{color:#F2CF8D}

/* 悬浮提示卡 */
.tip{position:absolute;z-index:18;transform:translate(-50%,calc(-100% - 16px));min-width:190px;background:rgba(24,20,20,.94);color:#FAF6F0;border:1px solid rgba(242,207,141,.38);border-radius:10px;padding:9px 12px;font-size:12px;line-height:1.55;pointer-events:none;box-shadow:0 12px 28px rgba(0,0,0,.34)}
.tip-h{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:4px;padding-bottom:4px;border-bottom:1px solid rgba(255,255,255,.12)}
.tip-h strong{font-size:13.5px;color:#fff;display:inline-flex;align-items:center;gap:5px}
.tip-kind{font-size:10px;font-weight:500;padding:0 5px;border-radius:3px;background:rgba(255,255,255,.14);color:#F7D998}
.tip-lv{font-size:11px;padding:1px 6px;border-radius:4px;font-weight:600}
.tip-lv.high{background:rgba(239,68,68,.24);color:#FCA5A5}
.tip-lv.mid{background:rgba(245,158,11,.24);color:#FDBA74}
.tip-lv.low{background:rgba(234,179,8,.22);color:#FDE047}
.tip-lv.none{background:rgba(34,197,94,.22);color:#86EFAC}
.tip-body span{display:block;color:#E5DCD0}
.tip-body b{color:#FFD27A;font-size:13.5px}
.tip-warn{color:#FCA5A5 !important;font-weight:600}
.tip-body small{display:block;color:#B8ACA0;font-size:11px;margin-top:3px}

/* 底部悬浮 HUD */
.hud-bar{position:absolute;left:10px;right:10px;bottom:20px;z-index:9;display:flex;align-items:flex-end;justify-content:space-between;gap:8px;flex-wrap:wrap;pointer-events:none}
.amap-wrap.fullbleed .hud-bar{left:312px;right:328px;bottom:72px;flex-wrap:nowrap}
.hud-legend,.hud-ctrl{pointer-events:auto}
.hud-legend{display:flex;flex-direction:column;gap:4px;padding:6px 8px;max-width:264px;border-radius:var(--r-sm);background:var(--map-hud-bg);border:1px solid var(--map-hud-border);color:var(--map-hud-ink);box-shadow:0 4px 14px rgba(0,0,0,.10)}
.amap-wrap.is-dark .hud-legend{background:rgba(14,20,32,.95);border-color:rgba(232,204,154,.24);color:#E2E8F0}
.hl-head{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:10.5px}
.hl-head strong{font-weight:700}
.hl-head span{opacity:.8}
.hl-ramp{display:flex;align-items:center;gap:8px;font-size:10.5px}
.hl-ramp span{display:inline-flex;align-items:center;gap:3px}
.hl-ramp i{width:9px;height:5px;border-radius:2px}
.hl-ramp .h{background:#C91519}.hl-ramp .m{background:#DF792B}.hl-ramp .l{background:#E5BD54}.hl-ramp .n{background:#237853}
.hl-layers{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:3px;padding-top:4px;border-top:1px solid var(--line)}
.amap-wrap.is-dark .hl-layers{border-color:rgba(255,255,255,.12)}
.hl-layers button{display:inline-flex;align-items:center;justify-content:center;gap:3px;height:20px;padding:0 5px;border-radius:4px;font-size:10px;color:var(--text-3);background:var(--surface-2);border:1px solid transparent;transition:all 160ms;white-space:nowrap}
.hl-layers button.on{color:var(--text);background:var(--surface);border-color:var(--line-2);font-weight:600}
.amap-wrap.is-dark .hl-layers button{background:rgba(255,255,255,.06);color:#94A3B8}
.amap-wrap.is-dark .hl-layers button.on{background:rgba(242,207,141,.18);border-color:rgba(242,207,141,.45);color:#F8FAFC}
.hl-layers i{width:6px;height:6px;border-radius:50%}
.d-bld{background:#0F766E}.d-bdr{background:#9E2429}.d-heat{background:#EF4444}.d-arc{background:#D97706}.d-rad{background:#F97316}.d-pt{background:#E11D48}.d-riv{background:#0EA5E9}
:deep(.amap-river-lbl){display:inline-block;font-family:var(--font-serif);font-style:italic;font-size:10.5px;font-weight:600;letter-spacing:.14em;color:#276D86;opacity:.82;pointer-events:none;white-space:nowrap;text-shadow:0 0 4px rgba(255,253,249,.95),0 0 8px rgba(255,253,249,.9)}
:deep(.amap-river-lbl.dark){color:#7DD3FC;opacity:.78;text-shadow:0 0 4px rgba(6,12,24,.95),0 0 8px rgba(6,12,24,.9)}

/* 原创数字孪生景框 + 实时方位罗盘与姿态微码 */
.dt-reticle{position:absolute;left:var(--ck-map-left,20px);right:var(--ck-map-right,20px);top:var(--ck-map-top,156px);bottom:var(--ck-attribution-bottom,106px);z-index:5;pointer-events:none}
.dt-reticle i{position:absolute;width:16px;height:16px;border-style:solid;border-width:0;border-color:rgba(184,28,40,.34)}
.dt-reticle.dark i{border-color:rgba(242,207,141,.46)}
.dt-reticle .tl{left:0;top:0;border-top-width:1.8px;border-left-width:1.8px;border-radius:3px 0 0 0}
.dt-reticle .tr{right:0;top:0;border-top-width:1.8px;border-right-width:1.8px;border-radius:0 3px 0 0}
.dt-reticle .bl{left:0;bottom:0;border-bottom-width:1.8px;border-left-width:1.8px;border-radius:0 0 0 3px}
.dt-reticle .br{right:0;bottom:0;border-bottom-width:1.8px;border-right-width:1.8px;border-radius:0 0 3px 0}

.dt-compass-dock{position:absolute;right:var(--ck-map-right,20px);top:var(--ck-map-top,156px);z-index:16;display:flex;align-items:center;gap:7px;pointer-events:none}
.dt-compass{pointer-events:auto;width:44px;height:44px;border-radius:50%;display:grid;place-items:center;background:rgba(255,253,249,.88);border:1px solid rgba(184,28,40,.28);box-shadow:0 4px 14px rgba(24,14,12,.14),inset 0 1px 0 rgba(255,255,255,.8);backdrop-filter:blur(10px);cursor:pointer;transition:transform 180ms,border-color 180ms}
.dt-compass:hover{transform:scale(1.06);border-color:#B81C28}
.dt-compass-dock.dark .dt-compass{background:rgba(14,20,34,.88);border-color:rgba(242,207,141,.36);box-shadow:0 6px 18px rgba(0,0,0,.42)}
.dc-ring{fill:none;stroke:rgba(184,28,40,.24);stroke-width:1;stroke-dasharray:2 2.5}
.dc-inner{fill:none;stroke:rgba(202,138,4,.26);stroke-width:.8}
.dc-n{font-size:7px;font-weight:800;fill:#B81C28;font-family:var(--font)}
.dc-north{fill:#C91519}
.dc-south{fill:#94A3B8}
.dc-pivot{fill:#F7D998;stroke:#9E121B;stroke-width:.9}
.dt-compass-dock.dark .dc-ring{stroke:rgba(242,207,141,.32)}
.dt-compass-dock.dark .dc-n{fill:#F2CF8D}
.dt-compass-dock.dark .dc-north{fill:#F2CF8D}
.dt-compass-dock.dark .dc-south{fill:#475569}

.dt-telemetry{display:flex;flex-direction:column;align-items:flex-end;padding:4px 8px;border-radius:7px;background:rgba(255,253,249,.84);border:1px solid rgba(184,28,40,.18);color:#4A3E3C;font-size:10.5px;line-height:1.35;backdrop-filter:blur(8px);box-shadow:0 2px 10px rgba(24,14,12,.08);order:-1}
.dt-telemetry small{font-size:9.5px;color:#7C6E6A}
.dt-compass-dock.dark .dt-telemetry{background:rgba(14,20,34,.84);border-color:rgba(242,207,141,.24);color:#DCE6F4}
.dt-compass-dock.dark .dt-telemetry small{color:#9FB0C7}

.hud-ctrl{display:flex;flex-direction:column;align-items:flex-end;gap:5px}
.hc-row{display:flex;align-items:center;gap:4px;flex-wrap:wrap;justify-content:flex-end}
.hc-note{display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--text-2);background:var(--map-hud-bg);padding:2px 7px;border-radius:5px;border:1px solid var(--map-hud-border)}
.amap-wrap.is-dark .hc-note{background:rgba(14,20,32,.84);border-color:rgba(232,204,154,.2);color:#CBD5E1}
.hc-seg{display:inline-flex;align-items:center;padding:2px;gap:2px;border-radius:7px;background:var(--map-hud-bg);border:1px solid var(--map-hud-border);box-shadow:0 4px 12px rgba(0,0,0,.10)}
.amap-wrap.is-dark .hc-seg{background:rgba(14,20,32,.95);border-color:rgba(232,204,154,.24)}
.hc-seg button{display:inline-flex;align-items:center;gap:3px;height:23px;padding:0 7px;border-radius:5px;font-size:11px;font-weight:500;color:var(--text-2);transition:all 160ms;white-space:nowrap}
.hc-seg button:hover{color:var(--text);background:var(--surface-3)}
.hc-seg button.on{background:var(--red);color:#fff;font-weight:600}
.amap-wrap.is-dark .hc-seg button{color:#C4D2E4}
.amap-wrap.is-dark .hc-seg button:hover{color:#fff;background:rgba(255,255,255,.10)}
.amap-wrap.is-dark .hc-seg button.on{background:#B81C28;color:#FFF8EB;box-shadow:inset 0 0 0 1px rgba(242,207,141,.5)}


/* 镇街无框测绘轻注记 */
:deep(.amap-town-pin){display:inline-flex;align-items:center;gap:4px;padding:1px 3px;border-radius:999px;background:transparent;color:#231B19;border:1px solid transparent;font-size:11.5px;font-weight:700;letter-spacing:.02em;white-space:nowrap;transition:transform 160ms var(--ease),background 160ms,border-color 160ms,padding 160ms}
:deep(.amap-town-pin .ap-nm){text-shadow:0 0 3px rgba(255,253,249,.98),0 0 6px rgba(255,253,249,.92),1px 0 2px rgba(255,253,249,.96),-1px 0 2px rgba(255,253,249,.96),0 1px 2px rgba(255,253,249,.96),0 -1px 2px rgba(255,253,249,.96)}
:deep(.amap-town-pin.is-edz .ap-nm){color:#0B5E57}
:deep(.amap-town-pin.dark){color:#F1F5FA}
:deep(.amap-town-pin.dark .ap-nm){text-shadow:0 0 3px rgba(6,10,20,.96),0 0 6px rgba(6,10,20,.92),0 1px 3px rgba(0,0,0,.95)}
:deep(.amap-town-pin.dark.is-edz .ap-nm){color:#6EE7B7}

:deep(.ap-pt){position:relative;width:9px;height:9px;display:inline-flex;align-items:center;justify-content:center;flex:none}
:deep(.ap-dot){width:7px;height:7px;border-radius:50%;background:var(--pt);border:1.5px solid #fff;box-shadow:0 1px 4px rgba(24,14,12,.38);display:block;transition:transform 160ms}
:deep(.amap-town-pin.dark .ap-dot){border-color:rgba(12,18,30,.9);box-shadow:0 0 6px var(--pt)}
:deep(.amap-town-pin.is-edz .ap-dot){border-radius:2px;transform:rotate(45deg);width:6.5px;height:6.5px}
:deep(.amap-town-pin.lv-high .ap-pt::after){content:"";position:absolute;inset:-3px;border-radius:50%;border:1.1px solid var(--pt);opacity:.55}

:deep(.ap-cnt){position:relative;top:-3px;margin-left:-1px;font-size:9.5px;font-weight:800;line-height:1;font-variant-numeric:tabular-nums;text-shadow:0 0 3px rgba(255,253,249,.98),0 0 5px rgba(255,253,249,.94)}
:deep(.ap-cnt.high){color:#C91519}:deep(.ap-cnt.mid){color:#C8601A}:deep(.ap-cnt.low){color:#9A6E08}
:deep(.amap-town-pin.dark .ap-cnt){text-shadow:0 0 3px rgba(6,10,20,.96),0 0 5px rgba(0,0,0,.92)}
:deep(.amap-town-pin.dark .ap-cnt.high){color:#FCA5A5}:deep(.amap-town-pin.dark .ap-cnt.mid){color:#FDBA74}:deep(.amap-town-pin.dark .ap-cnt.low){color:#FDE047}

:deep(.amap-town-pin:hover){padding:1.5px 7px 1.5px 5px;background:rgba(255,252,248,.88);border-color:rgba(184,28,40,.38);box-shadow:0 2px 8px rgba(32,18,16,.16);transform:translateY(-1px) scale(1.04);backdrop-filter:blur(4px)}
:deep(.amap-town-pin.dark:hover){background:rgba(14,20,34,.84);border-color:rgba(242,207,141,.5)}
:deep(.amap-town-pin:hover .ap-nm),:deep(.amap-town-pin:hover .ap-cnt){text-shadow:none}

:deep(.amap-town-pin.sel){padding:2px 8px 2px 6px;background:rgba(158,20,32,.92);color:#FFF8EB;border-color:rgba(247,217,152,.88);box-shadow:0 3px 12px rgba(140,16,24,.36);transform:scale(1.05)}
:deep(.amap-town-pin.sel.is-edz){background:rgba(15,118,110,.94);border-color:rgba(167,243,208,.9)}
:deep(.amap-town-pin.sel .ap-nm),:deep(.amap-town-pin.sel .ap-cnt){color:#FFF8EB;text-shadow:none}
:deep(.amap-town-pin.sel .ap-cnt){color:#FFE29A;top:-1px;margin-left:1px}
:deep(.amap-town-pin.sel .ap-dot){border-color:#FFF8EB}

/* 宏观级高危可疑点轻脉动圆点（点击直飞） */
:deep(.amap-risk-dot){position:relative;width:12px;height:12px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;transition:transform 160ms}
:deep(.amap-risk-dot i){width:8px;height:8px;border-radius:50%;background:#E11D48;border:1.5px solid #FFF7E6;box-shadow:0 0 8px rgba(225,29,72,.72);display:block}
:deep(.amap-risk-dot::after){content:"";position:absolute;inset:-4px;border-radius:50%;border:1.4px solid rgba(239,68,68,.78);animation:pinRipple 2.1s ease-out infinite}
:deep(.amap-risk-dot:hover){transform:scale(1.38)}

/* 镇街/村社级可疑标位（点击进入点位穿透抽屉） */
:deep(.amap-risk-pin){position:relative;display:inline-flex;align-items:center;gap:5px;padding:3px 8px 3px 6px;border-radius:999px;background:rgba(255,253,248,.95);border:1.4px solid rgba(201,21,25,.55);color:#261E1D;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 4px 14px rgba(130,18,22,.22);transition:transform 160ms,box-shadow 160ms;margin-bottom:5px}
:deep(.amap-risk-pin::after){content:"";position:absolute;left:50%;bottom:-5px;transform:translateX(-50%);border-left:5px solid transparent;border-right:5px solid transparent;border-top:5px solid rgba(201,21,25,.75)}
:deep(.amap-risk-pin.dark){background:rgba(12,20,34,.94);color:#F1F5FA;border-color:rgba(248,113,113,.65);box-shadow:0 5px 16px rgba(0,0,0,.46)}
:deep(.amap-risk-pin.lv-mid){border-color:rgba(217,119,6,.62)}
:deep(.amap-risk-pin.lv-mid::after){border-top-color:rgba(217,119,6,.75)}
:deep(.amap-risk-pin.st-doing){border-color:rgba(37,99,235,.68)}
:deep(.amap-risk-pin.st-doing::after){border-top-color:rgba(37,99,235,.78)}
:deep(.amap-risk-pin.st-done){border-color:rgba(22,163,74,.68)}
:deep(.amap-risk-pin.st-done::after){border-top-color:rgba(22,163,74,.78)}
:deep(.amap-risk-pin .rp-dot){position:relative;width:8px;height:8px;display:inline-flex;align-items:center;justify-content:center;flex:none}
:deep(.amap-risk-pin .rp-dot i){width:7px;height:7px;border-radius:50%;background:var(--rc,#C91519);display:block}
:deep(.amap-risk-pin.lv-high .rp-dot::after){content:"";position:absolute;inset:-4px;border-radius:50%;border:1.3px solid #EF4444;animation:pinRipple 2s ease-out infinite}
:deep(.amap-risk-pin:hover){transform:translateY(-2px) scale(1.05);box-shadow:0 7px 18px rgba(158,20,32,.32)}
:deep(.amap-risk-pin.focused){background:linear-gradient(135deg,#C91519,#96111B);color:#FFF8EB;border-color:#F7D998;transform:translateY(-3px) scale(1.08);box-shadow:0 8px 22px rgba(184,28,40,.48)}
:deep(.amap-risk-pin.focused::after){border-top-color:#96111B}
:deep(.amap-risk-pin.focused .rp-dot i){background:#F7D998}

/* 县纪委监督中心印点（花园街49号） */
:deep(.amap-hq-pin){display:inline-flex;align-items:center;gap:5px;background:transparent;white-space:nowrap;pointer-events:auto;cursor:pointer;transition:transform 180ms}
:deep(.amap-hq-pin:hover),:deep(.amap-hq-pin.active){transform:scale(1.06)}
:deep(.ah-seal){position:relative;width:19px;height:19px;border-radius:50%;background:linear-gradient(135deg,#C91519,#8E1019);border:1.5px solid #F7D998;box-shadow:0 2px 7px rgba(130,12,20,.44);display:inline-flex;align-items:center;justify-content:center;font-family:var(--font-serif);font-size:10px;font-weight:700;color:#FFF6DF;flex:none}
:deep(.ah-seal::after){content:"";position:absolute;inset:-4px;border-radius:50%;border:1px solid rgba(201,21,25,.48);animation:pinRipple 3s ease-out infinite}
:deep(.ah-wrap){display:inline-flex;flex-direction:column;line-height:1.15}
:deep(.ah-txt){font-size:10.5px;font-weight:700;letter-spacing:.03em;color:#9B111C;text-shadow:0 0 3px rgba(255,253,249,.98),0 0 6px rgba(255,253,249,.94),0 1px 2px rgba(255,253,249,.96)}
:deep(.ah-addr){font-size:9px;font-weight:600;color:#6E4B45;letter-spacing:.01em;text-shadow:0 0 3px rgba(255,253,249,.98),0 0 5px rgba(255,253,249,.94)}
:deep(.amap-hq-pin.dark .ah-txt){color:#F7D998;text-shadow:0 0 3px rgba(6,10,20,.96),0 0 6px rgba(0,0,0,.92)}
:deep(.amap-hq-pin.dark .ah-addr){color:#CBD5E1;text-shadow:0 0 3px rgba(6,10,20,.96),0 0 5px rgba(0,0,0,.92)}
.spin-slow{animation:amapSpin 6s linear infinite}
@keyframes amapSpin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}
@keyframes pinRipple{0%{opacity:.78;transform:scale(.82)}80%{opacity:0;transform:scale(1.85)}100%{opacity:0}}
.amap-wrap :deep(.amap-issue-group){display:flex;align-items:center;gap:6px;min-height:28px;padding:4px 8px;background:#fffdfb;border:1px solid #b81c28;border-radius:7px;box-shadow:0 3px 10px #84202024;color:#8f1822;font:600 12px var(--font);white-space:nowrap}.amap-wrap :deep(.amap-issue-group b){background:#b81c28;color:white;border-radius:4px;padding:1px 5px;font-size:11px}.amap-wrap :deep(.amap-issue-group:hover){background:#fff0ed}.hud-bar{gap:8px}.hl-head,.hl-ramp{font-size:12px}
.amap-wrap.is-dark :deep(.amap-logo){background:rgba(255,255,255,.82);padding:2px 5px;border-radius:4px;box-shadow:0 2px 6px rgba(0,0,0,.35)}
.amap-wrap.is-dark :deep(.amap-logo img){opacity:.95}
.amap-wrap.is-dark :deep(.amap-copyright){color:rgba(226,236,248,.86)!important;text-shadow:0 1px 3px rgba(0,0,0,.85)}
</style>
