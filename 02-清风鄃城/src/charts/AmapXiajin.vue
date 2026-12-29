<script setup lang="ts">
import './map-hud.css'
import { fitProjectedMap } from './map-screen-fit'
import { computed, inject, onActivated, onBeforeUnmount, onMounted, onDeactivated, ref, watch } from 'vue'
import { Radio, LoaderCircle, ChevronRight, MapPin, Layers, RotateCcw, Plus, Minus, RefreshCw } from 'lucide-vue-next'
import { outline as previewOutline, borders as previewBorders } from '@/app/loginGeometry'
import { loadAmap } from '@/app/amap'
import { towns, divisionLabel, townName } from '@/mock/geo'
import {
  countyOutlineLngLat, internalBordersLngLat, townPolygonsLngLat,
  townLayoutLngLat, townLabelOffsetLngLat, waterwaysLngLat, XIAJIN_HQ_LNGLAT, XIAJIN_HQ_ADDRESS,
  type MapPoint,
} from '@/mock/xiajin-map'
import { xiajinDynamicLandscapes } from '@/mock/xiajin-landscapes'
import { REAL_BLD_BOUNDS } from '@/mock/xiajin-real-buildings'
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
const compassNeedleRef = ref<SVGGElement | null>(null)
const telemetryCoordRef = ref<HTMLSpanElement | null>(null)
const telemetryPoseRef = ref<HTMLElement | null>(null)
const ready = ref(false)
const sceneOpen = inject('sceneOpen',ref(false))
const painted = ref(false)
let preRenderTimer = 0
let previewTimeout = 0
let paintFrame = 0
function revealMap(){
  if(disposing || painted.value || paintFrame) return
  window.clearTimeout(previewTimeout)
  map?.off('complete',revealMap)
  // 等首批瓦片实际提交到画布，避免预览撤下后露出白底。
  paintFrame=requestAnimationFrame(()=>{
    paintFrame=requestAnimationFrame(()=>{
      painted.value=true
      paintFrame=0
    })
  })
}
const orbiting = ref(false)
const basemapSwitching = ref(false)
let basemapTimer: number | null = null
let cameraAnimRaf = 0
let programmaticMove = false
let hasPositionedOnce = false
const mouseRotate = defineModel<boolean>('mouseRotate', { default: true })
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
let amapBuildingsLayer: any = null
let amapBuildingsDark: boolean | null = null
let buildingGl: AmapBuildingLayerHandle | null = null
const sceneVisible = inject('sceneVisible', ref(false))
let deactivated = false
function syncAnimation() {
  if (deactivated || sceneVisible.value) buildingGl?.pause()
  else buildingGl?.resume()
}
watch(sceneVisible, syncAnimation)
let countyBackdrop: any = null
let countyHalo: any = null
let countyBorder: any = null
let internalBorderLines: any[] = []
let internalBordersBuilt = false
let internalBorderDark: boolean | null = null
let lastFeaturesKey = ''
let lastBackdropKey = ''
const OUTER_MASK_RING: MapPoint[] = [[110, 42], [122, 42], [122, 32], [110, 32]]
const heatPolygonMap = new Map<string, { poly: any; baseOpts: any; styleKey: string }>()
const townMarkerMap = new Map<string, { mk: any; lastHtml: string; lastZ: number; visible: boolean }>()
const riverLabelMap = new Map<string, { mk: any; isUrban: boolean; lastHtml: string; visible: boolean }>()
const parkLabelMap = new Map<string, { mk: any; urbanOnly: boolean; name: string; lastHtml: string; visible: boolean }>()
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

function paintCameraHudDirect(lng: number, lat: number, tilt: number, zoom: number, bearing: number) {
  if (compassNeedleRef.value) {
    compassNeedleRef.value.setAttribute('transform', `rotate(${(-bearing).toFixed(1)} 22 22)`)
  }
  if (telemetryCoordRef.value) {
    telemetryCoordRef.value.textContent = `${lng.toFixed(4)}°E · ${lat.toFixed(4)}°N`
  }
  if (telemetryPoseRef.value) {
    telemetryPoseRef.value.textContent = `倾角 ${Math.round(tilt)}° · ${zoom.toFixed(1)}x`
  }
}

function syncMapFeatures(zoomVal = currentZoom.value) {
  if (!map) return
  const feat: string[] = ['bg', 'road']
  const allowBuildings = layers.value.buildings && props.mode !== 'amap-sat' && props.mode !== 'amap-road'
  if (allowBuildings) feat.push('building')
  // 宏观缩放（< 15.5）隐去高德冗余 POI，杜绝与自定义镇街/水系/公园标牌双标重叠；拉近至街区级后自然显露真实小区与单位名称
  if (layers.value.placeNames && !props.defaultCleanPoi && zoomVal >= 15.5) feat.push('point')
  const featuresKey = feat.join(',')
  if (featuresKey !== lastFeaturesKey) {
    map.setFeatures(feat)
    lastFeaturesKey = featuresKey
  }
}

function polylineArcMidpoint(pts: MapPoint[]): MapPoint | undefined {
  if (!pts.length) return undefined
  if (pts.length === 1) return pts[0]
  const segLens: number[] = []
  let totalLen = 0
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!, b = pts[i + 1]!
    const l = Math.hypot((b[0] - a[0]) * 0.799, b[1] - a[1])
    segLens.push(l)
    totalLen += l
  }
  const half = totalLen * 0.5
  let acc = 0
  for (let i = 0; i < segLens.length; i++) {
    const sl = segLens[i]!
    if (acc + sl >= half && sl > 1e-9) {
      const f = (half - acc) / sl
      const a = pts[i]!, b = pts[i + 1]!
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
    }
    acc += sl
  }
  return pts[Math.floor(pts.length / 2)]
}

