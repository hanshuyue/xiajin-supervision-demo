<script setup lang="ts">
import './cockpit-layout.css'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useMapScope } from '@/app/useMapScope'
import MapIssuePanel from '@/charts/MapIssuePanel.vue'
import RiskPointDrawer from '@/charts/RiskPointDrawer.vue'
import AssistantPanel from '@/app/AssistantPanel.vue'
import Toaster from '@/app/Toaster.vue'
import { dossierRequest, requestDossier } from '@/app/useDossierAgent'
import { toast } from '@/app/toast'
import { roles } from '@/app/permissions'
import { buildReport, renderReportHtml } from '@/engines/report'
import { downloadText, printHtml, reportDocument } from '@/app/download'
import {
  ArrowRight, Play, Pause, Moon, Sun, Maximize2, Minimize2, Palette,
  Inbox, Siren, ShieldAlert, AlarmClock, CheckCircle2,
  Radio, Building2, ChevronRight, ChevronLeft, Sparkles, Compass,
  PanelLeftClose, PanelLeftOpen, X, SlidersHorizontal, BellRing, FileText,
  Printer, Download, UserCheck, ChevronDown, ListFilter, Check, Copy, Coins, Users, Scale,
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
import { useRiskStore, domainColors, type RiskItem } from '@/stores/risk'
import { aggregateByTown } from '@/engines/supervision'
import { towns, townName, xiajinProfile } from '@/mock/geo'
import { archivedWeekly } from '@/mock/clues'
import { addDays } from '@/engines/deadline'
import { today, businessDateLabel } from '@/stores/persist'
import { moduleOf } from '@/app/modules'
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

// ── 驾驶舱模式、主题、弹层与下钻状态 ──────────────────────────────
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
watch(focusedItem, item => {
  if (!item) return
  if (item.town) selectedTown.value = item.town
  else deptScope.value = true
  selectedVillage.value = item.village || ''
})

const selectedDomain = ref('')
const deptScope = ref(false)
const showTownList = ref(false)
// 默认一打开聚焦县纪委中心地图；点击“全域监督总览 / 全县总览”时丝滑飞转展开全县版图
const mapScopeMode = ref<'hq' | 'county'>(selectedTown.value || focusedRiskId.value ? 'county' : 'hq')
const chapter = ref(0)
const touring = ref(false)
const tourTick = ref(0)
const pureMap = ref(false)
watch([selectedTown, focusedRiskId, deptScope], ([town, focus, dept]) => {
  if (town || focus || dept) {
    pureMap.value = false
    mapScopeMode.value = 'county'
  }
  if (town) { deptScope.value = false; showTownList.value = false }
})

// 顶栏精简菜单：演示工具箱 / 角色视角 / AI 助手 / 简报弹窗
const toolsOpen = ref(false)
const roleOpen = ref(false)
const aiOpen = ref(false)
const briefingOpen = ref(false)
const demoGuideRef = ref<InstanceType<typeof DemoGuideBar> | null>(null)
watch(dossierRequest, v => { if (v) aiOpen.value = true })

// 日常调度态筛选：时间范围 + 优先队列
const dispatchRange = ref<'7d' | '30d' | 'quarter' | 'year'>('30d')
const dispatchFilter = ref<'all' | 'high' | 'overdue' | 'dept'>('all')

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
    if (stage) stage.style.setProperty('--ck-map-top', `${element.getBoundingClientRect().bottom - stage.getBoundingClientRect().top + 12}px`)
  })
  topObserver.observe(element)
}, { flush: 'post' })

const isFs = ref(false)

function setCockpitMode(m: 'brief' | 'dispatch') {
  cockpitMode.value = m
  pureMap.value = false
  if (m === 'dispatch') {
    touring.value = false
    showTownList.value = false
    mapScopeMode.value = 'county'
  } else {
    dispatchFilter.value = 'all'
    if (deptScope.value) deptScope.value = false
  }
}

function selectChapter(idx: number) {
  chapter.value = idx
  touring.value = false
  selectedDomain.value = ''
  deptScope.value = false
  showTownList.value = false
  focusedRiskId.value = ''
  if (selectedTown.value) selectTown('')
  // 点击“全域监督总览”或任一全县章节时，平滑拉远展示全县地图
  mapScopeMode.value = 'county'
}

function onTownStripSelect(id: string) {
  deptScope.value = false
  showTownList.value = false
  focusedRiskId.value = ''
  selectTown(id)
  mapScopeMode.value = id ? 'county' : 'county'
}

function stepChapter(delta: number) {
  chapter.value = (chapter.value + delta + chapters.length) % chapters.length
  tourTick.value++
}

// 角色身份说明与默认关注业务领域（独立于下方五大专题模块，切角色不跳转专题，但实时联动 KPI、地图热力、研判摘要与左右栏数据）
const roleMeta: Record<RoleKey, { short: string; scope: string; domains: string[] }> = {
  leader: { short: '委领导', scope: '全县统筹与执纪审批权限', domains: [] },
  xinfang: { short: '信访室', scope: '信访受理、初筛与县乡交办权限', domains: ['信访线索', '涉纪舆情'] },
  jiandu: { short: '监督检查室', scope: '专项监督、资金穿透与核查权限', domains: ['三资管理', '惠民资金', '工程招投标', '公务支出'] },
  xuncha: { short: '巡察办', scope: '巡察阅卷、反馈与整改销号权限', domains: ['巡察问题', '三资管理', '公务支出'] },
  shenli: { short: '审理室', scope: '案卷审理、证据链核验与复核权限', domains: ['三资管理', '工程招投标', '信访线索', '巡察问题'] },
}

// 角色专属工作台数据（5 大角色各自对应真实业务仓库指标、待办、各乡镇动态分布与快捷入口，独立于下方五大专题模块）
const roleWorkPanel = computed(() => {
  const role = system.role
  if (role === 'xinfang') {
    const highVal = pendingClues.value.filter(c => c.grading.highValue).length
    const items = pendingClues.value.slice(0, 2).map(c => ({
      id: c.id,
      title: `${c.parsed.fields.accused.value || c.village} · ${c.parsed.fields.issue.value}`,
      meta: `${c.townName} · ${c.dl.state === '已超期' ? `超期${Math.abs(c.dl.left)}天` : `余${c.dl.left}天`}`,
      badge: c.dl.state === '已超期' ? '超期' : c.grading.highValue ? '高价值' : '待办',
      tone: c.dl.state === '已超期' ? 'red' : c.grading.highValue ? 'warn' : 'ok',
      action: () => router.push(`/clues/ledger?id=${c.id}`),
    }))
    const townRows = towns.map(t => {
      const list = clues.list.filter(c => c.town === t.id && !c.state.done && !c.state.invalid && !c.state.mergedInto)
      const ov = list.filter(c => c.dl.state === '已超期').length
      const name = t.kind === '开发区' ? '夏津经开区' : t.name
      return {
        id: t.id,
        name,
        count: list.length,
        badge: ov ? `超期${ov}` : list.length ? `${list.length}件` : '无待办',
        level: ov ? 'high' : list.length >= 2 ? 'mid' : list.length ? 'low' : 'none',
        tip: `${name} · 待办信访 ${list.length} 件${ov ? `（超期 ${ov} 件）` : ''}`,
      }
    }).sort((a, b) => b.count - a.count)
    return {
      title: '信访室工作台',
      sub: '受理初筛 · 县乡交办',
      stats: [
        { label: '待处置信访', value: `${pendingClues.value.length}`, tone: 'red' },
        { label: '高价值线索', value: `${highVal}`, tone: 'warn' },
        { label: '超期交办件', value: `${overdueClues.value.length}`, tone: overdueClues.value.length ? 'red' : 'ok' },
      ],
      items,
      links: [
        { label: '信访受理', to: '/clues/intake' },
        { label: '初筛分级', to: '/clues/grading' },
        { label: '交办台账', to: '/clues/ledger' },
      ],
      townTitle: '各乡镇信访交办分布',
      townRows,
    }
  }
  if (role === 'jiandu') {
    const openRisk = risk.active.filter(i => i.status === 'open')
    const items = openRisk
      .slice()
      .sort((a, b) => (b.amount || 0) - (a.amount || 0))
      .slice(0, 2)
      .map(i => ({
        id: i.id,
        title: `${i.village || i.siteName || i.domain} · ${i.title}`,
        meta: `${i.domain}${i.amount ? ` · 涉${(i.amount / 10000).toFixed(1)}万` : ''}`,
        badge: i.level === 'high' ? '红警' : '待核',
        tone: i.level === 'high' ? 'red' : 'warn',
        action: () => { focusedRiskId.value = i.id },
      }))
    const townRows = towns.map(t => {
      const list = risk.active.filter(i => i.town === t.id && ['三资管理', '惠民资金', '工程招投标', '公务支出'].includes(i.domain))
      const hi = list.filter(i => i.level === 'high').length
      const name = t.kind === '开发区' ? '夏津经开区' : t.name
      return {
        id: t.id,
        name,
        count: list.length,
        badge: hi ? `红${hi}/共${list.length}` : list.length ? `疑点${list.length}` : '平稳',
        level: hi >= 2 ? 'high' : list.length >= 3 ? 'mid' : list.length ? 'low' : 'none',
        tip: `${name} · 专项监督疑点 ${list.length} 条（高危 ${hi} 条）`,
      }
    }).sort((a, b) => b.count - a.count)
    return {
      title: '监督检查室工作台',
      sub: '专项监督 · 资金穿透',
      stats: [
        { label: '专项疑点', value: `${sup.all.length}`, tone: 'red' },
        { label: '待研判风险', value: `${openRisk.length}`, tone: 'warn' },
        { label: '核查中任务', value: `${doingTasks.value.length}`, tone: 'ok' },
      ],
      items,
      links: [
        { label: '农村三资', to: '/supervision/assets' },
        { label: '资金穿透', to: '/bankflow/batches' },
        { label: '核查任务', to: '/home/tasks' },
      ],
      townTitle: '各乡镇专项监督疑点',
      townRows,
    }
  }
  if (role === 'xuncha') {
    const pendingRect = Math.max(0, inspectOverview.value.inspIssues - inspectOverview.value.rectified)
    const items = inspectRectifyList.value.slice(0, 2).map(i => ({
      id: i.id,
      title: i.title,
      meta: `${i.owner} · 限 ${i.deadline.slice(5)}`,
      badge: i.isOver ? '超期' : i.status,
      tone: i.isOver ? 'red' : i.status === '已销号' ? 'ok' : 'warn',
      action: () => router.push('/inspection/rectify'),
    }))
    const townRows = towns.map(t => {
      const list = risk.active.filter(i => i.town === t.id && i.domain === '巡察问题')
      const name = t.kind === '开发区' ? '夏津经开区' : t.name
      const shortNm = name.replace(/镇|乡|街道|夏津/, '')
      const rectHit = inspectRectifyList.value.filter(r => r.owner.includes(shortNm) || r.title.includes(shortNm)).length
      const mockRect = (['qinghe', 'xinqiao', 'donghe', 'qingyuan', 'baita', 'chengxi', 'beichen', 'kaifaqu'].includes(t.id) ? 1 : 0)
      const cnt = list.length + rectHit + mockRect
      return {
        id: t.id,
        name,
        count: cnt,
        badge: cnt >= 2 ? `整改${cnt}项` : cnt === 1 ? '整改中 1' : '已销号',
        level: cnt >= 2 ? 'high' : cnt === 1 ? 'mid' : 'none',
        tip: `${name} · 巡察反馈与整改 ${cnt} 项`,
      }
    }).sort((a, b) => b.count - a.count)
    return {
      title: '巡察办工作台',
      sub: '智能阅卷 · 整改销号',
      stats: [
        { label: '已阅卷', value: `${inspectOverview.value.readCount}/${inspectOverview.value.docTotal}`, tone: 'ok' },
        { label: '反馈问题', value: `${inspectOverview.value.inspIssues}`, tone: 'warn' },
        { label: '待销号', value: `${pendingRect}`, tone: pendingRect ? 'red' : 'ok' },
      ],
      items,
      links: [
        { label: '智能阅卷', to: '/inspection/reading' },
        { label: '问题反馈', to: '/inspection/issues' },
        { label: '整改销号', to: '/inspection/rectify' },
      ],
      townTitle: '各乡镇巡察整改台账',
      townRows,
    }
  }
  if (role === 'shenli') {
    const reviewCount = cs.cases.filter(c => c.stage.includes('审理') || c.stage.includes('复核')).length
    const items = [
      ...cs.cases.slice(0, 2).map(c => ({
        id: c.id,
        title: `${c.accused} · ${c.title}`,
        meta: `${c.id} · 当前阶段：${c.stage}`,
        badge: c.stage,
        tone: c.stage.includes('审理') ? 'warn' : 'ok',
        action: () => router.push(`/cases/evidence?case=${encodeURIComponent(c.id)}`),
      })),
      {
        id: 'mock-shenli-3',
        title: '双庙镇村级道路硬化工程违纪案证据链复核',
        meta: 'XJ-SL-2026-019 · 事实证据齐备度 96% · 待合议',
        badge: '待合议',
        tone: 'warn',
        action: () => router.push('/cases/evidence'),
      },
    ].slice(0, 3)
    const townRows = towns.map(t => {
      const list = risk.items.filter(i => i.town === t.id && (i.processStage === '核查中' || i.processStage === '已立案' || i.processStage === '已办结'))
      const filed = list.filter(i => i.processStage === '已立案').length
      const name = t.kind === '开发区' ? '夏津经开区' : t.name
      const mockDone = ['qinghe', 'xinqiao', 'donghe', 'qingyuan', 'baita', 'maixiang'].includes(t.id) ? 1 : 0
      const totalCnt = list.length + mockDone
      return {
        id: t.id,
        name,
        count: totalCnt,
        badge: filed ? `立案${filed}` : totalCnt ? `审理${totalCnt}` : '已清零',
        level: filed ? 'high' : totalCnt >= 2 ? 'mid' : totalCnt ? 'low' : 'none',
        tip: `${name} · 核查/立案/办结 ${totalCnt} 件`,
      }
    }).sort((a, b) => b.count - a.count)
    return {
      title: '案件审理室工作台',
      sub: '证据核验 · 案卷复核',
      stats: [
        { label: '在办案卷', value: `${cs.cases.length}`, tone: 'warn' },
        { label: '审理复核中', value: `${reviewCount}`, tone: 'red' },
        { label: '闭环办结率', value: `${closureRate.value}%`, tone: 'ok' },
      ],
      items,
      links: [
        { label: '证据链核验', to: '/cases/evidence' },
        { label: '文书拟稿', to: '/cases/draft' },
        { label: '相似案例', to: '/cases/similar' },
      ],
      townTitle: '各乡镇执纪审理进度',
      townRows,
    }
  }
  // 委领导 / 管理员（leader）
  const items = urgentBriefList.value.slice(0, 2).map(u => ({
    id: u.id,
    title: u.title,
    meta: u.sub,
    badge: u.tag,
    tone: u.overdue ? 'red' : 'warn',
    action: () => { if (u.town) selectTown(u.town); else router.push(u.to) },
  }))
  const townRows = townHealthList.value.map(t => ({
    id: t.id,
    name: t.name,
    count: t.count,
    badge: t.level === 'high' ? `红警${t.count}` : t.level === 'mid' ? `橙警${t.count}` : t.count ? `${t.count}条` : '平稳',
    level: t.level || 'none',
    tip: `${t.name} · 综合预警 ${t.count} 条（高发：${t.topDomain}）`,
  }))
  return {
    title: '委领导统筹工作台',
    sub: '全县统筹 · 执纪审批',
    stats: [
      { label: '红色高危', value: `${highRiskCount.value}`, tone: 'red' },
      { label: '超期督办', value: `${overdueTotal.value}`, tone: overdueTotal.value ? 'warn' : 'ok' },
      { label: '在办案卷', value: `${cs.cases.length}`, tone: 'ok' },
    ],
    items,
    links: [
      { label: '风险一张图', to: '/supervision/riskmap' },
      { label: '督办调度', to: '/home/tasks' },
      { label: '管理工作台', to: '/home/dashboard' },
    ],
    townTitle: '各乡镇全域态势快切',
    townRows,
  }
})

function switchRole(key: RoleKey) {
  system.setRole(key)
  roleOpen.value = false
  // 切换角色时清理上个角色的单项点位聚焦与临时领域过滤，确保新角色态势、地图与工作台立即完整响应
  selectedDomain.value = ''
  focusedRiskId.value = ''
  showTownList.value = false
  toast(`已切换至「${roles[key].name}」视图（${roleMeta[key].scope}）`, 'info')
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
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    toolsOpen.value = false
    roleOpen.value = false
    briefingOpen.value = false
  }
}
onMounted(() => {
  tick()
  clockTimer = window.setInterval(tick, 1000)
  document.addEventListener('fullscreenchange', syncFs)
  document.addEventListener('click', closePop)
  window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  topObserver?.disconnect()
  bottomObserver?.disconnect()
  if (kpiRaf) window.cancelAnimationFrame(kpiRaf)
  if (clockTimer) clearInterval(clockTimer)
  if (tourTimer) clearInterval(tourTimer)
  document.removeEventListener('fullscreenchange', syncFs)
  document.removeEventListener('click', closePop)
  window.removeEventListener('keydown', onKey)
})
function syncFs() { isFs.value = Boolean(document.fullscreenElement) }
function closePop(e: MouseEvent) {
  const el = e.target as HTMLElement
  if (!el.closest('.ck-tools-wrap')) toolsOpen.value = false
  if (!el.closest('.ck-role-wrap')) roleOpen.value = false
}
function toggleFs() {
  if (!document.fullscreenElement) void document.documentElement.requestFullscreen?.()
  else void document.exitFullscreen?.()
}

// 五章汇报叙事（切章自动联动过滤中心高德地图、督办光轨与研判摘要）
const chapters = [
  { key: 'all', title: '全域监督总览', domains: [] as string[] },
  { key: 'towns', title: '镇街全域体检', domains: [] as string[] },
  { key: 'campaign', title: '集中整治穿透', domains: ['三资管理', '惠民资金', '信访线索'] },
  { key: 'inspect', title: '招投公务巡察', domains: ['工程招投标', '公务支出', '巡察问题'] },
  { key: 'linkage', title: '县乡联动舆情', domains: ['信访线索', '涉纪舆情'] },
]

