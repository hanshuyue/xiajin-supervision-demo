<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Orbit, RotateCcw, Radio, Building2, LoaderCircle } from 'lucide-vue-next'
import { loadAmap } from '@/app/amap'
import { towns, divisionLabel } from '@/mock/geo'
import {
  countyOutlineLngLat, internalBordersLngLat, townPolygonsLngLat,
  townLayoutLngLat, townLabelOffsetLngLat, XIAJIN_HQ_LNGLAT,
  amapCameraPresets, type MapPoint,
} from '@/mock/xiajin-map'
import { XIAJIN_BUILDING_COUNT } from '@/mock/xiajin-buildings'
import { createAmapBuildingLayer, type AmapBuildingLayerHandle } from './amap-buildings-gl'
import {
  buildFallbackForecast, fetchXiajinWeather, weatherVisualParams,
  type WeatherKind, type WeatherSimMode, type XiajinWeatherForecast,
} from '@/services/weather'
import WeatherCanvas from './WeatherCanvas.vue'
import SolarWeatherHud from './SolarWeatherHud.vue'
import type { RiskLevel } from '@/types'

/**
 * 真实高德地图 JS API 2.0 + 原生 WebGL 三维楼宇白模沙盘引擎（严格零费用实现）
 * - 仅调用高德免费基础地图、原生 GLCustomLayer 三维楼宇白模、内置建筑图层与卫星/路网瓦片；
 * - 不调用任何收费 WebService / DistrictSearch / Geocoder / 路径规划 / 付费 3DTiles；
 * - 县界与 14 乡镇街道边界由本地公开四级区划矢量计算叠加，全县 2,400+ 栋三维白模随镜头实时联动；
 * - 如加载超时或无网络自动通知父组件平滑切换至离线政务沙盘。
 */
export type AmapLayerMode = 'amap-3d' | 'amap-sat' | 'amap-road' | 'amap-night'

export interface AmapTownMeta {
  overdue?: number
  pending?: number
  topDomain?: string
}

const props = withDefaults(defineProps<{
  data: Record<string, { count: number; level: RiskLevel | null }>
  selected?: string
  mode: AmapLayerMode
  forceDark?: boolean
  compact?: boolean
  fullbleed?: boolean
  legend?: boolean
  dispatchTowns?: string[]
  townMeta?: Record<string, AmapTownMeta>
}>(), {
  forceDark: false,
  compact: false,
  fullbleed: false,
  legend: true,
})

const emit = defineEmits<{
  select: [townId: string]
  'update:mode': [mode: AmapLayerMode | 'offline']
  fallback: []
}>()

const mapEl = ref<HTMLDivElement | null>(null)
const ready = ref(false)
const camKey = ref('overview')
const settingsOpen = ref(false)
const orbiting = ref(false)
const hoverId = ref('')
const hoverPos = ref({ x: 50, y: 50 })

const layers = ref({
  buildings: true,
  borders: true,
  heat: false,
  arcs: true,
  radar: true,
  pins: true,
})

const isDark = computed(() => props.forceDark || props.mode === 'amap-night' || props.mode === 'amap-sat')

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

// 直接采用夏津县 14 个乡镇街道真实行政区划多边形 + 省级经济开发区片区轮廓（GCJ-02，零 Voronoi 示意直线）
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

// AMap 实例及图层引用
let AMapRef: any = null
let map: any = null
let satLayer: any = null
let roadNetLayer: any = null
let nativeBuildings: any = null
let buildingGl: AmapBuildingLayerHandle | null = null
let countyBorder: any = null
let internalBorderLines: any[] = []
let heatPolygons: any[] = []
let radarOverlays: any[] = []
let arcOverlays: any[] = []
let markerOverlays: any[] = []
let focusRing: any = null
let hqMarker: any = null
let orbitTimer: number | null = null
let ro: ResizeObserver | null = null

function levelColor(level: RiskLevel | null, dark: boolean) {
  if (level === 'high') return { fill: dark ? '#DC2626' : '#D9262E', opacity: dark ? 0.22 : 0.16, stroke: dark ? '#F87171' : '#C91519' }
  if (level === 'mid') return { fill: dark ? '#EA580C' : '#E67E22', opacity: dark ? 0.18 : 0.14, stroke: dark ? '#FDBA74' : '#D97706' }
  if (level === 'low') return { fill: dark ? '#CA8A04' : '#E5B83B', opacity: dark ? 0.14 : 0.10, stroke: dark ? '#FDE047' : '#CA8A04' }
  return { fill: dark ? '#1E3A5F' : '#8C7A65', opacity: dark ? 0.08 : 0.04, stroke: dark ? '#67E8F9' : '#64748B' }
}

