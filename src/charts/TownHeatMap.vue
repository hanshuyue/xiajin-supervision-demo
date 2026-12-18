<script setup lang="ts">
import './map-hud.css'
import { computed, onBeforeUnmount, onMounted, onDeactivated, ref, watch } from 'vue'
import { Compass, Radio, Layers, RotateCcw, Plus, Minus, RefreshCw } from 'lucide-vue-next'
import AmapXiajin, { type AmapLayerMode } from './AmapXiajin.vue'
import WeatherCanvas from './WeatherCanvas.vue'
import SolarWeatherHud from './SolarWeatherHud.vue'
import RiskPointDrawer from './RiskPointDrawer.vue'
import MapCameraControls from './MapCameraControls.vue'
import MapPanControls from './MapPanControls.vue'
import { useMapKeyboard } from './useMapKeyboard'
import { groupTownIssues } from './map-issues'
import { riskLocation } from '@/mock/risk-location'
import { businessPlaceLabels } from '@/mock/risk-geo'
import { geographicBounds, observeMapViewport, type MapViewport } from './map-viewport'
import { DEFAULT_MAP_TILT } from './map-camera-pose'
import type { RiskItem } from '@/stores/risk'
import {
  buildFallbackForecast, fetchXiajinWeather,
  type WeatherKind, type WeatherSimMode, type XiajinWeatherForecast,
} from '@/services/weather'
import { isAmapConfigured } from '@/app/amap'
import { towns, divisionLabel } from '@/mock/geo'
import {
  countyOutline, townPolygonsSvg, internalBordersSvg, townLayout, townLabelOffsetLngLat, lngLatToSvg, hqPoint, waterways, trunkRoads, sandtableBlocks,
  MAP_W, MAP_H,
} from '@/mock/xiajin-map'
import { getXiajinScene } from '@/mock/xiajin-buildings'
import { xiajinDynamicLandscapes, parkBridges, parkPavilions, buildParkTreeGroves } from '@/mock/xiajin-landscapes'
import type { RiskLevel } from '@/types'

/**
 * 夏津县域多态地图容器（真实高德地图 JS API 2.0 免费版 + 本地离线三维/政务沙盘双引擎）
 * - 已配置高德 Key 且联网时，默认渲染真实高德夏津县地图（支持三维实景、卫星影像、电子路网、暗夜态势，零收费接口）；
 * - 随时支持一键切换至「离线沙盘」（三维沙盘 / 政务沙盘 / 暗夜态势），断网或未配 Key 时静默自动回退，永不白屏。
 */
export type MapViewMode = '3d' | 'gov' | 'night'

export interface TownMetaInfo {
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
  legend?: boolean
  initialMode?: MapViewMode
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
  minHeight?: number
  dispatchTowns?: string[]
  townMeta?: Record<string, TownMetaInfo>
}>(), {
  items: () => [],
  showDetail: true,
  legend: true,
  initialMode: '3d',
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
})

const emit = defineEmits<{
  select: [townId: string]
  'focus-risk': [riskId: string]
  'select-village': [village: string]
  'update:mode': [mode: MapViewMode]
  'update:cameraScope': [scope: 'hq' | 'county']
}>()

// 双引擎状态：有高德 Key 且未失败时默认启用真实高德地图
const amapFailed = ref(false)
const engine = ref<'amap' | 'offline'>(isAmapConfigured ? 'amap' : 'offline')
const amapMode = ref<AmapLayerMode>(props.forceDark || props.initialMode === 'night' ? 'amap-night' : props.initialMode === 'gov' ? 'amap-road' : 'amap-3d')

watch(() => props.forceDark, d => {
  if (d) amapMode.value = 'amap-night'
  else if (amapMode.value === 'amap-night') amapMode.value = 'amap-3d'
})

function onAmapModeChange(m: AmapLayerMode | 'offline') {
  if (m === 'offline') {
    engine.value = 'offline'
    return
  }
  amapMode.value = m
  emit('update:mode', m === 'amap-night' ? 'night' : m === 'amap-road' ? 'gov' : '3d')
}

function onAmapFallback() {
  amapFailed.value = true
  engine.value = 'offline'
}

// ── 本地离线沙盘引擎状态 ─────────────────────────────────────────────
const uid = `xm-${Math.random().toString(36).slice(2, 7)}`
const viewMode = ref<MapViewMode>(props.initialMode)
watch(() => props.initialMode, v => { viewMode.value = v })
watch(viewMode, v => emit('update:mode', v))

const isDark = computed(() => props.forceDark || viewMode.value === 'night')
const is3D = computed(() => viewMode.value === '3d' || viewMode.value === 'night')

const weatherLocId = ref<string>(props.selected || 'county')
const forecast = ref<XiajinWeatherForecast | null>(buildFallbackForecast(weatherLocId.value))
const loadingWeather = ref(false)
const weatherSim = ref<WeatherSimMode>('auto')

const activeWeather = computed<WeatherKind>(() =>
  weatherSim.value === 'auto' ? (forecast.value?.current.kind || 'clear') : weatherSim.value,
)

async function loadOfflineWeather(locId = weatherLocId.value, force = false) {
  loadingWeather.value = true
  try {
    forecast.value = await fetchXiajinWeather(locId, force)
  } finally {
    loadingWeather.value = false
  }
}

const orbiting = ref(false)
const mouseRotate = ref(false)
const rotX = ref(DEFAULT_MAP_TILT), rotZ = ref(0), zoom = ref(1), panX = ref(0), panY = ref(0)
const offlineRoot = ref<HTMLDivElement | null>(null)
const offlineViewport = ref<MapViewport>({ left: 16, top: 16, right: 464, bottom: 334, width: 448, height: 318, mapWidth: 480, mapHeight: 350 })
let stopOfflineViewport: (() => void) | undefined
watch(offlineRoot, element => {
  stopOfflineViewport?.()
  if (element) stopOfflineViewport = observeMapViewport(element, props.fullbleed, viewport => { offlineViewport.value = viewport })
}, { flush: 'post' })

const layers = ref({ arcs: props.autoArcs, radar: props.autoRadar, infra: true, blocks: true, placeNames: true })
const hudDrawerOpen = ref(false)
const offlineModeLabel = computed(() => ({ '3d': '三维沙盘', gov: '政务沙盘', night: '暗夜态势' })[viewMode.value] || '三维沙盘')
watch(() => props.autoArcs, on => { layers.value.arcs = Boolean(on) })
watch(() => props.autoRadar, on => { layers.value.radar = Boolean(on) })
function onDocClickOfflineHud(e: MouseEvent) {
  if (!hudDrawerOpen.value) return
  if (!(e.target as HTMLElement)?.closest?.('.hud-bar.is-compact-hud')) hudDrawerOpen.value = false
}
function stepZoom(delta: number) { orbiting.value = false; zoom.value = Math.max(.65, Math.min(4, zoom.value + delta * .2)) }
function panMap(x: number, y: number) { orbiting.value = false; panX.value += x; panY.value += y }
useMapKeyboard(() => engine.value === 'offline' ? offlineRoot.value : null, panMap)


function setMode(m: MapViewMode) {
  viewMode.value = m
  orbiting.value = false
}

function resetView() {
  orbiting.value = false
  zoom.value = 1; panX.value = 0; panY.value = 0; rotX.value = DEFAULT_MAP_TILT; rotZ.value = 0
}

