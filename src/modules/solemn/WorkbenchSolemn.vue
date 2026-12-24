<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  LayoutDashboard, ClipboardList, Inbox, ShieldAlert, Scale, History,
  MonitorPlay, Sparkles, Sun, Moon, Search, BellRing, CheckCircle2,
  ArrowRight, ArrowUpRight, FilePlus2, Map, Clock, Users,
  FileSearch, Landmark, Layers, AlertTriangle, Check, X,
  RotateCcw, Undo2, Printer, CalendarClock, Radio,
} from 'lucide-vue-next'
import BrandMark from '@/app/BrandMark.vue'
import AssistantPanel from '@/app/AssistantPanel.vue'
import Toaster from '@/app/Toaster.vue'
import { dossierRequest, requestDossier } from '@/app/useDossierAgent'
import { toast } from '@/app/toast'
import { roles } from '@/app/permissions'
import { useSystemStore } from '@/stores/system'
import { useCluesStore } from '@/stores/clues'
import { useSupervisionStore } from '@/stores/supervision'
import { useInspectionStore } from '@/stores/inspection'
import { useCasesStore } from '@/stores/cases'
import { useOpinionStore } from '@/stores/opinion'
import { useRiskStore, domainColors } from '@/stores/risk'
import { useBankFlowStore } from '@/stores/bankflow'
import { useArchiveStore } from '@/stores/outreach'
import { towns, townName, xiajinProfile } from '@/mock/geo'
import { addDays, taskTimeState } from '@/engines/deadline'
import { today, businessDateLabel } from '@/stores/persist'
import type { RoleKey } from '@/types'
import type { Channel } from '@/mock/clues'
import {
  fourFormsData, liveDispatches, bankflowAlerts,
  caseStageNames, caseEnrichFallback, inspectionRounds, reformCases,
} from './solemn-mock'

const router = useRouter()
const system = useSystemStore()
const clues = useCluesStore()
const sup = useSupervisionStore()
const insp = useInspectionStore()
const cs = useCasesStore()
const opinion = useOpinionStore()
const risk = useRiskStore()
useBankFlowStore(); useArchiveStore()

// ── 独立「清风鄃城」管理工作台（完全隔离于原版 /home/dashboard） ─────────
type WbTab = 'overview' | 'opinion' | 'tasks' | 'clues' | 'campaign' | 'cases' | 'audit'
const activeTab = ref<WbTab>('overview')
const opinionFilter = ref<'all' | 'pending' | 'high' | 'handled'>('all')
const themeStyle = ref<'celadon' | 'parchment'>('celadon')
const aiOpen = ref(false)
const searchQuery = ref('')
const taskFilter = ref<'all' | 'doing' | 'overdue' | 'done'>('all')
const clueFilter = ref<'all' | 'overdue' | 'highValue'>('all')
const completeTaskId = ref<string | null>(null)
const completeResult = ref('已核实相关台账与银行流水，形成初核报告并按程序归档。')
const completeEvidence = ref<string[]>(['核查笔录', '银行流水回单'])
const resetOpen = ref(false)
const urgeLetterData = ref<{ id: string; code: string; town: string; target: string; count: number; date: string } | null>(null)
const intakeOpen = ref(false)
const intakeTown = ref('qinghe')
const intakeVillage = ref('张法寺村')
const intakeAccused = ref('')
const intakeIssue = ref('')
const intakeChannel = ref<Channel>('来信')
const clueDispoId = ref<string | null>(null)
const clueDispoNote = ref('经初步核实，问题线索清楚，转入下一步核查办理。')

watch(dossierRequest, v => { if (v) aiOpen.value = true })
watch(intakeTown, id => {
  intakeVillage.value = towns.find(t => t.id === id)?.villages[0] || ''
})

const seats: { key: RoleKey; label: string; tag: string; defaultTab: WbTab }[] = [
  { key: 'leader', label: '委领导统筹席', tag: '全县执纪审批', defaultTab: 'overview' },
  { key: 'xinfang', label: '信访室受理席', tag: '受理初筛交办', defaultTab: 'clues' },
  { key: 'jiandu', label: '监督检查室席', tag: '专项资金穿透', defaultTab: 'campaign' },
  { key: 'xuncha', label: '巡察办整改席', tag: '阅卷反馈销号', defaultTab: 'cases' },
  { key: 'shenli', label: '案件审理室席', tag: '证据复核审结', defaultTab: 'cases' },
]
const currentSeat = computed(() => seats.find(s => s.key === system.role) || seats[0]!)
function selectSeat(key: RoleKey) {
  system.setRole(key)
  const s = seats.find(x => x.key === key)
  if (s) activeTab.value = s.defaultTab
  toast(`工作台已切换至「${roles[key].name}」视角`, 'info')
}

const navItems: { key: WbTab; title: string; sub: string; icon: any }[] = [
  { key: 'overview', title: '工作总览', sub: '简报 · 核心实数 · 全流程', icon: LayoutDashboard },
  { key: 'opinion', title: '涉纪舆情监督', sub: '公开巡检 · 碰撞 · 四分流', icon: Radio },
  { key: 'tasks', title: '核查任务台账', sub: '待办 · 超期督办 · 办结', icon: ClipboardList },
  { key: 'clues', title: '信访交办办理', sub: '初筛 · 重复访 · 县乡联动', icon: Inbox },
  { key: 'campaign', title: '集中整治专办', sub: '三资 · 惠民 · 流水穿透', icon: ShieldAlert },
  { key: 'cases', title: '案卷审理巡察', sub: '四种形态 · 整改销号台账', icon: Scale },
  { key: 'audit', title: '审计留痕日志', sub: '全流程执纪操作可追溯', icon: History },
]

// 实时时钟
const nowClock = ref('')
const nowDate = ref('')
let timer: number | null = null
function tick() {
  const d = new Date()
  nowClock.value = d.toTimeString().slice(0, 8)
  nowDate.value = `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`
}
const canApproveClosure = computed(() => ['leader', 'shenli', 'jiandu'].includes(system.role))
const canApproveRectify = computed(() => ['leader', 'xuncha'].includes(system.role))

const liveFourForms = computed(() => {
  const extraClosed = Math.max(0, doneTasks.value.length - 15)
  const counts = fourFormsData.map((f, idx) => idx === 0 ? f.count + extraClosed : f.count)
  const sum = Math.max(1, counts.reduce((s, n) => s + n, 0))
  return fourFormsData.map((f, idx) => {
    const c = counts[idx]!
    return { ...f, count: c, pct: Number(((c / sum) * 100).toFixed(1)) }
  })
})

function onKeyDown(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  if (urgeLetterData.value) urgeLetterData.value = null
  else if (resetOpen.value) resetOpen.value = false
  else if (completeTaskId.value) completeTaskId.value = null
  else if (intakeOpen.value) intakeOpen.value = false
  else if (clueDispoId.value) clueDispoId.value = null
  else if (aiOpen.value) aiOpen.value = false
}
onMounted(() => {
  tick()
  timer = window.setInterval(tick, 1000)
  window.addEventListener('keydown', onKeyDown)
})
onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
  window.removeEventListener('keydown', onKeyDown)
})

// 核心实时业务统计
const pendingClues = computed(() => clues.list.filter(c => !c.state.done && !c.state.invalid && !c.state.mergedInto))
const overdueClues = computed(() => pendingClues.value.filter(c => c.dl.state === '已超期'))
const doingTasks = computed(() => system.tasks.filter(t => t.status === '处理中'))
const doneTasks = computed(() => system.tasks.filter(t => t.status === '已完成'))
const openFindings = computed(() => sup.all.filter(x => !sup.decisions[x.id]))
const highOpen = computed(() => openFindings.value.filter(x => x.level === 'high').length)
const overdueTotal = computed(() => system.overdue.length + overdueClues.value.length)
const closureRate = computed(() => system.tasks.length ? Math.round((doneTasks.value.length / system.tasks.length) * 100) : 100)

const hour = new Date().getHours()
const greet = hour < 11 ? '上午好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好'

const kpis = computed(() => [
  { label: '待处置信访线索', value: pendingClues.value.length, unit: '件', sub: `高价值 ${pendingClues.value.filter(c => c.grading.highValue).length} 件`, tone: 'crimson', tab: 'clues' as WbTab },
  { label: '穿透监督待研判', value: openFindings.value.length, unit: '条', sub: `红色高危 ${highOpen.value} 条`, tone: 'gold', tab: 'campaign' as WbTab },
  { label: '在办核查任务', value: doingTasks.value.length, unit: '项', sub: `已办结 ${doneTasks.value.length} 项（${closureRate.value}%）`, tone: 'chrome', tab: 'tasks' as WbTab },
  { label: '超期督办预警', value: overdueTotal.value, unit: '项', sub: `任务 ${system.overdue.length} · 信访 ${overdueClues.value.length}`, tone: 'warn', tab: 'tasks' as WbTab },
])

