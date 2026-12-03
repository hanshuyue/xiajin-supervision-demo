<script setup lang="ts">
import './cockpit-layout.css'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useMapScope } from '@/app/useMapScope'
import MapIssuePanel from '@/charts/MapIssuePanel.vue'
import RiskPointDrawer from '@/charts/RiskPointDrawer.vue'
import {
  ArrowRight, Play, Pause, Moon, Sun, Maximize2, Minimize2, Palette,
  Inbox, Siren, ShieldAlert, ClipboardList, AlarmClock, Scale,
  Bot, Radio, Building2, ChevronRight, ChevronLeft, Sparkles, Compass, PanelLeftClose, PanelLeftOpen, X, MapPin, Crosshair,
} from 'lucide-vue-next'
import BrandMark from '@/app/BrandMark.vue'
import DemoGuideBar from '@/app/DemoGuideBar.vue'
import TownHeatMap, { type MapViewMode, type TownMetaInfo } from '@/charts/TownHeatMap.vue'
import TownStrip from '@/charts/TownStrip.vue'
import { theme, themes, applyTheme } from '@/app/theme'
import { useSystemStore } from '@/stores/system'
import { useCluesStore } from '@/stores/clues'
import { useSupervisionStore } from '@/stores/supervision'
import { useBankFlowStore } from '@/stores/bankflow'
import { useInspectionStore } from '@/stores/inspection'
import { useCasesStore } from '@/stores/cases'
import { useArchiveStore } from '@/stores/outreach'
import { useOpinionStore } from '@/stores/opinion'
import { useRiskStore, domainColors } from '@/stores/risk'
import { aggregateByTown } from '@/engines/supervision'
import { towns, townName, divisionLabel, xiajinProfile } from '@/mock/geo'
import { archivedWeekly } from '@/mock/clues'
import { addDays } from '@/engines/deadline'
import { today, businessDateLabel } from '@/stores/persist'
import { moduleOf } from '@/app/modules'

const router = useRouter()
const system = useSystemStore()
const clues = useCluesStore()
const sup = useSupervisionStore()
const insp = useInspectionStore()
const cs = useCasesStore()
const opinion = useOpinionStore()
useBankFlowStore(); useArchiveStore()
const risk = useRiskStore()

// 大屏状态：汇报叙事态/日常调度态、宣瓷浅色/漆黑鎏金深色大屏、纯图展开、领域联动、五章自动巡演
const cockpitMode = ref<'brief' | 'dispatch'>('brief')
const darkScreen = ref(theme.value === 'dark')
watch(theme, t => { darkScreen.value = t === 'dark' })
const mapMode = ref<MapViewMode>(darkScreen.value ? 'night' : '3d')
watch(darkScreen, d => {
  if (d) mapMode.value = 'night'
  else if (mapMode.value === 'night') mapMode.value = '3d'
})

const { town: selectedTown, focus: focusedRiskId, village: selectedVillage, selectTown, selectVillage } = useMapScope()
const focusedItem = computed(() => risk.items.find(i => i.id === focusedRiskId.value) || null)
watch(focusedItem, item => { if (!item) return; if (item.town) selectedTown.value = item.town; selectedVillage.value = item.village || '' })
const selectedDomain = ref('')
const chapter = ref(0)
const touring = ref(false)
const tourTick = ref(0)
const pureMap = ref(false)
watch([selectedTown, focusedRiskId], ([town, focus]) => { if (town || focus) pureMap.value = false })
const themePop = ref(false)
const topOverlayRef = ref<HTMLElement | null>(null)
const stageRef = ref<HTMLElement | null>(null)
const bottomDockRef = ref<HTMLElement | null>(null)
let bottomObserver: ResizeObserver | undefined
watch(bottomDockRef, element => {
  bottomObserver?.disconnect()
  if (!element || typeof ResizeObserver === 'undefined') return
  bottomObserver = new ResizeObserver(() => {
    const stage = stageRef.value
    if (stage) {
      stage.style.setProperty('--ck-attribution-bottom', `${stage.getBoundingClientRect().bottom - element.getBoundingClientRect().top + 8}px`)
      const strip = element.querySelector('.ck-bottom-strip')
      if (strip) stage.style.setProperty('--ck-strip-height', `${strip.getBoundingClientRect().height}px`)
    }
  })
  bottomObserver.observe(element)
}, { flush: 'post' })
let topObserver: ResizeObserver | undefined
watch(topOverlayRef, element => {
  topObserver?.disconnect()
  if (!element || typeof ResizeObserver === 'undefined') return
  topObserver = new ResizeObserver(() => {
    const stage = stageRef.value
    if (stage) stage.style.setProperty('--ck-map-top', `${element.getBoundingClientRect().bottom - stage.getBoundingClientRect().top + 14}px`)
  })
  topObserver.observe(element)
}, { flush: 'post' })
const rightTab = ref<'linkage' | 'opinion'>('linkage')
const isFs = ref(false)

function setCockpitMode(m: 'brief' | 'dispatch') {
  cockpitMode.value = m
  pureMap.value = false
}

function stepChapter(delta: number) {
  chapter.value = (chapter.value + delta + chapters.length) % chapters.length
  tourTick.value++
}

// 实时时钟
const nowClock = ref('')
const nowDate = ref('')
function tick() {
  const d = new Date()
  nowClock.value = d.toTimeString().slice(0, 8)
  nowDate.value = `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`
}
let clockTimer: number | null = null
let tourTimer: number | null = null
onMounted(() => {
  tick()
  clockTimer = window.setInterval(tick, 1000)
  document.addEventListener('fullscreenchange', syncFs)
  document.addEventListener('click', closePop)
})
onBeforeUnmount(() => {
  topObserver?.disconnect()
  bottomObserver?.disconnect()
  if (kpiRaf) window.cancelAnimationFrame(kpiRaf)
  if (clockTimer) clearInterval(clockTimer)
  if (tourTimer) clearInterval(tourTimer)
  document.removeEventListener('fullscreenchange', syncFs)
  document.removeEventListener('click', closePop)
})
function syncFs() { isFs.value = Boolean(document.fullscreenElement) }
function closePop(e: MouseEvent) { if (!(e.target as HTMLElement).closest('.ck-theme-wrap')) themePop.value = false }
function toggleFs() {
  if (!document.fullscreenElement) void document.documentElement.requestFullscreen?.()
  else void document.exitFullscreen?.()
}

// 五章汇报叙事（各章自动联动过滤中心高德地图与研判摘要）
const chapters = [
  { key: 'all', title: '全域监督总览', domains: [] as string[] },
  { key: 'towns', title: '镇街全域体检', domains: [] as string[] },
  { key: 'campaign', title: '集中整治穿透', domains: ['三资管理', '惠民资金', '信访线索'] },
  { key: 'inspect', title: '招投公务巡察', domains: ['工程招投标', '公务支出', '巡察问题'] },
  { key: 'linkage', title: '县乡联动舆情', domains: ['信访线索', '涉纪舆情'] },
]

watch(touring, on => {
  if (tourTimer) { clearInterval(tourTimer); tourTimer = null }
  if (!on) return
  tourTick.value++
  tourTimer = window.setInterval(() => {
    chapter.value = (chapter.value + 1) % chapters.length
    tourTick.value++
  }, 6000)
})

watch(chapter, idx => {
  selectedDomain.value = ''
  if (idx === 1 && !selectedTown.value && topTowns.value[0]) {
    selectTown(topTowns.value[0].id)
  } else if (idx !== 1 && !touring.value && !focusedRiskId.value) {
    selectTown('')
  }
  if (idx === 4) rightTab.value = 'opinion'
  else if (idx === 0) rightTab.value = 'linkage'
})