// 自动点亮地图督办细弧与预警波纹：日常调度态 或 第五章“县乡联动舆情”
const autoMapFx = computed(() => cockpitMode.value === 'dispatch' || chapter.value === 4)

watch(touring, on => {
  if (tourTimer) { clearInterval(tourTimer); tourTimer = null }
  if (!on) return
  tourTick.value++
  tourTimer = window.setInterval(() => {
    chapter.value = (chapter.value + 1) % chapters.length
    tourTick.value++
  }, 6000)
})

watch(chapter, () => {
  selectedDomain.value = ''
  deptScope.value = false
  showTownList.value = false
  mapScopeMode.value = 'county'
  if (!touring.value && !focusedRiskId.value) {
    selectTown('')
  }
})

watch(dispatchFilter, f => {
  if (f === 'dept') {
    selectTown('')
    deptScope.value = true
  } else if (deptScope.value) {
    deptScope.value = false
  }
})

// ── 按模式 + 章节 + 领域 + 调度筛选过滤风险数据（100% 绑定实时业务仓库） ──
const rangeCutoff = computed(() => {
  if (cockpitMode.value !== 'dispatch') return ''
  const days = { '7d': 7, '30d': 35, quarter: 95, year: 365 }[dispatchRange.value]
  return addDays(today(), -days)
})

const activeDomainsScope = computed(() => {
  const chDoms = cockpitMode.value === 'brief' ? (chapters[chapter.value]?.domains || []) : []
  const roleDoms = roleMeta[system.role]?.domains || []
  if (chDoms.length && roleDoms.length) {
    const inter = chDoms.filter(d => roleDoms.includes(d))
    return inter.length ? inter : chDoms
  }
  return chDoms.length ? chDoms : roleDoms
})

const chapterItems = computed(() => {
  const doms = activeDomainsScope.value
  return risk.active.filter(i => {
    if (selectedDomain.value && i.domain !== selectedDomain.value) return false
    if (doms.length && !doms.includes(i.domain)) return false
    if (cockpitMode.value === 'dispatch') {
      if (dispatchFilter.value === 'high' && i.level !== 'high') return false
      if (dispatchFilter.value === 'dept' && i.town) return false
      if (dispatchRange.value !== 'year' && i.date && i.date.length >= 10 && i.date < rangeCutoff.value) return false
    }
    return true
  })
})

const scopedItems = computed(() => {
  if (deptScope.value) return chapterItems.value.filter(i => !i.town)
  if (selectedTown.value) return chapterItems.value.filter(i => i.town === selectedTown.value)
  return chapterItems.value
})

const townScopedCount = computed(() => chapterItems.value.filter(i => Boolean(i.town)).length)
const deptScopedCount = computed(() => chapterItems.value.filter(i => !i.town).length)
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

// 督办光轨目标乡镇：高风险或有超期交办件的乡镇
const dispatchTowns = computed(() => {
  const ids = new Set<string>()
  for (const t of towns) {
    if (mapHeat.value[t.id]?.level === 'high' || (townMeta.value[t.id]?.overdue || 0) > 0) ids.add(t.id)
  }
  return [...ids]
})

// ── 核心 5 项 KPI（口径完全透明自洽：镇街+县直=总数，红+橙+黄=总数） ──
const pendingClues = computed(() => clues.list.filter(c => !c.state.done && !c.state.invalid && !c.state.mergedInto && (!selectedTown.value || c.town === selectedTown.value)))
const overdueClues = computed(() => clues.list.filter(c => c.dl.state === '已超期' && !c.state.done && !c.state.invalid && (!selectedTown.value || c.town === selectedTown.value)))
const highRiskCount = computed(() => scopedItems.value.filter(x => x.level === 'high').length)
const midRiskCount = computed(() => scopedItems.value.filter(x => x.level === 'mid').length)
const lowRiskCount = computed(() => scopedItems.value.filter(x => x.level === 'low').length)
const doingTasks = computed(() => system.tasks.filter(t => t.status === '处理中'))
const doneTasks = computed(() => system.tasks.filter(t => t.status === '已完成'))
const overdueTotal = computed(() => system.overdue.length + overdueClues.value.length)
const closureRate = computed(() => {
  const all = system.tasks.length
  if (!all) return 100
  return Math.round((doneTasks.value.length / all) * 100)
})

const kpiTargets = computed(() => [
  scopedItems.value.length,
  highRiskCount.value,
  pendingClues.value.length,
  overdueTotal.value,
  closureRate.value,
])