const dragging = ref(false)
const zooming = ref(false)
let zoomResetTimer: number | null = null
function markOfflineZoom() {
  zooming.value = true
  if (zoomResetTimer) clearTimeout(zoomResetTimer)
  zoomResetTimer = window.setTimeout(() => { zooming.value = false; zoomResetTimer = null }, 160)
}
let dragStart: { x: number; y: number; rx: number; rz: number; px: number; py: number; rotate: boolean; pointerId: number } | null = null
let suppressClick = false
const isMapControl = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest('button, input, select, textarea, a, .camera-area, .hud-ctrl, .hud-legend, .tip, .risk-drawer'))
function onPointerDown(e: PointerEvent) {
  if (![0, 1, 2].includes(e.button) || isMapControl(e.target)) return
  if (e.button === 1) e.preventDefault()
  suppressClick = false
  orbiting.value = false
  dragStart = { x: e.clientX, y: e.clientY, rx: rotX.value, rz: rotZ.value, px: panX.value, py: panY.value, rotate: e.button !== 1 && !e.shiftKey && (e.ctrlKey || (e.button === 0 ? mouseRotate.value : !mouseRotate.value)), pointerId: e.pointerId }
}
function onPointerMove(e: PointerEvent) {
  if (!dragStart || dragStart.pointerId !== e.pointerId) return
  const dx = e.clientX - dragStart.x
  const dy = e.clientY - dragStart.y
  if (!dragging.value && Math.hypot(dx, dy) < 4) return
  dragging.value = true
  suppressClick = true
  ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  if (dragStart.rotate) {
    rotZ.value = ((dragStart.rz + dx * 0.35 + 180) % 360 + 360) % 360 - 180
    rotX.value = Math.max(0, Math.min(60, dragStart.rx - dy * 0.2))
  } else {
    panX.value = dragStart.px + dx
    panY.value = dragStart.py + dy
  }
}
function onPointerUp(e: PointerEvent) {
  if (dragStart?.pointerId !== e.pointerId) return
  dragging.value = false
  dragStart = null
  const target = e.currentTarget as HTMLElement
  if (target.hasPointerCapture?.(e.pointerId)) target.releasePointerCapture(e.pointerId)
}
function onMapClick(e: MouseEvent) {
  if (!suppressClick || isMapControl(e.target)) return
  e.preventDefault()
  e.stopPropagation()
  suppressClick = false
}
function onWheel(e: WheelEvent) {
  if (isMapControl(e.target) || !e.deltaY) return
  e.preventDefault()
  orbiting.value = false
  markOfflineZoom()
  zoom.value = Math.max(.65, Math.min(4, zoom.value * (e.deltaY < 0 ? 1.12 : 1 / 1.12)))
}

let orbitTimer: number | null = null
watch(orbiting, on => {
  if (orbitTimer) { clearInterval(orbitTimer); orbitTimer = null }
  if (!on) return
  if (viewMode.value === 'gov') viewMode.value = '3d'
  let angle = 0
  orbitTimer = window.setInterval(() => {
    angle += 0.045
    rotZ.value = Math.sin(angle) * 14
    rotX.value = 28 + Math.cos(angle * 0.7) * 6
  }, 50)
})
watch(weatherLocId, id => { void loadOfflineWeather(id, false) })
watch(() => props.selected, id => {
  weatherLocId.value = id || 'county'
})
onMounted(() => {
  if (engine.value === 'offline' && props.showWeather) void loadOfflineWeather(weatherLocId.value, false)
  document.addEventListener('click', onDocClickOfflineHud)
})
watch(engine, e => {
  if (e === 'offline' && props.showWeather) void loadOfflineWeather(weatherLocId.value, false)
})
onBeforeUnmount(() => {
  document.removeEventListener('click', onDocClickOfflineHud)
  if (boxRaf) window.cancelAnimationFrame(boxRaf)
  stopOfflineViewport?.()
  if (zoomResetTimer) clearTimeout(zoomResetTimer)
  if (orbitTimer) clearInterval(orbitTimer)
})
onDeactivated(() => { orbiting.value = false })

const outline = countyOutline
const seeds = townLayout

const cells = computed(() => towns.map(t => {
  const poly = townPolygonsSvg[t.id] || []
  const d = poly.length ? 'M' + poly.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('L') + 'Z' : ''
  const seat = seeds[t.id]!
  const pinPt = townLabelOffsetLngLat[t.id] ? lngLatToSvg(townLabelOffsetLngLat[t.id]!) : seat
  const cx = seat[0], cy = seat[1]
  const px = pinPt[0], py = pinPt[1]
  const info = props.data[t.id] || { count: 0, level: null }
  const meta = props.townMeta?.[t.id]
  const hasCount = info.count > 0
  const label = props.selected === t.id ? t.name : t.short
  const pillW = Math.round(label.length * 8.6 + (hasCount ? 26 : 16))
  return { ...t, d, cx, cy, px, py, label, pillW, hasCount, info, meta }
}))

const internalBorderPaths = internalBordersSvg.map(arc => 'M' + arc.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('L'))

const outlinePath = 'M' + outline.map(p => p.join(',')).join('L') + 'Z'
const offlineScene = getXiajinScene()
const offlineLandscapeZones = xiajinDynamicLandscapes.map((z, idx) => {
  const [cx, cy] = lngLatToSvg(z.center)
  const pts = z.polygon.map(pt => lngLatToSvg(pt))
  const xs = pts.map(p => p[0])
  const ys = pts.map(p => p[1])
  const minX = Math.min(...xs), maxX = Math.max(...xs)
  const minY = Math.min(...ys), maxY = Math.max(...ys)
  const spanX = Math.max(4, maxX - minX)
  const spanY = Math.max(3, maxY - minY)
  const flowPaths = z.kind === 'lake'
    ? [-0.26, 0, 0.26].map(off => {
        const y0 = cy + spanY * (off + 0.08)
        const yMid = cy + spanY * (off - 0.04)
        const y1 = cy + spanY * (off - 0.08)
        return `M${(minX + spanX * 0.14).toFixed(1)},${y0.toFixed(1)} Q${cx.toFixed(1)},${yMid.toFixed(1)} ${(maxX - spanX * 0.14).toFixed(1)},${y1.toFixed(1)}`
      })
    : []
  return {
    id: z.id,
    kind: z.kind,
    cx,
    cy,
    flowPaths,
    delay: `${((idx * 0.65) % 4.2).toFixed(2)}s`,
    d: 'M' + pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L') + 'Z',
  }
})
const offlineTrees = [...offlineScene.trees.filter((_, idx) => idx % 2 === 0).slice(0, 150), ...buildParkTreeGroves().filter((_, idx) => idx % 2 === 0)]
  .map((t, idx) => {
    const [x, y] = lngLatToSvg(t.center)
    const hash = (idx * 2654435761) >>> 0
    const tone = (hash % 100) < 12 ? 'ginkgo' : (hash % 2 === 0 ? 'pine' : 'sage')
    const delay = `${((idx * 0.37) % 3.6).toFixed(2)}s`
    return { x, y, r: Math.max(1.2, Math.min(2.6, t.radius * 0.11)), tone, delay }
  })
const offlineBridges = parkBridges.map(b => {
  const [x, y] = lngLatToSvg(b.center)
  return { id: b.id, x, y, deg: -(b.angleRad * 180) / Math.PI, len: Math.max(4.6, Math.min(9.2, b.spanM * 0.088)) }
})
const offlinePavilions = parkPavilions.map(p => {
  const [x, y] = lngLatToSvg(p.center)
  return { id: p.id, x, y }
})
const hover = ref('')
const hot = computed(() => cells.value.find(c => c.id === hover.value))
const total = computed(() => cells.value.reduce((s, c) => s + c.info.count, 0))

const dispatchArcs = computed(() => {
  const targetIds = props.dispatchTowns?.length
    ? new Set(props.dispatchTowns)
    : new Set(cells.value.filter(c => c.info.level === 'high').map(c => c.id))
  return cells.value
    .filter(c => targetIds.has(c.id))
    .map(c => {
      const mx = (hqPoint[0] + c.cx) / 2
      const my = (hqPoint[1] + c.cy) / 2
      const dist = Math.hypot(c.cx - hqPoint[0], c.cy - hqPoint[1])
      const lift = Math.min(44, Math.max(18, dist * 0.28))
      const d = `M${hqPoint[0]},${hqPoint[1]} Q${mx.toFixed(1)},${(my - lift).toFixed(1)} ${c.cx.toFixed(1)},${c.cy.toFixed(1)}`
      return { id: c.id, d, cx: c.cx, cy: c.cy, level: c.info.level }
    })
})