// 按章节 + 左侧领域环形图点击联合过滤风险数据（100% 绑定实时业务仓库）
const chapterItems = computed(() => {
  const doms = chapters[chapter.value]?.domains || []
  return risk.active.filter(i => {
    if (selectedDomain.value && i.domain !== selectedDomain.value) return false
    return !doms.length || doms.includes(i.domain)
  })
})
const scopedItems = computed(() => selectedTown.value ? chapterItems.value.filter(i => i.town === selectedTown.value) : chapterItems.value)
const mapHeat = computed(() => aggregateByTown(chapterItems.value))

// 每个乡镇的研判元信息
const townMeta = computed<Record<string, TownMetaInfo>>(() => {
  const out: Record<string, TownMetaInfo> = {}
  for (const t of towns) {
    const list = chapterItems.value.filter(i => i.town === t.id)
    const domainCount: Record<string, number> = {}
    for (const x of list) domainCount[x.domain] = (domainCount[x.domain] || 0) + 1
    const topDomain = Object.entries(domainCount).sort((a, b) => b[1] - a[1])[0]?.[0]
    const overdue = clues.list.filter(c => c.town === t.id && !c.state.done && !c.state.invalid && c.dl.state === '已超期').length
    out[t.id] = { overdue, pending: list.filter(x => x.status === 'open').length, topDomain }
  }
  return out
})

// 选中乡镇浮窗体检数据
const spotlightTown = computed(() => {
  if (!selectedTown.value) return null
  const t = towns.find(x => x.id === selectedTown.value)
  if (!t) return null
  const list = chapterItems.value.filter(i => i.town === t.id)
  const info = mapHeat.value[t.id] || { count: 0, level: null }
  const meta = townMeta.value[t.id]
  return {
    ...t,
    level: info.level,
    total: list.length,
    high: list.filter(x => x.level === 'high').length,
    mid: list.filter(x => x.level === 'mid').length,
    low: list.filter(x => x.level === 'low').length,
    overdue: meta?.overdue || 0,
    topDomain: meta?.topDomain || '暂无高发领域',
  }
})

// 督办光轨目标乡镇：高风险或有超期交办件的乡镇
const dispatchTowns = computed(() => {
  const ids = new Set<string>()
  for (const t of towns) {
    if (mapHeat.value[t.id]?.level === 'high' || (townMeta.value[t.id]?.overdue || 0) > 0) ids.add(t.id)
  }
  return [...ids]
})

// 核心 6 KPI（与当前章节/镇街范围严格同口径）
const pendingClues = computed(() => clues.list.filter(c => !c.state.done && !c.state.invalid && !c.state.mergedInto && (!selectedTown.value || c.town === selectedTown.value)))
const openScopedCount = computed(() => scopedItems.value.filter(x => x.status === 'open').length)
const highRiskCount = computed(() => scopedItems.value.filter(x => x.level === 'high').length)
const doingTasks = computed(() => system.tasks.filter(t => t.status === '处理中'))
const doneTasks = computed(() => system.tasks.filter(t => t.status === '已完成'))
const overdueTotal = computed(() => system.overdue.length + clues.list.filter(c => c.dl.state === '已超期' && !c.state.done && !c.state.invalid).length)

const kpis = computed(() => [
  { label: '待处置线索', value: pendingClues.value.length, unit: '条', sub: `高价值 ${pendingClues.value.filter(c => c.grading.highValue).length} 条`, tone: '#B81C28', icon: Inbox, to: '/clues/ledger' },
  { label: '预警疑点总数', value: scopedItems.value.length, unit: '条', sub: `待研判 ${openScopedCount.value} 条`, tone: '#687D7A', icon: Siren, to: '/supervision/riskmap' },
  { label: '红色疑点总数', value: highRiskCount.value, unit: '条', sub: `橙色 ${scopedItems.value.filter(x => x.level === 'mid').length} 条`, tone: '#DC2626', icon: ShieldAlert, to: '/supervision/riskmap' },
  { label: '全县办理任务', value: doingTasks.value.length, unit: '项', sub: `已办结 ${doneTasks.value.length} 项`, tone: '#687D7A', icon: ClipboardList, to: '/home/tasks' },
  { label: '全县超期督办', value: overdueTotal.value, unit: '项', sub: `任务超期 ${system.overdue.length} 项`, tone: '#C8601A', icon: AlarmClock, to: '/clues/linkage' },
  { label: '全县在办案卷', value: cs.cases.length, unit: '件', sub: `巡察问题 ${insp.issues.length} 项`, tone: '#687D7A', icon: Scale, to: '/cases/evidence' },
])

// 平稳 400ms 等宽数字滚动（支持 prefers-reduced-motion 自动直达）
const displayKpiValues = ref<number[]>(kpis.value.map(k => k.value))
let kpiRaf = 0
watch(() => kpis.value.map(k => k.value), targets => {
  if (kpiRaf) { window.cancelAnimationFrame(kpiRaf); kpiRaf = 0 }
  const reduced = typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  if (reduced || typeof window.requestAnimationFrame !== 'function') {
    displayKpiValues.value = [...targets]
    return
  }
  const from = displayKpiValues.value.length === targets.length ? [...displayKpiValues.value] : targets.map(() => 0)
  const start = performance.now()
  const duration = 400
  const tickRoll = (now: number) => {
    const p = Math.min(1, (now - start) / duration)
    const eased = 1 - Math.pow(1 - p, 3)
    displayKpiValues.value = targets.map((to, i) => Math.round((from[i] ?? 0) + (to - (from[i] ?? 0)) * eased))
    if (p < 1) kpiRaf = window.requestAnimationFrame(tickRoll)
    else kpiRaf = 0
  }
  kpiRaf = window.requestAnimationFrame(tickRoll)
}, { immediate: true })

// 单行专题研判摘要
const chapterBrief = computed(() => {
  const highT = Object.values(mapHeat.value).filter(x => x.level === 'high').length
  const midT = Object.values(mapHeat.value).filter(x => x.level === 'mid').length
  if (selectedTown.value) {
    const nm = townName(selectedTown.value)
    const meta = townMeta.value[selectedTown.value]
    return `${nm}当前归集疑点线索 ${scopedItems.value.length} 条（红色 ${highRiskCount.value} 条）${meta?.topDomain ? `，高发领域为「${meta.topDomain}」` : ''}${meta?.overdue ? `，存在 ${meta.overdue} 件超期督办件需优先跟进` : '，办理进度总体可控'}。`
  }
  if (selectedDomain.value) {
    return `当前聚焦「${selectedDomain.value}」专项穿透：全县共识别 ${chapterItems.value.length} 条有效疑点，涉及红色预警乡镇 ${highT} 个、橙色 ${midT} 个。`
  }
  const mapText = [
    `全县 10 镇 2 乡 2 个街道和 1 个省级经济开发区（${xiajinProfile.villagesCount} 行政村、${xiajinProfile.communitiesCount} 社区）归集有效疑点 ${chapterItems.value.length} 条，红警镇街 ${highT} 个、橙警镇街 ${midT} 个。`,
    `按 10 镇 2 乡 2 街道 1 省级经开区横向体检：${topTowns.value[0]?.name || '东李镇'}、${topTowns.value[1]?.name || '双庙镇'}疑点集中，点击镇街进入区域问题清单。`,
    `集中整治聚焦农村集体“三资”、惠民资金与群众身边信访，已穿透识别 ${chapterItems.value.length} 条线索疑点，形成核查闭环。`,
    `工程招投标围串标、公务支出异常与巡察台账阅卷共沉淀 ${chapterItems.value.length} 条风险信号，支持一键转核查任务并留痕。`,
    `县乡联动交办覆盖 10 镇 2 乡 2 个街道及经开区，当前超期督办 ${overdueTotal.value} 项，涉纪舆情待研判苗头 ${opinion.pendingTopics.length} 项。`,
  ]
  return mapText[chapter.value] || mapText[0]
})