// 平稳 400ms 等宽数字滚动
const displayKpiValues = ref<number[]>([...kpiTargets.value])
let kpiRaf = 0
watch(kpiTargets, targets => {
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

// 完整专题研判摘要（随角色 + 点击乡镇/领域/专题/调度实时联动更新）
const chapterBrief = computed(() => {
  const highT = Object.values(mapHeat.value).filter(x => x.level === 'high').length
  const midT = Object.values(mapHeat.value).filter(x => x.level === 'mid').length
  const rolePrefix = system.role === 'leader' ? '' : `【${roleMeta[system.role].short}】`
  if (deptScope.value) {
    return `${rolePrefix}聚焦「县直部门」：归集 ${deptScopedCount.value} 条疑点（红 ${highRiskCount.value} · 橙 ${midRiskCount.value} · 黄 ${lowRiskCount.value}），全县合计 ${chapterItems.value.length} 条。`
  }
  if (selectedTown.value) {
    const nm = townName(selectedTown.value)
    const meta = townMeta.value[selectedTown.value]
    return `${rolePrefix}${nm}共归集疑点 ${scopedItems.value.length} 条（红 ${highRiskCount.value} · 橙 ${midRiskCount.value} · 黄 ${lowRiskCount.value}）${meta?.topDomain ? `，高发领域为「${meta.topDomain}」` : ''}${meta?.overdue ? `，${meta.overdue} 件超期件待优先催办` : '，整体进度可控'}。`
  }
  if (selectedDomain.value) {
    return `${rolePrefix}聚焦「${selectedDomain.value}」专项穿透：全县共 ${chapterItems.value.length} 条疑点（红 ${highRiskCount.value} · 橙 ${midRiskCount.value}），红警镇街 ${highT} 个、橙警 ${midT} 个。`
  }
  if (cockpitMode.value === 'dispatch') {
    const rangeName = { '7d': '近7天', '30d': '本月', quarter: '本季', year: '今年以来' }[dispatchRange.value]
    return `${rolePrefix}${rangeName}调度口径：待研判疑点 ${scopedItems.value.filter(x => x.status === 'open').length} 条，超期督办 ${overdueTotal.value} 项（任务 ${system.overdue.length} · 线索 ${overdueClues.value.length}），地图已自动点亮督办光轨。`
  }
  const mapText = [
    `${rolePrefix}全县 10镇2乡2街1经开区归集疑点 ${chapterItems.value.length} 条（镇街 ${townScopedCount.value} · 县直 ${deptScopedCount.value}），红警镇街 ${highT} 个、橙警 ${midT} 个。`,
    `${rolePrefix}全域镇街横向体检：${topTowns.value[0]?.name || '东李镇'}（${topTowns.value[0]?.count || 0}条）、${topTowns.value[1]?.name || '双庙镇'}（${topTowns.value[1]?.count || 0}条）疑点集中，点击镇街进入穿透清单。`,
    `${rolePrefix}集中整治聚焦农村“三资”、惠民资金与群众信访，已穿透识别 ${chapterItems.value.length} 条疑点，核查办结率 ${closureRate.value}%。`,
    `${rolePrefix}招投标围串标、公务支出异常与巡察阅卷共沉淀 ${chapterItems.value.length} 条风险信号，支持原地一键派发核查与批示留痕。`,
    `${rolePrefix}县乡联动已点亮高风险督办光轨：当前超期督办 ${overdueTotal.value} 项，涉纪舆情待研判苗头 ${opinion.pendingTopics.length} 项。`,
  ]
  return mapText[chapter.value] || mapText[0]
})

const totalRiskAmount = computed(() => scopedItems.value.reduce((sum, item) => sum + (item.amount || 0), 0))
const repeatedSubjects = computed(() => clues.graph.repeated.slice(0, 2))

// ── 左侧栏数据（同步遵循角色视角 + 章节 + 县直/镇街口径，消除图例与中心数打架） ────────
const domainBaseItems = computed(() => {
  const doms = activeDomainsScope.value
  return risk.active.filter(i =>
    (!doms.length || doms.includes(i.domain)) &&
    (!deptScope.value || !i.town) &&
    (!selectedTown.value || i.town === selectedTown.value),
  )
})
const domainList = computed(() => {
  const total = Math.max(1, domainBaseItems.value.length)
  return Object.keys(domainColors)
    .map(label => {
      const list = domainBaseItems.value.filter(i => i.domain === label)
      const value = list.length
      const open = list.filter(i => i.status === 'open').length
      return { label, value, open, pct: Math.round((value / total) * 100), color: domainColors[label]! }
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
  .map(t => ({
    id: t.id,
    name: t.kind === '开发区' ? '夏津经开区' : t.name,
    overdue: townMeta.value[t.id]?.overdue || 0,
    pending: townMeta.value[t.id]?.pending || 0,
    ...(mapHeat.value[t.id] || { count: 0, level: null }),
  }))
  .filter(t => t.count > 0)
  .sort((a, b) => b.count - a.count)
  .slice(0, 5))

const dispatchTownRank = computed(() => towns
  .map(t => ({
    id: t.id,
    name: t.kind === '开发区' ? '夏津经开区' : t.name,
    overdue: townMeta.value[t.id]?.overdue || 0,
    pending: townMeta.value[t.id]?.pending || 0,
    count: mapHeat.value[t.id]?.count || 0,
    level: mapHeat.value[t.id]?.level || null,
  }))
  .filter(t => t.overdue > 0 || t.pending > 0)
  .sort((a, b) => b.overdue - a.overdue || b.pending - a.pending)
  .slice(0, 6))

const aiWork = computed(() => {
  const parsed = clues.list.length
  const findings = sup.all.length + insp.findings.length
  const read = insp.readIds.length
  const generated = system.audit.filter(a => a.action === '生成').length
  const hours = Math.round(parsed * 0.5 + findings * 1 + read * 0.75 + generated * 1)
  return { parsed, findings, read, generated, hours }
})

// ── 右侧栏数据：闭环仪表弧 + 8周趋势 + 超期红榜 + 县乡联动/舆情 ──────
const gaugeArc = computed(() => {
  const pct = Math.min(100, Math.max(0, closureRate.value)) / 100
  const circ = Math.PI * 30
  return { dash: `${(circ * pct).toFixed(1)} ${circ.toFixed(1)}` }
})

const sparkData = computed(() => {
  const weeks = Array.from({ length: 8 }, (_, i) => addDays(today(), -7 * (7 - i)))
  const inW = (d: string | undefined, w: string) => !!d && d > addDays(w, -7) && d <= w
  const s1 = weeks.map(w => (archivedWeekly[w]?.[0] || 0) + clues.list.filter(c => inW(c.receivedAt, w)).length)
  const s2 = weeks.map(w => (archivedWeekly[w]?.[1] || 0) + system.tasks.filter(t => inW(t.createdAt.slice(0, 10), w)).length)
  const max = Math.max(4, ...s1, ...s2)
  const line = (vals: number[]) => vals.map((v, i) => `${i ? 'L' : 'M'}${(6 + i * 34).toFixed(1)},${(44 - (v / max) * 34).toFixed(1)}`).join('')
  return {
    l1: line(s1),
    l2: line(s2),
    a1: `${line(s1)}L244,46L6,46Z`,
    latestClues: s1[s1.length - 1] || 0,
    latestTasks: s2[s2.length - 1] || 0,
  }
})

// 统一超期/急办清单（支持原地一键催办）
interface DispatchItem {
  id: string
  kind: 'task' | 'clue'
  title: string
  sub: string
  tag: string
  overdue: boolean
  assignee: string
  town?: string
  to: string
  module: 'home' | 'clues' | 'supervision' | 'inspection' | 'bankflow' | 'cases' | 'archive' | 'opinion' | 'assistant' | 'system'
}

const overdueQueue = computed<DispatchItem[]>(() => {
  const taskItems: DispatchItem[] = system.overdue.map(t => ({
    id: t.id,
    kind: 'task',
    title: t.title,
    sub: `${moduleOf(t.module)?.short || '核查'} · ${t.assignee} · 限 ${t.deadline.slice(5)}`,
    tag: '任务超期',
    overdue: true,
    assignee: t.assignee,
    to: `/home/tasks?id=${t.id}`,
    module: t.module,
  }))
  const clueItems: DispatchItem[] = overdueClues.value
    .slice()
    .sort((a, b) => a.dl.left - b.dl.left)
    .map(c => ({
      id: c.id,
      kind: 'clue',
      title: `${c.parsed.fields.accused.value || c.village} · ${c.parsed.fields.issue.value}`,
      sub: `${c.townName} · ${c.village} · 超期 ${Math.abs(c.dl.left)} 天`,
      tag: `超期${Math.abs(c.dl.left)}天`,
      overdue: true,
      assignee: `${c.townName}纪委`,
      town: c.town,
      to: `/clues/ledger?id=${c.id}`,
      module: 'clues',
    }))
  return [...taskItems, ...clueItems]
})

const urgentBriefList = computed<DispatchItem[]>(() => {
  if (overdueQueue.value.length >= 3) return overdueQueue.value.slice(0, 3)
  const extra: DispatchItem[] = doingTasks.value
    .filter(t => !system.overdue.some(o => o.id === t.id))
    .sort((a, b) => a.deadline.localeCompare(b.deadline))
    .map(t => ({
      id: t.id,
      kind: 'task',
      title: t.title,
      sub: `${moduleOf(t.module)?.short || '核查'} · ${t.assignee} · 限 ${t.deadline.slice(5)}`,
      tag: '办理中',
      overdue: false,
      assignee: t.assignee,
      to: `/home/tasks?id=${t.id}`,
      module: t.module,
    }))
  return [...overdueQueue.value, ...extra].slice(0, 3)
})

// ── 五大专题模块独立计算数据（互不混用，各具业务重心） ──────────────────
// 模块②：镇街全域体检（15 属地全景分级 + 首因领域 + 属地超期）
const townHealthList = computed(() => towns
  .map(t => {
    const heat = mapHeat.value[t.id] || { count: 0, level: null }
    const meta = townMeta.value[t.id]
    return {
      id: t.id,
      name: t.kind === '开发区' ? '夏津经开区' : t.name,
      kind: t.kind,
      count: heat.count,
      level: heat.level,
      overdue: meta?.overdue || 0,
      pending: meta?.pending || 0,
      topDomain: meta?.topDomain || '运行平稳',
    }
  })
  .sort((a, b) => b.count - a.count || b.overdue - a.overdue))

const townHealthSummary = computed(() => {
  const list = townHealthList.value
  const high = list.filter(x => x.level === 'high').length
  const mid = list.filter(x => x.level === 'mid').length
  const low = list.filter(x => x.level === 'low').length
  const normal = list.filter(x => !x.level).length
  const avg = list.length ? (townScopedCount.value / list.length).toFixed(1) : '0.0'
  const cleanNames = list.filter(x => !x.level || x.level === 'low').slice(-3).map(x => x.name)
  return { high, mid, low, normal, avg, cleanNames, topTown: list[0] }
})

const townTopDomainDist = computed(() => {
  const map: Record<string, number> = {}
  for (const t of townHealthList.value) {
    if (t.count > 0 && t.topDomain && t.topDomain !== '运行平稳') {
      map[t.topDomain] = (map[t.topDomain] || 0) + 1
    }
  }
  return Object.entries(map)
    .map(([domain, townsCount]) => ({ domain, townsCount, color: domainColors[domain] || '#C91519' }))
    .sort((a, b) => b.townsCount - a.townsCount)
    .slice(0, 5)
})

const townOverdueList = computed(() => townHealthList.value
  .filter(t => t.overdue > 0 || t.pending >= 3)
  .sort((a, b) => b.overdue - a.overdue || b.pending - a.pending)
  .slice(0, 4))

// 模块③：集中整治穿透（三资 + 惠民 + 群众信访）
const campaignItemsAll = computed(() => risk.active.filter(i => ['三资管理', '惠民资金', '信访线索'].includes(i.domain)))
const campaignSummary = computed(() => {
  const list = campaignItemsAll.value
  const total = list.length
  const high = list.filter(i => i.level === 'high').length
  const open = list.filter(i => i.status === 'open').length
  const confirmed = total - open
  const amountWan = (list.reduce((s, i) => s + (i.amount || 0), 0) / 10000).toFixed(1)
  const pct = total ? Math.round((confirmed / total) * 100) : 0
  return { total, high, open, confirmed, amountWan, pct }
})

const campaignRuleDist = computed(() => {
  const findings = [...sup.byFeature('assets'), ...sup.byFeature('subsidy')]
  const map: Record<string, { rule: string; count: number; feature: string; color: string }> = {}
  for (const f of findings) {
    const key = f.rule
    if (!map[key]) map[key] = { rule: key, count: 0, feature: f.feature, color: f.feature === 'assets' ? '#C91519' : '#DF792B' }
    map[key]!.count++
  }
  return Object.values(map).sort((a, b) => b.count - a.count).slice(0, 5)
})

const campaignTopAmountItems = computed(() => campaignItemsAll.value
  .slice()
  .sort((a, b) => (b.amount || 0) - (a.amount || 0) || ({ high: 0, mid: 1, low: 2 }[a.level] - { high: 0, mid: 1, low: 2 }[b.level]))
  .slice(0, 5))

// 模块④：招投公务巡察（工程招投标 + 公务支出 + 巡察阅卷整改）
const inspectOverview = computed(() => {
  const proc = sup.byFeature('procurement')
  const exp = sup.byFeature('expense')
  const docTotal = Math.max(1, insp.docs.length)
  const readCount = insp.readIds.length
  const rectified = insp.issues.filter(i => insp.stateOf(i.id).status === '已销号').length
  const overdueInsp = insp.issues.filter(i => insp.stateOf(i.id).status !== '已销号' && i.deadline < today()).length
  return {
    procCount: proc.length,
    expCount: exp.length,
    inspFound: insp.kept.length,
    inspIssues: insp.issues.length,
    readCount,
    docTotal,
    readPct: Math.round((readCount / docTotal) * 100),
    rectified,
    overdueInsp,
  }
})

const procExpRuleDist = computed(() => {
  const findings = [...sup.byFeature('procurement'), ...sup.byFeature('expense')]
  const map: Record<string, { rule: string; count: number; feature: string; color: string }> = {}
  for (const f of findings) {
    const key = f.rule
    if (!map[key]) map[key] = { rule: key, count: 0, feature: f.feature, color: f.feature === 'procurement' ? '#2563EB' : '#7C3AED' }
    map[key]!.count++
  }
  return Object.values(map).sort((a, b) => b.count - a.count).slice(0, 5)
})

const inspectRectifyList = computed(() => insp.issues.map(i => {
  const st = insp.stateOf(i.id)
  const isOver = st.status !== '已销号' && i.deadline < today()
  return { ...i, status: st.status, isOver }
}).slice(0, 4))

const inspectHighSignals = computed(() => risk.active
  .filter(i => ['工程招投标', '公务支出', '巡察问题'].includes(i.domain))
  .sort((a, b) => ({ high: 0, mid: 1, low: 2 }[a.level] - { high: 0, mid: 1, low: 2 }[b.level]) || (b.amount || 0) - (a.amount || 0))
  .slice(0, 4))

// 模块⑤：县乡联动舆情（信访交办督办 + 涉纪舆情监测与交叉比对）
const linkageOverview = computed(() => ({
  activeClues: clues.list.filter(c => !c.state.done && !c.state.invalid && !c.state.mergedInto).length,
  overdueClues: overdueClues.value.length,
  highValueClues: clues.list.filter(c => !c.state.done && !c.state.invalid && c.grading.highValue).length,
  urgedTotal: urgedCount.value,
  pendingTopics: opinion.pendingTopics.length,
  activeTopics: opinion.activeTopics.length,
  crossHitCount: opinion.crossMatchedTopics.length,
  totalPosts: opinion.posts.length,
}))

const linkageTownLoad = computed(() => {
  const byTown: Record<string, { id: string; name: string; active: number; overdue: number }> = {}
  for (const c of clues.list) {
    if (c.state.done || c.state.invalid || c.state.mergedInto || !c.town) continue
    if (!byTown[c.town]) byTown[c.town] = { id: c.town, name: c.townName, active: 0, overdue: 0 }
    byTown[c.town]!.active++
    if (c.dl.state === '已超期') byTown[c.town]!.overdue++
  }
  return Object.values(byTown).sort((a, b) => b.overdue - a.overdue || b.active - a.active).slice(0, 5)
})

const linkageTrackList = computed(() => clues.list
  .filter(c => !c.state.done && !c.state.invalid && !c.state.mergedInto)
  .sort((a, b) => a.dl.left - b.dl.left)
  .slice(0, 4))

const opinionAlertList = computed(() => {
  const list = opinion.activeTopics.slice().sort((a, b) => {
    const pDiff = (a.statusBucket === 'pending' ? 0 : 1) - (b.statusBucket === 'pending' ? 0 : 1)
    if (pDiff !== 0) return pDiff
    const lvMap = { high: 0, mid: 1, low: 2, info: 3 }
    return (lvMap[a.level] ?? 3) - (lvMap[b.level] ?? 3) || b.postCount - a.postCount
  })
  return list.slice(0, 4)
})

function urgeTownCcdi(t: { id: string; name: string; overdue: number }) {
  const rec = system.urgeTarget(`TOWN-${t.id}`, {
    module: 'clues',
    targetLabel: `${t.name}属地超期督办件`,
    assignee: `${t.name}纪委`,
    overdueDays: Math.max(1, t.overdue * 3),
  })
  toast(`已第 ${rec.count} 次督办「${t.name}纪委」限时清零超期件`, 'ok')
}

function urgeInspIssue(item: { id: string; title: string; owner: string; isOver: boolean }) {
  const rec = system.urgeTarget(item.id, {
    module: 'inspection',
    targetLabel: `巡察整改：${item.title}`,
    assignee: item.owner,
    overdueDays: item.isOver ? 5 : 0,
  })
  toast(`已第 ${rec.count} 次催办「${item.owner}」报送巡察整改进展`, 'ok')
}

const highPendingQueue = computed<RiskItem[]>(() => {
  return chapterItems.value
    .filter(i => i.status === 'open')
    .sort((a, b) => ({ high: 0, mid: 1, low: 2 }[a.level] - { high: 0, mid: 1, low: 2 }[b.level]))
    .slice(0, 5)
})

const urgedCount = computed(() => Object.keys(system.urges).length)

// ── 原地闭环动作：持久化催办、批量催办、直飞点位、智能研判、态势简报 ────
function urgeItem(item: DispatchItem) {
  const daysMatch = item.tag.match(/(\d+)/)
  const overdueDays = item.overdue ? (daysMatch ? Number(daysMatch[1]) : 4) : 0
  const rec = system.urgeTarget(item.id, { module: item.module, targetLabel: item.title, assignee: item.assignee, overdueDays })
  toast(`已第 ${rec.count} 次催办「${item.assignee}」${rec.escalated ? `（${rec.escalated}）` : ''}，已同步至办理单`, 'ok')
}

function urgeAllOverdue() {
  if (!overdueQueue.value.length) {
    toast('当前暂无超期督办项', 'info')
    return
  }
  for (const item of overdueQueue.value) {
    const daysMatch = item.tag.match(/(\d+)/)
    system.urgeTarget(item.id, { module: item.module, targetLabel: item.title, assignee: item.assignee, overdueDays: daysMatch ? Number(daysMatch[1]) : 4 })
  }
  toast(`已一键催办 ${overdueQueue.value.length} 项超期任务与线索并持久化同步`, 'ok')
}

function flyToRiskFromQueue(item: RiskItem) {
  if (item.town) {
    deptScope.value = false
    selectTown(item.town)
  } else {
    deptScope.value = true
  }
  focusedRiskId.value = item.id
}

function openDeptScope() {
  selectTown('')
  focusedRiskId.value = ''
  showTownList.value = false
  if (cockpitMode.value === 'dispatch') dispatchFilter.value = 'dept'
  deptScope.value = true
}

function openOverdueDispatch() {
  setCockpitMode('dispatch')
  dispatchFilter.value = 'overdue'
  selectTown('')
  focusedRiskId.value = ''
  deptScope.value = false
}

function onPanelSelectTown(id: string) {
  showTownList.value = false
  deptScope.value = false
  selectTown(id)
}

function closeRightDrill() {
  deptScope.value = false
  showTownList.value = false
  selectTown('')
  focusedRiskId.value = ''
}

function openAiWithSubject(subject?: string) {
  aiOpen.value = true
  if (subject) requestDossier(subject)
}

function openCockpitAi() {
  aiOpen.value = !aiOpen.value
  if (aiOpen.value && selectedTown.value) {
    requestDossier(townName(selectedTown.value))
  }
}

function toggleDemoGuide() {
  toolsOpen.value = false
  demoGuideRef.value?.toggle()
}

// ── 本期监督态势简报（与当前驾驶舱所见范围 100% 同口径，支持预览 / 打印 / 导出网页版） ──
const cockpitReport = computed(() => {
  const focus = deptScope.value ? '县直部门' : selectedTown.value ? townName(selectedTown.value) : selectedDomain.value || undefined
  const scope: '领域' | '乡镇' = selectedDomain.value ? '领域' : '乡镇'
  return buildReport(
    scopedItems.value.map(i => ({
      date: today(),
      domain: i.domain,
      townName: i.town ? townName(i.town) : '县直部门',
      level: i.level,
      title: i.title,
      status: i.status,
      amount: i.amount,
    })),
    { month: today().slice(0, 7), scope, focus },
  )
})

function openBriefing() {
  toolsOpen.value = false
  briefingOpen.value = true
  const r = cockpitReport.value
  sup.addReport(r.title, selectedDomain.value ? '领域' : '乡镇')
  system.log('supervision', '生成', '监督态势简报', `驾驶舱生成「${r.title}」并同步月报记录`)
}

function exportBriefingHtml() {
  const r = cockpitReport.value
  downloadText(`${r.title}.html`, reportDocument(r.title, renderReportHtml(r)), 'text/html;charset=utf-8')
  system.log('supervision', '导出', r.title, '驾驶舱导出态势简报网页版')
  toast('本期监督态势简报（HTML）已导出', 'ok')
}

function exportBriefingDoc() {
  const r = cockpitReport.value
  const wordHtml = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>${r.title}</title><style>body{font-family:"FangSong","Songti SC",serif;font-size:15pt;line-height:1.8;color:#111}h1{text-align:center;color:#B81C28;font-size:20pt}h2{font-size:16pt;margin-top:16pt}table{border-collapse:collapse;width:100%;font-size:11pt}th,td{border:1px solid #666;padding:5px 8px}</style></head><body>${renderReportHtml(r)}</body></html>`
  downloadText(`${r.title}.doc`, `\uFEFF${wordHtml}`, 'application/msword;charset=utf-8')
  system.log('supervision', '导出', r.title, '驾驶舱导出态势简报 Word 公文初稿')
  toast('已导出可编辑 Word 公文初稿（.doc）', 'ok')
}

async function copyBriefingSpeech() {
  const r = cockpitReport.value
  const speech = `【夏津县纪检监察监督态势口播简报｜${businessDateLabel()}】\n各位领导：截至基准日，${r.summary}\n当前核查闭环办结率达 ${closureRate.value}%（已办结 ${doneTasks.value.length} 项、在办 ${doingTasks.value.length} 项），超期督办 ${overdueTotal.value} 项，重点预警集中在 ${topTowns.value.slice(0, 2).map(t => `${t.name}(${t.count}条)`).join('、')}。\n下一步建议：${r.advice[0] || ''}`
  try {
    await navigator.clipboard.writeText(speech)
    toast('已复制 60 秒领导汇报口播讲稿到剪贴板', 'ok')
  } catch {
    downloadText(`汇报口播讲稿_${today()}.txt`, speech)
    toast('已生成汇报口播讲稿文本文件', 'ok')
  }
}

function printBriefing() {
  const r = cockpitReport.value
  printHtml(r.title, renderReportHtml(r))
  system.log('supervision', '导出', r.title, '驾驶舱打印态势简报')
}

const showingRightDrill = computed(() => Boolean(selectedTown.value || deptScope.value || showTownList.value))
</script>

<template>
  <div class="cockpit" :class="{ 'ck-dark': darkScreen, 'mode-dispatch': cockpitMode === 'dispatch', 'pure-map': pureMap, 'map-selection': selectedTown || focusedRiskId || deptScope }">
    <!-- 顶部单行礼仪通栏：左双态+角色 · 中礼仪牌匾 · 右智能研判+深浅+演示工具箱+工作台+全屏 -->
    <header class="ck-head">
      <div class="ck-hl">
        <div class="ck-seg" role="tablist" aria-label="驾驶舱工作模式">
          <button type="button" :class="{ on: cockpitMode === 'brief' && !pureMap }" @click="setCockpitMode('brief')">汇报叙事态</button>
          <button type="button" :class="{ on: cockpitMode === 'dispatch' && !pureMap }" @click="setCockpitMode('dispatch')">
            日常调度态<i v-if="overdueTotal" class="seg-dot num">{{ overdueTotal }}</i>
          </button>
        </div>

        <div class="ck-role-wrap">
          <button type="button" class="ck-btn role-btn" :title="`当前身份：${roles[system.role].name}（仅切换角色权限，不联动下方专题模块）`" @click="roleOpen = !roleOpen">
            <UserCheck :size="13" />
            <span>{{ roleMeta[system.role].short }}</span>
            <ChevronDown :size="12" />
          </button>
          <div v-if="roleOpen" class="ck-pop role-pop">
            <p><UserCheck :size="12" />切换当前登录角色</p>
            <button v-for="(r, key) in roles" :key="key" type="button" :class="{ on: system.role === key }" @click="switchRole(key as RoleKey)">
              <div>
                <strong>{{ r.name }}</strong>
                <small>{{ roleMeta[key as RoleKey].scope }}</small>
              </div>
              <Check v-if="system.role === key" :size="13" class="ck-ok" />
            </button>
          </div>
        </div>
        <div class="ck-meta-pill hide-md" :title="`${nowDate} ${nowClock} · ${businessDateLabel()}`">
          <i class="mp-dot" aria-hidden="true" />
          <span class="num">{{ nowClock }}</span>
          <span class="mp-sep">·</span>
          <span class="num">{{ today() }}</span>
        </div>
      </div>

      <div class="ck-plaque" :title="`夏津县纪检监察 · 智能监督大屏驾驶舱（${nowDate} ${nowClock} · ${businessDateLabel()}）`">
        <span class="plaque-emblem"><BrandMark :size="20" /></span>
        <span class="plaque-title serif">夏津县纪检监察<i class="plaque-gem" aria-hidden="true" />智能监督大屏驾驶舱</span>
      </div>

      <div class="ck-hr">
        <button type="button" class="ck-btn ai-trigger" :class="{ on: aiOpen }" title="唤起纪检智能体（全景研判 / 法规查询 / 摘要提炼）" @click="openCockpitAi">
          <Sparkles :size="13" /><span>智能研判</span>
        </button>

        <button type="button" class="ck-btn" :class="{ on: darkScreen }" :title="darkScreen ? '切换为宣瓷浅色大屏' : '切换为深色指挥大屏'" @click="darkScreen = !darkScreen">
          <component :is="darkScreen ? Sun : Moon" :size="13" /><span class="hide-md">{{ darkScreen ? '宣瓷浅色' : '深色大屏' }}</span>
        </button>

        <div class="ck-tools-wrap">
          <button type="button" class="ck-btn" :class="{ on: toolsOpen || touring || pureMap }" title="演示巡演、闭环导览、6套配色与简报工具" @click="toolsOpen = !toolsOpen">
            <SlidersHorizontal :size="13" /><span>演示工具</span>
            <i v-if="touring || pureMap" class="tool-dot" />
          </button>
          <div v-if="toolsOpen" class="ck-pop tools-pop">
            <p><SlidersHorizontal :size="12" />大屏演示与视图工具</p>
            <div class="tp-actions">
              <button type="button" :class="{ on: touring }" @click="touring = !touring; if (touring) cockpitMode = 'brief'; toolsOpen = false">
                <component :is="touring ? Pause : Play" :size="13" /><span>{{ touring ? '停止五章巡演' : '五章自动巡演' }}</span>
              </button>
              <button type="button" @click="toggleDemoGuide">
                <Compass :size="13" /><span>6步汇报闭环导览</span>
              </button>
              <button type="button" :class="{ on: pureMap }" @click="pureMap = !pureMap; toolsOpen = false">
                <component :is="pureMap ? PanelLeftOpen : PanelLeftClose" :size="13" /><span>{{ pureMap ? '恢复双栏面板' : '纯图全幅模式' }}</span>
              </button>
              <button type="button" @click="openBriefing">
                <FileText :size="13" /><span>生成本期态势简报</span>
              </button>
              <button type="button" @click="toolsOpen = false; router.push('/supervision/riskmap')">
                <Building2 :size="13" /><span>进入风险一张图</span>
              </button>
            </div>
            <p class="tp-sub"><Palette :size="12" />6 套政务配色方案</p>
            <div class="tp-themes">
              <button v-for="t in themes" :key="t.key" type="button" :class="{ on: theme === t.key }" @click="applyTheme(t.key); toolsOpen = false">
                <i :style="{ background: `linear-gradient(135deg, ${t.swatch[0]} 0 55%, ${t.swatch[1]} 55%)` }" />{{ t.short }}
              </button>
            </div>
          </div>
        </div>

        <button type="button" class="ck-demo2" @click="router.push('/solemn')" title="跳转第二套Demo（清风鄃城 · 纪检典雅版）">第二套Demo <ArrowRight :size="13" /></button>
        <button type="button" class="ck-wb" @click="router.push('/home/dashboard')">管理工作台 <ArrowRight :size="13" /></button>
        <button type="button" class="ck-icon" :title="isFs ? '退出全屏' : '全屏大屏演示'" @click="toggleFs">
          <component :is="isFs ? Minimize2 : Maximize2" :size="14" />
        </button>
      </div>
    </header>

    <!-- 隐藏触发钮的汇报导览条（由演示工具触发，展开后独立 Teleport 至 body 顶层） -->
    <DemoGuideBar ref="demoGuideRef" :dark="darkScreen" cockpit hide-fab />

    <!-- 主舞台：底层全幅高德实景地图（带县域聚光灯蒙版与极简收折 HUD）+ 左/中/右悬浮面板 -->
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
          fullbleed
          compact-hud
          :show-weather="false"
          default-heat
          default-clean-poi
          :auto-arcs="autoMapFx"
          :auto-radar="autoMapFx"
          v-model:camera-scope="mapScopeMode"
          :show-detail="false"
          :selected-village="selectedVillage"
          @select-village="selectVillage"
          @select="selectTown"
          @focus-risk="id => focusedRiskId = id"
          @update:mode="m => mapMode = m"
        />
      </div>

      <!-- 中央顶部：5 项主次分明、口径自洽的核心 KPI + 五章/调度条 + 完整研判摘要 -->
      <section ref="topOverlayRef" class="ck-top-overlay" aria-label="核心监督指标与态势控制">
        <div class="ck-kpis">
          <!-- KPI 1: 预警疑点总数（明确拆解 镇街 + 县直） -->
          <div class="ck-kpi" style="--kpi-tone:#687D7A" @click="router.push('/supervision/riskmap')">
            <div class="k-head">
              <span class="k-ic"><Siren :size="12" /></span>
              <span>预警疑点总数</span>
              <ChevronRight :size="11" class="k-ar" />
            </div>
            <strong class="num">{{ displayKpiValues[0] }}<small>条</small></strong>
            <div v-if="!selectedTown && !deptScope" class="k-sub-split">
              <span class="num">镇街 {{ townScopedCount }}</span>
              <button type="button" class="k-dept-btn" :class="{ on: deptScope }" title="点击原地查看县直单位疑点明细" @click.stop="openDeptScope">
                县直 {{ deptScopedCount }} ›
              </button>
            </div>
            <span v-else class="k-sub num">{{ deptScope ? '县直单位口径' : `${townName(selectedTown)}口径` }} · 涉 {{ (totalRiskAmount / 10000).toFixed(1) }}万</span>
          </div>

          <!-- KPI 2: 红色高危预警（视觉聚焦 + 红橙黄完整口径） -->
          <div class="ck-kpi is-alert-red" style="--kpi-tone:#DC2626" @click="cockpitMode === 'dispatch' ? (dispatchFilter = dispatchFilter === 'high' ? 'all' : 'high') : router.push('/supervision/riskmap')">
            <div class="k-head">
              <span class="k-ic"><ShieldAlert :size="12" /></span>
              <span>红色高危预警</span>
              <i class="k-pulse red" aria-hidden="true" />
            </div>
            <strong class="num k-val-red">{{ displayKpiValues[1] }}<small>条</small></strong>
            <span class="k-sub num">红 {{ highRiskCount }} · 橙 {{ midRiskCount }} · 黄 {{ lowRiskCount }}</span>
          </div>

          <!-- KPI 3: 待处置线索 -->
          <RouterLink to="/clues/ledger" class="ck-kpi" style="--kpi-tone:#B81C28">
            <div class="k-head">
              <span class="k-ic"><Inbox :size="12" /></span>
              <span>待处置线索</span>
              <ChevronRight :size="11" class="k-ar" />
            </div>
            <strong class="num">{{ displayKpiValues[2] }}<small>条</small></strong>
            <span class="k-sub">高价值 {{ pendingClues.filter(c => c.grading.highValue).length }} 条 · 巡察 {{ insp.issues.length }}</span>
          </RouterLink>

          <!-- KPI 4: 超期督办预警（点击直入日常调度超期红榜） -->
          <div class="ck-kpi is-alert-warn" style="--kpi-tone:#C8601A" @click="openOverdueDispatch">
            <div class="k-head">
              <span class="k-ic"><AlarmClock :size="12" /></span>
              <span>超期督办预警</span>
              <i v-if="overdueTotal" class="k-pulse warn" aria-hidden="true" />
            </div>
            <strong class="num k-val-warn">{{ displayKpiValues[3] }}<small>项</small></strong>
            <span class="k-sub">任务超期 {{ system.overdue.length }} · 线索 {{ overdueClues.length }}</span>
          </div>

          <!-- KPI 5: 核查闭环办结率 -->
          <RouterLink to="/home/tasks" class="ck-kpi is-ok" style="--kpi-tone:#237853">
            <div class="k-head">
              <span class="k-ic"><CheckCircle2 :size="12" /></span>
              <span>核查闭环办结</span>
              <ChevronRight :size="11" class="k-ar" />
            </div>
            <strong class="num k-val-ok">{{ displayKpiValues[4] }}<small>%</small></strong>
            <span class="k-sub">办结 {{ doneTasks.length }} · 在办 {{ doingTasks.length }} · 案卷 {{ cs.cases.length }}</span>
          </RouterLink>
        </div>

        <!-- 汇报叙事态：五章汇报叙事切换 -->
        <nav v-if="cockpitMode === 'brief'" class="ck-chapters" aria-label="五章汇报叙事">
          <button
            v-for="(ch, idx) in chapters"
            :key="ch.key"
            type="button"
            :class="{ on: chapter === idx && (idx !== 0 || mapScopeMode === 'county') }"
            @click="selectChapter(idx)"
          >
            <span>{{ ch.title }}</span>
            <i v-if="touring && chapter === idx" :key="tourTick" class="ch-prog" aria-hidden="true" />
          </button>
        </nav>

        <!-- 日常调度态：时间维度 + 优先队列筛选 + 一键催办指挥条 -->
        <div v-else class="ck-dispatch-bar" aria-label="日常调度筛选指挥条">
          <div class="db-group">
            <span class="db-lbl"><ListFilter :size="11" />时段</span>
            <button v-for="r in ([['7d', '7天'], ['30d', '本月'], ['quarter', '本季'], ['year', '全年']] as const)" :key="r[0]" type="button" :class="{ on: dispatchRange === r[0] }" @click="dispatchRange = r[0]">{{ r[1] }}</button>
          </div>
          <div class="db-group">
            <span class="db-lbl">聚焦</span>
            <button v-for="f in ([['all', '全部'], ['high', '红警'], ['overdue', '超期'], ['dept', '县直']] as const)" :key="f[0]" type="button" :class="{ on: dispatchFilter === f[0] }" @click="dispatchFilter = f[0]">{{ f[1] }}</button>
          </div>
          <button type="button" class="db-urge-all" @click="urgeAllOverdue">
            <BellRing :size="11" />催办超期({{ overdueTotal }})
          </button>
        </div>

        <!-- 单行完整研判摘要（移除天气遮挡，完整呈现口径并附态势简报入口） -->
        <div class="ck-brief">
          <span class="cb-tag" :title="businessDateLabel()">
            <Sparkles :size="11" />{{ cockpitMode === 'dispatch' ? '调度简报' : touring ? `巡演 ${chapter + 1}/5` : '专题研判' }}
          </span>
          <div v-if="touring" class="cb-tour-nav">
            <button type="button" title="上一章" @click="stepChapter(-1)"><ChevronLeft :size="12" /></button>
            <button type="button" title="暂停巡演" @click="touring = false"><Pause :size="11" /></button>
            <button type="button" title="下一章" @click="stepChapter(1)"><ChevronRight :size="12" /></button>
          </div>
          <p :key="chapterBrief" class="cb-text" :title="`${businessDateLabel()} · ${chapterBrief}`">{{ chapterBrief }}</p>
          <button v-if="selectedDomain" type="button" class="cb-chip" @click="selectedDomain = ''">{{ selectedDomain }} <X :size="11" /></button>
          <button v-if="deptScope" type="button" class="cb-clear" @click="deptScope = false; mapScopeMode = 'county'">返回全县</button>
          <button v-else-if="selectedTown" type="button" class="cb-clear" @click="selectTown(''); mapScopeMode = 'county'">返回全县</button>
          <button type="button" class="cb-report" title="基于当前口径生成可打印/导出的监督态势简报" @click="openBriefing">
            <FileText :size="11" />态势简报
          </button>
        </div>
      </section>

      <!-- 左侧悬浮栏：汇报态按五大专题独立呈现各自专属内容；调度态呈现超期负荷与镇街攻坚 -->
      <aside class="ck-rail ck-left scroll-thin">
        <template v-if="cockpitMode === 'brief'">
          <!-- 模块①：全域监督总览 -->
          <template v-if="chapter === 0">
            <div class="rail-head">
              <span class="rh-ribbon">全域家底与风险总览</span>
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
              <div class="rb-title"><span><Coins :size="12" />涉案金额与智能减负</span><b class="num save">涉 {{ (totalRiskAmount / 10000).toFixed(1) }} 万 · 省 {{ aiWork.hours }}h</b></div>
              <div class="ai-grid">
                <div><strong class="num">{{ aiWork.parsed }}</strong><span>线索解析</span></div>
                <div><strong class="num">{{ aiWork.findings }}</strong><span>疑点识别</span></div>
                <div><strong class="num">{{ aiWork.read }}</strong><span>台账阅卷</span></div>
                <div><strong class="num">{{ aiWork.generated }}</strong><span>初稿摘要</span></div>
              </div>
              <div v-if="repeatedSubjects.length" class="key-people">
                <span class="kp-lbl"><Users :size="11" />高频叠加对象：</span>
                <button v-for="p in repeatedSubjects" :key="p.id" type="button" class="kp-chip" :title="`关联 ${p.weight} 条线索 · 点击一键发起智能全景研判`" @click="openAiWithSubject(p.label)">
                  {{ p.label }}<em class="num">{{ p.weight }}</em>
                </button>
              </div>
            </div>
          </template>

          <!-- 模块②：镇街全域体检 -->
          <template v-else-if="chapter === 1">
            <div class="rail-head">
              <span class="rh-ribbon">镇街风险体检评估</span>
              <RouterLink to="/supervision/riskmap" class="rh-more">风险一张图 <ChevronRight :size="12" /></RouterLink>
            </div>

            <div class="r-block">
              <div class="disp-quad">
                <div class="dq-cell red"><b class="num">{{ townHealthSummary.high }}</b><span>红警镇街</span></div>
                <div class="dq-cell warn"><b class="num">{{ townHealthSummary.mid }}</b><span>橙警镇街</span></div>
                <div class="dq-cell"><b class="num">{{ townHealthSummary.low }}</b><span>黄色关注</span></div>
                <div class="dq-cell ok"><b class="num">{{ townHealthSummary.normal }}</b><span>运行平稳</span></div>
              </div>
            </div>

            <div class="r-block">
              <div class="rb-title"><span>15 镇街全域体检全景榜</span><small>点击飞转聚焦</small></div>
              <ol class="t-rank town-health-list scroll-thin">
                <li v-for="(t, i) in townHealthList" :key="t.id" :class="{ on: selectedTown === t.id }" @click="selectTown(selectedTown === t.id ? '' : t.id)">
                  <span class="tr-no num">{{ i + 1 }}</span>
                  <span class="tr-nm" :title="`${t.name} · 高发：${t.topDomain}`">{{ t.name }}<small class="th-dom">{{ t.topDomain }}</small></span>
                  <span class="dr-tags">
                    <em v-if="t.overdue" class="dr-ov num">超{{ t.overdue }}</em>
                    <em class="th-cnt num" :class="t.level || 'none'">{{ t.count }}条</em>
                  </span>
                </li>
              </ol>
            </div>
          </template>

          <!-- 模块③：集中整治穿透 -->
          <template v-else-if="chapter === 2">
            <div class="rail-head">
              <span class="rh-ribbon">群众身边集中整治穿透</span>
              <RouterLink to="/supervision/campaign" class="rh-more">整治专题 <ChevronRight :size="12" /></RouterLink>
            </div>

            <div class="r-block">
              <div class="disp-quad">
                <div class="dq-cell"><b class="num">{{ campaignSummary.total }}</b><span>整治疑点</span></div>
                <div class="dq-cell red"><b class="num">{{ campaignSummary.high }}</b><span>红色高危</span></div>
                <div class="dq-cell warn"><b class="num">{{ campaignSummary.amountWan }}万</b><span>涉案金额</span></div>
                <div class="dq-cell ok"><b class="num">{{ campaignSummary.pct }}%</b><span>确认推进率</span></div>
              </div>
            </div>

            <div class="r-block">
              <div class="rb-title"><span>集中整治三大攻坚领域</span><small>点击筛选地图</small></div>
              <div class="camp-list">
                <button v-for="c in campaignBars" :key="c.label" type="button" class="camp-item btn-reset" :class="{ on: selectedDomain === c.domain }" @click="toggleDomain(c.domain)">
                  <div class="ci-top"><span>{{ c.label }}</span><b class="num">{{ c.done }}/{{ c.total }} · {{ c.pct }}%</b></div>
                  <div class="ci-bar"><i :style="{ width: `${c.pct}%`, background: c.color }" /></div>
                </button>
              </div>
            </div>

            <div class="r-block">
              <div class="rb-title"><span>“三资”与惠民规则检出分布</span><RouterLink to="/supervision/assets">核查台账 ›</RouterLink></div>
              <div class="camp-list">
                <RouterLink v-for="r in campaignRuleDist" :key="r.rule" :to="`/supervision/${r.feature}`" class="camp-item">
                  <div class="ci-top"><span>{{ r.rule }}</span><b class="num">{{ r.count }} 条</b></div>
                  <div class="ci-bar"><i :style="{ width: `${Math.round((r.count / (campaignRuleDist[0]?.count || 1)) * 100)}%`, background: r.color }" /></div>
                </RouterLink>
              </div>
            </div>
          </template>

          <!-- 模块④：招投公务巡察 -->
          <template v-else-if="chapter === 3">
            <div class="rail-head">
              <span class="rh-ribbon">招投公务与巡察阅卷</span>
              <RouterLink to="/inspection/reading" class="rh-more">智能阅卷 <ChevronRight :size="12" /></RouterLink>
            </div>

            <div class="r-block">
              <div class="disp-quad">
                <div class="dq-cell"><b class="num">{{ inspectOverview.procCount }}</b><span>招投标疑点</span></div>
                <div class="dq-cell warn"><b class="num">{{ inspectOverview.expCount }}</b><span>公务支出异常</span></div>
                <div class="dq-cell red"><b class="num">{{ inspectOverview.inspFound }}</b><span>阅卷纸面疑点</span></div>
                <div class="dq-cell ok"><b class="num">{{ inspectOverview.inspIssues }}</b><span>整改台账项</span></div>
              </div>
            </div>

            <div class="r-block">
              <div class="rb-title"><span>招投标与公务异常规则</span><RouterLink to="/supervision/procurement">招投核查 ›</RouterLink></div>
              <div class="camp-list">
                <RouterLink v-for="r in procExpRuleDist" :key="r.rule" :to="`/supervision/${r.feature}`" class="camp-item">
                  <div class="ci-top"><span>{{ r.rule }}</span><b class="num">{{ r.count }} 条</b></div>
                  <div class="ci-bar"><i :style="{ width: `${Math.round((r.count / (procExpRuleDist[0]?.count || 1)) * 100)}%`, background: r.color }" /></div>
                </RouterLink>
              </div>
            </div>

            <div class="r-block">
              <div class="rb-title"><span>本轮巡察智能阅卷覆盖</span><b class="num save">{{ inspectOverview.readPct }}%</b></div>
              <div class="insp-cov-card">
                <div class="ic-head">
                  <strong>{{ insp.target.name }}</strong>
                  <span class="num">{{ inspectOverview.readCount }}/{{ inspectOverview.docTotal }} 份台账</span>
                </div>
                <div class="ci-bar"><i :style="{ width: `${inspectOverview.readPct}%`, background: '#B81C28' }" /></div>
                <div class="ic-foot">
                  <span>{{ insp.target.team }} · 已归集 {{ insp.groups.length }} 类问题</span>
                  <RouterLink to="/inspection/reading">去阅卷 ›</RouterLink>
                </div>
              </div>
            </div>
          </template>

          <!-- 模块⑤：县乡联动舆情 -->
          <template v-else>
            <div class="rail-head">
              <span class="rh-ribbon">县乡联动交办与督办</span>
              <RouterLink to="/clues/linkage" class="rh-more">联动台账 <ChevronRight :size="12" /></RouterLink>
            </div>

            <div class="r-block">
              <div class="disp-quad">
                <div class="dq-cell"><b class="num">{{ linkageOverview.activeClues }}</b><span>在办交办件</span></div>
                <div class="dq-cell red"><b class="num">{{ linkageOverview.overdueClues }}</b><span>超期未结</span></div>
                <div class="dq-cell warn"><b class="num">{{ linkageOverview.highValueClues }}</b><span>高价值线索</span></div>
                <div class="dq-cell ok"><b class="num">{{ linkageOverview.urgedTotal }}</b><span>本轮已催办</span></div>
              </div>
            </div>

            <div class="r-block">
              <div class="rb-title"><span>镇街交办承接与超期排行</span><small>点击地图飞转</small></div>
              <ol class="t-rank disp-rank">
                <li v-for="(t, i) in linkageTownLoad" :key="t.id" :class="{ on: selectedTown === t.id }" @click="selectTown(selectedTown === t.id ? '' : t.id)">
                  <span class="tr-no num">{{ i + 1 }}</span>
                  <span class="tr-nm">{{ t.name }}</span>
                  <span class="dr-tags">
                    <em v-if="t.overdue" class="dr-ov num">超{{ t.overdue }}</em>
                    <em class="dr-pd num">办{{ t.active }}</em>
                  </span>
                </li>
              </ol>
            </div>

            <div class="r-block">
              <div class="rb-title"><span>紧迫交办件实时跟踪</span><button type="button" class="rb-act" @click="urgeAllOverdue">一键催办</button></div>
              <div class="urg-list">
                <div v-for="c in linkageTrackList" :key="c.id" class="ul-row" @click="selectTown(c.town)">
                  <div class="ul-m">
                    <strong>{{ c.townName }} · {{ c.parsed.fields.accused.value || c.village }}</strong>
                    <small>{{ c.parsed.fields.issue.value }} · {{ c.dl.state === '已超期' ? `超期${Math.abs(c.dl.left)}天` : `余${c.dl.left}天` }}</small>
                  </div>
                  <button
                    type="button"
                    class="ul-urge"
                    :class="{ done: Boolean(system.urgeOf(c.id)) }"
                    @click.stop="urgeItem({ id: c.id, kind: 'clue', title: `${c.townName} · ${c.parsed.fields.issue.value}`, sub: c.village, tag: c.dl.state === '已超期' ? `超期${Math.abs(c.dl.left)}天` : `余${c.dl.left}天`, overdue: c.dl.state === '已超期', assignee: `${c.townName}纪委`, town: c.town, to: `/clues/ledger?id=${c.id}`, module: 'clues' })"
                  >
                    {{ system.urgeOf(c.id) ? `已催${system.urgeOf(c.id)!.count}` : '催办' }}
                  </button>
                </div>
              </div>
            </div>
          </template>
        </template>

        <!-- 日常调度态左栏：督办负荷 + 镇街超期红黑榜 + 待研判领域队列 -->
        <template v-else>
          <div class="rail-head">
            <span class="rh-ribbon">日常调度负荷与攻坚</span>
            <span class="rh-live"><i />实时联动</span>
          </div>

          <div class="r-block">
            <div class="disp-quad">
              <div class="dq-cell red"><b class="num">{{ system.overdue.length }}</b><span>任务超期</span></div>
              <div class="dq-cell warn"><b class="num">{{ overdueClues.length }}</b><span>线索超期</span></div>
              <div class="dq-cell"><b class="num">{{ highPendingQueue.length }}</b><span>高危待研判</span></div>
              <div class="dq-cell ok"><b class="num">{{ urgedCount }}</b><span>本轮已催办</span></div>
            </div>
          </div>

          <div class="r-block">
            <div class="rb-title"><span>镇街超期与待办排行</span><small>点击飞转核查</small></div>
            <ol class="t-rank disp-rank">
              <li v-for="(t, i) in dispatchTownRank" :key="t.id" :class="{ on: selectedTown === t.id }" @click="selectTown(selectedTown === t.id ? '' : t.id)">
                <span class="tr-no num">{{ i + 1 }}</span>
                <span class="tr-nm">{{ t.name }}</span>
                <span class="dr-tags">
                  <em v-if="t.overdue" class="dr-ov num">超{{ t.overdue }}</em>
                  <em class="dr-pd num">待{{ t.pending }}</em>
                </span>
              </li>
            </ol>
          </div>

          <div class="r-block">
            <div class="rb-title"><span>各领域待研判负荷</span><small>{{ selectedDomain ? '点击取消' : '点击筛选' }}</small></div>
            <div class="camp-list">
              <button v-for="d in domainList" :key="d.label" type="button" class="camp-item btn-reset" :class="{ on: selectedDomain === d.label }" @click="toggleDomain(d.label)">
                <div class="ci-top"><span>{{ d.label }}</span><b class="num">待 {{ d.open }} / {{ d.value }}</b></div>
                <div class="ci-bar"><i :style="{ width: `${Math.round((d.open / Math.max(1, d.value)) * 100)}%`, background: d.color }" /></div>
              </button>
            </div>
          </div>

          <div class="r-block">
            <div class="rb-title"><span>集中整治销号进度</span><RouterLink to="/supervision/campaign">进入专题 ›</RouterLink></div>
            <div class="camp-list">
              <RouterLink v-for="c in campaignBars" :key="c.label" :to="c.to" class="camp-item">
                <div class="ci-top"><span>{{ c.label }}</span><b class="num">{{ c.done }}/{{ c.total }} · {{ c.pct }}%</b></div>
                <div class="ci-bar"><i :style="{ width: `${c.pct}%`, background: c.color }" /></div>
              </RouterLink>
            </div>
          </div>
        </template>
      </aside>

      <!-- 右侧悬浮栏：点位穿透抽屉 / 镇街或县直问题清单 / 全县闭环态势总览（彻底消除镇街4重冗余） -->
      <aside class="ck-rail ck-right" :class="{ 'issue-rail': Boolean(focusedItem || showingRightDrill), 'scroll-thin': !focusedItem && !showingRightDrill }">
        <!-- 优先级 1：聚焦具体疑点时的站内闭环处置抽屉 -->
        <RiskPointDrawer
          v-if="focusedItem"
          :item="focusedItem"
          :dark="darkScreen"
          inline
          @close="focusedRiskId = ''"
          @open-ai="openAiWithSubject"
        />

        <!-- 优先级 2：选中具体镇街 / 县直部门 / 手动展开镇街列表 -->
        <MapIssuePanel
          v-else-if="showingRightDrill"
          :items="chapterItems"
          :selected="deptScope ? '' : selectedTown"
          :dept-only="deptScope"
          :focused-id="focusedRiskId"
          v-model:village="selectedVillage"
          back-label="返回态势总览"
          :allow-overview-back="showTownList"
          @select="onPanelSelectTown"
          @focus="id => focusedRiskId = id"
          @back="closeRightDrill"
        />

        <!-- 优先级 3：默认右侧栏（角色专属工作台 + 五大专题 / 日常调度内容完整呈现，不再与镇街清单冲突） -->
        <template v-else>
          <!-- 角色专属工作台（随顶部角色实时切换，独立于下方五大专题模块） -->
          <div class="r-block role-work-card">
            <div class="rb-title">
              <span><UserCheck :size="12" />{{ roleWorkPanel.title }}</span>
              <small>{{ roleWorkPanel.sub }}</small>
            </div>
            <div class="rw-stats">
              <div v-for="st in roleWorkPanel.stats" :key="st.label" class="rw-st" :class="st.tone">
                <b class="num">{{ st.value }}</b>
                <span>{{ st.label }}</span>
              </div>
            </div>
            <div v-if="roleWorkPanel.items.length" class="rw-list">
              <button v-for="it in roleWorkPanel.items" :key="it.id" type="button" class="rw-item" @click="it.action">
                <div class="rw-im">
                  <strong>{{ it.title }}</strong>
                  <small>{{ it.meta }}</small>
                </div>
                <em class="rw-tag" :class="it.tone">{{ it.badge }}</em>
              </button>
            </div>
            <div class="rw-links">
              <RouterLink v-for="lk in roleWorkPanel.links" :key="lk.to" :to="lk.to" class="rw-link">
                {{ lk.label }} <ChevronRight :size="11" />
              </RouterLink>
            </div>
            <div class="rw-towns">
              <div class="rw-towns-h">
                <span>{{ roleWorkPanel.townTitle }}</span>
                <button type="button" @click="showTownList = true">全部清单 ›</button>
              </div>
              <div class="rw-town-grid">
                <button
                  v-for="t in roleWorkPanel.townRows"
                  :key="t.id"
                  type="button"
                  class="rw-town-pill"
                  :class="[t.level, { on: selectedTown === t.id }]"
                  :title="t.tip"
                  @click="onTownStripSelect(t.id)"
                >
                  <i class="rwt-dot" />
                  <span>{{ t.name }}</span>
                  <b class="num">{{ t.badge }}</b>
                </button>
              </div>
            </div>
          </div>

          <!-- 优先级 3A：汇报叙事态默认右侧 — 按五大专题各自呈现专属业务右侧栏 -->
          <template v-if="cockpitMode === 'brief'">
            <!-- 模块① 右侧：全域闭环与动态态势 -->
            <template v-if="chapter === 0">
              <div class="r-block">
              <div class="rb-title"><span>核查闭环与处置效率</span><RouterLink to="/home/tasks">台账 ›</RouterLink></div>
              <div class="gauge-row">
                <svg width="74" height="44" viewBox="0 0 74 44" aria-hidden="true">
                  <path d="M7,38 A30,30 0 0 1 67,38" fill="none" stroke-width="6.5" stroke-linecap="round" class="g-bg" />
                  <path d="M7,38 A30,30 0 0 1 67,38" fill="none" stroke-width="6.5" stroke-linecap="round" class="g-fg" :stroke-dasharray="gaugeArc.dash" />
                  <text x="37" y="34" text-anchor="middle" class="g-val num">{{ closureRate }}%</text>
                </svg>
                <div class="g-info">
                  <strong>人工确认闭环办结率</strong>
                  <span>已办结 <b class="num">{{ doneTasks.length }}</b> 项 · 在办 <b class="num">{{ doingTasks.length }}</b> 项</span>
                  <small>在办案卷 {{ cs.cases.length }} 件 · 全程审计留痕</small>
                </div>
              </div>
              <div class="tri-stat">
                <RouterLink to="/home/tasks"><b class="num c-ok">{{ doneTasks.length }}</b><span>已办结任务</span></RouterLink>
                <button type="button" @click="openOverdueDispatch"><b class="num c-red">{{ overdueTotal }}</b><span>超期督办项</span></button>
                <button type="button" @click="openDeptScope"><b class="num c-mid">{{ deptScopedCount }}</b><span>县直疑点 ›</span></button>
              </div>
            </div>

            <div class="r-block">
              <div class="rb-title">
                <span>近 8 周线索与核查趋势</span>
                <small class="num">本周 {{ sparkData.latestClues }}/{{ sparkData.latestTasks }}</small>
              </div>
              <div class="spark-wrap">
                <div class="sp-h">
                  <span>近 8 周走势</span>
                  <span><i class="s1" />新增线索 <i class="s2" />核查任务</span>
                </div>
                <svg viewBox="0 0 250 48" class="spark" aria-hidden="true">
                  <path :d="sparkData.a1" class="sp-area" />
                  <path :d="sparkData.l1" class="sp-l1" />
                  <path :d="sparkData.l2" class="sp-l2" />
                </svg>
              </div>
            </div>

            <div class="r-block">
              <div class="rb-title">
                <span>全域急办与超期提醒</span>
                <button type="button" class="rb-act" @click="openOverdueDispatch">全部调度 ›</button>
              </div>
              <div class="urg-list">
                <div v-for="u in urgentBriefList" :key="u.id" class="ul-row" @click="u.town ? selectTown(u.town) : router.push(u.to)">
                  <div class="ul-m">
                    <strong>{{ u.title }}</strong>
                    <small>{{ u.sub }}</small>
                  </div>
                  <button
                    type="button"
                    class="ul-urge"
                    :class="{ done: Boolean(system.urgeOf(u.id)) }"
                    @click.stop="urgeItem(u)"
                  >
                    {{ system.urgeOf(u.id) ? `已催${system.urgeOf(u.id)!.count}` : '催办' }}
                  </button>
                </div>
              </div>
            </div>

            <div class="r-block">
              <div class="rb-title">
                <span><Scale :size="12" />在办审查调查案卷</span>
                <RouterLink to="/cases/evidence">案卷中心 ›</RouterLink>
              </div>
              <div class="dual-list">
                <div v-for="c in cs.cases.slice(0, 2)" :key="c.id" class="dl-item" @click="router.push(`/cases/evidence?case=${encodeURIComponent(c.id)}`)">
                  <div class="dli-h">
                    <span>{{ c.id }} · {{ c.accused }}</span>
                    <b class="ok">{{ c.stage }}</b>
                  </div>
                  <p>{{ c.title }}</p>
                </div>
              </div>
            </div>
          </template>

          <!-- 模块② 右侧：镇街薄弱环节与横向画像 -->
          <template v-else-if="chapter === 1">
            <div class="rail-head">
              <span class="rh-ribbon">属地薄弱环节与画像</span>
              <button type="button" class="rh-more" @click="openDeptScope">县直单位({{ deptScopedCount }}) <ChevronRight :size="12" /></button>
            </div>

            <div class="r-block">
              <div class="rb-title"><span>镇街 vs 县直疑点结构</span><small class="num">镇均 {{ townHealthSummary.avg }} 条</small></div>
              <div class="tri-stat">
                <button type="button" @click="showTownList = true"><b class="num c-red">{{ townScopedCount }}</b><span>镇街归集</span></button>
                <button type="button" @click="openDeptScope"><b class="num c-mid">{{ deptScopedCount }}</b><span>县直归集</span></button>
                <div><b class="num c-ok">{{ townHealthSummary.avg }}</b><span>镇均疑点</span></div>
              </div>
              <div class="split-meter">
                <i class="sm-town" :style="{ width: `${Math.round((townScopedCount / Math.max(1, chapterItems.length)) * 100)}%` }" />
              </div>
              <div class="split-note">
                <span>峰值：<b>{{ townHealthSummary.topTown?.name || '—' }}</b> ({{ townHealthSummary.topTown?.count || 0 }}条)</span>
                <span>较平稳：{{ townHealthSummary.cleanNames.join('、') || '—' }}</span>
              </div>
            </div>

            <div class="r-block">
              <div class="rb-title"><span>镇街首因高发领域分布</span><small>按镇街第一痛点统计</small></div>
              <div class="camp-list">
                <button v-for="d in townTopDomainDist" :key="d.domain" type="button" class="camp-item btn-reset" :class="{ on: selectedDomain === d.domain }" @click="toggleDomain(d.domain)">
                  <div class="ci-top"><span>{{ d.domain }}</span><b class="num">{{ d.townsCount }} 个镇街首发</b></div>
                  <div class="ci-bar"><i :style="{ width: `${Math.round((d.townsCount / Math.max(1, townTopDomainDist[0]?.townsCount || 1)) * 100)}%`, background: d.color }" /></div>
                </button>
              </div>
            </div>

            <div class="r-block">
              <div class="rb-title"><span>属地超期滞办预警</span><small>支持原地催办镇纪委</small></div>
              <div class="urg-list">
                <div v-for="t in townOverdueList" :key="t.id" class="ul-row" @click="selectTown(t.id)">
                  <div class="ul-m">
                    <strong>{{ t.name }} · 高发「{{ t.topDomain }}」</strong>
                    <small>待研判 {{ t.pending }} 条 · 超期滞办 {{ t.overdue }} 件</small>
                  </div>
                  <button
                    type="button"
                    class="ul-urge"
                    :class="{ done: Boolean(system.urgeOf(`TOWN-${t.id}`)) }"
                    @click.stop="urgeTownCcdi(t)"
                  >
                    {{ system.urgeOf(`TOWN-${t.id}`) ? `已催${system.urgeOf(`TOWN-${t.id}`)!.count}` : '督办' }}
                  </button>
                </div>
              </div>
            </div>
          </template>

          <!-- 模块③ 右侧：涉案资金穿透与反复举报 -->
          <template v-else-if="chapter === 2">
            <div class="rail-head">
              <span class="rh-ribbon">涉案资金与高频叠加</span>
              <RouterLink to="/supervision/subsidy" class="rh-more">惠民穿透 <ChevronRight :size="12" /></RouterLink>
            </div>

            <div class="r-block">
              <div class="rb-title"><span>集中整治高危疑点直飞榜</span><small>点击定位到村社</small></div>
              <div class="urg-list">
                <div v-for="item in campaignTopAmountItems" :key="item.id" class="ul-row" @click="flyToRiskFromQueue(item)">
                  <div class="ul-m">
                    <strong>{{ item.title }}</strong>
                    <small>{{ item.town ? townName(item.town) : '县直' }}{{ item.village ? ` · ${item.village}` : '' }} · {{ item.domain }}</small>
                  </div>
                  <span v-if="item.amount" class="ul-tag high num">{{ (item.amount / 10000).toFixed(1) }}万</span>
                  <span v-else class="ul-tag" :class="item.level === 'high' ? 'high' : 'mid'">{{ item.level === 'high' ? '红警' : '橙警' }}</span>
                </div>
              </div>
            </div>

            <div class="r-block">
              <div class="rb-title"><span><Users :size="12" />反复举报与高频叠加对象</span><small>点击智能研判</small></div>
              <div class="key-people no-border">
                <button v-for="p in clues.graph.repeated.slice(0, 5)" :key="p.id" type="button" class="kp-chip" @click="openAiWithSubject(p.label)">
                  {{ p.label }}<em class="num">{{ p.weight }}条</em>
                </button>
              </div>
            </div>

            <div class="r-block">
              <div class="rb-title"><span>整治销号进展与快速入口</span><b class="num save">{{ campaignSummary.confirmed }}/{{ campaignSummary.total }}</b></div>
              <div class="ch-foot-links">
                <RouterLink to="/supervision/assets">农村“三资”台账 ›</RouterLink>
                <RouterLink to="/supervision/subsidy">惠民惠农资金 ›</RouterLink>
                <RouterLink to="/clues/grading">群众信访初筛 ›</RouterLink>
              </div>
            </div>
          </template>

          <!-- 模块④ 右侧：巡察整改销号与招投高危信号 -->
          <template v-else-if="chapter === 3">
            <div class="rail-head">
              <span class="rh-ribbon">巡察整改与招投高危</span>
              <RouterLink to="/inspection/rectify" class="rh-more">整改台账 <ChevronRight :size="12" /></RouterLink>
            </div>

            <div class="r-block">
              <div class="rb-title"><span>巡察反馈问题整改销号</span><small>已销号 {{ inspectOverview.rectified }}/{{ inspectOverview.inspIssues }}</small></div>
              <div class="urg-list">
                <div v-for="item in inspectRectifyList" :key="item.id" class="ul-row" @click="router.push(`/inspection/rectify?id=${encodeURIComponent(item.id)}`)">
                  <div class="ul-m">
                    <strong>{{ item.title }}</strong>
                    <small>{{ item.owner }} · 限 {{ item.deadline.slice(5) }} · {{ item.status }}</small>
                  </div>
                  <button
                    v-if="item.status !== '已销号'"
                    type="button"
                    class="ul-urge"
                    :class="{ done: Boolean(system.urgeOf(item.id)) }"
                    @click.stop="urgeInspIssue(item)"
                  >
                    {{ system.urgeOf(item.id) ? `已催${system.urgeOf(item.id)!.count}` : '催办' }}
                  </button>
                  <span v-else class="ul-tag ok">已销号</span>
                </div>
              </div>
            </div>

            <div class="r-block">
              <div class="rb-title"><span>招投标与公务支出高危线索</span><RouterLink to="/supervision/expense">公务核查 ›</RouterLink></div>
              <div class="dual-list">
                <div v-for="sig in inspectHighSignals" :key="sig.id" class="dl-item" @click="sig.town ? flyToRiskFromQueue(sig) : router.push(sig.to)">
                  <div class="dli-h">
                    <span>{{ sig.domain }} · {{ sig.town ? townName(sig.town) : sig.dept }}</span>
                    <b class="num" :class="sig.level === 'high' ? 'red' : 'ok'">{{ sig.amount ? `${(sig.amount / 10000).toFixed(1)}万` : (sig.level === 'high' ? '高危' : '关注') }}</b>
                  </div>
                  <p>{{ sig.title }}</p>
                </div>
              </div>
            </div>
          </template>

          <!-- 模块⑤ 右侧：涉纪舆情监测与交叉碰撞 -->
          <template v-else>
            <div class="rail-head">
              <span class="rh-ribbon">涉纪舆情与交叉碰撞</span>
              <RouterLink to="/opinion/alerts" class="rh-more">舆情大厅 <ChevronRight :size="12" /></RouterLink>
            </div>

            <div class="r-block">
              <div class="disp-quad">
                <div class="dq-cell red"><b class="num">{{ linkageOverview.pendingTopics }}</b><span>待研判专题</span></div>
                <div class="dq-cell warn"><b class="num">{{ linkageOverview.crossHitCount }}</b><span>跨库碰撞命中</span></div>
                <div class="dq-cell"><b class="num">{{ linkageOverview.activeTopics }}</b><span>活跃涉纪专题</span></div>
                <div class="dq-cell ok"><b class="num">{{ linkageOverview.totalPosts }}</b><span>纳管公开帖文</span></div>
              </div>
            </div>

            <div class="r-block">
              <div class="rb-title"><span>涉纪舆情实时预警专题</span><small>点击进入研判</small></div>
              <div class="dual-list">
                <div v-for="o in opinionAlertList" :key="o.id" class="dl-item" @click="router.push(`/opinion/alerts?id=${o.id}`)">
                  <div class="dli-h">
                    <span><Radio :size="11" />{{ o.townName }} · {{ o.category }}</span>
                    <span class="op-badges">
                      <em v-if="o.crossMatches.length" class="op-cross">碰撞{{ o.crossMatches.length }}</em>
                      <b class="num" :class="o.level === 'high' ? 'red' : 'ok'">{{ o.postCount }}帖</b>
                    </span>
                  </div>
                  <p>{{ o.title }}</p>
                </div>
              </div>
            </div>

            <div class="r-block">
              <div class="ch-foot-links">
                <RouterLink to="/opinion/alerts">涉纪舆情研判 ›</RouterLink>
                <RouterLink to="/clues/linkage">县乡联动调度 ›</RouterLink>
                <RouterLink to="/opinion/reports">舆情专报归档 ›</RouterLink>
              </div>
            </div>
          </template>
        </template>

        <!-- 优先级 3B：日常调度态默认右侧 — 今日督办调度工作台 -->
        <template v-else>
          <div class="rail-head">
            <span class="rh-ribbon">今日督办调度工作台</span>
            <button type="button" class="rh-more" @click="showTownList = true">全部镇街 <ChevronRight :size="12" /></button>
          </div>

          <div class="r-block">
            <div class="rb-title">
              <span>超期督办红榜 ({{ overdueQueue.length }})</span>
              <button type="button" class="rb-act" @click="urgeAllOverdue">批量催办</button>
            </div>
            <div class="urg-list dispatch-scroll scroll-thin">
              <div v-for="u in overdueQueue.slice(0, 5)" :key="u.id" class="ul-row" @click="u.town ? selectTown(u.town) : router.push(u.to)">
                <div class="ul-m">
                  <strong>{{ u.title }}</strong>
                  <small>{{ u.sub }}</small>
                </div>
                <span class="ul-tag high">{{ u.tag }}</span>
                <button type="button" class="ul-urge" :class="{ done: Boolean(system.urgeOf(u.id)) }" @click.stop="urgeItem(u)">
                  {{ system.urgeOf(u.id) ? `已催${system.urgeOf(u.id)!.count}` : '催办' }}
                </button>
              </div>
              <p v-if="!overdueQueue.length" class="ck-empty">当前筛选范围内暂无超期项</p>
            </div>
          </div>

          <div class="r-block">
            <div class="rb-title">
              <span>待研判高危疑点速办</span>
              <small>点击直飞点位</small>
            </div>
            <div class="urg-list">
              <div v-for="item in highPendingQueue.slice(0, 4)" :key="item.id" class="ul-row" @click="flyToRiskFromQueue(item)">
                <div class="ul-m">
                  <strong>{{ item.title }}</strong>
                  <small>{{ item.town ? townName(item.town) : '县直单位' }} · {{ item.domain }}</small>
                </div>
                <span class="ul-tag" :class="item.level === 'high' ? 'high' : 'mid'">{{ item.level === 'high' ? '红警' : '橙警' }}</span>
              </div>
            </div>
          </div>

          <div class="r-block">
            <div class="rb-title">
              <span>涉纪舆情苗头速处</span>
              <RouterLink to="/opinion/alerts">进入舆情 ›</RouterLink>
            </div>
            <div class="dual-list">
              <div v-for="o in opinionAlertList.slice(0, 2)" :key="o.id" class="dl-item" @click="openAiWithSubject(o.entities.villages[0] || o.townName)">
                <div class="dli-h">
                  <span><Radio :size="11" />{{ o.townName }} · {{ o.statusText }}</span>
                  <b class="red">智能研判 ›</b>
                </div>
                <p>{{ o.title }}</p>
              </div>
            </div>
          </div>
        </template>
        </template>
      </aside>

      <!-- 底部中央：极简收折 HUD + 15 镇街/经开区监督态势带 -->
      <section ref="bottomDockRef" class="ck-bottom-dock">
        <div id="cockpit-map-tools" class="ck-map-tools-host" />
        <section class="ck-bottom-strip">
          <TownStrip
            :data="mapHeat"
            :selected="selectedTown"
            :total-override="chapterItems.length"
            :dark="darkScreen"
            @select="onTownStripSelect"
          />
        </section>
      </section>
    </main>

    <!-- 驾驶舱内置 AI 纪检智能助手侧边抽屉（支持全景研判与日常问答） -->
    <AssistantPanel v-model:open="aiOpen" />

    <!-- 驾驶舱内置 Toast 通知提示 -->
    <Toaster />

    <!-- 本期监督态势简报预览与打印/导出弹窗 -->
    <Teleport to="body">
      <div v-if="briefingOpen" class="ck-modal-mask" :class="{ dark: darkScreen }" @click.self="briefingOpen = false">
        <section class="ck-modal" role="dialog" aria-modal="true" aria-label="本期监督态势简报">
          <header class="ck-m-head">
            <div>
              <h3><FileText :size="16" />{{ cockpitReport.title }}</h3>
              <small>{{ businessDateLabel() }} · 夏津县纪委监委智能辅助初稿（疑点不代表认定问题）</small>
            </div>
            <button type="button" class="ck-m-close" aria-label="关闭简报" @click="briefingOpen = false"><X :size="16" /></button>
          </header>
          <div class="ck-m-body scroll-thin">
            <div class="ck-m-summary">
              <strong>一、总体态势</strong>
              <p>{{ cockpitReport.summary }}</p>
            </div>
            <div v-for="sec in cockpitReport.sections.slice(0, 5)" :key="sec.heading" class="ck-m-sec">
              <h4>{{ sec.heading }}</h4>
              <p>{{ sec.text }}</p>
            </div>
            <div class="ck-m-advice">
              <strong>工作建议</strong>
              <ol>
                <li v-for="a in cockpitReport.advice" :key="a">{{ a }}</li>
              </ol>
            </div>
          </div>
          <footer class="ck-m-foot">
            <button type="button" class="ck-m-btn" @click="briefingOpen = false">关闭</button>
            <button type="button" class="ck-m-btn" @click="copyBriefingSpeech"><Copy :size="13" />复制口播讲稿</button>
            <button type="button" class="ck-m-btn" @click="exportBriefingDoc"><FileText :size="13" />导出 Word (.doc)</button>
            <button type="button" class="ck-m-btn" @click="exportBriefingHtml"><Download :size="13" />导出网页版</button>
            <button type="button" class="ck-m-btn pri" @click="printBriefing"><Printer :size="13" />打印 / PDF</button>
          </footer>
        </section>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.cockpit{--header-h:56px;position:relative;height:100dvh;width:100%;overflow:hidden;display:flex;flex-direction:column;background:var(--ck-frame);color:var(--text)}
.cockpit.ck-dark{
  --ck-frame:#090C13;--ck-stage-bg:#0D121C;
  --ck-panel:linear-gradient(160deg,rgba(16,22,35,.90),rgba(10,15,25,.88));
  --ck-panel-solid:#121826;--ck-border:rgba(232,204,154,.24);
  --panel-head:linear-gradient(120deg,#162033,#101726);
  --text:#EEF4FB;--text-2:#CBD6E6;--text-3:#9FB0C7;--text-4:#7B8DA6;
  --line:rgba(255,255,255,.11);--line-2:rgba(220,229,241,.22);--surface:#121826;
  --red-25:rgba(184,28,40,.20);--red-50:rgba(184,28,40,.28);--red-line:rgba(245,139,151,.36);
  --map-hud-bg:rgba(16,22,36,.92);--map-hud-border:rgba(220,229,241,.22);--map-hud-ink:#EEF4FB;
  --risk-high:#FF7B87;--risk-mid:#FFB06C;--ok:#6EE7B7;
  --surface-2:rgba(255,255,255,.06);--surface-3:rgba(255,255,255,.10);
  color:#EEF4FB;
}

/* 顶部单行礼仪通栏（宣瓷玻璃悬浮顶栏 + 雕塑感朱砂鎏金牌匾） */
.ck-head{position:relative;z-index:25;height:56px;flex:none;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:12px;padding:0 16px;background:linear-gradient(180deg,rgba(255,253,249,.96),rgba(248,243,235,.92));border-bottom:1px solid rgba(184,148,112,.26);box-shadow:0 4px 20px rgba(42,24,16,.07),inset 0 1px 0 rgba(255,255,255,.88);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px)}
.ck-dark .ck-head{background:linear-gradient(180deg,rgba(15,21,34,.96),rgba(10,15,26,.92));border-bottom-color:rgba(232,204,154,.22);box-shadow:0 6px 24px rgba(0,0,0,.38),inset 0 1px 0 rgba(255,255,255,.06)}
.ck-head::after{content:"";position:absolute;left:12%;right:12%;bottom:0;height:1px;background:linear-gradient(90deg,transparent 0%,rgba(208,162,92,.58) 50%,transparent 100%);pointer-events:none}
.ck-hl,.ck-hr{display:flex;align-items:center;gap:7px;min-width:0}
.ck-hr{justify-content:flex-end}

.ck-meta-pill{display:inline-flex;align-items:center;gap:5px;height:30px;padding:0 10px;border-radius:9px;background:rgba(255,253,249,.76);border:1px solid rgba(184,148,112,.22);color:var(--text-3);font-size:11px;font-weight:600;white-space:nowrap;letter-spacing:.02em}
.ck-dark .ck-meta-pill{background:rgba(255,255,255,.05);border-color:rgba(232,204,154,.18);color:#9FB0C7}
.mp-dot{width:6px;height:6px;border-radius:50%;background:#1E8E5A;box-shadow:0 0 0 3px rgba(30,142,90,.16);flex:none}
.mp-sep{opacity:.45}

.ck-plaque{position:relative;display:inline-flex;align-items:center;gap:10px;height:40px;padding:0 22px 0 14px;border-radius:11px;background:linear-gradient(135deg,#C41E2A 0%,#9A121D 56%,#7D0E17 100%);color:#FFF9EE;border:1px solid rgba(244,212,148,.48);box-shadow:0 6px 18px rgba(132,16,24,.26),0 1px 3px rgba(60,8,12,.20),inset 0 1px 0 rgba(255,244,214,.36)}
.ck-dark .ck-plaque{background:linear-gradient(135deg,#B81C28 0%,#86111B 60%,#650C14 100%);border-color:rgba(247,217,152,.52);box-shadow:0 6px 22px rgba(0,0,0,.44),inset 0 1px 0 rgba(255,244,214,.28)}
.ck-plaque::after{content:"";position:absolute;left:22px;right:22px;bottom:0;height:2px;border-radius:999px;background:linear-gradient(90deg,transparent,rgba(247,217,152,.92),transparent);animation:plaqueRim 4.4s ease-in-out infinite;pointer-events:none}
.plaque-emblem{width:26px;height:26px;border-radius:7px;display:inline-flex;align-items:center;justify-content:center;background:rgba(255,248,232,.14);border:1px solid rgba(247,217,152,.34);flex:none}
.plaque-title{display:inline-flex;align-items:center;gap:8px;font-size:16px;font-weight:700;letter-spacing:.08em;white-space:nowrap;text-shadow:0 1px 2px rgba(52,6,10,.32)}
.plaque-gem{width:5px;height:5px;border-radius:1px;transform:rotate(45deg);background:linear-gradient(135deg,#FFF3CD,#E5B55C);box-shadow:0 0 6px rgba(247,217,152,.65);flex:none}

.ck-seg{display:inline-flex;padding:2px;border-radius:9px;background:rgba(235,228,218,.78);border:1px solid rgba(184,148,112,.24);box-shadow:inset 0 1px 2px rgba(42,24,16,.05)}
.ck-dark .ck-seg{background:rgba(255,255,255,.06);border-color:rgba(232,204,154,.20)}
.ck-seg button{display:inline-flex;align-items:center;gap:4px;height:28px;padding:0 11px;border-radius:7px;font-size:12px;font-weight:600;color:var(--text-2);transition:all 160ms;white-space:nowrap;cursor:pointer}
.ck-seg button.on{background:linear-gradient(135deg,#C41E2A,#96121C);color:#FFF9EE;box-shadow:0 2px 8px rgba(154,18,29,.28)}
.ck-dark .ck-seg button.on{background:linear-gradient(135deg,#C41E2A,#94121C);color:#FFF8EB}
.seg-dot{font-style:normal;min-width:16px;height:16px;padding:0 4px;border-radius:999px;background:rgba(200,96,26,.16);color:#B85212;font-size:10.5px;font-weight:700;display:inline-flex;align-items:center;justify-content:center}
.ck-seg button.on .seg-dot{background:rgba(255,248,235,.22);color:#FFF8EB}

.ck-btn{position:relative;display:inline-flex;align-items:center;gap:5px;height:32px;padding:0 11px;border-radius:9px;background:rgba(255,253,249,.88);border:1px solid rgba(184,148,112,.25);color:var(--text);font-size:12px;font-weight:600;white-space:nowrap;box-shadow:0 1px 3px rgba(42,24,16,.05),inset 0 1px 0 rgba(255,255,255,.8);transition:all 160ms;cursor:pointer}
.ck-dark .ck-btn{background:rgba(255,255,255,.06);border-color:rgba(232,204,154,.20);box-shadow:none}
.ck-btn:hover,.ck-btn.on{border-color:var(--red-line);color:var(--red);background:var(--red-25)}
.ck-dark .ck-btn:hover,.ck-dark .ck-btn.on{border-color:#F2CF8D;color:#F2CF8D;background:rgba(242,207,141,.14)}
.ck-btn.ai-trigger{background:linear-gradient(135deg,rgba(196,30,42,.08),rgba(214,154,48,.09));border-color:rgba(196,30,42,.26);color:#A81722}
.ck-dark .ck-btn.ai-trigger{background:linear-gradient(135deg,rgba(242,207,141,.15),rgba(184,28,40,.20));border-color:rgba(242,207,141,.42);color:#F2CF8D}
.tool-dot{width:6px;height:6px;border-radius:50%;background:var(--red)}
.ck-dark .tool-dot{background:#F2CF8D}

/* 顶部下拉弹窗（角色视角 / 演示工具箱） */
.ck-role-wrap,.ck-tools-wrap{position:relative}
.ck-pop{position:absolute;top:36px;padding:9px;border-radius:11px;background:var(--ck-panel-solid);border:1px solid var(--ck-border);box-shadow:0 14px 36px rgba(20,12,12,.22);z-index:90;animation:briefFade 160ms var(--ease)}
.role-pop{left:0;width:248px;display:flex;flex-direction:column;gap:4px}
.tools-pop{right:0;width:258px;display:flex;flex-direction:column;gap:6px}
.ck-pop p{display:flex;align-items:center;gap:5px;font-size:11.5px;font-weight:700;color:var(--text-3);padding:2px 4px;margin:0}
.tp-sub{margin-top:4px;padding-top:6px;border-top:1px dashed var(--line)}
.role-pop button{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 8px;border-radius:7px;background:var(--surface-2);border:1px solid transparent;color:var(--text);text-align:left;cursor:pointer}
.role-pop button:hover,.role-pop button.on{border-color:var(--red-line);background:var(--red-25)}
.role-pop strong{display:block;font-size:12.5px}
.role-pop small{display:block;font-size:11px;color:var(--text-3)}
.ck-ok{color:var(--red);flex:none}
.ck-dark .ck-ok{color:#F2CF8D}

.tp-actions{display:flex;flex-direction:column;gap:4px}
.tp-actions button{display:flex;align-items:center;gap:7px;padding:7px 9px;border-radius:7px;background:var(--surface-2);border:1px solid var(--line);color:var(--text);font-size:12px;font-weight:600;text-align:left;cursor:pointer;transition:all 140ms}
.tp-actions button:hover,.tp-actions button.on{border-color:var(--red-line);background:var(--red-25);color:var(--red)}
.ck-dark .tp-actions button:hover,.ck-dark .tp-actions button.on{border-color:#F2CF8D;color:#F2CF8D;background:rgba(242,207,141,.14)}
.tp-themes{display:grid;grid-template-columns:repeat(3,1fr);gap:5px}
.tp-themes button{display:flex;align-items:center;gap:5px;padding:5px 6px;border-radius:6px;font-size:11.5px;background:var(--surface-2);border:1px solid var(--line);color:var(--text);cursor:pointer}
.tp-themes button.on{border-color:var(--red);color:var(--red);font-weight:700}
.tp-themes i{width:12px;height:12px;border-radius:50%;flex:none}

.ck-demo2{display:inline-flex;align-items:center;gap:5px;height:32px;padding:0 12px;border-radius:9px;background:linear-gradient(135deg,#163C3D,#1E4D4E);color:#F0D395;border:1px solid rgba(223,192,125,.65);font-size:12.5px;font-weight:700;cursor:pointer;white-space:nowrap;box-shadow:0 3px 10px rgba(22,60,61,.20);transition:transform 150ms,filter 150ms}
.ck-demo2:hover{filter:brightness(1.08);transform:translateY(-1px)}
.ck-wb{display:inline-flex;align-items:center;gap:5px;height:32px;padding:0 13px;border-radius:9px;background:linear-gradient(135deg,#C41E2A,#96121C);color:#FFF9EE;font-size:12px;font-weight:700;box-shadow:0 3px 10px rgba(154,18,29,.26),inset 0 1px 0 rgba(255,244,214,.28);white-space:nowrap;cursor:pointer;transition:filter 160ms,transform 160ms}
.ck-wb:hover{filter:brightness(1.06);transform:translateY(-1px)}
.ck-icon{width:32px;height:32px;border-radius:9px;display:inline-flex;align-items:center;justify-content:center;background:rgba(255,253,249,.88);border:1px solid rgba(184,148,112,.25);color:var(--text-2);box-shadow:0 1px 3px rgba(42,24,16,.05);transition:all 160ms;flex:none;cursor:pointer}
.ck-dark .ck-icon{background:rgba(255,255,255,.06);border-color:rgba(232,204,154,.20);box-shadow:none}
.ck-icon:hover{border-color:var(--red);color:var(--red);background:var(--red-50)}
.ck-dark .ck-icon:hover{border-color:#F2CF8D;color:#F2CF8D;background:rgba(242,207,141,.14)}

/* 主舞台与全幅居中地图层 */
.ck-stage{position:relative;flex:1;min-height:0;overflow:hidden;background:var(--ck-stage-bg)}
.cockpit.ck-dark .ck-stage::after{content:"";position:absolute;inset:0;z-index:2;pointer-events:none;background:radial-gradient(ellipse 66% 68% at 50% 50%,transparent 54%,rgba(5,9,18,.48) 100%)}
.ck-map-layer{position:absolute;inset:0;z-index:1}

/* 中央顶部 5 KPI + 五章/调度条 + 单行完整研判（宣瓷柔雾玻璃卡片，去重色块压迫感） */
.ck-top-overlay{position:absolute;left:var(--ck-map-left);right:var(--ck-map-right);top:10px;z-index:12;display:flex;flex-direction:column;gap:6px;pointer-events:none;transition:left 320ms var(--ease),right 320ms var(--ease)}
.ck-top-overlay>*{pointer-events:auto}

.ck-kpis{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px}
.ck-kpi{position:relative;overflow:hidden;padding:8px 11px 7px;border-radius:11px;background:linear-gradient(165deg,rgba(255,254,251,.93),rgba(249,245,238,.88));border:1px solid rgba(184,148,112,.26);box-shadow:inset 0 1px 0 rgba(255,255,255,.92),0 6px 18px rgba(38,24,16,.08);display:flex;flex-direction:column;gap:3px;cursor:pointer;transition:transform 180ms var(--ease),border-color 180ms,box-shadow 180ms;backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);font-variant-numeric:tabular-nums}
.ck-dark .ck-kpi{background:linear-gradient(165deg,rgba(19,27,43,.90),rgba(12,18,30,.86));border-color:rgba(232,204,154,.20);box-shadow:inset 0 1px 0 rgba(255,255,255,.07),0 8px 20px rgba(0,0,0,.34)}
.ck-kpi::before{content:"";position:absolute;left:10px;right:10px;top:0;height:2px;border-radius:0 0 999px 999px;background:linear-gradient(90deg,color-mix(in srgb,var(--kpi-tone) 85%,transparent),color-mix(in srgb,var(--kpi-tone) 24%,transparent))}
.ck-kpi:hover{transform:translateY(-2px);border-color:color-mix(in srgb,var(--kpi-tone) 55%,transparent);box-shadow:inset 0 1px 0 rgba(255,255,255,.95),0 10px 24px rgba(32,18,14,.13)}
.ck-kpi.is-alert-red,
.ck-kpi.is-alert-warn{background:linear-gradient(160deg,rgba(224,235,248,.68),rgba(241,246,253,.80));border-color:rgba(176,198,226,.38)}
.ck-dark .ck-kpi.is-alert-red,
.ck-dark .ck-kpi.is-alert-warn{background:linear-gradient(160deg,rgba(26,42,72,.84),rgba(14,23,42,.88));border-color:rgba(116,156,218,.34)}

.k-head{display:flex;align-items:center;gap:5px;font-size:11.5px;color:var(--text-2);font-weight:600;white-space:nowrap}
.k-ic{width:18px;height:18px;border-radius:5px;display:inline-flex;align-items:center;justify-content:center;background:color-mix(in srgb,var(--kpi-tone) 13%,transparent);color:var(--kpi-tone);flex:none}
.k-ar{margin-left:auto;opacity:.45;flex:none;transition:transform 160ms,opacity 160ms}
.ck-kpi:hover .k-ar{opacity:.85;transform:translateX(1px)}
.k-pulse{width:7px;height:7px;border-radius:50%;margin-left:auto;flex:none}
.k-pulse.red{background:#DC2626;box-shadow:0 0 0 0 rgba(220,38,38,.55);animation:kpiPulse 2.2s ease-out infinite}
.k-pulse.warn{background:#D97706;box-shadow:0 0 0 0 rgba(217,119,6,.55);animation:kpiPulse 2.6s ease-out infinite}

.ck-kpi strong{font-size:23px;line-height:1.14;font-weight:800;color:var(--text);letter-spacing:-.02em}
.ck-kpi strong small{font-size:11.5px;font-weight:500;color:var(--text-3);margin-left:2px;font-family:var(--font)}
.k-val-red{color:#C91519 !important}
.k-val-warn{color:#C8601A !important}
.k-val-ok{color:#1E754F !important}
.ck-dark .k-val-red{color:#FCA5A5 !important}
.ck-dark .k-val-warn{color:#FDBA74 !important}
.ck-dark .k-val-ok{color:#6EE7B7 !important}

.k-sub{font-size:11px;color:var(--text-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.k-sub-split{display:flex;align-items:center;justify-content:space-between;gap:4px;font-size:11px;color:var(--text-3)}
.k-dept-btn{padding:0 5px;height:17px;border-radius:4px;background:var(--red-25);border:1px solid var(--red-line);color:var(--red);font-size:10.5px;font-weight:700;cursor:pointer;white-space:nowrap}
.k-dept-btn:hover,.k-dept-btn.on{background:var(--red);color:#fff}
.ck-dark .k-dept-btn{background:rgba(242,207,141,.16);border-color:rgba(242,207,141,.36);color:#F2CF8D}

/* 五章叙事条 */
.ck-chapters{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px}
.ck-chapters button{position:relative;overflow:hidden;height:28px;border-radius:7px;background:var(--ck-panel);border:1px solid var(--ck-border);color:var(--text-2);font-size:12px;font-weight:600;transition:all 160ms;box-shadow:0 2px 8px rgba(0,0,0,.06);backdrop-filter:blur(10px);cursor:pointer}
.ck-chapters button:hover{color:var(--text);border-color:var(--red-line)}
.ck-chapters button.on{background:linear-gradient(135deg,var(--ck-plaque-start),var(--ck-plaque-end));color:#FFF8EB;border-color:var(--ck-plaque-rim);box-shadow:0 4px 12px rgba(140,16,24,.26)}
.ch-prog{position:absolute;left:0;bottom:0;height:2.5px;width:100%;background:#F7D998;transform-origin:left center;animation:tourFill 6s linear forwards}

/* 日常调度筛选条（紧凑单行防折字） */
.ck-dispatch-bar{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:3px 7px;height:30px;border-radius:7px;background:var(--ck-panel);border:1px solid var(--ck-border);box-shadow:0 2px 8px rgba(0,0,0,.07);backdrop-filter:blur(10px);overflow-x:auto;scrollbar-width:none}
.ck-dispatch-bar::-webkit-scrollbar{display:none}
.db-group{display:inline-flex;align-items:center;gap:2.5px;flex:none}
.db-lbl{display:inline-flex;align-items:center;gap:2px;font-size:10.5px;font-weight:700;color:var(--text-3);margin-right:1px;white-space:nowrap}
.db-group button{height:22px;padding:0 6px;border-radius:5px;font-size:11px;font-weight:600;color:var(--text-2);background:var(--surface-2);cursor:pointer;transition:all 140ms;white-space:nowrap;flex:none}
.db-group button:hover{color:var(--text)}
.db-group button.on{background:var(--red);color:#fff}
.db-urge-all{display:inline-flex;align-items:center;gap:3px;height:22px;padding:0 8px;border-radius:5px;background:linear-gradient(135deg,#D97706,#B45309);color:#fff;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;flex:none}
.db-urge-all:hover{filter:brightness(1.08)}

/* 专题研判条 */
.ck-brief{display:flex;align-items:center;gap:8px;height:28px;padding:0 9px;border-radius:7px;background:var(--ck-panel);border:1px solid var(--ck-border);font-size:12px;color:var(--text-2);box-shadow:0 2px 8px rgba(0,0,0,.06);backdrop-filter:blur(10px)}
.cb-tag{display:inline-flex;align-items:center;gap:4px;padding:1px 7px;border-radius:4px;background:var(--red-50);color:var(--red);font-size:11.5px;font-weight:700;flex:none}
.ck-dark .cb-tag{background:rgba(242,207,141,.16);color:#F2CF8D}
.ck-brief p{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin:0}
.cb-chip{display:inline-flex;align-items:center;gap:3px;padding:1px 7px;border-radius:4px;background:var(--red);color:#fff;font-size:11.5px;font-weight:600;flex:none;cursor:pointer}
.cb-clear{font-size:11.5px;color:var(--text-3);font-weight:600;flex:none;cursor:pointer}
.cb-clear:hover{color:var(--red)}
.cb-report{display:inline-flex;align-items:center;gap:3px;height:20px;padding:0 7px;border-radius:4px;background:var(--surface-2);border:1px solid var(--ck-border);color:var(--red);font-size:11px;font-weight:700;flex:none;cursor:pointer}
.cb-report:hover{background:var(--red);color:#fff;border-color:var(--red)}
.ck-dark .cb-report{color:#F2CF8D;border-color:rgba(242,207,141,.3)}
.cb-tour-nav{display:inline-flex;align-items:center;gap:2px;flex:none}
.cb-tour-nav button{width:20px;height:20px;border-radius:4px;display:inline-flex;align-items:center;justify-content:center;background:var(--surface-3);color:var(--text-2);cursor:pointer}
.cb-tour-nav button:hover{background:var(--red);color:#fff}

/* 左右悬浮宣瓷面板（移除覆盖整幅 WebGL 画布的 14px 高耗能实时毛玻璃，以通透宣纸微渐层保丝滑 60fps） */
.ck-rail{position:absolute;top:10px;bottom:10px;z-index:12;display:flex;flex-direction:column;gap:7px;padding:9px 11px;border-radius:11px;background:linear-gradient(180deg,rgba(255,253,249,.97),rgba(251,247,240,.95));border:1px solid var(--ck-border);box-shadow:0 10px 28px rgba(24,14,12,.14);overflow-y:auto;transition:transform 320ms var(--ease),opacity 260ms}
.cockpit.ck-dark .ck-rail{background:linear-gradient(180deg,rgba(14,21,36,.96),rgba(11,17,30,.95))}
.ck-left{left:14px;width:288px}
.ck-right{right:14px;width:304px}

/* 纯图大屏模式 */
.cockpit.pure-map .ck-left{transform:translateX(-115%);opacity:0;pointer-events:none}
.cockpit.pure-map .ck-right{transform:translateX(115%);opacity:0;pointer-events:none}
.cockpit.pure-map .ck-top-overlay,.cockpit.pure-map .ck-bottom-strip{left:var(--ck-map-left);right:var(--ck-map-right)}

.rail-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:6px;border-bottom:1px solid var(--line);flex:none}
.rh-ribbon{display:inline-flex;align-items:center;height:23px;padding:0 11px;border-radius:4px 12px 12px 4px;background:linear-gradient(135deg,var(--ck-plaque-start),var(--ck-plaque-end));color:#FFF8EB;font-size:12px;font-weight:700;letter-spacing:.04em}
.rh-more{display:inline-flex;align-items:center;gap:2px;font-size:12px;color:var(--red);font-weight:600;cursor:pointer}
.ck-dark .rh-more{color:#F2CF8D}
.rh-live{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;color:var(--ok);font-weight:600}
.rh-live i{width:6px;height:6px;border-radius:50%;background:var(--ok)}

.r-block{display:flex;flex-direction:column;gap:5px;padding-bottom:7px;border-bottom:1px dashed var(--line)}
.r-block:last-child{border-bottom:0;padding-bottom:0}
.pf-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px}
.pf-grid div{padding:5px 7px;border-radius:7px;background:var(--surface-2);border:1px solid var(--line);display:flex;flex-direction:column}
.pf-grid strong{font-size:12.5px;font-weight:800;color:var(--red);line-height:1.25}
.ck-dark .pf-grid strong{color:#F2CF8D}
.pf-grid span{font-size:11px;color:var(--text-2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

.rb-title{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:12px;font-weight:700;color:var(--text)}
.rb-title span{display:inline-flex;align-items:center;gap:4px}
.rb-title a,.rb-title small,.rb-act{font-size:11.5px;font-weight:600;color:var(--text-3)}
.rb-title a,.rb-act{color:var(--red);cursor:pointer}
.ck-dark .rb-title a,.ck-dark .rb-act{color:#F2CF8D}
.scope-tag{font-style:normal;font-size:10px;font-weight:600;padding:0 5px;border-radius:3px;background:var(--surface-3);color:var(--text-3);margin-left:4px}

.mini-donut{display:flex;align-items:center;gap:9px}
.arc-btn{cursor:pointer;transform-origin:40px 40px;transition:opacity 200ms,transform 220ms var(--ease)}
.arc-btn:hover{transform:scale(1.045)}
.md-val{font-size:15px;font-weight:800;fill:var(--text)}
.md-lbl{font-size:9px;fill:var(--text-3)}
.mini-donut ul{flex:1;min-width:0;display:flex;flex-direction:column;gap:2.5px;margin:0;padding:0;list-style:none}
.mini-donut li{display:flex;align-items:center;gap:5px;font-size:12px;color:var(--text-2);padding:1px 4px;border-radius:4px;cursor:pointer;transition:background 150ms,opacity 150ms}
.mini-donut li:hover,.mini-donut li.on{background:var(--red-25);color:var(--text);font-weight:600}
.mini-donut li.dim{opacity:.42}
.mini-donut li i{width:7px;height:7px;border-radius:2px;flex:none}
.mini-donut li span{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mini-donut li b{color:var(--text);font-weight:700}
.mini-donut li small{width:26px;text-align:right;color:var(--text-3);font-size:11.5px}

.camp-list{display:flex;flex-direction:column;gap:5px}
.camp-item{display:flex;flex-direction:column;gap:2.5px;width:100%;text-align:left}
.camp-item.btn-reset{cursor:pointer;padding:2px 4px;border-radius:5px}
.camp-item.btn-reset:hover,.camp-item.btn-reset.on{background:var(--red-25)}
.ci-top{display:flex;justify-content:space-between;font-size:12px;color:var(--text-2)}
.ci-top b{color:var(--text);font-size:11.5px}
.ci-bar{height:6px;border-radius:3px;background:color-mix(in srgb,var(--text-3) 18%,var(--surface-2));overflow:hidden}
.ci-bar i{position:relative;display:block;height:100%;border-radius:3px;overflow:hidden;transition:width 460ms var(--ease)}
.ci-bar i::after,.tr-bar i::after{content:"";position:absolute;inset:0;width:45%;background:linear-gradient(90deg,transparent,rgba(255,248,225,.36),transparent);animation:barSheen 5.2s ease-in-out infinite}

.t-rank{display:flex;flex-direction:column;gap:4px;margin:0;padding:0;list-style:none}
.t-rank li{display:grid;grid-template-columns:16px 84px 1fr 40px;align-items:center;gap:6px;font-size:12px;padding:2.5px 4px;border-radius:5px;cursor:pointer;transition:background 150ms}
.t-rank.disp-rank li{grid-template-columns:16px 1fr auto}
.t-rank li:hover,.t-rank li.on{background:var(--red-25)}
.tr-no{width:16px;height:16px;border-radius:4px;background:var(--surface-3);font-size:11px;display:flex;align-items:center;justify-content:center;font-weight:700;color:var(--text-2)}
.t-rank li:nth-child(-n+3) .tr-no{background:var(--red);color:#fff}
.tr-nm{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600}
.tr-bar{height:6px;border-radius:3px;background:color-mix(in srgb,var(--text-3) 18%,var(--surface-2));overflow:hidden}
.tr-bar i{position:relative;display:block;height:100%;border-radius:3px;background:#E5BD54;overflow:hidden;transition:width 460ms var(--ease)}
.tr-bar i.high{background:var(--risk-high)}.tr-bar i.mid{background:var(--risk-mid)}
.t-rank b{text-align:right;font-size:12px;color:var(--text-2)}

.dr-tags{display:inline-flex;align-items:center;gap:4px}
.dr-ov{font-style:normal;padding:1px 5px;border-radius:4px;background:rgba(220,38,38,.14);color:var(--risk-high);font-size:11px;font-weight:700}
.dr-pd{font-style:normal;padding:1px 5px;border-radius:4px;background:var(--surface-3);color:var(--text-2);font-size:11px;font-weight:600}

.disp-quad{display:grid;grid-template-columns:repeat(2,1fr);gap:5px}
.dq-cell{padding:7px 8px;border-radius:7px;background:var(--surface-2);border:1px solid var(--line);display:flex;align-items:baseline;justify-content:space-between}
.dq-cell b{font-size:18px;font-weight:800;color:var(--text)}
.dq-cell span{font-size:11px;color:var(--text-3)}
.dq-cell.red b{color:var(--risk-high)}
.dq-cell.warn b{color:var(--risk-mid)}
.dq-cell.ok b{color:var(--ok)}

.ai-box .save{color:var(--red);font-size:12px}
.ck-dark .ai-box .save{color:#F2CF8D}
.ai-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:4px}
.ai-grid div{padding:5px 3px;border-radius:6px;background:var(--surface-2);border:1px solid var(--line);text-align:center}
.ai-grid strong{display:block;font-size:14px;font-weight:800;color:var(--text)}
.ai-grid span{font-size:10.5px;color:var(--text-2)}
.key-people{display:flex;align-items:center;flex-wrap:wrap;gap:4px;margin-top:3px;padding-top:4px;border-top:1px dashed var(--line)}
.kp-lbl{display:inline-flex;align-items:center;gap:3px;font-size:10.5px;color:var(--text-3);font-weight:600}
.kp-chip{display:inline-flex;align-items:center;gap:3px;height:20px;padding:0 6px;border-radius:999px;background:var(--red-25);border:1px solid var(--red-line);color:var(--red);font-size:10.5px;font-weight:700;cursor:pointer;transition:all 140ms}
.kp-chip:hover{background:var(--red);color:#fff}
.kp-chip em{font-style:normal;opacity:.85}
.ck-dark .kp-chip{background:rgba(242,207,141,.14);border-color:rgba(242,207,141,.34);color:#F2CF8D}
.ck-dark .kp-chip:hover{background:#F2CF8D;color:#121826}

/* 右侧闭环仪表 + 8周趋势 + 急办与双签 */
.gauge-row{display:flex;align-items:center;gap:10px;padding:4px 6px;border-radius:8px;background:var(--surface-2);border:1px solid var(--line)}
.g-bg{stroke:var(--surface-3)}
.g-fg{stroke:var(--ok)}
.g-val{font-size:14px;font-weight:800;fill:var(--text)}
.g-info strong{display:block;font-size:12px;color:var(--text)}
.g-info span{display:block;font-size:11.5px;color:var(--text-2)}
.g-info small{font-size:11px;color:var(--text-3)}

.tri-stat{display:grid;grid-template-columns:repeat(3,1fr);gap:5px}
.tri-stat a,.tri-stat button{padding:5px 4px;border-radius:7px;background:var(--surface-2);border:1px solid var(--line);text-align:center;cursor:pointer;transition:border-color 150ms,background 150ms}
.tri-stat a:hover,.tri-stat button:hover{border-color:var(--red-line);background:var(--red-25)}
.tri-stat b{display:block;font-size:16px;line-height:1.15;font-weight:800}
.tri-stat span{font-size:11px;color:var(--text-3)}
.c-mid{color:var(--risk-mid)}.c-red{color:var(--risk-high)}.c-ok{color:var(--ok)}

.spark-wrap{padding:6px 8px;border-radius:7px;background:var(--surface-2);border:1px solid var(--line)}
.sp-h{display:flex;justify-content:space-between;font-size:11px;color:var(--text-3);margin-bottom:2px}
.sp-h i{display:inline-block;width:8px;height:2px;vertical-align:middle;margin:0 2px 0 6px}
.sp-h .s1{background:var(--chart-1,#C91519)}.sp-h .s2{background:var(--chart-2,#DF792B)}
.spark{width:100%;height:42px;display:block}
.sp-area{fill:var(--chart-1,#C91519);opacity:.13}
.sp-l1{fill:none;stroke:var(--chart-1,#C91519);stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.sp-l2{fill:none;stroke:var(--chart-2,#DF792B);stroke-width:1.5;stroke-dasharray:3 3;stroke-linecap:round}

.urg-list{display:flex;flex-direction:column;gap:5px}
.dispatch-scroll{max-height:215px;overflow-y:auto;padding-right:2px}
.ul-row{display:flex;align-items:center;gap:6px;padding:6px 8px;border-radius:7px;background:var(--surface-2);border:1px solid var(--line);cursor:pointer;transition:border-color 150ms,background 150ms}
.ul-row:hover{border-color:var(--red-line);background:var(--red-25)}
.ul-m{flex:1;min-width:0}
.ul-m strong{display:block;font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--text)}
.ul-m small{display:block;font-size:11px;color:var(--text-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ul-tag{font-size:10.5px;font-weight:700;padding:1px 5px;border-radius:4px;flex:none;white-space:nowrap}
.ul-tag.high{background:rgba(220,38,38,.14);color:var(--risk-high)}
.ul-tag.mid{background:rgba(234,88,12,.14);color:var(--risk-mid)}
.ul-tag.ok{background:rgba(35,120,83,.14);color:var(--ok)}
.town-health-list{max-height:390px;overflow-y:auto;padding-right:2px}
.town-health-list li{grid-template-columns:16px 1fr auto}
.th-dom{display:block;font-size:10.5px;font-weight:500;color:var(--text-3)}
.th-cnt{font-style:normal;padding:1px 6px;border-radius:4px;font-size:11px;font-weight:700;background:var(--surface-3);color:var(--text-2)}
.th-cnt.high{background:rgba(220,38,38,.14);color:var(--risk-high)}
.th-cnt.mid{background:rgba(234,88,12,.14);color:var(--risk-mid)}
.th-cnt.low{background:rgba(202,138,4,.14);color:#A16207}
.th-cnt.none{background:rgba(35,120,83,.12);color:var(--ok)}
.tri-stat>div{padding:5px 4px;border-radius:7px;background:var(--surface-2);border:1px solid var(--line);text-align:center}
.split-meter{height:6px;border-radius:999px;background:rgba(217,119,6,.24);overflow:hidden;margin-top:2px}
.split-meter .sm-town{display:block;height:100%;background:linear-gradient(90deg,#C91519,#DF792B);border-radius:999px}
.split-note{display:flex;justify-content:space-between;gap:6px;font-size:11px;color:var(--text-3)}
.split-note b{color:var(--text)}
.insp-cov-card{padding:8px 9px;border-radius:8px;background:var(--surface-2);border:1px solid var(--line);display:flex;flex-direction:column;gap:6px}
.ic-head,.ic-foot{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11.5px;color:var(--text-2)}
.ic-head strong{color:var(--text);font-size:12px}
.ic-foot{font-size:11px;color:var(--text-3)}
.ic-foot a{color:var(--red);font-weight:600}
.ck-dark .ic-foot a{color:#F2CF8D}
.key-people.no-border{margin-top:0;padding-top:0;border-top:0}
.ch-foot-links{display:flex;flex-wrap:wrap;gap:5px}
.ch-foot-links a{flex:1 0 auto;text-align:center;padding:5px 7px;border-radius:6px;background:var(--surface-2);border:1px solid var(--line);font-size:11px;font-weight:600;color:var(--red);transition:all 140ms}
.ch-foot-links a:hover{background:var(--red);border-color:var(--red);color:#FFF8EB}
.ck-dark .ch-foot-links a{color:#F2CF8D}
.ck-dark .ch-foot-links a:hover{background:#F2CF8D;color:#121826}
.op-badges{display:inline-flex;align-items:center;gap:4px}
.op-cross{font-style:normal;padding:0 5px;border-radius:4px;background:rgba(220,38,38,.14);color:var(--risk-high);font-size:10px;font-weight:700}
.ul-urge{height:22px;padding:0 7px;border-radius:5px;background:rgba(217,119,6,.15);border:1px solid rgba(217,119,6,.36);color:#B45309;font-size:11px;font-weight:700;flex:none;cursor:pointer;transition:all 140ms}
.ul-urge:hover{background:#D97706;color:#fff}
.ul-urge.done{background:rgba(35,120,83,.14);border-color:rgba(35,120,83,.32);color:#15803D}
.ck-dark .ul-urge{color:#FDBA74}
.ck-dark .ul-urge.done{color:#6EE7B7}

.dual-head{display:flex;align-items:center;justify-content:space-between;gap:6px}
.dh-tabs{display:inline-flex;gap:4px}
.dh-tabs button{height:22px;padding:0 8px;border-radius:5px;font-size:11.5px;font-weight:600;color:var(--text-2);background:var(--surface-3);cursor:pointer}
.dh-tabs button.on{background:var(--red);color:#fff}
.dual-head a{font-size:11.5px;color:var(--red);font-weight:600}
.ck-dark .dual-head a{color:#F2CF8D}
.dual-list{display:flex;flex-direction:column;gap:5px}
.dl-item{padding:6px 8px;border-radius:7px;background:var(--surface-2);border:1px solid var(--line);cursor:pointer;transition:border-color 150ms,background 150ms}
.dl-item:hover{border-color:var(--red-line);background:var(--red-25)}
.dli-h{display:flex;justify-content:space-between;align-items:center;font-size:11px;color:var(--text-3);margin-bottom:2px}
.dli-h span{display:inline-flex;align-items:center;gap:3px}
.dli-h b.red{color:var(--risk-high)}.dli-h b.ok{color:var(--ok)}
.dl-item p{margin:0;font-size:12px;color:var(--text);line-height:1.4;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.ck-empty{margin:0;padding:12px 6px;font-size:12px;color:var(--text-3);text-align:center}

.issue-rail{padding:0;overflow:hidden;z-index:30;background:var(--surface);display:flex;flex-direction:column}
.issue-rail>*{flex:1;min-height:0}

/* 简报弹窗 */
.ck-modal-mask{position:fixed;inset:0;z-index:320;background:rgba(16,12,12,.52);backdrop-filter:blur(4px);display:grid;place-items:center;padding:20px}
.ck-modal{width:min(700px,100%);max-height:84vh;background:#FFFDF9;color:#261E1D;border:1px solid rgba(184,28,40,.28);border-radius:14px;box-shadow:0 24px 60px rgba(0,0,0,.32);display:flex;flex-direction:column;overflow:hidden}
.ck-modal-mask.dark .ck-modal{background:#121826;color:#EEF4FB;border-color:rgba(242,207,141,.32)}
.ck-m-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:14px 18px;border-bottom:1px solid rgba(0,0,0,.08);background:linear-gradient(120deg,rgba(184,28,40,.08),rgba(202,138,4,.06))}
.ck-modal-mask.dark .ck-m-head{border-color:rgba(255,255,255,.1);background:linear-gradient(120deg,rgba(184,28,40,.18),rgba(242,207,141,.08))}
.ck-m-head h3{display:flex;align-items:center;gap:7px;margin:0;font-size:16px;color:#B81C28}
.ck-modal-mask.dark .ck-m-head h3{color:#F2CF8D}
.ck-m-head small{display:block;font-size:12px;opacity:.72;margin-top:3px}
.ck-m-close{width:30px;height:30px;border-radius:7px;display:grid;place-items:center;cursor:pointer}
.ck-m-close:hover{background:rgba(0,0,0,.08)}
.ck-m-body{padding:16px 18px;overflow-y:auto;display:flex;flex-direction:column;gap:12px;font-size:13px;line-height:1.7}
.ck-m-summary,.ck-m-advice{padding:11px 13px;border-radius:9px;background:rgba(184,28,40,.05);border:1px solid rgba(184,28,40,.14)}
.ck-modal-mask.dark .ck-m-summary,.ck-modal-mask.dark .ck-m-advice{background:rgba(255,255,255,.04);border-color:rgba(255,255,255,.1)}
.ck-m-summary p,.ck-m-sec p{margin:4px 0 0}
.ck-m-sec h4{margin:0;font-size:13.5px;color:#9E121B}
.ck-modal-mask.dark .ck-m-sec h4{color:#F2CF8D}
.ck-m-advice ol{margin:6px 0 0;padding-left:18px}
.ck-m-foot{display:flex;justify-content:flex-end;gap:8px;padding:12px 18px;border-top:1px solid rgba(0,0,0,.08)}
.ck-modal-mask.dark .ck-m-foot{border-color:rgba(255,255,255,.1)}
.ck-m-btn{display:inline-flex;align-items:center;gap:5px;height:34px;padding:0 14px;border-radius:8px;background:rgba(0,0,0,.06);border:1px solid rgba(0,0,0,.12);color:inherit;font-size:12.5px;font-weight:600;cursor:pointer}
.ck-modal-mask.dark .ck-m-btn{background:rgba(255,255,255,.08);border-color:rgba(255,255,255,.16)}
.ck-m-btn.pri{background:linear-gradient(135deg,#C91519,#96111B);border-color:transparent;color:#FFF8EB}

/* 角色专属工作台卡片 */
.role-work-card{background:linear-gradient(155deg,rgba(255,250,242,.92),rgba(252,244,234,.86));border:1px solid rgba(184,28,40,.22);border-radius:10px;padding:9px 10px;display:flex;flex-direction:column;gap:7px}
.role-work-card .rb-title{gap:6px;white-space:nowrap}
.role-work-card .rb-title>span{white-space:nowrap;flex-shrink:0}
.role-work-card .rb-title>small{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:10.5px}
.cockpit.is-dark .role-work-card{background:linear-gradient(155deg,rgba(24,33,52,.9),rgba(16,24,40,.88));border-color:rgba(242,207,141,.28)}
.rw-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}
.rw-st{padding:5px 4px;border-radius:7px;background:rgba(255,255,255,.72);border:1px solid rgba(0,0,0,.06);text-align:center;display:flex;flex-direction:column;gap:1px}
.cockpit.is-dark .rw-st{background:rgba(255,255,255,.05);border-color:rgba(255,255,255,.08)}
.rw-st b{font-size:14px;line-height:1.15;color:#261E1D}
.cockpit.is-dark .rw-st b{color:#F1F5FA}
.rw-st.red b{color:#C91519}.cockpit.is-dark .rw-st.red b{color:#FCA5A5}
.rw-st.warn b{color:#C8601A}.cockpit.is-dark .rw-st.warn b{color:#FDBA74}
.rw-st.ok b{color:#1E7A52}.cockpit.is-dark .rw-st.ok b{color:#6EE7B7}
.rw-st span{font-size:10px;color:var(--text-3);white-space:nowrap}
.rw-list{display:flex;flex-direction:column;gap:4px}
.rw-item{width:100%;display:flex;align-items:center;justify-content:space-between;gap:6px;padding:5px 7px;border-radius:7px;background:rgba(255,255,255,.68);border:1px solid rgba(0,0,0,.06);text-align:left;cursor:pointer;transition:border-color 150ms,background 150ms}
.rw-item:hover{border-color:rgba(184,28,40,.38);background:#FFFDF9}
.cockpit.is-dark .rw-item{background:rgba(255,255,255,.04);border-color:rgba(255,255,255,.08);color:#E5EDF8}
.cockpit.is-dark .rw-item:hover{border-color:rgba(242,207,141,.42);background:rgba(255,255,255,.08)}
.rw-im{min-width:0;flex:1;display:flex;flex-direction:column;gap:1px}
.rw-im strong{font-size:11.5px;font-weight:600;color:inherit;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rw-im small{font-size:10px;color:var(--text-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rw-tag{flex:none;font-style:normal;font-size:10px;font-weight:700;padding:1px 5px;border-radius:4px;white-space:nowrap}
.rw-tag.red{background:rgba(201,21,25,.12);color:#B81C28}
.rw-tag.warn{background:rgba(200,96,26,.14);color:#B45309}
.rw-tag.ok{background:rgba(35,120,83,.13);color:#1E7A52}
.cockpit.is-dark .rw-tag.red{background:rgba(239,68,68,.22);color:#FCA5A5}
.cockpit.is-dark .rw-tag.warn{background:rgba(245,158,11,.22);color:#FDBA74}
.cockpit.is-dark .rw-tag.ok{background:rgba(34,197,94,.20);color:#86EFAC}
.rw-links{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px}
.rw-link{display:inline-flex;align-items:center;justify-content:center;gap:2px;height:24px;border-radius:6px;background:rgba(184,28,40,.08);border:1px solid rgba(184,28,40,.16);color:#9E121B;font-size:10.5px;font-weight:600;text-decoration:none;white-space:nowrap;transition:background 150ms}
.rw-link:hover{background:rgba(184,28,40,.15)}
.cockpit.is-dark .rw-link{background:rgba(242,207,141,.10);border-color:rgba(242,207,141,.24);color:#F2CF8D}
.cockpit.is-dark .rw-link:hover{background:rgba(242,207,141,.18)}
.rw-towns{display:flex;flex-direction:column;gap:5px;padding-top:6px;border-top:1px dashed rgba(184,28,40,.16)}
.cockpit.is-dark .rw-towns{border-top-color:rgba(242,207,141,.18)}
.rw-towns-h{display:flex;align-items:center;justify-content:space-between;font-size:10.5px;font-weight:700;color:var(--text-2)}
.cockpit.is-dark .rw-towns-h{color:#CBD5E1}
.rw-towns-h button{font-size:10.5px;font-weight:600;color:#B81C28;cursor:pointer}
.cockpit.is-dark .rw-towns-h button{color:#F2CF8D}
.rw-town-grid{display:grid;grid-template-columns:1fr;gap:4px;max-height:176px;overflow-y:auto;padding-right:2px}
.rw-town-pill{display:flex;align-items:center;justify-content:space-between;gap:6px;height:26px;padding:0 9px;border-radius:6px;background:rgba(255,255,255,.76);border:1px solid rgba(0,0,0,.07);font-size:11.5px;color:#261E1D;cursor:pointer;transition:all 140ms;min-width:0}
.rw-town-pill>span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1;text-align:left;font-weight:500}
.rw-town-pill>b{font-size:11px;font-weight:700;flex:none;color:var(--text-3)}
.rw-town-pill .rwt-dot{width:5px;height:5px;border-radius:50%;flex:none;background:#237853}
.rw-town-pill.high .rwt-dot{background:#DC2626}
.rw-town-pill.high>b{color:#C91519}
.rw-town-pill.mid .rwt-dot{background:#EA580C}
.rw-town-pill.mid>b{color:#C8601A}
.rw-town-pill.low .rwt-dot{background:#CA8A04}
.rw-town-pill:hover,.rw-town-pill.on{border-color:rgba(184,28,40,.45);background:#FFF5F2;color:#9E121B}
.cockpit.is-dark .rw-town-pill{background:rgba(255,255,255,.05);border-color:rgba(255,255,255,.08);color:#DCE6F4}
.cockpit.is-dark .rw-town-pill.high>b{color:#FCA5A5}
.cockpit.is-dark .rw-town-pill.mid>b{color:#FDBA74}
.cockpit.is-dark .rw-town-pill:hover,.cockpit.is-dark .rw-town-pill.on{border-color:rgba(242,207,141,.5);background:rgba(242,207,141,.14);color:#FFF8EB}

.cb-text{animation:briefFade 260ms var(--ease)}
@keyframes plaqueRim{0%,100%{opacity:.42}50%{opacity:1}}
@keyframes barSheen{0%,55%{transform:translateX(-140%)}100%{transform:translateX(280%)}}
@keyframes briefFade{from{opacity:0;transform:translateY(3px)}to{opacity:1;transform:none}}
@keyframes tourFill{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@keyframes kpiPulse{0%{box-shadow:0 0 0 0 rgba(220,38,38,.55)}75%{box-shadow:0 0 0 6px rgba(220,38,38,0)}100%{box-shadow:0 0 0 0 rgba(220,38,38,0)}}
@media(prefers-reduced-motion:reduce){.ck-plaque::after,.ci-bar i::after,.tr-bar i::after,.cb-text,.k-pulse{animation:none}}
</style>
