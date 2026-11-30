<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Compass, RotateCcw, Orbit, Layers, Radio } from 'lucide-vue-next'
import AmapXiajin, { type AmapLayerMode } from './AmapXiajin.vue'
import WeatherCanvas from './WeatherCanvas.vue'
import SolarWeatherHud from './SolarWeatherHud.vue'
import RiskPointDrawer from './RiskPointDrawer.vue'
import type { RiskItem } from '@/stores/risk'
import {
  buildFallbackForecast, fetchXiajinWeather,
  type WeatherKind, type WeatherSimMode, type XiajinWeatherForecast,
} from '@/services/weather'
import { isAmapConfigured } from '@/app/amap'
import { towns, divisionLabel } from '@/mock/geo'
import {
  countyOutline, townPolygonsSvg, internalBordersSvg, townLayout, townLabelOffsetLngLat, lngLatToSvg, hqPoint, waterways, trunkRoads, sandtableBlocks,
  cameraPresets, MAP_W, MAP_H,
} from '@/mock/xiajin-map'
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
  legend?: boolean
  initialMode?: MapViewMode
  forceDark?: boolean
  compact?: boolean
  fullbleed?: boolean
  minHeight?: number
  dispatchTowns?: string[]
  townMeta?: Record<string, TownMetaInfo>
}>(), {
  items: () => [],
  legend: true,
  initialMode: '3d',
  forceDark: false,
  compact: false,
  fullbleed: false,
})

const emit = defineEmits<{
  select: [townId: string]
  'focus-risk': [riskId: string]
  'update:mode': [mode: MapViewMode]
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
const is3D = computed(() => viewMode.value === '3d' || (viewMode.value === 'night' && camKey.value !== 'top'))

const camKey = ref('overview')
const settingsOpen = ref(false)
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
const rotX = ref(cameraPresets[0]!.rotateX)
const rotZ = ref(cameraPresets[0]!.rotateZ)
const zoom = ref(cameraPresets[0]!.scale)
const panX = ref(cameraPresets[0]!.tx)
const panY = ref(cameraPresets[0]!.ty)

const layers = ref({ arcs: true, radar: true, infra: true, blocks: true })

function applyCamera(key: string) {
  const p = cameraPresets.find(c => c.key === key) || cameraPresets[0]!
  camKey.value = p.key
  orbiting.value = false
  rotX.value = p.rotateX
  rotZ.value = p.rotateZ
  zoom.value = p.scale
  panX.value = p.tx
  panY.value = p.ty
}

function setMode(m: MapViewMode) {
  viewMode.value = m
  orbiting.value = false
  if (m === 'gov') {
    camKey.value = 'top'
    rotX.value = 0; rotZ.value = 0; zoom.value = 1; panX.value = 0; panY.value = 0
  } else {
    applyCamera('overview')
  }
}

function resetView() {
  if (viewMode.value === 'gov') setMode('gov')
  else applyCamera('overview')
}

// 离线沙盘同步支持点击镇街/经开区平滑飞转居中放大
watch(() => props.selected, id => {
  if (engine.value !== 'offline') return
  orbiting.value = false
  if (!id) {
    resetView()
    return
  }
  const c = cells.value.find(x => x.id === id)
  if (!c) return
  panX.value = Math.round((MAP_W / 2 - c.cx) * 0.72)
  panY.value = Math.round((MAP_H / 2 - c.cy) * 0.72)
  zoom.value = 1.48
  if (viewMode.value !== 'gov') {
    rotX.value = 26
    rotZ.value = 0
  }
})

const dragging = ref(false)
let dragStart = { x: 0, y: 0, rx: 0, rz: 0 }
function onPointerDown(e: PointerEvent) {
  if (viewMode.value === 'gov' || (e.target as HTMLElement).closest('button, .cell')) return
  dragging.value = true
  orbiting.value = false
  dragStart = { x: e.clientX, y: e.clientY, rx: rotX.value, rz: rotZ.value }
  ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
}
function onPointerMove(e: PointerEvent) {
  if (!dragging.value) return
  const dx = e.clientX - dragStart.x
  const dy = e.clientY - dragStart.y
  rotZ.value = Math.max(-24, Math.min(24, dragStart.rz + dx * 0.14))
  rotX.value = Math.max(0, Math.min(48, dragStart.rx - dy * 0.12))
}
function onPointerUp() { dragging.value = false }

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
  if (engine.value === 'offline') void loadOfflineWeather(weatherLocId.value, false)
})
watch(engine, e => {
  if (e === 'offline') void loadOfflineWeather(weatherLocId.value, false)
})
onBeforeUnmount(() => {
  if (orbitTimer) clearInterval(orbitTimer)
})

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
  if (viewMode.value === 'gov') return `perspective(1100px) translate3d(${panX.value}px, ${panY.value}px, 0) rotateX(0deg) rotateZ(0deg) scale(${zoom.value})`
  return `perspective(1050px) translate3d(${panX.value}px, ${panY.value}px, 0) rotateX(${rotX.value.toFixed(1)}deg) rotateZ(${rotZ.value.toFixed(1)}deg) scale(${zoom.value})`
})