// 左侧栏数据：领域构成（始终基于未按单领域过滤的基数，便于自由点选切换）
const domainBaseItems = computed(() => {
  const doms = chapters[chapter.value]?.domains || []
  return risk.active.filter(i => (!doms.length || doms.includes(i.domain)) && (!selectedTown.value || i.town === selectedTown.value))
})
const domainList = computed(() => {
  const total = Math.max(1, domainBaseItems.value.length)
  return Object.keys(domainColors)
    .map(label => {
      const value = domainBaseItems.value.filter(i => i.domain === label).length
      return { label, value, pct: Math.round((value / total) * 100), color: domainColors[label]! }
    })
    .filter(x => x.value > 0)
    .sort((a, b) => b.value - a.value)
})

const donutArcs = computed(() => {
  let acc = 0
  const sum = Math.max(1, domainList.value.reduce((s, d) => s + d.value, 0))
  const R = 35, r = 24
  return domainList.value.map(item => {
    const a0 = (acc / sum) * Math.PI * 2 - Math.PI / 2
    acc += item.value
    const a1 = (acc / sum) * Math.PI * 2 - Math.PI / 2 - 0.016
    const big = a1 - a0 > Math.PI ? 1 : 0
    const pt = (a: number, rad: number) => `${(40 + rad * Math.cos(a)).toFixed(1)},${(40 + rad * Math.sin(a)).toFixed(1)}`
    return { ...item, d: `M${pt(a0, R)}A${R},${R} 0 ${big} 1 ${pt(a1, R)}L${pt(a1, r)}A${r},${r} 0 ${big} 0 ${pt(a0, r)}Z` }
  })
})

function toggleDomain(label: string) {
  selectedDomain.value = selectedDomain.value === label ? '' : label
}

const campaignBars = computed(() => [
  { label: '农村集体“三资”', domain: '三资管理', color: '#C91519', to: '/supervision/assets' },
  { label: '惠民惠农资金', domain: '惠民资金', color: '#DF792B', to: '/supervision/subsidy' },
  { label: '群众身边信访', domain: '信访线索', color: '#237853', to: '/clues/grading' },
].map(f => {
  const list = risk.items.filter(i => i.domain === f.domain)
  const done = list.filter(i => i.status !== 'open').length
  return { ...f, total: list.length, done, pct: list.length ? Math.round((done / list.length) * 100) : 0 }
}))

const topTowns = computed(() => towns
  .map(t => ({ id: t.id, name: t.kind === '开发区' ? '夏津经开区' : t.name, ...(mapHeat.value[t.id] || { count: 0, level: null }) }))
  .filter(t => t.count > 0)
  .sort((a, b) => b.count - a.count)
  .slice(0, 5))

const aiWork = computed(() => {
  const parsed = clues.list.length
  const findings = sup.all.length + insp.findings.length
  const read = insp.readIds.length
  const generated = system.audit.filter(a => a.action === '生成').length
  const hours = Math.round(parsed * 0.5 + findings * 1 + read * 0.75 + generated * 1)
  return { parsed, findings, read, generated, hours }
})

// 右侧栏数据：办结率仪表弧、8 周微趋势、重点任务/预警、县乡联动/涉纪舆情双签
const closureRate = computed(() => {
  const all = system.tasks.length
  if (!all) return 100
  return Math.round((doneTasks.value.length / all) * 100)
})
const gaugeArc = computed(() => {
  const pct = Math.min(100, Math.max(0, closureRate.value)) / 100
  const circ = Math.PI * 30
  return { dash: `${(circ * pct).toFixed(1)} ${circ.toFixed(1)}` }
})

const sparkPath = computed(() => {
  const weeks = Array.from({ length: 8 }, (_, i) => addDays(today(), -7 * (7 - i)))
  const inW = (d: string | undefined, w: string) => !!d && d > addDays(w, -7) && d <= w
  const s1 = weeks.map(w => (archivedWeekly[w]?.[0] || 0) + clues.list.filter(c => inW(c.receivedAt, w)).length)
  const s2 = weeks.map(w => (archivedWeekly[w]?.[1] || 0) + system.tasks.filter(t => inW(t.createdAt.slice(0, 10), w)).length)
  const max = Math.max(4, ...s1, ...s2)
  const line = (vals: number[]) => vals.map((v, i) => `${i ? 'L' : 'M'}${(6 + i * 34).toFixed(1)},${(44 - (v / max) * 34).toFixed(1)}`).join('')
  return { l1: line(s1), l2: line(s2), a1: `${line(s1)}L244,46L6,46Z` }
})

const urgentList = computed(() => {
  if (selectedTown.value) {
    // 优先交错展示不同领域的高危疑点，点击直接穿透地图定位
    const sorted = [...scopedItems.value].sort((a, b) => ({ high: 0, mid: 1, low: 2 }[a.level] - { high: 0, mid: 1, low: 2 }[b.level]))
    const picked: typeof sorted = []
    const seenDom = new Set<string>()
    for (const item of sorted) {
      if (!seenDom.has(item.domain)) {
        seenDom.add(item.domain)
        picked.push(item)
      }
      if (picked.length >= 4) break
    }
    for (const item of sorted) {
      if (picked.length >= 4) break
      if (!picked.some(p => p.id === item.id)) picked.push(item)
    }
    return picked.map(i => ({
      id: i.id, title: i.title, sub: `${i.village || townName(selectedTown.value)} · ${i.domain}`,
      tag: i.processStage || (i.status === 'confirmed' ? '已转核查' : '待研判'), tone: i.level === 'high' ? 'high' : 'mid', to: i.to, canFocus: true,
    }))
  }
  return [...doingTasks.value]
    .sort((a, b) => a.deadline.localeCompare(b.deadline))
    .slice(0, 4)
    .map(t => ({
      id: t.id, title: t.title, sub: `${moduleOf(t.module)?.short || '核查'} · ${t.assignee} · 限 ${t.deadline.slice(5)}`,
      tag: t.deadline < today() ? '已超期' : '办理中', tone: t.deadline < today() ? 'high' : 'mid', to: `/home/tasks?id=${t.id}`, canFocus: false,
    }))
})

const linkagePreview = computed(() => clues.list
  .filter(c => !c.state.done && !c.state.invalid && !c.state.mergedInto && (!selectedTown.value || c.town === selectedTown.value))
  .sort((a, b) => a.dl.left - b.dl.left)
  .slice(0, 2))

const opinionPreview = computed(() => opinion.activeTopics.slice(0, 2))
const activeThemeMeta = computed(() => themes.find(t => t.key === theme.value) || themes[0]!)
</script>