const lifecycle = computed(() => [
  { label: '信访受理', value: clues.list.length, unit: '条', note: '多渠道解析入库', tab: 'clues' as WbTab },
  { label: '研判分级', value: clues.list.filter(c => c.grading.level === 'high' && !c.state.mergedInto).length, unit: '条', note: '红色重点预警', tab: 'clues' as WbTab },
  { label: '重复关联', value: clues.graph.repeated.length, unit: '人', note: '图谱智能并案', tab: 'clues' as WbTab },
  { label: '初步核实', value: doingTasks.value.length, unit: '项', note: '办理中核查任务', tab: 'tasks' as WbTab },
  { label: '审查审理', value: cs.cases.length, unit: '件', note: '在办审查案卷', tab: 'cases' as WbTab },
  { label: '整改销号', value: insp.issues.length, unit: '项', note: '巡察整改台账', tab: 'cases' as WbTab },
  { label: '以案促改', value: reformCases.length, unit: '项', note: '清风制度补丁', tab: 'cases' as WbTab },
  { label: '归档建制', value: doneTasks.value.length, unit: '项', note: '全流程审计留痕', tab: 'audit' as WbTab },
])

const filteredTasks = computed(() => {
  const q = searchQuery.value.trim()
  return system.tasks
    .filter(t => {
      if (taskFilter.value === 'doing') return t.status === '处理中'
      if (taskFilter.value === 'overdue') return t.status === '处理中' && t.deadline < today()
      if (taskFilter.value === 'done') return t.status === '已完成'
      return true
    })
    .filter(t => !q || t.title.includes(q) || t.assignee.includes(q) || t.id.includes(q))
    .slice()
    .sort((a, b) => (a.status === b.status ? a.deadline.localeCompare(b.deadline) : a.status === '处理中' ? -1 : 1))
})

const filteredClues = computed(() => {
  const q = searchQuery.value.trim()
  return pendingClues.value
    .filter(c => {
      if (clueFilter.value === 'overdue') return c.dl.state === '已超期'
      if (clueFilter.value === 'highValue') return c.grading.highValue
      return true
    })
    .filter(c => !q || c.townName.includes(q) || c.village.includes(q) || c.parsed.fields.issue.value.includes(q) || c.parsed.fields.accused.value.includes(q))
})

const rectifyList = computed(() => insp.issues.map(i => {
  const st = insp.stateOf(i.id)
  return { ...i, status: st.status, isOver: st.status !== '已销号' && i.deadline < today() }
}))

const enrichedCases = computed(() => cs.cases.map((c, idx) => {
  const base = caseEnrichFallback[idx % caseEnrichFallback.length]!
  const st = c.stage || ''
  const stageIndex = st.includes('执行') ? 4 : st.includes('审理') ? 3 : st.includes('调查') ? 2 : st.includes('立案') ? 1 : base.stageIndex
  return { ...c, enrich: { ...base, stageIndex } }
}))

const isOpinionDisposed = (t: typeof opinion.activeTopics[number]) => Boolean(t.disposition) || t.statusBucket === 'handled'
const opinionPendingCount = computed(() => opinion.activeTopics.filter(t => !isOpinionDisposed(t)).length)
const opinionHighPendingCount = computed(() => opinion.activeTopics.filter(t => !isOpinionDisposed(t) && t.level === 'high').length)
const opinionDisposedCount = computed(() => opinion.activeTopics.filter(isOpinionDisposed).length)

const badgeMap = computed<Record<WbTab, string>>(() => ({
  overview: '',
  opinion: `${opinionPendingCount.value}待`,
  tasks: `${doingTasks.value.length}办`,
  clues: `${overdueClues.value.length}超`,
  campaign: `${highOpen.value}危`,
  cases: `${cs.cases.length}卷`,
  audit: `${system.audit.length}`,
}))

const filteredOpinionTopics = computed(() => {
  const q = searchQuery.value.trim()
  return opinion.activeTopics
    .filter(t => {
      if (opinionFilter.value === 'pending') return !isOpinionDisposed(t)
      if (opinionFilter.value === 'high') return !isOpinionDisposed(t) && t.level === 'high'
      if (opinionFilter.value === 'handled') return isOpinionDisposed(t)
      return true
    })
    .filter(t => !q || t.title.includes(q) || t.townName.includes(q) || t.category.includes(q) || t.summary.includes(q))
})

function wbOpinionToArchive(t: typeof opinion.activeTopics[number]) {
  opinion.archiveNonDiscipline(
    t.id,
    '非纪检民生诉求',
    `经研判「${t.title}」属一般民生诉求，非党员干部违纪违法问题，按程序转属地职能部门答复并归档。`,
  )
  toast(`舆情已按「非涉纪归档」完成闭环`, 'ok')
}

function wbOpinionToClue(t: typeof opinion.activeTopics[number]) {
  opinion.transferToClue(t.id, {
    accused: t.entities.people[0] || `${t.townName}相关责任人`,
    issue: t.title,
    content: t.summary,
    note: '清风工作台涉纪舆情研判转信访线索',
  })
  toast(`舆情已转入信访线索台账`, 'ok')
}

function wbOpinionToVerify(t: typeof opinion.activeTopics[number]) {
  opinion.createVerifyTask(t.id, {
    assignee: `${t.townName}纪委`,
    deadline: addDays(today(), 5),
    note: '清风工作台涉纪舆情派发核查任务',
  })
  toast(`已派发「${t.townName}纪委」核查任务`, 'ok')
}

function wbOpinionToClarify(t: typeof opinion.activeTopics[number]) {
  opinion.proposeClarification(t.id, {
    targetName: t.entities.people[0] || `${t.townName}干部`,
    basis: '网传不实信息拟按程序予以澄清正名',
    scope: '镇街及村居公开栏',
  })
  toast(`已启动「${t.townName}」澄清正名程序`, 'ok')
}