function pinDot(level: RiskLevel | null) {
  return level === 'high' ? '#EF4444' : level === 'mid' ? '#F59E0B' : level === 'low' ? '#EAB308' : '#22C55E'
}

function resolveMapStyle() {
  if (props.mode === 'amap-night' || props.forceDark) return 'amap://styles/darkblue'
  if (props.mode === 'amap-road') return 'amap://styles/normal'
  return 'amap://styles/whitesmoke'
}

function applyBaseMode() {
  if (!map || !AMapRef) return
  const isSat = props.mode === 'amap-sat'
  if (satLayer) satLayer[isSat ? 'show' : 'hide']()
  if (roadNetLayer) roadNetLayer[isSat ? 'show' : 'hide']()
  if (!isSat) map.setMapStyle(resolveMapStyle())

  if (props.mode === 'amap-road') {
    camKey.value = 'top'
    map.setPitch(0, false, 400)
    map.setRotation(0, false, 400)
  } else if (isSat) {
    camKey.value = 'overview'
    fitCounty(18)
    map.setRotation(0, false, 400)
  } else {
    camKey.value = 'overview'
    fitCounty(44)
    map.setRotation(-6, false, 400)
  }
  redrawOverlays()
}

function calcDefaultZoom() {
  if (!props.fullbleed) return props.compact ? 10.0 : 10.4
  const w = typeof window !== 'undefined' ? window.innerWidth : 1440
  return w >= 1760 ? 11.3 : 10.95
}

function fitCounty(pitchOverride?: number) {
  if (!map) return
  const targetZoom = calcDefaultZoom()
  const targetCenter: MapPoint = props.fullbleed ? [116.012, 37.002] : [116.012, 36.996]
  const targetPitch = pitchOverride ?? (props.mode === 'amap-road' ? 0 : props.mode === 'amap-sat' ? 18 : 44)
  map.setZoomAndCenter(targetZoom, targetCenter, false, 380)
  map.setPitch(targetPitch, false, 380)
}

function applyCamera(key: string) {
  if (!map) return
  camKey.value = key
  orbiting.value = false
  if (key === 'overview') {
    fitCounty(props.mode === 'amap-road' ? 0 : props.mode === 'amap-sat' ? 18 : 44)
    map.setRotation(props.mode === 'amap-road' || props.mode === 'amap-sat' ? 0 : -6, false, 420)
    return
  }
  if (key === 'top') {
    fitCounty(0)
    map.setRotation(0, false, 420)
    return
  }
  const p = amapCameraPresets.find(c => c.key === key) || amapCameraPresets[0]!
  map.setZoomAndCenter(p.zoom, p.center, false, 520)
  map.setPitch(p.pitch, false, 520)
  map.setRotation(p.rotation, false, 520)
}

function flyToTown(id: string) {
  if (!map) return
  orbiting.value = false
  if (!id) {
    camKey.value = props.mode === 'amap-road' ? 'top' : 'overview'
    fitCounty()
    map.setRotation(props.mode === 'amap-road' || props.mode === 'amap-sat' ? 0 : -6, false, 480)
    return
  }
  const cell = geoCells.value.find(c => c.id === id)
  if (!cell) return
  camKey.value = ''
  const isUrban = cell.kind === '街道' || cell.kind === '开发区' || cell.id === 'chengdong'
  const targetZoom = isUrban ? 13.8 : 13.0
  const targetPitch = props.mode === 'amap-road' ? 0 : props.mode === 'amap-sat' ? 24 : isUrban ? 52 : 46
  map.setZoomAndCenter(targetZoom, cell.center, false, 620)
  map.setPitch(targetPitch, false, 620)
}

