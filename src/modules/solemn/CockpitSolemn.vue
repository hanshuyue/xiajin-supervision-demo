<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useMapScope } from '@/app/useMapScope'
import MapIssuePanel from '@/charts/MapIssuePanel.vue'
import RiskPointDrawer from '@/charts/RiskPointDrawer.vue'
import AssistantPanel from '@/app/AssistantPanel.vue'
import Toaster from '@/app/Toaster.vue'
import { dossierRequest, requestDossier } from '@/app/useDossierAgent'
import { toast } from '@/app/toast'
import { roles } from '@/app/permissions'
import {
  Map as MapIcon, LayoutGrid, Inbox, ShieldAlert, Scale,
  ArrowRight, Sun, Moon, Maximize2, Minimize2, Sparkles,
  BellRing, ChevronRight, AlertTriangle, CheckCircle2,
  FileSearch, Landmark, Users, Clock, PanelRightClose, PanelRightOpen,
  FileText, Printer, Copy, X, Eye, EyeOff, TrendingUp,
  Search, Activity, Layers, GitBranch, Award, Radio,
  RotateCcw, Download, Undo2,
} from 'lucide-vue-next'
import BrandMark from '@/app/BrandMark.vue'
import {
  townEcoProfiles, fourFormsData, liveDispatches,
  campaignAchievements,
  bankflowAlerts, caseStageNames, caseEnrichFallback,
  inspectionRounds, reformCases,
} from './solemn-mock'
import TownHeatMap, { type MapViewMode, type TownMetaInfo } from '@/charts/TownHeatMap.vue'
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
import { towns, townName, xiajinProfile } from '@/mock/geo'
import { archivedWeekly } from '@/mock/clues'
import { addDays } from '@/engines/deadline'
import { today, businessDateLabel } from '@/stores/persist'
import type { RoleKey } from '@/types'

const router = useRouter()
const system = useSystemStore()
const clues = useCluesStore()
const sup = useSupervisionStore()
const insp = useInspectionStore()
const cs = useCasesStore()
const opinion = useOpinionStore()
useBankFlowStore(); useArchiveStore()
const risk = useRiskStore()

// ── 全新独立系统架构：多舱式纪检指挥中心（默认「青黛玉瓷 · 清风廉韵」，一键切「宣瓷红头 · 公文雅韵」） ──
type BayKey = 'map' | 'matrix' | 'opinion' | 'petitions' | 'campaign' | 'cases'
const activeBay = ref<BayKey>('map')
const themeStyle = ref<'celadon' | 'parchment'>('celadon')
const mapMode = ref<MapViewMode>('3d')

const { town: selectedTown, focus: focusedRiskId, village: selectedVillage, selectTown, selectVillage } = useMapScope()
const focusedItem = computed(() => risk.items.find(i => i.id === focusedRiskId.value) || null)
watch(focusedItem, item => {
  if (!item) return
  activeBay.value = 'map'
  mapDrawerOpen.value = true
  if (item.town) selectedTown.value = item.town
  selectedVillage.value = item.village || ''
})

const mapScopeMode = ref<'hq' | 'county'>(selectedTown.value || focusedRiskId.value ? 'county' : 'hq')
const mapDrawerOpen = ref(true)
const mapLeftFloatOpen = ref(true)
const leftFloatTab = ref<'domain' | 'trend' | 'forms'>('domain')
const drawerTab = ref<'overview' | 'feed' | 'towns'>('overview')
const selectedDomain = ref('')
const briefingOpen = ref(false)
const briefingPeriod = ref<'week' | 'month' | 'quarter'>('month')
const aiOpen = ref(false)
const isFs = ref(false)
const resetOpen = ref(false)
const mapQuickSearch = ref('')
const urgeLetterData = ref<{ id: string; code: string; town: string; target: string; count: number; date: string } | null>(null)
const rectifyModalId = ref<string | null>(null)
const rectifyEvidence = ref<string[]>(['整改报告盖章件', '村两委会议纪要'])
const rectifyActionNote = ref('经复核，整改措施已落实到位，佐证台账齐全，准予销号。')
watch(dossierRequest, v => { if (v) aiOpen.value = true })

// 切回地图舱时通知高德地图重算画布尺寸，避免隐藏态切换导致视图错位
watch(activeBay, async bay => {
  if (bay !== 'map') return
  await nextTick()
  window.requestAnimationFrame(() => window.dispatchEvent(new Event('resize')))
})

// ── 各舱位深度筛选与详情弹窗状态 ─────────────────────────────────────
const matrixFilter = ref<'all' | 'high' | 'mid' | 'low' | 'none'>('all')
const matrixSort = ref<'count' | 'eco' | 'amt'>('count')
const matrixSearch = ref('')
const inspectedTownId = ref<string | null>(null)
const townModalShowAll = ref(false)
watch(inspectedTownId, () => { townModalShowAll.value = false })

const petitionFilter = ref<'all' | 'overdue' | 'highValue' | 'normal'>('all')
const selectedClueId = ref<string | null>(null)

const campaignDomainFilter = ref<string>('')
const opinionFilter = ref<'all' | 'pending' | 'high' | 'cross' | 'handled'>('all')
const opinionSearch = ref('')
const rectifyFilter = ref<'all' | 'over' | 'doing' | 'done'>('all')

// 时钟
const nowClock = ref('')
const nowDate = ref('')
let clockTimer: number | null = null
function tick() {
  const d = new Date()
  nowClock.value = d.toTimeString().slice(0, 8)
  nowDate.value = `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`
}
function syncFs() { isFs.value = Boolean(document.fullscreenElement) }
function toggleFs() {
  if (!document.fullscreenElement) void document.documentElement.requestFullscreen?.()
  else void document.exitFullscreen?.()
}
function onKeyDown(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  if (urgeLetterData.value) urgeLetterData.value = null
  else if (rectifyModalId.value) rectifyModalId.value = null
  else if (resetOpen.value) resetOpen.value = false
  else if (selectedClueId.value) selectedClueId.value = null
  else if (inspectedTownId.value) inspectedTownId.value = null
  else if (briefingOpen.value) briefingOpen.value = false
  else if (aiOpen.value) aiOpen.value = false
}
onMounted(() => {
  tick()
  clockTimer = window.setInterval(tick, 1000)
  document.addEventListener('fullscreenchange', syncFs)
  window.addEventListener('keydown', onKeyDown)
})
onBeforeUnmount(() => {
  if (clockTimer) clearInterval(clockTimer)
  document.removeEventListener('fullscreenchange', syncFs)
  window.removeEventListener('keydown', onKeyDown)
})

// ── 5 大指挥席位（顶栏显性坐席条，一键切换） ──────────────────────
const seats: { key: RoleKey; label: string; tag: string; defaultBay: BayKey; domains: string[] }[] = [
  { key: 'leader', label: '委领导统筹席', tag: '全县执纪审批', defaultBay: 'map', domains: [] },
  { key: 'xinfang', label: '信访室受理席', tag: '受理初筛交办', defaultBay: 'petitions', domains: ['信访线索', '涉纪舆情'] },
  { key: 'jiandu', label: '监督检查室席', tag: '专项资金穿透', defaultBay: 'campaign', domains: ['三资管理', '惠民资金', '工程招投标', '公务支出'] },
  { key: 'xuncha', label: '巡察办整改席', tag: '阅卷反馈销号', defaultBay: 'cases', domains: ['巡察问题', '三资管理', '公务支出'] },
  { key: 'shenli', label: '案件审理室席', tag: '证据复核审结', defaultBay: 'cases', domains: ['三资管理', '工程招投标', '信访线索', '巡察问题'] },
]

const currentSeat = computed(() => seats.find(s => s.key === system.role) || seats[0]!)

function selectSeat(key: RoleKey) {
  system.setRole(key)
  const seat = seats.find(s => s.key === key)
  if (seat) activeBay.value = seat.defaultBay
  toast(`已切换至「${roles[key].name}」指挥席位`, 'info')
}

// ── 左侧 5 大独立执纪舱导航 ─────────────────────────────────────────
const bays: { key: BayKey; title: string; sub: string; icon: any }[] = [
  { key: 'map', title: '全域三维沙盘', sub: '1:1 实景态势与点位穿透', icon: MapIcon },
  { key: 'matrix', title: '镇街体检矩阵', sub: '15 属地全景横向对比', icon: LayoutGrid },
  { key: 'opinion', title: '涉纪舆情监督', sub: '公开巡检 · 碰撞 · 四分流', icon: Radio },
  { key: 'petitions', title: '信访交办研判', sub: '受理分级与县乡超期督办', icon: Inbox },
  { key: 'campaign', title: '集中整治穿透', sub: '三资 · 惠民 · 招投 · 公务', icon: ShieldAlert },
  { key: 'cases', title: '案卷审理巡察', sub: '审查案卷与巡察整改销号', icon: Scale },
]

// ── 实时业务数据 ────────────────────────────────────────────────────
const roleItems = computed(() => {
  const doms = currentSeat.value.domains
  return risk.active.filter(i => {
    if (selectedDomain.value && i.domain !== selectedDomain.value) return false
    if (doms.length && !doms.includes(i.domain)) return false
    return true
  })
})
const roleBaseItems = computed(() => {
  const doms = currentSeat.value.domains
  return risk.active.filter(i => !doms.length || doms.includes(i.domain))
})
const mapHeat = computed(() => aggregateByTown(roleItems.value))
const pendingClues = computed(() => clues.list.filter(c => !c.state.done && !c.state.invalid && !c.state.mergedInto))
const overdueClues = computed(() => pendingClues.value.filter(c => c.dl.state === '已超期'))
const doneTasks = computed(() => system.tasks.filter(t => t.status === '已完成'))
const doingTasks = computed(() => system.tasks.filter(t => t.status === '处理中'))
const closureRate = computed(() => system.tasks.length ? Math.round((doneTasks.value.length / system.tasks.length) * 100) : 100)
const highRiskCount = computed(() => roleItems.value.filter(i => i.level === 'high').length)
const midRiskCount = computed(() => roleItems.value.filter(i => i.level === 'mid').length)
const overdueTotal = computed(() => system.overdue.length + overdueClues.value.length)
const totalAmountWan = computed(() => (roleItems.value.reduce((s, i) => s + (i.amount || 0), 0) / 10000).toFixed(1))

// 顶部 5 格精装 KPI（随 5 大席位动态切换真实执纪口径）
const topKpis = computed(() => {
  const role = system.role
  if (role === 'xinfang') {
    const hv = pendingClues.value.filter(c => c.grading.highValue).length
    return [
      { label: '待处置信访', value: pendingClues.value.length, unit: '件', sub: `高价值 ${hv} 件`, tone: 'chrome', click: () => { activeBay.value = 'petitions' } },
      { label: '超期交办件', value: overdueClues.value.length, unit: '件', sub: '限时清零督办', tone: 'red', click: () => { activeBay.value = 'petitions' } },
      { label: '重复访对象', value: clues.graph.repeated.length, unit: '人', sub: '智能图谱并案', tone: 'gold', click: () => router.push('/solemn/app/clues/dedupe') },
      { label: '涉纪舆情预警', value: opinion.activeTopics.length, unit: '项', sub: `待研判 ${opinion.pendingTopics.length} 项`, tone: 'warn', click: () => router.push('/solemn/app/opinion/alerts') },
      { label: '核查闭环率', value: closureRate.value, unit: '%', sub: `已办结 ${doneTasks.value.length} 项`, tone: 'ok', click: () => router.push('/solemn/app/home/tasks') },
    ]
  }
  if (role === 'jiandu') {
    const openCnt = roleItems.value.filter(i => i.status === 'open').length
    return [
      { label: '专项监督疑点', value: roleItems.value.length, unit: '条', sub: `红 ${highRiskCount.value} · 橙 ${midRiskCount.value}`, tone: 'chrome', click: () => { activeBay.value = 'campaign' } },
      { label: '红色高危风险', value: highRiskCount.value, unit: '条', sub: `待研判 ${openCnt} 条`, tone: 'red', click: () => { activeBay.value = 'campaign' } },
      { label: '穿透涉及资金', value: totalAmountWan.value, unit: '万', sub: '三资/惠民/招投', tone: 'gold', click: () => router.push('/solemn/app/bankflow/batches') },
      { label: '核查中任务', value: doingTasks.value.length, unit: '项', sub: `任务超期 ${system.overdue.length} 项`, tone: 'warn', click: () => router.push('/solemn/app/home/tasks') },
      { label: '核查闭环率', value: closureRate.value, unit: '%', sub: '全程审计留痕', tone: 'ok', click: () => router.push('/solemn/app/home/tasks') },
    ]
  }
  if (role === 'xuncha' || role === 'shenli') {
    const overRect = rectifyList.value.filter(r => r.isOver).length
    const rectified = rectifyList.value.filter(r => r.status === '已销号').length
    return [
      { label: '在办审查案卷', value: cs.cases.length, unit: '件', sub: '纪法证据核验', tone: 'chrome', click: () => { activeBay.value = 'cases' } },
      { label: '巡察反馈问题', value: rectifyList.value.length, unit: '项', sub: `已销号 ${rectified} 项`, tone: 'gold', click: () => { activeBay.value = 'cases' } },
      { label: '超期未整改', value: overRect, unit: '项', sub: '重点发函督促', tone: 'red', click: () => router.push('/solemn/app/inspection/rectify') },
      { label: '智能阅卷进度', value: `${insp.readIds.length}/${insp.docs.length}`, unit: '卷', sub: '台账自动比对', tone: 'warn', click: () => router.push('/solemn/app/inspection/reading') },
      { label: '执纪闭环率', value: closureRate.value, unit: '%', sub: `办结 ${doneTasks.value.length} 项`, tone: 'ok', click: () => router.push('/solemn/app/home/tasks') },
    ]
  }
  return [
    { label: '全域监督疑点', value: roleItems.value.length, unit: '条', sub: '15 属地全覆盖', tone: 'chrome', click: () => { activeBay.value = 'matrix' } },
    { label: '红色高危预警', value: highRiskCount.value, unit: '条', sub: `橙警预警 ${midRiskCount.value} 条`, tone: 'red', click: () => { activeBay.value = 'matrix' } },
    { label: '待处置信访', value: pendingClues.value.length, unit: '件', sub: `超期交办 ${overdueClues.value.length} 件`, tone: 'warn', click: () => { activeBay.value = 'petitions' } },
    { label: '穿透涉及资金', value: totalAmountWan.value, unit: '万', sub: `在办案卷 ${cs.cases.length} 件`, tone: 'gold', click: () => { activeBay.value = 'campaign' } },
    { label: '核查闭环办结', value: closureRate.value, unit: '%', sub: `已结 ${doneTasks.value.length}/${system.tasks.length} 项`, tone: 'ok', click: () => { activeBay.value = 'cases' } },
  ]
})

// 领域环形图数据（点击可联动过滤三维地图）
const domainList = computed(() => {
  const total = Math.max(1, roleBaseItems.value.length)
  return Object.keys(domainColors)
    .map(label => {
      const val = roleBaseItems.value.filter(i => i.domain === label).length
      return { label, value: val, pct: Math.round((val / total) * 100), color: domainColors[label]! }
    })
    .filter(x => x.value > 0)
    .sort((a, b) => b.value - a.value)
})

const donutArcs = computed(() => {
  let acc = 0
  const sum = Math.max(1, domainList.value.reduce((s, d) => s + d.value, 0))
  const R = 34, r = 23
  return domainList.value.map(item => {
    const a0 = (acc / sum) * Math.PI * 2 - Math.PI / 2
    acc += item.value
    const a1 = (acc / sum) * Math.PI * 2 - Math.PI / 2 - 0.02
    const big = a1 - a0 > Math.PI ? 1 : 0
    const pt = (a: number, rad: number) => `${(40 + rad * Math.cos(a)).toFixed(1)},${(40 + rad * Math.sin(a)).toFixed(1)}`
    return { ...item, d: `M${pt(a0, R)}A${R},${R} 0 ${big} 1 ${pt(a1, R)}L${pt(a1, r)}A${r},${r} 0 ${big} 0 ${pt(a0, r)}Z` }
  })
})

// 半圆闭环仪表弧
const gaugeArc = computed(() => {
  const pct = Math.min(100, Math.max(0, closureRate.value)) / 100
  const circ = Math.PI * 30
  return `${(circ * pct).toFixed(1)} ${circ.toFixed(1)}`
})

// 近 8 周线索与核查走势 SVG
const sparkData = computed(() => {
  const weeks = Array.from({ length: 8 }, (_, i) => addDays(today(), -7 * (7 - i)))
  const inW = (d: string | undefined, w: string) => !!d && d > addDays(w, -7) && d <= w
  const s1 = weeks.map(w => (archivedWeekly[w]?.[0] || 0) + clues.list.filter(c => inW(c.receivedAt, w)).length)
  const s2 = weeks.map(w => (archivedWeekly[w]?.[1] || 0) + system.tasks.filter(t => inW(t.createdAt.slice(0, 10), w)).length)
  const max = Math.max(4, ...s1, ...s2)
  const line = (vals: number[]) => vals.map((v, i) => `${i ? 'L' : 'M'}${(6 + i * 31).toFixed(1)},${(40 - (v / max) * 30).toFixed(1)}`).join('')
  return {
    l1: line(s1),
    l2: line(s2),
    a1: `${line(s1)}L223,42L6,42Z`,
    latestClues: s1[s1.length - 1] || 0,
    latestTasks: s2[s2.length - 1] || 0,
  }
})

// 左侧导航舱实时数字角标
const bayBadges = computed<Record<BayKey, string>>(() => ({
  map: '',
  matrix: `${townMatrix.value.filter(t => t.level === 'high').length}红`,
  opinion: `${opinionPendingCount.value}待`,
  petitions: `${overdueClues.value.length}超`,
  campaign: `${highRiskCount.value}危`,
  cases: `${cs.cases.length}卷`,
}))

