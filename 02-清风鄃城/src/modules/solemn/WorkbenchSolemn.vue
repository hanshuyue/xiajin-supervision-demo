<script setup lang="ts">
import {deskReturn,type DeskPane} from './deskReturn'
import LogoutButton from './LogoutButton.vue' 
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import {
  LayoutDashboard, ClipboardList, Inbox, ShieldAlert, Scale, History,
  MonitorPlay, Sparkles, Sun, Moon, Search, BellRing, CheckCircle2,
  FilePlus2, Map, Clock, Users,
  FileSearch, Landmark, Layers, AlertTriangle, Check, X,
  RotateCcw, Undo2, Printer, CalendarClock, Radio,
} from 'lucide-vue-next'
import BrandMark from '@/app/BrandMark.vue'
import AssistantPanel from '@/app/AssistantPanel.vue'
import Toaster from '@/app/Toaster.vue'
import { dossierRequest, requestDossier } from '@/app/useDossierAgent'
import { toast } from '@/app/toast'
import { searchAll } from '@/app/search'
import { seats, canVisit } from '@/app/permissions'
import { useSystemStore } from '@/stores/system'
import { useCluesStore } from '@/stores/clues'
import { useSupervisionStore } from '@/stores/supervision'
import { useInspectionStore } from '@/stores/inspection'
import { modules } from '@/app/modules'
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

import CountyDesk from './CountyDesk.vue'
const router = useRouter()
const county = computed(()=>router.currentRoute.value.name==='county.workbench')
import { useDeskMetrics } from './useDeskMetrics'
const system = useSystemStore()
const { pendingClues, overdueClues, doingTasks, closureRate, overdueTotal, isOpinionDisposed, opinionPendingCount, opinionHighPendingCount, opinionDisposedCount } = useDeskMetrics()
const clues = useCluesStore()
const sup = useSupervisionStore()
const insp = useInspectionStore()
const cs = useCasesStore()
const opinion = useOpinionStore()
const risk = useRiskStore()
useBankFlowStore(); useArchiveStore()

const themeStyle = ref<'celadon' | 'parchment'>('celadon')
const aiOpen = ref(false)
const searchQuery = ref('')
const returnedTasks = computed(() => system.tasks.filter(t => t.review?.state === '退回补充'))
const taskFilter = ref<'review' | 'returned' | 'all' | 'doing' | 'overdue' | 'done'>('all')
const clueFilter = ref<'all' | 'overdue' | 'highValue'>('all')
const canSee = (key: Parameters<typeof canVisit>[1]) => canVisit(system.role, key)
const searchResults = computed(() => searchAll(searchQuery.value, item => {
  const module = router.resolve(item.to).meta.module
  return !!module && canSee(module as Parameters<typeof canVisit>[1])
}))
import RoleModules from './RoleModules.vue'
import DeskContent from './DeskContent.vue'
import { groups } from './deskGroups'
const embedded = ref('')
const toolsPane = ref<DeskPane>('')
const expanded = ref(true)
const groupName=ref(county.value?'事项办理':'日常办理')
function selectGroup(name:string){
  intakeOpen.value=false
  groupName.value=name
  const first=groups[system.role].find(([title])=>title===name)?.[1][0]
  embedded.value=first?'/'+first:name==='镇街分析'?'/cockpit?view=matrix':''
  toolsPane.value=name==='查询与常用'?'search':['事项办理','日常办理','归档查询'].includes(name)?'':'modules'
  if(name==='事项办理') countyFilter.value='待办理'
  if(name==='归档查询') countyFilter.value='已办结'
  if(mainEl.value) mainEl.value.scrollTop=0
}
const countyFilter=ref('待办理')
const visiblePages = computed(() => modules.filter(m => canSee(m.key)).flatMap(m => m.features.map(f => ({
  path: '/' + m.key + '/' + f.key, title: f.title,
}))).filter(p => p.path !== '/home/dashboard'))
function pathsFor(kind: 'pins'|'recent') {
  try {
    const storage = kind === 'pins' ? localStorage : sessionStorage
    const entries = JSON.parse(storage.getItem('qingfeng:' + kind + ':' + system.role) || '[]') as string[]
    return entries.filter(path => visiblePages.value.some(p => p.path === path))
  } catch { return [] }
}
const pins = ref(pathsFor('pins'))
const recent = computed(() => toolsPane.value==='links' && !embedded.value ? pathsFor('recent').map(path => visiblePages.value.find(p => p.path === path)!) : [])
watch(() => system.role, () => { pins.value = pathsFor('pins'); toolsPane.value = '' })
function pin(path: string) {
  const next = pins.value.includes(path) ? pins.value.filter(p => p !== path) : [...pins.value, path]
  try {
    localStorage.setItem('qingfeng:pins:' + system.role, JSON.stringify(next))
    pins.value = next
  } catch { toast('当前浏览器未能保存常用入口', 'warn') }
}
const answer = computed(() => {
  const q = searchQuery.value.trim()
  if (!/多少|几项|几件|几条|统计|办结率/.test(q)) return ''
  const town = towns.find(t => q.includes(t.name))
  if (!town && /镇|乡|街道|村|社区|开发区/.test(q)) return '请使用完整镇街名称查询，例如“东李镇有多少条信访线索”。'
  if (/昨天|本周|上周|上月|本月|季度|去年|今年|日期|20\d\d/.test(q)) return '当前问数支持台账现状，分期数据请查看指挥中心红头专报。'
  if (!town && /案卷|补证/.test(q) && canSee('cases')) return '案卷共 '+files.value.length+' 卷，其中材料有缺项的案卷 '+files.value.filter(c=>c.missing).length+' 卷。'
  if (/巡察|整改/.test(q) && canSee('inspection') && !town) {
    const open=issues.value.filter(i=>i.status!=='已销号')
    return '巡察整改未销号 '+open.length+' 项，其中超期 '+open.filter(i=>i.isOver).length+' 项。'
  }
  if (/信访|线索/.test(q) && canSee('clues')) {
    const rows = pendingClues.value.filter(c => !town || c.town === town.id)
    return (town?.name || '全县') + '待处置信访 ' + rows.length + ' 件，其中超期 ' + rows.filter(c => c.dl.state === '已超期').length + ' 件。'
  }
  if (/疑点|风险|预警/.test(q) && canSee('supervision')) {
    if(system.role==='jiandu' && !county.value){
      const pending=risks.value.filter(r=>!town || r.town===town.id)
      return (town?.name || '监督检查室')+'待研判疑点 '+pending.length+' 条，其中高危 '+pending.filter(r=>r.level==='high').length+' 条。'
    }
    const rows = risk.active.filter(r => (!town || r.town === town.id) && canSee(r.to.split('/')[1] as Parameters<typeof canVisit>[1]))
    return (town?.name || '本席位') + '可见疑点 ' + rows.length + ' 条，其中红色 ' + rows.filter(r => r.level === 'high').length + ' 条。'
  }
  if (!town && /任务|办结率|核查/.test(q)) return '核查任务共 ' + system.tasks.length + ' 项，在办 ' + doingTasks.value.length + ' 项，超期 ' + system.overdue.length + ' 项，今日到期 ' + doingTasks.value.filter(t => t.deadline === today()).length + ' 项，办结率 ' + closureRate.value + '%。'
  return ''
})
function openResult(to: string) {
  if(typeof to==='string') openOption(to)
  else openOption(router.resolve(to).fullPath)
}
function openTask(id: string) {
  openOption('/home/tasks?id='+encodeURIComponent(id))
}
const resetOpen = ref(false)
const urgeLetterData = ref<{ id: string; code: string; town: string; target: string; count: number; date: string } | null>(null)
const intakeOpen = ref(false)
const intakeTown = ref('')
const reporterType = ref('身份待核实')
const intakeVillage = ref('')
const intakeAccused = ref('')
const intakeIssue = ref('')
const intakeChannel = ref<Channel>('来信')
const clueDispoId = ref<string | null>(null)
const clueDispoNote = ref('')
const currentClue = computed(() => clues.byId(clueDispoId.value || ''))
const awaiting = computed(() => currentClue.value?.state.review?.state === '待终审')
const drafts = new globalThis.Map<string, string>()
const reviewInbox = ref(false)
watch(clueDispoId, (id, old) => {
  if (old && clueDispoNote.value.trim()) drafts.set(system.role + old, clueDispoNote.value)
  clueDispoNote.value = id ? drafts.get(system.role + id) || '' : ''
})
function finishClue() {
  drafts.delete(system.role + clueDispoId.value)
  clueDispoNote.value = ''
  clueDispoId.value = null
}
function decideClue(approve: boolean) {
  if (!clueDispoId.value || !clues.decideReview(clueDispoId.value, approve, clueDispoNote.value)) return toast('请核对待审状态和审批意见', 'warn')
  finishClue()
  toast(approve ? '终审通过，线索已了结' : '已退回补充')
}
watch(dossierRequest, v => { if (v) aiOpen.value = true })
watch(intakeTown, () => {
  intakeVillage.value = ''
})