const grad = (l: RiskLevel | null) => {
  const mode = isDark.value ? 'd' : 'l'
  return l ? `url(#${uid}-${mode}-${l})` : `url(#${uid}-${mode}-none)`
}
const dotColor = (l: RiskLevel | null) => l === 'high' ? '#EF4444' : l === 'mid' ? '#F59E0B' : l === 'low' ? '#EAB308' : '#22C55E'

const stageTransform = computed(() => {
  return `perspective(1050px) translate3d(${panX.value}px, ${panY.value}px, 0) rotateX(${rotX.value.toFixed(1)}deg) rotateZ(${rotZ.value.toFixed(1)}deg) scale(${zoom.value})`
})
const offlineStageStyle = computed(() => ({ transform: stageTransform.value, left: `${offlineViewport.value.left}px`, top: `${offlineViewport.value.top}px`, width: `${offlineViewport.value.width}px`, height: `${offlineViewport.value.height}px` }))

const highCount = computed(() => cells.value.filter(c => c.info.level === 'high').length)
const midCount = computed(() => cells.value.filter(c => c.info.level === 'mid').length)

const offlineFocusedId = ref(props.focusedRiskId || '')
watch(() => props.focusedRiskId, id => { offlineFocusedId.value = id || '' })
const offlineFocusedRisk = computed(() => props.items.find(i => i.id === offlineFocusedId.value) || null)
const offlineGroups = computed(() => groupTownIssues(props.items, props.selected).filter(g => !props.selectedVillage || g.key === props.selectedVillage).map(g => ({ ...g, xy: lngLatToSvg(g.position) })))
const offlinePlaceLabels = computed(() => businessPlaceLabels(props.selected).map(p => ({ ...p, xy: lngLatToSvg(p.lngLat) })))
const offlineCameraTarget = computed(() => {
  const item = offlineFocusedRisk.value
  const point = item ? riskLocation(item) : offlineGroups.value.find(g => g.key === props.selectedVillage)?.position || offlinePlaceLabels.value.find(p => p.village === props.selectedVillage)?.lngLat
  return point ? { point, building: item?.locationTarget?.kind === 'building' } : null
})
const targetOfflineBox = computed<[number, number, number, number]>(() => {
  if (!offlineCameraTarget.value) {
    if (props.selected && townPolygonsSvg[props.selected]?.length) {
      const bounds = geographicBounds(townPolygonsSvg[props.selected]!)
      const gutter = Math.max(bounds.northEast[0] - bounds.southWest[0], bounds.northEast[1] - bounds.southWest[1]) * .06
      return [bounds.southWest[0] - gutter, bounds.southWest[1] - gutter, bounds.northEast[0] - bounds.southWest[0] + 2 * gutter, bounds.northEast[1] - bounds.southWest[1] + 2 * gutter]
    }
    if (props.cameraScope === 'hq') {
      const w = 138, h = w * MAP_H / MAP_W
      return [hqPoint[0] - w / 2, hqPoint[1] - h / 2, w, h]
    }
    return [0, 0, MAP_W, MAP_H]
  }
  const [x, y] = lngLatToSvg(offlineCameraTarget.value.point)
  const w = offlineCameraTarget.value.building ? 4.8 : 24, h = w * MAP_H / MAP_W
  return [x - w / 2, y - h / 2, w, h]
})
const animBox = ref<[number, number, number, number]>([...targetOfflineBox.value])
let boxRaf = 0
watch(targetOfflineBox, next => {
  if (boxRaf) { window.cancelAnimationFrame(boxRaf); boxRaf = 0 }
  const reduced = typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || typeof window.requestAnimationFrame !== 'function'
  const laidOut = Boolean(offlineRoot.value && offlineRoot.value.getBoundingClientRect().width > 0)
  if (reduced || !laidOut) {
    animBox.value = [...next]
    return
  }
  const from = [...animBox.value] as [number, number, number, number]
  const start = performance.now(), duration = 640
  const tick = (now: number) => {
    const raw = Math.min(1, (now - start) / duration)
    const t = raw < 0.5 ? 4 * raw * raw * raw : 1 - Math.pow(-2 * raw + 2, 3) / 2
    animBox.value = [
      from[0] + (next[0] - from[0]) * t,
      from[1] + (next[1] - from[1]) * t,
      from[2] + (next[2] - from[2]) * t,
      from[3] + (next[3] - from[3]) * t,
    ]
    if (raw < 1) boxRaf = window.requestAnimationFrame(tick)
    else boxRaf = 0
  }
  boxRaf = window.requestAnimationFrame(tick)
})
const offlineViewBox = computed(() => animBox.value.map(v => Number(v.toFixed(3))).join(' '))
const offlineMarkerScale = computed(() => offlineCameraTarget.value ? (offlineCameraTarget.value.building ? .01 : .05) : 1)
const offlineBuildingPath = computed(() => {
  const model = offlineFocusedRisk.value?.locationTarget?.modelBuilding
  return model ? 'M' + model.corners.map(p => lngLatToSvg(p).join(',')).join('L') + 'Z' : ''
})
watch([() => props.selected, () => props.selectedVillage, () => props.focusedRiskId, engine], () => {
  if (engine.value !== 'offline') return
  orbiting.value = false; zoom.value = 1; panX.value = 0; panY.value = 0
}, { flush: 'post' })
const offlineRiskDots = computed(() => {
  const list = offlineFocusedRisk.value ? [offlineFocusedRisk.value] : []
  return list
    .filter(i => riskLocation(i))
    .map(i => {
      const [x, y] = lngLatToSvg(riskLocation(i)!)
      return { item: i, x, y }
    })
})
function selectOfflineRisk(item: RiskItem) {
  offlineFocusedId.value = item.id
  emit('focus-risk', item.id)
  if (item.town && props.selected !== item.town) emit('select', item.town)
}
</script>