function copyBriefing() {
  const text = `【夏津县纪委监委 · 清风鄃城监督态势专报（${today()}）】\n`
    + `当前席位：${currentSeat.value.label}（${currentSeat.value.tag}）\n`
    + `1. 总体态势：全县 10镇2乡2街1经开区归集疑点 ${roleItems.value.length} 条（红色高危 ${highRiskCount.value} 条、橙色预警 ${midRiskCount.value} 条），涉及资金 ${totalAmountWan.value} 万元。\n`
    + `2. 督办闭环：当前超期督办 ${overdueTotal.value} 项（任务 ${system.overdue.length}、信访 ${overdueClues.value.length}），核查闭环办结率 ${closureRate.value}%。\n`
    + `3. 重点乡镇：${townMatrix.value.slice(0, 3).map(t => `${t.name}(${t.count}条)`).join('、')}。\n`
    + `4. 下步建议：优先清零超期交办件，紧盯三资与惠民资金大额疑点，持续巩固“清风鄃城”政治生态。`
  void navigator.clipboard?.writeText(text)
  toast('已复制红头态势专报正文到剪贴板', 'ok')
}
function printBriefing() {
  window.print()
}
function exportBriefingDoc() {
  const periodLabel = briefingPeriod.value === 'week' ? '本周动态' : briefingPeriod.value === 'month' ? '本月汇总' : '本季全盘'
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>夏津县纪委监委监督态势专报</title></head><body style="font-family:SimSun,serif;line-height:1.8;padding:32px">`
    + `<h1 style="color:#B31620;text-align:center">夏津县纪委监委监督态势专报（${periodLabel}）</h1>`
    + `<p style="text-align:center;color:#666">夏纪专报〔2026〕第 18 期 ｜ 基准日：${today()} ｜ 席位：${currentSeat.value.label}</p><hr style="border:1.5px solid #B31620">`
    + `<h3>一、全域监督总体态势</h3><p>全县 15 属地归集有效监督疑点 ${roleItems.value.length} 条（红警 ${highRiskCount.value} 条、橙警 ${midRiskCount.value} 条），涉资 ${totalAmountWan.value} 万元。</p>`
    + `<h3>二、重点属地与闭环办结</h3><p>重点预警靠前镇街：${townMatrix.value.slice(0, 3).map(t => `${t.name}(${t.count}条)`).join('、')}。超期督办 ${overdueTotal.value} 项，核查闭环办结率 ${closureRate.value}%。</p>`
    + `<h3>三、四种形态处置结构</h3><p>${liveFourForms.value.map(f => `${f.form} ${f.count}人次（${f.pct}%）`).join('；')}。</p>`
    + `</body></html>`
  const blob = new Blob([html], { type: 'application/msword;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `夏津县纪委监委监督态势专报-${today()}.doc`
  a.click()
  URL.revokeObjectURL(url)
  toast('已导出红头态势专报公文 (.doc)', 'ok')
}
function doResetDemo() {
  system.reset()
  resetOpen.value = false
  toast('已恢复全县初始演示数据', 'ok')
}

const townMeta = computed<Record<string, TownMetaInfo>>(() => {
  const out: Record<string, TownMetaInfo> = {}
  for (const t of towns) {
    const list = roleItems.value.filter(i => i.town === t.id)
    const dc: Record<string, number> = {}
    for (const x of list) dc[x.domain] = (dc[x.domain] || 0) + 1
    const topDomain = Object.entries(dc).sort((a, b) => b[1] - a[1])[0]?.[0]
    const overdue = overdueClues.value.filter(c => c.town === t.id).length
    out[t.id] = { overdue, pending: list.filter(x => x.status === 'open').length, topDomain }
  }
  return out
})

const dispatchTowns = computed(() => towns
  .filter(t => mapHeat.value[t.id]?.level === 'high' || (townMeta.value[t.id]?.overdue || 0) > 0)
  .map(t => t.id))

// 镇街体检矩阵（15 属地 3×5 全景卡片，融合真实生态档案模拟数据）
const townMatrix = computed(() => towns.map(t => {
  const list = roleItems.value.filter(i => i.town === t.id)
  const high = list.filter(i => i.level === 'high').length
  const mid = list.filter(i => i.level === 'mid').length
  const overdue = overdueClues.value.filter(c => c.town === t.id).length
  const amtNum = list.reduce((s, i) => s + (i.amount || 0), 0) / 10000
  const amtWan = amtNum.toFixed(1)
  const heat = mapHeat.value[t.id] || { count: 0, level: null }
  const eco = townEcoProfiles[t.id] || {
    ecoScore: 86,
    supervisionRoom: '第一纪检监察室',
    sanziOnlineRate: 92,
    massSatisfaction: 93.0,
    talkWarnCount: 5,
    rectifyRate: 90,
    secretary: `${t.name}纪（工）委`,
    recentNote: '各项监督指标运行平稳，持续强化日常廉政提醒。',
  }
  return {
    id: t.id,
    name: t.kind === '开发区' ? '夏津经济开发区' : t.name,
    kind: t.kind,
    count: list.length,
    high,
    mid,
    overdue,
    amtNum,
    amtWan,
    level: (heat.level || 'none') as 'high' | 'mid' | 'low' | 'none',
    topDomain: townMeta.value[t.id]?.topDomain || '运行平稳',
    villages: t.villages.slice(0, 3).join(' · '),
    eco,
    items: list,
  }
}).sort((a, b) => b.count - a.count || b.overdue - a.overdue))

const filteredTownMatrix = computed(() => {
  const q = matrixSearch.value.trim()
  return townMatrix.value
    .filter(t => matrixFilter.value === 'all' || t.level === matrixFilter.value)
    .filter(t => !q || t.name.includes(q) || t.villages.includes(q) || t.eco.supervisionRoom.includes(q) || t.topDomain.includes(q))
    .slice()
    .sort((a, b) => {
      if (matrixSort.value === 'eco') return a.eco.ecoScore - b.eco.ecoScore
      if (matrixSort.value === 'amt') return b.amtNum - a.amtNum
      return b.count - a.count || b.overdue - a.overdue
    })
})

const inspectedTown = computed(() => townMatrix.value.find(t => t.id === inspectedTownId.value) || null)

const avgEcoScore = computed(() => {
  if (!townMatrix.value.length) return 0
  return (townMatrix.value.reduce((s, t) => s + t.eco.ecoScore, 0) / townMatrix.value.length).toFixed(1)
})

// 专项整治 4 大领域矩阵
const campaignCards = computed(() => [
  { key: 'assets', title: '农村集体“三资”管理', domain: '三资管理', to: '/solemn/app/supervision/assets', color: '#DC2626' },
  { key: 'subsidy', title: '惠民惠农财政补贴', domain: '惠民资金', to: '/solemn/app/supervision/subsidy', color: '#D97706' },
  { key: 'procurement', title: '工程建设招投标监督', domain: '工程招投标', to: '/solemn/app/supervision/procurement', color: '#2563EB' },
  { key: 'expense', title: '公务支出与作风建设', domain: '公务支出', to: '/solemn/app/supervision/expense', color: '#0F766E' },
].map(c => {
  const list = risk.items.filter(i => i.domain === c.domain)
  const high = list.filter(i => i.level === 'high').length
  const done = list.filter(i => i.status !== 'open').length
  const amt = (list.reduce((s, i) => s + (i.amount || 0), 0) / 10000).toFixed(1)
  return { ...c, total: list.length, high, done, pct: list.length ? Math.round((done / list.length) * 100) : 0, amt }
}))

const highAmountSignals = computed(() => {
  const seen = new Set<string>()
  return risk.active
    .filter(i => ['三资管理', '惠民资金', '工程招投标', '公务支出'].includes(i.domain))
    .filter(i => !campaignDomainFilter.value || i.domain === campaignDomainFilter.value)
    .slice()
    .sort((a, b) => (b.amount || 0) - (a.amount || 0))
    .filter(i => {
      const k = `${i.town || ''}:${i.title}`
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
    .slice(0, 10)
})

// 去重后的待办信访清单（支持按超期/高价值/办理中筛选）
const uniqueClues = computed(() => {
  const seen = new Set<string>()
  return pendingClues.value.filter(c => {
    const k = `${c.town}:${c.village}:${c.parsed.fields.issue.value.slice(0, 10)}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
})

const filteredClues = computed(() => uniqueClues.value.filter(c => {
  if (petitionFilter.value === 'overdue') return c.dl.state === '已超期'
  if (petitionFilter.value === 'highValue') return c.grading.highValue
  if (petitionFilter.value === 'normal') return c.dl.state !== '已超期'
  return true
}))

const selectedClue = computed(() => uniqueClues.value.find(c => c.id === selectedClueId.value) || null)

const rectifyList = computed(() => insp.issues.map(i => {
  const st = insp.stateOf(i.id)
  return { ...i, status: st.status, isOver: st.status !== '已销号' && i.deadline < today() }
}))

const filteredRectifyList = computed(() => rectifyList.value.filter(r => {
  if (rectifyFilter.value === 'over') return r.isOver
  if (rectifyFilter.value === 'done') return r.status === '已销号'
  if (rectifyFilter.value === 'doing') return !r.isOver && r.status !== '已销号'
  return true
}))

const enrichedCases = computed(() => cs.cases.map((c, idx) => {
  const base = caseEnrichFallback[idx % caseEnrichFallback.length]!
  const st = c.stage || ''
  const stageIndex = st.includes('执行') ? 4 : st.includes('审理') ? 3 : st.includes('调查') ? 2 : st.includes('立案') ? 1 : base.stageIndex
  return { ...c, enrich: { ...base, stageIndex } }
}))

// ── 纪检“三分离”席位审批权限边界 ──────────────────────────────────
const canApproveClosure = computed(() => ['leader', 'shenli', 'jiandu'].includes(system.role))
const canApproveRectify = computed(() => ['leader', 'xuncha'].includes(system.role))

// ── 动态联动统计（真实响应线索、任务、销号变化，不再静态脱节） ──────────
const liveFourForms = computed(() => {
  const extraClosed = Math.max(0, doneTasks.value.length - 15)
  const counts = fourFormsData.map((f, idx) => idx === 0 ? f.count + extraClosed : f.count)
  const sum = Math.max(1, counts.reduce((s, n) => s + n, 0))
  return fourFormsData.map((f, idx) => {
    const c = counts[idx]!
    return { ...f, count: c, pct: Number(((c / sum) * 100).toFixed(1)) }
  })
})
const fourFormsTotal = computed(() => liveFourForms.value.reduce((s, f) => s + f.count, 0))

const liveChannels = computed(() => {
  const realMap: Record<string, number> = {}
  for (const c of clues.list) realMap[c.channel] = (realMap[c.channel] || 0) + 1
  const rows = [
    { name: '群众来信', count: (realMap['来信'] || 0) + 18, color: '#163C3D' },
    { name: '群众来访', count: (realMap['来访'] || 0) + 14, color: '#B68936' },
    { name: '12345 政务工单', count: (realMap['12345工单'] || 0) + 16, color: '#AE1922' },
    { name: '网络举报平台', count: (realMap['网络举报'] || 0) + 11, color: '#2563EB' },
    { name: '涉纪舆情转办', count: (realMap['舆情转办'] || 0) + 5, color: '#187552' },
  ]
  const total = Math.max(1, rows.reduce((s, r) => s + r.count, 0))
  return rows.map(r => ({ ...r, pct: Math.round((r.count / total) * 100) }))
})
const liveChannelsTotal = computed(() => liveChannels.value.reduce((s, r) => s + r.count, 0))

const liveSlaStats = computed(() => {
  const over = overdueClues.value.length
  const near = pendingClues.value.filter(c => c.dl.state !== '已超期' && c.dl.left <= 3).length
  const normal = Math.max(0, pendingClues.value.length - over - near)
  const fastDone = doneTasks.value.length
  return [
    { label: '已快速办结', count: fastDone, tone: 'ok' as const, desc: '核查材料齐全并完成人工确认闭环' },
    { label: '正常时限办理', count: normal, tone: 'chrome' as const, desc: '按期推进初核、谈话与账目调取' },
    { label: '临期预警(≤3天)', count: near, tone: 'warn' as const, desc: '系统自动向承办镇街发送黄色提醒' },
    { label: '超期挂牌督办', count: over, tone: 'red' as const, desc: '发函催办并计入季度考核扣分项' },
  ]
})

// ── 沙盘快速检索（镇街 / 村居 / 疑点人名一键飞转三维定位） ──────────────
const mapSearchMatches = computed(() => {
  const q = mapQuickSearch.value.trim()
  if (!q) return []
  const riskHits = roleItems.value
    .filter(i => i.title.includes(q) || (i.village && i.village.includes(q)) || (i.town && townName(i.town).includes(q)))
    .slice(0, 5)
    .map(i => ({ kind: 'risk' as const, id: i.id, title: i.title, sub: `${i.town ? townName(i.town) : '县直'}${i.village ? ` · ${i.village}` : ''}` }))
  const townHits = towns
    .filter(t => t.name.includes(q) || t.villages.some(v => v.includes(q)))
    .slice(0, 3)
    .map(t => ({ kind: 'town' as const, id: t.id, title: t.name, sub: t.villages.join(' · ') || t.kind }))
  return [...riskHits, ...townHits].slice(0, 6)
})

async function ensureMapVisible() {
  if (activeBay.value !== 'map') {
    activeBay.value = 'map'
    await nextTick()
    await new Promise<void>(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve())))
    window.dispatchEvent(new Event('resize'))
  }
}

async function jumpTownOnMap(id: string) {
  mapQuickSearch.value = ''
  mapDrawerOpen.value = true
  await ensureMapVisible()
  mapScopeMode.value = 'county'
  selectTown(id)
}

async function jumpRiskOnMap(id: string) {
  mapQuickSearch.value = ''
  mapDrawerOpen.value = true
  await ensureMapVisible()
  mapScopeMode.value = 'county'
  focusedRiskId.value = id
}

function urgeClue(id: string, label: string, assignee: string) {
  const rec = system.urgeTarget(id, { targetLabel: label, assignee, module: 'clues' })
  toast(`已第 ${rec.count} 次向「${assignee}」发出督办催办令`, 'ok')
  urgeLetterData.value = {
    id,
    code: `夏纪督〔2026〕${String(100 + rec.count).padStart(3, '0')}号`,
    town: assignee,
    target: label,
    count: rec.count,
    date: today(),
  }
}

function advanceSelectedClue() {
  if (!selectedClue.value) return
  const c = selectedClue.value
  clues.advance(c.id, '指挥中心研判推进，交办镇街与联系室联合核查')
  if (!system.taskFor(c.id)) {
    system.createTask({
      title: `核查：${c.townName}${c.village} · ${c.parsed.fields.issue.value}`,
      module: 'clues',
      feature: 'linkage',
      sourceId: c.id,
      sourceLabel: c.id,
      level: c.grading.highValue ? 'high' : 'mid',
      assignee: `${c.townName}纪委`,
      deadline: addDays(today(), c.grading.highValue ? 7 : 15),
    })
  }
  toast(`线索 ${c.id} 已推进并同步生成核查督办任务`, 'ok')
}

function returnSelectedClue() {
  if (!selectedClue.value) return
  const c = selectedClue.value
  clues.returnForSupplement(c.id, `退回「${c.townName}纪委」补充核查材料与当事人谈话笔录`)
  toast(`线索 ${c.id} 已退回「${c.townName}纪委」补充核查并写入流转轨迹`, 'warn')
}

function closeSelectedClue() {
  if (!selectedClue.value) return
  if (!canApproveClosure.value) {
    clues.submitForApproval(selectedClue.value.id, `由「${currentSeat.value.label}」初核完毕，按三分离权限提交委领导/审理室终审`)
    toast(`当前「${currentSeat.value.label}」无终审权，已按程序提交委领导/审理室终审`, 'info')
    selectedClueId.value = null
    return
  }
  const id = selectedClue.value.id
  clues.setDisposition(id, '予以了结', '经指挥中心核验，事实已查清并予以了结归档')
  toast(`线索 ${id} 已完成闭环了结`, 'ok')
  selectedClueId.value = null
}

function openRectifyModal(id: string) {
  rectifyModalId.value = id
  rectifyActionNote.value = '经复核，整改措施已落实到位，佐证台账齐全，准予销号。'
}

function confirmRectifyClose() {
  if (!rectifyModalId.value) return
  const id = rectifyModalId.value
  if (!canApproveRectify.value) {
    insp.saveRectify(id, `${rectifyActionNote.value}（佐证：${rectifyEvidence.value.join('、')}）`, rectifyEvidence.value)
    insp.setStatus(id, '待复核', `由「${currentSeat.value.label}」提交整改佐证，转巡察办复核销号`)
    toast(`已提交佐证材料并流转至「待复核」状态`, 'info')
    rectifyModalId.value = null
    return
  }
  insp.saveRectify(id, `${rectifyActionNote.value}（佐证：${rectifyEvidence.value.join('、')}）`, rectifyEvidence.value)
  insp.setStatus(id, '已销号', `核验佐证（${rectifyEvidence.value.join('、')}）齐全，确认销号`)
  toast(`巡察反馈问题 ${id} 已核验佐证并确认销号`, 'ok')
  rectifyModalId.value = null
}

function returnRectifyFix() {
  if (!rectifyModalId.value) return
  const id = rectifyModalId.value
  insp.setStatus(id, '整改中', '材料不完整，退回责任单位限期补充佐证后重报')
  toast(`已将 ${id} 退回责任单位补充整改`, 'warn')
  rectifyModalId.value = null
}

// ── 涉纪舆情监督重点舱数据与四分流闭环（不含小红书） ───────────────────
const opinionSourceStats = computed(() => {
  const counts: Record<string, { name: string; count: number; color: string }> = {}
  for (const p of opinion.posts) {
    if (p.sourceId === 'xhs' || p.sourceShort.includes('小红书')) continue
    const key = p.sourceShort
    if (!counts[key]) {
      const src = opinion.mediaSources.find(s => s.id === p.sourceId)
      counts[key] = { name: key, count: 0, color: src?.badgeColor || '#163C3D' }
    }
    counts[key]!.count++
  }
  const list = Object.values(counts).sort((a, b) => b.count - a.count).slice(0, 6)
  const total = Math.max(1, list.reduce((s, x) => s + x.count, 0))
  return list.map(x => ({ ...x, pct: Math.round((x.count / total) * 100) }))
})

const isOpinionDisposed = (t: typeof opinion.activeTopics[number]) => Boolean(t.disposition) || t.statusBucket === 'handled'
const opinionPendingCount = computed(() => opinion.activeTopics.filter(t => !isOpinionDisposed(t)).length)
const opinionHighPendingCount = computed(() => opinion.activeTopics.filter(t => !isOpinionDisposed(t) && t.level === 'high').length)
const opinionDisposedCount = computed(() => opinion.activeTopics.filter(isOpinionDisposed).length)

const briefingMeta = computed(() => ({
  week: { issueNo: '第 18 期（本周动态）', range: '近 7 日动态巡检周期', focus: '重点盯防本周新增超期交办与涉纪舆情苗头，做到日清周结。' },
  month: { issueNo: '第 18 期（本月汇总）', range: '本月全县执纪统计周期', focus: '紧盯农村集体“三资”发包、惠民补贴与工程招投标大额疑点穿透核查。' },
  quarter: { issueNo: '第 18 期（本季全盘）', range: '本季度政治生态体检周期', focus: '统筹巡察整改销号、四种形态运用与“清风鄃城”长效制度补丁落地。' },
})[briefingPeriod.value])

const filteredOpinionTopics = computed(() => {
  const q = opinionSearch.value.trim()
  return opinion.activeTopics
    .filter(t => {
      if (opinionFilter.value === 'pending') return !isOpinionDisposed(t)
      if (opinionFilter.value === 'high') return !isOpinionDisposed(t) && t.level === 'high'
      if (opinionFilter.value === 'cross') return t.crossMatches.length > 0
      if (opinionFilter.value === 'handled') return isOpinionDisposed(t)
      return true
    })
    .filter(t => !q || t.title.includes(q) || t.townName.includes(q) || t.category.includes(q) || t.summary.includes(q))
})

function opinionToArchive(t: typeof opinion.activeTopics[number]) {
  opinion.archiveNonDiscipline(
    t.id,
    '非纪检民生诉求',
    `经研判「${t.title}」属一般公共民生诉求，非党员干部违纪违法问题，按程序转属地职能部门答复并归档。`,
  )
  toast(`舆情已按「非涉纪归档」完成闭环`, 'ok')
}

function opinionToClue(t: typeof opinion.activeTopics[number]) {
  opinion.transferToClue(t.id, {
    accused: t.entities.people[0] || `${t.townName}相关责任人`,
    issue: t.title,
    content: t.summary,
    note: '清风指挥屏涉纪舆情研判转信访问题线索',
  })
  toast(`舆情「${t.title.slice(0, 14)}…」已转入信访线索库`, 'ok')
}