function updateRiverLabelVisibility(zoomVal = currentZoom.value) {
  syncMapFeatures(zoomVal)
  const dark = isDark.value
  // 放大至街区级（>= 15.5）时由高德原生矢量底图直接显示高清公园与河道地名，自动隐去自定义注记防重影叠字
  const allowBase = layers.value.rivers && !focusedRisk.value && zoomVal < 15.5
  for (const [id, entry] of riverLabelMap) {
    const ww = waterwaysLngLat.find(w => w.id === id)
    if (!ww) continue
    const shouldShow = allowBase && (!entry.isUrban || zoomVal >= 13.6)
    if (shouldShow) {
      const shortName = ww.name.replace(/（.*$/, '')
      const html = `<span class="amap-river-lbl ${dark ? 'dark' : ''}">${escapeHtml(shortName)}</span>`
      if (entry.lastHtml !== html) {
        entry.mk.setContent(html)
        entry.lastHtml = html
      }
      if (!entry.visible) {
        entry.mk.show?.()
        entry.visible = true
      }
    } else if (entry.visible) {
      entry.mk.hide?.()
      entry.visible = false
    }
  }
  for (const entry of parkLabelMap.values()) {
    const shouldShow = allowBase && (entry.urbanOnly ? zoomVal >= 13.6 : zoomVal >= 11.8)
    if (shouldShow) {
      const html = `<span class="amap-park-lbl ${dark ? 'dark' : ''}">${escapeHtml(entry.name)}</span>`
      if (entry.lastHtml !== html) {
        entry.mk.setContent(html)
        entry.lastHtml = html
      }
      if (!entry.visible) {
        entry.mk.show?.()
        entry.visible = true
      }
    } else if (entry.visible) {
      entry.mk.hide?.()
      entry.visible = false
    }
  }
}