<template>
  <div class="cockpit" :class="{ 'ck-dark': darkScreen, 'mode-dispatch': cockpitMode === 'dispatch', 'pure-map': pureMap, 'map-selection': selectedTown || focusedRiskId }">
    <!-- 顶栏：居中礼仪牌匾 + 双态/纯图/联动 + 配色/巡演/深浅大屏/工作台 -->
    <header class="ck-head">
      <div class="ck-hl">
        <div class="ck-seg">
          <button type="button" :class="{ on: cockpitMode === 'brief' && !pureMap }" @click="setCockpitMode('brief')">汇报叙事态</button>
          <button type="button" :class="{ on: cockpitMode === 'dispatch' && !pureMap }" @click="setCockpitMode('dispatch')">日常调度态</button>
        </div>
        <button type="button" class="ck-btn" :class="{ on: pureMap }" @click="pureMap = !pureMap">
          <component :is="pureMap ? PanelLeftOpen : PanelLeftClose" :size="13" />{{ pureMap ? '展开双栏' : '纯图模式' }}
        </button>
        <button type="button" class="ck-btn" @click="router.push('/supervision/riskmap')"><Compass :size="13" />风险一张图</button>
        <button type="button" class="ck-btn hide-md" @click="router.push('/clues/linkage')"><Building2 :size="13" />县乡联动 <b class="num">{{ overdueTotal }}</b></button>
      </div>

      <div class="ck-plaque">
        <BrandMark :size="26" />
        <span class="serif">夏津县纪检监察 · 智能监督大屏驾驶舱</span>
      </div>

      <div class="ck-hr">
        <DemoGuideBar :dark="darkScreen" cockpit inline />
        <button type="button" class="ck-btn" :class="{ on: touring }" @click="touring = !touring">
          <component :is="touring ? Pause : Play" :size="13" />{{ touring ? '停止巡演' : '五章巡演' }}
        </button>
        <button type="button" class="ck-btn" :class="{ on: darkScreen }" @click="darkScreen = !darkScreen">
          <component :is="darkScreen ? Sun : Moon" :size="13" />{{ darkScreen ? '宣瓷浅色' : '深色大屏' }}
        </button>
        <div class="ck-theme-wrap">
          <button type="button" class="ck-btn" @click="themePop = !themePop">
            <i class="sw" :style="{ background: `linear-gradient(135deg, ${activeThemeMeta.swatch[0]} 0 55%, ${activeThemeMeta.swatch[1]} 55%)` }" />
            配色
          </button>
          <div v-if="themePop" class="ck-tpop">
            <p><Palette :size="12" />切换 6 套政务配色</p>
            <div>
              <button v-for="t in themes" :key="t.key" type="button" :class="{ on: theme === t.key }" @click="applyTheme(t.key); themePop = false">
                <i :style="{ background: `linear-gradient(135deg, ${t.swatch[0]} 0 55%, ${t.swatch[1]} 55%)` }" />{{ t.name }}
              </button>
            </div>
          </div>
        </div>
        <div class="ck-clock hide-md">
          <strong class="num">{{ nowClock }}</strong>
          <span>{{ nowDate }}</span>
        </div>
        <button type="button" class="ck-wb" @click="router.push('/home/dashboard')">管理工作台 <ArrowRight :size="14" /></button>
        <button type="button" class="ck-icon" :title="isFs ? '退出全屏' : '全屏大屏演示'" @click="toggleFs">
          <component :is="isFs ? Minimize2 : Maximize2" :size="15" />
        </button>
      </div>
    </header>

    <!-- 主舞台：底层全幅高德实景地图居中铺满 + 四角金韵景框 + 左/中/右悬浮面板 -->
    <main ref="stageRef" class="ck-stage">
      <div class="ck-map-layer">
        <TownHeatMap
          :data="mapHeat"
          :items="chapterItems"
          :selected="selectedTown"
          :focused-risk-id="focusedRiskId"
          :initial-mode="mapMode"
          :force-dark="darkScreen"
          :dispatch-towns="dispatchTowns"
          :town-meta="townMeta"
          hud-target="#cockpit-map-tools"
          weather-target="#cockpit-weather"
          fullbleed
          :show-detail="false"
          :selected-village="selectedVillage"
          @select-village="selectVillage"
          @select="selectTown"
          @focus-risk="id => focusedRiskId = id"
          @update:mode="m => mapMode = m"
        />
      </div>

      <!-- 中央地图四角指挥景框装饰 -->
      <div class="ck-reticle" aria-hidden="true">
        <i class="tl" /><i class="tr" /><i class="bl" /><i class="br" />
      </div>

      <!-- 中央顶部：6 项核心 KPI + 五章叙事切换（带巡演光条） + 单行专题研判 -->
      <section ref="topOverlayRef" class="ck-top-overlay" aria-label="核心监督指标与五章叙事">
        <div class="ck-kpis">
          <RouterLink v-for="(k, ki) in kpis" :key="k.label" :to="k.to" :title="`${k.label}：${k.value}${k.unit}；${k.sub}；按当前专题范围统计`" class="ck-kpi" :style="{ '--kpi-tone': k.tone }">
            <div class="k-head"><span class="k-ic"><component :is="k.icon" :size="12" /></span><span>{{ k.label }}</span><ChevronRight :size="11" class="k-ar" /></div>
            <strong class="num">{{ displayKpiValues[ki] ?? k.value }}<small>{{ k.unit }}</small></strong>
            <span class="k-sub">{{ k.sub }}</span>
          </RouterLink>
        </div>

        <nav class="ck-chapters" aria-label="五章汇报叙事">
          <button
            v-for="(ch, idx) in chapters"
            :key="ch.key"
            type="button"
            :class="{ on: chapter === idx }"
            @click="chapter = idx; touring = false"
          >
            <span>{{ ch.title }}</span>
            <i v-if="touring && chapter === idx" :key="tourTick" class="ch-prog" aria-hidden="true" />
          </button>
        </nav>

        <div class="ck-brief">
          <span class="cb-tag" :title="businessDateLabel()"><Sparkles :size="11" />{{ touring ? `巡演 ${chapter + 1}/5` : '专题研判' }}</span>
          <div v-if="touring" class="cb-tour-nav">
            <button type="button" title="上一章" @click="stepChapter(-1)"><ChevronLeft :size="12" /></button>
            <button type="button" title="暂停巡演" @click="touring = false"><Pause :size="11" /></button>
            <button type="button" title="下一章" @click="stepChapter(1)"><ChevronRight :size="12" /></button>
          </div>
          <p :key="chapterBrief" class="cb-text" :title="`${businessDateLabel()} · ${chapterBrief}`">{{ chapterBrief }}</p>
          <div id="cockpit-weather" class="ck-weather-host" />
          <button v-if="selectedDomain" type="button" class="cb-chip" @click="selectedDomain = ''">{{ selectedDomain }} <X :size="11" /></button>
          <RouterLink v-if="selectedTown" :to="`/supervision/riskmap?town=${townName(selectedTown)}`" class="cb-go">下钻明细 ›</RouterLink>
          <button v-if="selectedTown" type="button" class="cb-clear" @click="selectTown('')">返回全县</button>
        </div>
      </section>

      <!-- 选中乡镇浮窗廉情体检卡（聚焦具体可疑点抽屉时自动让位） -->


      <!-- 左侧悬浮栏：夏津县情家底 + 领域环形图（可点击过滤地图）+ 集中整治 + 乡镇 TOP5 + 智能减负 -->
      <aside class="ck-rail ck-left scroll-thin">
        <div class="rail-head">
          <span class="rh-ribbon">全域家底与风险穿透</span>
          <RouterLink :to="selectedTown ? `/supervision/riskmap?town=${selectedTown}` : '/supervision/riskmap'" class="rh-more">{{ selectedTown ? townName(selectedTown) : '全县' }} · 明细 <ChevronRight :size="12" /></RouterLink>
        </div>

        <div class="r-block profile-box" :title="`${xiajinProfile.source}：${xiajinProfile.divisionSummary}，耕地 ${xiajinProfile.farmlandWanMu} 万亩`">
          <div class="pf-grid">
            <div><strong class="num">10镇2乡2街</strong><span>+1省级经开区</span></div>
            <div><strong class="num">{{ xiajinProfile.villagesCount }}/{{ xiajinProfile.communitiesCount }}</strong><span>行政村/社区</span></div>
            <div><strong class="num">{{ xiajinProfile.residentPopWan }}万</strong><span>常住 · {{ xiajinProfile.areaKm2 }}km²</span></div>
            <div><strong class="num">{{ xiajinProfile.partyMembers.toLocaleString() }}</strong><span>党员 · {{ xiajinProfile.partyOrgs }}组织</span></div>
          </div>
        </div>

        <div class="r-block">
          <div class="rb-title">
            <span>监督领域构成</span>
            <small>{{ selectedDomain ? '点击取消筛选' : '点击联动地图' }}</small>
          </div>
          <div class="mini-donut">
            <svg width="80" height="80" viewBox="0 0 80 80" aria-hidden="true">
              <path
                v-for="a in donutArcs"
                :key="a.label"
                :d="a.d"
                :fill="a.color"
                :opacity="!selectedDomain || selectedDomain === a.label ? 1 : .28"
                class="arc-btn"
                @click="toggleDomain(a.label)"
              />
              <text x="40" y="38" text-anchor="middle" class="md-val num">{{ scopedItems.length }}</text>
              <text x="40" y="50" text-anchor="middle" class="md-lbl">{{ selectedDomain ? selectedDomain.slice(0, 4) : '疑点' }}</text>
            </svg>
            <ul>
              <li
                v-for="d in domainList"
                :key="d.label"
                :class="{ on: selectedDomain === d.label, dim: selectedDomain && selectedDomain !== d.label }"
                @click="toggleDomain(d.label)"
              >
                <i :style="{ background: d.color }" /><span>{{ d.label }}</span><b class="num">{{ d.value }}</b><small class="num">{{ d.pct }}%</small>
              </li>
            </ul>
          </div>
        </div>

        <div class="r-block">
          <div class="rb-title"><span>集中整治三大领域<em v-if="selectedTown" class="scope-tag">全县</em></span><RouterLink to="/supervision/campaign">专题 ›</RouterLink></div>
          <div class="camp-list">
            <RouterLink v-for="c in campaignBars" :key="c.label" :to="c.to" class="camp-item">
              <div class="ci-top"><span>{{ c.label }}</span><b class="num">{{ c.done }}/{{ c.total }} · {{ c.pct }}%</b></div>
              <div class="ci-bar"><i :style="{ width: `${c.pct}%`, background: c.color }" /></div>
            </RouterLink>
          </div>
        </div>

        <div class="r-block">
          <div class="rb-title"><span>重点预警镇街 TOP5<em v-if="selectedTown" class="scope-tag">全县</em></span><small>点击地图飞转</small></div>
          <ol class="t-rank">
            <li v-for="(t, i) in topTowns" :key="t.id" :class="{ on: selectedTown === t.id }" @click="selectTown(selectedTown === t.id ? '' : t.id)">
              <span class="tr-no num">{{ i + 1 }}</span>
              <span class="tr-nm">{{ t.name }}</span>
              <span class="tr-bar"><i :style="{ width: `${(t.count / (topTowns[0]?.count || 1)) * 100}%` }" :class="t.level || ''" /></span>
              <b class="num">{{ t.count }} 条</b>
            </li>
          </ol>
        </div>

        <div class="r-block ai-box">
          <div class="rb-title"><span><Bot :size="12" />智能引擎累计减负</span><b class="num save">约 {{ aiWork.hours }} 小时</b></div>
          <div class="ai-grid">
            <div><strong class="num">{{ aiWork.parsed }}</strong><span>线索解析</span></div>
            <div><strong class="num">{{ aiWork.findings }}</strong><span>疑点识别</span></div>
            <div><strong class="num">{{ aiWork.read }}</strong><span>台账阅卷</span></div>
            <div><strong class="num">{{ aiWork.generated }}</strong><span>初稿摘要</span></div>
          </div>
        </div>
      </aside>

      <!-- 右侧悬浮栏：办结率仪表 + 8 周趋势 + 重点事项 + 县乡联动/涉纪舆情 -->
      <aside class="ck-rail ck-right issue-rail">
        <RiskPointDrawer v-if="focusedItem" :item="focusedItem" inline @close="focusedRiskId = ''" />
        <MapIssuePanel v-else :items="chapterItems" :selected="selectedTown" :focused-id="focusedRiskId" v-model:village="selectedVillage" @select="selectTown" @focus="id => focusedRiskId = id" />
      </aside>

      <!-- 底部中央：14 个官方乡镇街道监督体感带 -->
      <section ref="bottomDockRef" class="ck-bottom-dock">
        <div id="cockpit-map-tools" class="ck-map-tools-host" />
        <section class="ck-bottom-strip">
        <TownStrip
          :data="mapHeat"
          :selected="selectedTown"
          :total-override="chapterItems.length"
          :dark="darkScreen"
          @select="selectTown"
        />
        </section>
      </section>
    </main>
  </div>