function opinionToVerify(t: typeof opinion.activeTopics[number]) {
  opinion.createVerifyTask(t.id, {
    assignee: `${t.townName}纪委`,
    deadline: addDays(today(), 5),
    note: '清风指挥屏涉纪舆情直派核查任务',
  })
  toast(`已向「${t.townName}纪委」下发涉纪舆情核查任务`, 'ok')
}

function opinionToClarify(t: typeof opinion.activeTopics[number]) {
  opinion.proposeClarification(t.id, {
    targetName: t.entities.people[0] || `${t.townName}干部`,
    basis: '经核实网传信息与事实不符，拟按程序予以澄清正名',
    scope: '镇街及村居公开栏',
  })
  toast(`已为「${t.townName}」启动澄清正名程序`, 'ok')
}

function openAi(subject?: string) {
  if (subject) requestDossier(subject)
  aiOpen.value = true
}
</script>

<template>
  <div class="cmd-system" :class="`theme-${themeStyle}`">
    <!-- 顶部通栏：纯粹庄重礼仪主匾 + 精简政务功能钮（彻底告别顶栏拥挤） -->
    <header class="cmd-topbar">
      <div class="tb-brand">
        <span class="tb-seal"><BrandMark :size="24" /></span>
        <div class="tb-name">
          <div class="tb-title-row">
            <h1 class="serif">夏津县纪委监委 · 执纪监督指挥中心</h1>
            <span class="tb-chop serif" title="夏津县纪委监委廉洁文化品牌">清风鄃城</span>
          </div>
          <small>中共夏津县纪律检查委员会 · 夏津县监察委员会 ｜ 银城街道花园街 49 号</small>
        </div>
      </div>

      <div class="tb-actions">
        <button type="button" class="tb-btn" @click="briefingOpen = true" title="生成红头公文式本期监督态势专报">
          <FileText :size="13" /><span>红头专报</span>
        </button>
        <button type="button" class="tb-btn" @click="themeStyle = themeStyle === 'celadon' ? 'parchment' : 'celadon'">
          <Sun v-if="themeStyle === 'celadon'" :size="13" />
          <Moon v-else :size="13" />
          <span>{{ themeStyle === 'celadon' ? '宣瓷红头' : '青黛玉瓷' }}</span>
        </button>
        <button type="button" class="tb-btn gold" :class="{ on: aiOpen }" @click="aiOpen = !aiOpen">
          <Sparkles :size="13" /><span>纪法智脑</span>
        </button>
        <button type="button" class="tb-btn" @click="router.push('/cockpit')" title="切换回原版三栏地图驾驶舱">
          <span>对照原版</span>
        </button>
        <button type="button" class="tb-btn primary" @click="router.push('/solemn/workbench')">
          <span>管理工作台</span><ArrowRight :size="13" />
        </button>
        <button type="button" class="tb-icon" @click="resetOpen = true" title="恢复初始演示数据">
          <RotateCcw :size="13" />
        </button>
        <button type="button" class="tb-icon" @click="toggleFs" :title="isFs ? '退出全屏' : '全屏演示'">
          <Minimize2 v-if="isFs" :size="14" />
          <Maximize2 v-else :size="14" />
        </button>
      </div>
    </header>

    <!-- 次级鎏金礼仪席位带：5 大执纪指挥席位从容排布 + 实时指挥时钟 -->
    <div class="cmd-seatbar">
      <span class="sb-label serif">执纪指挥席位</span>
      <nav class="tb-seats" aria-label="执纪指挥席位">
        <button
          v-for="s in seats"
          :key="s.key"
          type="button"
          :class="{ on: system.role === s.key }"
          :title="`${s.label}（${s.tag}）`"
          @click="selectSeat(s.key)"
        >
          <strong>{{ s.label.replace(/席$/, '') }}</strong>
        </button>
      </nav>
      <div class="sb-right">
        <span class="sb-tag">{{ currentSeat.tag }}</span>
        <span class="sb-clock num"><i class="sb-live" />{{ nowDate }} · {{ nowClock }}</span>
      </div>
    </div>

    <!-- 主体：左侧竖向执纪导航坞 + 右侧全幅多视图专业执纪舱 -->
    <div class="cmd-body">
      <aside class="cmd-rail">
        <div class="rail-badge">
          <div class="rb-top">
            <span>当前执纪席位</span>
            <em class="rb-motto serif">崇廉 · 尚廉 · 守廉</em>
          </div>
          <strong class="serif">{{ currentSeat.label }}</strong>
          <small>{{ nowDate }} · {{ nowClock }}</small>
        </div>

        <nav class="rail-nav" aria-label="执纪业务舱切换">
          <button
            v-for="b in bays"
            :key="b.key"
            type="button"
            :class="{ on: activeBay === b.key }"
            @click="activeBay = b.key"
          >
            <span class="rn-ic"><component :is="b.icon" :size="16" /></span>
            <span class="rn-txt">
              <strong>{{ b.title }}</strong>
              <small>{{ b.sub }}</small>
            </span>
            <em v-if="bayBadges[b.key]" class="rn-badge num">{{ bayBadges[b.key] }}</em>
          </button>
        </nav>

        <div class="rail-metrics">
          <div class="rm-top">
            <span class="rm-head">全县执纪实时总盘</span>
            <b class="num c-ok">{{ closureRate }}%</b>
          </div>
          <div class="rm-prog"><i :style="{ width: `${closureRate}%` }" /></div>
          <div class="rm-grid">
            <div><b class="num">{{ roleItems.length }}</b><span>归集疑点</span></div>
            <div><b class="num c-red">{{ highRiskCount }}</b><span>红色高危</span></div>
            <div><b class="num c-warn">{{ overdueTotal }}</b><span>超期督办</span></div>
            <div><b class="num c-gold">{{ totalAmountWan }}万</b><span>涉及资金</span></div>
          </div>
        </div>

        <div class="rail-foot">
          <span>{{ xiajinProfile.villagesCount }} 行政村 · {{ xiajinProfile.communitiesCount }} 社区</span>
          <small>{{ businessDateLabel() }}</small>
        </div>
      </aside>

      <!-- 主工作舞台：5 个完全独立的专业执纪视图 -->
      <main class="cmd-stage">
        <!-- 舱①：超大视野 1:1 实景三维沙盘（始终保持有效画布尺寸，避免 display:none 导致 AMap 坐标投影 NaN 崩溃） -->
        <section class="bay bay-map" :class="{ 'bay-hidden': activeBay !== 'map' }">
          <!-- 独立全宽精装玉瓷 KPI 仪匾带（绝不遮挡地图与顶部控件） -->
          <div class="bm-kpi-strip">
            <button
              v-for="k in topKpis"
              :key="k.label"
              type="button"
              class="bmk-card"
              :class="`tone-${k.tone}`"
              @click="k.click"
            >
              <span class="bmk-lbl">{{ k.label }}</span>
              <div class="bmk-val-row">
                <strong class="num">{{ k.value }}<small>{{ k.unit }}</small></strong>
                <em class="bmk-sub">{{ k.sub }}</em>
              </div>
            </button>
            <button type="button" class="bmk-drawer-btn" @click="mapDrawerOpen = !mapDrawerOpen" :title="mapDrawerOpen ? '收起右侧执纪抽屉' : '展开右侧执纪抽屉'">
              <PanelRightClose v-if="mapDrawerOpen" :size="15" />
              <PanelRightOpen v-else :size="15" />
              <span>{{ mapDrawerOpen ? '收起抽屉' : '展开抽屉' }}</span>
            </button>
          </div>

          <!-- 下方纯净三维地图舞台（动态避让左浮岛与右抽屉，底部工具栏原生可点） -->
          <div class="bm-stage" :class="{ 'drawer-open': mapDrawerOpen, 'left-open': mapLeftFloatOpen }">
            <div class="bm-canvas">
              <TownHeatMap
                :data="mapHeat"
                :items="roleItems"
                :selected="selectedTown"
                :focused-risk-id="focusedRiskId"
                :initial-mode="mapMode"
                :force-dark="false"
                :dispatch-towns="dispatchTowns"
                :town-meta="townMeta"
                fullbleed
                compact-hud
                :show-weather="false"
                default-heat
                default-clean-poi
                :auto-arcs="true"
                :auto-radar="true"
                v-model:camera-scope="mapScopeMode"
                :show-detail="false"
                :selected-village="selectedVillage"
                @select-village="selectVillage"
                @select="id => { selectTown(id); if (id) mapDrawerOpen = true }"
                @focus-risk="id => { focusedRiskId = id; if (id) mapDrawerOpen = true }"
                @update:mode="m => mapMode = m"
              />
            </div>

            <!-- 左侧可收折「清风研判」单卡三标签微舱 + 沙盘快速定位框 -->
            <div class="bm-left-dock">
              <div class="bm-left-bar">
                <button type="button" class="bm-left-toggle" @click="mapLeftFloatOpen = !mapLeftFloatOpen" :title="mapLeftFloatOpen ? '收起左浮窗以享全幅地图' : '展开监督研判浮窗'">
                  <EyeOff v-if="mapLeftFloatOpen" :size="12" />
                  <Eye v-else :size="12" />
                  <span>{{ mapLeftFloatOpen ? '沉浸地图' : '展开研判' }}</span>
                </button>
                <div class="bm-qsearch">
                  <Search :size="11" />
                  <input v-model="mapQuickSearch" type="text" placeholder="定位村居/人名…" />
                  <button v-if="mapQuickSearch" type="button" @click="mapQuickSearch = ''"><X :size="10" /></button>
                </div>
              </div>
              <div v-if="mapSearchMatches.length" class="bm-qdrop">
                <button
                  v-for="m in mapSearchMatches"
                  :key="`${m.kind}-${m.id}`"
                  type="button"
                  @click="m.kind === 'risk' ? jumpRiskOnMap(m.id) : jumpTownOnMap(m.id)"
                >
                  <strong>{{ m.title }}</strong>
                  <small>{{ m.sub }}</small>
                </button>
              </div>

              <div v-if="mapLeftFloatOpen" class="bm-glass-card">
                <div class="bgc-tabs">
                  <button type="button" :class="{ on: leftFloatTab === 'domain' }" @click="leftFloatTab = 'domain'">领域构成</button>
                  <button type="button" :class="{ on: leftFloatTab === 'trend' }" @click="leftFloatTab = 'trend'">8周走势</button>
                  <button type="button" :class="{ on: leftFloatTab === 'forms' }" @click="leftFloatTab = 'forms'">四种形态</button>
                </div>

                <template v-if="leftFloatTab === 'domain'">
                  <div class="bgc-head">
                    <strong class="serif">监督领域分布</strong>
                    <button v-if="selectedDomain" type="button" class="bgc-clear" @click="selectedDomain = ''">{{ selectedDomain }} ×</button>
                    <small v-else>点击联动地图</small>
                  </div>
                  <div class="bgc-donut">
                    <svg width="74" height="74" viewBox="0 0 80 80" aria-hidden="true">
                      <path
                        v-for="a in donutArcs"
                        :key="a.label"
                        :d="a.d"
                        :fill="a.color"
                        :opacity="!selectedDomain || selectedDomain === a.label ? 1 : .25"
                        class="bgc-arc"
                        @click="selectedDomain = selectedDomain === a.label ? '' : a.label"
                      />
                      <text x="40" y="38" text-anchor="middle" class="bgc-dval num">{{ roleItems.length }}</text>
                      <text x="40" y="50" text-anchor="middle" class="bgc-dlbl">疑点</text>
                    </svg>
                    <ul>
                      <li
                        v-for="d in domainList"
                        :key="d.label"
                        :class="{ on: selectedDomain === d.label, dim: selectedDomain && selectedDomain !== d.label }"
                        @click="selectedDomain = selectedDomain === d.label ? '' : d.label"
                      >
                        <i :style="{ background: d.color }" /><span>{{ d.label }}</span><b class="num">{{ d.value }}</b>
                      </li>
                    </ul>
                  </div>
                </template>

                <template v-else-if="leftFloatTab === 'trend'">
                  <div class="bgc-head">
                    <strong class="serif"><TrendingUp :size="12" />近 8 周执纪走势</strong>
                    <small class="num">本周 {{ sparkData.latestClues }}/{{ sparkData.latestTasks }}</small>
                  </div>
                  <svg viewBox="0 0 230 56" class="bgc-spark" aria-hidden="true">
                    <path :d="sparkData.a1" class="sp-area" />
                    <path :d="sparkData.l1" class="sp-l1" />
                    <path :d="sparkData.l2" class="sp-l2" />
                  </svg>
                  <div class="bgc-legend">
                    <span><i class="lg-1" />新增线索</span>
                    <span><i class="lg-2" />核查任务</span>
                    <button type="button" class="lg-ai" @click="openAi(clues.graph.repeated[0]?.label)">智脑研判 ›</button>
                  </div>
                </template>

                <template v-else>
                  <div class="bgc-head">
                    <strong class="serif"><Layers :size="12" />四种形态结构</strong>
                    <button type="button" class="lg-ai" @click="activeBay = 'cases'">详表 ›</button>
                  </div>
                  <div class="ff-bar">
                    <i v-for="f in liveFourForms" :key="f.form" :style="{ width: `${f.pct}%`, background: f.color }" :title="`${f.form}：${f.count}人次（${f.pct}%）`" />
                  </div>
                  <div class="ff-mini">
                    <span v-for="f in liveFourForms" :key="f.form"><i :style="{ background: f.color }" />{{ f.short }}<b class="num">{{ f.pct }}%</b></span>
                  </div>
                </template>
              </div>
            </div>

            <!-- 右侧可收折执纪穿透抽屉（三标签：态势速览 / 实时动态 / 15镇街，选中点位自动进入处置抽屉） -->
            <aside v-if="mapDrawerOpen" class="bm-drawer">
              <RiskPointDrawer
                v-if="focusedItem"
                :item="focusedItem"
                :dark="false"
                inline
                @close="focusedRiskId = ''"
                @open-ai="openAi"
              />
              <MapIssuePanel
                v-else-if="selectedTown || drawerTab === 'towns'"
                :items="roleItems"
                :selected="selectedTown"
                :focused-id="focusedRiskId"
                v-model:village="selectedVillage"
                back-label="返回态势速览"
                :allow-overview-back="!selectedTown"
                @select="selectTown"
                @focus="id => focusedRiskId = id"
                @back="() => { if (selectedTown) selectTown(''); else drawerTab = 'overview' }"
              />
              <div v-else class="bd-overview">
                <div class="bdo-tabs bdo-tabs-3">
                  <button type="button" :class="{ on: drawerTab === 'overview' }" @click="drawerTab = 'overview'">态势速览</button>
                  <button type="button" :class="{ on: drawerTab === 'feed' }" @click="drawerTab = 'feed'">实时动态</button>
                  <button type="button" @click="drawerTab = 'towns'">15 镇街</button>
                </div>

                <template v-if="drawerTab === 'overview'">
                  <div class="bdo-gauge">
                    <svg width="76" height="46" viewBox="0 0 74 44" aria-hidden="true">
                      <path d="M7,38 A30,30 0 0 1 67,38" fill="none" stroke-width="6" stroke-linecap="round" class="gd-bg" />
                      <path d="M7,38 A30,30 0 0 1 67,38" fill="none" stroke-width="6" stroke-linecap="round" class="gd-fg" :stroke-dasharray="gaugeArc" />
                      <text x="37" y="34" text-anchor="middle" class="gd-val num">{{ closureRate }}%</text>
                    </svg>
                    <div class="bdo-ginfo">
                      <strong>人工确认闭环办结率</strong>
                      <span>已结 <b class="num">{{ doneTasks.length }}</b> · 在办 <b class="num">{{ doingTasks.length }}</b> · 生态均分 <b class="num c-ok">{{ avgEcoScore }}</b></span>
                    </div>
                  </div>

                  <div class="bdo-sec">
                    <div class="bdo-sh"><span>重点预警镇街 TOP5</span><button type="button" @click="activeBay = 'matrix'">矩阵全景 ›</button></div>
                    <div class="bdo-towns">
                      <button v-for="t in townMatrix.slice(0, 5)" :key="t.id" type="button" class="bdo-trow" :class="`lv-${t.level}`" @click="selectTown(t.id)">
                        <i class="bt-dot" /><span>{{ t.name }}</span><em class="bt-eco num">{{ t.eco.ecoScore }}分</em><b class="num">{{ t.count }} 条</b>
                      </button>
                    </div>
                  </div>

                  <div class="bdo-sec bdo-grow">
                    <div class="bdo-sh"><span>超期急办直达催办</span><button type="button" @click="activeBay = 'petitions'">全部 ›</button></div>
                    <div class="bdo-urg">
                      <div v-for="c in uniqueClues.slice(0, 3)" :key="c.id" class="bu-row">
                        <div class="bu-m" @click="selectTown(c.town)">
                          <strong>{{ c.parsed.fields.accused.value || c.village }} · {{ c.parsed.fields.issue.value }}</strong>
                          <small>{{ c.townName }} · {{ c.dl.state === '已超期' ? `超期 ${Math.abs(c.dl.left)} 天` : `余 ${c.dl.left} 天` }}</small>
                        </div>
                        <button type="button" class="bu-btn" @click="urgeClue(c.id, `${c.townName}信访件`, `${c.townName}纪委`)">
                          {{ system.urgeOf(c.id) ? `已催${system.urgeOf(c.id)!.count}` : '催办' }}
                        </button>
                      </div>
                    </div>
                  </div>
                </template>

                <template v-else-if="drawerTab === 'feed'">
                  <div class="bdo-sh"><span><Radio :size="11" /> 县乡执纪指挥实时动态</span><small class="num">{{ liveDispatches.length }} 条</small></div>
                  <div class="bdo-feed">
                    <div
                      v-for="d in liveDispatches"
                      :key="d.id"
                      class="bf-item"
                      @click="() => { const m = townMatrix.find(x => x.name.includes(d.town.replace(/镇|街道|乡/, ''))); if (m) selectTown(m.id) }"
                    >
                      <div class="bf-top">
                        <span class="bf-type" :class="`t-${d.tone}`">{{ d.type }}</span>
                        <strong>{{ d.town }} · {{ d.room }}</strong>
                        <small class="num">{{ d.time }}</small>
                      </div>
                      <p>{{ d.content }}</p>
                    </div>
                  </div>
                </template>
              </div>
            </aside>
          </div>
        </section>

        <!-- 舱②：15 镇街/经开区全景纪检体检矩阵（3×5 深度档案卡片 + 筛选搜索 + 体检详情弹窗） -->
        <section v-if="activeBay === 'matrix'" class="bay bay-scroll">
          <div class="bay-head">
            <div>
              <h2 class="serif">夏津县 15 属地单元政治生态与风险体检矩阵</h2>
              <p>按「{{ currentSeat.label }}」口径实时汇总 · 生态均分 <b class="num c-ok">{{ avgEcoScore }}</b> 分 · 支持筛选排序</p>
            </div>
            <div class="bh-stats">
              <button type="button" class="pill all" :class="{ on: matrixFilter === 'all' }" @click="matrixFilter = 'all'">全部 {{ townMatrix.length }}</button>
              <button type="button" class="pill red" :class="{ on: matrixFilter === 'high' }" @click="matrixFilter = 'high'">红警 {{ townMatrix.filter(t => t.level === 'high').length }}</button>
              <button type="button" class="pill warn" :class="{ on: matrixFilter === 'mid' }" @click="matrixFilter = 'mid'">橙警 {{ townMatrix.filter(t => t.level === 'mid').length }}</button>
              <button type="button" class="pill low" :class="{ on: matrixFilter === 'low' }" @click="matrixFilter = 'low'">关注 {{ townMatrix.filter(t => t.level === 'low').length }}</button>
              <button type="button" class="pill ok" :class="{ on: matrixFilter === 'none' }" @click="matrixFilter = 'none'">平稳 {{ townMatrix.filter(t => t.level === 'none').length }}</button>
            </div>
          </div>

          <div class="filter-bar">
            <div class="fb-search">
              <Search :size="13" />
              <input v-model="matrixSearch" type="text" placeholder="检索镇街、村庄、联系纪检监察室或高发领域…" />
              <button v-if="matrixSearch" type="button" class="fb-clr" @click="matrixSearch = ''"><X :size="12" /></button>
            </div>
            <div class="fb-sort">
              <span>排序口径：</span>
              <button type="button" :class="{ on: matrixSort === 'count' }" @click="matrixSort = 'count'">按疑点数</button>
              <button type="button" :class="{ on: matrixSort === 'eco' }" @click="matrixSort = 'eco'">按生态分(低→高)</button>
              <button type="button" :class="{ on: matrixSort === 'amt' }" @click="matrixSort = 'amt'">按涉及资金</button>
            </div>
          </div>

          <div v-if="!filteredTownMatrix.length" class="mx-empty">
            <span>当前筛选或检索条件下无匹配属地单元</span>
            <button type="button" class="bu-btn" @click="matrixFilter = 'all'; matrixSearch = ''">重置筛选</button>
          </div>
          <div v-else class="matrix-grid">
            <article
              v-for="(t, idx) in filteredTownMatrix"
              :key="t.id"
              class="mx-card"
              :class="`lv-${t.level}`"
              @click="jumpTownOnMap(t.id)"
            >
              <header>
                <div class="mx-title-wrap">
                  <span class="mx-idx num">{{ String(idx + 1).padStart(2, '0') }}</span>
                  <div>
                    <h3>{{ t.name }}</h3>
                    <small>{{ t.eco.supervisionRoom }} · {{ t.villages ? t.villages : t.kind }}</small>
                  </div>
                </div>
                <div class="mx-badges">
                  <span class="mx-eco num" :class="{ low: t.eco.ecoScore < 82 }">生态 {{ t.eco.ecoScore }}分</span>
                  <span class="mx-lv">{{ t.level === 'high' ? '红警' : t.level === 'mid' ? '橙警' : t.level === 'low' ? '关注' : '平稳' }}</span>
                </div>
              </header>
              <div class="mx-meter">
                <i class="mm-fill" :style="{ width: `${Math.min(100, Math.round((t.count / Math.max(1, townMatrix[0]?.count || 1)) * 100))}%` }" />
              </div>
              <div class="mx-nums">
                <div><b class="num">{{ t.count }}</b><span>疑点总数</span></div>
                <div><b class="num c-red">{{ t.high }}</b><span>红警高危</span></div>
                <div><b class="num c-warn">{{ t.overdue }}</b><span>超期交办</span></div>
                <div><b class="num c-gold">{{ t.amtWan }}万</b><span>涉及资金</span></div>
              </div>
              <div class="mx-eco-row">
                <span>三资公开 <b class="num">{{ t.eco.sanziOnlineRate }}%</b></span>
                <span>整改销号 <b class="num">{{ t.eco.rectifyRate }}%</b></span>
                <span>群众满意 <b class="num c-ok">{{ t.eco.massSatisfaction }}%</b></span>
              </div>
              <p class="mx-note">{{ t.eco.recentNote }}</p>
              <footer>
                <span>高发：<b>{{ t.topDomain }}</b></span>
                <div class="mx-fbtns">
                  <button type="button" class="mx-arch" @click.stop="inspectedTownId = t.id">体检档案</button>
                  <span class="mx-go">地图穿透 <ChevronRight :size="12" /></span>
                </div>
              </footer>
            </article>
          </div>
        </section>

        <!-- 舱③（重点）：涉纪舆情监督与四分流闭环专屏（抖音/微博/贴吧/微信/问政，已剔除小红书） -->
        <section v-if="activeBay === 'opinion'" class="bay bay-scroll">
          <div class="bay-head">
            <div>
              <h2 class="serif">夏津县涉纪舆情公开监测、跨库碰撞与四分流闭环专屏</h2>
              <p>实时巡检抖音、微博、本地贴吧、微信公众号、今日头条及主流问政平台 · 发现涉纪苗头一键转线索、核查或澄清正名</p>
            </div>
            <div class="bh-actions">
              <RouterLink to="/solemn/app/opinion/collection" class="bh-link">公开采集 ›</RouterLink>
              <RouterLink to="/solemn/app/opinion/reports" class="bh-link">舆情专报 ›</RouterLink>
              <RouterLink to="/solemn/app/opinion/alerts" class="bh-link pri">预警研判中心 ›</RouterLink>
            </div>
          </div>

          <div class="bay-kpi-strip">
            <div class="bk-item"><span>监测活跃舆情</span><strong class="num">{{ opinion.activeTopics.length }}<small>项</small></strong><em>全网合规公开原声 {{ opinion.posts.length }} 条</em></div>
            <div class="bk-item red"><span>红色高危待研判</span><strong class="num">{{ opinionHighPendingCount }}<small>项</small></strong><em>待处置总量 {{ opinionPendingCount }} 项</em></div>
            <div class="bk-item gold"><span>跨库碰撞印证</span><strong class="num">{{ opinion.crossMatchedTopics.length }}<small>项</small></strong><em>与信访/三资/招投台账重合</em></div>
            <div class="bk-item ok"><span>已分流闭环处置</span><strong class="num">{{ opinionDisposedCount }}<small>项</small></strong><em>转线索 / 核查 / 澄清 / 归档</em></div>
          </div>

          <div class="split-2">
            <div class="panel-box">
              <div class="pb-head">
                <h3 class="serif"><Radio :size="15" />涉纪舆情苗头研判与四分流台账（{{ filteredOpinionTopics.length }} 项）</h3>
                <div class="mini-tabs">
                  <button type="button" :class="{ on: opinionFilter === 'all' }" @click="opinionFilter = 'all'">全部</button>
                  <button type="button" :class="{ on: opinionFilter === 'pending' }" @click="opinionFilter = 'pending'">待研判</button>
                  <button type="button" :class="{ on: opinionFilter === 'high' }" @click="opinionFilter = 'high'">红警</button>
                  <button type="button" :class="{ on: opinionFilter === 'cross' }" @click="opinionFilter = 'cross'">跨库印证</button>
                  <button type="button" :class="{ on: opinionFilter === 'handled' }" @click="opinionFilter = 'handled'">已处置</button>
                </div>
              </div>
              <div class="fb-search" style="max-width:none">
                <Search :size="13" />
                <input v-model="opinionSearch" type="text" placeholder="检索舆情标题、属地镇街、涉纪领域或摘要…" />
                <button v-if="opinionSearch" type="button" class="fb-clr" @click="opinionSearch = ''"><X :size="12" /></button>
              </div>
              <div class="table-list">
                <div v-if="!filteredOpinionTopics.length" class="mx-empty">
                  <span>当前筛选条件下暂无匹配舆情话题</span>
                  <button type="button" class="bu-btn" @click="opinionFilter = 'all'; opinionSearch = ''">查看全部</button>
                </div>
                <div v-for="t in filteredOpinionTopics" :key="t.id" class="op-card">
                  <div class="op-top">
                    <span class="tl-tag" :class="t.level === 'high' ? 'red' : t.level === 'mid' ? 'warn' : 'ok'">
                      {{ t.level === 'high' ? '红色高危' : t.level === 'mid' ? '橙色预警' : '一般关注' }}
                    </span>
                    <span class="dom-pill" style="border-color:#163C3D;color:#163C3D">{{ t.category }}</span>
                    <span v-if="t.crossMatches.length" class="tl-tag warn">跨库印证 {{ t.crossMatches.length }}</span>
                    <span class="tl-tag op-status" :class="isOpinionDisposed(t) ? 'ok' : 'red'">{{ t.statusText }}</span>
                  </div>
                  <strong class="op-title" @click="jumpTownOnMap(t.town)">{{ t.title }}</strong>
                  <p class="op-sum">{{ t.summary }}</p>
                  <div class="op-foot">
                    <small>{{ t.townName }}{{ t.village ? ` · ${t.village}` : '' }} ｜ 原声 {{ t.postCount }} 条 · 覆盖 {{ t.platformCount }} 平台 ｜ 最新 {{ t.lastSeen }}</small>
                    <div class="op-acts">
                      <button type="button" class="op-btn" @click="jumpTownOnMap(t.town)">三维定位</button>
                      <button type="button" class="op-btn" @click="openAi(`${t.townName} ${t.title}`)">智脑研判</button>
                      <template v-if="!isOpinionDisposed(t)">
                        <button type="button" class="op-btn pri" @click="opinionToClue(t)">转线索</button>
                        <button type="button" class="op-btn ok" @click="opinionToVerify(t)">派核查</button>
                        <button type="button" class="op-btn" @click="opinionToClarify(t)">澄清正名</button>
                        <button type="button" class="op-btn" @click="opinionToArchive(t)">非涉纪归档</button>
                      </template>
                      <span v-else class="tl-tag ok">已分流：{{ t.disposition?.action || '已处置' }}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div class="col-stack">
              <div class="panel-box">
                <div class="pb-head">
                  <h3 class="serif"><Activity :size="15" />合规公开监测信源分布</h3>
                  <RouterLink to="/solemn/app/opinion/topics">信源与词库 ›</RouterLink>
                </div>
                <div class="ch-bars">
                  <div v-for="s in opinionSourceStats" :key="s.name" class="ch-row">
                    <span class="ch-lbl">{{ s.name }}</span>
                    <div class="ch-track"><i :style="{ width: `${s.pct}%`, background: s.color }" /></div>
                    <b class="num ch-val">{{ s.count }} 条 ({{ s.pct }}%)</b>
                  </div>
                </div>
              </div>

              <div class="panel-box">
                <div class="pb-head">
                  <h3 class="serif"><Sparkles :size="15" />舆情监督研判总评与处置指引</h3>
                  <RouterLink to="/solemn/app/opinion/overview">态势总览 ›</RouterLink>
                </div>
                <p class="op-headline">{{ opinion.headline }}</p>
                <div class="op-tips">
                  <div><b>① 转信访线索</b><span>指向具体村居干部违纪违法的，一键直转信访台账立卷初核</span></div>
                  <div><b>② 交办核查</b><span>苗头性民生作风问题，限时 5 日派发属地镇街纪委实地核验</span></div>
                  <div><b>③ 澄清正名</b><span>经核查确属不实举报或恶意造谣的，依规启动澄清正名保护担当干部</span></div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- 舱④：信访受理与县乡联动督办专屏 -->
        <section v-if="activeBay === 'petitions'" class="bay bay-scroll">
          <div class="bay-head">
            <div>
              <h2 class="serif">群众信访受理、重复访预警与县乡交办督办专屏</h2>
              <p>实时贯通县信访室与 14 镇街纪委 · 支持渠道结构分析、原位研判单查看与一键发函催办</p>
            </div>
            <div class="bh-actions">
              <RouterLink to="/solemn/app/clues/intake" class="bh-link">信访录入 ›</RouterLink>
              <RouterLink to="/solemn/app/clues/grading" class="bh-link">智能初筛 ›</RouterLink>
              <RouterLink to="/solemn/app/clues/linkage" class="bh-link pri">县乡联动台账 ›</RouterLink>
            </div>
          </div>

          <div class="bay-kpi-strip">
            <div class="bk-item"><span>待处置信访件</span><strong class="num">{{ pendingClues.length }}<small>件</small></strong><em>去重独立事项 {{ uniqueClues.length }} 件</em></div>
            <div class="bk-item red"><span>超期交办督办</span><strong class="num">{{ overdueClues.length }}<small>件</small></strong><em>已纳入季度考核督办</em></div>
            <div class="bk-item gold"><span>重复访关联对象</span><strong class="num">{{ clues.graph.repeated.length }}<small>人</small></strong><em>智能图谱自动并案预警</em></div>
            <div class="bk-item ok"><span>涉纪舆情活跃监测</span><strong class="num">{{ opinion.activeTopics.length }}<small>项</small></strong><em>待研判 {{ opinion.pendingTopics.length }} 项</em></div>
          </div>

          <!-- 信访渠道分布 + 县乡交办时限结构双看板 -->
          <div class="split-2">
            <div class="panel-box">
              <div class="pb-head">
                <h3 class="serif"><Activity :size="15" />信访举报来源渠道分布（实时 {{ liveChannelsTotal }} 件次）</h3>
                <small>实时联动全县入库台账 · 动态计算占比</small>
              </div>
              <div class="ch-bars">
                <div v-for="ch in liveChannels" :key="ch.name" class="ch-row">
                  <span class="ch-lbl">{{ ch.name }}</span>
                  <div class="ch-track"><i :style="{ width: `${ch.pct}%`, background: ch.color }" /></div>
                  <b class="num ch-val">{{ ch.count }} 件 ({{ ch.pct }}%)</b>
                </div>
              </div>
            </div>

            <div class="panel-box">
              <div class="pb-head">
                <h3 class="serif"><Clock :size="15" />县乡交办时限监控结构</h3>
                <small>按办结 / 正常 / 临期 / 超期实时动态统计</small>
              </div>
              <div class="sla-grid">
                <div v-for="s in liveSlaStats" :key="s.label" class="sla-card" :class="`t-${s.tone}`">
                  <div class="sla-top"><span>{{ s.label }}</span><b class="num">{{ s.count }} 件</b></div>
                  <small>{{ s.desc }}</small>
                </div>
              </div>
            </div>
          </div>

          <div class="split-2">
            <div class="panel-box">
              <div class="pb-head">
                <h3 class="serif"><AlertTriangle :size="15" />在办与超期信访交办件（{{ filteredClues.length }}）</h3>
                <div class="mini-tabs">
                  <button type="button" :class="{ on: petitionFilter === 'all' }" @click="petitionFilter = 'all'">全部</button>
                  <button type="button" :class="{ on: petitionFilter === 'overdue' }" @click="petitionFilter = 'overdue'">已超期</button>
                  <button type="button" :class="{ on: petitionFilter === 'highValue' }" @click="petitionFilter = 'highValue'">高价值</button>
                  <button type="button" :class="{ on: petitionFilter === 'normal' }" @click="petitionFilter = 'normal'">办理中</button>
                </div>
              </div>
              <div class="table-list">
                <div v-for="c in filteredClues.slice(0, 8)" :key="c.id" class="tl-row clickable" @click="selectedClueId = c.id">
                  <div class="tl-main">
                    <strong>{{ c.parsed.fields.accused.value || c.village }} · {{ c.parsed.fields.issue.value }}</strong>
                    <small>{{ c.townName }} · {{ c.village }} · 来源：{{ c.channel }} · {{ c.dl.state === '已超期' ? `已超期 ${Math.abs(c.dl.left)} 天` : `剩余 ${c.dl.left} 天` }}</small>
                  </div>
                  <span class="tl-tag" :class="c.dl.state === '已超期' ? 'red' : c.grading.highValue ? 'warn' : 'ok'">
                    {{ c.dl.state === '已超期' ? '超期' : c.grading.highValue ? '高价值' : '办理中' }}
                  </span>
                  <button type="button" class="tl-btn" @click.stop="urgeClue(c.id, `${c.townName}信访件`, `${c.townName}纪委`)">
                    <BellRing :size="11" />{{ system.urgeOf(c.id) ? `已催 ${system.urgeOf(c.id)!.count}` : '催办' }}
                  </button>
                </div>
              </div>
            </div>

            <div class="col-stack">
              <div class="panel-box">
                <div class="pb-head">
                  <h3 class="serif"><Users :size="15" />高频重复访与叠加关联对象</h3>
                  <RouterLink to="/solemn/app/clues/dedupe">智能并案 ›</RouterLink>
                </div>
                <div class="rep-list">
                  <button v-for="p in clues.graph.repeated.slice(0, 4)" :key="p.id" type="button" class="rep-card" @click="openAi(p.label)">
                    <strong>{{ p.label }}</strong>
                    <span>关联 <b class="num c-red">{{ p.weight }}</b> 条线索 · 点击启动智脑研判 ›</span>
                  </button>
                </div>
              </div>

              <div class="panel-box">
                <div class="pb-head">
                  <h3 class="serif"><Clock :size="15" />涉纪舆情苗头监测（{{ opinion.activeTopics.length }}）</h3>
                  <RouterLink to="/solemn/app/opinion/alerts">舆情中心 ›</RouterLink>
                </div>
                <div class="table-list">
                  <div v-for="o in opinion.activeTopics.slice(0, 4)" :key="o.id" class="tl-row clickable" @click="openAi(o.townName)">
                    <div class="tl-main">
                      <strong>{{ o.title }}</strong>
                      <small>{{ o.townName }} · 状态：{{ o.statusText }} · 点击交由纪法智脑核查</small>
                    </div>
                    <span class="tl-tag red">舆情预警</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- 舱④：群众身边不正之风与集中整治穿透专屏 -->
        <section v-if="activeBay === 'campaign'" class="bay bay-scroll">
          <div class="bay-head">
            <div>
              <h2 class="serif">群众身边不正之风与腐败问题集中整治穿透专屏</h2>
              <p>覆盖农村“三资”、惠民资金、工程招投标、公务支出四大监督战场，融合银行流水异常链路核查</p>
            </div>
            <div class="bh-actions">
              <RouterLink to="/solemn/app/bankflow/batches" class="bh-link">银行流水穿透 ›</RouterLink>
              <RouterLink to="/solemn/app/supervision/campaign" class="bh-link pri">进入整治专题 ›</RouterLink>
            </div>
          </div>

          <!-- 集中整治阶段性成效金匾 -->
          <div class="bay-kpi-strip">
            <div v-for="a in campaignAchievements" :key="a.label" class="bk-item" :class="a.tone">
              <span>{{ a.label }}</span>
              <strong class="num">{{ a.value }}<small>{{ a.unit }}</small></strong>
              <em>{{ a.sub }}</em>
            </div>
          </div>

          <div class="camp-quad">
            <div
              v-for="c in campaignCards"
              :key="c.key"
              class="cq-card"
              :class="{ on: campaignDomainFilter === c.domain }"
              :style="{ '--accent': c.color }"
              @click="campaignDomainFilter = campaignDomainFilter === c.domain ? '' : c.domain"
            >
              <div class="cq-top">
                <h3 class="serif">{{ c.title }}</h3>
                <b class="num">{{ c.pct }}%</b>
              </div>
              <div class="cq-bar"><i :style="{ width: `${c.pct}%` }" /></div>
              <div class="cq-meta">
                <span>疑点 <b class="num">{{ c.total }}</b> 条</span>
                <span>高危 <b class="num c-red">{{ c.high }}</b> 条</span>
                <span>涉资 <b class="num c-gold">{{ c.amt }}</b> 万</span>
              </div>
              <div class="cq-foot">
                <small>{{ campaignDomainFilter === c.domain ? '已筛选下方台账（再点取消）' : '点击筛选下方高额台账' }}</small>
                <RouterLink :to="c.to" @click.stop>专题库 ›</RouterLink>
              </div>
            </div>
          </div>

          <!-- 银行流水异常穿透链路专区 -->
          <div class="panel-box">
            <div class="pb-head">
              <h3 class="serif"><GitBranch :size="15" />银行流水与关联账户穿透预警链路（{{ bankflowAlerts.length }} 条典型模型命中）</h3>
              <RouterLink to="/solemn/app/bankflow/batches">进入流水穿透工作台 ›</RouterLink>
            </div>
            <div class="bf-grid">
              <article v-for="b in bankflowAlerts" :key="b.id" class="bf-card" :class="b.riskLevel" @click="jumpTownOnMap(b.townId)">
                <div class="bfc-top">
                  <span class="dom-pill" :style="{ borderColor: domainColors[b.domain] || '#B68936', color: domainColors[b.domain] || '#B68936' }">{{ b.domain }}</span>
                  <span class="bfc-code num">{{ b.code }} · {{ b.town }}</span>
                  <b class="num c-gold bfc-amt">{{ b.amountWan }} 万</b>
                </div>
                <h4>{{ b.title }}</h4>
                <p>{{ b.summary }}</p>
                <div class="bfc-chain">
                  <span v-for="(st, i) in b.steps" :key="st">
                    <i>{{ i + 1 }}</i>{{ st }}
                  </span>
                </div>
                <div class="bfc-foot">
                  <span>特征：<b>{{ b.pattern }}</b>（涉及 {{ b.accountsCount }} 账户）</span>
                  <em>地图定位 ›</em>
                </div>
              </article>
            </div>
          </div>

          <div class="panel-box">
            <div class="pb-head">
              <h3 class="serif"><Landmark :size="15" />高额涉案监督疑点穿透台账（{{ campaignDomainFilter || '全领域' }} · 按涉案金额排序）</h3>
              <button v-if="campaignDomainFilter" type="button" class="bgc-clear" @click="campaignDomainFilter = ''">清除领域筛选 ×</button>
              <small v-else>点击任意行立即跳转三维地图并展开处置抽屉</small>
            </div>
            <div class="table-list">
              <div v-for="item in highAmountSignals" :key="item.id" class="tl-row clickable" @click="jumpRiskOnMap(item.id)">
                <span class="dom-pill" :style="{ borderColor: domainColors[item.domain], color: domainColors[item.domain] }">{{ item.domain }}</span>
                <div class="tl-main">
                  <strong>{{ item.title }}</strong>
                  <small>{{ item.town ? townName(item.town) : '县直单位' }}{{ item.village ? ` · ${item.village}` : '' }} · 办理阶段：{{ item.processStage || '待研判' }}</small>
                </div>
                <b class="num c-gold amt-col">{{ item.amount ? `${(item.amount / 10000).toFixed(2)} 万` : '待核实' }}</b>
                <span class="tl-tag" :class="item.level === 'high' ? 'red' : 'warn'">{{ item.level === 'high' ? '红色高危' : '橙色预警' }}</span>
              </div>
            </div>
          </div>
        </section>

        <!-- 舱⑤：审查调查案卷与巡察整改销号闭环专屏 -->
        <section v-if="activeBay === 'cases'" class="bay bay-scroll">
          <div class="bay-head">
            <div>
              <h2 class="serif">审查调查案卷审理、四种形态与巡察整改销号闭环专屏</h2>
              <p>四种形态处置统计 · 案卷五阶段证据核验 · 县委巡察轮次销号 · 清风鄃城以案促改</p>
            </div>
            <div class="bh-actions">
              <RouterLink to="/solemn/app/inspection/reading" class="bh-link">巡察智能阅卷 ›</RouterLink>
              <RouterLink to="/solemn/app/cases/evidence" class="bh-link pri">进入案卷中心 ›</RouterLink>
            </div>
          </div>

          <!-- 监督执纪「四种形态」年度处置分布 -->
          <div class="panel-box">
            <div class="pb-head">
              <h3 class="serif"><Layers :size="15" />2026 年度监督执纪“四种形态”处置结构（累计 {{ fourFormsTotal }} 人次）</h3>
              <small>随闭环办结实时联动 · 第一种形态占比 {{ liveFourForms[0]?.pct }}%</small>
            </div>
            <div class="forms-quad">
              <div v-for="f in liveFourForms" :key="f.form" class="fq-card" :style="{ '--accent': f.color }">
                <div class="fq-top">
                  <strong>{{ f.form }}</strong>
                  <span class="fq-delta num">{{ f.delta }}</span>
                </div>
                <div class="fq-num"><b class="num">{{ f.count }}</b><span>人次 · 占 {{ f.pct }}%</span></div>
                <div class="cq-bar"><i :style="{ width: `${f.pct}%` }" /></div>
                <small>{{ f.desc }}</small>
              </div>
            </div>
          </div>

          <div class="split-2">
            <div class="panel-box">
              <div class="pb-head">
                <h3 class="serif"><Scale :size="15" />在办审查调查与审理案卷（{{ enrichedCases.length }} 件）</h3>
                <RouterLink to="/solemn/app/cases/draft">审理文书 ›</RouterLink>
              </div>
              <div class="case-cards">
                <div v-for="c in enrichedCases" :key="c.id" class="cc-item" @click="router.push(`/solemn/app/cases/evidence?case=${encodeURIComponent(c.id)}`)">
                  <div class="cc-head">
                    <strong>{{ c.id }} · {{ c.accused }}（{{ c.title }}）</strong>
                    <span class="tl-tag ok">{{ c.stage }}</span>
                  </div>
                  <div class="cc-meta">
                    <span>主办：{{ c.enrich.handler }}</span>
                    <span>已办 <b class="num">{{ c.enrich.daysElapsed }}</b> 天 · 审限 {{ c.enrich.deadline }}</span>
                    <span>证据链齐备 <b class="num c-ok">{{ c.enrich.evidencePct }}%</b></span>
                  </div>
                  <div class="cc-stages">
                    <span
                      v-for="(st, i) in caseStageNames"
                      :key="st"
                      :class="{ done: i < c.enrich.stageIndex, cur: i === c.enrich.stageIndex }"
                    >{{ st }}</span>
                  </div>
                  <p class="cc-op"><b>审理把关：</b>{{ c.enrich.reviewOpinion }}</p>
                </div>
              </div>
            </div>

            <div class="col-stack">
              <div class="panel-box">
                <div class="pb-head">
                  <h3 class="serif"><FileSearch :size="15" />巡察反馈问题整改销号台账（{{ filteredRectifyList.length }} 项）</h3>
                  <div class="mini-tabs">
                    <button type="button" :class="{ on: rectifyFilter === 'all' }" @click="rectifyFilter = 'all'">全部</button>
                    <button type="button" :class="{ on: rectifyFilter === 'over' }" @click="rectifyFilter = 'over'">超期</button>
                    <button type="button" :class="{ on: rectifyFilter === 'doing' }" @click="rectifyFilter = 'doing'">整改中</button>
                    <button type="button" :class="{ on: rectifyFilter === 'done' }" @click="rectifyFilter = 'done'">已销号</button>
                  </div>
                </div>
                <div class="table-list">
                  <div v-for="r in filteredRectifyList" :key="r.id" class="tl-row clickable" @click="router.push('/solemn/app/inspection/rectify')">
                    <div class="tl-main">
                      <strong>{{ r.title }}</strong>
                      <small>责任单位：{{ r.owner }} · 整改限期：{{ r.deadline }}</small>
                    </div>
                    <span class="tl-tag" :class="r.isOver ? 'red' : r.status === '已销号' ? 'ok' : 'warn'">
                      {{ r.isOver ? '超期未结' : r.status }}
                    </span>
                    <button v-if="r.status !== '已销号'" type="button" class="tl-btn ok" @click.stop="openRectifyModal(r.id)">{{ canApproveRectify ? '核验销号' : '提交复核' }}</button>
                  </div>
                </div>
              </div>

              <div class="panel-box">
                <div class="pb-head">
                  <h3 class="serif"><Landmark :size="15" />十五届夏津县委巡察轮次推进进度</h3>
                  <RouterLink to="/solemn/app/inspection/reading">智能阅卷 ›</RouterLink>
                </div>
                <div class="round-list">
                  <div v-for="rd in inspectionRounds" :key="rd.round" class="rd-row">
                    <div class="rd-top">
                      <strong>{{ rd.round }} · {{ rd.focus }}</strong>
                      <span class="tl-tag" :class="rd.status === '已全部销号' ? 'ok' : rd.status === '整改验收中' ? 'warn' : 'red'">{{ rd.status }}</span>
                    </div>
                    <div class="rd-meta">
                      <span>被巡察单位 <b class="num">{{ rd.unitsCount }}</b> 家</span>
                      <span>发现问题 <b class="num">{{ rd.issuesFound }}</b> 项</span>
                      <span>已销号 <b class="num c-ok">{{ rd.rectified }}</b> 项（{{ Math.round((rd.rectified / rd.issuesFound) * 100) }}%）</span>
                      <span>移交线索 <b class="num c-red">{{ rd.cluesTransferred }}</b> 件</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- 「清风鄃城 · 以案促改」典型警示与制度补丁 -->
          <div class="panel-box">
            <div class="pb-head">
              <h3 class="serif"><Award :size="15" />「清风鄃城 · 以案促改」典型通报与长效制度补丁</h3>
              <small>查办一案、警示一片、治理一域</small>
            </div>
            <div class="reform-grid">
              <article v-for="rc in reformCases" :key="rc.id" class="rc-card">
                <div class="rc-top">
                  <span class="rc-code num">{{ rc.code }}</span>
                  <span class="dom-pill" :style="{ borderColor: domainColors[rc.domain] || '#163C3D', color: domainColors[rc.domain] || '#163C3D' }">{{ rc.domain }}</span>
                </div>
                <h4>{{ rc.title }}</h4>
                <p><b>处理结果：</b>{{ rc.measure }}</p>
                <p class="rc-fix"><b>制度补丁：</b>{{ rc.institutionFix }}</p>
              </article>
            </div>
          </div>
        </section>
      </main>
    </div>

    <!-- 底部清风鄃城执纪通报底栏 -->
    <footer class="cmd-footer">
      <span class="cf-tag"><CheckCircle2 :size="12" />清风鄃城 · 监督曝光与执纪通报</span>
      <p>
        当前席位：<b>{{ currentSeat.label }}</b>（{{ currentSeat.tag }}） ｜
        归集疑点 <b class="num">{{ roleItems.length }}</b> 条（红警 <b class="num c-red">{{ highRiskCount }}</b> 条） ｜
        超期督办 <b class="num c-warn">{{ overdueTotal }}</b> 项 ｜
        核查闭环办结率 <b class="num c-ok">{{ closureRate }}%</b>
      </p>
      <span class="cf-ver serif">黄河故道古桑韵 · 运河清风护鄃城</span>
    </footer>

    <!-- 红头公文式本期监督态势专报弹窗 -->
    <div v-if="briefingOpen" class="brf-mask" @click.self="briefingOpen = false">
      <article class="brf-doc">
        <header class="brf-redhead">
          <h2 class="serif">夏津县纪委监委监督态势专报</h2>
          <p>夏纪专报〔2026〕{{ briefingMeta.issueNo }} ｜ 签发基准日：{{ today() }} ｜ 席位：{{ currentSeat.label }}</p>
          <div class="brf-ptabs">
            <button type="button" :class="{ on: briefingPeriod === 'week' }" @click="briefingPeriod = 'week'">本周动态</button>
            <button type="button" :class="{ on: briefingPeriod === 'month' }" @click="briefingPeriod = 'month'">本月汇总</button>
            <button type="button" :class="{ on: briefingPeriod === 'quarter' }" @click="briefingPeriod = 'quarter'">本季全盘</button>
          </div>
          <div class="brf-line" />
          <button type="button" class="brf-close" aria-label="关闭专报" @click="briefingOpen = false"><X :size="16" /></button>
        </header>
        <div class="brf-body">
          <section>
            <h3 class="serif">一、全域监督总体态势（{{ briefingMeta.range }}）</h3>
            <p>截至 {{ today() }}，全县 10 镇 2 乡 2 街道及 1 个省级经济开发区共归集当前席位有效监督疑点 <b class="num">{{ roleItems.length }}</b> 条，其中红色高危预警 <b class="num c-red">{{ highRiskCount }}</b> 条、橙色预警 <b class="num c-warn">{{ midRiskCount }}</b> 条，涉纪舆情待研判 <b class="num c-red">{{ opinionPendingCount }}</b> 项（已分流 <b class="num c-ok">{{ opinionDisposedCount }}</b> 项），穿透涉及资金规模 <b class="num c-gold">{{ totalAmountWan }}</b> 万元。<b>本期导向：</b>{{ briefingMeta.focus }}</p>
          </section>
          <section>
            <h3 class="serif">二、重点预警属地与超期督办</h3>
            <p>重点预警靠前镇街为：<b>{{ townMatrix.slice(0, 3).map(t => `${t.name}（${t.count}条）`).join('、') }}</b>。当前超期督办事项共 <b class="num c-red">{{ overdueTotal }}</b> 项（核查任务超期 {{ system.overdue.length }} 项、县乡交办信访超期 {{ overdueClues.length }} 项），全县人工确认核查闭环办结率达 <b class="num c-ok">{{ closureRate }}%</b>。</p>
          </section>
          <section>
            <h3 class="serif">三、监督执纪“四种形态”处置结构</h3>
            <table class="brf-tbl">
              <thead>
                <tr><th>形态类别</th><th>处置人次</th><th>占比</th><th>同比</th><th>适用情形与执纪导向</th></tr>
              </thead>
              <tbody>
                <tr v-for="f in liveFourForms" :key="f.form">
                  <td><b>{{ f.form }}</b></td>
                  <td class="num">{{ f.count }}</td>
                  <td class="num">{{ f.pct }}%</td>
                  <td class="num">{{ f.delta }}</td>
                  <td>{{ f.desc }}</td>
                </tr>
              </tbody>
            </table>
          </section>
          <section>
            <h3 class="serif">四、下步执纪监督建议</h3>
            <ol>
              <li>对超期未结信访交办件实行挂牌督办，压实镇街纪委主体责任，限期清零销号；</li>
              <li>紧盯农村集体“三资”发包、惠民补贴发放与工程招投标大额疑点，深化银行流水与人员关系穿透；</li>
              <li>持续擦亮“清风鄃城”廉洁文化品牌，推动以案促改、以案促治长效机制落地。</li>
            </ol>
          </section>
        </div>
        <footer class="brf-foot">
          <button type="button" class="brf-btn" @click="copyBriefing"><Copy :size="13" />复制公文正文</button>
          <button type="button" class="brf-btn" @click="exportBriefingDoc"><Download :size="13" />导出 Word (.doc)</button>
          <button type="button" class="brf-btn pri" @click="printBriefing"><Printer :size="13" />打印红头专报</button>
        </footer>
      </article>
    </div>

    <!-- 镇街政治生态体检档案弹窗 -->
    <div v-if="inspectedTown" class="brf-mask" @click.self="inspectedTownId = null">
      <article class="detail-modal">
        <header class="dm-head">
          <div>
            <span class="dm-eyebrow">{{ inspectedTown.eco.supervisionRoom }} · 政治生态体检档案</span>
            <h3 class="serif">{{ inspectedTown.name }}（生态评分 {{ inspectedTown.eco.ecoScore }} 分）</h3>
            <small>责任联系：{{ inspectedTown.eco.secretary }} ｜ 下辖重点村居：{{ inspectedTown.villages || inspectedTown.kind }}</small>
          </div>
          <button type="button" class="brf-close" aria-label="关闭档案" @click="inspectedTownId = null"><X :size="16" /></button>
        </header>
        <div class="dm-body">
          <div class="dm-kpis">
            <div><b class="num">{{ inspectedTown.count }}</b><span>归集疑点</span></div>
            <div><b class="num c-red">{{ inspectedTown.high }}</b><span>红警高危</span></div>
            <div><b class="num c-gold">{{ inspectedTown.amtWan }}万</b><span>涉及资金</span></div>
            <div><b class="num c-ok">{{ inspectedTown.eco.sanziOnlineRate }}%</b><span>三资线上公开</span></div>
            <div><b class="num c-ok">{{ inspectedTown.eco.rectifyRate }}%</b><span>巡察整改销号</span></div>
            <div><b class="num">{{ inspectedTown.eco.talkWarnCount }}次</b><span>本季提醒谈话</span></div>
          </div>
          <div class="dm-callout">
            <strong>近期监督重点提示：</strong>{{ inspectedTown.eco.recentNote }}
          </div>
          <div class="dm-sec">
            <div class="dm-sec-h">
              <h4>该属地当前在办疑点清单（共 {{ inspectedTown.items.length }} 条）</h4>
              <button v-if="inspectedTown.items.length > 5" type="button" class="lg-ai" @click="townModalShowAll = !townModalShowAll">
                {{ townModalShowAll ? '收起至前 5 条' : `展开全部 ${inspectedTown.items.length} 条 ›` }}
              </button>
            </div>
            <div v-if="inspectedTown.items.length" class="table-list">
              <div v-for="it in (townModalShowAll ? inspectedTown.items : inspectedTown.items.slice(0, 5))" :key="it.id" class="tl-row clickable" @click="() => { inspectedTownId = null; jumpRiskOnMap(it.id) }">
                <span class="dom-pill" :style="{ borderColor: domainColors[it.domain], color: domainColors[it.domain] }">{{ it.domain }}</span>
                <div class="tl-main">
                  <strong>{{ it.title }}</strong>
                  <small>{{ it.village || inspectedTown.name }} · 阶段：{{ it.processStage || '待研判' }}</small>
                </div>
                <span class="tl-tag" :class="it.level === 'high' ? 'red' : 'warn'">{{ it.level === 'high' ? '高危' : '预警' }}</span>
              </div>
            </div>
            <p v-else class="dm-empty">当前席位口径下暂无高危未结疑点，政治生态运行平稳。</p>
          </div>
        </div>
        <footer class="brf-foot">
          <button type="button" class="brf-btn" @click="inspectedTownId = null">关闭档案</button>
          <button type="button" class="brf-btn pri" @click="() => { const id = inspectedTown!.id; inspectedTownId = null; jumpTownOnMap(id) }">飞转三维地图核查 ›</button>
        </footer>
      </article>
    </div>

    <!-- 信访受理研判单弹窗 -->
    <div v-if="selectedClue" class="brf-mask" @click.self="selectedClueId = null">
      <article class="detail-modal">
        <header class="dm-head">
          <div>
            <span class="dm-eyebrow">信访受理研判单 · 编号 {{ selectedClue.id }}</span>
            <h3 class="serif">{{ selectedClue.parsed.fields.accused.value || selectedClue.village }} · {{ selectedClue.parsed.fields.issue.value }}</h3>
            <small>属地：{{ selectedClue.townName }} · {{ selectedClue.village }} ｜ 渠道：{{ selectedClue.channel }} ｜ 受理日期：{{ selectedClue.receivedAt }}</small>
          </div>
          <button type="button" class="brf-close" aria-label="关闭研判单" @click="selectedClueId = null"><X :size="16" /></button>
        </header>
        <div class="dm-body">
          <div class="dm-kpis dm-kpis-3">
            <div><b class="num" :class="selectedClue.dl.state === '已超期' ? 'c-red' : 'c-ok'">{{ selectedClue.dl.state === '已超期' ? `超期 ${Math.abs(selectedClue.dl.left)} 天` : `剩余 ${selectedClue.dl.left} 天` }}</b><span>办理时限状态</span></div>
            <div><b>{{ selectedClue.grading.highValue ? '高价值优先件' : '常规核查件' }}</b><span>AI 智能分级</span></div>
            <div><b>{{ selectedClue.townName }}纪委</b><span>当前承办主体</span></div>
          </div>
          <div class="dm-callout">
            <strong>反映内容与初筛摘要：</strong>{{ selectedClue.content || selectedClue.parsed.fields.issue.value }}
          </div>
          <div class="dm-sec">
            <h4>流转与交办闭环轨迹（{{ selectedClue.state.flow.length }} 节点）</h4>
            <div class="dm-flow">
              <div v-for="(fl, idx) in selectedClue.state.flow" :key="idx" class="dmf-row">
                <i class="dmf-dot" />
                <div>
                  <strong>{{ fl.node }}</strong>
                  <small>{{ fl.actor }} · {{ fl.time }} · {{ fl.note }}</small>
                </div>
              </div>
            </div>
          </div>
        </div>
        <footer class="brf-foot">
          <button type="button" class="brf-btn" @click="() => { const t = selectedClue!.town; selectedClueId = null; jumpTownOnMap(t) }">地图定位</button>
          <button type="button" class="brf-btn" @click="urgeClue(selectedClue.id, `${selectedClue.townName}信访件`, `${selectedClue.townName}纪委`)">
            <BellRing :size="13" />{{ system.urgeOf(selectedClue.id) ? `督办函(${system.urgeOf(selectedClue.id)!.count})` : '发督办函' }}
          </button>
          <button type="button" class="brf-btn" @click="returnSelectedClue"><Undo2 :size="13" />退回重办</button>
          <button type="button" class="brf-btn" @click="advanceSelectedClue">推进核查</button>
          <button type="button" class="brf-btn pri" @click="closeSelectedClue">{{ canApproveClosure ? '予以了结闭环' : '提交终审' }}</button>
        </footer>
      </article>
    </div>

    <!-- 电子督办催办函红头公文预览弹窗 -->
    <div v-if="urgeLetterData" class="brf-mask" @click.self="urgeLetterData = null">
      <article class="brf-doc">
        <header class="brf-redhead">
          <h2 class="serif">夏津县纪委监委电子督办催办函</h2>
          <p>{{ urgeLetterData.code }} ｜ 签发日期：{{ urgeLetterData.date }} ｜ 第 {{ urgeLetterData.count }} 次督办</p>
          <div class="brf-line" />
          <button type="button" class="brf-close" aria-label="关闭催办函" @click="urgeLetterData = null"><X :size="16" /></button>
        </header>
        <div class="brf-body">
          <p><b>{{ urgeLetterData.town }}：</b></p>
          <p>你单位承办的监督事项「<b>{{ urgeLetterData.target }}</b>」（编号 <span class="num">{{ urgeLetterData.id }}</span>）已临近或超过规定办理时限。请高度重视，于 <b>3 个工作日内</b> 报送初核进展报告、谈话笔录及佐证台账。</p>
          <p style="text-align:right;margin-top:10px"><b>中共夏津县纪律检查委员会 · 督办调度中心</b><br>{{ urgeLetterData.date }}</p>
        </div>
        <footer class="brf-foot">
          <button type="button" class="brf-btn" @click="urgeLetterData = null">关闭</button>
          <button type="button" class="brf-btn pri" @click="printBriefing"><Printer :size="13" />打印督办函</button>
        </footer>
      </article>
    </div>

    <!-- 巡察整改佐证核验与退回弹窗 -->
    <div v-if="rectifyModalId" class="brf-mask" @click.self="rectifyModalId = null">
      <article class="detail-modal">
        <header class="dm-head">
          <div>
            <span class="dm-eyebrow">巡察整改销号佐证核验 · {{ rectifyModalId }}</span>
            <h3 class="serif">{{ canApproveRectify ? '核验佐证材料并确认销号 / 退回' : '提交整改佐证至巡察办复核' }}</h3>
          </div>
          <button type="button" class="brf-close" aria-label="关闭" @click="rectifyModalId = null"><X :size="16" /></button>
        </header>
        <div class="dm-body">
          <div class="dm-sec">
            <h4>佐证台账清单核验（勾选已核查原件）：</h4>
            <div class="ev-checks">
              <label v-for="ev in ['整改报告盖章件', '村两委会议纪要', '银行流水/收据凭证', '公示照片与群众签字']" :key="ev">
                <input v-model="rectifyEvidence" type="checkbox" :value="ev" /><span>{{ ev }}</span>
              </label>
            </div>
          </div>
          <div class="dm-sec">
            <h4>复核 / 退回意见：</h4>
            <textarea v-model="rectifyActionNote" rows="2" class="rf-ta" />
          </div>
        </div>
        <footer class="brf-foot">
          <button type="button" class="brf-btn" @click="returnRectifyFix"><Undo2 :size="13" />材料不足退回整改</button>
          <button type="button" class="brf-btn pri" @click="confirmRectifyClose">{{ canApproveRectify ? '佐证齐全 · 确认销号' : '提交巡察办复核' }}</button>
        </footer>
      </article>
    </div>

    <!-- 恢复初始演示数据确认弹窗 -->
    <div v-if="resetOpen" class="brf-mask" @click.self="resetOpen = false">
      <article class="detail-modal" style="width:min(460px,100%)">
        <header class="dm-head">
          <div>
            <span class="dm-eyebrow">演示环境重置</span>
            <h3 class="serif">确认恢复全县初始演示数据？</h3>
          </div>
          <button type="button" class="brf-close" aria-label="关闭" @click="resetOpen = false"><X :size="16" /></button>
        </header>
        <div class="dm-body">
          <p class="dm-empty">将重置本浏览器内新增的线索、督办催办次数、任务办结与巡察销号状态，恢复为初始标准演示基线，便于重新汇报演示。</p>
        </div>
        <footer class="brf-foot">
          <button type="button" class="brf-btn" @click="resetOpen = false">取消</button>
          <button type="button" class="brf-btn pri" @click="doResetDemo">确认重置</button>
        </footer>
      </article>
    </div>

    <AssistantPanel v-model:open="aiOpen" />
    <Toaster />
  </div>