const currentSeat = computed(() => seats.find(s => s.key === system.role) || seats[0]!)

import { useRoleBoard } from './useRoleBoard'
const icons = {leader:Landmark,xinfang:Inbox,jiandu:ShieldAlert,xuncha:FileSearch,shenli:Scale}
const departments = seats.map(seat=>({seat,source:useRoleBoard(seat.key)}))
const departmentRows = computed(()=>departments.flatMap(({seat,source})=>source.board.value.rows.map(row=>({
  ...row,seat,soon:row.tag==='临近到期'||('soon' in row && !!row.soon),done:['已办结','已销号'].includes(row.tag)
}))))
const pendingByDesk = computed(()=>{
  const all=departmentRows.value.filter(r=>!r.done)
  return [{key:'county',title:'全县工作台',icon:LayoutDashboard,count:all.length},
    ...seats.map(s=>({key:s.key,title:s.label,icon:icons[s.key],count:all.filter(r=>r.seat.key===s.key).length}))]
})
const { board, risks, issues, files, analysis } = useRoleBoard()
const selected = ref(String(router.currentRoute.value.query.focus || ''))
const statusFilter = ref(String(router.currentRoute.value.query.status || ''))
const section = ref(String(router.currentRoute.value.query.group || ''))
const sliceKey = ref(String(router.currentRoute.value.query.slice || ''))
const segment = computed(()=>{
  const [index,label] = sliceKey.value.split('|')
  const items=index==='stats'?analysis.value.stats:analysis.value.charts[Number(index)]?.bars
  return items?.find(x=>x.label===label)
})
const scope = computed(() => board.value.rows.filter(row => sliceKey.value ? segment.value?.ids.includes(row.id) : selected.value ? row.id===selected.value : statusFilter.value
  ? system.role==='shenli' ? statusFilter.value==='齐备度不足 80%' ? row.rank<80 : row.rank>=80 : row.tag===statusFilter.value
  : row.group===section.value))