</template>

<style scoped>
.cockpit{position:relative;height:100dvh;width:100%;overflow:hidden;display:flex;flex-direction:column;background:var(--ck-frame);color:var(--text)}
.cockpit.ck-dark{--ck-frame:#090C13;--ck-stage-bg:#0D121C;--ck-panel:linear-gradient(160deg,rgba(19,24,36,.96),rgba(11,15,24,.94));--ck-panel-solid:#121826;--ck-border:rgba(232,204,154,.24);--text:#EEF4FB;--text-2:#CBD6E6;--text-3:#A8B9CF;--line:rgba(255,255,255,.11);--surface:#121826;--red-25:rgba(184,28,40,.16);--red-50:rgba(184,28,40,.24);--red-line:rgba(245,139,151,.32);--map-hud-bg:rgba(18,24,38,.96);--map-hud-border:rgba(220,229,241,.20);--map-hud-ink:#EEF4FB;--risk-high:#FF7B87;--risk-mid:#FFB06C;--ok:#8FB6A7;--surface-2:rgba(255,255,255,.06);--surface-3:rgba(255,255,255,.10);color:#EEF4FB}

/* 顶部礼仪通栏 */
.ck-head{position:relative;z-index:20;height:56px;flex:none;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:10px;padding:0 14px;background:var(--ck-panel);border-bottom:1px solid var(--ck-border);box-shadow:0 4px 16px rgba(24,14,14,.08)}
.ck-head::after{content:"";position:absolute;left:0;right:0;bottom:0;height:2px;background:linear-gradient(90deg,transparent 0%,var(--ck-plaque-rim) 50%,transparent 100%);pointer-events:none}
.ck-hl,.ck-hr{display:flex;align-items:center;gap:6px;min-width:0}
.ck-hr{justify-content:flex-end}
.ck-plaque{position:relative;display:inline-flex;align-items:center;gap:10px;height:44px;padding:0 26px;border-radius:0 0 18px 18px;margin-top:-12px;background:linear-gradient(135deg,var(--ck-plaque-start),var(--ck-plaque-end));color:#FFF8EB;border:1px solid var(--ck-plaque-rim);border-top:0;box-shadow:0 8px 22px rgba(120,14,22,.30)}
.ck-plaque::after{content:"";position:absolute;left:20px;right:20px;bottom:0;height:2px;border-radius:999px;background:linear-gradient(90deg,transparent,rgba(247,217,152,.92),transparent);animation:plaqueRim 4.4s ease-in-out infinite;pointer-events:none}
.ck-plaque span{font-size:17px;font-weight:700;letter-spacing:.09em;white-space:nowrap}

.ck-seg{display:inline-flex;padding:2px;border-radius:7px;background:var(--surface-3);border:1px solid var(--ck-border)}
.ck-seg button{height:26px;padding:0 9px;border-radius:5px;font-size:12px;font-weight:600;color:var(--text-2);transition:all 160ms;white-space:nowrap}
.ck-seg button.on{background:var(--red);color:#fff}
.ck-dark .ck-seg button.on{background:#B81C28;color:#FFF8EB}

.ck-btn{display:inline-flex;align-items:center;gap:4px;height:30px;padding:0 9px;border-radius:7px;background:var(--surface-2);border:1px solid var(--ck-border);color:var(--text);font-size:12px;font-weight:600;white-space:nowrap;transition:all 160ms}
.ck-btn:hover,.ck-btn.on{border-color:var(--red-line);color:var(--red);background:var(--red-25)}
.ck-dark .ck-btn:hover,.ck-dark .ck-btn.on{border-color:#F2CF8D;color:#F2CF8D;background:rgba(242,207,141,.14)}
.ck-btn b{padding:0 5px;border-radius:999px;background:var(--risk-high-bg);color:var(--risk-high);font-size:12px}
.sw{width:13px;height:13px;border-radius:50%;box-shadow:0 0 0 1px rgba(0,0,0,.15) inset}

.ck-theme-wrap{position:relative}
.ck-tpop{position:absolute;right:0;top:36px;width:236px;padding:8px;border-radius:10px;background:var(--ck-panel-solid);border:1px solid var(--ck-border);box-shadow:var(--shadow-2);z-index:40}
.ck-tpop p{display:flex;align-items:center;gap:5px;font-size:12px;color:var(--text-3);margin-bottom:6px;padding:0 4px}
.ck-tpop>div{display:grid;grid-template-columns:repeat(2,1fr);gap:5px}
.ck-tpop button{display:flex;align-items:center;gap:6px;padding:6px 8px;border-radius:6px;font-size:12px;background:var(--surface-2);border:1px solid var(--line);color:var(--text)}
.ck-tpop button.on{border-color:var(--red);color:var(--red);font-weight:600}
.ck-tpop i{width:14px;height:14px;border-radius:50%;flex:none}

.ck-clock{text-align:right;line-height:1.15;padding:0 4px}
.ck-clock strong{display:block;font-size:13.5px;font-weight:700}
.ck-clock span{font-size:12px;color:var(--text-3)}
.ck-wb{display:inline-flex;align-items:center;gap:5px;height:31px;padding:0 12px;border-radius:7px;background:var(--brand-grad);color:#fff;font-size:12px;font-weight:700;box-shadow:var(--shadow-red);white-space:nowrap}
.ck-wb:hover{filter:brightness(1.06)}
.ck-icon{width:30px;height:30px;border-radius:7px;display:inline-flex;align-items:center;justify-content:center;background:var(--surface-2);border:1px solid var(--ck-border);color:var(--text-2);transition:all 160ms;flex:none}
.ck-icon:hover{border-color:var(--red);color:var(--red);background:var(--red-50)}
.ck-dark .ck-icon:hover{border-color:#F2CF8D;color:#F2CF8D;background:rgba(242,207,141,.14)}

/* 主舞台与全幅居中地图层 */
.ck-stage{position:relative;flex:1;min-height:0;overflow:hidden;background:var(--ck-stage-bg)}
.cockpit.ck-dark .ck-stage::after{content:"";position:absolute;inset:0;z-index:2;pointer-events:none;background:radial-gradient(ellipse 64% 66% at 50% 50%,transparent 52%,rgba(5,9,18,.48) 100%)}
.ck-map-layer{position:absolute;inset:0;z-index:1}

/* 中央指挥景框四角金韵装饰 */
.ck-reticle{position:absolute;left:var(--ck-map-left);right:var(--ck-map-right);top:154px;bottom:136px;z-index:4;pointer-events:none;transition:left 320ms var(--ease),right 320ms var(--ease)}
.ck-reticle i{position:absolute;width:16px;height:16px;border-color:rgba(184,28,40,.34);border-style:solid;border-width:0}
.cockpit.ck-dark .ck-reticle i{border-color:rgba(242,207,141,.48)}
.ck-reticle .tl{left:0;top:0;border-top-width:2px;border-left-width:2px;border-radius:4px 0 0 0}
.ck-reticle .tr{right:0;top:0;border-top-width:2px;border-right-width:2px;border-radius:0 4px 0 0}
.ck-reticle .bl{left:0;bottom:0;border-bottom-width:2px;border-left-width:2px;border-radius:0 0 0 4px}
.ck-reticle .br{right:0;bottom:0;border-bottom-width:2px;border-right-width:2px;border-radius:0 0 4px 0}

/* 中央顶部 6 KPI + 五章 + 单行研判 */
.ck-top-overlay{position:absolute;left:var(--ck-map-left);right:var(--ck-map-right);top:10px;z-index:10;display:flex;flex-direction:column;gap:6px;pointer-events:none;transition:left 320ms var(--ease),right 320ms var(--ease)}
.ck-top-overlay>*{pointer-events:auto}
.ck-kpis{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:6px}
.ck-kpi{position:relative;overflow:hidden;padding:7px 9px 6px;border-radius:8px;background:color-mix(in srgb,var(--kpi-tone) 6%,var(--ck-panel-solid));border:1px solid var(--ck-border);box-shadow:0 4px 12px rgba(20,16,14,.08);display:flex;flex-direction:column;gap:1px;transition:transform 180ms,border-color 180ms}
.ck-kpi::before{content:"";position:absolute;left:0;right:0;top:0;height:3px;background:var(--kpi-tone)}
.ck-kpi:hover{transform:translateY(-2px);border-color:var(--kpi-tone)}
.k-head{display:flex;align-items:center;gap:4px;font-size:12px;color:var(--text-2);font-weight:600}
.k-ic{width:17px;height:17px;border-radius:5px;display:inline-flex;align-items:center;justify-content:center;background:color-mix(in srgb,var(--kpi-tone) 15%,transparent);color:var(--kpi-tone);flex:none}
.k-ar{margin-left:auto;opacity:.5}
.ck-kpi strong{font-size:20px;line-height:1.15;font-weight:800;color:var(--text);margin-top:1px}
.ck-kpi strong small{font-size:12px;font-weight:500;color:var(--text-3);margin-left:2px;font-family:var(--font)}
.k-sub{font-size:12px;color:var(--text-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

.ck-chapters{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:5px}
.ck-chapters button{position:relative;overflow:hidden;height:28px;border-radius:6px;background:var(--ck-panel);border:1px solid var(--ck-border);color:var(--text-2);font-size:12px;font-weight:600;transition:all 160ms;box-shadow:0 2px 6px rgba(0,0,0,.06)}
.ck-chapters button:hover{color:var(--text);border-color:var(--red-line)}
.ck-chapters button.on{background:linear-gradient(135deg,var(--ck-plaque-start),var(--ck-plaque-end));color:#FFF8EB;border-color:var(--ck-plaque-rim);box-shadow:0 4px 12px rgba(140,16,24,.26)}
.ch-prog{position:absolute;left:0;bottom:0;height:2.5px;width:100%;background:#F7D998;transform-origin:left center;animation:tourFill 6s linear forwards}
@keyframes tourFill{from{transform:scaleX(0)}to{transform:scaleX(1)}}

.ck-brief{display:flex;align-items:center;gap:8px;height:28px;padding:0 10px;border-radius:6px;background:var(--ck-panel);border:1px solid var(--ck-border);font-size:12px;color:var(--text-2);box-shadow:0 2px 8px rgba(0,0,0,.06)}
.cb-tag{display:inline-flex;align-items:center;gap:4px;padding:1px 7px;border-radius:4px;background:var(--red-50);color:var(--red);font-size:12px;font-weight:700;flex:none}
.ck-dark .cb-tag{background:rgba(242,207,141,.16);color:#F2CF8D}
.ck-brief p{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cb-chip{display:inline-flex;align-items:center;gap:3px;padding:1px 7px;border-radius:4px;background:var(--red);color:#fff;font-size:12px;font-weight:600;flex:none}
.cb-go{font-size:12px;color:var(--red);font-weight:700;flex:none}
.ck-dark .cb-go{color:#F2CF8D}
.cb-clear{font-size:12px;color:var(--text-3);font-weight:600;flex:none}
.cb-clear:hover{color:var(--red)}

/* 选中乡镇浮窗廉情体检卡 */
.ck-spotlight{position:absolute;right:330px;top:156px;z-index:12;width:236px;padding:11px 12px;border-radius:10px;background:var(--ck-panel);border:1px solid var(--ck-plaque-rim);box-shadow:0 12px 30px rgba(24,14,14,.20);display:flex;flex-direction:column;gap:8px;animation:rise 200ms var(--ease)}
.sp-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:6px;border-bottom:1px solid var(--line)}
.sp-title{display:flex;align-items:center;gap:5px;min-width:0}
.sp-ic{color:var(--red);flex:none}
.ck-dark .sp-ic{color:#F2CF8D}
.sp-title strong{font-size:13.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sp-kind{font-size:12px;padding:1px 5px;border-radius:4px;background:var(--red-50);color:var(--red);font-weight:600;flex:none}
.ck-dark .sp-kind{background:rgba(242,207,141,.16);color:#F2CF8D}
.sp-close{width:22px;height:22px;border-radius:5px;display:inline-flex;align-items:center;justify-content:center;color:var(--text-3)}
.sp-close:hover{background:var(--surface-3);color:var(--text)}
.sp-nums{display:grid;grid-template-columns:repeat(3,1fr);gap:5px}
.sp-nums.four{grid-template-columns:repeat(4,1fr)}
.sp-nums div{padding:5px 4px;border-radius:6px;background:var(--surface-2);border:1px solid var(--line);text-align:center}
.sp-nums b{display:block;font-size:16px;font-weight:800;line-height:1.15}
.sp-nums span{font-size:11px;color:var(--text-3)}
.c-warn{color:#D97706}
.c-low{color:#B4820C}
.cb-tour-nav{display:inline-flex;align-items:center;gap:2px;flex:none}
.cb-tour-nav button{width:20px;height:20px;border-radius:4px;display:inline-flex;align-items:center;justify-content:center;background:var(--surface-3);color:var(--text-2);cursor:pointer}
.cb-tour-nav button:hover{background:var(--red);color:#fff}
.scope-tag{font-style:normal;font-size:10px;font-weight:600;padding:0 5px;border-radius:3px;background:var(--surface-3);color:var(--text-3);margin-left:4px}
.ul-row{display:flex;align-items:center;gap:7px;padding:6px 8px;border-radius:6px;background:var(--surface-2);border:1px solid var(--line);cursor:pointer;transition:border-color 150ms,background 150ms}
.ul-row:hover,.ul-row.on{border-color:var(--red-line);background:var(--red-25)}
.ul-loc{color:var(--red);opacity:.78;display:inline-flex;flex:none}
.ck-dark .ul-loc{color:#F2CF8D}
.sp-meta{font-size:12px;color:var(--text-2);line-height:1.45}
.sp-meta b{color:var(--text)}
.sp-acts{display:grid;grid-template-columns:1.35fr 1fr;gap:6px;padding-top:4px}
.sp-btn{height:27px;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:600;background:var(--surface-2);border:1px solid var(--line);color:var(--text-2);transition:all 160ms}
.sp-btn:hover{border-color:var(--red-line);color:var(--red)}
.sp-btn.pri{background:var(--brand-grad);border-color:transparent;color:#fff}

/* 左右悬浮面板 */
.ck-rail{position:absolute;top:10px;bottom:10px;z-index:10;display:flex;flex-direction:column;gap:6px;padding:8px 11px;border-radius:10px;background:var(--ck-panel);border:1px solid var(--ck-border);box-shadow:0 10px 28px rgba(24,16,14,.14);overflow-y:auto;transition:transform 320ms var(--ease),opacity 260ms}
.ck-left{left:14px;width:288px}
.ck-right{right:14px;width:304px}

/* 纯图大屏模式 */
.cockpit.pure-map .ck-left{transform:translateX(-115%);opacity:0;pointer-events:none}
.cockpit.pure-map .ck-right{transform:translateX(115%);opacity:0;pointer-events:none}
.cockpit.pure-map .ck-top-overlay,.cockpit.pure-map .ck-bottom-strip,.cockpit.pure-map .ck-reticle{left:var(--ck-map-left);right:var(--ck-map-right)}
.cockpit.pure-map .ck-spotlight{right:24px}
.cockpit.pure-map :deep(.amap-wrap.fullbleed .hud-bar),.cockpit.pure-map :deep(.sandtable.fullbleed .hud-bar){left:var(--ck-map-left);right:var(--ck-map-right)}
.cockpit.pure-map :deep(.rp-drawer.fullbleed){right:24px}

.rail-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:6px;border-bottom:1px solid var(--line)}
.rh-ribbon{display:inline-flex;align-items:center;height:23px;padding:0 11px;border-radius:4px 12px 12px 4px;background:linear-gradient(135deg,var(--ck-plaque-start),var(--ck-plaque-end));color:#FFF8EB;font-size:12px;font-weight:700;letter-spacing:.04em}
.rh-more{display:inline-flex;align-items:center;gap:2px;font-size:12px;color:var(--red);font-weight:600}
.ck-dark .rh-more{color:#F2CF8D}
.rh-live{display:inline-flex;align-items:center;gap:5px;font-size:12px;color:var(--ok);font-weight:600}
.rh-live i{width:6px;height:6px;border-radius:50%;background:var(--ok)}

.r-block{display:flex;flex-direction:column;gap:5px;padding-bottom:6px;border-bottom:1px dashed var(--line)}
.r-block:last-child{border-bottom:0;padding-bottom:0}
.pf-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px}
.pf-grid div{padding:4px 7px;border-radius:6px;background:var(--surface-2);border:1px solid var(--line);display:flex;flex-direction:column;gap:0}
.pf-grid strong{font-size:12px;font-weight:800;color:var(--red);line-height:1.25}
.ck-dark .pf-grid strong{color:#F2CF8D}
.pf-grid span{font-size:11px;color:var(--text-2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

.rb-title{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:12px;font-weight:700;color:var(--text)}
.rb-title span{display:inline-flex;align-items:center;gap:4px}
.rb-title a,.rb-title small{font-size:12px;font-weight:500;color:var(--text-3)}
.rb-title a{color:var(--red)}
.ck-dark .rb-title a{color:#F2CF8D}

.mini-donut{display:flex;align-items:center;gap:9px}
.arc-btn{cursor:pointer;transform-origin:40px 40px;transition:opacity 200ms,transform 220ms var(--ease)}
.arc-btn:hover{transform:scale(1.045)}
.md-val{font-size:15px;font-weight:800;fill:var(--text)}
.md-lbl{font-size:9px;fill:var(--text-3)}
.mini-donut ul{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}
.mini-donut li{display:flex;align-items:center;gap:5px;font-size:12px;color:var(--text-2);padding:1px 4px;border-radius:4px;cursor:pointer;transition:background 150ms,opacity 150ms}
.mini-donut li:hover,.mini-donut li.on{background:var(--red-25);color:var(--text);font-weight:600}
.mini-donut li.dim{opacity:.45}
.mini-donut li i{width:7px;height:7px;border-radius:2px;flex:none}
.mini-donut li span{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mini-donut li b{color:var(--text);font-weight:700}
.mini-donut li small{width:26px;text-align:right;color:var(--text-3);font-size:12px}

.camp-list{display:flex;flex-direction:column;gap:5px}
.camp-item{display:flex;flex-direction:column;gap:2px}
.ci-top{display:flex;justify-content:space-between;font-size:12px;color:var(--text-2)}
.ci-top b{color:var(--text);font-size:12px}
.ci-bar{height:6px;border-radius:3px;background:color-mix(in srgb,var(--text-3) 20%,var(--surface-2));overflow:hidden}
.ci-bar i{position:relative;display:block;height:100%;border-radius:3px;overflow:hidden;transition:width 460ms var(--ease)}
.ci-bar i::after,.tr-bar i::after{content:"";position:absolute;inset:0;width:45%;background:linear-gradient(90deg,transparent,rgba(255,248,225,.36),transparent);animation:barSheen 5.2s ease-in-out infinite}

.t-rank{display:flex;flex-direction:column;gap:4px}
.t-rank li{display:grid;grid-template-columns:16px 84px 1fr 38px;align-items:center;gap:6px;font-size:12px;padding:2px 4px;border-radius:5px;cursor:pointer;transition:background 150ms}
.t-rank li:hover,.t-rank li.on{background:var(--red-25)}
.tr-no{width:16px;height:16px;border-radius:4px;background:var(--surface-3);font-size:12px;display:flex;align-items:center;justify-content:center;font-weight:700;color:var(--text-2)}
.t-rank li:nth-child(-n+3) .tr-no{background:var(--red);color:#fff}
.tr-nm{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600}
.tr-bar{height:6px;border-radius:3px;background:color-mix(in srgb,var(--text-3) 20%,var(--surface-2));overflow:hidden}
.tr-bar i{position:relative;display:block;height:100%;border-radius:3px;background:#E5BD54;overflow:hidden;transition:width 460ms var(--ease)}
.tr-bar i.high{background:var(--risk-high)}.tr-bar i.mid{background:var(--risk-mid)}
.t-rank b{text-align:right;font-size:12px;color:var(--text-2)}

.ai-box .save{color:var(--red);font-size:12px}
.ck-dark .ai-box .save{color:#F2CF8D}
.ai-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:4px}
.ai-grid div{padding:5px 3px;border-radius:6px;background:var(--surface-2);border:1px solid var(--line);text-align:center}
.ai-grid strong{display:block;font-size:14px;font-weight:800;color:var(--text)}
.ai-grid span{font-size:11px;color:var(--text-2)}

/* 右侧仪表与趋势 */
.gauge-row{display:flex;align-items:center;gap:10px}
.g-bg{stroke:var(--surface-3)}
.g-fg{stroke:var(--ok)}
.g-val{font-size:14px;font-weight:800;fill:var(--text)}
.g-info strong{display:block;font-size:12.5px}
.g-info span{display:block;font-size:12px;color:var(--text-2)}
.g-info small{font-size:12px;color:var(--text-3)}

.tri-stat{display:grid;grid-template-columns:repeat(3,1fr);gap:5px}
.tri-stat a{padding:5px 4px;border-radius:6px;background:var(--surface-2);border:1px solid var(--line);text-align:center;transition:border-color 150ms}
.tri-stat a:hover{border-color:var(--red-line)}
.tri-stat b{display:block;font-size:16px;line-height:1.15;font-weight:800}
.tri-stat span{font-size:12px;color:var(--text-3)}
.c-mid{color:var(--risk-mid)}.c-red{color:var(--risk-high)}.c-ok{color:var(--ok)}

.spark-wrap{padding:6px 8px;border-radius:6px;background:var(--surface-2);border:1px solid var(--line)}
.sp-h{display:flex;justify-content:space-between;font-size:12px;color:var(--text-3);margin-bottom:2px}
.sp-h i{display:inline-block;width:7px;height:2px;vertical-align:middle;margin:0 2px 0 6px}
.sp-h .s1{background:var(--chart-1)}.sp-h .s2{background:var(--chart-2)}
.spark{width:100%;height:42px;display:block}
.sp-area{fill:var(--chart-1);opacity:.12}
.sp-l1{fill:none;stroke:var(--chart-1);stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.sp-l2{fill:none;stroke:var(--chart-2);stroke-width:1.5;stroke-dasharray:3 3;stroke-linecap:round}

.urg-list{display:flex;flex-direction:column;gap:5px}
.urg-list a{display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:6px;background:var(--surface-2);border:1px solid var(--line);transition:border-color 150ms}
.urg-list a:hover{border-color:var(--red-line)}
.ul-m{flex:1;min-width:0}
.ul-m strong{display:block;font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ul-m small{display:block;font-size:12px;color:var(--text-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ul-tag{font-size:12px;font-weight:600;padding:1px 6px;border-radius:4px;flex:none}
.ul-tag.high{background:var(--risk-high-bg);color:var(--risk-high)}
.ul-tag.mid{background:var(--risk-mid-bg);color:var(--risk-mid)}

.dual-head{display:flex;align-items:center;justify-content:space-between;gap:6px}
.dh-tabs{display:inline-flex;gap:4px}
.dh-tabs button{height:22px;padding:0 8px;border-radius:4px;font-size:12px;font-weight:600;color:var(--text-2);background:var(--surface-3)}
.dh-tabs button.on{background:var(--red);color:#fff}
.dual-head a{font-size:12px;color:var(--red)}
.ck-dark .dual-head a{color:#F2CF8D}
.dual-list{display:flex;flex-direction:column;gap:5px}
.dl-item{padding:6px 8px;border-radius:6px;background:var(--surface-2);border:1px solid var(--line);transition:border-color 150ms}
.dl-item:hover{border-color:var(--red-line)}
.dli-h{display:flex;justify-content:space-between;align-items:center;font-size:12px;color:var(--text-3);margin-bottom:2px}
.dli-h span{display:inline-flex;align-items:center;gap:3px}
.dli-h b.red{color:var(--risk-high)}.dli-h b.ok{color:var(--ok)}
.dl-item p{font-size:12px;color:var(--text);line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}

/* 底部 14 乡镇体感带 */
.ck-bottom-strip{position:absolute;left:var(--ck-map-left);right:var(--ck-map-right);bottom:10px;z-index:10;transition:left 320ms var(--ease),right 320ms var(--ease)}

@media(min-width:1760px){
  .ck-left{width:328px}.ck-right{width:344px}
  .ck-top-overlay,.ck-bottom-strip,.ck-reticle{left:var(--ck-map-left);right:var(--ck-map-right)}
  .ck-spotlight{right:372px}
  .cockpit:not(.pure-map) :deep(.amap-wrap.fullbleed .hud-bar),.cockpit:not(.pure-map) :deep(.sandtable.fullbleed .hud-bar){left:var(--ck-map-left);right:var(--ck-map-right)}
  .ck-rail{gap:9px;padding:11px 14px}
}
@media(max-width:1460px){
  .hide-md{display:none}
}
@media(max-width:1360px){
  .ck-left{width:254px}.ck-right{width:264px}
  .ck-top-overlay,.ck-bottom-strip,.ck-reticle{left:var(--ck-map-left);right:var(--ck-map-right)}
  .ck-spotlight{right:288px}
  .ck-kpis{grid-template-columns:repeat(3,minmax(0,1fr))}
}
@media(max-width:1600px){.k-head{white-space:nowrap;font-size:11px}.k-head .k-ic{width:14px;height:14px}.ck-kpi{padding:7px 6px}.k-ar{flex:none}}
.issue-rail{padding:0;overflow:hidden;z-index:30;background:var(--surface);display:flex;flex-direction:column}.issue-rail>*{flex:1;min-height:0}.cockpit .ck-rail.issue-rail{width:var(--issue-rail-w,304px)}
@media(min-width:1760px){.cockpit .ck-rail.issue-rail{--issue-rail-w:344px}}@media(max-width:1280px){.cockpit .ck-rail.issue-rail{--issue-rail-w:264px}}
@media(max-width:1000px){.ck-left{display:none}.ck-top-overlay,.ck-bottom-strip,.ck-reticle{left:var(--ck-map-left);right:var(--ck-map-right)}.cockpit:not(.pure-map) :deep(.amap-wrap.fullbleed .hud-bar),.cockpit:not(.pure-map) :deep(.sandtable.fullbleed .hud-bar){left:var(--ck-map-left);right:var(--ck-map-right);flex-wrap:wrap}}
@media(max-width:700px){.cockpit .ck-rail.issue-rail{display:none}.cockpit.map-selection:not(.pure-map) .ck-rail.issue-rail{display:flex;top:auto;left:10px;right:10px;bottom:10px;width:auto;height:30%}.ck-top-overlay{left:var(--ck-map-left);right:var(--ck-map-right)}.ck-bottom-strip,.ck-reticle{display:none}.cockpit:not(.pure-map) :deep(.amap-wrap.fullbleed .hud-bar),.cockpit:not(.pure-map) :deep(.sandtable.fullbleed .hud-bar){left:var(--ck-map-left);right:var(--ck-map-right);bottom:16px;justify-content:flex-end}.cockpit.map-selection:not(.pure-map) :deep(.amap-wrap.fullbleed .hud-bar),.cockpit.map-selection:not(.pure-map) :deep(.sandtable.fullbleed .hud-bar){bottom:calc(30% + 22px)}.cockpit :deep(.hud-legend){display:none}.cockpit :deep(.amap-crumb.fullbleed){top:190px}.cockpit :deep(.map-arrival.fullbleed){top:226px}}
.cb-text{animation:briefFade 260ms var(--ease)}
@keyframes plaqueRim{0%,100%{opacity:.42}50%{opacity:1}}
@keyframes barSheen{0%,55%{transform:translateX(-140%)}100%{transform:translateX(280%)}}
@keyframes briefFade{from{opacity:0;transform:translateY(3px)}to{opacity:1;transform:none}}
@media(prefers-reduced-motion:reduce){.ck-plaque::after,.ci-bar i::after,.tr-bar i::after,.cb-text{animation:none}}
</style>