</template>

<style scoped>
/* ── 高级纪检政务双浅色皮肤：「青黛玉瓷 · 清风廉韵」（默认） / 「宣瓷红头 · 公文雅韵」 ── */
.cmd-system{
  --bg:#EAEFF0;
  --surface:#FAFCFC;
  --surface-2:#EEF4F4;
  --chrome:#163C3D;
  --chrome-2:#1E4D4E;
  --chrome-ink:#F2F7F6;
  --chrome-sub:#A7C7C3;
  --border:rgba(22,60,61,.18);
  --border-soft:rgba(22,60,61,.10);
  --gold:#B68936;
  --gold-soft:#DFC07D;
  --crimson:#AE1922;
  --ink:#1B2C2D;
  --ink-2:#4B6162;
  --ink-3:#73898A;
  width:100vw;height:100vh;overflow:hidden;
  background:var(--bg);color:var(--ink);
  display:flex;flex-direction:column;font-family:var(--font);
}
.cmd-system.theme-parchment{
  --bg:#EFEAE1;
  --surface:#FCF9F3;
  --surface-2:#F4EEE4;
  --chrome:#6B131A;
  --chrome-2:#821922;
  --chrome-ink:#FFF9EE;
  --chrome-sub:#E8C9A0;
  --border:rgba(130,25,34,.20);
  --border-soft:rgba(92,74,66,.12);
  --gold:#A87A28;
  --gold-soft:#F0D395;
  --crimson:#9E121B;
  --ink:#241A18;
  --ink-2:#5A4B45;
  --ink-3:#82726A;
}