const localQuery = ref('')
const showStats = ref(true)
function matches(id:string,...fields:unknown[]){
  if((selected.value || section.value || statusFilter.value || sliceKey.value) && !scope.value.some(row=>row.id===id)) return false
  return [id,...fields].join(' ').toLowerCase().includes(localQuery.value.trim().toLowerCase())
}
const mainEl=ref<HTMLElement>()
const scopedEntry = !!(selected.value || section.value || statusFilter.value || sliceKey.value)
if(!scopedEntry) taskFilter.value='doing'
else toolsPane.value=''
const totals = ref<Record<string,number>>({})
let returnScroll=0
const detailOpen=computed(()=>!!embedded.value && toolsPane.value!=='modules' && embedded.value!=='/opinion/feed')
async function backToList(){
  embedded.value=''
  await nextTick()
  if(mainEl.value) mainEl.value.scrollTop=returnScroll
}
function openOption(target:string) {
  if(!embedded.value && target.startsWith('/')) returnScroll=mainEl.value?.scrollTop||0
  if(target==='work' && detailOpen.value){void backToList();return}
  intakeOpen.value=target==='new'
  if(intakeOpen.value){ embedded.value=''; if(mainEl.value) mainEl.value.scrollTop=0; return }
  embedded.value=target.startsWith('/')?target:''
  if(embedded.value){ if(mainEl.value) mainEl.value.scrollTop=0; return }
  if(target==='search'||target==='links') toolsPane.value=target
  else{
    if(county.value) countyFilter.value=target
    else {
      clearScope()
      taskFilter.value='doing'

    }
    toolsPane.value=''
  }
  if(mainEl.value) mainEl.value.scrollTop=0
}
onBeforeRouteLeave((to,from)=>{
  deskReturn.value=null
  if(!county.value && to.meta.module && !to.meta.desk && to.name!=='login'){
    const path=from.path
    const scroll=mainEl.value?.scrollTop || 0
    deskReturn.value={path,embedded:embedded.value,group:groupName.value,scroll,pane:toolsPane.value,task:taskFilter.value,clue:clueFilter.value,stats:showStats.value,filter:localQuery.value}
  }
})
if(deskReturn.value?.path===router.currentRoute.value.path && !scopedEntry){
  const prev=deskReturn.value
  groupName.value=prev.group
  toolsPane.value=prev.pane
  embedded.value=prev.embedded
  taskFilter.value=prev.task
  clueFilter.value=prev.clue
  showStats.value=prev.stats
  localQuery.value=prev.filter
  onMounted(()=>{ if(mainEl.value) mainEl.value.scrollTop=prev.scroll })
}
deskReturn.value=null
function chooseMetric(label:string) {
  selected.value=section.value=statusFilter.value=''
  taskFilter.value=clueFilter.value='all'
  sliceKey.value=sliceKey.value==='stats|'+label?'':'stats|'+label
  if(!sliceKey.value)taskFilter.value='doing'
  void router.replace({path:'/desk/'+system.role,query:{slice:sliceKey.value || undefined}})
}
function clearScope(keepQuery=false) {
  if(!keepQuery)localQuery.value=''
  selected.value = sliceKey.value = statusFilter.value = section.value = ''
  taskFilter.value='doing'
  clueFilter.value='all'
  void router.replace({path:'/desk/'+system.role})
}
const pendingRisks = computed(() => risks.value.filter(r => matches(r.id,r.title,r.domain,r.village,r.town?townName(r.town):'县直部门'))
  .sort((a,b)=>['high','mid','low'].indexOf(a.level)-['high','mid','low'].indexOf(b.level)||(b.amount||0)-(a.amount||0)))
// 实时时钟
const nowClock = ref('')
const nowDate = ref('')
let timer: number | null = null
function tick() {
  const d = new Date()
  nowClock.value = d.toTimeString().slice(0, 8)
  nowDate.value = `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`
}
const canApproveClosure = computed(() => clues.canReview)


// 仅展示已登记的年度样例统计，核查办结不等于处置。

function onKeyDown(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  if (urgeLetterData.value) urgeLetterData.value = null
  else if (resetOpen.value) resetOpen.value = false
  else if (!embedded.value && toolsPane.value==='search' && searchQuery.value) searchQuery.value = ''
  else if (intakeOpen.value) intakeOpen.value = false
  else if (clueDispoId.value) clueDispoId.value = null
  else if (aiOpen.value) aiOpen.value = false
}
onMounted(() => {
  const {id} = router.currentRoute.value.query
  if (system.role === 'xinfang' && typeof id === 'string' && pendingClues.value.some(c=>c.id===id)) clueDispoId.value=id
  if (system.role === 'xuncha' && typeof id === 'string') requestAnimationFrame(()=>document.getElementById('rectify-'+id)?.scrollIntoView({block:'center'}))
  tick()
  timer = window.setInterval(tick, 1000)
  window.addEventListener('keydown', onKeyDown)
})
onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
  window.removeEventListener('keydown', onKeyDown)
})

const filteredTasks = computed(() => {
  return system.tasks.filter(t=>matches(t.id,t.title,t.assignee,t.deadline))
    .filter(t => {
      if (taskFilter.value === 'review') return t.review?.state === '待终审'
      if (taskFilter.value === 'returned') return t.review?.state === '退回补充'
      if (taskFilter.value === 'doing') return t.status === '处理中'
      if (taskFilter.value === 'overdue') return t.status === '处理中' && t.deadline < today()
      if (taskFilter.value === 'done') return t.status === '已完成'
      return true
    })
    .slice()
    .sort((a, b) => (a.status === b.status ? a.deadline.localeCompare(b.deadline) : a.status === '处理中' ? -1 : 1))
})

const filteredClues = computed(() => {
  return pendingClues.value.filter(c=>matches(c.id,c.townName,c.village,c.channel,c.parsed.fields.issue.value,c.parsed.fields.accused.value))
    .filter(c => {
      if (clueFilter.value === 'overdue') return c.dl.state === '已超期'
      if (clueFilter.value === 'highValue') return c.grading.highValue
      return true
    })
    .sort((a,b)=>a.dl.left-b.dl.left)
})

const rectifyList = computed(() => issues.value.filter(i=>matches(i.id,i.title,i.owner,i.status,i.deadline)).sort((a,b)=>Number(a.status==='已销号')-Number(b.status==='已销号')||a.deadline.localeCompare(b.deadline)))
const enrichedCases = computed(() => files.value.filter(c=>matches(c.id,c.title,c.accused,c.stage)).sort((a,b)=>a.enrich.evidencePct-b.enrich.evidencePct))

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
  const t = towns.find(x => x.id === intakeTown.value)
  if (!t) return toast('请选择所属镇街或单元', 'warn')
  const id = clues.register({
    town: t.id,
    village: intakeVillage.value.trim() || '村居待核实',
    channel: intakeChannel.value,
    receivedAt: today(),
    reporter: reporterType.value,
    content: intakeIssue.value.trim(),
  }, intakeAccused.value.trim() ? { accused: intakeAccused.value.trim(), issue: intakeIssue.value.trim() } : { issue: intakeIssue.value.trim() })
  toast(`已成功登记新线索 ${id} 并入库分流`, 'ok')
  intakeTown.value = ''
  reporterType.value = '身份待核实'
  intakeAccused.value = ''
  intakeIssue.value = ''
  intakeOpen.value = false
  groupName.value='日常办理'
  searchQuery.value = ''; clueFilter.value = 'all'; toolsPane.value = ''
}

function advanceClueFlow(id: string) {
  if (!clues.advance(id, '工作台核查推进，已同步交办承办室')) return toast('请填写处置意见后办理', 'warn')
  toast(`线索 ${id} 已流转至下一执纪环节`, 'ok')
}