<template>
  <!-- 引擎 1：真实高德地图 JS API 2.0（免费基础版 + 1:1 实景建筑） -->
  <AmapXiajin
    v-if="engine === 'amap' && !amapFailed"
    :data="data"
    v-model:mouse-rotate="mouseRotate"
    v-model:tilt="rotX"
    v-model:bearing="rotZ"
    v-model:show-buildings="layers.blocks"
    v-model:show-place-names="layers.placeNames"
    :items="items"
    :selected="selected"
    :focused-risk-id="focusedRiskId"
    :show-detail="showDetail"
    :selected-village="selectedVillage"
    @select-village="v => emit('select-village', v)"
    :mode="amapMode"
    :force-dark="forceDark"
    :compact="compact"
    :compact-hud="compactHud"
    :show-weather="showWeather"
    :default-heat="defaultHeat"
    :default-clean-poi="defaultCleanPoi"
    :auto-arcs="autoArcs"
    :auto-radar="autoRadar"
    :camera-scope="cameraScope"
    :fullbleed="fullbleed"
    :hud-target="hudTarget"
    :weather-target="weatherTarget"
    :legend="legend"
    :dispatch-towns="dispatchTowns"
    :town-meta="townMeta"
    :style="minHeight && !fullbleed ? { height: `${minHeight}px` } : undefined"
    @select="id => emit('select', id)"
    @focus-risk="id => emit('focus-risk', id)"
    @update:mode="onAmapModeChange"
    @update:camera-scope="s => emit('update:cameraScope', s)"
    @fallback="onAmapFallback"
  />

  <!-- 引擎 2：纯本地离线三维/政务沙盘（断网或手动切换时启用） -->
  <div
    v-else
    ref="offlineRoot"
    class="sandtable"
    :class="[`mode-${viewMode}`, { 'is-dark': isDark, compact, fullbleed, dragging, zooming }]"
    :style="minHeight ? { minHeight: `${minHeight}px` } : undefined"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
    @click.capture="onMapClick"
    @wheel="onWheel"
    @contextmenu.prevent
  >
    <div class="offline-status" role="status">离线示意地图 · 业务数据可继续查看</div>
    <div class="st-backdrop" aria-hidden="true" />
    <WeatherCanvas :weather="activeWeather" :is-dark-base="isDark" />
    <div v-if="is3D" class="st-horizon" aria-hidden="true" />

    <Teleport v-if="showWeather" defer :to="weatherTarget || 'body'" :disabled="!weatherTarget">
    <SolarWeatherHud
      v-if="legend"
      :forecast="forecast"
      :loading-weather="loadingWeather"
      :weather-sim="weatherSim"
      :active-weather="activeWeather"
      :location-id="weatherLocId"
      :dark="isDark"
      :fullbleed="fullbleed"
      :compact="compact"
      @update:weather-sim="w => { weatherSim = w }"
      @update:location-id="id => { weatherLocId = id }"
      @refresh-weather="loadOfflineWeather(weatherLocId, true)"
    />
    </Teleport>

    <div v-if="!fullbleed && !compact" class="st-hint">
      <Radio :size="12" class="hint-ic" />
      <span>{{ viewMode === 'gov' ? '离线政务底图' : '离线三维沙盘 · 右键拖动调整视角' }}</span>
    </div>

    <div v-if="viewMode === 'gov' && !fullbleed" class="st-scale" aria-hidden="true">
      <Compass :size="13" /><span>北</span><i class="sep" /><span class="num">5 km</span>
    </div>

    <div class="st-stage" :style="offlineStageStyle">
      <svg :viewBox="offlineViewBox" role="img" aria-label="夏津县乡镇监督风险沙盘图" @mouseleave="hover = ''">
        <defs>
          <linearGradient :id="`${uid}-l-high`" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F8EFE6" /><stop offset="1" stop-color="#F2DDD4" /></linearGradient>
          <linearGradient :id="`${uid}-l-mid`" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FAF4E8" /><stop offset="1" stop-color="#F4E7D2" /></linearGradient>
          <linearGradient :id="`${uid}-l-low`" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FBF7EB" /><stop offset="1" stop-color="#F4ECD6" /></linearGradient>
          <linearGradient :id="`${uid}-l-none`" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="var(--map-none-1)" /><stop offset="1" stop-color="var(--map-none-2)" /></linearGradient>
          <linearGradient :id="`${uid}-d-high`" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#272A3E" /><stop offset="1" stop-color="#1D2234" /></linearGradient>
          <linearGradient :id="`${uid}-d-mid`" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#242C40" /><stop offset="1" stop-color="#192336" /></linearGradient>
          <linearGradient :id="`${uid}-d-low`" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#202D44" /><stop offset="1" stop-color="#162238" /></linearGradient>
          <linearGradient :id="`${uid}-d-none`" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1C2A40" /><stop offset="1" stop-color="#121E33" /></linearGradient>
          <clipPath :id="`${uid}-clip`"><path :d="outlinePath" /></clipPath>
          <clipPath v-for="z in offlineLandscapeZones.filter(x => x.kind === 'lake')" :key="z.id + '-cp'" :id="`${uid}-lk-${z.id}`">
            <path :d="z.d" />
          </clipPath>
          <filter :id="`${uid}-shadow`" x="-20%" y="-20%" width="140%" height="145%">
            <feDropShadow dx="0" dy="14" stdDeviation="11" :flood-color="isDark ? '#020617' : '#5C2B1E'" :flood-opacity="isDark ? '.68' : '.24'" />
          </filter>
          <filter :id="`${uid}-glow`" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="2" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
          <filter :id="`${uid}-outer-halo`" x="-25%" y="-25%" width="150%" height="150%">
            <feGaussianBlur stdDeviation="6.5" result="blur" />
          </filter>
          <linearGradient :id="`${uid}-plain-l`" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#F2F6EC" />
            <stop offset="0.55" stop-color="#F7F5EA" />
            <stop offset="1" stop-color="#EAF1E4" />
          </linearGradient>
          <linearGradient :id="`${uid}-plain-d`" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#162943" />
            <stop offset="1" stop-color="#101E34" />
          </linearGradient>
        </defs>

        <g v-if="viewMode === 'gov'" class="geo-grid" opacity=".32" pointer-events="none">
          <line v-for="gx in [80, 160, 240, 320, 400]" :key="'gx'+gx" :x1="gx" y1="12" :x2="gx" :y2="MAP_H - 12" />
          <line v-for="gy in [70, 140, 210, 280]" :key="'gy'+gy" x1="14" :y1="gy" :x2="MAP_W - 14" :y2="gy" />
        </g>

        <g :filter="`url(#${uid}-shadow)`" pointer-events="none">
          <path :d="outlinePath" :transform="is3D ? 'translate(0,15)' : 'translate(0,8)'" :fill="isDark ? '#070D19' : 'var(--map-base)'" opacity=".92" />
          <path v-if="is3D" :d="outlinePath" transform="translate(0,10)" :fill="isDark ? '#16253E' : '#B58D42'" opacity=".48" />
        </g>

        <g pointer-events="none">
          <path :d="outlinePath" :transform="is3D ? 'translate(0,7)' : 'translate(0,4)'" :fill="isDark ? '#0D1C32' : '#D5C3AA'" />
        </g>

        <g
          v-for="c in cells.filter(x => x.kind !== '开发区')"
          :key="c.id"
          class="cell"
          :class="{ sel: selected === c.id, hov: hover === c.id, high: c.info.level === 'high' }"
          tabindex="0"
          role="button"
          :aria-label="`${c.name}，疑点线索 ${c.info.count} 条`"
          @mouseenter="hover = c.id"
          @focus="hover = c.id"
          @click="emit('select', c.id)"
          @keydown.enter="emit('select', c.id)"
        >
          <path :d="c.d" :fill="selected === c.id || hover === c.id ? grad(c.info.level) : `url(#${uid}-plain-${isDark ? 'd' : 'l'})`" class="cell-poly" />
        </g>

        <g :clip-path="`url(#${uid}-clip)`" pointer-events="none">
          <template v-if="layers.infra">
            <path
              v-for="z in offlineLandscapeZones"
              :key="z.id"
              :d="z.d"
              :class="z.kind === 'lake' ? 'offline-lake' : 'offline-grass'"
              :style="{ animationDelay: z.delay }"
              :fill="z.kind === 'lake' ? (isDark ? '#144B6E' : '#5EB1D6') : z.kind === 'meadow' ? (isDark ? '#163D30' : '#B7DC9C') : (isDark ? '#1B4438' : '#A4D496')"
            />
            <g v-for="z in offlineLandscapeZones.filter(x => x.kind === 'lake')" :key="z.id + '-fl'" :clip-path="`url(#${uid}-lk-${z.id})`">
              <path v-for="(fd, fi) in z.flowPaths" :key="fi" :d="fd" class="water-flow" :style="{ animationDelay: `${(fi * 0.7).toFixed(1)}s` }" />
            </g>
            <path v-for="w in waterways.filter(x => x.widthPx >= 2.3)" :key="w.id + '-b'" :d="w.d" class="water-bank" :stroke-width="(w.widthPx * 1.9).toFixed(1)" />
            <path v-for="w in waterways" :key="w.id" :d="w.d" class="water-base" :stroke-width="w.widthPx" />
            <path v-for="w in waterways" :key="w.id + '-fs'" :d="w.d" class="water-flow-soft" :stroke-width="(w.widthPx * 0.52).toFixed(2)" />
            <path v-for="w in waterways" :key="w.id + '-f'" :d="w.d" class="water-flow" :stroke-width="(w.widthPx * 0.28).toFixed(2)" />
            <g v-for="br in offlineBridges" :key="br.id" :transform="`translate(${br.x.toFixed(1)},${br.y.toFixed(1)}) rotate(${br.deg.toFixed(1)})`">
              <rect :x="(-br.len / 2).toFixed(1)" y="-1.1" :width="br.len.toFixed(1)" height="2.2" rx=".7" :fill="isDark ? '#CBD5E1' : '#EDE6D9'" :stroke="isDark ? '#8C6239' : '#9B7042'" stroke-width=".45" />
            </g>
            <g v-for="pv in offlinePavilions" :key="pv.id" :transform="`translate(${pv.x.toFixed(1)},${pv.y.toFixed(1)})`">
              <polygon points="0,-2.4 2.2,0 0,2.4 -2.2,0" :fill="isDark ? '#4B6B8A' : '#3E5368'" stroke="#C91519" stroke-width=".5" />
              <circle cx="0" cy="0" r=".55" fill="#F2CF8D" />
            </g>
            <path v-for="r in trunkRoads" :key="r.id" :d="r.d" class="road-base" />
            <path v-for="r in trunkRoads" :key="r.id + '-f'" :d="r.d" class="road-flow" />
          </template>
          <g v-if="layers.blocks && is3D" class="blocks">
            <g v-for="(b, i) in sandtableBlocks" :key="i">
              <rect :x="b.x" :y="b.y" :width="b.w" :height="b.h" rx="1" :fill="b.hq ? (isDark ? '#8F6C5D' : '#C8B5A6') : isDark ? (b.edz ? '#19393B' : '#1C324C') : (b.edz ? '#91B6B0' : '#9CB6CC')" opacity=".90" />
              <rect :x="b.x" :y="b.y - b.elev * 0.52" :width="b.w" :height="b.h" rx="1" :fill="b.hq ? '#C22D32' : isDark ? (b.edz ? '#2F5E5D' : (b.core ? '#446890' : '#38587A')) : (b.edz ? '#D5EAE5' : (b.core ? '#D2E4F3' : '#DCEAF4'))" :stroke="b.hq ? '#F2CF8D' : isDark ? 'rgba(170,210,242,.38)' : 'rgba(104,138,168,.36)'" :stroke-width="b.hq ? '.8' : '.55'" />
            </g>
            <circle
              v-for="(t, ti) in offlineTrees"
              :key="'tr-' + ti"
              :cx="t.x.toFixed(1)"
              :cy="t.y.toFixed(1)"
              :r="t.r.toFixed(1)"
              class="offline-tree"
              :style="{ animationDelay: t.delay }"
              :fill="t.tone === 'ginkgo' ? (isDark ? '#BCA556' : '#DAB95C') : t.tone === 'pine' ? (isDark ? '#2D6048' : '#4E8558') : (isDark ? '#427A58' : '#7CB06E')"
              opacity=".90"
            />
          </g>
        </g>

        <!-- 真实 14 个乡镇街道内部共享虚线边界（单遍绘制，零重影） -->
        <g pointer-events="none">
          <path v-for="(bd, i) in internalBorderPaths" :key="'ib-' + i" :d="bd" class="inner-dash" />
        </g>

        <!-- 省级经济开发区片区虚线范围 -->
        <g
          v-for="c in cells.filter(x => x.kind === '开发区')"
          :key="c.id"
          class="cell edz-cell"
          :class="{ sel: selected === c.id, hov: hover === c.id }"
          tabindex="0"
          role="button"
          :aria-label="`${c.name}，疑点线索 ${c.info.count} 条`"
          @mouseenter="hover = c.id"
          @focus="hover = c.id"
          @click="emit('select', c.id)"
          @keydown.enter="emit('select', c.id)"
        >
          <path :d="c.d" class="edz-poly" />
        </g>

        <!-- 夏津县最外围赤红流动界圈（长河同款三股沉稳朱砂鎏金流光沿全县轮廓均速巡游） -->
        <g pointer-events="none">
          <path :d="outlinePath" fill="none" :stroke="isDark ? '#E14A4E' : '#D4573B'" stroke-width="10" stroke-linejoin="round" :opacity="isDark ? '.28' : '.22'" :filter="`url(#${uid}-outer-halo)`" />
          <path :d="outlinePath" fill="none" :stroke="isDark ? '#F05A5E' : 'var(--map-edge)'" stroke-width="2.4" stroke-linejoin="round" opacity=".82" />
          <path :d="outlinePath" pathLength="100" fill="none" class="outline-red-flow" />
          <path :d="outlinePath" pathLength="100" fill="none" class="outline-gold-glint" />
        </g>

        <g v-if="layers.radar" pointer-events="none">
          <g v-for="c in cells.filter(x => x.info.level === 'high')" :key="'rad-' + c.id">
            <circle :cx="c.cx" :cy="c.cy" r="18" class="radar-ring r1" />
            <circle :cx="c.cx" :cy="c.cy" r="27" class="radar-ring r2" />
            <circle :cx="c.cx" :cy="c.cy" r="6" class="radar-pulse" />
          </g>
        </g>

        <g v-if="layers.arcs" :filter="`url(#${uid}-glow)`" pointer-events="none">
          <g v-for="arc in dispatchArcs" :key="'arc-' + arc.id">
            <path :d="arc.d" class="arc-track" />
            <path :d="arc.d" class="arc-flow" />
            <circle :cx="arc.cx" :cy="arc.cy" r="2.6" class="arc-end" />
          </g>
        </g>

        <g
          v-for="c in (offlineCameraTarget ? [] : cells)"
          :key="'lbl-' + c.id"
          class="pin-group"
          :class="{ sel: selected === c.id, hov: hover === c.id, high: c.info.level === 'high', edz: c.kind === '开发区' }"
          :transform="`translate(${c.px.toFixed(1)},${c.py.toFixed(1)})`"
          @mouseenter="hover = c.id"
          @click="emit('select', c.id)"
        >
          <rect v-if="selected === c.id || hover === c.id" :x="-c.pillW / 2" y="-8.5" :width="c.pillW" height="17" rx="8.5" class="pin-bg" />
          <circle :cx="-c.pillW / 2 + 5.5" cy="0" r="2.8" :fill="c.kind === '开发区' ? (isDark ? '#34D399' : '#0F766E') : dotColor(c.info.level)" class="pin-dot" />
          <text :x="-c.pillW / 2 + 11" y="3" class="pin-name">{{ c.label }}</text>
          <text v-if="c.hasCount" :x="c.pillW / 2 - 4" y="1" text-anchor="end" class="pin-num num" :class="c.info.level || ''">{{ c.info.count }}</text>
        </g>

        <g v-if="!offlineCameraTarget" class="hq-pin" :transform="`translate(${hqPoint[0]},${hqPoint[1]})`" pointer-events="none">
          <circle r="13.5" class="hq-reticle-outer" />
          <circle r="9.6" class="hq-reticle-inner" />
          <circle r="10.5" class="hq-halo" />
          <circle r="10.5" class="hq-halo r2" />
          <circle r="6.2" class="hq-core" />
          <text y="2.6" text-anchor="middle" class="hq-seal">纪</text>
          <text x="-11.5" y="2.6" text-anchor="end" class="hq-text">县纪委</text>
        </g>

        <g v-if="!offlineFocusedRisk">
          <g v-for="g in offlineGroups" :key="g.key" :transform="`translate(${g.xy[0]},${g.xy[1]}) scale(${offlineMarkerScale})`" class="offline-group" role="button" tabindex="0" :aria-label="`查看${g.label}${g.items.length}条问题`" @click.stop="emit('select-village', g.key)" @keydown.enter.prevent="emit('select-village', g.key)" @keydown.space.prevent="emit('select-village', g.key)">
            <rect x="-32" y="-13" width="64" height="22" rx="5" fill="#fffdf9" stroke="#b81c28" /><text text-anchor="middle" y="1" fill="#a51b25" font-size="8">{{ g.label }} · {{ g.items.length }}条</text>
          </g>
        </g>
        <g v-if="layers.placeNames" class="offline-place-names">
          <g v-for="p in offlinePlaceLabels.filter(p => !offlineGroups.some(g => g.key === p.village) && offlineFocusedRisk?.village !== p.village)" :key="p.village" :transform="`translate(${p.xy[0]},${p.xy[1]}) scale(${offlineMarkerScale})`" role="button" tabindex="0" :aria-label="`定位${p.village}村庄位置`" @click.stop="emit('select-village', p.village)" @keydown.enter.prevent="emit('select-village', p.village)">
            <text text-anchor="middle" y="-5" fill="#8f252a" stroke="#fffdf9" stroke-width="2" paint-order="stroke" font-size="8">{{ p.village }}</text>
          </g>
        </g>
        <g
          v-for="pt in offlineRiskDots"
          :key="'rp-' + pt.item.id"
          class="offline-risk-pt"
          :class="{ sel: offlineFocusedId === pt.item.id }"
          :transform="`translate(${pt.x.toFixed(1)},${pt.y.toFixed(1)})`"
          @click.stop="selectOfflineRisk(pt.item)"
        >
          <circle :r="6.5 * offlineMarkerScale" class="orp-ring" :style="{ strokeWidth: .9 * offlineMarkerScale }" />
          <circle :r="3.4 * offlineMarkerScale" class="orp-dot" :style="{ strokeWidth: offlineMarkerScale }" />
          <title>{{ pt.item.village || pt.item.siteName }} · {{ pt.item.title }}</title>
        </g>
        <path v-if="offlineBuildingPath" :d="offlineBuildingPath" fill="#b81c28" stroke="#fff" stroke-width=".015"><title>当前事件示意楼栋</title></path>
      </svg>
    </div>

    <RiskPointDrawer
      v-if="showDetail"
      :item="offlineFocusedRisk"
      :dark="isDark"
      :orbiting="orbiting"
      :fullbleed="fullbleed"
      @close="offlineFocusedId = ''; emit('focus-risk', '')"
      @toggle-orbit="orbiting = !orbiting"
    />

    <div
      v-if="hot"
      class="tip"
      :style="{
        left: `${Math.min(82, Math.max(18, (hot.cx / MAP_W) * 100))}%`,
        top: `${Math.min(78, Math.max(18, (hot.cy / MAP_H) * 100))}%`,
      }"
    >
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
        <small>下辖样例：{{ hot.villages.join('、') }} · 点击查看详情</small>
      </div>
    </div>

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
          <Layers :size="13" /><span>{{ offlineModeLabel }} · 图层</span>
        </button>
        <div class="hc-mini-nav" role="group" aria-label="快捷镜头控制">
          <button type="button" :class="{ on: mouseRotate }" @click.stop="mouseRotate = !mouseRotate">
            <Compass :size="13" /><span>{{ mouseRotate ? '旋转' : '平移' }}</span>
          </button>
          <button type="button" :class="{ on: orbiting }" :title="orbiting ? '停止全景缓速环绕' : '开启长河同款全景缓速环绕'" @click.stop="orbiting = !orbiting">
            <RefreshCw :size="12" :class="{ 'spin-slow': orbiting }" /><span>环绕</span>
          </button>
          <button type="button" title="还原当前视角" aria-label="还原视角" @click.stop="resetView"><RotateCcw :size="13" /></button>
          <button type="button" title="放大" @click.stop="stepZoom(1)"><Plus :size="13" /></button>
          <button type="button" title="缩小" @click.stop="stepZoom(-1)"><Minus :size="13" /></button>
        </div>
      </div>

      <MapCameraControls v-model:mouse-rotate="mouseRotate" :tilt="rotX" :bearing="rotZ" @tilt="v => { orbiting = false; rotX = v }" @bearing="v => { orbiting = false; rotZ = ((v + 180) % 360 + 360) % 360 - 180 }" @zoom="d => zoom = Math.max(.65, Math.min(4, zoom + d * .2))" @pan="panMap" @reset="resetView" />
      <section v-show="!compactHud || hudDrawerOpen" class="hud-ctrl map-settings-panel" aria-label="地图工具">
        <div class="map-settings-row"><strong class="map-settings-title">地图底图</strong>
          <div class="hc-seg primary" role="group" aria-label="底图切换">
            <button v-if="isAmapConfigured && !amapFailed" type="button" @click="engine = 'amap'">高德实景</button>
            <button type="button" :class="{ on: viewMode === '3d' }" @click="setMode('3d')">三维沙盘</button>
            <button type="button" :class="{ on: viewMode === 'gov' }" @click="setMode('gov')">政务沙盘</button>
            <button type="button" :class="{ on: viewMode === 'night' }" @click="setMode('night')">暗夜态势</button>
          </div>
        </div>
        <div v-if="!compact" class="map-settings-row"><span class="map-settings-label">图层显示</span>
        <div class="hl-layers">
          <button type="button" :class="{ on: layers.arcs }" :aria-pressed="layers.arcs" @click="layers.arcs = !layers.arcs"><i class="d-arc" />督办光轨</button>
          <button type="button" :class="{ on: layers.radar }" :aria-pressed="layers.radar" @click="layers.radar = !layers.radar"><i class="d-rad" />预警雷达</button>
          <button type="button" :class="{ on: layers.infra }" :aria-pressed="layers.infra" @click="layers.infra = !layers.infra"><i class="d-inf" />水系干道</button>
          <button v-if="is3D" type="button" :class="{ on: layers.blocks }" :aria-pressed="layers.blocks" @click="layers.blocks = !layers.blocks"><i class="d-blk" />建筑绿植</button>
          <button type="button" :class="{ on: layers.placeNames }" :aria-pressed="layers.placeNames" @click="layers.placeNames = !layers.placeNames">村社名称</button>
        </div>
        </div>
        <div class="map-navigation-dock">
          <MapPanControls v-model:mouse-rotate="mouseRotate" @pan="panMap" @reset="resetView" />
          <div class="map-zoom-tools"><button type="button" aria-label="放大地图" @click="stepZoom(1)">＋</button><button type="button" aria-label="缩小地图" @click="stepZoom(-1)">−</button></div>
        </div>
      </section>
    </div>
    </Teleport>
  </div>
