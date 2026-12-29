<script setup lang="ts">
import RoleAnalysis from './RoleAnalysis.vue'
import RoleScreen from './RoleScreen.vue'
import { useRoleBoard } from './useRoleBoard'
import LogoutButton from './LogoutButton.vue' 
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useMapScope } from '@/app/useMapScope'
import MapIssuePanel from '@/charts/MapIssuePanel.vue'
import RiskPointDrawer from '@/charts/RiskPointDrawer.vue'
import AssistantPanel from '@/app/AssistantPanel.vue'
import Toaster from '@/app/Toaster.vue'
import { dossierRequest, requestDossier } from '@/app/useDossierAgent'
import { toast } from '@/app/toast'
import { seats, canVisit } from '@/app/permissions'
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
import { useDeskMetrics } from './useDeskMetrics'
const system = useSystemStore()
const { pendingClues, overdueClues, doneTasks, doingTasks, closureRate, overdueTotal, isOpinionDisposed, opinionPendingCount, opinionHighPendingCount, opinionDisposedCount } = useDeskMetrics(true)
const clues = useCluesStore()
const sup = useSupervisionStore()
const insp = useInspectionStore()
const cs = useCasesStore()
const opinion = useOpinionStore()
useBankFlowStore(); useArchiveStore()
const risk = useRiskStore()

type BayKey = 'map' | 'matrix'
const activeBay = ref<BayKey>(router.currentRoute.value.query.view==='matrix' ? 'matrix' : 'map')
const canSee = (key: Parameters<typeof canVisit>[1]) => canVisit(system.role, key)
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

const mapScopeMode = ref<'hq' | 'county'>('county')
const mapDrawerOpen = ref(!!router.currentRoute.value.meta.screen || window.innerWidth > 900)
const mapLeftFloatOpen = ref(window.innerWidth >= 1180)
const leftFloatTab = ref<'domain' | 'trend' | 'forms'>('domain')
const drawerTab = ref<'overview' | 'feed' | 'towns'>('overview')
const selectedDomain = ref('')
const briefingOpen = ref(false)
const briefingPeriod = ref<'week' | 'month' | 'quarter'>('month')
const aiOpen = ref(false)
const isFs = ref(false)
const resetOpen = ref(false)
const mapQuickSearch = ref('')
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
  if (presenting.value) return stopPresentation()
  if (resetOpen.value) resetOpen.value = false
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

const bays: {key:BayKey}[] = [{key:'map'}, {key:'matrix'}]
const deskIcons = {leader:Landmark, xinfang:Inbox, jiandu:ShieldAlert, xuncha:FileSearch, shenli:Scale}
const countyItems = computed(() => risk.active)
const mapItems = computed(() => countyItems.value.filter(i => !selectedDomain.value || i.domain === selectedDomain.value))
const mapHeat = computed(() => aggregateByTown(mapItems.value))
const profileExpanded = ref(window.innerWidth > 720)
const highRiskCount = computed(() => mapItems.value.filter(i => i.level === 'high').length)
const midRiskCount = computed(() => mapItems.value.filter(i => i.level === 'mid').length)
const totalAmountWan = computed(() => (mapItems.value.reduce((s, i) => s + (i.amount || 0), 0) / 10000).toFixed(1))

const { seat, board } = useRoleBoard()
const roleScreen = computed(() => !!router.currentRoute.value.meta.screen)
function switchScreen(path:string) {
  stopTour()
  activeBay.value = 'map'
  mapDrawerOpen.value = true
  selectedDomain.value = ''
  drawerTab.value = 'overview'
  void router.push(path)
}
watch(() => router.currentRoute.value.path, path => {
  if (path === '/cockpit' || roleScreen.value) {
    activeBay.value = 'map'
    drawerTab.value = 'overview'
    selectedDomain.value = ''
    mapLeftFloatOpen.value = window.innerWidth >= 1180
    mapDrawerOpen.value = true
  }
})
const topKpis = computed(() => {
  if (roleScreen.value) {
    const {rows,unit,total,ratio,split} = board.value
    const count = rows.length
    const groups = new Set(rows.map(r => r.group)).size
    const percent = count ? Math.round(rows.reduce((n,r)=>n+(seat.value.key==='shenli'?r.rank:100*Number(r.hit)),0)/count) : '—'
    const open = () => router.push('/desk/'+seat.value.key)
    const reveal = () => { selectTown(''); drawerTab.value='overview'; mapDrawerOpen.value=true }
    const tags = {
      leader:['已超期','待终审'],xinfang:['已超期','临近到期'],jiandu:['高危','中危'],
      xuncha:['超期未结','已销号'],shenli:['齐备度不足 80%','齐备度达 80%']
    }[seat.value.key]
    return [
      {label:total,value:count,unit,sub:'工作台 ›',tone:'chrome',click:open},
      ...tags.map((label,i)=>({label,value:rows.filter(r=>seat.value.key==='shenli' ? (i ? r.rank>=80 : r.rank<80) : r.tag===label).length,
        unit,sub:'查看 ›',tone:i?'gold':'red',click:()=>router.push({path:'/desk/'+seat.value.key,query:{status:label}})})),
      {label:split,value:groups,unit:'组',sub:'分布 ›',tone:'warn',click:reveal},
      {label:ratio,value:percent,unit:count?'%':'',sub:'',tone:'ok',click:reveal}
    ]
  }
  return [
    { label: selectedDomain.value || '全域监督疑点', value: mapItems.value.length, unit: '条', sub: townMatrix.value.filter(t=>t.count).length+' 个属地有疑点', tone: 'chrome', click: () => { activeBay.value = 'matrix' } },
    { label: '红色高危预警', value: highRiskCount.value, unit: '条', sub: `橙色预警 ${midRiskCount.value} 条`, tone: 'red', click: () => { activeBay.value = 'matrix' } },
    { label: '待处置信访', value: pendingClues.value.length, unit: '件', sub: `超期交办 ${overdueClues.value.length} 件`, tone: 'warn', click: () => { void router.push('/screen/xinfang') } },
    { label: '穿透涉及资金', value: totalAmountWan.value, unit: '万', sub: `在办案卷 ${cs.cases.length} 件`, tone: 'blue', click: () => { void router.push('/screen/jiandu') } },
    { label: '核查闭环办结', value: closureRate.value, unit: '%', sub: `已结 ${doneTasks.value.length}/${system.tasks.length} 项`, tone: 'ok', click: () => { void router.push('/screen/leader') } },
  ]
})