function applyClueDisposition(disposition: '谈话函询' | '初步核实' | '予以了结') {
  if (!clueDispoId.value) return
  const id = clueDispoId.value
  if (!clues.setDisposition(id, disposition, clueDispoNote.value)) return toast('请填写处置意见并确认线索状态', 'warn')
  if (disposition === '予以了结' && !canApproveClosure.value) {
    finishClue()
    return toast('已提交委领导或审理室终审')
  }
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
  finishClue()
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
<h1 class="serif">夏津县纪委监委 · {{ county ? '全县综合' : currentSeat.label }}工作台</h1>
            <span class="wt-chop serif">清风夏津</span>
          </div>
<small>{{ county ? '跨岗位事项办理' : currentSeat.tag }}　｜　{{ nowDate }}</small>
        </div>
      </div>

      <div class="wt-actions">
        <button type="button" class="wt-btn" title="切换主题" aria-label="切换主题" @click="themeStyle = themeStyle === 'celadon' ? 'parchment' : 'celadon'">
          <Sun v-if="themeStyle === 'celadon'" :size="13" />
          <Moon v-else :size="13" />
          <span>{{ themeStyle === 'celadon' ? '宣瓷红头' : '青黛玉瓷' }}</span>
        </button>
        <button type="button" class="wt-btn gold" title="纪法智脑" aria-label="纪法智脑" :class="{ on: aiOpen }" @click="aiOpen = !aiOpen">
          <Sparkles :size="13" /><span>纪法智脑</span>
        </button>

        <button class="wt-btn" @click="router.push('/cockpit')">全县总屏</button>
        <button v-if="!county" type="button" class="wt-btn primary" @click="router.push('/screen/'+system.role)">
          <MonitorPlay :size="13" /><span>岗位大屏</span>
        </button>
        <button type="button" v-if="system.role==='leader'" class="wt-icon" @click="resetOpen = true"  title="恢复初始演示数据">
          <RotateCcw :size="13" />
        </button>
        <LogoutButton class="wt-btn" />
      </div>
    </header>

    <div class="wb-body">
      <!-- 左侧工作台专属导航坞（精简结构，不与顶栏席位条重复） -->
      <aside class="wb-rail">
        <div class="desk-heading"><strong>工作台</strong><span>待办</span></div>
        <nav class="wr-nav desk-nav" aria-label="选择工作台">
          <template v-for="d in pendingByDesk" :key="d.key">
          <button type="button" class="desk-choice"
            :aria-expanded="router.currentRoute.value.meta.desk===d.key && expanded"
            :class="{on:router.currentRoute.value.meta.desk===d.key}"
            :aria-current="router.currentRoute.value.meta.desk===d.key?'page':undefined"
            @click="router.currentRoute.value.meta.desk===d.key ? expanded=!expanded : router.push('/desk/'+d.key)">
            <span class="wrn-ic"><component :is="d.icon" :size="16"/></span>
            <span class="wrn-txt"><strong>{{d.title}}</strong></span>
            <em class="wrn-badge">{{d.count}}</em>
          </button>
          <RoleModules side :opened="groupName" @select="selectGroup" v-if="router.currentRoute.value.meta.desk===d.key && expanded" :role="system.role" :county="county" :totals="totals"
            :active="intakeOpen ? 'new' : embedded || toolsPane || (county ? countyFilter : 'work')" :count="d.count" @open="openOption"/>
          </template>
        </nav>
      </aside>

      <!-- 主工作区（全部直接子块 flex: none 防折叠） -->
      <main ref="mainEl" class="wb-main">
        <RoleModules :opened="groupName" :role="system.role" :county="county" :totals="totals"
          :active="intakeOpen ? 'new' : embedded || toolsPane || (county ? countyFilter : 'work')"
          :count="pendingByDesk.find(d=>d.key===system.role)?.count || 0" @open="openOption"/>
        <div v-if="intakeOpen" class="quick-entry">
      <article class="wb-modal">
        <header>
          <h3 class="serif">快速登记新信访问题线索（自动解析入库）</h3>
          <button type="button" aria-label="关闭" @click="intakeOpen = false"><X :size="16" /></button>
        </header>
        <div class="wbm-body">
          <div class="wbm-grid">
            <div>
              <label>所属镇街 / 单元：</label>
              <select v-model="intakeTown"><option value="" disabled>请选择镇街（必选）</option>
                <option v-for="t in towns" :key="t.id" :value="t.id">{{ t.name }}</option>
              </select>
            </div>
            <div>
              <label>涉及村居 / 部门：</label>
              <input v-model="intakeVillage" type="text" placeholder="留空标记为村居待核实" />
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
          <label>反映人身份</label><select v-model="reporterType"><option>身份待核实</option><option>匿名</option><option>实名</option></select>
          <label>反映问题摘要：</label>
          <textarea v-model="intakeIssue" rows="3" placeholder="简述反映事项及相关事实" />
        </div>
        <footer>
          <button type="button" class="wb-act" @click="intakeOpen = false">取消</button>
          <button type="button" class="wb-act pri" :disabled="!intakeTown || !intakeIssue.trim()" @click="submitIntake"><CheckCircle2 :size="13" />提交入库并流转</button>
        </footer>
      </article>
    </div>
        <template v-else-if="embedded">
          <div v-if="detailOpen" class="wm-toolbar">
            <button class="wb-act" @click="backToList">返回{{toolsPane==='search'?'检索结果':toolsPane==='links'?'常用与最近':'岗位清单'}}</button>
          </div>
          <DeskContent :key="embedded" :target="embedded" @close="toolsPane==='modules'?selectGroup(county?'事项办理':'日常办理'):backToList()"/>
        </template>
        <template v-else>
        <section v-if="toolsPane==='links'" class="wb-panel tools-panel">
          <div v-if="pins.length" class="link-tools"><strong>我的常用</strong><button v-for="path in pins" :key="path" @click="openOption(path)">{{ visiblePages.find(p=>p.path===path)?.title }}</button></div>
          <div class="link-tools">
            <strong>最近访问</strong>
            <button v-for="p in recent" :key="p.path" @click="openOption(p.path)">{{ p.title }}</button>
            <span v-if="!recent.length">本次会话尚无访问记录</span>
            <details><summary>自定义常用入口</summary><button v-for="p in visiblePages" :key="p.path" :aria-pressed="pins.includes(p.path)" @click="pin(p.path)">{{ pins.includes(p.path) ? '★' : '☆' }} {{ p.title }}</button></details>
          </div>
        </section>
        <template v-else-if="toolsPane==='search'">
          <div class="wm-toolbar">
          <div class="wt-search">
            <Search :size="14" />
            <input v-model="searchQuery" type="search" @keydown.enter.prevent="!answer && searchQuery.trim() && searchResults[0] && openResult(searchResults[0].to)" placeholder="搜索业务，或问“超期任务有多少项？”" />
            <button v-if="searchQuery" type="button" class="wt-clr" @click="searchQuery = ''"><X :size="12" /></button>
          </div>
          </div>
        <div v-if="!searchQuery.trim()" class="wb-panel link-tools">
          <strong>常用查询</strong>
          <button @click="searchQuery='超期任务有多少项'">超期任务有多少项？</button>
          <button v-if="canSee('clues')" @click="searchQuery='待处置信访有多少件'">待处置信访有多少件？</button>
          <button v-if="canSee('supervision')" @click="searchQuery='高危疑点有多少条'">高危疑点有多少条？</button>
          <button v-if="system.role==='xuncha' || county" @click="searchQuery='巡察整改未销号有多少项'">巡察整改未销号有多少项？</button>
          <button v-if="system.role==='shenli' || county" @click="searchQuery='待补证案卷有多少卷'">待补证案卷有多少卷？</button>
        </div>
        <section v-else class="wb-panel" aria-label="跨模块检索">
          <div class="wp-head"><h3>{{answer ? "台账查询" : "搜索结果 · "+searchResults.length+" 项"}}</h3><button class="wb-act" @click="searchQuery = ''">返回</button></div>
          <p v-if="answer" class="link-tools" role="status"><strong>台账问数 · {{ today() }}</strong>{{ answer }}</p>
          <div v-if="!answer && !searchResults.length" class="wb-empty" role="status">当前岗位没有匹配结果，请更换关键词。</div>
          <button v-for="item in searchResults" :key="item.to" type="button" class="wbl-row result-row" @click="openResult(item.to)">
            <span class="wb-tag">{{ item.type }}</span><span class="wbl-main">{{ item.title }}</span>
          </button>
        </section>
        </template>
        <CountyDesk v-else-if="county" :entries="departmentRows" v-model:status="countyFilter" @counts="totals=$event"/>
        <template v-else>
          <div class="list-tools">
            <label class="wt-search">
              <Search :size="15"/>
              <input v-model="localQuery" type="search" aria-label="搜索当前清单" placeholder="在当前清单中搜索名称、编号或关键词"/>
            </label>
            <button class="wb-act" :aria-expanded="showStats" @click="showStats=!showStats">{{showStats?'收起统计':'统计筛选'}}</button>
            <span class="asof"><CalendarClock :size="14"/> 数据基准日 {{ today() }}</span>
          </div>
          <div v-if="showStats" class="desk-metrics">
          <button v-for="m in analysis.stats" :key="m.label" :aria-pressed="segment?.label===m.label" @click="chooseMetric(m.label)">
            <span>{{m.label}}</span><strong>{{m.value}}</strong>
          </button>
        </div>
        <div v-if="selected || section || statusFilter || sliceKey" class="wm-toolbar">
          <strong>当前筛选 · {{ segment?.label || section || statusFilter || '指定事项' }}（{{ scope.length }}）</strong>
          <button class="wl-btn" @click="clearScope()">查看全部</button>
        </div>
        <section v-if="system.role==='shenli' && clues.canReview && clues.pendingReviews.length"  class="wb-panel">
          <div class="wp-head"><h3>信访待终审 · {{ clues.pendingReviews.length }} 件</h3>
          <button class="wp-more" @click="reviewInbox = !reviewInbox">{{ reviewInbox ? '收起' : '查看待审' }}</button></div>
          <div v-if="reviewInbox" class="wb-list">
            <button v-for="c in clues.pendingReviews" :key="c.id" class="wbl-row result-row" @click="clueDispoId = c.id">
              <strong>{{ c.id }} · {{ c.townName }}</strong><span class="wbl-main">{{ c.state.review?.note }}</span>终审
            </button>
          </div>
        </section>
        <section v-if="system.role === 'leader'" class="wb-panel">
          <div class="wp-head">
            <h3 class="serif"><ClipboardList :size="15" />核查督办与审批（{{ filteredTasks.length }} 项）</h3>
            <div class="wp-tabs">
              <button type="button" :class="{ on: taskFilter === 'doing' }" @click="clearScope(true); taskFilter = 'doing'">在办 ({{ doingTasks.length }})</button>
              <button type="button" :class="{ on: taskFilter === 'overdue' }" @click="clearScope(true); taskFilter = 'overdue'">已超期 ({{ system.overdue.length }})</button>
              <button type="button" :class="{ on: taskFilter === 'review' }" @click="clearScope(true); taskFilter = 'review'">待终审 ({{ system.pendingReviews.length }})</button>
              <button type="button" :class="{ on: taskFilter === 'returned' }" @click="clearScope(true); taskFilter = 'returned'">退回补充 ({{ returnedTasks.length }})</button>
            </div>
          </div>
          <div class="wb-list">
            <div v-if="!filteredTasks.length" class="wb-empty">
              <span>当前筛选条件下暂无匹配核查任务</span>
              <button type="button" class="wb-act" @click="clearScope(); taskFilter = 'doing'; searchQuery = ''">重置筛选</button>
            </div>
            <div v-for="t in filteredTasks" :key="t.id" class="wbl-row">
              <div class="wbl-main" @click="openOption(`/home/tasks?id=${t.id}`)">
                <strong>{{ t.id }} · {{ t.title }}</strong>
                <small>承办人：{{ t.assignee }} ｜ 限期：{{ t.deadline }} ｜ {{ taskTimeState(t, today()) }}</small>
              </div>
              <span class="wb-tag" :class="t.status === '已完成' ? 'ok' : t.deadline < today() ? 'red' : 'warn'">
                {{ t.status === '已完成' ? '已办结' : t.deadline < today() ? '超期' : '处理中' }}
              </span>
              <button v-if="t.status === '处理中'" type="button" class="wb-act" :disabled="!system.canApproveTask" @click="extendTaskDeadline(t.id, t.title)" title="审批延期7日"><CalendarClock :size="12" />延期</button>
              <button v-if="t.status === '处理中'" type="button" class="wb-act" @click="openTask(t.id)"><Check :size="12" />{{ t.review?.state || (system.canApproveTask ? '办结' : '办理') }}</button>
              <button v-if="t.status === '处理中'" type="button" class="wb-act urge" @click="urgeItem(t.id, t.title, t.assignee)">
                <BellRing :size="11" />{{ system.urgeOf(t.id) ? `已催${system.urgeOf(t.id)!.count}` : '催办' }}
              </button>
            </div>
          </div>
        </section>

        <!-- 视图③：信访受理与交办 -->
        <section v-else-if="system.role === 'xinfang'" class="wb-panel">
          <div class="wp-head">
            <h3 class="serif"><Inbox :size="15" />信访受理与分办（{{ filteredClues.length }} 件）</h3>
            <div class="wp-tabs">
              <button type="button" :class="{ on: clueFilter === 'all' }" @click="clearScope(true); clueFilter = 'all'">全部待办</button>
              <button type="button" :class="{ on: clueFilter === 'overdue' }" @click="clearScope(true); clueFilter = 'overdue'">已超期</button>
              <button type="button" :class="{ on: clueFilter === 'highValue' }" @click="clearScope(true); clueFilter = 'highValue'">高价值线索</button>
            </div>
          </div>
          <div class="wb-list">
            <div v-if="!filteredClues.length" class="wb-empty">
              <span>当前筛选条件下暂无待办信访线索</span>
              <button type="button" class="wb-act" @click="clearScope(); clueFilter = 'all'; searchQuery = ''">查看全部待办</button>
            </div>
            <div v-for="c in filteredClues" :key="c.id" class="wbl-row">
              <div class="wbl-main" @click="openOption(`/clues/ledger?id=${c.id}`)">
                <strong>{{ c.parsed.fields.accused.value || c.village }} · {{ c.parsed.fields.issue.value }}</strong>
                <small>{{ c.townName }} · {{ c.village }} · 来源：{{ c.channel }} · 流程：{{ c.state.flow.slice(-1)[0]?.node || '登记受理' }} · {{ c.dl.state === '已超期' ? `已超期 ${Math.abs(c.dl.left)} 天` : `剩余 ${c.dl.left} 天` }}</small>
              </div>
              <span class="wb-tag" :class="c.dl.state === '已超期' ? 'red' : c.grading.highValue ? 'warn' : 'ok'">
                {{ c.dl.state === '已超期' ? '超期' : c.grading.highValue ? '高价值' : '办理中' }}
              </span>
              <button type="button" class="wb-act" v-if="!c.state.review && c.state.node < 2" @click="advanceClueFlow(c.id)" title="推进至下一环节">流转</button>
              <button type="button" class="wb-act pri" @click="clueDispoId = c.id">{{ c.state.review?.state === '待终审' ? (clues.canReview ? '办理终审' : '查看进度') : c.state.review?.state === '退回补充' ? '补充材料' : '定性处置' }}</button>
              <button type="button" class="wb-act urge" @click="urgeItem(c.id, `${c.townName}信访件`, `${c.townName}纪委`)">
                <BellRing :size="11" />{{ system.urgeOf(c.id) ? `已催${system.urgeOf(c.id)!.count}` : '催办' }}
              </button>
            </div>
          </div>
        </section>

        <!-- 视图④：集中整治专办 -->
        <template v-else-if="system.role === 'jiandu'">
          <section class="wb-panel">
            <div class="wp-head">
              <h3 class="serif"><AlertTriangle :size="15" />待研判监督疑点清单（{{ pendingRisks.length }} 条）</h3>
              <button v-if="canSee('supervision')" @click="openOption('/supervision/riskmap')"  class="wp-more">风险一张图 </button>
            </div>
            <div class="wb-list">
              <p v-if="!pendingRisks.length" class="wb-empty">当前没有待核查的专项监督疑点</p>
              <div v-for="f in pendingRisks" :key="f.id" class="wbl-row">
                <span class="dom-pill" :style="{ borderColor: domainColors[f.domain] || '#163C3D', color: domainColors[f.domain] || '#163C3D' }">{{ f.domain }}</span>
                <div class="wbl-main" @click="openOption(f.town ? `/cockpit?town=${f.town}&focus=${encodeURIComponent(f.id)}` : `/cockpit?focus=${encodeURIComponent(f.id)}`)">
                  <strong>{{ f.title }}</strong>
                  <small>{{ f.town ? townName(f.town) : '县直部门' }} · {{ f.village || '本级' }} · {{ f.amount ? f.amount.toLocaleString()+' 元' : '金额未标注' }}</small>
                </div>
<span class="wb-tag" :class="f.level==='high'?'red':f.level==='mid'?'warn':'ok'">{{ f.level==='high'?'高危':f.level==='mid'?'中危':'低危' }}</span>
                <button v-if="f.status === 'open'" type="button" class="wb-act pri" @click="confirmFindingToTask(f)">转办核查</button>
                <span v-else class="wb-tag ok">已转办</span>
              </div>
            </div>
          </section>
        </template>

        <!-- 视图⑤：案卷审理巡察 -->
        <template v-else-if="system.role === 'xuncha' || system.role === 'shenli'">
          <div class="wb-split" :class="{'single-track': !canSee('inspection') || !canSee('cases')}">
            <section v-if="canSee('cases')" class="wb-panel">
              <div class="wp-head">
                <h3 class="serif"><Scale :size="15" />案卷审理与证据核对（{{ enrichedCases.length }} 件）</h3>
                <button v-if="canSee('cases')" @click="openOption('/cases/evidence')"  class="wp-more">案卷中心 </button>
              </div>
              <div class="wb-list">
<p v-if="!enrichedCases.length" class="wb-empty">没有符合条件的案卷</p>
                <div v-for="c in enrichedCases" :key="c.id" class="wbl-row">
                  <div class="wbl-main" @click="openOption(`/cases/evidence?case=${encodeURIComponent(c.id)}`)">
                    <strong>{{ c.id }} · {{ c.accused }}（{{ c.title }}）</strong>
                    <small>阶段：{{ c.stage }} · 证据齐备 {{ c.enrich.evidencePct }}% · {{ c.enrich.reviewOpinion }}</small>
                  </div>
                  <span class="wb-tag ok">{{ c.stage }}</span>
<button class="wb-act pri" @click="openOption('/cases/evidence?case='+encodeURIComponent(c.id))" >核对证据</button>
                </div>
              </div>
            </section>

            <section v-if="canSee('inspection')" class="wb-panel">
              <div class="wp-head">
                <h3 class="serif"><FileSearch :size="15" />巡察整改销号台账（{{ rectifyList.length }} 项）</h3>
              </div>
              <div class="wb-list">
<p v-if="!rectifyList.length" class="wb-empty">没有符合条件的整改事项</p>
                <div v-for="r in rectifyList" :key="r.id" :id="'rectify-'+r.id"  class="wbl-row">
                  <div class="wbl-main" @click="openOption('/inspection/rectify?id='+encodeURIComponent(r.id))">
                    <strong>{{ r.title }}</strong>
                    <small>责任单位：{{ r.owner }} · 限期：{{ r.deadline }}</small>
                  </div>
                  <span class="wb-tag" :class="r.isOver ? 'red' : r.status === '已销号' ? 'ok' : 'warn'">
                    {{ r.isOver ? '超期未结' : r.status }}
                  </span>
                  <button v-if="r.status !== '已销号'" type="button" class="wb-act pri" @click="openOption('/inspection/rectify?id='+encodeURIComponent(r.id))">进入复核</button>
                </div>
              </div>
            </section>
          </div>
        </template>

        </template>
        </template>
        <footer class="wb-foot">
<span>清风夏津 · {{ county ? "全县工作台" : currentSeat.label }}</span>
          <span>内置数据为演示样例，定性、量纪、审批与处置权由纪检干部行使</span>
        </footer>
      </main>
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
    

    <!-- 线索定性处置弹窗 -->
    <div v-if="clueDispoId" class="wb-mask" @click.self="clueDispoId = null">
      <article class="wb-modal">
        <header>
          <h3 class="serif">信访线索执纪定性处置 · {{ clueDispoId }}</h3>
          <button type="button" aria-label="关闭" @click="clueDispoId = null"><X :size="16" /></button>
        </header>
        <div class="wbm-body">
          <strong>{{ currentClue?.townName }} · {{ currentClue?.village }}</strong>
          <p>{{ currentClue?.content }}</p>
          <template v-if="currentClue?.state.review">
            <p>{{ currentClue.state.review.state }} · {{ currentClue.state.review.by }} · {{ currentClue.state.review.at }}</p>
            <p>提交意见：{{ currentClue.state.review.note }}</p>
            <p v-if="currentClue.state.review.reason">退回原因：{{ currentClue.state.review.reason }}</p>
          </template>
          <textarea v-if="!awaiting || clues.canReview" v-model="clueDispoNote" rows="3" :placeholder="awaiting ? '填写终审意见或退回原因（必填）' : '填写处置意见（必填）'" />
        </div>
        <footer v-if="!awaiting">
          <button class="wb-act" :disabled="!clueDispoNote.trim()" @click="applyClueDisposition('谈话函询')">谈话函询</button>
          <button class="wb-act pri" :disabled="!clueDispoNote.trim()" @click="applyClueDisposition('初步核实')">转初步核实</button>
          <button class="wb-act urge" :disabled="!clueDispoNote.trim()" @click="applyClueDisposition('予以了结')">{{ canApproveClosure ? '予以了结闭环' : '提交终审' }}</button>
        </footer>
        <footer v-else-if="clues.canReview">
          <button class="wb-act" :disabled="!clueDispoNote.trim()" @click="decideClue(false)">退回补充</button>
          <button class="wb-act pri" :disabled="!clueDispoNote.trim()" @click="decideClue(true)">终审通过并了结</button>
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
  width:100%;height:100vh;height:100dvh;overflow:hidden;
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
.wr-nav > button{
  display:flex;align-items:center;gap:9px;padding:9px 10px;border-radius:5px;border:1px solid transparent;
  background:transparent;text-align:left;cursor:pointer;color:var(--ink-2);
}
.wr-nav > button:hover{background:var(--surface-2);border-color:var(--border-soft)}
.wr-nav > button.on{background:var(--surface-2);border-color:var(--border);border-left:3px solid var(--crimson)}
.wrn-ic{width:28px;height:28px;border-radius:4px;background:rgba(22,60,61,.08);color:var(--chrome);display:grid;place-items:center;flex:none}
.wr-nav > button.on .wrn-ic{background:var(--crimson);color:#FFF8EB}
.wrn-txt{flex:1;min-width:0;display:flex;flex-direction:column}
.wrn-txt strong{font-size:12.5px;color:var(--ink)}
.wrn-txt small{font-size:10px;color:var(--ink-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wrn-badge{display:inline-grid;place-items:center;min-width:22px;min-height:20px;font-variant-numeric:tabular-nums;font-style:normal;font-size:11px;font-weight:600;padding:1px 6px;border-radius:999px;background:rgba(174,25,34,.10);color:var(--crimson)}
.wr-nav > button.on .wrn-badge{background:var(--crimson);color:#FFF8EB}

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

.wb-kpi-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px}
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
.due-group{margin:12px 16px;padding:12px;border:1px solid var(--border);border-radius:8px}
.due-group h3{font-size:14px;margin-bottom:6px}
.due-group b{color:var(--crimson)}
.result-row{width:100%;text-align:left}
.result-row:hover,.due-group a:hover{background:var(--surface-2)}
.wp-head,.wp-tabs{flex-wrap:wrap}
.weekline{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:12px;color:var(--ink-2);font-variant-numeric:tabular-nums}
.weekline b{color:var(--chrome)}
.wb-modal button:disabled{opacity:.48;cursor:not-allowed}
.wbm-body{max-height:60dvh;overflow:auto;overflow-wrap:anywhere}
.tools-panel{max-height:43vh;overflow:auto}
.link-tools{display:flex;gap:10px;flex-wrap:wrap;align-items:center;font-size:13px;padding:10px 14px}
.link-tools details{width:100%}
.link-tools summary{cursor:pointer}
.link-tools a,.link-tools button{padding:5px 9px;border:1px solid var(--border);background:var(--surface);color:var(--chrome);border-radius:5px}
.link-tools button{margin:5px 4px 0 0}
.link-tools button[aria-pressed=true]{background:var(--chrome);color:white}
.wt-links,.wm-toolbar{flex-wrap:wrap}
.wb-split.single-track{grid-template-columns:minmax(0,1fr)}
</style>

<style scoped>
.desk-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.desk-metrics button{display:flex;align-items:center;padding:13px;gap:6px;background:var(--surface);color:var(--chrome);border:1px solid var(--border);border-radius:6px;cursor:pointer;font-size:12px}
.desk-metrics strong{font-size:20px;margin-left:auto}
.desk-metrics button:hover,.desk-metrics button[aria-pressed=true]{background:var(--chrome);color:white}
@media(max-width:1000px){.desk-metrics{grid-template-columns:1fr 1fr;gap:5px}.desk-metrics button{padding:6px}}
</style>

<style scoped>
.wb-rail{gap:9px;scrollbar-width:thin}
.desk-heading{display:flex;justify-content:space-between;align-items:center;padding:3px 11px 4px;font-size:13px;color:var(--chrome)}
.desk-heading span{font-size:11px;color:var(--ink-3)}
.desk-nav > button{padding:7px 10px}
@media(max-width:1000px){.desk-heading{display:none}}
</style>

<style scoped>
.wb-main{
  --desk-pad:clamp(16px,2vw,36px);
  --desk-gap:clamp(14px,1.25vw,22px);
  --desk-shadow:0 2px 6px rgba(23,52,51,.035);
  gap:var(--desk-gap);padding:0 var(--desk-pad) 20px;scroll-padding-top:78px;
  scrollbar-width:thin;scrollbar-color:var(--border) transparent;
  background:color-mix(in srgb,var(--bg) 62%,var(--surface));
}
.wb-system.theme-celadon .wb-main{--surface:#fff;--surface-2:#eff5f4;--ink:#182f31;--ink-2:#496062;--ink-3:#64797b}
.wb-main .wb-panel,.wb-main .wm-toolbar,.wb-main .desk-metrics button{border:1px solid var(--border-soft);border-radius:9px;box-shadow:var(--desk-shadow)}
.wb-main .wb-panel{padding:20px 22px 14px}
.wb-main .wp-head h3{font-size:17px}
.wb-main .wp-tabs{gap:4px;padding:3px;background:var(--surface-2);border-radius:7px}
.wb-main .wp-tabs button{font-size:12px;height:30px;border:0;background:transparent;color:var(--ink-2)}
.wb-main .wp-tabs button.on{background:var(--surface);color:var(--chrome);box-shadow:0 1px 4px #102e3020}
.wb-main .wb-act{min-height:31px;padding:0 12px;border-radius:6px;font-size:12px}
.wb-main .wb-act.pri,.wb-main .wl-btn.pri{background:var(--chrome);color:var(--chrome-ink)}
.wb-main .wb-tag{padding:3px 9px;font-size:12px;font-weight:500;border-radius:5px}
.wb-main .wbl-row:last-child{border-bottom:none}
.wb-main .wb-foot{margin-top:auto;padding:12px 0 0;gap:8px;flex-wrap:wrap}
.wb-main .wt-search{min-height:40px;border-radius:7px}
.wb-main .wt-search input{font-size:14px}

@media(max-width:1050px){:global(#app .wb-system .wb-main){--desk-pad:12px;padding:0 12px 15px}.wb-main .wb-panel{padding:14px}}

.desk-bar,.list-tools,.desk-bar nav{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.desk-bar,.list-tools{justify-content:space-between}
.desk-bar{border-bottom:1px solid var(--border);padding:0 0 1px}
.desk-bar nav{gap:18px}
.desk-bar nav button{font-size:14px;font-weight:600;color:var(--ink-2);padding:10px 4px 13px;cursor:pointer;border-bottom:3px solid transparent}
.desk-bar nav button[aria-pressed=true]{color:var(--chrome);border-color:var(--crimson)}
.desk-bar nav button:hover{color:var(--crimson)}
.list-tools .wt-search{background:var(--surface);height:35px;border-color:var(--border)}
.list-tools .wl-btn{background:var(--surface)}
.wb-list{gap:0}
.wb-list .wbl-row{background:transparent;border:0;border-radius:0;padding:14px 8px;border-bottom:1px solid var(--border-soft)}
.wb-list .wbl-row:hover{background:var(--surface-2)}
.wb-list .wbl-main strong{font-size:14px;font-weight:600}
.wb-list .wbl-main small{margin-top:5px;font-size:12px;color:var(--ink-2)}
.wb-act{text-decoration:none}
@media(max-width:720px){.desk-bar nav{gap:10px}.desk-bar nav button{padding:6px 1px;font-size:13px}.list-tools .wt-search{min-width:150px}}
</style>

<style scoped>
.option-path{display:flex;align-items:center;gap:15px;font-size:13px;color:var(--ink-2)}
.option-path button{color:var(--chrome);font-weight:600;cursor:pointer}
.option-path span{padding-left:15px;border-left:1px solid var(--border);margin-right:auto}
.option-path .pri{color:white}
</style>

<style scoped>

.wr-nav.desk-nav{gap:3px}
@media(max-width:1050px){
  :global(#app .wb-system .wb-rail .desk-nav){display:grid;grid-template-columns:repeat(6,minmax(max-content,1fr));overflow:auto;max-height:32vh}
  .desk-nav > .desk-choice{grid-row:1}
  .desk-nav > .directory{grid-column:1/-1;grid-row:2}
  .desk-heading{display:none}
}
</style>

<style scoped>
.quick-entry .wb-modal{width:100%;box-shadow:none;max-height:none}
.quick-entry .wbm-body{max-height:none}
</style>

<style scoped>
.asof{display:inline-flex;align-items:center;gap:6px;color:var(--ink-2);font-size:12px}
@media(max-width:720px){
  :global(#app .wb-system .wb-topbar){padding:0 6px}
  :global(#app .wb-system .wb-rail .desk-nav){grid-template-columns:repeat(3,minmax(0,1fr));max-height:30dvh;overflow-x:hidden}
  :global(#app .wb-rail .desk-nav > .desk-choice){grid-row:auto;justify-content:center;text-align:center;padding:5px 2px;min-width:0}
  .desk-nav > .directory{grid-row:3;grid-column:1/-1;position:static;width:100%;border-top:1px solid var(--border-soft);padding-top:5px}
  .desk-nav .wrn-txt strong{font-size:12px}
  .wt-actions{min-width:0}
  .wt-btn.primary svg{display:none}
  .wt-actions .wt-btn{font-size:12px}
  .list-tools{gap:6px}
  .wb-main .wbl-main strong{white-space:normal;overflow-wrap:anywhere}
  .wb-main .wp-tabs{width:100%;gap:2px}
  .wb-main .wp-tabs button{flex:1 0 auto}
}
</style>