</template>

<style scoped>
.sandtable .st-stage{position:absolute;padding:0!important;transform-origin:center}.sandtable .st-stage svg{height:100%;max-height:none!important;overflow:hidden}
.sandtable{position:relative;overflow:hidden;border-radius:var(--r-md);background:var(--map-stage-bg);border:1px solid var(--line);min-height:360px;display:flex;flex-direction:column;justify-content:center;user-select:none;touch-action:none}
.sandtable.mode-3d,.sandtable.mode-night{cursor:grab}
.sandtable.dragging{cursor:grabbing}
.sandtable.fullbleed{border:0;border-radius:0;min-height:100%;height:100%}
.sandtable.compact{min-height:310px}
.sandtable.is-dark{background:radial-gradient(ellipse 74% 66% at 50% 48%,#142238 0%,#0B1322 60%,#060A13 100%);border-color:rgba(232,204,154,.18)}

.st-backdrop{position:absolute;inset:0;pointer-events:none;background-image:radial-gradient(var(--map-grid-dot) 1.1px,transparent 1.1px);background-size:20px 20px;box-shadow:inset 0 0 64px rgba(84,56,42,.10)}
.sandtable.is-dark .st-backdrop{background-image:radial-gradient(rgba(110,168,255,.16) 1px,transparent 1px);box-shadow:inset 0 0 90px rgba(2,6,18,.68)}
.st-horizon{position:absolute;left:0;right:0;top:0;height:54px;pointer-events:none;z-index:2;background:linear-gradient(180deg,var(--ck-stage-bg,#EFEAE2) 0%,transparent 100%);opacity:.75}
.sandtable.is-dark .st-horizon{background:linear-gradient(180deg,#0A101C 0%,transparent 100%);opacity:.85}

.st-hint{position:absolute;right:12px;top:10px;z-index:5;display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:var(--map-hud-bg);border:1px solid var(--map-hud-border);color:var(--map-hud-ink);font-size:11.5px;font-weight:500;box-shadow:0 2px 8px rgba(0,0,0,.06)}
.sandtable.is-dark .st-hint{background:rgba(14,20,32,.84);border-color:rgba(232,204,154,.22);color:#DDE6F3}
.hint-ic{color:var(--red)}
.sandtable.is-dark .hint-ic{color:#F2CF8D}

.st-scale{position:absolute;right:12px;top:10px;z-index:5;display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:6px;background:var(--map-hud-bg);border:1px solid var(--map-hud-border);color:var(--map-hud-ink);font-size:11px;font-weight:600}
.st-scale .sep{width:1px;height:10px;background:var(--line-2)}

.st-stage{position:relative;z-index:1;width:100%;padding:18px 14px 96px;transition:transform 620ms cubic-bezier(.22,1,.36,1),filter 300ms var(--ease);transform-origin:center 52%;will-change:transform}
.sandtable.dragging .st-stage,.sandtable.zooming .st-stage{transition:none}
.sandtable.fullbleed .st-stage{padding:146px 318px 134px 302px}
.sandtable.fullbleed .hud-bar{left:312px;right:328px;bottom:74px}
.sandtable.compact .st-stage{padding:8px 8px 54px}
.st-stage svg{width:100%;max-height:460px;height:auto;display:block;margin:0 auto;overflow:visible}
.sandtable.fullbleed .st-stage svg{max-height:58vh}

.geo-grid line{stroke:var(--line-2);stroke-width:.7;stroke-dasharray:3 4}
.cell{cursor:pointer;outline:none}
.cell-poly{stroke:transparent;stroke-width:1.2;stroke-linejoin:round;transition:fill 200ms,stroke 200ms,filter 220ms}
.cell.hov .cell-poly,.cell:focus-visible .cell-poly{stroke:rgba(184,28,40,.65);stroke-width:1.3;filter:brightness(1.03)}
.cell.sel .cell-poly{stroke:#9E1420;stroke-width:1.8;filter:brightness(1.04)}
.sandtable.is-dark .cell.sel .cell-poly{stroke:#F2CF8D;stroke-width:1.8}
.inner-dash{fill:none;stroke:rgba(142,36,41,.52);stroke-width:1;stroke-dasharray:3.6 2.8;stroke-linecap:round;stroke-linejoin:round}
.sandtable.is-dark .inner-dash{stroke:rgba(242,207,141,.48)}
.outline-red-flow{stroke:#F03E3E;stroke-width:2.8;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:15 18.333;opacity:.88;animation:outlineRedFlow 16s linear infinite}
.outline-gold-glint{stroke:#FFE5A3;stroke-width:1.35;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:3.8 29.533;opacity:.92;animation:outlineRedFlow 16s linear infinite}
.sandtable.is-dark .outline-red-flow{stroke:#FB7185;opacity:.90}
.sandtable.is-dark .outline-gold-glint{stroke:#FDE68A;opacity:.95}
@keyframes outlineRedFlow{from{stroke-dashoffset:0}to{stroke-dashoffset:-33.333}}
.edz-poly{fill:rgba(15,118,110,.08);stroke:rgba(15,118,110,.78);stroke-width:1.15;stroke-dasharray:3 2.4;stroke-linejoin:round;transition:fill 180ms,stroke 180ms}
.edz-cell.hov .edz-poly,.edz-cell.sel .edz-poly{fill:rgba(15,118,110,.20);stroke:#0F766E;stroke-width:1.6}
.sandtable.is-dark .edz-poly{fill:rgba(52,211,153,.10);stroke:rgba(52,211,153,.78)}
.sandtable.is-dark .edz-cell.hov .edz-poly,.sandtable.is-dark .edz-cell.sel .edz-poly{fill:rgba(52,211,153,.24);stroke:#6EE7B7}

.water-bank{fill:none;stroke:#9CD092;stroke-width:9.5;stroke-linecap:round;opacity:.34;animation:grassBreeze 5.8s ease-in-out infinite}
.sandtable.is-dark .water-bank{stroke:#1C4D3B;opacity:.40}
.offline-grass{opacity:.68;animation:grassBreeze 5.2s ease-in-out infinite}
.offline-lake{opacity:.88;animation:lakeShimmer 4.4s ease-in-out infinite}
.lake-ripple{fill:none;stroke:#E0F7FF;stroke-width:.7;opacity:.65;transform-box:fill-box;transform-origin:center;animation:lakeRipple 4.2s ease-out infinite}
.sandtable.is-dark .lake-ripple{stroke:#67E8F9}
.offline-tree{transform-box:fill-box;transform-origin:center;animation:treeSway 3.8s ease-in-out infinite}
.water-base{fill:none;stroke:#4B9EC4;stroke-width:4.4;stroke-linecap:round;opacity:.76}
.water-flow-soft{fill:none;stroke:#BCE8F8;stroke-width:2.3;stroke-linecap:round;stroke-dasharray:10 14;opacity:.52;animation:flowDash 6.8s linear infinite}
.water-flow{fill:none;stroke:#F2FBFF;stroke-width:1.15;stroke-linecap:round;stroke-dasharray:4 12;opacity:.84;animation:flowDash 3.9s linear infinite}
.road-base{fill:none;stroke:#DFB464;stroke-width:2.1;stroke-linecap:round;opacity:.68}
.road-flow{fill:none;stroke:#FFF9EA;stroke-width:.95;stroke-linecap:round;stroke-dasharray:4 12;opacity:.80;animation:flowDash 5.2s linear infinite}
.sandtable.is-dark .water-base{stroke:#1E4E79;opacity:.52}
.sandtable.is-dark .water-flow-soft{stroke:#38BDF8;opacity:.34}
.sandtable.is-dark .water-flow{stroke:#BAE6FD;opacity:.68}
.sandtable.is-dark .road-base{stroke:#476591;opacity:.45}
.sandtable.is-dark .road-flow{stroke:#F2CF8D;opacity:.55}

.radar-ring{fill:none;stroke:#DC2626;stroke-width:1.1;stroke-dasharray:4 4;opacity:.68}
.radar-ring.r2{opacity:.36;stroke-dasharray:2 5}
.radar-pulse{fill:rgba(220,38,38,.28);stroke:#EF4444;stroke-width:1.2;transform-box:fill-box;transform-origin:center;animation:radarPulse 2.4s ease-out infinite}
.sandtable.is-dark .radar-ring{stroke:#F87171}

.arc-track{fill:none;stroke:rgba(184,28,40,.28);stroke-width:1.6}
.arc-flow{fill:none;stroke:#D97706;stroke-width:1.7;stroke-linecap:round;stroke-dasharray:5 9;animation:flowDash 2.6s linear infinite}
.arc-end{fill:#DC2626;stroke:#FFF7E6;stroke-width:1}
.sandtable.is-dark .arc-track{stroke:rgba(242,207,141,.22)}
.sandtable.is-dark .arc-flow{stroke:#F2CF8D}
.sandtable.is-dark .arc-end{fill:#F87171;stroke:#0E1420}

.hq-reticle-outer{fill:none;stroke:rgba(184,28,40,.46);stroke-width:.85;stroke-dasharray:2.4 2.8;transform-box:fill-box;transform-origin:center;animation:orbitCw 24s linear infinite}
.hq-reticle-inner{fill:none;stroke:rgba(217,155,67,.65);stroke-width:.85;stroke-dasharray:4.2 3.2;transform-box:fill-box;transform-origin:center;animation:orbitCcw 16s linear infinite}
.hq-halo{fill:rgba(184,28,40,.14);stroke:rgba(184,28,40,.48);stroke-width:.9;transform-box:fill-box;transform-origin:center;animation:radarPulse 3.2s ease-out infinite}
.hq-halo.r2{animation-delay:1.6s}
.hq-core{fill:#B81C28;stroke:#F7D998;stroke-width:1.3}
.hq-seal{font-size:7.6px;font-weight:700;fill:#FFF7E6;font-family:var(--font-serif)}
.hq-text{font-size:8.4px;font-weight:700;fill:#9E121C;letter-spacing:.03em;paint-order:stroke;stroke:rgba(255,252,246,.95);stroke-width:2.6px;stroke-linejoin:round}
.sandtable.is-dark .hq-text{fill:#F7D998;stroke:rgba(8,12,22,.92)}

.pin-group{cursor:pointer;transition:transform 200ms var(--ease)}
.pin-bg{fill:rgba(255,252,248,.92);stroke:rgba(184,28,40,.42);stroke-width:.9;filter:drop-shadow(0 2px 5px rgba(32,20,16,.18));transition:fill 180ms,stroke 180ms}
.pin-dot{stroke:#fff;stroke-width:1.1}
.sandtable.is-dark .pin-dot{stroke:rgba(10,16,28,.9)}
.pin-name{font-size:8.8px;font-weight:700;fill:#231B19;pointer-events:none;paint-order:stroke;stroke:rgba(255,252,246,.96);stroke-width:2.8px;stroke-linejoin:round}
.pin-num{font-size:7.6px;font-weight:800;fill:#5C544F;pointer-events:none;paint-order:stroke;stroke:rgba(255,252,246,.96);stroke-width:2.4px;stroke-linejoin:round}
.pin-num.high{fill:#C91519}.pin-num.mid{fill:#C8601A}.pin-num.low{fill:#9A6E08}
.pin-group.edz .pin-name{fill:#0B5E57}
.pin-group.sel .pin-bg{fill:#9E1420;stroke:#F7D998;stroke-width:1.1}
.pin-group.edz.sel .pin-bg{fill:#0F766E;stroke:#A7F3D0}
.pin-group.sel .pin-name,.pin-group.sel .pin-num{fill:#FFF8EB;stroke:none}
.pin-group.sel .pin-num{fill:#FFE29A}

.sandtable.is-dark .pin-bg{fill:rgba(14,20,32,.90);stroke:rgba(242,207,141,.50)}
.sandtable.is-dark .pin-name{fill:#F1F5FA;stroke:rgba(8,12,22,.94)}
.sandtable.is-dark .pin-group.edz .pin-name{fill:#6EE7B7}
.sandtable.is-dark .pin-num{fill:#CBD5E1;stroke:rgba(8,12,22,.94)}
.sandtable.is-dark .pin-num.high{fill:#FCA5A5}.sandtable.is-dark .pin-num.mid{fill:#FDBA74}.sandtable.is-dark .pin-num.low{fill:#FDE047}
.sandtable.is-dark .pin-group.sel .pin-bg{fill:#B81C28;stroke:#F2CF8D}
.sandtable.is-dark .pin-group.sel .pin-name,.sandtable.is-dark .pin-group.sel .pin-num{stroke:none}

.tip{position:absolute;z-index:12;transform:translate(-50%,calc(-100% - 14px));min-width:190px;background:rgba(24,20,20,.94);color:#FAF6F0;border:1px solid rgba(242,207,141,.35);border-radius:10px;padding:9px 12px;font-size:12px;line-height:1.55;pointer-events:none;box-shadow:0 12px 28px rgba(0,0,0,.32);animation:fade 140ms}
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

.hud-bar{position:absolute;left:10px;right:10px;bottom:10px;z-index:6;display:flex;align-items:flex-end;justify-content:space-between;gap:10px;flex-wrap:wrap;pointer-events:none}
.hud-legend,.hud-ctrl{pointer-events:auto}
.hud-legend{display:flex;flex-direction:column;gap:5px;padding:7px 10px;border-radius:var(--r-sm);background:var(--map-hud-bg);border:1px solid var(--map-hud-border);color:var(--map-hud-ink);box-shadow:0 4px 14px rgba(0,0,0,.08)}
.sandtable.is-dark .hud-legend{background:rgba(14,20,32,.95);border-color:rgba(232,204,154,.20);color:#E2E8F0}
.hl-head{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:11px}
.hl-head strong{font-weight:700}
.hl-head span{opacity:.78}
.hl-ramp{display:flex;align-items:center;gap:9px;font-size:11px}
.hl-ramp span{display:inline-flex;align-items:center;gap:4px}
.hl-ramp i{width:10px;height:6px;border-radius:2px}
.hl-ramp .h{background:#C91519}.hl-ramp .m{background:#DF792B}.hl-ramp .l{background:#E5BD54}.hl-ramp .n{background:#237853}
.hl-layers{display:flex;flex-wrap:wrap;gap:4px;padding-top:4px;border-top:1px solid var(--line)}
.sandtable.is-dark .hl-layers{border-color:rgba(255,255,255,.10)}
.hl-layers button{display:inline-flex;align-items:center;gap:4px;height:21px;padding:0 7px;border-radius:4px;font-size:10.5px;color:var(--text-3);background:var(--surface-2);border:1px solid transparent;transition:all 160ms}
.hl-layers button.on{color:var(--text);background:var(--surface);border-color:var(--line-2);font-weight:600}
.sandtable.is-dark .hl-layers button{background:rgba(255,255,255,.05);color:#94A3B8}
.sandtable.is-dark .hl-layers button.on{background:rgba(242,207,141,.16);border-color:rgba(242,207,141,.42);color:#F8FAFC}
.hl-layers i{width:6px;height:6px;border-radius:50%}
.d-arc{background:#D97706}.d-rad{background:#EF4444}.d-inf{background:#38BDF8}.d-blk{background:#A78BFA}

.hud-ctrl{display:flex;flex-direction:column;align-items:flex-end;gap:5px}
.hc-row{display:flex;align-items:center;gap:5px;flex-wrap:wrap;justify-content:flex-end}
.hc-note{display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--text-3);padding:0 6px}
.sandtable.is-dark .hc-note{color:#94A3B8}
.hc-seg{display:inline-flex;align-items:center;padding:2px;gap:2px;border-radius:7px;background:var(--map-hud-bg);border:1px solid var(--map-hud-border);box-shadow:0 4px 12px rgba(0,0,0,.08)}
.sandtable.is-dark .hc-seg{background:rgba(14,20,32,.95);border-color:rgba(232,204,154,.22)}
.hc-seg button{display:inline-flex;align-items:center;gap:3px;height:23px;padding:0 8px;border-radius:5px;font-size:11px;font-weight:500;color:var(--text-2);transition:all 160ms}
.hc-seg button:hover{color:var(--text);background:var(--surface-3)}
.hc-seg button.on{background:var(--red);color:#fff;font-weight:600}
.sandtable.is-dark .hc-seg button{color:#B8C7DC}
.sandtable.is-dark .hc-seg button:hover{color:#fff;background:rgba(255,255,255,.10)}
.sandtable.is-dark .hc-seg button.on{background:#B81C28;color:#FFF8EB;box-shadow:inset 0 0 0 1px rgba(242,207,141,.5)}

@keyframes flowDash{from{stroke-dashoffset:48}to{stroke-dashoffset:0}}
@keyframes spinSlow{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}
.spin-slow{animation:spinSlow 6s linear infinite}
@keyframes orbitCw{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}
@keyframes orbitCcw{from{transform:rotate(360deg)}to{transform:rotate(0deg)}}
@keyframes grassBreeze{0%,100%{opacity:.58;filter:brightness(1)}50%{opacity:.82;filter:brightness(1.12)}}
@keyframes lakeShimmer{0%,100%{opacity:.82;filter:brightness(1)}50%{opacity:.95;filter:brightness(1.14)}}
@keyframes lakeRipple{0%{opacity:.72;transform:scale(.45)}100%{opacity:0;transform:scale(2.4)}}
@keyframes treeSway{0%,100%{transform:translate(0,0)}50%{transform:translate(.85px,-.35px)}}
@keyframes radarPulse{0%{opacity:.85;transform:scale(.65)}75%{opacity:0;transform:scale(2.1)}100%{opacity:0}}
@media(prefers-reduced-motion:reduce){.water-flow,.water-flow-soft,.water-bank,.offline-grass,.offline-lake,.lake-ripple,.offline-tree,.road-flow,.arc-flow,.radar-pulse,.hq-halo,.hq-reticle-outer,.hq-reticle-inner,.outline-red-flow,.outline-gold-glint{animation:none}}
@media(max-width:1100px){.sandtable.fullbleed .st-stage{padding:80px 24px 80px}}
.offline-risk-pt{cursor:pointer}.orp-ring{fill:rgba(225,29,72,.2);stroke:#E11D48;stroke-width:.9}.orp-dot{fill:#E11D48;stroke:#FFF7E6;stroke-width:1}.offline-risk-pt.sel .orp-dot{fill:#F59E0B}
.offline-status{position:absolute;left:12px;top:12px;z-index:6;padding:5px 10px;border-radius:7px;background:var(--surface);border:1px solid var(--red-line);color:var(--red);font-size:12px;pointer-events:none}.sandtable.fullbleed .offline-status{left:360px;top:162px}.offline-group{cursor:pointer;outline:none}.offline-group:focus-visible rect{stroke-width:2}
</style>