function cancelCameraAnim() {
  if (cameraAnimRaf) {
    window.cancelAnimationFrame(cameraAnimRaf)
    cameraAnimRaf = 0
    buildingGl?.setInteracting(false)
    if (!disposing && map) {
      const nextTilt = Number(map.getPitch?.() ?? cameraTilt.value)
      const nextBearing = normalizeBearing(Number(map.getRotation?.() ?? cameraBearing.value))
      cameraTilt.value = nextTilt
      cameraBearing.value = nextBearing
      currentZoom.value = Number(map.getZoom?.() ?? currentZoom.value)
      const c = readMapCenterPoint()
      if (c) telemetryCenter.value = c
    }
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

  // 首次定位、无实时中心（单测 mock）或开启减少动态效果时走同步直达；其余所有切换走丝滑四次缓动飞行
  if (!smooth || !hasPositionedOnce || reduced || !fromCenter || !toCenter || typeof window.requestAnimationFrame !== 'function') {
    programmaticMove = true
    try {
      applyMapCameraPose(map, zoom, center, pose)
    } finally {
      programmaticMove = false
    }
    cameraBearing.value = normalizeBearing(pose.bearing); cameraTilt.value = pose.tilt
    currentZoom.value = zoom
    if (toCenter) telemetryCenter.value = [toCenter[0], toCenter[1]]
    hasPositionedOnce = true
    updateRiverLabelVisibility(zoom)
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
  // 飞行期间由 60fps 相机驱动渲染，暂停冗余 30fps 轮询定时器，避免双倍重绘同时保持水系与边界持续流动
  buildingGl?.setInteracting(true)
  const step = (now: number) => {
    if (!usableViewport() || !map) { cameraAnimRaf = 0; buildingGl?.setInteracting(false); return }
    const raw = Math.min(1, (now - start) / duration)
    // 四次平滑缓入缓出（仿长河丝滑航拍弧线：柔和起飞 + 沉稳落位，零弹跳）
    const t = raw < 0.5 ? 8 * raw * raw * raw * raw : 1 - Math.pow(-2 * raw + 2, 4) / 2
    const curLng = fromCenter[0] + (toCenter[0] - fromCenter[0]) * t
    const curLat = fromCenter[1] + (toCenter[1] - fromCenter[1]) * t
    const curZ = fromZoom + (zoom - fromZoom) * t
    const curP = fromPitch + (pose.tilt - fromPitch) * t
    const curB = normalizeBearing(fromBearing + deltaBearing * t)
    programmaticMove = true
    try {
      applyMapCameraPose(map, curZ, [curLng, curLat], { bearing: curB, tilt: curP })
    } finally {
      programmaticMove = false
    }
    paintCameraHudDirect(curLng, curLat, curP, curZ, curB)
    if (raw < 1) {
      cameraAnimRaf = window.requestAnimationFrame(step)
    } else {
      cameraAnimRaf = 0
      hasPositionedOnce = true
      buildingGl?.setInteracting(false)
      cameraBearing.value = toBearing
      cameraTilt.value = pose.tilt
      currentZoom.value = zoom
      telemetryCenter.value = [toCenter[0], toCenter[1]]
      updateRiverLabelVisibility(zoom)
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
    // 先在静默状态下测算 3D 倾角投影落点，再从当前视角丝滑飞转过去，零闪跳且不触发交互停顿
    let exactZoom = zoom
    let exactCenter: any = center
    programmaticMove = true
    try {
      applyMapCameraPose(map, zoom, center, pose)
      fitProjectedMap(map, points, viewport, maxZoom)
      exactZoom = Number(map.getZoom())
      exactCenter = readMapCenterPoint() || center
      applyMapCameraPose(map, fromZoom, fromCenter, { bearing: fromBearing, tilt: fromPitch })
    } finally {
      programmaticMove = false
    }
    moveCamera(exactZoom, exactCenter, pose, true, 880)
    return
  }
  moveCamera(zoom, center, pose, smooth && hasPositionedOnce, 880)
  if (!smooth || !hasPositionedOnce) {
    if (map.lngLatToContainer && map.panBy && map.setZoom) {
      programmaticMove = true
      try {
        fitProjectedMap(map, points, viewport, maxZoom)
      } finally {
        programmaticMove = false
      }
      currentZoom.value = Number(map.getZoom())
      updateRiverLabelVisibility(currentZoom.value)
    }
  }
}

function fitHq(smooth = true) {
  if (!map) return
  viewIntent = 'scope'
  orbiting.value = false
  const targetTilt = props.mode === 'amap-road' ? 0 : 54
  // 聚焦夏津县纪委监委（银城街道花园街49号），直达高德 1:1 真实三维矢量楼宇清晰出图缩放级（z17.1）
  moveCamera(17.1, XIAJIN_HQ_LNGLAT, { bearing: -10, tilt: targetTilt }, smooth, 900)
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
  fitGeography(countyOutlineLngLat, 13, { bearing: 0, tilt: Math.min(targetTilt,28) }, smooth)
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
  // Frame the administrative boundary at solid macro building scale (<= 14.2) rather than ghosted fade range.
  fitGeography(cell.path.length ? cell.path : [cell.center], 14.2, undefined, true)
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
  const targetZoom = item.locationTarget?.kind === 'building' ? 17.4 : item.locationAccuracy === 'verified' ? 17.2 : 15.2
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

function usableViewport() {
  const el = mapEl.value
  return !disposing && !deactivated && el?.isConnected && el.clientWidth > 1 && el.clientHeight > 1
}
function syncScopeCamera(force = false, smooth = true) {
  if (!usableViewport()) return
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
function panMap(x: number, y: number) {
  if (!map) return
  startManualCamera()
  const center = readMapCenterPoint()
  if (center && typeof map.setCenter === 'function') {
    const z = Number(map.getZoom?.() ?? currentZoom.value ?? 15)
    const bearingDeg = Number(map.getRotation?.() ?? cameraBearing.value ?? 0)
    const rotRad = (bearingDeg * Math.PI) / 180
    const cosLat = Math.cos((center[1] * Math.PI) / 180)
    const mPerPx = (156543.03392 * cosLat) / Math.pow(2, z)
    // Screen-space step: x>0 right, y<0 up (forward on screen)
    const sx = x * 0.65
    const sy = -y * 0.65
    const cosR = Math.cos(rotRad)
    const sinR = Math.sin(rotRad)
    const eastM = (sx * cosR + sy * sinR) * mPerPx
    const northM = (-sx * sinR + sy * cosR) * mPerPx
    const nextPt: MapPoint = [
      center[0] + eastM / (111320 * cosLat),
      center[1] + northM / 111320,
    ]
    map.setCenter(nextPt, true)
    telemetryCenter.value = nextPt
    paintCameraHudDirect(nextPt[0], nextPt[1], Number(map.getPitch?.() ?? cameraTilt.value), z, bearingDeg)
    return
  }
  map.panBy?.(-x * 0.65, -y * 0.65)
}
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
  const show3dBuildings = layers.value.buildings && props.mode !== 'amap-road' && props.mode !== 'amap-sat'
  syncMapFeatures(currentZoom.value)
  clearList(placeNameMarkers)
  if (layers.value.placeNames) for (const place of placeLabels.value) {
    if (riskGroups.value.some(g => g.key === place.village) || focusedRisk.value?.village === place.village) continue
    const marker = new AMapRef.Marker({ position: place.lngLat, content: `<button class="amap-place-label" aria-label="定位${escapeHtml(place.village)}村庄位置">${escapeHtml(place.village)}<small>村级定位</small></button>`, anchor: 'bottom-center', zIndex: 120 })
    marker.on('click', () => { if (!ignoreMouseClick()) emit('select-village', place.village) })
    placeNameMarkers.push(marker)
  }
  if (placeNameMarkers.length) map.add(placeNameMarkers)

  // 0a. 同步高德原生 3D 矢量建筑层（仅覆盖主城区 1:1 WebGL 分层建模区 REAL_BLD_BOUNDS 之外的外围乡镇，杜绝主城区重叠 Z-fighting）
  if (amapBuildingsLayer) {
    if (show3dBuildings) amapBuildingsLayer.show?.()
    else amapBuildingsLayer.hide?.()
    if (amapBuildingsDark !== dark) {
      amapBuildingsDark = dark
      const c1 = dark ? 'ff38587A' : 'ffDCEAF4'
      const c2 = dark ? 'ff1C324C' : 'ff9CB6CC'
      const { minLng, maxLng, minLat, maxLat } = REAL_BLD_BOUNDS
      const areas: any[] = [
        // 北侧外围乡镇
        { rejectTexture: true, color1: c1, color2: c2, path: [[115.70, maxLat], [116.32, maxLat], [116.32, 37.20], [115.70, 37.20]] },
        // 南侧外围乡镇
        { rejectTexture: true, color1: c1, color2: c2, path: [[115.70, 36.84], [116.32, 36.84], [116.32, minLat], [115.70, minLat]] },
        // 西侧外围乡镇
        { rejectTexture: true, color1: c1, color2: c2, path: [[115.70, minLat], [minLng, minLat], [minLng, maxLat], [115.70, maxLat]] },
        // 东侧外围乡镇
        { rejectTexture: true, color1: c1, color2: c2, path: [[maxLng, minLat], [116.32, minLat], [116.32, maxLat], [maxLng, maxLat]] },
      ]
      amapBuildingsLayer.setStyle?.({ hideWithoutStyle: true, areas })
    }
  }

  // 0b. 宏观 WebGL 建筑轮廓（卫星与2D模式隐藏，近景 14.2→15.2 深度预通平滑淡出） + 全域真实活水水系/湖泊/桥梁/树阵 + 县界光圈
  const highIds = new Set(geoCells.value.filter(c => c.info.level === 'high').map(c => c.id))
  buildingGl?.sync(dark, weatherFog.value, props.selected || '', highIds, layers.value.buildings, show3dBuildings)
  buildingGl?.setFocusedBuilding(focusedRisk.value?.locationTarget?.modelBuilding || null)
  syncWebglFx()

  // 聚光灯反向蒙版：全县全景托出夏津县域版图，下钻镇街后自动收束为选中镇街独立聚光灯舞台
  const selectedPoly = props.selected ? townPolygonsLngLat[props.selected] : undefined
  const activeHole = selectedPoly && selectedPoly.length >= 3 ? selectedPoly : countyOutlineLngLat
  const backdropKey = selectedPoly && selectedPoly.length >= 3 ? `town:${props.selected}` : 'county'
  const backdropStyle = {
    fillColor: dark ? '#070C18' : '#F2ECE3',
    fillOpacity: props.selected
      ? (focusedRisk.value ? (dark ? 0.36 : 0.32) : (dark ? 0.56 : 0.48))
      : (dark ? 0.72 : 0.68),
    strokeOpacity: 0,
  }
  if (countyBackdrop) {
    if (lastBackdropKey !== backdropKey) {
      countyBackdrop.setPath?.([OUTER_MASK_RING, activeHole])
      lastBackdropKey = backdropKey
    }
    countyBackdrop.setOptions(backdropStyle)
  } else {
    countyBackdrop = new AMapRef.Polygon({ path: [OUTER_MASK_RING, activeHole], ...backdropStyle, zIndex: 9, bubble: true })
    lastBackdropKey = backdropKey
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

  // 2. 14 镇街真实行政边界交互多边形 + 省级经开区轮廓（持久化复用实例，杜绝到达后整批销毁重建闪顿）
  const newPolys: any[] = []
  for (const c of geoCells.value) {
    if (!c.path.length) continue
    const isEdz = c.kind === '开发区'
    const style = isEdz
      ? { fill: dark ? '#10B981' : '#0F766E', opacity: 0.08, stroke: dark ? '#34D399' : '#0F766E' }
      : levelColor(c.info.level, dark)
    const isSel = props.selected === c.id
    const baseOpts = {
      fillColor: style.fill,
      fillOpacity: isSel
        ? (focusedRisk.value ? 0.015 : 0.04)
        : isEdz
          ? (layers.value.borders ? 0.025 : 0.004)
          : layers.value.heat
            ? style.opacity
            : 0.004,
      strokeColor: isSel ? (isEdz ? (dark ? '#6EE7B7' : '#0F766E') : (dark ? '#E8C984' : '#B8282E')) : style.stroke,
      strokeWeight: isSel ? 2.1 : (isEdz ? 1.35 : 1.3),
      strokeOpacity: isSel ? 0.92 : (isEdz && layers.value.borders ? 0.72 : 0),
      strokeStyle: isSel && !isEdz ? 'solid' : 'dashed',
      zIndex: isSel ? 34 : isEdz ? 32 : 20,
    }
    const styleKey = `${baseOpts.fillColor}|${baseOpts.fillOpacity}|${baseOpts.strokeColor}|${baseOpts.strokeWeight}|${baseOpts.strokeOpacity}|${baseOpts.strokeStyle}|${baseOpts.zIndex}`
    const existing = heatPolygonMap.get(c.id)
    if (existing) {
      existing.baseOpts = baseOpts
      if (existing.styleKey !== styleKey) {
        existing.poly.setOptions(baseOpts)
        existing.styleKey = styleKey
      }
    } else {
      const poly = new AMapRef.Polygon({
        path: c.path,
        ...baseOpts,
        strokeDasharray: isEdz ? [4, 3] : [5, 4],
        cursor: 'pointer',
      })
      const entry = { poly, baseOpts, styleKey }
      poly.on('mouseover', () => {
        if (mouseDragging.value || mapInteracting.value || currentZoom.value >= 14.8) return
        hoverId.value = c.id
        updateHoverScreenPos(c.center)
        const selNow = props.selected === c.id
        poly.setOptions({
          fillOpacity: selNow ? 0.05 : 0.045,
          strokeOpacity: selNow ? 0.95 : 0.78,
          strokeWeight: selNow ? 2.1 : 1.6,
        })
      })
      poly.on('mouseout', () => {
        if (hoverId.value === c.id) hoverId.value = ''
        if (mouseDragging.value || mapInteracting.value) return
        poly.setOptions({
          fillOpacity: entry.baseOpts.fillOpacity,
          strokeOpacity: entry.baseOpts.strokeOpacity,
          strokeWeight: entry.baseOpts.strokeWeight,
        })
      })
      poly.on('click', () => {
        if (ignoreMouseClick()) return
        if (currentZoom.value >= 15.2) return
        emit('select', c.id)
      })
      heatPolygonMap.set(c.id, entry)
      newPolys.push(poly)
    }
  }
  if (newPolys.length) map.add(newPolys)

  // 3. 10 镇 2 乡 2 街道 + 1 省级经济开发区无框轻注记（持久化复用，只做内容/显隐增量更新）
  if (focusRing) { map.remove(focusRing); focusRing = null }
  const showTownPins = layers.value.pins && !props.selectedVillage && !props.focusedRiskId
  const newMarkers: any[] = []
  for (const c of geoCells.value) {
    const existing = townMarkerMap.get(c.id)
    if (!showTownPins || (props.selected && props.selected !== c.id)) {
      if (existing?.visible) {
        existing.mk.hide?.()
        existing.visible = false
      }
      continue
    }
    const isSel = props.selected === c.id
    const lv = c.info.level || 'none'
    const kindCls = c.kind === '开发区' ? 'is-edz' : c.kind === '街道' ? 'is-sub' : ''
    const dotClr = c.kind === '开发区' ? (dark ? '#34D399' : '#0F766E') : pinDot(c.info.level)
    const label = c.kind==='开发区' && !isSel ? '经开区' : c.name
    const badge = c.info.count > 0 ? `<sup class="ap-cnt ${lv}">${c.info.count}</sup>` : ''
    const content = `<div data-town="${c.id}" data-kind="${c.kind}" class="amap-town-pin ${kindCls} ${isSel ? 'sel' : ''} ${dark ? 'dark' : ''} lv-${lv}"><span class="ap-pt" style="--pt:${dotClr}"><i class="ap-dot"></i></span><span class="ap-nm">${label}</span>${badge}</div>`
    const zIndex = isSel ? 130 : c.kind === '开发区' ? 105 : 90
    if (existing) {
      if (existing.lastZ !== zIndex) existing.mk.setPosition(isSel ? c.center : c.pinPos)
      if (existing.lastHtml !== content) {
        existing.mk.setContent(content)
        existing.lastHtml = content
      }
      if (existing.lastZ !== zIndex) {
        existing.mk.setzIndex?.(zIndex)
        existing.lastZ = zIndex
      }
      if (!existing.visible) {
        existing.mk.show?.()
        existing.visible = true
      }
    } else {
      const mk = new AMapRef.Marker({
        position: isSel ? c.center : c.pinPos,
        content,
        anchor: 'center',
        offset: new AMapRef.Pixel(0, 0),
        zIndex,
        cursor: 'pointer',
      })
      mk.on('mouseover', () => { if (mouseDragging.value || mapInteracting.value) return; hoverId.value = c.id; updateHoverScreenPos(c.pinPos) })
      mk.on('mouseout', () => { if (hoverId.value === c.id) hoverId.value = '' })
      mk.on('click', () => { if (!ignoreMouseClick()) emit('select', c.id) })
      townMarkerMap.set(c.id, { mk, lastHtml: content, lastZ: zIndex, visible: true })
      newMarkers.push(mk)
    }
  }
  if (newMarkers.length) map.add(newMarkers)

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

  // 6b. 水系与生态公园雅致测绘微标（按真实弧长中点落位，持久化复用 + 随缩放分层显隐）
  if (!riverLabelMap.size) {
    const newRiverMarkers: any[] = []
    for (const ww of waterwaysLngLat) {
      const mid = polylineArcMidpoint(ww.points)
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
      riverLabelMap.set(ww.id, { mk, isUrban: Boolean(ww.urban), lastHtml: html, visible: true })
      newRiverMarkers.push(mk)
    }
    if (newRiverMarkers.length) map.add(newRiverMarkers)
  }
  if (!parkLabelMap.size) {
    const newParkMarkers: any[] = []
    for (const lz of xiajinDynamicLandscapes) {
      if (!lz.showLabel) continue
      const html = `<span class="amap-park-lbl ${dark ? 'dark' : ''}">${escapeHtml(lz.name)}</span>`
      const mk = new AMapRef.Marker({
        position: lz.center,
        content: html,
        anchor: 'center',
        zIndex: 71,
        bubble: true,
      })
      parkLabelMap.set(lz.id, { mk, urbanOnly: Boolean(lz.urbanOnly), name: lz.name, lastHtml: html, visible: true })
      newParkMarkers.push(mk)
    }
    if (newParkMarkers.length) map.add(newParkMarkers)
  }
  updateRiverLabelVisibility()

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
      offset: new AMapRef.Pixel(0, -4),
      zIndex: 145,
      cursor: 'pointer',
    })
    hqMarker.on('click', () => {
      if (ignoreMouseClick()) return
      switchScope('hq')
    })
    map.add(hqMarker)
  }
  if(showAddr) hqMarker.show()
  else hqMarker.hide()
}

async function initMap() {
  const AMap = await loadAmap()
  if (disposing) return
  if (!AMap || !mapEl.value) {
    emit('fallback')
    return
  }
  AMapRef = AMap
  try {
    satLayer = new AMap.TileLayer.Satellite({ visible: props.mode === 'amap-sat', zIndex: 2 })
    roadNetLayer = new AMap.TileLayer.RoadNet({ visible: props.mode === 'amap-sat', zIndex: 3 })
    amapBuildingsLayer = typeof AMap.Buildings === 'function'
      ? new AMap.Buildings({ zooms: [14, 20], zIndex: 24, heightFactor: 1.20 })
      : null
    amapBuildingsDark = null

    // 直接请求首页视角的瓦片，避免先请求全县视角再瞬间放大。
    const startAtHq = props.cameraScope === 'hq' && !props.selected && !props.selectedVillage && !props.focusedRiskId
    const initZoom = startAtHq ? 17.1 : calcDefaultZoom()
    currentZoom.value = initZoom
    const initCenter: MapPoint = startAtHq ? [...XIAJIN_HQ_LNGLAT] : props.fullbleed ? [116.012, 37.002] : [116.012, 36.996]
    const initPitch = startAtHq ? (props.mode === 'amap-road' ? 0 : 54) : cameraTilt.value

    // 开启高德 1:1 真实 3D 矢量楼宇层（AMap.Buildings zIndex=24，关闭重复默认楼块防 Z-fighting）
    const baseLayers = [AMap.createDefaultLayer(), satLayer, roadNetLayer, ...(amapBuildingsLayer ? [amapBuildingsLayer] : [])]

    map = new AMap.Map(mapEl.value, {
      viewMode: '3D',
      center: initCenter,
      zoom: initZoom,
      pitch: initPitch,
      rotation: startAtHq ? -10 : cameraBearing.value,
      showBuildingBlock: !amapBuildingsLayer,
      buildingAnimation: false,
      mapStyle: resolveMapStyle(),
      features: ['bg', 'road', 'building'],
      showLabel: true,
      layers: baseLayers,
      resizeEnable: false,
      dragEnable: false, zoomEnable: true, rotateEnable: true, pitchEnable: true, keyboardEnable: false,
      jogEnable: true, animateEnable: true,
    })
    map.on('complete',revealMap)
    // 弱网或部分瓦片失败时，允许查看已绘制的图层。
    previewTimeout=window.setTimeout(revealMap,2600)
    lastFeaturesKey = 'bg,road,building'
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

    // 挂载双层原生 WebGL 数字孪生引擎（底层 zIndex=18 水系/宏观楼群 + 顶层 zIndex=30 桥梁/聚焦红楼/飞线，精准夹住 AMap.Buildings zIndex=24）
    buildingGl = createAmapBuildingLayer(AMap, map, isDark.value, weatherFog.value)
    if (buildingGl) {
      syncAnimation()
      map.add(buildingGl.layer)
      if (buildingGl.overlayLayer) map.add(buildingGl.overlayLayer)
    }

    for (const event of ['zoomstart', 'zoomchange', 'movestart']) map.on(event, () => {
      if (!disposing && !programmaticMove && !cameraAnimRaf && !orbitRaf) markInteracting()
    })
    for (const event of ['rotatechange', 'pitchchange', 'moveend']) {
      map.on(event, () => {
        if (disposing || !map || programmaticMove || cameraAnimRaf || orbitRaf) return
        const nextTilt = Number(map.getPitch() || 0)
        const nextBearing = normalizeBearing(Number(map.getRotation() || 0))
        if (Math.abs(nextTilt - cameraTilt.value) > 0.05) cameraTilt.value = nextTilt
        if (Math.abs(nextBearing - cameraBearing.value) > 0.05) cameraBearing.value = nextBearing
        const c = readMapCenterPoint()
        if (c) telemetryCenter.value = c
      })
    }
    map.on('zoomend', () => {
      if (disposing || !map || programmaticMove || cameraAnimRaf) return
      currentZoom.value = Number(map?.getZoom?.() || calcDefaultZoom())
      updateRiverLabelVisibility(currentZoom.value)
    })

    // 视口观察器注册时同步执行一次，syncScopeCamera 已包含图层绘制。
    // 瓦片 complete 事件可能重复触发，不再重建标记或打断用户视角。
    ready.value = true
    stopViewportObserver = observeMapViewport(mapEl.value.parentElement!, props.fullbleed, () => {
      if (!usableViewport()) return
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
  if (orbitRaf) {
    window.cancelAnimationFrame(orbitRaf)
    orbitRaf = 0
    buildingGl?.setInteracting(false)
    if (!disposing && map) {
      cameraBearing.value = normalizeBearing(Number(map.getRotation?.() ?? cameraBearing.value))
    }
  }
  if (!on || !map || typeof window.requestAnimationFrame !== 'function') return
  let rot = normalizeBearing(Number(map.getRotation?.() ?? cameraBearing.value))
  let lastTs = performance.now()
  // 环绕期间由 60fps 帧驱动旋转，直写罗盘 DOM，零 Vue 模板重渲染
  buildingGl?.setInteracting(true)
  const tickOrbit = (now: number) => {
    if (!orbiting.value || disposing || !map) {
      orbitRaf = 0
      buildingGl?.setInteracting(false)
      return
    }
    orbitRaf = window.requestAnimationFrame(tickOrbit)
    const dt = Math.min(0.1, Math.max(0, (now - lastTs) * 0.001))
    lastTs = now
    rot = normalizeBearing(rot + dt * 2.8)
    programmaticMove = true
    try {
      map.setRotation(rot, true)
    } finally {
      programmaticMove = false
    }
    if (compassNeedleRef.value) {
      compassNeedleRef.value.setAttribute('transform', `rotate(${(-rot).toFixed(1)} 22 22)`)
    }
  }
  orbitRaf = window.requestAnimationFrame(tickOrbit)
})

onMounted(() => {
  // 在入场水波之后、山水尚未淡出时预绘真实底图；动态特效仍等转场结束。
  if(sceneOpen.value){
    const start=()=>{
      clearTimeout(preRenderTimer)
      stop()
      if(!disposing) void initMap()
    }
    const stop=watch(sceneOpen,active=>{if(!active) start()})
    preRenderTimer=window.setTimeout(start,260)
  } else void initMap()
  if (props.showWeather) void loadWeather(weatherLocId.value, false)
  document.addEventListener('click', onDocClickHud)
})
onActivated(() => { deactivated = false; syncAnimation(); if (!usableViewport()) return; map?.resize?.(); if (viewIntent === 'scope') syncScopeCamera(true) })
onDeactivated(() => { deactivated = true; cancelCameraAnim(); orbiting.value = false; syncAnimation() })
onBeforeUnmount(() => {
  disposing = true
  clearTimeout(preRenderTimer)
  clearTimeout(previewTimeout)
  cancelAnimationFrame(paintFrame)
  map?.off('complete',revealMap)
  cancelCameraAnim()
  if (basemapTimer) clearTimeout(basemapTimer)
  document.removeEventListener('click', onDocClickHud)
  stopViewportObserver?.()
  unbindMouseCamera?.()
  if (interactTimer) clearTimeout(interactTimer)
  if (orbitRaf) { window.cancelAnimationFrame(orbitRaf); orbitRaf = 0 }
  if (buildingGl) { buildingGl.destroy(); buildingGl = null }
  if (map) { map.destroy(); map = null }
  amapBuildingsLayer = null
  amapBuildingsDark = null
  countyBackdrop = null
  countyHalo = null
  countyBorder = null
  heatPolygonMap.clear()
  townMarkerMap.clear()
  riverLabelMap.clear()
  parkLabelMap.clear()
  internalBordersBuilt = false
  internalBorderDark = null
  lastFeaturesKey = ''
  lastBackdropKey = ''
})
</script>

<template>
  <div class="amap-wrap" :class="{ 'is-dark': isDark, compact, fullbleed }">
    <div ref="mapEl" class="amap-canvas" :class="{ 'mouse-rotate': mouseRotate, 'mouse-dragging': mouseDragging, 'mode-fading': basemapSwitching }" @wheel.passive="startManualCamera(); markInteracting()" />
    <WeatherCanvas :weather="activeWeather" :enabled="!mapInteracting && !mouseDragging" :is-dark-base="isDark" />
    <div v-if="mode !== 'amap-road'" class="amap-horizon" :class="{ fullbleed }" aria-hidden="true" />

    <!-- 加载过渡提示 -->
    <Transition name="preview">
    <div v-if="!ready || !painted" class="amap-loading" role="status">
      <svg class="county-preview" viewBox="-30 -30 732 458" aria-hidden="true">
        <path :d="previewOutline" fill="currentColor" fill-opacity=".12" stroke="currentColor" stroke-width="2"/>
        <path :d="previewBorders" stroke="currentColor" fill="none"/>
      </svg>
      <LoaderCircle :size="18" class="spin" />
      <span>正在加载夏津县地图…</span>
    </div>
    </Transition>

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

    <!-- 原创设计①：夏津清风·四角纤巧鎏金指挥景框 -->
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
          <g ref="compassNeedleRef" :transform="`rotate(${(-cameraBearing).toFixed(1)} 22 22)`" class="dc-needle">
            <polygon points="22,11 24.8,22 22,20.5 19.2,22" class="dc-north" />
            <polygon points="22,33 24.8,22 22,23.5 19.2,22" class="dc-south" />
            <circle cx="22" cy="22" r="2.1" class="dc-pivot" />
          </g>
        </svg>
      </button>
      <div class="dt-telemetry num" aria-hidden="true">
        <span ref="telemetryCoordRef">{{ telemetryCenter[0].toFixed(4) }}°E · {{ telemetryCenter[1].toFixed(4) }}°N</span>
        <small ref="telemetryPoseRef">倾角 {{ Math.round(cameraTilt) }}° · {{ currentZoom.toFixed(1) }}x</small>
      </div>
    </div>

    <!-- 底部悬浮 HUD：左图例/图层 + 右镜头/底图模式切换 -->
    <Teleport defer :to="hudTarget || 'body'" :disabled="!hudTarget">
    <div v-if="legend" class="hud-bar map-hud" :class="{ 'is-compact-hud': compactHud, 'drawer-open': hudDrawerOpen, 'is-dark': isDark }">
      <div class="hud-legend">
        <div class="hl-head">
          <strong>风险分级</strong>
          <span class="hl-counts num">
            <em class="hl-full">红警镇街 {{ highCount }} · 橙警镇街 {{ midCount }}</em>
            <em class="hl-short"><i class="h" />红{{ highCount }} <i class="m" />橙{{ midCount }}</em>
          </span>
        </div>
        <div class="hl-ramp">
          <span title="镇街疑点数量达到 5 条及以上"><i class="h" />红 ≥5</span>
          <span><i class="m" />橙 3–4</span>
          <span><i class="l" />黄 1–2</span>
          <span><i class="n" />平稳</span>
        </div>
      </div>

      <div v-if="compactHud" class="hud-compact-bar">
        <button type="button" class="hc-pill" :class="{ on: hudDrawerOpen }" :aria-expanded="hudDrawerOpen" @click.stop="hudDrawerOpen = !hudDrawerOpen">
          <Layers :size="13" /><span>{{ modeLabel }} · 图层</span>
        </button>
        <div class="hc-mini-nav" role="group" aria-label="快捷镜头控制">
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
          <button type="button" :class="{ on: layers.rivers }" :aria-pressed="layers.rivers" @click="layers.rivers = !layers.rivers"><i class="d-riv" />水系公园</button>
          <button type="button" :class="{ on: layers.buildings }" :aria-pressed="layers.buildings" @click="layers.buildings = !layers.buildings"><i class="d-bld" />建筑绿植</button>
          <button type="button" :class="{ on: layers.borders }" :aria-pressed="layers.borders" @click="layers.borders = !layers.borders"><i class="d-bdr" />浮雕界线</button>
          <button type="button" :class="{ on: layers.riskPoints }" :aria-pressed="layers.riskPoints" @click="layers.riskPoints = !layers.riskPoints"><i class="d-pt" />疑点标位</button>
          <button type="button" :class="{ on: layers.placeNames }" :aria-pressed="layers.placeNames" title="显示高德小区、村庄地名与真实村庄定位标签" @click="layers.placeNames = !layers.placeNames">地名标注</button>
          <button type="button" :class="{ on: layers.arcs }" :aria-pressed="layers.arcs" @click="layers.arcs = !layers.arcs"><i class="d-arc" />督办细弧</button>
          <button type="button" :class="{ on: layers.radar }" :aria-pressed="layers.radar" @click="layers.radar = !layers.radar"><i class="d-rad" />预警波纹</button>
          <button type="button" :class="{ on: layers.heat }" :aria-pressed="layers.heat" @click="layers.heat = !layers.heat"><i class="d-heat" />轻度分区</button>
        </div>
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
.amap-horizon{position:absolute;left:0;right:0;top:0;height:68px;pointer-events:none;z-index:2;background:linear-gradient(180deg,var(--ck-stage-bg,#EFEAE2) 0%,rgba(239,234,226,.58) 54%,transparent 100%);opacity:.86}
.amap-horizon.fullbleed{height:calc(var(--ck-map-top,156px) + 58px);background:linear-gradient(180deg,var(--ck-stage-bg,#EFEAE2) 0%,var(--ck-stage-bg,#EFEAE2) 34%,rgba(239,234,226,.62) 68%,transparent 100%);opacity:.92}
.amap-wrap.is-dark .amap-horizon{background:linear-gradient(180deg,#0A101C 0%,rgba(10,16,28,.62) 56%,transparent 100%);opacity:.88}
.amap-wrap.is-dark .amap-horizon.fullbleed{background:linear-gradient(180deg,#0A101C 0%,#0A101C 34%,rgba(10,16,28,.64) 68%,transparent 100%);opacity:.94}

@media(prefers-reduced-motion:no-preference){
  .preview-leave-active{transition:opacity .58s cubic-bezier(.32,0,.24,1);pointer-events:none}
  .preview-leave-to{opacity:0}
}
.county-preview{position:absolute;width:52%;height:70%;color:#53a799;opacity:.5;pointer-events:none;z-index:-1}
.amap-loading{position:absolute;inset:0;z-index:8;display:flex;align-items:center;justify-content:center;gap:8px;background:radial-gradient(ellipse at center,#f9fcf9,#e0efea);color:var(--text-2);font-size:13px;font-weight:500;}
.amap-wrap.is-dark .amap-loading{background:rgba(10,16,28,.82);color:#DDE6F3}
.spin{animation:spin 1s linear infinite}

/* 三级穿透面包屑（全幅模式固定在地图左上角与视角切换槽位，绝不与右上罗盘叠字） */
.amap-crumb{position:absolute;left:50%;top:12px;transform:translateX(-50%);z-index:16;display:inline-flex;align-items:center;gap:4px;padding:4px 11px;border-radius:999px;background:var(--map-hud-bg);border:1px solid var(--map-hud-border);color:var(--map-hud-ink);font-size:11.5px;font-weight:600;box-shadow:0 4px 14px rgba(0,0,0,.12);white-space:nowrap}
.amap-crumb.fullbleed{left:var(--ck-map-left,20px);top:var(--ck-map-top,156px);transform:none;max-width:calc(100% - var(--ck-map-left,20px) - var(--ck-map-right,20px) - 66px);overflow:hidden;text-overflow:ellipsis}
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
.hl-ramp .h{background:#c32939}.hl-ramp .m{background:#e87c23}.hl-ramp .l{background:#E5BD54}.hl-ramp .n{background:#17805a}
.hl-layers{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:3px;padding-top:4px;border-top:1px solid var(--line)}
.amap-wrap.is-dark .hl-layers{border-color:rgba(255,255,255,.12)}
.hl-layers button{display:inline-flex;align-items:center;justify-content:center;gap:3px;height:20px;padding:0 5px;border-radius:4px;font-size:10px;color:var(--text-3);background:var(--surface-2);border:1px solid transparent;transition:all 160ms;white-space:nowrap}
.hl-layers button.on{color:var(--text);background:var(--surface);border-color:var(--line-2);font-weight:600}
.amap-wrap.is-dark .hl-layers button{background:rgba(255,255,255,.06);color:#94A3B8}
.amap-wrap.is-dark .hl-layers button.on{background:rgba(242,207,141,.18);border-color:rgba(242,207,141,.45);color:#F8FAFC}
.hl-layers i{width:6px;height:6px;border-radius:50%}
.d-bld{background:#0F766E}.d-bdr{background:#9E2429}.d-heat{background:#EF4444}.d-arc{background:#D97706}.d-rad{background:#F97316}.d-pt{background:#E11D48}.d-riv{background:#0EA5E9}
:deep(.amap-river-lbl){display:inline-block;font-family:var(--font);font-style:normal;font-size:11.5px;font-weight:600;letter-spacing:.06em;line-height:1.25;color:#1D6782;opacity:.92;pointer-events:none;white-space:nowrap;-webkit-font-smoothing:antialiased;text-shadow:0 0 3px rgba(255,253,249,.98),1px 0 2px rgba(255,253,249,.95),-1px 0 2px rgba(255,253,249,.95),0 1px 2px rgba(255,253,249,.95),0 -1px 2px rgba(255,253,249,.95)}
:deep(.amap-river-lbl.dark){color:#7DD3FC;opacity:.90;text-shadow:0 0 3px rgba(6,12,24,.96),0 1px 3px rgba(0,0,0,.95)}
:deep(.amap-park-lbl){display:inline-block;font-family:var(--font);font-style:normal;font-size:11.5px;font-weight:600;letter-spacing:.04em;line-height:1.25;color:#246A3E;opacity:.92;pointer-events:none;white-space:nowrap;-webkit-font-smoothing:antialiased;text-shadow:0 0 3px rgba(255,253,249,.98),1px 0 2px rgba(255,253,249,.95),-1px 0 2px rgba(255,253,249,.95),0 1px 2px rgba(255,253,249,.95),0 -1px 2px rgba(255,253,249,.95)}
:deep(.amap-park-lbl.dark){color:#6EE7B7;opacity:.90;text-shadow:0 0 3px rgba(6,12,24,.96),0 1px 3px rgba(0,0,0,.95)}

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
@media(max-width:1280px){.dt-telemetry{display:none}}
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
.amap-wrap.is-dark :deep(.amap-logo){background:rgba(16,24,40,.66);border:1px solid rgba(242,207,141,.18);padding:2px 6px;border-radius:5px;box-shadow:0 2px 8px rgba(0,0,0,.38);backdrop-filter:blur(4px)}
.amap-wrap.is-dark :deep(.amap-logo img){opacity:.92;filter:brightness(1.32) contrast(1.06)}
.amap-wrap.is-dark :deep(.amap-copyright){color:rgba(226,236,248,.86)!important;text-shadow:0 1px 3px rgba(0,0,0,.85)}
:deep(.amap-town-pin:not(.dark):not(.sel)){
  color:#095c51;background:#e1f7f2f2;border-color:#75b9a9;box-shadow:0 1px 4px #143a3633;
  padding:2px 5px;line-height:15px;border-radius:6px;font-size:12px
}
:deep(.amap-town-pin.is-sub:not(.dark):not(.sel)){background:#e4f1ff;color:#204e88;border-color:#81abd4}
:deep(.amap-town-pin.is-edz:not(.dark):not(.sel)){background:#fff1d3;border-color:#dfb866}
:deep(.amap-town-pin.is-edz:not(.dark):not(.sel) .ap-nm){color:#854e10}
:deep(.amap-town-pin[data-kind="乡"]:not(.dark):not(.sel)){background:#edf6dd;color:#395d20;border-color:#a6bf83}
:deep(.amap-town-pin.sel){background:#09675e;border-color:white}
:deep(.amap-town-pin[data-town="baita"]:not(.sel)){translate:-10px 4px}
:deep(.amap-town-pin[data-town="chengdong"]:not(.sel)){translate:4px -5px}
:deep(.amap-town-pin[data-town="qingyuan"]:not(.sel)){translate:-11px -4px}
:deep(.amap-town-pin[data-town="xinqiao"]:not(.sel)){translate:10px 4px}
@container (max-width:1080px){
  :deep(.amap-town-pin:not(.sel) .ap-cnt){display:none}
  :deep(.amap-town-pin:not(.dark):not(.sel)){font-size:11px;padding:1px 3px;gap:2px}
}
</style>