// 领域环形图数据（点击可联动过滤三维地图）
const domainList = computed(() => {
  const total = Math.max(1, countyItems.value.length)
  return Object.keys(domainColors)
    .map(label => {
      const val = countyItems.value.filter(i => i.domain === label).length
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
    weeks,s1,s2,l1: line(s1),
    l2: line(s2),
    a1: `${line(s1)}L223,42L6,42Z`,
    latestClues: s1[s1.length - 1] || 0,
    latestTasks: s2[s2.length - 1] || 0,
  }
})

const weekIndex = ref(7)
const weekRead = computed(()=>[sparkData.value.s1,sparkData.value.s2].map((values,i)=>{
  const n=values[weekIndex.value]||0
  const diff=n-(values[weekIndex.value-1]||0)
  return {name:i?'新增核查':'受理信访',n,delta:weekIndex.value===0?'首周':diff===0?'与前周持平':'较前周 '+(diff>0?'+':'')+diff}
}))
const periodStart = computed(() => {
  const end = today()
  const date = new Date(end + 'T00:00:00Z')
  if (briefingPeriod.value === 'week') return addDays(end, -((date.getUTCDay() + 6) % 7))
  if (briefingPeriod.value === 'month') return end.slice(0, 8) + '01'
  return end.slice(0, 5) + String(Math.floor(date.getUTCMonth() / 3) * 3 + 1).padStart(2, '0') + '-01'
})
const periodStats = computed(() => {
  const within = (d?: string) => !!d && d.slice(0,10) >= periodStart.value && d.slice(0,10) <= today()
  return {
    newTasks: system.tasks.filter(t => within(t.createdAt)).length,
    closed: system.tasks.filter(t => within(t.completedAt)).length,
    intake: clues.list.filter(c => within(c.receivedAt)).length,
  }
})
const reportTown = ref('')
const reportDomain = ref('')
const reportDomains = computed(() => [...new Set(countyItems.value.map(r => r.domain))])
watch(briefingOpen, open => {
  if (open) {
    reportTown.value = ''
    reportDomain.value = reportDomains.value.includes(selectedDomain.value) ? selectedDomain.value : ''
  }
})
const reportScope = computed(() => (towns.find(t => t.id === reportTown.value)?.name || '全县') + ' · ' + (reportDomain.value || '全部领域'))
const scopedStats = computed(() => {
  const data = countyItems.value.filter(r => (!reportTown.value || r.town === reportTown.value) && (!reportDomain.value || r.domain === reportDomain.value))
  const ranking = towns.map(t => ({name:t.name,count:data.filter(r => r.town === t.id).length})).filter(t => t.count).sort((a,b)=>b.count-a.count)
  return {
    total: data.length, high:data.filter(r => r.level==='high').length, mid:data.filter(r => r.level==='mid').length,
    amount:(data.reduce((n,r)=>n+(r.amount || 0),0)/10000).toFixed(1),
    added:data.filter(r=>r.date && r.date.slice(0,10)>=periodStart.value && r.date.slice(0,10)<=today()).length,
    ranking:ranking.slice(0,3).map(t=>t.name + '（' + t.count + '条）').join('、') || '暂无匹配疑点'
  }
})
const reportBody = ref<HTMLElement>()
const reportHeader = ref<HTMLElement>()
const manualCopy = ref('')
watch([briefingOpen, briefingPeriod, reportTown, reportDomain], () => { manualCopy.value = '' })
async function copyBriefing() {
  if (!reportBody.value) return
  const text = ['夏津县纪委监委监督态势专报', reportHeader.value?.innerText, reportBody.value.innerText].join('\n')
  try {
    await navigator.clipboard.writeText(text)
    manualCopy.value = ''
    toast('已复制专报全文')
  } catch {
    manualCopy.value = text
    await nextTick()
    document.querySelector<HTMLTextAreaElement>('#manual-report')?.select()
  }
}
function printBriefing() {
  window.print()
}
function exportBriefingDoc() {
  if (!reportBody.value || !reportHeader.value) return
  const periodLabel = briefingPeriod.value === 'week' ? '本周动态' : briefingPeriod.value === 'month' ? '本月汇总' : '本季全盘'
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>夏津县纪委监委监督态势专报</title>
  <style>body{font-family:SimSun,serif;line-height:1.8}h1{color:#aa1818;text-align:center}table{border-collapse:collapse}td,th{border:1px solid #999;padding:5px}.manual-copy{display:block;padding:8px 22px;font-size:13px;color:var(--ink);overflow:auto}
.manual-copy textarea{display:block;width:100%;border:1px solid var(--border);padding:7px;background:var(--surface);color:inherit}
.tour-btn[aria-pressed=true]{background:var(--chrome);color:#fff}
@media print{.manual-copy{display:none}}
.slide-btn[aria-pressed=true]{background:#fff;color:var(--chrome)}
@media(max-width:720px){.cmd-system .tb-actions .slide-btn{font-size:11px;padding:0 4px}}
@media(min-width:1051px) and (max-width:1290px){.tb-brand small,.tb-chop{display:none}}
.bm-left-bar .bm-left-toggle{flex:none;white-space:nowrap}
/* 地图工具与范围选择预留独立位置，抽屉展开时按可用宽度换行。 */
.bm-stage{container-type:inline-size}
.bm-stage .bm-left-bar{width:min(318px,calc(100cqw - 28px))}
.bm-stage :deep(.amap-scope-switch){left:346px;top:51px}
@container (max-width:880px){
  .bm-stage.drawer-open :deep(.amap-scope-switch){left:16px;top:52px}
  .bm-stage.drawer-open:has(.amap-scope-switch) .bm-left-dock{top:90px}
}
@container (max-width:550px){
  .bm-stage :deep(.amap-scope-switch){left:10px;top:52px}
  .bm-stage:has(.amap-scope-switch) .bm-left-dock{top:90px}
  .bm-stage .bm-left-bar{flex-wrap:nowrap;max-width:calc(100cqw - 20px)}
  .bm-left-bar .bm-left-toggle{padding:0 6px}
}
.report-filters{display:flex;justify-content:center;gap:8px;margin:0 0 9px}
.report-filters select{font:inherit;font-size:12px;color:#603829;border:1px solid #d3c1b9;border-radius:4px;padding:4px;background:white}
@media print{.report-filters{display:none}}
.split-2.single-track{grid-template-columns:minmax(0,1fr)}
</style></head>
  <body><h1>夏津县纪委监委监督态势专报</h1>${reportHeader.value.outerHTML}<hr>${reportBody.value.innerHTML}</body></html>`
  const blob = new Blob([html], { type: 'application/msword;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `夏津县纪委监委监督态势专报-${reportScope.value}-${periodLabel}-${periodStart.value}至${today()}.doc`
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
    const list = mapItems.value.filter(i => i.town === t.id)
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
  const list = mapItems.value.filter(i => i.town === t.id)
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

const ranks = [{key:'count',label:'疑点数量'},{key:'high',label:'高危预警'},{key:'amtNum',label:'涉及金额'}] as const
const countyAlerts = computed(()=>mapItems.value.filter(i=>i.level==='high' && (i.amount||0)>0)
  .sort((a,b)=>(b.amount||0)-(a.amount||0)).slice(0,4))
const rankBy = ref<typeof ranks[number]['key']>('count')
const countyRank = computed(()=>[...townMatrix.value].sort((a,b)=>b[rankBy.value]-a[rankBy.value]).slice(0,5))
const priorities = computed(()=>[
  {label:'核查超期',n:system.overdue.length,role:'leader',alert:true},
  {label:'信访超期',n:overdueClues.value.length,role:'xinfang',alert:true},
  {label:'整改超期',n:rectifyList.value.filter(i=>i.isOver).length,role:'xuncha',alert:true},
  {label:'在办案卷',n:cs.cases.length,role:'shenli',alert:false},
])
const progressCounts = computed(()=>['整改中','待复核','已销号'].map(label=>({label,n:rectifyList.value.filter(r=>r.status===label).length})))
const riskBands = computed(()=>[
  {label:'高危',n:highRiskCount.value,color:'#b22932'},
  {label:'中危',n:midRiskCount.value,color:'#b37624'},
  {label:'低危',n:mapItems.value.filter(i=>i.level==='low').length,color:'#206965'}
])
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
  { key: 'assets', title: '农村集体“三资”管理', domain: '三资管理', to: '/supervision/assets', color: '#DC2626' },
  { key: 'subsidy', title: '惠民惠农财政补贴', domain: '惠民资金', to: '/supervision/subsidy', color: '#D97706' },
  { key: 'procurement', title: '工程建设招投标监督', domain: '工程招投标', to: '/supervision/procurement', color: '#2563EB' },
  { key: 'expense', title: '公务支出与作风建设', domain: '公务支出', to: '/supervision/expense', color: '#0F766E' },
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

const filteredClues = computed(() => pendingClues.value.filter(c => {
  if (petitionFilter.value === 'overdue') return c.dl.state === '已超期'
  if (petitionFilter.value === 'highValue') return c.grading.highValue
  if (petitionFilter.value === 'normal') return c.dl.state !== '已超期'
  return true
}))

const selectedClue = computed(() => pendingClues.value.find(c => c.id === selectedClueId.value) || null)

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


// ── 动态联动统计（真实响应线索、任务、销号变化，不再静态脱节） ──────────
const liveFourForms = computed(() => fourFormsData)
// 仅展示已登记的年度样例统计，核查办结不等于处置。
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
  const riskHits = mapItems.value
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

const presenting = ref(false)
let slideTimer: number | undefined
function stopPresentation() {
  presenting.value = false
  window.clearInterval(slideTimer)
}
function togglePresentation() {
  if (presenting.value) return stopPresentation()
  stopTour()
  presenting.value = true
  const pages = bays
  let i = 0
  activeBay.value = 'map'
  slideTimer = window.setInterval(() => {
    if (document.hidden) return stopPresentation()
    i = (i + 1) % pages.length
    activeBay.value = pages[i]!.key
  }, 12000)
}
watch([() => system.role, briefingOpen, aiOpen, selectedClueId, inspectedTownId], stopPresentation)
onBeforeUnmount(stopPresentation)
const touring = ref(false)
let tourTimer: number | undefined
function stopTour() {
  touring.value = false
  window.clearInterval(tourTimer)
}
function toggleTour() {
  if (touring.value) return stopTour()
  if (!townMatrix.value.length) return
  touring.value = true
  mapLeftFloatOpen.value = false
  let index = 0
  const step = () => {
    const town = townMatrix.value[index++]
    if (!town || document.hidden || activeBay.value !== 'map') return stopTour()
    void jumpTownOnMap(town.id)
  }
  step()
  if (touring.value) tourTimer = window.setInterval(step, 7500)
}
watch([activeBay, () => system.role, briefingOpen, selectedClueId], stopTour)
onBeforeUnmount(stopTour)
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

const clueSchedule = computed(() => {
  const late = overdueClues.value.length
  const soon = pendingClues.value.filter(c => c.dl.state !== '已超期' && c.dl.left <= 3).length
  return [
    {label:'已超期',count:late,color:'#b22932'},
    {label:'三天内到期',count:soon,color:'#b37624'},
    {label:'其余在办',count:pendingClues.value.length-late-soon,color:'#206965'},
  ]
})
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


const briefingMeta = computed(() => ({
  week: { issueNo: '第 18 期（本周动态）', range: '本周动态', focus: '重点盯防本周新增超期交办与涉纪舆情苗头，做到日清周结。' },
  month: { issueNo: '第 18 期（本月汇总）', range: '本月全县执纪统计周期', focus: '紧盯农村集体“三资”发包、惠民补贴与工程招投标大额疑点穿透核查。' },
  quarter: { issueNo: '第 18 期（本季全盘）', range: '本季度政治生态体检周期', focus: '统筹巡察整改销号、四种形态运用与“清风夏津”长效制度补丁落地。' },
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
<h1 class="serif">夏津县纪委监委 · {{ roleScreen ? seat.label+'大屏' : '全县监督驾驶舱' }}</h1>
            <span class="tb-chop serif" title="夏津县纪委监委廉洁文化品牌">清风夏津</span>
          </div>
<small>{{ nowDate }}　{{ nowClock }}　｜　{{ roleScreen ? "全县风险底图 · " : "" }}数据基准日 {{ today() }}</small>
        </div>
      </div>

      <div class="tb-actions">
        <button v-if="roleScreen && (!mapDrawerOpen || selectedTown || focusedItem || drawerTab==='towns' || activeBay==='matrix')" class="tb-btn primary" @click="router.push('/desk/'+seat.key)">岗位工作台 <ArrowRight :size="13"/></button>
        <button v-if="!roleScreen" class="tb-btn primary county-enter" @click="router.push('/desk/county')">全县工作台 <ArrowRight :size="13"/></button>
        <button v-if="!roleScreen" class="tb-btn slide-btn"   @click="togglePresentation" :aria-pressed="presenting" title="每 12 秒切换可见视图，按 Esc 停止">{{ presenting ? '停止汇报' : '汇报演示' }}</button>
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

<button type="button" class="tb-btn primary" @click="stopPresentation(); activeBay = activeBay === 'map' ? 'matrix' : 'map'">
<LayoutGrid :size="14"/>{{ activeBay === 'map' ? '镇街矩阵' : '返回地图' }}</button>
        <button type="button" class="tb-icon" @click="toggleFs" :title="isFs ? '退出全屏' : '全屏演示'">
          <Minimize2 v-if="isFs" :size="14" />
          <Maximize2 v-else :size="14" />
        </button>
        <LogoutButton class="tb-btn" />
      </div>
    </header>

    <div class="cmd-body" @pointerdown="stopPresentation" @wheel.passive="stopPresentation">
      <aside class="cmd-rail">
        <div class="rail-badge"><strong class="serif">监督大屏</strong></div>
        <nav class="rail-nav" aria-label="监督大屏">
          <button type="button" :class="{on:!roleScreen}" @click="switchScreen('/cockpit')">
            <span class="rn-ic"><MapIcon :size="16"/></span><span class="rn-txt"><strong>全县总屏</strong><small>综合态势</small></span>
          </button>
          <button v-for="s in seats" :key="s.key" type="button" class="desk-entry" :class="{on:roleScreen && seat.key===s.key}" @click="switchScreen('/screen/'+s.key)">
            <span class="rn-ic"><component :is="deskIcons[s.key]" :size="16"/></span>
            <span class="rn-txt"><strong>{{ s.label }}</strong><small>{{ s.tag.split(' · ')[0] }}</small></span>
            <ChevronRight :size="12"/>
          </button>
          <button v-if="canSee('opinion')" type="button" @click="router.push('/opinion/feed')">
            <span class="rn-ic"><FileSearch :size="16"/></span><span class="rn-txt"><strong>三平台检索</strong><small>舆情查询</small></span>
          </button>
        </nav>
      </aside>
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
            <div class="bm-canvas" @pointerdown="stopTour" @wheel.passive="stopTour">
              <TownHeatMap
                :data="mapHeat"
                :items="mapItems"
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
                <button class="bm-left-toggle tour-btn" :aria-pressed="touring" @click="toggleTour">{{ touring ? '停止巡航' : '镇街巡航' }}</button>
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

              <RoleAnalysis v-if="mapLeftFloatOpen && roleScreen" :key="seat.key" class="bm-glass-card"/>
              <div v-else-if="mapLeftFloatOpen" class="bm-glass-card county-glass">
                <div class="bgc-tabs">
                  <button type="button" :class="{ on: leftFloatTab === 'domain' }" @click="leftFloatTab = 'domain'">领域构成</button>
                  <button type="button" :class="{ on: leftFloatTab === 'trend' }" @click="leftFloatTab = 'trend'">风险等级</button>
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
                      <text x="40" y="38" text-anchor="middle" class="bgc-dval num">{{ mapItems.length }}</text>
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
                  <div class="bgc-head"><strong>风险等级分布</strong><small>{{selectedDomain || '全县'}} · {{mapItems.length}} 条</small></div>
                  <div v-for="r in riskBands" :key="r.label" class="county-deadline band">
                    <span>{{r.label}}</span><div><i :style="{background:r.color,width:100*r.n/Math.max(1,mapItems.length)+'%'}"/></div><b>{{r.n}} 条</b>
                  </div>
                </template>

                <template v-else>
                  <div class="bgc-head">
                    <strong class="serif"><Layers :size="12" />四种形态结构</strong>
                  </div>
                  <div class="ff-bar">
                    <i v-for="f in liveFourForms" :key="f.form" :style="{ width: `${f.pct}%`, background: f.color }" :title="`${f.form}：${f.count}人次（${f.pct}%）`" />
                  </div>
                  <div class="ff-mini">
                    <span v-for="f in liveFourForms" :key="f.form"><i :style="{ background: f.color }" />{{ f.short }}<b class="num">{{ f.pct }}%</b></span>
                  </div>
                </template>
                <div class="bgc-head trend-head">
                  <strong><TrendingUp :size="13"/>近八周走势</strong>
                  <small>{{ sparkData.weeks[weekIndex]?.slice(5) }} 截止</small>
                </div>
                <div class="county-plot">
                  <svg viewBox="0 0 230 56" aria-hidden="true">
                    <path :d="sparkData.a1" class="sp-area"/>
                    <path :d="sparkData.l1" class="sp-l1"/>
                    <path :d="sparkData.l2" class="sp-l2"/>
                    <line :x1="6+weekIndex*31" :x2="6+weekIndex*31" y1="4" y2="45" stroke="currentColor" stroke-dasharray="2 2"/>
                  </svg>
                  <button v-for="(week,i) in sparkData.weeks" :key="week" :aria-pressed="weekIndex===i" :title="week+' 截止七天 · 信访 '+sparkData.s1[i]+' 件 · 核查 '+sparkData.s2[i]+' 项'" @click="weekIndex=i" @focus="weekIndex=i" @mouseenter="weekIndex=i">{{ week.slice(5).replace('-', '/') }}</button>
                </div>
                <div class="week-read">
                  <span v-for="item in weekRead" :key="item.name">
                    {{item.name}} <b>{{item.n}}</b>
                    <small>{{item.delta}}</small>
                  </span>
                </div>
                <div class="bgc-head trend-head"><strong>巡察整改</strong><small>共 {{rectifyList.length}} 项</small></div>
                <button class="rectify-strip" @click="switchScreen('/screen/xuncha')">
                  <span v-for="v in progressCounts" :key="v.label">{{v.label}} <b>{{v.n}}</b></span><ChevronRight :size="12"/>
                </button>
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
                :items="mapItems"
                :selected="selectedTown"
                :focused-id="focusedRiskId"
                v-model:village="selectedVillage"
                back-label="返回态势速览"
                :allow-overview-back="!selectedTown"
                @select="selectTown"
                @focus="id => focusedRiskId = id"
                @back="() => { if (selectedTown) selectTown(''); else drawerTab = 'overview' }"
              />
              <RoleScreen v-else-if="roleScreen" :key="seat.key"/>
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
                  <div class="bdo-sh"><span>镇街排名 · 前五</span><button type="button" @click="activeBay = 'matrix'">矩阵全景 ›</button></div>
                  <div class="bgc-tabs">
                    <button v-for="opt in ranks" :key="opt.key" :class="{on:rankBy===opt.key}" @click="rankBy=opt.key">{{opt.label}}</button>
                  </div>
                  <div class="bdo-towns">
                    <button v-for="(t,i) in countyRank" :key="t.id" type="button" class="bdo-trow" :class="`lv-${t.level}`" @click="selectTown(t.id)">
                      <i class="bt-dot"/><span>{{ i+1 }}　{{ t.name }}</span><em class="bt-eco num">{{ t.topDomain }}</em>
                      <b class="num">{{ rankBy==='amtNum' ? t.amtWan+' 万元' : t[rankBy]+' 条' }}</b>
                      </button>
                    </div>
                  </div>

                <div class="bdo-sec">
                  <div class="bdo-sh"><span>重点事项</span><small>点击进入对应岗位</small></div>
                  <div class="county-work">
                    <button v-for="k in priorities" :key="k.label" @click="switchScreen('/screen/'+k.role)">
                      <span>{{ k.label }}</span><b :class="{urgent:k.alert && k.n>0}">{{ k.n }}</b><ChevronRight :size="12"/>
                    </button>
                  </div>
                </div>
                <div class="bdo-sec">
                  <div class="bdo-sh"><span>信访办理时限</span><small>共 {{ pendingClues.length }} 件</small></div>
                  <div v-for="bucket in clueSchedule" :key="bucket.label" class="county-deadline">
                    <span>{{ bucket.label }}</span>
                    <div><i :style="{width: (100*bucket.count / Math.max(1,pendingClues.length))+'%',background:bucket.color}"/></div>
                    <b class="num">{{ bucket.count }} 件</b>
                  </div>
                </div>
                <div v-if="countyAlerts.length" class="bdo-sec county-alerts">
                    <div class="bdo-sh"><span>高危疑点 · 按涉及金额排序</span><small>点击定位</small></div>
                    <button v-for="item in countyAlerts" :key="item.id" @click="jumpRiskOnMap(item.id)" :title="item.title">
                      <strong>{{item.title}}</strong>
                      <small>{{item.town ? townName(item.town) : '县直部门'}} · {{item.domain}}</small>
                      <b>{{ ((item.amount || 0)/10000).toFixed(2) }} 万元</b>
                    </button>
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
          <nav class="town-ribbon" aria-label="全县总览与15镇街快速定位">
            <button type="button" data-kind="总览" title="返回全县总览"
              :aria-pressed="!selectedTown && !focusedRiskId"
              @click="stopTour(); selectTown(''); mapScopeMode='county'; drawerTab='overview'; mapDrawerOpen=true">总览</button>
            <button v-for="town in towns" :key="town.id" :data-kind="town.kind" type="button"
              :aria-pressed="selectedTown===town.id" :title="town.name" :aria-label="town.name"
              @click="stopTour(); selectTown(selectedTown===town.id?'':town.id); mapDrawerOpen=true">
              <span>{{town.name}}</span><b>{{town.short}}</b>
            </button>
          </nav>
        </section>

        <!-- 舱②：15 镇街/经开区全景纪检体检矩阵（3×5 深度档案卡片 + 筛选搜索 + 体检详情弹窗） -->
        <section v-if="activeBay === 'matrix'" class="bay bay-scroll">
          <div class="bay-head">
            <div>
              <h2 class="serif">夏津县 15 属地单元政治生态与风险体检矩阵</h2>
              <p>全县镇街实时汇总 · 生态均分 <b class="num c-ok">{{ avgEcoScore }}</b> 分 · 支持筛选排序</p>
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

      </main>
    </div>

    <footer v-if="activeBay === 'map' && profileExpanded" class="county-footer" aria-label="夏津县概况">
      <div class="county-heading">
        <MapIcon :size="15" /><strong>夏津县概况</strong>
      </div>
      <div class="county-summary">
        <span><b>{{ xiajinProfile.townsCount }}</b> 镇</span>
        <span><b>{{ xiajinProfile.townshipsCount }}</b> 乡</span>
        <span><b>{{ xiajinProfile.subdistrictsCount }}</b> 个街道</span>
        <span><b>{{ xiajinProfile.devZonesCount }}</b> 个省级经济开发区</span>
      </div>
      <div class="county-summary">
        <span><b>{{ xiajinProfile.villagesCount }}</b> 个行政村</span>
        <span><b>{{ xiajinProfile.communitiesCount }}</b> 个城市社区</span>
      </div>
      <div class="county-extra">
        <span><Layers :size="14" />总面积 <b>{{ xiajinProfile.areaKm2 }}</b> 平方公里</span>
        <span><Users :size="14" />常住人口 <b>{{ xiajinProfile.residentPopWan }}</b> 万人</span>
      </div>
      <button class="county-close" type="button" aria-label="收起县情概况" title="收起县情概况" @click="profileExpanded = false">
        <ChevronRight :size="15" style="transform:rotate(90deg)" />
      </button>
    </footer>
    <footer v-else class="cmd-footer">
      <button v-if="activeBay === 'map'" type="button" class="county-open" @click="profileExpanded = true">
        <MapIcon :size="15" />展开县情概况
      </button>
      <span class="cf-tag"><CheckCircle2 :size="12" />清风夏津 · 监督曝光与执纪通报</span>
      <p>
        归集疑点 <b class="num">{{ mapItems.length }}</b> 条（红警 <b class="num c-red">{{ highRiskCount }}</b> 条） ｜
        超期督办 <b class="num c-warn">{{ overdueTotal }}</b> 项 ｜
        核查闭环办结率 <b class="num c-ok">{{ closureRate }}%</b>
      </p>
      <span class="cf-ver serif">黄河故道古桑韵 · 运河清风护夏津</span>
    </footer>

    <!-- 红头公文式本期监督态势专报弹窗 -->
    <div v-if="briefingOpen" class="brf-mask" @click.self="briefingOpen = false">
      <article class="brf-doc">
        <header class="brf-redhead">
          <h2 class="serif">夏津县纪委监委监督态势专报</h2>
          <p ref="reportHeader">夏纪专报〔2026〕{{ briefingMeta.issueNo }} ｜ 签发基准日：{{ today() }}</p>
          <div class="brf-ptabs">
            <button type="button" :class="{ on: briefingPeriod === 'week' }" @click="briefingPeriod = 'week'">本周动态</button>
            <button type="button" :class="{ on: briefingPeriod === 'month' }" @click="briefingPeriod = 'month'">本月汇总</button>
            <button type="button" :class="{ on: briefingPeriod === 'quarter' }" @click="briefingPeriod = 'quarter'">本季全盘</button>
          </div>
          <div class="report-filters">
            <select aria-label="专报镇街" v-model="reportTown"><option value="">全县</option><option v-for="t in towns" :value="t.id" :key="t.id">{{ t.name }}</option></select>
            <select aria-label="专报监督领域" v-model="reportDomain"><option value="">全部领域</option><option v-for="d in reportDomains" :key="d">{{ d }}</option></select>
          </div>
          <div class="brf-line" />
          <button type="button" class="brf-close" aria-label="关闭专报" @click="briefingOpen = false"><X :size="16" /></button>
        </header>
        <div ref="reportBody" class="brf-body">
          <section>
            <h3 class="serif">一、{{ reportScope }}（{{ briefingMeta.range }}）</h3>
            <p><b>{{ periodStart }} 至 {{ today() }}</b> · 本期新增有效疑点 {{ scopedStats.added }} 条（按有记录日期的疑点统计）。截至基准日，当前席位在所选范围内共有有效疑点 {{ scopedStats.total }} 条，其中红色 {{ scopedStats.high }} 条、橙色 {{ scopedStats.mid }} 条，涉及资金 {{ scopedStats.amount }} 万元。</p>
            <p>重点属地：{{ scopedStats.ranking }}。{{ briefingMeta.focus }}</p>
          </section>
          <section>
            <h3 class="serif">二、全县核查及督办情况（演示台账）</h3>
            <p>本期新增核查 {{ periodStats.newTasks }} 项，办结 {{ periodStats.closed }} 项<span v-if="canSee('clues')">，受理信访 {{ periodStats.intake }} 件</span>。截至基准日，核查任务超期 {{ system.overdue.length }} 项<span v-if="canSee('clues')">，信访超期 {{ overdueClues.length }} 件</span><span v-if="canSee('opinion')">，涉纪舆情待研判 {{ opinionPendingCount }} 项，已分流 {{ opinionDisposedCount }} 项</span>，核查办结率 {{ closureRate }}%。</p>
          </section>
          <section>
            <h3 class="serif">三、监督执纪“四种形态”处置结构三、监督执纪“四种形态”处置结构（年度样例）</h3>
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
              <li>持续擦亮“清风夏津”廉洁文化品牌，推动以案促改、以案促治长效机制落地。</li>
            </ol>
          </section>
        </div>
        <label v-if="manualCopy" class="manual-copy">浏览器不支持自动复制，请按 Ctrl+C 或长按复制全文。
          <textarea readonly id="manual-report" rows="3" :value="manualCopy" @focus="($event.target as HTMLTextAreaElement).select()" />
        </label>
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
  --accent-kpi:#087c82;--wash:#32b6b3;
  padding:7px 11px;border-radius:7px;text-align:left;cursor:pointer;min-width:0;
  background:linear-gradient(113deg,color-mix(in srgb,var(--wash) 17%,var(--surface)),color-mix(in srgb,var(--wash) 5%,var(--surface)) 72%,color-mix(in srgb,var(--wash) 11%,var(--surface)));
  border:1px solid color-mix(in srgb,var(--wash) 24%,var(--border-soft));border-top:2px solid var(--accent-kpi);
  box-shadow:inset 0 1px #ffffff85,0 2px 7px #1432340c;
  display:flex;flex-direction:column;justify-content:space-between;gap:3px;
  transition:border-color .18s,box-shadow .18s;
}
.bmk-card.tone-red{--accent-kpi:#bb2835;--wash:#f3747c}
.bmk-card.tone-warn{--accent-kpi:#ae510c;--wash:#ffab49}
.bmk-card.tone-gold{--accent-kpi:#946413;--wash:#eebb4d}
.bmk-card.tone-blue{--accent-kpi:#315da3;--wash:#679de9}
.bmk-card.tone-ok{--accent-kpi:#11734e;--wash:#45c890}
.bmk-card:is(:hover,:focus-visible){border-color:var(--accent-kpi);box-shadow:0 3px 12px color-mix(in srgb,var(--wash) 24%,transparent)}
.bmk-lbl{font-size:11.5px;font-weight:700;color:var(--ink-2);white-space:nowrap}
.bmk-val-row{display:flex;align-items:baseline;justify-content:space-between;gap:6px;min-width:0}
.bmk-card strong{font-size:20px;line-height:1.1;color:var(--ink);letter-spacing:-.02em;white-space:nowrap;flex:none}
.bmk-card strong{color:color-mix(in srgb,var(--accent-kpi) 88%,var(--ink))}
.bmk-card .bmk-lbl{color:color-mix(in srgb,var(--accent-kpi) 40%,var(--ink))}
.bmk-card .bmk-sub{color:var(--ink-2)}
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
.town-ribbon{
  display:flex;align-items:stretch;flex:none;overflow-x:auto;scrollbar-width:thin;
  padding:5px 10px;gap:3px;background:var(--surface);border-top:1px solid var(--border-soft);
  container-type:inline-size;
}
.town-ribbon button{
  --town-tint:#ccece4;--town-ink:#12665b;
  flex:1 0 52px;white-space:nowrap;height:30px;border-radius:5px;
  color:var(--town-ink);font-size:12px;font-weight:600;
  background:linear-gradient(120deg,color-mix(in srgb,var(--town-tint) 52%,white),var(--town-tint));
  border:1px solid color-mix(in srgb,var(--town-ink) 14%,var(--town-tint));
  transition:border-color .16s,box-shadow .16s;
}
.town-ribbon button[data-kind="总览"]{--town-tint:#c2dada;--town-ink:#104a49;font-weight:700}
.town-ribbon button[data-kind="街道"]{--town-tint:#d4e7fa;--town-ink:#285988}
.town-ribbon button[data-kind="开发区"]{--town-tint:#f8e5bd;--town-ink:#865918}
.town-ribbon button[data-kind="乡"]{--town-tint:#e0edce;--town-ink:#48682a}
.town-ribbon button:is(:hover,:focus-visible){border-color:var(--town-ink);box-shadow:inset 0 -2px var(--town-ink)}
.town-ribbon button[aria-pressed=true]{background:linear-gradient(110deg,#08796d,#11544f);color:white;border-color:#11544f;box-shadow:none}
.town-ribbon b{display:none}
@container (max-width:1540px){
  .town-ribbon span{display:none}
  .town-ribbon b{display:inline;font-weight:600}
}
.bm-stage{
  flex:1;min-height:0;position:relative;overflow:hidden;
  --ck-map-left:16px;--ck-map-right:16px;--ck-map-top:52px;--ck-attribution-bottom:20px;
}
.bm-stage.left-open{--ck-map-left:274px}
.bm-stage.drawer-open{--ck-map-right:340px}
.bm-stage :deep(.amap-logo),
.bm-stage :deep(.amap-copyright){display:none!important}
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
.county-footer,.county-heading,.county-open,.county-summary,.county-extra,.county-extra span{
  display:flex;align-items:center;white-space:nowrap;
}
.county-footer{
  flex:none;height:38px;padding:0 16px;gap:clamp(18px,2vw,36px);
  background:var(--surface);border-top:1px solid var(--border);
  color:var(--ink-2);font-size:13px;font-variant-numeric:tabular-nums;
}
.county-heading,.county-open{gap:7px;color:var(--chrome);font-size:13px}
.county-footer b{font-size:14px;font-weight:600;color:var(--chrome)}
.county-summary{gap:14px}
.county-summary+.county-summary::before{content:'';width:3px;height:3px;border-radius:50%;background:var(--ink-3);margin-right:10px}
.county-extra{margin-left:auto;gap:24px}
.county-extra span{gap:5px}
.county-extra svg{color:var(--ink-3);margin-right:2px}
.county-close{display:grid;place-items:center;width:26px;height:26px;border-radius:4px;color:var(--ink-2)}
.county-close:hover{background:var(--surface-2);color:var(--chrome)}
@media(max-width:1150px){
  .county-footer{gap:12px;font-size:12px;padding:0 10px}
  .county-summary,.county-extra{gap:10px}
  .county-summary+.county-summary::before,.county-extra svg{display:none}
}
@media(max-width:920px){
  .county-footer{height:auto;min-height:38px;flex-wrap:wrap;gap:5px 14px;padding:5px 12px}
  .county-extra{margin-left:0}
  .county-close{margin-left:auto}
}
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
.manual-copy{display:block;padding:8px 22px;font-size:13px;color:var(--ink);overflow:auto}
.manual-copy textarea{display:block;width:100%;border:1px solid var(--border);padding:7px;background:var(--surface);color:inherit}
.tour-btn[aria-pressed=true]{background:var(--chrome);color:#fff}
@media print{.manual-copy{display:none}}
.slide-btn[aria-pressed=true]{background:#fff;color:var(--chrome)}
@media(max-width:720px){.cmd-system .tb-actions .slide-btn{font-size:11px;padding:0 4px}}
@media(min-width:1051px) and (max-width:1290px){.tb-brand small,.tb-chop{display:none}}
.bm-left-bar .bm-left-toggle{flex:none;white-space:nowrap}
/* 地图工具与范围选择预留独立位置，抽屉展开时按可用宽度换行。 */
.bm-stage{container-type:inline-size}
.bm-stage .bm-left-bar{width:min(318px,calc(100cqw - 28px))}
.bm-stage :deep(.amap-scope-switch){left:346px;top:51px}
@container (max-width:880px){
  .bm-stage.drawer-open :deep(.amap-scope-switch){left:16px;top:52px}
  .bm-stage.drawer-open:has(.amap-scope-switch) .bm-left-dock{top:90px}
}
@container (max-width:550px){
  .bm-stage :deep(.amap-scope-switch){left:10px;top:52px}
  .bm-stage:has(.amap-scope-switch) .bm-left-dock{top:90px}
  .bm-stage .bm-left-bar{flex-wrap:nowrap;max-width:calc(100cqw - 20px)}
  .bm-left-bar .bm-left-toggle{padding:0 6px}
}
.report-filters{display:flex;justify-content:center;gap:8px;margin:0 0 9px}
.report-filters select{font:inherit;font-size:12px;color:#603829;border:1px solid #d3c1b9;border-radius:4px;padding:4px;background:white}
@media print{.report-filters{display:none}}
.split-2.single-track{grid-template-columns:minmax(0,1fr)}
</style>

<style scoped>
.county-deadline{display:grid;grid-template-columns:64px 1fr 40px;align-items:center;gap:10px;font-size:12px;padding:10px 2px}
.county-deadline div{background:#899b991f;border-radius:4px;overflow:hidden}
.county-deadline i{display:block;height:6px;border-radius:4px}
.county-deadline b{text-align:right}
</style>

<style scoped>
.county-glass{max-height:clamp(215px,calc(100dvh - 287px),520px);overflow-y:auto;scrollbar-width:thin;color:var(--chrome)}
.county-glass>* , .bd-overview>*{flex-shrink:0}
.trend-head{border-top:1px solid var(--border-soft);padding-top:10px}
.county-plot{display:flex;position:relative;height:65px;margin:0 -3px}
.county-plot svg{position:absolute;inset:0;width:100%;pointer-events:none}
.county-plot button{flex:1;font-size:9px;cursor:pointer;padding:46px 0 0;color:var(--ink-3)}
.county-plot button[aria-pressed=true]{background:#a7885114;color:var(--crimson);font-weight:bold}
.week-read,.county-work{display:grid;grid-template-columns:1fr 1fr;gap:5px}
.week-read span,.county-work button,.rectify-strip{padding:6px 8px;background:var(--surface-2);font-size:11px;border-radius:4px;color:var(--chrome)}
.week-read b,.county-work b{font-size:15px;margin-left:4px}
.week-read span:first-child b,.county-work .urgent{color:var(--crimson)}
.week-read small{display:block;margin-top:3px;color:var(--ink-3);font-size:10px}
.county-work button,.rectify-strip{display:flex;align-items:center;justify-content:space-between;cursor:pointer;border:1px solid var(--border-soft)}
.county-work button:hover,.rectify-strip:hover{border-color:var(--gold)}
.county-work span{margin-right:auto}
.county-deadline.band{padding:6px 2px}
.bd-overview .county-deadline{padding:3px 2px}
.bd-overview{scrollbar-width:thin;gap:8px}
.bd-overview .bdo-trow{height:24px}
.bd-overview .bdo-trow span{white-space:nowrap}

.county-alerts button{display:grid;grid-template-columns:1fr auto;gap:4px;text-align:left;background:var(--surface-2);color:var(--chrome);cursor:pointer;padding:7px 9px;border-radius:4px;font-size:12px}
.county-alerts button:hover,.county-alerts b{color:var(--crimson)}
.county-alerts strong{grid-column:1/-1;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
.county-alerts small{font-size:11px}
@media(max-height:850px){
 .bd-overview{padding:9px;gap:6px}
 .bd-overview .bdo-sec{gap:4px}
 .bd-overview .bdo-trow{height:22px}
 .bd-overview .bdo-gauge{padding:5px 8px}
 .county-work button{padding:4px 6px}
 .bd-overview .county-deadline{padding:1px 2px}
 .county-glass{gap:7px}
}
</style>