function urgeItem(id: string, label: string, assignee: string) {
  const rec = system.urgeTarget(id, { targetLabel: label, assignee, module: 'home' })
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

function submitCompleteTask() {
  if (!completeTaskId.value) return
  if (!canApproveClosure.value) {
    system.log('home', '流转', completeTaskId.value, `提交核查材料（${completeEvidence.value.join('、')}）至委领导/审理室终审`)
    toast(`当前「${currentSeat.value.label}」已提交核查报告待终审`, 'info')
    completeTaskId.value = null
    return
  }
  system.completeTask(completeTaskId.value, `${completeResult.value.trim() || '已完成核查并归档'}（核验佐证：${completeEvidence.value.join('、')}）`)
  toast('核查任务已核验佐证并标记办结', 'ok')
  completeTaskId.value = null
}

function returnTaskToRedo() {
  if (!completeTaskId.value) return
  system.log('home', '修改', completeTaskId.value, '核查佐证不足，退回承办人限期补充核查')
  toast(`任务 ${completeTaskId.value} 已退回补充核查并留痕`, 'warn')
  completeTaskId.value = null
}

function extendTaskDeadline(id: string, title: string) {
  const next = system.extendTaskDeadline(id, 7)
  toast(next ? `已批准任务 ${id} 审限延期至 ${next} 并记入审计日志` : `任务 ${title} 已办结无需延期`, 'ok')
}

function doResetDemo() {
  system.reset()
  resetOpen.value = false
  toast('已恢复全县初始演示数据', 'ok')
}
function printPage() { window.print() }

function submitIntake() {
  if (!intakeIssue.value.trim()) { toast('请填写反映事项摘要', 'warn'); return }
  const t = towns.find(x => x.id === intakeTown.value) || towns[0]!
  const id = clues.register({
    town: t.id,
    village: intakeVillage.value.trim() || t.villages[0] || t.name,
    channel: intakeChannel.value,
    receivedAt: today(),
    reporter: '实名 · 群众登记',
    content: intakeIssue.value.trim(),
  }, intakeAccused.value.trim() ? { accused: intakeAccused.value.trim(), issue: intakeIssue.value.trim() } : { issue: intakeIssue.value.trim() })
  toast(`已成功登记新线索 ${id} 并入库分流`, 'ok')
  intakeAccused.value = ''
  intakeIssue.value = ''
  intakeOpen.value = false
  activeTab.value = 'clues'
}

function advanceClueFlow(id: string) {
  clues.advance(id, '工作台核查推进，已同步交办承办室')
  toast(`线索 ${id} 已流转至下一执纪环节`, 'ok')
}

function applyClueDisposition(disposition: '谈话函询' | '初步核实' | '予以了结') {
  if (!clueDispoId.value) return
  const id = clueDispoId.value
  if (disposition === '予以了结' && !canApproveClosure.value) {
    clues.submitForApproval(id, `由「${currentSeat.value.label}」初核完毕，按三分离权限提交委领导/审理室终审`)
    toast(`当前「${currentSeat.value.label}」无终审权，已按程序提交委领导/审理室终审`, 'info')
    clueDispoId.value = null
    return
  }
  clues.setDisposition(id, disposition, clueDispoNote.value.trim())
  if (disposition === '初步核实') {
    const c = clues.list.find(x => x.id === id)
    if (c && !system.taskFor(id)) {
      system.createTask({
        title: `初核：${c.townName}${c.village} · ${c.parsed.fields.issue.value}`,
        module: 'clues',
        feature: 'grading',
        sourceId: id,
        sourceLabel: id,
        level: 'high',
        assignee: `${c.townName}纪委`,
        deadline: addDays(today(), 7),
      })
    }
  }
  toast(`线索 ${id} 已定性处置为「${disposition}」并留痕`, 'ok')
  clueDispoId.value = null
}

function confirmFindingToTask(item: typeof risk.active[number]) {
  const f = sup.all.find(x => x.id === item.id)
  if (f) {
    sup.confirm(f, '工作台核验确认，转入专项核查')
  } else if (!system.taskFor(item.id)) {
    system.createTask({
      title: `核查：${item.title}`,
      module: 'supervision',
      feature: 'riskmap',
      sourceId: item.id,
      sourceLabel: item.domain,
      level: item.level === 'high' ? 'high' : 'mid',
      assignee: item.town ? `${townName(item.town)}纪委` : '党风政风监督室',
      deadline: addDays(today(), item.level === 'high' ? 7 : 15),
    })
  }
  toast(`已确认疑点并生成核查交办任务`, 'ok')
}

function rectifyClose(id: string) {
  if (!canApproveRectify.value) {
    insp.saveRectify(id, '已补充整改台账，提交巡察办复核销号', ['整改报告盖章件'])
    insp.setStatus(id, '待复核', `由「${currentSeat.value.label}」提交整改材料，转巡察办复核销号`)
    toast(`当前「${currentSeat.value.label}」已提交整改材料并流转至「待复核」`, 'info')
    return
  }
  insp.setStatus(id, '已销号', '工作台复核整改台账材料齐全，确认销号')
  toast(`巡察反馈问题 ${id} 已确认销号`, 'ok')
}

function openAi(subject?: string) {
  if (subject) requestDossier(subject)
  aiOpen.value = true
}
</script>

<template>
  <div class="wb-system" :class="`theme-${themeStyle}`">
    <!-- 顶部青黛/红头礼仪通栏 -->
    <header class="wb-topbar">
      <div class="wt-brand">
        <span class="wt-seal"><BrandMark :size="24" /></span>
        <div>
          <div class="wt-title-row">
            <h1 class="serif">夏津县纪委监委 · 执纪监督管理工作台</h1>
            <span class="wt-chop serif">清风鄃城</span>
          </div>
          <small>日常办案 · 线索分流 · 监督核查 · 巡察整改一体化工作台</small>
        </div>
      </div>

      <div class="wt-actions">
        <button type="button" class="wt-btn" @click="themeStyle = themeStyle === 'celadon' ? 'parchment' : 'celadon'">
          <Sun v-if="themeStyle === 'celadon'" :size="13" />
          <Moon v-else :size="13" />
          <span>{{ themeStyle === 'celadon' ? '宣瓷红头' : '青黛玉瓷' }}</span>
        </button>
        <button type="button" class="wt-btn gold" :class="{ on: aiOpen }" @click="aiOpen = !aiOpen">
          <Sparkles :size="13" /><span>纪法智脑</span>
        </button>
        <button type="button" class="wt-btn" @click="router.push('/home/dashboard')" title="切换回原版管理工作台">
          <span>对照原版工作台</span>
        </button>
        <button type="button" class="wt-btn primary" @click="router.push('/solemn')">
          <MonitorPlay :size="13" /><span>执纪指挥中心</span><ArrowRight :size="13" />
        </button>
        <button type="button" class="wt-icon" @click="resetOpen = true" title="恢复初始演示数据">
          <RotateCcw :size="13" />
        </button>
      </div>
    </header>

    <!-- 次级鎏金席位条 -->
    <div class="wb-seatbar">
      <span class="ws-label serif">当前执纪视角</span>
      <nav class="ws-seats">
        <button
          v-for="s in seats"
          :key="s.key"
          type="button"
          :class="{ on: system.role === s.key }"
          @click="selectSeat(s.key)"
        >
          <strong>{{ s.label.replace(/席$/, '') }}</strong>
        </button>
      </nav>
      <div class="ws-right">
        <span class="ws-tag">{{ currentSeat.tag }}</span>
        <span class="ws-clock num"><i class="ws-live" />{{ nowDate }} · {{ nowClock }}</span>
      </div>
    </div>

    <div class="wb-body">
      <!-- 左侧工作台专属导航坞（精简结构，不与顶栏席位条重复） -->
      <aside class="wb-rail">
        <nav class="wr-nav">
          <button
            v-for="n in navItems"
            :key="n.key"
            type="button"
            :class="{ on: activeTab === n.key }"
            @click="activeTab = n.key"
          >
            <span class="wrn-ic"><component :is="n.icon" :size="16" /></span>
            <span class="wrn-txt">
              <strong>{{ n.title }}</strong>
              <small>{{ n.sub }}</small>
            </span>
            <em v-if="badgeMap[n.key]" class="wrn-badge num">{{ badgeMap[n.key] }}</em>
          </button>
        </nav>

        <div class="wr-quick">
          <span class="wrq-head">业务系统深层模块直达</span>
          <div class="wrq-links">
            <RouterLink to="/solemn/app/clues/intake">信访录入 ›</RouterLink>
            <RouterLink to="/solemn/app/bankflow/batches">流水穿透 ›</RouterLink>
            <RouterLink to="/solemn/app/supervision/riskmap">风险一张图 ›</RouterLink>
            <RouterLink to="/solemn/app/cases/evidence">案卷中心 ›</RouterLink>
            <RouterLink to="/solemn/app/inspection/rectify">巡察销号 ›</RouterLink>
            <RouterLink to="/solemn/app/opinion/overview">舆情中心 ›</RouterLink>
          </div>
        </div>
      </aside>

      <!-- 主工作区（全部直接子块 flex: none 防折叠） -->
      <main class="wb-main">
        <!-- 顶部全局快速检索条 -->
        <div class="wm-toolbar">
          <div class="wt-search">
            <Search :size="14" />
            <input v-model="searchQuery" type="text" placeholder="快速检索任务标题、被反映人、镇街村庄或承办人…" />
            <button v-if="searchQuery" type="button" class="wt-clr" @click="searchQuery = ''"><X :size="12" /></button>
          </div>
          <div class="wt-links">
            <button type="button" class="wl-btn pri" @click="intakeOpen = true"><FilePlus2 :size="13" />登记新线索</button>
            <button type="button" class="wl-btn" @click="openAi('夏津县近期高发监督领域研判')"><Sparkles :size="13" />智能研判简报</button>
          </div>
        </div>

        <!-- 视图①：工作总览 -->
        <template v-if="activeTab === 'overview'">
          <!-- 今日执纪工作简报通栏 -->
          <section class="wb-banner">
            <div class="wbb-copy">
              <span class="wbb-pill serif">清风鄃城 · 今日执纪业务简报 ｜ {{ xiajinProfile.divisionSummary }}</span>
              <h2 class="serif">{{ greet }}，{{ system.user }}</h2>
              <p>
                当前在办核查任务 <b class="num">{{ doingTasks.length }}</b> 项，涉纪舆情待研判 <b class="num hot">{{ opinionPendingCount }}</b> 项（红警 <b class="num hot">{{ opinionHighPendingCount }}</b> 项），待处置信访 <b class="num">{{ pendingClues.length }}</b> 件，
                穿透监督待研判 <b class="num">{{ openFindings.length }}</b> 条，核查闭环办结率 <b class="num ok">{{ closureRate }}%</b>。
              </p>
            </div>
            <div class="wbb-right">
              <button type="button" class="wbb-cta" @click="router.push('/solemn')">
                <MonitorPlay :size="16" /><span>打开执纪监督指挥中心</span><ArrowRight :size="14" />
              </button>
              <small>联动 1:1 实景三维沙盘与五大指挥舱</small>
            </div>
          </section>

          <!-- 4 格玉瓷核心 KPI -->
          <section class="wb-kpi-grid">
            <button v-for="k in kpis" :key="k.label" type="button" class="wk-card" :class="`t-${k.tone}`" @click="activeTab = k.tab">
              <span>{{ k.label }}</span>
              <strong class="num">{{ k.value }}<small>{{ k.unit }}</small></strong>
              <em>{{ k.sub }}</em>
            </button>
          </section>

          <!-- 监督执纪 7 阶段全生命周期 -->
          <section class="wb-panel">
            <div class="wp-head">
              <h3 class="serif"><Layers :size="15" />监督执纪全生命周期（8 阶段闭环流转）</h3>
              <small>点击任一环节进入对应办理台账</small>
            </div>
            <div class="wb-life">
              <button v-for="(st, idx) in lifecycle" :key="st.label" type="button" class="wl-step" @click="activeTab = st.tab">
                <span class="wls-idx num">{{ String(idx + 1).padStart(2, '0') }}</span>
                <strong>{{ st.label }}</strong>
                <b class="num">{{ st.value }}<small>{{ st.unit }}</small></b>
                <small>{{ st.note }}</small>
              </button>
            </div>
          </section>

          <!-- 优先核查任务 + 实时执纪动态 -->
          <div class="wb-split">
            <section class="wb-panel">
              <div class="wp-head">
                <h3 class="serif"><ClipboardList :size="15" />优先办理 · 核查任务（{{ doingTasks.length }}）</h3>
                <button type="button" class="wp-more" @click="activeTab = 'tasks'">全部台账 <ArrowUpRight :size="13" /></button>
              </div>
              <div class="wb-list">
                <div v-for="t in filteredTasks.slice(0, 5)" :key="t.id" class="wbl-row">
                  <div class="wbl-main" @click="router.push(`/solemn/app/home/tasks?id=${t.id}`)">
                    <strong>{{ t.title }}</strong>
                    <small>承办：{{ t.assignee }} · 限期：{{ t.deadline }} · {{ taskTimeState(t, today()) }}</small>
                  </div>
                  <span class="wb-tag" :class="t.status === '已完成' ? 'ok' : t.deadline < today() ? 'red' : 'warn'">
                    {{ t.status === '已完成' ? '已办结' : t.deadline < today() ? '超期' : '处理中' }}
                  </span>
                  <button v-if="t.status === '处理中'" type="button" class="wb-act" @click="completeTaskId = t.id">办结</button>
                  <button v-if="t.status === '处理中'" type="button" class="wb-act urge" @click="urgeItem(t.id, t.title, t.assignee)">
                    {{ system.urgeOf(t.id) ? `已催${system.urgeOf(t.id)!.count}` : '催办' }}
                  </button>
                </div>
              </div>
            </section>

            <section class="wb-panel">
              <div class="wp-head">
                <h3 class="serif"><Clock :size="15" />县乡执纪实时动态与预警</h3>
                <button type="button" class="wp-more" @click="activeTab = 'audit'">审计留痕 <ArrowUpRight :size="13" /></button>
              </div>
              <div class="wb-list">
                <div v-for="d in liveDispatches.slice(0, 5)" :key="d.id" class="wbl-row">
                  <span class="wb-tag" :class="d.tone === 'red' ? 'red' : d.tone === 'ok' ? 'ok' : 'warn'">{{ d.type }}</span>
                  <div class="wbl-main">
                    <strong>{{ d.town }} · {{ d.room }}</strong>
                    <small>{{ d.content }}</small>
                  </div>
                  <span class="num wbl-time">{{ d.time }}</span>
                </div>
              </div>
            </section>
          </div>
        </template>

        <!-- 视图①-B：涉纪舆情监督（重点办理） -->
        <section v-else-if="activeTab === 'opinion'" class="wb-panel">
          <div class="wp-head">
            <h3 class="serif"><Radio :size="15" />涉纪舆情监督与四分流办理（{{ filteredOpinionTopics.length }} 项 · 抖音/微博/贴吧/微信/问政）</h3>
            <div class="wp-tabs">
              <button type="button" :class="{ on: opinionFilter === 'all' }" @click="opinionFilter = 'all'">全部 ({{ opinion.activeTopics.length }})</button>
              <button type="button" :class="{ on: opinionFilter === 'pending' }" @click="opinionFilter = 'pending'">待研判 ({{ opinionPendingCount }})</button>
              <button type="button" :class="{ on: opinionFilter === 'high' }" @click="opinionFilter = 'high'">红警 ({{ opinionHighPendingCount }})</button>
              <button type="button" :class="{ on: opinionFilter === 'handled' }" @click="opinionFilter = 'handled'">已分流 ({{ opinionDisposedCount }})</button>
              <RouterLink to="/solemn/app/opinion/collection" class="wp-more" style="margin-left:6px">公开采集 <ArrowUpRight :size="12" /></RouterLink>
              <RouterLink to="/solemn/app/opinion/reports" class="wp-more">舆情专报 <ArrowUpRight :size="12" /></RouterLink>
            </div>
          </div>
          <div class="wb-list">
            <div v-if="!filteredOpinionTopics.length" class="wb-empty">
              <span>当前筛选条件下暂无匹配舆情事项</span>
              <button type="button" class="wb-act" @click="opinionFilter = 'all'; searchQuery = ''">重置筛选</button>
            </div>
            <div v-for="t in filteredOpinionTopics" :key="t.id" class="wbl-row">
              <span class="wb-tag" :class="t.level === 'high' ? 'red' : t.level === 'mid' ? 'warn' : 'ok'">
                {{ t.level === 'high' ? '红警' : t.level === 'mid' ? '橙警' : '关注' }}
              </span>
              <div class="wbl-main" @click="router.push(`/solemn/app/opinion/alerts`)">
                <strong>{{ t.title }}</strong>
                <small>{{ t.townName }} · {{ t.category }} · 原声 {{ t.postCount }} 条 · 覆盖 {{ t.platformCount }} 平台 · 状态：{{ t.statusText }}</small>
              </div>
              <button type="button" class="wb-act" @click="openAi(`${t.townName} ${t.title}`)">智脑</button>
              <template v-if="!isOpinionDisposed(t)">
                <button type="button" class="wb-act pri" @click="wbOpinionToClue(t)">转线索</button>
                <button type="button" class="wb-act" @click="wbOpinionToVerify(t)">派核查</button>
                <button type="button" class="wb-act" @click="wbOpinionToClarify(t)">澄清</button>
                <button type="button" class="wb-act" @click="wbOpinionToArchive(t)">归档</button>
              </template>
              <span v-else class="wb-tag ok">已分流：{{ t.disposition?.action || '已处置' }}</span>
            </div>
          </div>
        </section>

        <!-- 视图②：核查任务台账 -->
        <section v-else-if="activeTab === 'tasks'" class="wb-panel">
          <div class="wp-head">
            <h3 class="serif"><ClipboardList :size="15" />全县核查督办任务台账（{{ filteredTasks.length }} 项）</h3>
            <div class="wp-tabs">
              <button type="button" :class="{ on: taskFilter === 'all' }" @click="taskFilter = 'all'">全部 ({{ system.tasks.length }})</button>
              <button type="button" :class="{ on: taskFilter === 'doing' }" @click="taskFilter = 'doing'">处理中 ({{ doingTasks.length }})</button>
              <button type="button" :class="{ on: taskFilter === 'overdue' }" @click="taskFilter = 'overdue'">已超期 ({{ system.overdue.length }})</button>
              <button type="button" :class="{ on: taskFilter === 'done' }" @click="taskFilter = 'done'">已办结 ({{ doneTasks.length }})</button>
            </div>
          </div>
          <div class="wb-list">
            <div v-if="!filteredTasks.length" class="wb-empty">
              <span>当前筛选条件下暂无匹配核查任务</span>
              <button type="button" class="wb-act" @click="taskFilter = 'all'; searchQuery = ''">重置筛选</button>
            </div>
            <div v-for="t in filteredTasks" :key="t.id" class="wbl-row">
              <div class="wbl-main" @click="router.push(`/solemn/app/home/tasks?id=${t.id}`)">
                <strong>{{ t.id }} · {{ t.title }}</strong>
                <small>承办人：{{ t.assignee }} ｜ 创建：{{ t.createdAt.slice(0, 10) }} ｜ 限期：{{ t.deadline }} ｜ {{ taskTimeState(t, today()) }}</small>
              </div>
              <span class="wb-tag" :class="t.status === '已完成' ? 'ok' : t.deadline < today() ? 'red' : 'warn'">
                {{ t.status === '已完成' ? '已办结' : t.deadline < today() ? '超期' : '处理中' }}
              </span>
              <button v-if="t.status === '处理中'" type="button" class="wb-act" @click="extendTaskDeadline(t.id, t.title)" title="审批延期7日"><CalendarClock :size="12" />延期</button>
              <button v-if="t.status === '处理中'" type="button" class="wb-act" @click="completeTaskId = t.id"><Check :size="12" />{{ canApproveClosure ? '办结' : '提交终审' }}</button>
              <button v-if="t.status === '处理中'" type="button" class="wb-act urge" @click="urgeItem(t.id, t.title, t.assignee)">
                <BellRing :size="11" />{{ system.urgeOf(t.id) ? `已催${system.urgeOf(t.id)!.count}` : '催办' }}
              </button>
            </div>
          </div>
        </section>

        <!-- 视图③：信访交办办理 -->
        <section v-else-if="activeTab === 'clues'" class="wb-panel">
          <div class="wp-head">
            <h3 class="serif"><Inbox :size="15" />待处置信访交办台账（{{ filteredClues.length }} 件）</h3>
            <div class="wp-tabs">
              <button type="button" :class="{ on: clueFilter === 'all' }" @click="clueFilter = 'all'">全部待办</button>
              <button type="button" :class="{ on: clueFilter === 'overdue' }" @click="clueFilter = 'overdue'">已超期</button>
              <button type="button" :class="{ on: clueFilter === 'highValue' }" @click="clueFilter = 'highValue'">高价值线索</button>
            </div>
          </div>
          <div class="wb-list">
            <div v-if="!filteredClues.length" class="wb-empty">
              <span>当前筛选条件下暂无待办信访线索</span>
              <button type="button" class="wb-act" @click="clueFilter = 'all'; searchQuery = ''">查看全部待办</button>
            </div>
            <div v-for="c in filteredClues" :key="c.id" class="wbl-row">
              <div class="wbl-main" @click="router.push(`/solemn/app/clues/ledger?id=${c.id}`)">
                <strong>{{ c.parsed.fields.accused.value || c.village }} · {{ c.parsed.fields.issue.value }}</strong>
                <small>{{ c.townName }} · {{ c.village }} · 来源：{{ c.channel }} · 流程：{{ c.state.flow.slice(-1)[0]?.node || '登记受理' }} · {{ c.dl.state === '已超期' ? `已超期 ${Math.abs(c.dl.left)} 天` : `剩余 ${c.dl.left} 天` }}</small>
              </div>
              <span class="wb-tag" :class="c.dl.state === '已超期' ? 'red' : c.grading.highValue ? 'warn' : 'ok'">
                {{ c.dl.state === '已超期' ? '超期' : c.grading.highValue ? '高价值' : '办理中' }}
              </span>
              <button type="button" class="wb-act" @click="advanceClueFlow(c.id)" title="推进至下一环节">流转</button>
              <button type="button" class="wb-act pri" @click="clueDispoId = c.id">定性处置</button>
              <button type="button" class="wb-act urge" @click="urgeItem(c.id, `${c.townName}信访件`, `${c.townName}纪委`)">
                <BellRing :size="11" />{{ system.urgeOf(c.id) ? `已催${system.urgeOf(c.id)!.count}` : '催办' }}
              </button>
            </div>
          </div>
        </section>

        <!-- 视图④：集中整治专办 -->
        <template v-else-if="activeTab === 'campaign'">
          <section class="wb-panel">
            <div class="wp-head">
              <h3 class="serif"><Landmark :size="15" />银行流水穿透与异常资金链路预警（{{ bankflowAlerts.length }} 条）</h3>
              <RouterLink to="/solemn/app/bankflow/batches" class="wp-more">流水工作台 <ArrowUpRight :size="13" /></RouterLink>
            </div>
            <div class="wb-bf-grid">
              <article v-for="b in bankflowAlerts" :key="b.id" class="wbf-card">
                <div class="wbf-top">
                  <span class="wb-tag red">{{ b.domain }}</span>
                  <span class="num">{{ b.code }} · {{ b.town }}</span>
                  <b class="num c-gold">{{ b.amountWan }} 万</b>
                </div>
                <h4>{{ b.title }}</h4>
                <p>{{ b.summary }}</p>
                <div class="wbf-foot">
                  <span>{{ b.pattern }}（{{ b.accountsCount }} 账户）</span>
                  <button type="button" class="wb-act" @click="router.push(`/solemn?town=${b.townId}`)">沙盘定位 ›</button>
                </div>
              </article>
            </div>
          </section>

          <section class="wb-panel">
            <div class="wp-head">
              <h3 class="serif"><AlertTriangle :size="15" />待研判监督疑点清单（{{ risk.active.length }} 条）</h3>
              <RouterLink to="/solemn/app/supervision/riskmap" class="wp-more">风险一张图 <ArrowUpRight :size="13" /></RouterLink>
            </div>
            <div class="wb-list">
              <div v-for="f in risk.active.slice(0, 8)" :key="f.id" class="wbl-row">
                <span class="dom-pill" :style="{ borderColor: domainColors[f.domain] || '#163C3D', color: domainColors[f.domain] || '#163C3D' }">{{ f.domain }}</span>
                <div class="wbl-main" @click="router.push(f.town ? `/solemn?town=${f.town}&focus=${encodeURIComponent(f.id)}` : `/solemn?focus=${encodeURIComponent(f.id)}`)">
                  <strong>{{ f.title }}</strong>
                  <small>{{ f.town ? townName(f.town) : '县直部门' }} · {{ f.village || '本级' }}</small>
                </div>
                <span class="wb-tag" :class="f.level === 'high' ? 'red' : 'warn'">{{ f.level === 'high' ? '红色高危' : '橙色预警' }}</span>
                <button v-if="f.status === 'open'" type="button" class="wb-act pri" @click="confirmFindingToTask(f)">转办核查</button>
                <span v-else class="wb-tag ok">已转办</span>
              </div>
            </div>
          </section>
        </template>

        <!-- 视图⑤：案卷审理巡察 -->
        <template v-else-if="activeTab === 'cases'">
          <section class="wb-panel">
            <div class="wp-head">
              <h3 class="serif"><Layers :size="15" />2026 年度监督执纪“四种形态”处置统计</h3>
              <small>抓早抓小、防微杜渐</small>
            </div>
            <div class="wb-kpi-grid">
              <div v-for="f in liveFourForms" :key="f.form" class="wk-card" :style="{ borderTopColor: f.color }">
                <span>{{ f.form }} · {{ f.short }}</span>
                <strong class="num" :style="{ color: f.color }">{{ f.count }}<small>人次 ({{ f.pct }}%)</small></strong>
                <em>{{ f.desc }}</em>
              </div>
            </div>
          </section>

          <div class="wb-split">
            <section class="wb-panel">
              <div class="wp-head">
                <h3 class="serif"><Scale :size="15" />在办审查调查案卷（{{ enrichedCases.length }} 件）</h3>
                <RouterLink to="/solemn/app/cases/evidence" class="wp-more">案卷中心 <ArrowUpRight :size="13" /></RouterLink>
              </div>
              <div class="wb-list">
                <div v-for="c in enrichedCases" :key="c.id" class="wbl-row">
                  <div class="wbl-main" @click="router.push(`/solemn/app/cases/evidence?case=${encodeURIComponent(c.id)}`)">
                    <strong>{{ c.id }} · {{ c.accused }}（{{ c.title }}）</strong>
                    <small>阶段：{{ c.stage }} · 证据齐备 {{ c.enrich.evidencePct }}% · {{ c.enrich.reviewOpinion }}</small>
                  </div>
                  <span class="wb-tag ok">{{ c.stage }}</span>
                </div>
              </div>
            </section>

            <section class="wb-panel">
              <div class="wp-head">
                <h3 class="serif"><FileSearch :size="15" />巡察整改销号台账（{{ rectifyList.length }} 项）</h3>
                <RouterLink to="/solemn/app/inspection/rectify" class="wp-more">全部销号 <ArrowUpRight :size="13" /></RouterLink>
              </div>
              <div class="wb-list">
                <div v-for="r in rectifyList" :key="r.id" class="wbl-row">
                  <div class="wbl-main" @click="router.push('/solemn/app/inspection/rectify')">
                    <strong>{{ r.title }}</strong>
                    <small>责任单位：{{ r.owner }} · 限期：{{ r.deadline }}</small>
                  </div>
                  <span class="wb-tag" :class="r.isOver ? 'red' : r.status === '已销号' ? 'ok' : 'warn'">
                    {{ r.isOver ? '超期未结' : r.status }}
                  </span>
                  <button v-if="r.status !== '已销号'" type="button" class="wb-act pri" @click="rectifyClose(r.id)">确认销号</button>
                </div>
              </div>
            </section>
          </div>
        </template>

        <!-- 视图⑥：审计留痕日志 -->
        <section v-else-if="activeTab === 'audit'" class="wb-panel">
          <div class="wp-head">
            <h3 class="serif"><History :size="15" />全流程执纪审计留痕日志（最近 {{ Math.min(30, system.audit.length) }} 条）</h3>
            <RouterLink to="/solemn/app/system/audit" class="wp-more">完整审计中心 <ArrowUpRight :size="13" /></RouterLink>
          </div>
          <div class="wb-list">
            <div v-for="a in system.audit.slice(0, 30)" :key="a.id" class="wbl-row">
              <span class="wb-tag ok">{{ a.action }}</span>
              <div class="wbl-main">
                <strong>{{ a.user }} · {{ a.target }}</strong>
                <small>{{ a.detail || '系统执纪留痕记录' }}</small>
              </div>
              <span class="num wbl-time">{{ a.time }}</span>
            </div>
          </div>
        </section>

        <footer class="wb-foot">
          <span>清风鄃城 · 夏津县纪委监委独立管理工作台</span>
          <span>内置数据为演示样例，定性、量纪、审批与处置权由纪检干部行使</span>
        </footer>
      </main>
    </div>

    <!-- 办结核查任务弹窗 -->
    <div v-if="completeTaskId" class="wb-mask" @click.self="completeTaskId = null">
      <article class="wb-modal">
        <header>
          <h3 class="serif">确认办结核查任务 · {{ completeTaskId }}</h3>
          <button type="button" aria-label="关闭" @click="completeTaskId = null"><X :size="16" /></button>
        </header>
        <div class="wbm-body">
          <label>核查佐证材料核验（至少勾选已核查原件）：</label>
          <div class="wb-ev-grid">
            <label v-for="ev in ['核查笔录', '银行流水回单', '村两委会议纪要', '工程验收台账']" :key="ev">
              <input v-model="completeEvidence" type="checkbox" :value="ev" /><span>{{ ev }}</span>
            </label>
          </div>
          <label>核查处置结论摘要（将同步写入全流程审计日志）：</label>
          <textarea v-model="completeResult" rows="3" />
        </div>
        <footer>
          <button type="button" class="wb-act" @click="returnTaskToRedo"><Undo2 :size="12" />退回补充</button>
          <button type="button" class="wb-act pri" @click="submitCompleteTask"><CheckCircle2 :size="13" />{{ canApproveClosure ? '确认办结' : '提交终审' }}</button>
        </footer>
      </article>
    </div>

    <!-- 电子督办催办函红头公文预览弹窗 -->
    <div v-if="urgeLetterData" class="wb-mask" @click.self="urgeLetterData = null">
      <article class="wb-modal" style="width:min(600px,100%)">
        <header style="border-bottom:2px solid #B31620">
          <h3 class="serif" style="color:#B31620">夏津县纪委监委电子督办催办函（{{ urgeLetterData.code }}）</h3>
          <button type="button" aria-label="关闭" @click="urgeLetterData = null"><X :size="16" /></button>
        </header>
        <div class="wbm-body" style="line-height:1.8;color:var(--ink)">
          <p style="margin:0"><b>{{ urgeLetterData.town }}：</b></p>
          <p style="margin:0">你单位承办的监督事项「<b>{{ urgeLetterData.target }}</b>」（编号 <span class="num">{{ urgeLetterData.id }}</span>）当前为第 <b>{{ urgeLetterData.count }}</b> 次电子催办，请于 <b>3 个工作日内</b> 报送核查报告与佐证台账。</p>
          <p style="margin:0;text-align:right;font-size:12px;color:var(--ink-3)">中共夏津县纪律检查委员会 · {{ urgeLetterData.date }}</p>
        </div>
        <footer>
          <button type="button" class="wb-act" @click="urgeLetterData = null">关闭</button>
          <button type="button" class="wb-act pri" @click="printPage"><Printer :size="12" />打印督办函</button>
        </footer>
      </article>
    </div>

    <!-- 恢复初始演示数据弹窗 -->
    <div v-if="resetOpen" class="wb-mask" @click.self="resetOpen = false">
      <article class="wb-modal" style="width:min(450px,100%)">
        <header>
          <h3 class="serif">确认恢复全县初始演示数据？</h3>
          <button type="button" aria-label="关闭" @click="resetOpen = false"><X :size="16" /></button>
        </header>
        <div class="wbm-body">
          <p style="margin:0;line-height:1.6">将恢复所有初始样例线索、核查任务与巡察销号状态，便于重新开展汇报演示。</p>
        </div>
        <footer>
          <button type="button" class="wb-act" @click="resetOpen = false">取消</button>
          <button type="button" class="wb-act pri" @click="doResetDemo">确认重置</button>
        </footer>
      </article>
    </div>

    <!-- 工作台原位登记新线索弹窗 -->
    <div v-if="intakeOpen" class="wb-mask" @click.self="intakeOpen = false">
      <article class="wb-modal">
        <header>
          <h3 class="serif">快速登记新信访问题线索（自动解析入库）</h3>
          <button type="button" aria-label="关闭" @click="intakeOpen = false"><X :size="16" /></button>
        </header>
        <div class="wbm-body">
          <div class="wbm-grid">
            <div>
              <label>所属镇街 / 单元：</label>
              <select v-model="intakeTown">
                <option v-for="t in towns" :key="t.id" :value="t.id">{{ t.name }}</option>
              </select>
            </div>
            <div>
              <label>涉及村居 / 部门：</label>
              <input v-model="intakeVillage" type="text" placeholder="如：张法寺村" />
            </div>
            <div>
              <label>来源渠道：</label>
              <select v-model="intakeChannel">
                <option value="来信">群众来信</option>
                <option value="来访">群众来访</option>
                <option value="网络举报">网络举报平台</option>
                <option value="12345工单">12345 政务工单</option>
              </select>
            </div>
            <div>
              <label>被反映人 / 主体：</label>
              <input v-model="intakeAccused" type="text" placeholder="如：某村干部 / 经办人" />
            </div>
          </div>
          <label>反映问题摘要：</label>
          <textarea v-model="intakeIssue" rows="3" placeholder="简述违纪违规线索事实（将自动标注高价值并计入全县台账）" />
        </div>
        <footer>
          <button type="button" class="wb-act" @click="intakeOpen = false">取消</button>
          <button type="button" class="wb-act pri" @click="submitIntake"><CheckCircle2 :size="13" />提交入库并流转</button>
        </footer>
      </article>
    </div>

    <!-- 线索定性处置弹窗 -->
    <div v-if="clueDispoId" class="wb-mask" @click.self="clueDispoId = null">
      <article class="wb-modal">
        <header>
          <h3 class="serif">信访线索执纪定性处置 · {{ clueDispoId }}</h3>
          <button type="button" aria-label="关闭" @click="clueDispoId = null"><X :size="16" /></button>
        </header>
        <div class="wbm-body">
          <label>拟采取处置意见（选定“初步核实”将自动生成核查督办任务）：</label>
          <textarea v-model="clueDispoNote" rows="3" />
        </div>
        <footer>
          <button type="button" class="wb-act" @click="applyClueDisposition('谈话函询')">谈话函询</button>
          <button type="button" class="wb-act pri" @click="applyClueDisposition('初步核实')">转初步核实</button>
          <button type="button" class="wb-act urge" @click="applyClueDisposition('予以了结')">{{ canApproveClosure ? '予以了结闭环' : '提交终审' }}</button>
        </footer>
      </article>
    </div>

    <AssistantPanel v-model:open="aiOpen" />
    <Toaster />
  </div>
</template>

<style scoped>
.wb-system{
  --bg:#EAEFF0;--surface:#FAFCFC;--surface-2:#EEF4F4;
  --chrome:#163C3D;--chrome-2:#1E4D4E;--chrome-ink:#F2F7F6;
  --border:rgba(22,60,61,.18);--border-soft:rgba(22,60,61,.10);
  --gold:#B68936;--gold-soft:#DFC07D;--crimson:#AE1922;
  --ink:#1B2C2D;--ink-2:#4B6162;--ink-3:#73898A;
  width:100vw;height:100vh;overflow:hidden;
  background:var(--bg);color:var(--ink);
  display:flex;flex-direction:column;font-family:var(--font);
}
.wb-system.theme-parchment{
  --bg:#EFEAE1;--surface:#FCF9F3;--surface-2:#F4EEE4;
  --chrome:#6B131A;--chrome-2:#821922;--chrome-ink:#FFF9EE;
  --border:rgba(130,25,34,.20);--border-soft:rgba(92,74,66,.12);
  --gold:#A87A28;--gold-soft:#F0D395;--crimson:#9E121B;
  --ink:#241A18;--ink-2:#5A4B45;--ink-3:#82726A;
}

.wb-topbar{
  height:60px;padding:0 22px;flex:none;z-index:30;
  display:flex;align-items:center;justify-content:space-between;gap:14px;
  background:radial-gradient(circle at 14% 50%,rgba(223,192,125,.14) 0%,transparent 40%),linear-gradient(105deg,var(--chrome) 0%,var(--chrome-2) 55%,var(--chrome) 100%);
  border-bottom:1.5px solid var(--gold);color:var(--chrome-ink);
  box-shadow:0 3px 16px rgba(16,44,45,.16);
}
.wt-brand{display:flex;align-items:center;gap:12px;flex:none}
.wt-seal{width:38px;height:38px;border-radius:7px;background:linear-gradient(145deg,#BD1822,#7E0C14);border:1.5px solid rgba(240,211,149,.88);display:grid;place-items:center}
.wt-title-row{display:flex;align-items:center;gap:9px}
.wt-brand h1{margin:0;font-size:18px;font-weight:700;letter-spacing:.08em;color:var(--chrome-ink)}
.wt-chop{padding:1.5px 7px;border-radius:3px;font-size:10.5px;font-weight:700;letter-spacing:.14em;background:rgba(189,24,34,.94);color:#FFF6E0;border:1px solid rgba(240,211,149,.82)}
.wt-brand small{display:block;font-size:10.5px;color:var(--gold-soft);margin-top:2px;opacity:.92}
.wt-actions{display:flex;align-items:center;gap:7px;flex:none}
.wt-btn{
  height:30px;padding:0 11px;border-radius:4px;border:1px solid rgba(255,255,255,.22);
  background:rgba(255,255,255,.10);color:var(--chrome-ink);font-size:12px;font-weight:600;
  display:inline-flex;align-items:center;gap:5px;cursor:pointer;white-space:nowrap;
}
.wt-btn:hover{border-color:var(--gold-soft);background:rgba(255,255,255,.18)}
.wt-btn.gold{border-color:rgba(240,211,149,.75);background:rgba(240,211,149,.16);color:#FFF4D6}
.wt-btn.primary{background:linear-gradient(135deg,#C41C26,#94111A);border-color:rgba(236,204,136,.65);color:#FFF8EB}

.wb-seatbar{
  height:40px;padding:0 22px;flex:none;display:flex;align-items:center;gap:14px;
  background:var(--surface);border-bottom:1px solid var(--border);
}
.ws-label{font-size:12px;font-weight:700;color:var(--chrome);padding-right:12px;border-right:1px solid var(--border);white-space:nowrap}
.ws-seats{display:flex;align-items:center;gap:4px;flex:1;min-width:0;overflow:hidden}
.ws-seats button{
  position:relative;height:30px;padding:0 12px;border-radius:4px;border:1px solid transparent;
  background:transparent;color:var(--ink-2);cursor:pointer;white-space:nowrap;flex:none;
}
.ws-seats button strong{font-size:12.5px;font-weight:600;color:var(--ink)}
.ws-seats button.on{background:var(--surface-2);border-color:var(--border)}
.ws-seats button.on::after{content:"";position:absolute;left:10px;right:10px;bottom:-1px;height:2.5px;background:linear-gradient(90deg,var(--crimson),var(--gold))}
.ws-seats button.on strong{color:var(--crimson);font-weight:700}
.ws-right{display:flex;align-items:center;gap:8px;flex:none}
.ws-tag{font-size:11px;font-weight:600;color:var(--chrome);padding:2px 9px;border-radius:4px;background:rgba(22,60,61,.07);border:1px solid var(--border-soft)}
.ws-clock{font-size:11.5px;color:var(--ink-2);display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:999px;background:var(--surface-2);border:1px solid var(--border-soft)}
.ws-live{width:6px;height:6px;border-radius:50%;background:#187552}

.wb-body{flex:1;min-height:0;display:flex;overflow:hidden}
.wb-rail{
  width:236px;flex:none;padding:14px 12px;background:linear-gradient(180deg,var(--surface) 0%,var(--surface-2) 100%);
  border-right:1px solid var(--border);display:flex;flex-direction:column;gap:14px;overflow-y:auto;
}
.wr-badge{padding:11px 12px;border-radius:6px;background:var(--surface);border:1px solid var(--border);border-left:3.5px solid var(--chrome)}
.wrb-top{display:flex;justify-content:space-between;align-items:center;font-size:10px}
.wrb-top span{color:var(--gold);font-weight:700}
.wrb-top em{font-style:normal;color:var(--crimson);font-weight:700}
.wr-badge strong{display:block;font-size:14px;color:var(--ink);margin:4px 0 2px}
.wr-badge small{font-size:10.5px;color:var(--ink-3)}
.wr-nav{display:flex;flex-direction:column;gap:5px}
.wr-nav button{
  display:flex;align-items:center;gap:9px;padding:9px 10px;border-radius:5px;border:1px solid transparent;
  background:transparent;text-align:left;cursor:pointer;color:var(--ink-2);
}
.wr-nav button:hover{background:var(--surface-2);border-color:var(--border-soft)}
.wr-nav button.on{background:var(--surface-2);border-color:var(--border);border-left:3px solid var(--crimson)}
.wrn-ic{width:28px;height:28px;border-radius:4px;background:rgba(22,60,61,.08);color:var(--chrome);display:grid;place-items:center;flex:none}
.wr-nav button.on .wrn-ic{background:var(--crimson);color:#FFF8EB}
.wrn-txt{flex:1;min-width:0;display:flex;flex-direction:column}
.wrn-txt strong{font-size:12.5px;color:var(--ink)}
.wrn-txt small{font-size:10px;color:var(--ink-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wrn-badge{font-style:normal;font-size:10px;font-weight:700;padding:1px 6px;border-radius:999px;background:rgba(174,25,34,.10);color:var(--crimson)}
.wr-nav button.on .wrn-badge{background:var(--crimson);color:#FFF8EB}

.wr-quick{margin-top:auto;padding:10px;border-radius:6px;background:var(--surface);border:1px solid var(--border)}
.wrq-head{display:block;font-size:11px;font-weight:700;color:var(--chrome);margin-bottom:8px}
.wrq-links{display:grid;grid-template-columns:1fr 1fr;gap:5px}
.wrq-links a{
  padding:5px 6px;border-radius:4px;background:var(--surface-2);border:1px solid var(--border-soft);
  font-size:11px;color:var(--ink-2);text-decoration:none;text-align:center;
}
.wrq-links a:hover{border-color:var(--gold);color:var(--crimson)}

.wb-main{
  flex:1;min-width:0;overflow-y:auto;padding:18px 24px 26px;
  display:flex;flex-direction:column;gap:16px;
}
.wb-main>*{flex:none}

.wm-toolbar{
  display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;
  padding:9px 14px;border-radius:6px;background:var(--surface);border:1px solid var(--border-soft);
}
.wt-search{
  display:flex;align-items:center;gap:8px;flex:1;min-width:240px;max-width:440px;
  height:32px;padding:0 10px;border-radius:4px;background:var(--surface-2);border:1px solid var(--border-soft);color:var(--ink-3);
}
.wt-search input{flex:1;min-width:0;border:none;background:transparent;color:var(--ink);font-size:12.5px;outline:none}
.wt-clr{color:var(--ink-3);cursor:pointer}
.wt-links{display:flex;align-items:center;gap:8px}
.wl-btn{
  height:30px;padding:0 11px;border-radius:4px;border:1px solid var(--border);background:var(--surface-2);
  color:var(--chrome);font-size:12px;font-weight:600;display:inline-flex;align-items:center;gap:5px;cursor:pointer;
}
.wl-btn:hover{border-color:var(--gold);color:var(--crimson)}

.wb-banner{
  padding:18px 22px;border-radius:8px;color:var(--chrome-ink);
  background:radial-gradient(circle at 86% 20%,rgba(223,192,125,.16) 0%,transparent 42%),linear-gradient(105deg,var(--chrome) 0%,var(--chrome-2) 60%,var(--chrome) 100%);
  border:1px solid var(--gold);box-shadow:0 8px 24px rgba(16,44,45,.14);
  display:flex;align-items:center;justify-content:space-between;gap:20px;flex-wrap:wrap;
}
.wbb-copy{flex:1;min-width:300px}
.wbb-pill{display:inline-block;padding:2px 9px;border-radius:4px;font-size:11px;background:rgba(223,192,125,.18);border:1px solid rgba(223,192,125,.42);color:var(--gold-soft)}
.wbb-copy h2{margin:6px 0 4px;font-size:21px;color:#FFFDF8}
.wbb-copy p{margin:0;font-size:13.5px;line-height:1.65;opacity:.94}
.wbb-copy p b{font-size:16px;color:var(--gold-soft);margin:0 2px}
.wbb-copy p b.hot{color:#FCA5A5}.wbb-copy p b.ok{color:#86EFAC}
.wbb-right{display:flex;flex-direction:column;align-items:flex-end;gap:6px;flex:none}
.wbb-cta{
  height:42px;padding:0 18px;border-radius:6px;border:1px solid rgba(240,211,149,.65);
  background:linear-gradient(135deg,#C41C26,#94111A);color:#FFF8EB;font-size:14px;font-weight:700;
  display:inline-flex;align-items:center;gap:8px;cursor:pointer;
}
.wbb-right small{font-size:11px;color:var(--gold-soft);opacity:.88}

.wb-kpi-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
@media(max-width:1180px){.wb-kpi-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
.wk-card{
  padding:14px 16px;border-radius:6px;background:var(--surface);border:1px solid var(--border-soft);
  border-top:3px solid var(--chrome);text-align:left;cursor:pointer;display:flex;flex-direction:column;gap:4px;
  box-shadow:0 2px 10px rgba(22,60,61,.05);
}
.wk-card:hover{border-color:var(--gold)}
.wk-card.t-crimson{border-top-color:#C91519}.wk-card.t-gold{border-top-color:var(--gold)}.wk-card.t-warn{border-top-color:#D97706}
.wk-card span{font-size:12px;font-weight:700;color:var(--ink-2)}
.wk-card strong{font-size:25px;line-height:1.15;color:var(--ink)}
.wk-card strong small{font-size:12px;font-weight:500;color:var(--ink-3);margin-left:3px}
.wk-card em{font-style:normal;font-size:11px;color:var(--ink-3)}

.wb-panel{
  padding:15px 18px;border-radius:6px;background:var(--surface);border:1px solid var(--border-soft);
  border-top:2.5px solid var(--chrome);box-shadow:0 2px 10px rgba(22,60,61,.05);
  display:flex;flex-direction:column;gap:12px;flex-shrink:0;
}
.wp-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.wp-head h3{margin:0;font-size:15px;color:var(--chrome);display:inline-flex;align-items:center;gap:6px}
.wp-head small{font-size:11.5px;color:var(--ink-3)}
.wp-more{font-size:12px;font-weight:600;color:var(--crimson);display:inline-flex;align-items:center;gap:3px;text-decoration:none;cursor:pointer}
.wp-tabs{display:flex;gap:5px;flex-wrap:wrap}
.wp-tabs button{height:26px;padding:0 10px;border-radius:4px;border:1px solid var(--border-soft);background:var(--surface-2);font-size:11.5px;font-weight:600;color:var(--ink-2);cursor:pointer}
.wp-tabs button.on{background:var(--chrome);border-color:var(--chrome);color:var(--chrome-ink)}

.wb-life{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.wl-step{
  padding:10px 8px;border-radius:5px;background:var(--surface-2);border:1px solid var(--border-soft);
  display:flex;flex-direction:column;align-items:center;text-align:center;gap:3px;cursor:pointer;
}
.wl-step:hover{border-color:var(--gold);background:var(--surface)}
.wls-idx{font-size:10.5px;font-weight:700;color:var(--gold)}
.wl-step strong{font-size:12.5px;color:var(--ink)}
.wl-step b{font-size:18px;color:var(--crimson)}.wl-step b small{font-size:10.5px;color:var(--ink-3);margin-left:2px}
.wl-step>small{font-size:10.5px;color:var(--ink-3)}

.wb-split{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:14px;align-items:start}
@media(max-width:1180px){.wb-split{grid-template-columns:1fr}}
.wb-list{display:flex;flex-direction:column;gap:7px}
.wbl-row{
  display:flex;align-items:center;gap:10px;padding:9px 11px;border-radius:5px;
  background:var(--surface-2);border:1px solid var(--border-soft);
}
.wbl-main{flex:1;min-width:0;cursor:pointer}
.wbl-main strong{display:block;font-size:13px;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wbl-main small{display:block;font-size:11px;color:var(--ink-3);margin-top:2px}
.wbl-time{font-size:11px;color:var(--ink-3);white-space:nowrap}

.wb-tag{padding:2px 8px;border-radius:3px;font-size:11px;font-weight:700;white-space:nowrap}
.wb-tag.red{background:rgba(201,21,25,.12);color:#B81C28}.wb-tag.warn{background:rgba(217,119,6,.12);color:#B45309}.wb-tag.ok{background:rgba(24,117,82,.12);color:#187552}
.wb-act{
  height:26px;padding:0 9px;border-radius:4px;border:1px solid var(--border);background:var(--surface);
  color:var(--chrome);font-size:11px;font-weight:700;display:inline-flex;align-items:center;gap:4px;cursor:pointer;white-space:nowrap;
}
.wb-act:hover{border-color:var(--gold);color:var(--crimson)}
.wb-act.urge{border-color:rgba(174,25,34,.28);background:rgba(174,25,34,.08);color:var(--crimson)}
.wb-act.pri{background:var(--crimson);border-color:transparent;color:#FFF8EB}
.dom-pill{padding:2px 7px;border-radius:3px;border:1px solid;font-size:10.5px;font-weight:700;white-space:nowrap;background:var(--surface)}

.wb-bf-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
@media(max-width:1180px){.wb-bf-grid{grid-template-columns:1fr}}
.wbf-card{padding:11px 13px;border-radius:5px;background:var(--surface-2);border:1px solid var(--border-soft);border-left:3px solid #C91519;display:flex;flex-direction:column;gap:6px}
.wbf-top{display:flex;align-items:center;gap:8px;font-size:11px;color:var(--ink-3)}
.wbf-top b{margin-left:auto;font-size:14px}
.wbf-card h4{margin:0;font-size:13px;color:var(--ink)}
.wbf-card p{margin:0;font-size:11.5px;color:var(--ink-2);line-height:1.5}
.wbf-foot{display:flex;justify-content:space-between;align-items:center;font-size:11px;color:var(--ink-3)}

.c-gold{color:#A07424}
.wb-foot{display:flex;justify-content:space-between;font-size:11px;color:var(--ink-3);padding-top:6px;border-top:1px solid var(--border-soft)}

.wb-mask{position:fixed;inset:0;z-index:300;background:rgba(16,32,34,.52);backdrop-filter:blur(4px);display:grid;place-items:center;padding:20px}
.wb-modal{width:min(520px,100%);background:var(--surface);border:1px solid var(--border);border-top:3.5px solid var(--chrome);border-radius:8px;overflow:hidden;box-shadow:0 20px 50px rgba(0,0,0,.28)}
.wb-modal header{padding:14px 18px;background:var(--surface-2);border-bottom:1px solid var(--border-soft);display:flex;justify-content:space-between;align-items:center}
.wb-modal h3{margin:0;font-size:16px;color:var(--chrome)}
.wbm-body{padding:16px 18px;display:flex;flex-direction:column;gap:8px;font-size:12.5px;color:var(--ink-2)}
.wbm-body textarea,.wbm-body input,.wbm-body select{width:100%;padding:8px 10px;border-radius:5px;border:1px solid var(--border);background:var(--surface-2);color:var(--ink);font-family:var(--font);font-size:12.5px}
.wbm-body textarea{resize:vertical}
.wbm-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.wbm-grid label{display:block;margin-bottom:4px;font-size:11.5px;font-weight:600}
.wb-empty{padding:24px;text-align:center;border-radius:6px;background:var(--surface-2);color:var(--ink-3);font-size:12.5px;display:flex;align-items:center;justify-content:center;gap:12px}
.wl-btn.pri{background:var(--crimson);border-color:transparent;color:#FFF8EB}
.wb-modal footer{padding:12px 18px;border-top:1px solid var(--border-soft);display:flex;justify-content:flex-end;gap:8px;background:var(--surface-2)}
.wt-icon{width:30px;height:30px;border-radius:4px;border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.10);color:var(--chrome-ink);display:grid;place-items:center;cursor:pointer}
.wb-ev-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:6px}
.wb-ev-grid label{display:flex;align-items:center;gap:6px;padding:6px 8px;border-radius:4px;background:var(--surface-2);border:1px solid var(--border-soft);font-size:12px;cursor:pointer}
.wb-ev-grid input{width:auto}
</style>