const highCount = computed(() => cells.value.filter(c => c.info.level === 'high').length)
const midCount = computed(() => cells.value.filter(c => c.info.level === 'mid').length)

const offlineFocusedId = ref(props.focusedRiskId || '')
watch(() => props.focusedRiskId, id => { offlineFocusedId.value = id || '' })
const offlineFocusedRisk = computed(() => props.items.find(i => i.id === offlineFocusedId.value) || null)
const offlineRiskDots = computed(() => {
  const list = props.selected ? props.items.filter(i => i.town === props.selected) : props.items.filter(i => i.level === 'high').slice(0, 12)
  return list
    .filter(i => i.lngLat)
    .map(i => {
      const [x, y] = lngLatToSvg(i.lngLat!)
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
    :items="items"
    :selected="selected"
    :focused-risk-id="focusedRiskId"
    :mode="amapMode"
    :force-dark="forceDark"
    :compact="compact"
    :fullbleed="fullbleed"
    :legend="legend"
    :dispatch-towns="dispatchTowns"
    :town-meta="townMeta"
    :style="minHeight && !fullbleed ? { height: `${minHeight}px` } : undefined"
    @select="id => emit('select', id)"
    @focus-risk="id => emit('focus-risk', id)"
    @update:mode="onAmapModeChange"
    @fallback="onAmapFallback"
  />

  <!-- 引擎 2：纯本地离线三维/政务沙盘（断网或手动切换时启用） -->
  <div
    v-else
    class="sandtable"
    :class="[`mode-${viewMode}`, { 'is-dark': isDark, compact, fullbleed, dragging }]"
    :style="minHeight ? { minHeight: `${minHeight}px` } : undefined"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
  >
    <div class="st-backdrop" aria-hidden="true" />
    <WeatherCanvas :weather="activeWeather" :is-dark-base="isDark" />
    <div v-if="is3D" class="st-horizon" aria-hidden="true" />

    <SolarWeatherHud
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

    <div v-if="!fullbleed && !compact" class="st-hint">
      <Radio :size="12" class="hint-ic" />
      <span>{{ viewMode === 'gov' ? '离线政务底图' : '离线三维沙盘 · 拖拽旋转' }}</span>
    </div>

    <div v-if="viewMode === 'gov' && !fullbleed" class="st-scale" aria-hidden="true">
      <Compass :size="13" /><span>北</span><i class="sep" /><span class="num">5 km</span>
    </div>

    <div class="st-stage" :style="{ transform: stageTransform }">
      <svg :viewBox="`0 0 ${MAP_W} ${MAP_H}`" role="img" aria-label="夏津县乡镇监督风险沙盘图" @mouseleave="hover = ''">
        <defs>
          <linearGradient :id="`${uid}-l-high`" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#E5464A" stop-opacity=".88" /><stop offset="1" stop-color="#B81C28" stop-opacity=".92" /></linearGradient>
          <linearGradient :id="`${uid}-l-mid`" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F4B266" stop-opacity=".86" /><stop offset="1" stop-color="#DF792B" stop-opacity=".88" /></linearGradient>
          <linearGradient :id="`${uid}-l-low`" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F7E3A1" stop-opacity=".86" /><stop offset="1" stop-color="#E5BD54" stop-opacity=".88" /></linearGradient>
          <linearGradient :id="`${uid}-l-none`" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="var(--map-none-1)" /><stop offset="1" stop-color="var(--map-none-2)" /></linearGradient>
          <linearGradient :id="`${uid}-d-high`" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#DC2626" stop-opacity=".76" /><stop offset="1" stop-color="#7F1D1D" stop-opacity=".88" /></linearGradient>
          <linearGradient :id="`${uid}-d-mid`" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#EA580C" stop-opacity=".68" /><stop offset="1" stop-color="#9A3412" stop-opacity=".82" /></linearGradient>
          <linearGradient :id="`${uid}-d-low`" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#CA8A04" stop-opacity=".56" /><stop offset="1" stop-color="#713F12" stop-opacity=".76" /></linearGradient>
          <linearGradient :id="`${uid}-d-none`" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1E2D45" stop-opacity=".92" /><stop offset="1" stop-color="#121E33" stop-opacity=".95" /></linearGradient>
          <clipPath :id="`${uid}-clip`"><path :d="outlinePath" /></clipPath>
          <filter :id="`${uid}-shadow`" x="-20%" y="-20%" width="140%" height="145%">
            <feDropShadow dx="0" dy="14" stdDeviation="11" :flood-color="isDark ? '#020617' : '#5C2B1E'" :flood-opacity="isDark ? '.68' : '.24'" />
          </filter>
          <filter :id="`${uid}-glow`" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="2" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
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
          <path :d="c.d" :fill="selected === c.id || hover === c.id ? grad(c.info.level) : (isDark ? '#14243D' : '#FBF6EC')" class="cell-poly" />
        </g>

        <g :clip-path="`url(#${uid}-clip)`" pointer-events="none">
          <template v-if="layers.infra">
            <path v-for="w in waterways" :key="w.id" :d="w.d" class="water-base" />
            <path v-for="w in waterways" :key="w.id + '-f'" :d="w.d" class="water-flow" />
            <path v-for="r in trunkRoads" :key="r.id" :d="r.d" class="road-base" />
            <path v-for="r in trunkRoads" :key="r.id + '-f'" :d="r.d" class="road-flow" />
          </template>
          <g v-if="layers.blocks && is3D" class="blocks">
            <g v-for="(b, i) in sandtableBlocks" :key="i">
              <rect :x="b.x" :y="b.y" :width="b.w" :height="b.h" rx="1" :fill="isDark ? (b.edz ? '#114B4A' : b.core ? '#2A4065' : '#1E3150') : (b.edz ? '#8AC5BC' : b.core ? '#CEBFA8' : '#DDD2C1')" opacity=".82" />
              <rect :x="b.x" :y="b.y - b.elev * 0.52" :width="b.w" :height="b.h" rx="1" :fill="isDark ? (b.edz ? '#2E8F85' : b.core ? '#5A85C0' : '#3C5B8A') : (b.edz ? '#E6F6F2' : b.core ? '#FFFDF8' : '#F6F1E7')" :stroke="isDark ? 'rgba(160,205,255,.38)' : 'rgba(130,108,82,.30)'" stroke-width=".55" />
            </g>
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

        <path :d="outlinePath" fill="none" :stroke="isDark ? '#4FD3F2' : 'var(--map-edge)'" stroke-width="2.3" stroke-linejoin="round" opacity=".82" pointer-events="none" />
        <path :d="outlinePath" fill="none" :stroke="isDark ? 'rgba(242,207,141,.5)' : 'rgba(255,244,218,.75)'" stroke-width=".9" stroke-linejoin="round" pointer-events="none" />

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
          v-for="c in cells"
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

        <g class="hq-pin" :transform="`translate(${hqPoint[0]},${hqPoint[1]})`" pointer-events="none">
          <circle r="10.5" class="hq-halo" />
          <circle r="6.2" class="hq-core" />
          <text y="2.6" text-anchor="middle" class="hq-seal">纪</text>
          <text x="-9.5" y="2.6" text-anchor="end" class="hq-text">县纪委</text>
        </g>

        <g
          v-for="pt in offlineRiskDots"
          :key="'rp-' + pt.item.id"
          class="offline-risk-pt"
          :class="{ sel: offlineFocusedId === pt.item.id }"
          :transform="`translate(${pt.x.toFixed(1)},${pt.y.toFixed(1)})`"
          @click.stop="selectOfflineRisk(pt.item)"
        >
          <circle r="6.5" class="orp-ring" />
          <circle r="3.4" class="orp-dot" />
          <title>{{ pt.item.village || pt.item.siteName }} · {{ pt.item.title }}</title>
        </g>
      </svg>
    </div>

    <RiskPointDrawer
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

    <div v-if="legend" class="hud-bar">
      <div class="hud-legend">
        <div class="hl-head">
          <strong>监督态势 · 风险分级</strong>
          <span class="num">红警镇街 {{ highCount }} · 橙警镇街 {{ midCount }}</span>
        </div>
        <div class="hl-ramp">
          <span title="镇街疑点数量达到 5 条及以上"><i class="h" />红 ≥5 条</span>
          <span><i class="m" />橙 3–4 条</span>
          <span><i class="l" />黄 1–2 条</span>
          <span><i class="n" />平稳</span>
        </div>
        <div v-if="!compact && settingsOpen" class="hl-layers">
          <button type="button" :class="{ on: layers.arcs }" @click="layers.arcs = !layers.arcs"><i class="d-arc" />督办光轨</button>
          <button type="button" :class="{ on: layers.radar }" @click="layers.radar = !layers.radar"><i class="d-rad" />预警雷达</button>
          <button type="button" :class="{ on: layers.infra }" @click="layers.infra = !layers.infra"><i class="d-inf" />水系干道</button>
          <button v-if="is3D" type="button" :class="{ on: layers.blocks }" @click="layers.blocks = !layers.blocks"><i class="d-blk" />聚落白模</button>
        </div>
      </div>

      <button type="button" class="map-settings" :aria-expanded="settingsOpen" @click.stop="settingsOpen = !settingsOpen">{{ settingsOpen ? '收起设置' : '地图设置' }}</button>
      <div v-show="settingsOpen" class="hud-ctrl">
        <div v-if="!compact && viewMode !== 'gov'" class="hc-row">
          <div class="hc-seg" role="group" aria-label="视角预设">
            <button v-for="c in cameraPresets" :key="c.key" type="button" :class="{ on: camKey === c.key }" @click="applyCamera(c.key)">{{ c.label }}</button>
          </div>
          <div class="hc-seg">
            <button type="button" :class="{ on: orbiting }" title="自动环绕巡览" @click="orbiting = !orbiting"><Orbit :size="12" />环绕</button>
            <button type="button" title="重置视角" @click="resetView"><RotateCcw :size="12" />复位</button>
          </div>
        </div>
        <div class="hc-row modes">
          <span v-if="!compact" class="hc-note"><Layers :size="12" />离线示意底图</span>
          <div class="hc-seg primary" role="group" aria-label="底图模式">
            <button v-if="isAmapConfigured && !amapFailed" type="button" @click="engine = 'amap'">高德实景</button>
            <button type="button" :class="{ on: viewMode === '3d' }" @click="setMode('3d')">三维沙盘</button>
            <button type="button" :class="{ on: viewMode === 'gov' }" @click="setMode('gov')">政务沙盘</button>
            <button type="button" :class="{ on: viewMode === 'night' }" @click="setMode('night')">暗夜态势</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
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

.st-stage{position:relative;z-index:1;width:100%;padding:18px 14px 96px;transition:transform 460ms var(--ease),filter 320ms var(--ease);transform-origin:center 52%}
.sandtable.dragging .st-stage{transition:none}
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
.edz-poly{fill:rgba(15,118,110,.08);stroke:rgba(15,118,110,.78);stroke-width:1.15;stroke-dasharray:3 2.4;stroke-linejoin:round;transition:fill 180ms,stroke 180ms}
.edz-cell.hov .edz-poly,.edz-cell.sel .edz-poly{fill:rgba(15,118,110,.20);stroke:#0F766E;stroke-width:1.6}
.sandtable.is-dark .edz-poly{fill:rgba(52,211,153,.10);stroke:rgba(52,211,153,.78)}
.sandtable.is-dark .edz-cell.hov .edz-poly,.sandtable.is-dark .edz-cell.sel .edz-poly{fill:rgba(52,211,153,.24);stroke:#6EE7B7}

.water-base{fill:none;stroke:var(--map-water);stroke-width:4.2;stroke-linecap:round;opacity:.42}
.water-flow{fill:none;stroke:#E0F4FF;stroke-width:1.2;stroke-linecap:round;stroke-dasharray:6 10;opacity:.75;animation:flowDash 6.5s linear infinite}
.road-base{fill:none;stroke:var(--map-road);stroke-width:1.8;stroke-linecap:round;opacity:.48}
.road-flow{fill:none;stroke:rgba(255,244,216,.85);stroke-width:.9;stroke-dasharray:4 12;opacity:.65;animation:flowDash 5.2s linear infinite}
.sandtable.is-dark .water-base{stroke:#2563EB;opacity:.38}
.sandtable.is-dark .water-flow{stroke:#67E8F9;opacity:.65}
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

.hq-halo{fill:rgba(184,28,40,.16);stroke:rgba(184,28,40,.48);stroke-width:.9;transform-box:fill-box;transform-origin:center;animation:radarPulse 3s ease-out infinite}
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
.hud-legend{display:flex;flex-direction:column;gap:5px;padding:7px 10px;border-radius:var(--r-sm);background:var(--map-hud-bg);border:1px solid var(--map-hud-border);color:var(--map-hud-ink);box-shadow:0 4px 14px rgba(0,0,0,.08);backdrop-filter:blur(10px)}
.sandtable.is-dark .hud-legend{background:rgba(14,20,32,.86);border-color:rgba(232,204,154,.20);color:#E2E8F0}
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
.hc-seg{display:inline-flex;align-items:center;padding:2px;gap:2px;border-radius:7px;background:var(--map-hud-bg);border:1px solid var(--map-hud-border);box-shadow:0 4px 12px rgba(0,0,0,.08);backdrop-filter:blur(10px)}
.sandtable.is-dark .hc-seg{background:rgba(14,20,32,.86);border-color:rgba(232,204,154,.22)}
.hc-seg button{display:inline-flex;align-items:center;gap:3px;height:23px;padding:0 8px;border-radius:5px;font-size:11px;font-weight:500;color:var(--text-2);transition:all 160ms}
.hc-seg button:hover{color:var(--text);background:var(--surface-3)}
.hc-seg button.on{background:var(--red);color:#fff;font-weight:600}
.sandtable.is-dark .hc-seg button{color:#B8C7DC}
.sandtable.is-dark .hc-seg button:hover{color:#fff;background:rgba(255,255,255,.10)}
.sandtable.is-dark .hc-seg button.on{background:#B81C28;color:#FFF8EB;box-shadow:inset 0 0 0 1px rgba(242,207,141,.5)}

@keyframes flowDash{from{stroke-dashoffset:48}to{stroke-dashoffset:0}}
@keyframes radarPulse{0%{opacity:.85;transform:scale(.65)}75%{opacity:0;transform:scale(2.1)}100%{opacity:0}}
@media(prefers-reduced-motion:reduce){.water-flow,.road-flow,.arc-flow,.radar-pulse,.hq-halo{animation:none}}
@media(max-width:1100px){.sandtable.fullbleed .st-stage{padding:80px 24px 80px}}
.map-settings{pointer-events:auto;align-self:flex-end;min-height:32px;padding:5px 11px;border:1px solid var(--map-hud-border);border-radius:8px;background:var(--map-hud-bg);color:var(--map-hud-ink);font-size:12px;font-weight:600;white-space:nowrap;backdrop-filter:blur(10px);transition:all 160ms}.hud-bar{flex-wrap:wrap}.map-settings:hover{border-color:var(--red);color:var(--red)}
.sandtable.is-dark .map-settings{background:rgba(14,20,32,.90);border-color:rgba(242,207,141,.30);color:#E5EDF8}
.sandtable.is-dark .map-settings:hover{border-color:#F2CF8D;color:#F2CF8D}
.offline-risk-pt{cursor:pointer}.orp-ring{fill:rgba(225,29,72,.2);stroke:#E11D48;stroke-width:.9}.orp-dot{fill:#E11D48;stroke:#FFF7E6;stroke-width:1}.offline-risk-pt.sel .orp-dot{fill:#F59E0B;r:4.5}
</style>