/* 顶部沉稳青黛/红头指挥通栏（纯粹礼仪主匾，大气从容） */
.cmd-topbar{
  height:60px;padding:0 22px;flex:none;z-index:40;position:relative;
  display:flex;align-items:center;justify-content:space-between;gap:16px;
  background:
    radial-gradient(circle at 14% 50%, rgba(223,192,125,.14) 0%, transparent 40%),
    repeating-linear-gradient(125deg, rgba(255,255,255,.022) 0 14px, transparent 14px 28px),
    linear-gradient(105deg,var(--chrome) 0%,var(--chrome-2) 55%,var(--chrome) 100%);
  border-bottom:1.5px solid var(--gold);
  box-shadow:0 3px 16px rgba(16,44,45,.16);
  color:var(--chrome-ink);
}
.tb-brand{display:flex;align-items:center;gap:12px;flex:none}
.tb-seal{
  width:38px;height:38px;border-radius:7px;
  background:linear-gradient(145deg,#BD1822,#7E0C14);
  border:1.5px solid rgba(240,211,149,.88);display:grid;place-items:center;
  box-shadow:0 3px 10px rgba(0,0,0,.22),inset 0 1px 0 rgba(255,246,220,.36);
}
.tb-title-row{display:flex;align-items:center;gap:9px}
.tb-name h1{margin:0;font-size:18px;font-weight:700;letter-spacing:.09em;color:var(--chrome-ink);line-height:1.15}
.tb-chop{
  padding:1.5px 7px;border-radius:3px;font-size:10.5px;font-weight:700;letter-spacing:.14em;
  background:rgba(189,24,34,.94);color:#FFF6E0;
  border:1px solid rgba(240,211,149,.82);box-shadow:0 1px 6px rgba(0,0,0,.20);
  white-space:nowrap;
}
.tb-name small{display:block;font-size:10.5px;color:var(--gold-soft);letter-spacing:.05em;margin-top:3px;opacity:.92}

/* 次级鎏金礼仪席位带（5 大执纪席位从容排布，不与顶栏拥挤） */
.cmd-seatbar{
  height:40px;padding:0 22px;flex:none;z-index:35;
  display:flex;align-items:center;gap:14px;
  background:var(--surface);border-bottom:1px solid var(--border);
  box-shadow:0 2px 10px rgba(22,60,61,.05);
}
.sb-label{
  font-size:12px;font-weight:700;color:var(--chrome);letter-spacing:.08em;
  padding-right:12px;border-right:1px solid var(--border);white-space:nowrap;flex:none;
}
.tb-seats{display:flex;align-items:center;gap:4px;min-width:0;flex:1;overflow:hidden}
.tb-seats button{
  position:relative;height:30px;padding:0 12px;border-radius:4px;border:1px solid transparent;
  background:transparent;color:var(--ink-2);cursor:pointer;flex:none;
  display:inline-flex;align-items:center;gap:5px;transition:all 170ms ease;white-space:nowrap;
}
.tb-seats button strong{font-size:12.5px;font-weight:600;color:var(--ink)}
.tb-seats button:hover{background:var(--surface-2);border-color:var(--border-soft)}
.tb-seats button.on{
  background:linear-gradient(180deg,var(--surface) 0%,var(--surface-2) 100%);
  border-color:var(--border);box-shadow:0 2px 8px rgba(22,60,61,.08);
}
.tb-seats button.on::after{
  content:"";position:absolute;left:10px;right:10px;bottom:-1px;height:2.5px;
  border-radius:2px;background:linear-gradient(90deg,var(--crimson),var(--gold));
}
.tb-seats button.on strong{color:var(--crimson);font-weight:700}
.sb-right{flex:none;display:flex;align-items:center;gap:8px}
.sb-tag{
  font-size:11px;font-weight:600;color:var(--chrome);padding:2px 9px;border-radius:4px;
  background:rgba(22,60,61,.07);border:1px solid var(--border-soft);white-space:nowrap;
}
.sb-clock{
  font-size:11.5px;color:var(--ink-2);display:inline-flex;align-items:center;gap:6px;
  padding:3px 10px;border-radius:999px;background:var(--surface-2);border:1px solid var(--border-soft);
}
.sb-live{width:6px;height:6px;border-radius:50%;background:#187552;box-shadow:0 0 0 3px rgba(24,117,82,.18)}

.tb-actions{display:flex;align-items:center;gap:6px;flex:none}
.tb-btn{
  height:30px;padding:0 10px;border-radius:4px;border:1px solid rgba(255,255,255,.20);
  background:rgba(255,255,255,.10);color:var(--chrome-ink);font-size:11.5px;font-weight:600;
  display:inline-flex;align-items:center;gap:5px;cursor:pointer;white-space:nowrap;
}
.tb-btn:hover{border-color:var(--gold-soft);background:rgba(255,255,255,.18)}
.tb-btn.gold{
  border-color:rgba(240,211,149,.75);
  background:rgba(240,211,149,.16);
  color:#FFF4D6;
}
.tb-btn.primary{background:linear-gradient(135deg,#C41C26,#94111A);border-color:rgba(236,204,136,.65);color:#FFF8EB}
.tb-icon{width:30px;height:30px;border-radius:4px;border:1px solid rgba(255,255,255,.20);background:rgba(255,255,255,.10);color:var(--chrome-ink);display:grid;place-items:center;cursor:pointer}

/* 主体：清雅玉瓷左侧导航坞 + 舒朗主舞台 */
.cmd-body{flex:1;min-height:0;display:flex;overflow:hidden}
.cmd-rail{
  width:236px;flex:none;padding:14px 12px;
  background:linear-gradient(180deg,var(--surface) 0%,var(--surface-2) 100%);
  border-right:1px solid var(--border);
  box-shadow:3px 0 16px rgba(22,60,61,.06);
  display:flex;flex-direction:column;gap:14px;overflow-y:auto;
}
.rail-badge{
  padding:11px 12px;border-radius:6px;
  background:var(--surface);
  border:1px solid var(--border);border-left:3.5px solid var(--chrome);
  box-shadow:0 2px 10px rgba(22,60,61,.05);
}
.rb-top{display:flex;align-items:center;justify-content:space-between;gap:4px}
.rb-motto{font-style:normal;font-size:9.5px;color:var(--crimson);font-weight:700;letter-spacing:.06em;opacity:.88}
.rail-badge span{display:block;font-size:10px;color:var(--gold);font-weight:700;letter-spacing:.08em}
.rail-badge strong{display:block;font-size:15px;color:var(--ink);margin:3px 0}
.rail-badge small{display:block;font-size:10.5px;color:var(--ink-3)}

.rail-nav{display:flex;flex-direction:column;gap:5px}
.rail-nav button{
  display:flex;align-items:center;gap:9px;padding:9px 10px;border-radius:5px;
  background:transparent;border:1px solid transparent;color:var(--ink-2);
  text-align:left;cursor:pointer;transition:all 150ms;
}
.rail-nav button:hover{background:var(--surface-2);border-color:var(--border-soft)}
.rail-nav button.on{
  background:var(--surface-2);border-color:var(--border);border-left:3px solid var(--crimson);color:var(--ink);
}
.rn-ic{width:28px;height:28px;border-radius:4px;background:rgba(22,60,61,.08);color:var(--chrome);display:grid;place-items:center;flex:none}
.rail-nav button.on .rn-ic{background:var(--crimson);color:#FFF8EB}
.rn-txt{min-width:0;flex:1;display:flex;flex-direction:column;gap:1px}
.rn-txt strong{font-size:12.5px;font-weight:700;color:var(--ink)}
.rn-txt small{font-size:10px;color:var(--ink-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rn-badge{
  flex:none;font-style:normal;font-size:10px;font-weight:700;padding:1px 6px;border-radius:999px;
  background:rgba(174,25,34,.10);color:var(--crimson);border:1px solid rgba(174,25,34,.22);
}
.rail-nav button.on .rn-badge{background:var(--crimson);color:#FFF8EB;border-color:transparent}

.rail-metrics{
  margin-top:auto;padding:11px;border-radius:6px;
  background:var(--surface);border:1px solid var(--border);
  box-shadow:0 2px 10px rgba(22,60,61,.04);
  display:flex;flex-direction:column;gap:8px;
}
.rm-top{display:flex;justify-content:space-between;align-items:center}
.rm-head{margin:0;font-size:11.5px;font-weight:700;color:var(--chrome);letter-spacing:.04em}
.rm-prog{height:5px;border-radius:999px;background:var(--surface-2);overflow:hidden}
.rm-prog i{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,var(--chrome),#1E8B63)}
.rm-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.rm-grid>div{padding:6px 7px;border-radius:4px;background:var(--surface-2);border:1px solid var(--border-soft);text-align:center}
.rm-grid b{display:block;font-size:14px;line-height:1.2;color:var(--ink)}
.rm-grid span{font-size:10px;color:var(--ink-3)}
.rail-foot{padding:0 4px;font-size:10px;color:var(--ink-3);display:flex;flex-direction:column;gap:2px}

.c-red{color:#C91519}
.c-warn{color:#C8601A}
.c-gold{color:#A07424}
.c-ok{color:#187552}

/* 主舞台与 5 大执纪舱 */
.cmd-stage{flex:1;min-width:0;position:relative;overflow:hidden}
.bay{position:absolute;inset:0;overflow:hidden;z-index:10}
.bay-map{display:flex;flex-direction:column;width:100%;height:100%;background:var(--bg);z-index:5}
.bay-map.bay-hidden{visibility:hidden;pointer-events:none;z-index:0}

/* 独立全宽玉瓷 KPI 仪匾带（不浮盖地图、不挤压折行、零重叠） */
.bm-kpi-strip{
  flex:none;padding:8px 14px;background:var(--surface-2);border-bottom:1px solid var(--border);
  display:grid;grid-template-columns:repeat(5,minmax(0,1fr)) auto;gap:8px;align-items:stretch;
  z-index:20;
}
.bmk-card{
  padding:7px 11px;border-radius:6px;text-align:left;cursor:pointer;min-width:0;
  background:var(--surface);border:1px solid var(--border-soft);border-top:2.5px solid var(--chrome);
  box-shadow:0 2px 8px rgba(20,50,52,.06);
  display:flex;flex-direction:column;justify-content:space-between;gap:3px;
  transition:transform 150ms ease,border-color 150ms,box-shadow 150ms;
}
.bmk-card:hover{transform:translateY(-1px);border-color:var(--gold);box-shadow:0 6px 16px rgba(20,50,52,.11)}
.bmk-card.tone-red{border-top-color:#C91519}.bmk-card.tone-warn{border-top-color:#D97706}
.bmk-card.tone-gold{border-top-color:var(--gold)}.bmk-card.tone-ok{border-top-color:#187552}
.bmk-lbl{font-size:11.5px;font-weight:700;color:var(--ink-2);white-space:nowrap}
.bmk-val-row{display:flex;align-items:baseline;justify-content:space-between;gap:6px;min-width:0}
.bmk-card strong{font-size:20px;line-height:1.1;color:var(--ink);letter-spacing:-.02em;white-space:nowrap;flex:none}
.bmk-card.tone-red strong{color:#C91519}.bmk-card.tone-warn strong{color:#C8601A}
.bmk-card.tone-gold strong{color:#A07424}.bmk-card.tone-ok strong{color:#187552}
.bmk-card strong small{font-size:11px;font-weight:500;color:var(--ink-3);margin-left:2px}
.bmk-sub{font-style:normal;font-size:10px;color:var(--ink-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.bmk-drawer-btn{
  padding:0 12px;border-radius:6px;border:1px solid var(--border);
  background:var(--surface);color:var(--chrome);white-space:nowrap;
  box-shadow:0 2px 8px rgba(20,50,52,.06);
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;
  font-size:11px;font-weight:700;cursor:pointer;transition:all 150ms;
}
.bmk-drawer-btn:hover{border-color:var(--crimson);color:var(--crimson)}

/* 下方纯净三维地图舞台（顶部 36px 留给 HUD 实用条，控件全部下移至 52px，零压边、零遮挡） */
.bm-stage{
  flex:1;min-height:0;position:relative;overflow:hidden;
  --ck-map-left:16px;--ck-map-right:16px;--ck-map-top:52px;--ck-attribution-bottom:20px;
}
.bm-stage.left-open{--ck-map-left:274px}
.bm-stage.drawer-open{--ck-map-right:340px}
.bm-stage :deep(.amap-logo){left:var(--ck-map-left)!important;bottom:14px!important;transition:left 180ms ease}
.bm-stage :deep(.amap-copyright){left:calc(var(--ck-map-left) + 80px)!important;bottom:14px!important;transition:left 180ms ease}
.bm-stage :deep(.hud-bar){
  left:12px!important;right:12px!important;top:8px!important;bottom:auto!important;z-index:25!important;
  pointer-events:none!important;
}
.bm-stage :deep(.hud-compact-bar),
.bm-stage :deep(.hud-compact-bar button),
.bm-stage :deep(.hud-drawer),
.bm-stage :deep(.hud-drawer button){pointer-events:auto!important}
.bm-canvas{position:absolute;inset:0;z-index:1}

/* 左侧可收折清风研判单卡微舱（紧贴顶部 HUD 下方，绝不压迫地图主视野） */
.bm-left-dock{
  position:absolute;left:16px;top:52px;width:244px;z-index:24;
  display:flex;flex-direction:column;gap:7px;pointer-events:none;
}
.bm-left-toggle{
  align-self:flex-start;pointer-events:auto;height:28px;padding:0 10px;border-radius:5px;
  background:rgba(250,252,252,.95);border:1px solid var(--border);color:var(--chrome);
  font-size:11px;font-weight:700;display:inline-flex;align-items:center;gap:5px;cursor:pointer;
  box-shadow:0 3px 10px rgba(20,50,52,.12);backdrop-filter:blur(10px);
}
.bm-left-toggle:hover{border-color:var(--crimson);color:var(--crimson)}
.bm-glass-card{
  pointer-events:auto;padding:9px 10px;border-radius:6px;
  background:rgba(250,252,252,.94);border:1px solid var(--border);border-top:2.5px solid var(--chrome);
  backdrop-filter:blur(14px);box-shadow:0 6px 18px rgba(20,50,52,.14);
  display:flex;flex-direction:column;gap:8px;
}
.bgc-tabs{display:grid;grid-template-columns:repeat(3,1fr);gap:3px;padding:2px;border-radius:4px;background:var(--surface-2);border:1px solid var(--border-soft)}
.bgc-tabs button{height:23px;border-radius:3px;font-size:11px;font-weight:700;color:var(--ink-2);cursor:pointer;white-space:nowrap}
.bgc-tabs button.on{background:var(--chrome);color:var(--chrome-ink)}
.bgc-head{display:flex;align-items:center;justify-content:space-between;gap:6px}
.bgc-head strong{font-size:12.5px;color:var(--chrome);display:inline-flex;align-items:center;gap:4px}
.bgc-head small{font-size:10px;color:var(--ink-3)}
.bgc-clear{font-size:10.5px;font-weight:700;color:var(--crimson);background:rgba(174,25,34,.09);padding:1px 6px;border-radius:3px;cursor:pointer}
.bgc-donut{display:flex;align-items:center;gap:8px}
.bgc-arc{cursor:pointer;transition:opacity 150ms}
.bgc-dval{font-size:15px;font-weight:800;fill:var(--ink)}.bgc-dlbl{font-size:9px;fill:var(--ink-3)}
.bgc-donut ul{flex:1;min-width:0;margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:3px}
.bgc-donut li{display:flex;align-items:center;gap:5px;font-size:11px;cursor:pointer;padding:1px 3px;border-radius:3px}
.bgc-donut li:hover,.bgc-donut li.on{background:rgba(22,60,61,.08)}
.bgc-donut li.dim{opacity:.4}
.bgc-donut li i{width:7px;height:7px;border-radius:2px;flex:none}
.bgc-donut li span{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--ink-2)}
.bgc-donut li b{font-size:11px;color:var(--ink)}
.bgc-spark{width:100%;height:46px;display:block}
.sp-area{fill:rgba(22,60,61,.10)}.sp-l1{fill:none;stroke:var(--crimson);stroke-width:1.8}.sp-l2{fill:none;stroke:var(--chrome);stroke-width:1.6;stroke-dasharray:3 2}
.bgc-legend{display:flex;align-items:center;gap:8px;font-size:10px;color:var(--ink-3)}
.bgc-legend span{display:inline-flex;align-items:center;gap:4px}
.lg-1,.lg-2{width:9px;height:2px;display:inline-block}
.lg-1{background:var(--crimson)}.lg-2{background:var(--chrome)}
.lg-ai{margin-left:auto;font-size:10.5px;font-weight:700;color:var(--crimson);cursor:pointer}

/* 右侧抽屉展开/收起浮标与双模式抽屉 */
.bm-drawer-fab{
  position:absolute;top:12px;right:14px;z-index:28;width:30px;height:30px;border-radius:5px;
  background:rgba(250,252,252,.94);border:1px solid var(--border);color:var(--chrome);
  display:grid;place-items:center;cursor:pointer;box-shadow:0 3px 10px rgba(20,50,52,.14);
  transition:right 200ms ease;
}
.bm-drawer-fab.open{right:336px}
.bd-overview{height:100%;padding:12px;background:var(--surface);display:flex;flex-direction:column;gap:10px;overflow-y:auto}
.bdo-tabs{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:3px;border-radius:5px;background:var(--surface-2);border:1px solid var(--border-soft)}
.bdo-tabs button{height:26px;border-radius:4px;font-size:11.5px;font-weight:700;color:var(--ink-2);cursor:pointer}
.bdo-tabs button.on{background:var(--chrome);color:var(--chrome-ink)}
.bdo-gauge{
  display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:5px;
  background:var(--surface-2);border:1px solid var(--border-soft);
}
.gd-bg{stroke:rgba(22,60,61,.14)}.gd-fg{stroke:#187552}.gd-val{font-size:14px;font-weight:800;fill:var(--ink)}
.bdo-ginfo strong{display:block;font-size:12px;color:var(--ink)}
.bdo-ginfo span{display:block;font-size:10.5px;color:var(--ink-3);margin-top:2px}
.bdo-sec{display:flex;flex-direction:column;gap:6px}
.bdo-grow{flex:1;min-height:0}
.bdo-sh{display:flex;justify-content:space-between;align-items:center;font-size:11.5px;font-weight:700;color:var(--chrome)}
.bdo-sh button{font-size:11px;font-weight:600;color:var(--crimson);cursor:pointer}
.bdo-towns{display:flex;flex-direction:column;gap:4px}
.bdo-trow{
  display:flex;align-items:center;gap:7px;height:27px;padding:0 9px;border-radius:4px;
  background:var(--surface-2);border:1px solid var(--border-soft);font-size:11.5px;color:var(--ink);cursor:pointer;
}
.bdo-trow:hover{border-color:var(--gold);background:var(--surface)}
.bt-dot{width:6px;height:6px;border-radius:50%;background:#187552;flex:none}
.bdo-trow.lv-high .bt-dot{background:#C91519}.bdo-trow.lv-mid .bt-dot{background:#D97706}
.bdo-trow span{flex:1;text-align:left;font-weight:600}
.bdo-trow b{font-size:11px;color:var(--ink-2)}
.bdo-urg{display:flex;flex-direction:column;gap:6px}
.bu-row{
  display:flex;align-items:center;gap:7px;padding:7px 8px;border-radius:5px;
  background:var(--surface-2);border:1px solid var(--border-soft);
}
.bu-m{flex:1;min-width:0;cursor:pointer}
.bu-m strong{display:block;font-size:11.5px;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bu-m small{display:block;font-size:10px;color:var(--ink-3);margin-top:1px}
.bu-btn{
  flex:none;height:24px;padding:0 8px;border-radius:4px;border:1px solid rgba(174,25,34,.30);
  background:rgba(174,25,34,.08);color:var(--crimson);font-size:10.5px;font-weight:700;cursor:pointer;
}
.bu-btn:hover{background:var(--crimson);color:#FFF8EB}

/* 红头公文式态势专报弹窗 */
.brf-mask{
  position:fixed;inset:0;z-index:300;background:rgba(16,32,34,.52);backdrop-filter:blur(5px);
  display:grid;place-items:center;padding:20px;
}
.brf-doc{
  width:min(680px,100%);max-height:86vh;background:#FFFDF9;color:#221A18;
  border:1px solid rgba(166,20,30,.28);border-radius:8px;box-shadow:0 24px 60px rgba(0,0,0,.32);
  display:flex;flex-direction:column;overflow:hidden;
}
.brf-redhead{position:relative;padding:22px 26px 14px;text-align:center}
.brf-redhead h2{margin:0;font-size:22px;color:#B31620;letter-spacing:.12em}
.brf-redhead p{margin:6px 0 12px;font-size:12px;color:#6E5C55}
.brf-line{height:4px;border-top:2px solid #B31620;border-bottom:1px solid #B31620}
.brf-close{position:absolute;right:14px;top:14px;width:30px;height:30px;border-radius:5px;display:grid;place-items:center;color:#6E5C55;cursor:pointer}
.brf-close:hover{background:rgba(0,0,0,.06)}
.brf-body{padding:14px 28px 18px;overflow-y:auto;display:flex;flex-direction:column;gap:14px;font-size:13.5px;line-height:1.8}
.brf-body h3{margin:0 0 4px;font-size:15px;color:#9E121B}
.brf-body p,.brf-body ol{margin:0}
.brf-body ol{padding-left:20px}
.brf-foot{padding:12px 24px;border-top:1px solid rgba(0,0,0,.08);display:flex;justify-content:flex-end;gap:10px;background:#FAF6EE}
.brf-btn{
  height:34px;padding:0 14px;border-radius:5px;border:1px solid rgba(158,18,27,.26);
  background:#fff;color:#9E121B;font-size:12.5px;font-weight:700;display:inline-flex;align-items:center;gap:6px;cursor:pointer;
}
.brf-btn.pri{background:#A6141E;border-color:transparent;color:#FFF8EB}

.bm-hud-host{position:absolute;left:16px;right:16px;bottom:12px;z-index:24;pointer-events:none}
.bay-map.drawer-open .bm-hud-host{right:346px}
.bm-hud-host :deep(.hud-bar){position:relative;left:auto;right:auto;bottom:auto;width:100%}
.bm-drawer{
  position:absolute;top:52px;right:14px;bottom:14px;width:316px;z-index:26;
  border-radius:6px;overflow:hidden;border:1px solid var(--border);
  box-shadow:0 10px 28px rgba(20,50,52,.16);
  --surface:#FAFCFC;--surface-2:#EEF4F4;--text:#1B2C2D;--text-2:#4B6162;--text-3:#73898A;
  --line:rgba(22,60,61,.14);--line-2:rgba(22,60,61,.24);--red:#AE1922;--red-25:rgba(174,25,34,.08);--red-line:rgba(174,25,34,.24);
}
.cmd-system.theme-parchment .bm-drawer{
  --surface:#FCF9F3;--surface-2:#F4EEE4;--text:#241A18;--text-2:#5A4B45;--text-3:#82726A;
}

/* 滚动式业务专屏（舱②③④⑤，所有直接子块禁止 flex 压缩折叠） */
.bay-scroll{padding:20px 26px 28px;overflow-y:auto;display:flex;flex-direction:column;gap:18px;background:var(--bg)}
.bay-scroll>*{flex:none}
.bay-kpi-strip{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.bk-item{
  padding:13px 16px;border-radius:6px;background:var(--surface);
  border:1px solid var(--border-soft);border-left:3.5px solid var(--chrome);
  box-shadow:0 2px 10px rgba(22,60,61,.05);display:flex;flex-direction:column;gap:4px;
}
.bk-item.red{border-left-color:#C91519}.bk-item.gold{border-left-color:var(--gold)}.bk-item.ok{border-left-color:#187552}
.bk-item span{font-size:11.5px;color:var(--ink-3);font-weight:600}
.bk-item strong{font-size:24px;line-height:1.1;color:var(--ink);letter-spacing:-.02em}
.bk-item.red strong{color:#C91519}.bk-item.gold strong{color:#A07424}.bk-item.ok strong{color:#187552}
.bk-item strong small{font-size:12px;font-weight:500;color:var(--ink-3);margin-left:3px}
.bay-head{
  display:flex;align-items:flex-end;justify-content:space-between;gap:16px;
  padding-bottom:12px;border-bottom:2px solid var(--border);
}
.bay-head h2{margin:0;font-size:19px;color:var(--chrome);letter-spacing:.04em}
.bay-head p{margin:4px 0 0;font-size:12px;color:var(--ink-3)}
.bh-stats,.bh-actions{display:flex;align-items:center;gap:8px;flex:none}
.pill{padding:4px 10px;border-radius:4px;font-size:11.5px;font-weight:700}
.pill.red{background:rgba(201,21,25,.10);color:#B81C28}
.pill.warn{background:rgba(217,119,6,.12);color:#B45309}
.pill.low{background:rgba(202,138,4,.12);color:#8B681D}
.pill.ok{background:rgba(24,117,82,.12);color:#187552}
.bh-link{
  padding:6px 12px;border-radius:4px;border:1px solid var(--border);
  background:var(--surface);color:var(--chrome);font-size:12px;font-weight:600;text-decoration:none;
}
.bh-link.pri{background:var(--crimson);border-color:transparent;color:#FFF8EB}

/* 15 镇街体检矩阵 */
.matrix-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
@media(max-width:1280px){.matrix-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
.mx-card{
  padding:13px 14px;border-radius:6px;background:var(--surface);
  border:1px solid var(--border-soft);border-top:3px solid #187552;
  box-shadow:0 2px 10px rgba(22,60,61,.05);
  display:flex;flex-direction:column;gap:10px;cursor:pointer;transition:transform 150ms,border-color 150ms,box-shadow 150ms;
}
.mx-card:hover{transform:translateY(-2px);border-color:var(--gold);box-shadow:0 6px 18px rgba(22,60,61,.10)}
.mx-card.lv-high{border-top-color:#C91519}.mx-card.lv-mid{border-top-color:#D97706}.mx-card.lv-low{border-top-color:#CA8A04}
.mx-card header{display:flex;justify-content:space-between;align-items:flex-start;gap:8px}
.mx-title-wrap{display:flex;align-items:flex-start;gap:8px;min-width:0;flex:1}
.mx-title-wrap>div{min-width:0;flex:1}
.mx-idx{
  width:22px;height:22px;border-radius:4px;flex:none;display:grid;place-items:center;
  font-size:11px;font-weight:700;background:var(--surface-2);color:var(--chrome);border:1px solid var(--border-soft);
}
.mx-card.lv-high .mx-idx{background:rgba(201,21,25,.10);color:#B81C28;border-color:rgba(201,21,25,.22)}
.mx-meter{height:4px;border-radius:999px;background:var(--surface-2);overflow:hidden}
.mm-fill{display:block;height:100%;border-radius:999px;background:#187552;transition:width 260ms ease}
.mx-card.lv-high .mm-fill{background:linear-gradient(90deg,#C91519,#E14D43)}
.mx-card.lv-mid .mm-fill{background:linear-gradient(90deg,#D97706,#F59E0B)}
.mx-card.lv-low .mm-fill{background:#CA8A04}
.mx-card h3{margin:0;font-size:15px;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mx-card header small{display:block;font-size:11px;color:var(--ink-3);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mx-lv{padding:2px 8px;border-radius:3px;font-size:11px;font-weight:700;background:rgba(24,117,82,.12);color:#187552}
.mx-card.lv-high .mx-lv{background:rgba(201,21,25,.11);color:#B81C28}
.mx-card.lv-mid .mx-lv{background:rgba(217,119,6,.12);color:#B45309}
.mx-nums{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;padding:8px;border-radius:4px;background:var(--surface-2)}
.mx-nums>div{text-align:center}
.mx-nums b{display:block;font-size:15px;color:var(--ink)}
.mx-nums span{font-size:10px;color:var(--ink-3)}
.mx-card footer{display:flex;justify-content:space-between;align-items:center;font-size:11.5px;color:var(--ink-2)}
.mx-go{display:inline-flex;align-items:center;gap:2px;color:var(--chrome);font-weight:700}

/* 专屏容器与表格列表 */
.split-2{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:14px;align-items:start}
.col-stack{display:flex;flex-direction:column;gap:14px;min-width:0}
.panel-box{
  padding:14px 16px;border-radius:6px;background:var(--surface);min-width:0;flex-shrink:0;
  border:1px solid var(--border-soft);border-top:2px solid var(--chrome);
  box-shadow:0 2px 10px rgba(22,60,61,.05);
  display:flex;flex-direction:column;gap:10px;
}
.pb-head{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
.pb-head h3{margin:0;font-size:14.5px;color:var(--chrome);display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.pb-head small,.pb-head a{font-size:11.5px;color:var(--crimson);font-weight:600;text-decoration:none;white-space:nowrap;flex:none}

.table-list{display:flex;flex-direction:column;gap:7px}
.tl-row{
  display:flex;align-items:center;gap:10px;padding:9px 11px;border-radius:5px;
  background:var(--surface-2);border:1px solid var(--border-soft);
}
.tl-row.clickable{cursor:pointer}.tl-row.clickable:hover{border-color:var(--gold);background:var(--surface)}
.tl-main{flex:1;min-width:0;cursor:pointer}
.tl-main strong{display:block;font-size:13px;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tl-main small{display:block;font-size:11px;color:var(--ink-3);margin-top:2px}
.tl-tag{padding:2px 8px;border-radius:3px;font-size:11px;font-weight:700;white-space:nowrap}
.tl-tag.red{background:rgba(201,21,25,.12);color:#B81C28}
.tl-tag.warn{background:rgba(217,119,6,.12);color:#B45309}
.tl-tag.ok{background:rgba(24,117,82,.12);color:#187552}
.tl-btn{
  height:26px;padding:0 9px;border-radius:4px;border:1px solid rgba(174,25,34,.28);
  background:rgba(174,25,34,.08);color:var(--crimson);font-size:11px;font-weight:700;
  display:inline-flex;align-items:center;gap:4px;cursor:pointer;white-space:nowrap;
}
.tl-btn:hover{background:var(--crimson);color:#FFF8EB}
.dom-pill{padding:2px 7px;border-radius:3px;border:1px solid;font-size:10.5px;font-weight:700;white-space:nowrap;background:var(--surface)}
.amt-col{font-size:13px;width:68px;text-align:right;white-space:nowrap}

.rep-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.rep-card{
  padding:10px 11px;border-radius:5px;background:var(--surface-2);border:1px solid var(--border-soft);
  text-align:left;cursor:pointer;display:flex;flex-direction:column;gap:4px;color:var(--ink);
}
.rep-card:hover{border-color:var(--gold);background:var(--surface)}
.rep-card strong{font-size:13px}.rep-card span{font-size:11px;color:var(--ink-3)}

.camp-quad{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
@media(max-width:1380px){.camp-quad{grid-template-columns:repeat(2,minmax(0,1fr))}}
.cq-card{
  padding:14px;border-radius:6px;background:var(--surface);border:1px solid var(--border-soft);
  border-top:3px solid var(--accent);box-shadow:0 2px 10px rgba(22,60,61,.05);
  text-decoration:none;color:var(--ink);display:flex;flex-direction:column;gap:10px;
}
.cq-card:hover{border-color:var(--gold)}
.cq-top{display:flex;justify-content:space-between;align-items:center;gap:8px}
.cq-top h3{margin:0;font-size:13.5px;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.cq-top b{font-size:18px;color:var(--chrome);flex:none}
.cq-bar{height:6px;border-radius:3px;background:var(--surface-2);overflow:hidden}
.cq-bar i{display:block;height:100%;background:var(--accent)}
.cq-meta{display:flex;justify-content:space-between;gap:6px;font-size:11px;color:var(--ink-2)}
.cq-meta span{white-space:nowrap}

/* 底部清风态势底栏 */
.cmd-footer{
  height:32px;padding:0 16px;flex:none;
  background:var(--surface);border-top:1px solid var(--border);
  display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:11.5px;
}
.cf-tag{display:inline-flex;align-items:center;gap:5px;color:var(--chrome);font-weight:700;white-space:nowrap}
.cmd-footer p{margin:0;flex:1;color:var(--ink-2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cf-ver{font-size:10.5px;color:var(--ink-3);white-space:nowrap}

/* ── 深度升级新增样式：四种形态、实时动态流、筛选栏、银行流水链路、案卷五阶段、详情弹窗 ── */
.bgc-forms{cursor:pointer}
.bgc-forms:hover{border-color:var(--gold)}
.ff-bar{display:flex;height:7px;border-radius:999px;overflow:hidden;gap:1.5px;background:var(--surface-2)}
.ff-bar i{display:block;height:100%}
.ff-mini{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px 6px;font-size:10px;color:var(--ink-2)}
.ff-mini span{display:flex;align-items:center;gap:4px;white-space:nowrap}
.ff-mini i{width:6px;height:6px;border-radius:2px;flex:none}
.ff-mini b{margin-left:auto;color:var(--ink)}

.bdo-tabs-3{grid-template-columns:repeat(3,1fr)}
.bt-eco{font-style:normal;font-size:10px;color:var(--ink-3);padding:0 4px}
.bdo-feed{display:flex;flex-direction:column;gap:7px;overflow-y:auto}
.bf-item{
  padding:8px 9px;border-radius:5px;background:var(--surface-2);border:1px solid var(--border-soft);
  cursor:pointer;transition:border-color 150ms,background 150ms;
}
.bf-item:hover{border-color:var(--gold);background:var(--surface)}
.bf-top{display:flex;align-items:center;gap:6px;margin-bottom:4px}
.bf-top strong{flex:1;min-width:0;font-size:11px;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bf-top small{font-size:10px;color:var(--ink-3);flex:none}
.bf-type{padding:1px 5px;border-radius:3px;font-size:9.5px;font-weight:700;flex:none}
.bf-type.t-red{background:rgba(201,21,25,.12);color:#B81C28}
.bf-type.t-warn{background:rgba(217,119,6,.14);color:#B45309}
.bf-type.t-gold{background:rgba(182,137,54,.16);color:#8C6317}
.bf-type.t-ok{background:rgba(24,117,82,.13);color:#187552}
.bf-type.t-chrome{background:rgba(22,60,61,.12);color:var(--chrome)}
.bf-item p{margin:0;font-size:11px;line-height:1.5;color:var(--ink-2)}

.pill{border:1px solid transparent;cursor:pointer;transition:all 140ms}
.pill.all{background:var(--surface-2);color:var(--ink-2);border-color:var(--border-soft)}
.pill.on{border-color:var(--chrome);box-shadow:0 2px 6px rgba(22,60,61,.12);transform:translateY(-1px)}

.filter-bar{
  display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;
  padding:9px 14px;border-radius:6px;background:var(--surface);border:1px solid var(--border-soft);
}
.fb-search{
  display:flex;align-items:center;gap:7px;flex:1;min-width:220px;max-width:380px;
  height:30px;padding:0 10px;border-radius:4px;background:var(--surface-2);border:1px solid var(--border-soft);color:var(--ink-3);
}
.fb-search input{flex:1;min-width:0;border:none;background:transparent;color:var(--ink);font-size:12px;outline:none}
.fb-clr{color:var(--ink-3);cursor:pointer;display:grid;place-items:center}
.fb-sort{display:flex;align-items:center;gap:6px;font-size:11.5px;color:var(--ink-3)}
.fb-sort button{
  height:26px;padding:0 10px;border-radius:4px;border:1px solid var(--border-soft);
  background:var(--surface-2);color:var(--ink-2);font-size:11.5px;font-weight:600;cursor:pointer;
}
.fb-sort button.on{background:var(--chrome);border-color:var(--chrome);color:var(--chrome-ink)}

.mx-badges{display:flex;align-items:center;gap:5px;flex:none}
.mx-eco{
  padding:2px 6px;border-radius:3px;font-size:10.5px;font-weight:700;
  background:rgba(24,117,82,.10);color:#187552;border:1px solid rgba(24,117,82,.20);
}
.mx-eco.low{background:rgba(217,119,6,.12);color:#B45309;border-color:rgba(217,119,6,.24)}
.mx-eco-row{
  display:flex;justify-content:space-between;gap:6px;font-size:10.5px;color:var(--ink-3);
  padding:0 2px;
}
.mx-eco-row b{color:var(--ink)}
.mx-note{
  margin:0;font-size:11px;line-height:1.45;color:var(--ink-2);
  padding:6px 8px;border-radius:4px;background:rgba(22,60,61,.04);border-left:2px solid var(--gold);
  display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;
}
.mx-fbtns{display:flex;align-items:center;gap:8px}
.mx-arch{
  height:22px;padding:0 8px;border-radius:3px;border:1px solid var(--border);
  background:var(--surface-2);color:var(--chrome);font-size:10.5px;font-weight:700;cursor:pointer;
}
.mx-arch:hover{background:var(--chrome);color:var(--chrome-ink)}

.bk-item em{font-style:normal;font-size:10.5px;color:var(--ink-3)}

.ch-bars{display:flex;flex-direction:column;gap:9px}
.ch-row{display:grid;grid-template-columns:126px 1fr 84px;align-items:center;gap:10px;font-size:12px}
.ch-lbl{color:var(--ink-2);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ch-track{height:8px;border-radius:999px;background:var(--surface-2);overflow:hidden}
.ch-track i{display:block;height:100%;border-radius:999px}
.ch-val{font-size:11.5px;color:var(--ink);text-align:right}

.sla-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
.sla-card{
  padding:10px 11px;border-radius:5px;background:var(--surface-2);
  border:1px solid var(--border-soft);border-left:3px solid var(--chrome);
  display:flex;flex-direction:column;gap:4px;
}
.sla-card.t-ok{border-left-color:#187552}.sla-card.t-warn{border-left-color:#D97706}.sla-card.t-red{border-left-color:#C91519}
.sla-top{display:flex;justify-content:space-between;align-items:center;font-size:12px;color:var(--ink)}
.sla-top b{font-size:15px}
.sla-card small{font-size:10.5px;color:var(--ink-3);line-height:1.4}

.mini-tabs{display:flex;align-items:center;gap:4px;flex-wrap:wrap;flex:none}
.mini-tabs button{
  height:24px;padding:0 10px;border-radius:3px;border:1px solid var(--border-soft);
  background:var(--surface-2);color:var(--ink-2);font-size:11px;font-weight:600;cursor:pointer;
  white-space:nowrap;flex:none;
}
.mini-tabs button.on{background:var(--chrome);border-color:var(--chrome);color:var(--chrome-ink)}

.cq-card{cursor:pointer;transition:transform 150ms,border-color 150ms,box-shadow 150ms}
.cq-card:hover{transform:translateY(-2px);box-shadow:0 6px 18px rgba(22,60,61,.10)}
.cq-card.on{border-color:var(--crimson);box-shadow:0 0 0 2px rgba(174,25,34,.14)}
.cq-foot{display:flex;justify-content:space-between;align-items:center;font-size:10.5px;color:var(--ink-3);padding-top:4px;border-top:1px dashed var(--border-soft)}
.cq-foot a{color:var(--crimson);font-weight:700;text-decoration:none}

.bf-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
@media(max-width:1200px){.bf-grid{grid-template-columns:1fr}}
.bf-card{
  padding:12px 14px;border-radius:6px;background:var(--surface-2);
  border:1px solid var(--border-soft);border-left:3.5px solid #D97706;
  display:flex;flex-direction:column;gap:8px;cursor:pointer;transition:border-color 150ms,background 150ms;
}
.bf-card.high{border-left-color:#C91519}
.bf-card:hover{border-color:var(--gold);background:var(--surface)}
.bfc-top{display:flex;align-items:center;gap:8px}
.bfc-code{font-size:11px;color:var(--ink-3)}
.bfc-amt{margin-left:auto;font-size:14px}
.bf-card h4{margin:0;font-size:13.5px;color:var(--ink)}
.bf-card p{margin:0;font-size:11.5px;line-height:1.55;color:var(--ink-2)}
.bfc-chain{display:flex;flex-wrap:wrap;gap:6px}
.bfc-chain span{
  display:inline-flex;align-items:center;gap:5px;padding:3px 8px;border-radius:4px;
  background:var(--surface);border:1px solid var(--border-soft);font-size:10.5px;color:var(--ink-2);
}
.bfc-chain i{
  width:15px;height:15px;border-radius:50%;background:var(--chrome);color:var(--chrome-ink);
  font-style:normal;font-size:9.5px;font-weight:700;display:grid;place-items:center;
}
.bfc-foot{display:flex;justify-content:space-between;align-items:center;font-size:11px;color:var(--ink-3)}
.bfc-foot em{font-style:normal;color:var(--crimson);font-weight:700}

.forms-quad{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
@media(max-width:1200px){.forms-quad{grid-template-columns:repeat(2,minmax(0,1fr))}}
.fq-card{
  padding:11px 13px;border-radius:5px;background:var(--surface-2);
  border:1px solid var(--border-soft);border-top:3px solid var(--accent);
  display:flex;flex-direction:column;gap:6px;
}
.fq-top{display:flex;justify-content:space-between;align-items:center;font-size:12.5px;color:var(--ink)}
.fq-delta{font-size:11px;font-weight:700;color:var(--ink-3)}
.fq-num{display:flex;align-items:baseline;gap:6px}
.fq-num b{font-size:21px;color:var(--accent);line-height:1.1}
.fq-num span{font-size:11px;color:var(--ink-3)}
.fq-card small{font-size:10.5px;line-height:1.45;color:var(--ink-2)}

.case-cards{display:flex;flex-direction:column;gap:10px}
.cc-item{
  padding:12px 13px;border-radius:6px;background:var(--surface-2);border:1px solid var(--border-soft);
  display:flex;flex-direction:column;gap:8px;cursor:pointer;transition:border-color 150ms,background 150ms;
}
.cc-item:hover{border-color:var(--gold);background:var(--surface)}
.cc-head{display:flex;justify-content:space-between;align-items:center;gap:8px}
.cc-head strong{font-size:13px;color:var(--ink)}
.cc-meta{display:flex;flex-wrap:wrap;gap:10px;font-size:11px;color:var(--ink-3)}
.cc-stages{display:grid;grid-template-columns:repeat(5,1fr);gap:4px}
.cc-stages span{
  text-align:center;padding:3px 4px;border-radius:3px;font-size:10px;font-weight:600;
  background:var(--surface);border:1px solid var(--border-soft);color:var(--ink-3);
}
.cc-stages span.done{background:rgba(24,117,82,.12);border-color:rgba(24,117,82,.25);color:#187552}
.cc-stages span.cur{background:var(--chrome);border-color:var(--chrome);color:var(--chrome-ink)}
.cc-op{margin:0;font-size:11px;color:var(--ink-2);line-height:1.5}

.round-list{display:flex;flex-direction:column;gap:8px}
.rd-row{padding:10px 11px;border-radius:5px;background:var(--surface-2);border:1px solid var(--border-soft);display:flex;flex-direction:column;gap:5px}
.rd-top{display:flex;justify-content:space-between;align-items:center;gap:8px}
.rd-top strong{font-size:12.5px;color:var(--ink)}
.rd-meta{display:flex;flex-wrap:wrap;gap:10px;font-size:11px;color:var(--ink-3)}

.reform-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
@media(max-width:1200px){.reform-grid{grid-template-columns:1fr}}
.rc-card{
  padding:12px 13px;border-radius:6px;background:var(--surface-2);border:1px solid var(--border-soft);
  border-top:2.5px solid var(--gold);display:flex;flex-direction:column;gap:6px;
}
.rc-top{display:flex;justify-content:space-between;align-items:center;gap:6px}
.rc-code{font-size:11px;color:var(--crimson);font-weight:700}
.rc-card h4{margin:0;font-size:13px;color:var(--ink);line-height:1.4}
.rc-card p{margin:0;font-size:11.5px;line-height:1.5;color:var(--ink-2)}
.rc-fix{padding:6px 8px;border-radius:4px;background:var(--surface);border-left:2px solid #187552}

.brf-tbl{width:100%;border-collapse:collapse;font-size:12px;margin-top:6px}
.brf-tbl th,.brf-tbl td{padding:6px 8px;border:1px solid rgba(158,18,27,.18);text-align:left}
.brf-tbl th{background:rgba(158,18,27,.06);color:#9E121B}

.detail-modal{
  width:min(660px,100%);max-height:86vh;background:var(--surface);color:var(--ink);
  border:1px solid var(--border);border-top:3.5px solid var(--chrome);border-radius:8px;
  box-shadow:0 24px 60px rgba(0,0,0,.28);display:flex;flex-direction:column;overflow:hidden;
}
.dm-head{position:relative;padding:16px 22px 12px;border-bottom:1px solid var(--border-soft);background:var(--surface-2)}
.dm-eyebrow{display:block;font-size:11px;font-weight:700;color:var(--crimson);letter-spacing:.05em}
.dm-head h3{margin:3px 0 4px;font-size:17px;color:var(--chrome);padding-right:28px}
.dm-head small{font-size:11.5px;color:var(--ink-3)}
.dm-body{padding:16px 22px;overflow-y:auto;display:flex;flex-direction:column;gap:14px}
.dm-kpis{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.dm-kpis>div{padding:9px 10px;border-radius:5px;background:var(--surface-2);border:1px solid var(--border-soft);text-align:center}
.dm-kpis b{display:block;font-size:15px;color:var(--ink)}
.dm-kpis span{font-size:10.5px;color:var(--ink-3)}
.dm-callout{padding:10px 12px;border-radius:5px;background:rgba(182,137,54,.08);border:1px solid rgba(182,137,54,.24);font-size:12.5px;line-height:1.6;color:var(--ink)}
.dm-sec h4{margin:0 0 8px;font-size:13px;color:var(--chrome)}
.dm-sec-h{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}
.dm-sec-h h4{margin:0}
.dm-empty{margin:0;font-size:12px;color:var(--ink-2);line-height:1.6}
.mx-empty{padding:30px;border-radius:6px;background:var(--surface);border:1px solid var(--border-soft);display:flex;align-items:center;justify-content:center;gap:12px;font-size:13px;color:var(--ink-3)}
.tl-btn.ok{border-color:rgba(24,117,82,.30);background:rgba(24,117,82,.09);color:#187552}
.tl-btn.ok:hover{background:#187552;color:#FFF8EB}
.dm-flow{display:flex;flex-direction:column;gap:8px}
.dmf-row{display:flex;align-items:flex-start;gap:9px;padding:7px 10px;border-radius:5px;background:var(--surface-2);border:1px solid var(--border-soft)}
.dmf-dot{width:8px;height:8px;border-radius:50%;background:var(--chrome);margin-top:5px;flex:none}
.dmf-row strong{display:block;font-size:12px;color:var(--ink)}
.dm-row small{display:block;font-size:11px;color:var(--ink-3);margin-top:1px}
.bm-left-bar{display:flex;align-items:center;gap:6px;pointer-events:auto}
.bm-qsearch{
  flex:1;min-width:0;height:28px;padding:0 8px;border-radius:5px;
  background:rgba(250,252,252,.95);border:1px solid var(--border);color:var(--ink-3);
  display:flex;align-items:center;gap:5px;box-shadow:0 3px 10px rgba(20,50,52,.10);
}
.bm-qsearch input{flex:1;min-width:0;border:none;background:transparent;font-size:11px;color:var(--ink);outline:none}
.bm-qsearch button{color:var(--ink-3);cursor:pointer;display:grid;place-items:center}
.bm-qdrop{
  pointer-events:auto;border-radius:6px;background:rgba(250,252,252,.97);border:1px solid var(--border);
  box-shadow:0 8px 20px rgba(20,50,52,.16);display:flex;flex-direction:column;overflow:hidden;
}
.bm-qdrop button{
  padding:7px 10px;text-align:left;border-bottom:1px solid var(--border-soft);cursor:pointer;background:transparent;
}
.bm-qdrop button:last-child{border-bottom:none}
.bm-qdrop button:hover{background:var(--surface-2)}
.bm-qdrop strong{display:block;font-size:11.5px;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bm-qdrop small{display:block;font-size:10px;color:var(--ink-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.brf-ptabs{display:inline-flex;gap:4px;margin-bottom:10px;padding:3px;border-radius:5px;background:rgba(158,18,27,.06)}
.brf-ptabs button{height:24px;padding:0 10px;border-radius:4px;font-size:11.5px;font-weight:600;color:#6E5C55;cursor:pointer}
.brf-ptabs button.on{background:#A6141E;color:#FFF8EB}
.ev-checks{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.ev-checks label{
  display:flex;align-items:center;gap:6px;padding:7px 9px;border-radius:5px;
  background:var(--surface-2);border:1px solid var(--border-soft);font-size:12px;cursor:pointer;
}
.rf-ta{width:100%;padding:8px 10px;border-radius:5px;border:1px solid var(--border);background:var(--surface-2);color:var(--ink);font-family:var(--font);font-size:12.5px}
.op-card{padding:11px 13px;border-radius:6px;background:var(--surface-2);border:1px solid var(--border-soft);display:flex;flex-direction:column;gap:7px}
.op-top{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.op-status{margin-left:auto}
.op-title{display:block;font-size:14px;line-height:1.45;color:var(--ink);cursor:pointer}
.op-title:hover{color:var(--crimson)}
.op-sum{margin:0;font-size:12px;line-height:1.55;color:var(--ink-2)}
.op-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-top:4px;border-top:1px dashed var(--border-soft)}
.op-foot small{font-size:11px;color:var(--ink-3)}
.op-acts{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
.op-btn{height:24px;padding:0 8px;border-radius:4px;border:1px solid var(--border);background:var(--surface);color:var(--chrome);font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap}
.op-btn:hover{border-color:var(--gold);color:var(--crimson)}
.op-btn.pri{background:var(--crimson);border-color:transparent;color:#FFF8EB}
.op-btn.ok{background:#187552;border-color:transparent;color:#FFF8EB}
.op-headline{margin:0;padding:10px 12px;border-radius:5px;background:rgba(22,60,61,.05);border-left:3px solid var(--gold);font-size:12.5px;line-height:1.65;color:var(--ink)}
.op-tips{display:flex;flex-direction:column;gap:7px}
.op-tips>div{padding:8px 10px;border-radius:5px;background:var(--surface-2);border:1px solid var(--border-soft);font-size:11.5px;line-height:1.5}
.op-tips b{display:block;color:var(--chrome);margin-bottom:2px}
.op-tips span{color:var(--ink-2)}
</style>