function resetView() {
  orbiting.value = false
  applyCamera(props.mode === 'amap-road' ? 'top' : 'overview')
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

function redrawOverlays() {
  if (!map || !AMapRef) return
  const dark = isDark.value

  // 0. 原生 WebGL 三维楼宇白模 + 街道级高德建筑层联动
  const highIds = new Set(geoCells.value.filter(c => c.info.level === 'high').map(c => c.id))
  buildingGl?.sync(dark, weatherFog.value, props.selected || '', highIds, layers.value.buildings)
  if (nativeBuildings) {
    try {
      nativeBuildings[layers.value.buildings ? 'show' : 'hide']()
    } catch { /* noop */ }
  }

  // 1. 夏津县真实外边界（稳重实线描边，完全透明不压底图）
  if (countyBorder) {
    countyBorder.setOptions({
      strokeColor: dark ? '#4FD3F2' : '#B81C28',
      strokeWeight: 2.3,
      strokeOpacity: 0.90,
    })
  } else {
    countyBorder = new AMapRef.Polygon({
      path: countyOutlineLngLat,
      fillColor: 'transparent',
      fillOpacity: 0,
      strokeColor: dark ? '#4FD3F2' : '#B81C28',
      strokeWeight: 2.3,
      strokeOpacity: 0.90,
      zIndex: 35,
      bubble: true,
    })
    map.add(countyBorder)
  }

  // 1b. 县内 14 个镇街之间真实行政边界（单遍精准虚线描边，彻底避免双边重影与直线切分）
  clearList(internalBorderLines)
  if (layers.value.borders) {
    const borderColor = dark ? '#F2CF8D' : '#8E2429'
    const borderOpacity = dark ? 0.56 : 0.58
    for (const arc of internalBordersLngLat) {
      const pl = new AMapRef.Polyline({
        path: arc,
        strokeColor: borderColor,
        strokeWeight: 1.35,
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
  }

  // 2. 14 镇街真实行政边界交互多边形 + 省级经济开发区虚线轮廓（默认零大片涂色，悬停/选中时柔和亮起）
  clearList(heatPolygons)
  for (const c of geoCells.value) {
    if (!c.path.length) continue
    const isEdz = c.kind === '开发区'
    const style = isEdz
      ? { fill: dark ? '#10B981' : '#0F766E', opacity: 0.08, stroke: dark ? '#34D399' : '#0F766E' }
      : levelColor(c.info.level, dark)
    const isSel = props.selected === c.id
    const baseFillOpacity = isSel
      ? (isEdz ? 0.16 : 0.16)
      : isEdz
        ? (layers.value.borders ? 0.06 : 0.005)
        : layers.value.heat
          ? style.opacity
          : 0.005
    const baseStrokeOpacity = isSel ? 0.94 : (isEdz && layers.value.borders ? 0.82 : 0)
    const baseStrokeWeight = isSel ? 2.2 : (isEdz ? 1.5 : 1.4)
    const baseStrokeStyle = isSel && !isEdz ? 'solid' : 'dashed'

    const poly = new AMapRef.Polygon({
      path: c.path,
      fillColor: style.fill,
      fillOpacity: baseFillOpacity,
      strokeColor: isSel ? (isEdz ? (dark ? '#6EE7B7' : '#0F766E') : (dark ? '#F2CF8D' : '#B81C28')) : style.stroke,
      strokeWeight: baseStrokeWeight,
      strokeOpacity: baseStrokeOpacity,
      strokeStyle: baseStrokeStyle,
      strokeDasharray: isEdz ? [4, 3] : [5, 4],
      cursor: 'pointer',
      zIndex: isSel ? 34 : isEdz ? 32 : 20,
    })
    poly.on('mouseover', () => {
      hoverId.value = c.id
      updateHoverScreenPos(c.center)
      poly.setOptions({
        fillOpacity: isSel ? 0.18 : 0.13,
        strokeOpacity: isSel ? 0.96 : 0.85,
        strokeWeight: isSel ? 2.2 : 1.7,
      })
    })
    poly.on('mouseout', () => {
      if (hoverId.value === c.id) hoverId.value = ''
      const selNow = props.selected === c.id
      poly.setOptions({
        fillOpacity: selNow ? 0.16 : isEdz ? (layers.value.borders ? 0.06 : 0.005) : (layers.value.heat ? style.opacity : 0.005),
        strokeOpacity: selNow ? 0.94 : (isEdz && layers.value.borders ? 0.82 : 0),
        strokeWeight: selNow ? 2.2 : (isEdz ? 1.5 : 1.4),
      })
    })
    poly.on('click', () => emit('select', c.id))
    heatPolygons.push(poly)
  }
  if (heatPolygons.length) map.add(heatPolygons)

  // 3. 高风险轻盈雷达圈（单层细虚线，避免遮挡底图）
  clearList(radarOverlays)
  if (layers.value.radar) {
    for (const c of geoCells.value.filter(x => x.info.level === 'high')) {
      const r1 = new AMapRef.Circle({
        center: c.center, radius: 1650,
        fillColor: '#DC2626', fillOpacity: 0.06,
        strokeColor: dark ? '#F87171' : '#DC2626', strokeWeight: 1, strokeOpacity: 0.62,
        strokeStyle: 'dashed', strokeDasharray: [5, 5], zIndex: 28, bubble: true,
      })
      radarOverlays.push(r1)
    }
    if (radarOverlays.length) map.add(radarOverlays)
  }

  // 4. 县乡联动督办光轨（纤细二阶贝塞尔弧线，零接口调用）
  clearList(arcOverlays)
  if (layers.value.arcs) {
    const targetIds = props.dispatchTowns?.length
      ? new Set(props.dispatchTowns)
      : new Set(geoCells.value.filter(c => c.info.level === 'high').map(c => c.id))
    for (const c of geoCells.value.filter(x => targetIds.has(x.id))) {
      const midLng = (XIAJIN_HQ_LNGLAT[0] + c.center[0]) / 2
      const midLat = (XIAJIN_HQ_LNGLAT[1] + c.center[1]) / 2 + 0.028
      const curve = new AMapRef.BezierCurve({
        path: [
          XIAJIN_HQ_LNGLAT,
          [midLng, midLat, c.center[0], c.center[1]],
        ],
        strokeColor: dark ? '#F2CF8D' : '#D97706',
        strokeWeight: 1.6,
        strokeOpacity: 0.78,
        strokeStyle: 'dashed',
        strokeDasharray: [6, 5],
        zIndex: 42,
        bubble: true,
      })
      arcOverlays.push(curve)
    }
    if (arcOverlays.length) map.add(arcOverlays)
  }

  // 5. 10 镇 2 乡 2 街道 + 1 省级经济开发区无框轻注记（精致光点 + 描边字，选中态轻亮起）
  clearList(markerOverlays)
  if (focusRing) { map.remove(focusRing); focusRing = null }
  if (layers.value.pins) {
    for (const c of geoCells.value) {
      const isSel = props.selected === c.id
      const lv = c.info.level || 'none'
      const kindCls = c.kind === '开发区' ? 'is-edz' : c.kind === '街道' ? 'is-sub' : ''
      const dotClr = c.kind === '开发区' ? (dark ? '#34D399' : '#0F766E') : pinDot(c.info.level)
      const label = isSel ? c.name : c.short
      const badge = c.info.count > 0 ? `<sup class="ap-cnt ${lv}">${c.info.count}</sup>` : ''
      const content = `<div class="amap-town-pin ${kindCls} ${isSel ? 'sel' : ''} ${dark ? 'dark' : ''} lv-${lv}"><span class="ap-pt" style="--pt:${dotClr}"><i class="ap-dot"></i></span><span class="ap-nm">${label}</span>${badge}</div>`
      const mk = new AMapRef.Marker({
        position: c.pinPos,
        content,
        anchor: 'center',
        zIndex: isSel ? 130 : c.kind === '开发区' ? 105 : 90,
        cursor: 'pointer',
      })
      mk.on('mouseover', () => { hoverId.value = c.id; updateHoverScreenPos(c.pinPos) })
      mk.on('mouseout', () => { if (hoverId.value === c.id) hoverId.value = '' })
      mk.on('click', () => emit('select', c.id))
      markerOverlays.push(mk)
    }
    map.add(markerOverlays)
  }
  // 选中定位光圈
  if (props.selected) {
    const target = geoCells.value.find(c => c.id === props.selected)
    if (target) {
      focusRing = new AMapRef.Circle({
        center: target.center,
        radius: 1350,
        fillColor: dark ? '#F2CF8D' : '#B81C28',
        fillOpacity: 0.12,
        strokeColor: dark ? '#F2CF8D' : '#B81C28',
        strokeWeight: 1.6,
        strokeOpacity: 0.85,
        zIndex: 60,
        bubble: true,
      })
      map.add(focusRing)
    }
  }

  // 6. 县纪委监委监督中心精致小印点（无大红框，仅一枚小圆印 + 轻描边文字）
  const hqHtml = `<div class="amap-hq-pin ${dark ? 'dark' : ''}" title="夏津县纪委监委监督中心"><span class="ah-seal">纪</span><span class="ah-txt">县纪委</span></div>`
  if (hqMarker) {
    hqMarker.setContent(hqHtml)
  } else {
    hqMarker = new AMapRef.Marker({
      position: XIAJIN_HQ_LNGLAT,
      content: hqHtml,
      anchor: 'center',
      offset: new AMapRef.Pixel(-10, -4),
      zIndex: 145,
      bubble: true,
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
    if (typeof AMap.Buildings === 'function') {
      nativeBuildings = new AMap.Buildings({
        zooms: [15.4, 20],
        zIndex: 25,
        heightFactor: 1.8,
        opacity: 0.92,
        visible: layers.value.buildings,
      })
    }

    const initZoom = calcDefaultZoom()
    const initCenter: MapPoint = props.fullbleed ? [116.012, 37.002] : [116.012, 36.996]
    const initPitch = props.mode === 'amap-road' ? 0 : props.mode === 'amap-sat' ? 18 : 44

    const baseLayers = [AMap.createDefaultLayer(), satLayer, roadNetLayer]
    if (nativeBuildings) baseLayers.push(nativeBuildings)

    map = new AMap.Map(mapEl.value, {
      viewMode: '3D',
      center: initCenter,
      zoom: initZoom,
      pitch: initPitch,
      rotation: props.mode === 'amap-road' || props.mode === 'amap-sat' ? 0 : -6,
      showBuildingBlock: true,
      buildingAnimation: true,
      mapStyle: resolveMapStyle(),
      features: nativeBuildings ? ['bg', 'road', 'point'] : ['bg', 'road', 'building', 'point'],
      layers: baseLayers,
      resizeEnable: true,
    })

    // 挂载原生 WebGL 全县三维楼宇白模沙盘层（零付费 API、零外部 3D 库依赖）
    buildingGl = createAmapBuildingLayer(AMap, map, isDark.value, weatherFog.value)
    if (buildingGl) {
      map.add(buildingGl.layer)
    }

    redrawOverlays()
    ready.value = true

    map.on('complete', () => {
      ready.value = true
      redrawOverlays()
    })

    ro = new ResizeObserver(() => { map?.resize?.() })
    ro.observe(mapEl.value)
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
watch([() => props.data, () => props.selected, () => props.dispatchTowns, layers], () => redrawOverlays(), { deep: true })
watch(() => props.selected, id => {
  flyToTown(id || '')
  weatherLocId.value = id || 'county'
})

watch(orbiting, on => {
  if (orbitTimer) { clearInterval(orbitTimer); orbitTimer = null }
  if (!on || !map) return
  let rot = Number(map.getRotation?.() || 0)
  orbitTimer = window.setInterval(() => {
    if (!map) return
    rot = (rot + 0.6) % 360
    map.setRotation(rot, true)
  }, 60)
})

onMounted(() => {
  void initMap()
  void loadWeather(weatherLocId.value, false)
})
onActivated(() => { map?.resize?.() })
onBeforeUnmount(() => {
  if (orbitTimer) clearInterval(orbitTimer)
  ro?.disconnect()
  if (buildingGl) { buildingGl.destroy(); buildingGl = null }
  nativeBuildings = null
  if (map) { map.destroy(); map = null }
})
</script>

<template>
  <div class="amap-wrap" :class="{ 'is-dark': isDark, compact, fullbleed }">
    <div ref="mapEl" class="amap-canvas" />
    <WeatherCanvas :weather="activeWeather" :is-dark-base="isDark" />
    <div v-if="mode === 'amap-3d' || mode === 'amap-night'" class="amap-horizon" aria-hidden="true" />

    <!-- 加载过渡提示（极短，仅首次脚本初始化期间） -->
    <div v-if="!ready" class="amap-loading">
      <LoaderCircle :size="18" class="spin" />
      <span>正在载入夏津县高德地图底图…</span>
    </div>

    <!-- 气象胶囊与夏津县天气预报查询浮窗 -->
    <SolarWeatherHud
      v-if="ready && settingsOpen"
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

    <!-- 右上角轻提示（仅非全屏风险一张图模式显示，避免与左上天气预报胶囊重叠） -->
    <div v-if="!fullbleed && !compact && ready" class="amap-hint">
      <Radio :size="12" class="hint-ic" />
      <span>10镇2乡2街道+1省级经开区 · 点击直达</span>
    </div>

    <!-- 悬停悬浮详情提示卡 -->
    <div v-if="hot" class="tip" :style="{ left: `${hoverPos.x}%`, top: `${hoverPos.y}%` }">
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
        <small>样例片区：{{ hot.villages.join('、') }} · 点击飞转定位</small>
      </div>
    </div>

    <!-- 底部悬浮 HUD：左图例/图层 + 右镜头/底图模式切换 -->
    <div v-if="legend" class="hud-bar">
      <div class="hud-legend">
        <div class="hl-head">
          <strong>高德实景 · 风险分级</strong>
          <span class="num">红警镇街 {{ highCount }} · 橙警镇街 {{ midCount }}</span>
        </div>
        <div class="hl-ramp">
          <span title="镇街疑点数量达到 5 条及以上"><i class="h" />红 ≥5 条</span>
          <span><i class="m" />橙 3–4 条</span>
          <span><i class="l" />黄 1–2 条</span>
          <span><i class="n" />平稳</span>
        </div>
        <div v-if="!compact && settingsOpen" class="hl-layers">
          <button type="button" :class="{ on: layers.buildings }" @click="layers.buildings = !layers.buildings"><i class="d-bld" />三维楼宇</button>
          <button type="button" :class="{ on: layers.borders }" @click="layers.borders = !layers.borders"><i class="d-bdr" />虚线区界</button>
          <button type="button" :class="{ on: layers.heat }" @click="layers.heat = !layers.heat"><i class="d-heat" />风险着色</button>
          <button type="button" :class="{ on: layers.arcs }" @click="layers.arcs = !layers.arcs"><i class="d-arc" />督办光轨</button>
          <button type="button" :class="{ on: layers.radar }" @click="layers.radar = !layers.radar"><i class="d-rad" />预警雷达</button>
          <button type="button" :class="{ on: layers.pins }" @click="layers.pins = !layers.pins"><i class="d-pin" />镇街注记</button>
        </div>
      </div>

      <button type="button" class="map-settings" :aria-expanded="settingsOpen" @click.stop="settingsOpen = !settingsOpen">{{ settingsOpen ? '收起设置' : '地图设置' }}</button>
      <div v-show="settingsOpen" class="hud-ctrl">
        <div v-if="!compact" class="hc-row">
          <div class="hc-seg" role="group" aria-label="高德镜头预设">
            <button v-for="c in amapCameraPresets" :key="c.key" type="button" :class="{ on: camKey === c.key }" @click="applyCamera(c.key)">{{ c.label }}</button>
          </div>
          <div class="hc-seg">
            <button type="button" :class="{ on: orbiting }" title="自动环绕巡览" @click="orbiting = !orbiting"><Orbit :size="12" />环绕</button>
            <button type="button" title="重置全县视角" @click="resetView"><RotateCcw :size="12" />复位</button>
          </div>
        </div>
        <div class="hc-row">
          <span v-if="!compact" class="hc-note"><Building2 :size="12" />{{ XIAJIN_BUILDING_COUNT.toLocaleString() }} 栋三维白模</span>
          <div class="hc-seg primary" role="group" aria-label="底图切换">
            <button type="button" :class="{ on: mode === 'amap-3d' }" @click="emit('update:mode', 'amap-3d')">三维实景</button>
            <button type="button" :class="{ on: mode === 'amap-sat' }" @click="emit('update:mode', 'amap-sat')">卫星影像</button>
            <button type="button" :class="{ on: mode === 'amap-road' }" @click="emit('update:mode', 'amap-road')">电子路网</button>
            <button type="button" :class="{ on: mode === 'amap-night' }" @click="emit('update:mode', 'amap-night')">暗夜态势</button>
            <button type="button" @click="emit('update:mode', 'offline')">离线沙盘</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.amap-wrap{position:relative;width:100%;height:100%;min-height:420px;overflow:hidden;border-radius:var(--r-md);border:1px solid var(--line);background:var(--map-stage-bg)}
.amap-wrap.fullbleed{border:0;border-radius:0;min-height:100%}
.amap-wrap.compact{min-height:320px}
.amap-canvas{position:absolute;inset:0;width:100%;height:100%;z-index:1;isolation:isolate}
.amap-horizon{position:absolute;left:0;right:0;top:0;height:44px;pointer-events:none;z-index:2;background:linear-gradient(180deg,var(--ck-stage-bg,#EFEAE2) 0%,transparent 100%);opacity:.65}
.amap-wrap.is-dark .amap-horizon{background:linear-gradient(180deg,#0A101C 0%,transparent 100%);opacity:.75}

.amap-loading{position:absolute;inset:0;z-index:8;display:flex;align-items:center;justify-content:center;gap:8px;background:rgba(243,240,235,.82);color:var(--text-2);font-size:13px;font-weight:500;backdrop-filter:blur(4px)}
.amap-wrap.is-dark .amap-loading{background:rgba(10,16,28,.82);color:#DDE6F3}
.spin{animation:spin 1s linear infinite}

.amap-hint{position:absolute;right:12px;top:10px;z-index:5;display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:var(--map-hud-bg);border:1px solid var(--map-hud-border);color:var(--map-hud-ink);font-size:11.5px;font-weight:500;box-shadow:0 2px 8px rgba(0,0,0,.08);backdrop-filter:blur(8px)}
.amap-wrap.is-dark .amap-hint{background:rgba(14,20,32,.86);border-color:rgba(232,204,154,.24);color:#E2E8F0}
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

/* 底部悬浮 HUD（单排左右分布，尽量留出中央三维楼宇沙盘视野） */
.hud-bar{position:absolute;left:10px;right:10px;bottom:20px;z-index:9;display:flex;align-items:flex-end;justify-content:space-between;gap:8px;flex-wrap:wrap;pointer-events:none}
.amap-wrap.fullbleed .hud-bar{left:312px;right:328px;bottom:72px;flex-wrap:nowrap}
.hud-legend,.hud-ctrl{pointer-events:auto}
.hud-legend{display:flex;flex-direction:column;gap:4px;padding:6px 8px;max-width:258px;border-radius:var(--r-sm);background:var(--map-hud-bg);border:1px solid var(--map-hud-border);color:var(--map-hud-ink);box-shadow:0 4px 14px rgba(0,0,0,.10);backdrop-filter:blur(10px)}
.amap-wrap.is-dark .hud-legend{background:rgba(14,20,32,.88);border-color:rgba(232,204,154,.24);color:#E2E8F0}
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
.d-bld{background:#0F766E}.d-bdr{background:#9E2429}.d-heat{background:#EF4444}.d-arc{background:#D97706}.d-rad{background:#F97316}.d-pin{background:#38BDF8}

.hud-ctrl{display:flex;flex-direction:column;align-items:flex-end;gap:5px}
.hc-row{display:flex;align-items:center;gap:4px;flex-wrap:wrap;justify-content:flex-end}
.hc-note{display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--text-2);background:var(--map-hud-bg);padding:2px 7px;border-radius:5px;border:1px solid var(--map-hud-border)}
.amap-wrap.is-dark .hc-note{background:rgba(14,20,32,.84);border-color:rgba(232,204,154,.2);color:#CBD5E1}
.hc-seg{display:inline-flex;align-items:center;padding:2px;gap:2px;border-radius:7px;background:var(--map-hud-bg);border:1px solid var(--map-hud-border);box-shadow:0 4px 12px rgba(0,0,0,.10);backdrop-filter:blur(10px)}
.amap-wrap.is-dark .hc-seg{background:rgba(14,20,32,.88);border-color:rgba(232,204,154,.24)}
.hc-seg button{display:inline-flex;align-items:center;gap:3px;height:23px;padding:0 7px;border-radius:5px;font-size:11px;font-weight:500;color:var(--text-2);transition:all 160ms;white-space:nowrap}
.hc-seg.mood-seg button{padding:0 6px}
.hc-seg button:hover{color:var(--text);background:var(--surface-3)}
.hc-seg button.on{background:var(--red);color:#fff;font-weight:600}
.amap-wrap.is-dark .hc-seg button{color:#C4D2E4}
.amap-wrap.is-dark .hc-seg button:hover{color:#fff;background:rgba(255,255,255,.10)}
.amap-wrap.is-dark .hc-seg button.on{background:#B81C28;color:#FFF8EB;box-shadow:inset 0 0 0 1px rgba(242,207,141,.5)}

/* 自定义高德 Marker 样式：无大框测绘轻注记（精细光点 + 描边文字，悬停/选中时轻亮起） */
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
:deep(.amap-town-pin.lv-high .ap-pt::after){content:"";position:absolute;inset:-4px;border-radius:50%;border:1.2px solid var(--pt);opacity:.62;animation:pinRipple 2.4s ease-out infinite}

:deep(.ap-cnt){position:relative;top:-3px;margin-left:-1px;font-size:9.5px;font-weight:800;line-height:1;font-variant-numeric:tabular-nums;text-shadow:0 0 3px rgba(255,253,249,.98),0 0 5px rgba(255,253,249,.94)}
:deep(.ap-cnt.high){color:#C91519}:deep(.ap-cnt.mid){color:#C8601A}:deep(.ap-cnt.low){color:#9A6E08}
:deep(.amap-town-pin.dark .ap-cnt){text-shadow:0 0 3px rgba(6,10,20,.96),0 0 5px rgba(0,0,0,.92)}
:deep(.amap-town-pin.dark .ap-cnt.high){color:#FCA5A5}:deep(.amap-town-pin.dark .ap-cnt.mid){color:#FDBA74}:deep(.amap-town-pin.dark .ap-cnt.low){color:#FDE047}

/* 悬停态：轻柔磨砂微亮 */
:deep(.amap-town-pin:hover){padding:1.5px 7px 1.5px 5px;background:rgba(255,252,248,.88);border-color:rgba(184,28,40,.38);box-shadow:0 2px 8px rgba(32,18,16,.16);transform:translateY(-1px) scale(1.04);backdrop-filter:blur(4px)}
:deep(.amap-town-pin.dark:hover){background:rgba(14,20,34,.84);border-color:rgba(242,207,141,.5)}
:deep(.amap-town-pin:hover .ap-nm),:deep(.amap-town-pin:hover .ap-cnt){text-shadow:none}

/* 选中态：仅高亮当前 1 个焦点，轻胶囊全称展示 */
:deep(.amap-town-pin.sel){padding:2px 8px 2px 6px;background:rgba(158,20,32,.92);color:#FFF8EB;border-color:rgba(247,217,152,.88);box-shadow:0 3px 12px rgba(140,16,24,.36);transform:scale(1.05)}
:deep(.amap-town-pin.sel.is-edz){background:rgba(15,118,110,.94);border-color:rgba(167,243,208,.9)}
:deep(.amap-town-pin.sel .ap-nm),:deep(.amap-town-pin.sel .ap-cnt){color:#FFF8EB;text-shadow:none}
:deep(.amap-town-pin.sel .ap-cnt){color:#FFE29A;top:-1px;margin-left:1px}
:deep(.amap-town-pin.sel .ap-dot){border-color:#FFF8EB}

/* 县纪委监督中心：精致小印点 + 无框细字（彻底去除大红长框） */
:deep(.amap-hq-pin){display:inline-flex;align-items:center;gap:4px;background:transparent;white-space:nowrap;pointer-events:none}
:deep(.ah-seal){position:relative;width:18px;height:18px;border-radius:50%;background:linear-gradient(135deg,#C91519,#8E1019);border:1.4px solid #F7D998;box-shadow:0 2px 6px rgba(130,12,20,.42);display:inline-flex;align-items:center;justify-content:center;font-family:var(--font-serif);font-size:10px;font-weight:700;color:#FFF6DF;flex:none}
:deep(.ah-seal::after){content:"";position:absolute;inset:-4px;border-radius:50%;border:1px solid rgba(201,21,25,.48);animation:pinRipple 3s ease-out infinite}
:deep(.ah-txt){font-size:10.5px;font-weight:700;letter-spacing:.03em;color:#9B111C;text-shadow:0 0 3px rgba(255,253,249,.98),0 0 6px rgba(255,253,249,.94),0 1px 2px rgba(255,253,249,.96)}
:deep(.amap-hq-pin.dark .ah-txt){color:#F7D998;text-shadow:0 0 3px rgba(6,10,20,.96),0 0 6px rgba(0,0,0,.92)}

@keyframes pinRipple{0%{opacity:.78;transform:scale(.82)}80%{opacity:0;transform:scale(1.85)}100%{opacity:0}}
.map-settings{pointer-events:auto;align-self:flex-end;min-height:36px;padding:6px 12px;border:1px solid var(--map-hud-border);border-radius:8px;background:var(--map-hud-bg);color:var(--map-hud-ink);font-size:13px;white-space:nowrap}.hud-bar{flex-wrap:wrap}.map-settings:hover{border-color:var(--red)}
</style>
