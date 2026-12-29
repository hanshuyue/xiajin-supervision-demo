<script setup lang="ts">
import { showCode } from '@/app/code'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowUpRight, CheckCheck, ClipboardList, Scale, BadgeCheck, ShieldCheck, MapPin, BellRing, FilePenLine, Download, Upload, Send } from 'lucide-vue-next'
import { csvSafeCell, downloadText } from '@/app/download'
import { UiCard, UiTabs, UiTag, RiskBadge, UiButton, UiDrawer, UiEmpty, UiTimeline } from '@/design/ui'
import { useSystemStore } from '@/stores/system'
import { useRiskStore } from '@/stores/risk'
import { useInspectionStore } from '@/stores/inspection'
import { useCasesStore } from '@/stores/cases'
import { UiModal, UiSelect } from '@/design/ui'
import { useRecordQuery } from '@/app/useRecordQuery'
import { moduleOf, featureOf } from '@/app/modules'
import { townName } from '@/mock/geo'
import { today, persisted } from '@/stores/persist'
import { addDays, taskTimeState } from '@/engines/deadline'
import { useQueryTab } from '@/app/useQueryTab'
import { toast } from '@/app/toast'
import type { TaskConclusion } from '@/types'

const router = useRouter()
const system = useSystemStore()
const risk = useRiskStore()
const inspection = useInspectionStore(), cases = useCasesStore()
const caseDialog = ref(false), caseId = ref('')
function linkCase() {
  if (!task.value || !cases.cases.some(c => c.id === caseId.value)) return
  task.value.caseId = caseId.value
  caseDialog.value = false
  escalate('关联案件审理案卷', `/cases/evidence?case=${encodeURIComponent(caseId.value)}&task=${encodeURIComponent(task.value.id)}`)
}
function linkRectify() {
  if (!task.value) return
  const id = inspection.createRectifyFromTask(task.value)
  if (!id) return
  task.value.rectifyId = id
  escalate('整改销号', `/inspection/rectify?id=${encodeURIComponent(id)}`)
}
const openId = useRecordQuery()
const filter = useQueryTab('view', '处理中'), result = ref('')
const conclusion = ref<TaskConclusion | ''>('')
const evidenceOptions = ['原始合同/凭证', '银行流水明细', '谈话核实笔录', '现场踏勘照片', '村务公示记录']
const pickedAttachments = ref<string[]>([])
const customFileNames = ref<string[]>([])
const selectedIds = ref<string[]>([])
const batchAssignee = ref('')
const replyDrafts = ref<Record<string, string>>({})
const query = ref(''), assignee = ref(''), from = ref(''), to = ref('')
const assignees = computed(() => [...new Set([...system.tasks.map(t => t.assignee), '监督检查室', '第一纪检监察室', '信访室', '巡察办'])])
const returnReason = ref('')
const editable = computed(() => task.value?.status === '处理中' && task.value.review?.state !== '待终审')
type TaskDraft = { result: string; conclusion: TaskConclusion | ''; attachments: string[] }
const drafts = persisted<Record<string, string | TaskDraft>>('task-result-drafts', () => ({}))
function resetFilters() { query.value = ''; assignee.value = ''; from.value = ''; to.value = ''; filter.value = '全部' }
function saveDraft() {
  if (!task.value || !editable.value) return
  drafts.value[task.value.id] = {
    result: result.value, conclusion: conclusion.value, attachments: [...pickedAttachments.value],
  }
  toast('核查草稿已保存')
}
function toggleAtt(name: string) {
  pickedAttachments.value = pickedAttachments.value.includes(name)
    ? pickedAttachments.value.filter(x => x !== name)
    : [...pickedAttachments.value, name]
}
function onUploadEvidence(e: Event) {
  const files = Array.from((e.target as HTMLInputElement).files || [])
  for (const f of files) {
    const label = `附件：${f.name}`
    if (!customFileNames.value.includes(label)) customFileNames.value.push(label)
    if (!pickedAttachments.value.includes(label)) pickedAttachments.value.push(label)
  }
  ;(e.target as HTMLInputElement).value = ''
  if (files.length) toast(`已登记 ${files.length} 份佐证材料（本地演示校验）`, 'ok')
}
function toggleSelect(id: string) {
  selectedIds.value = selectedIds.value.includes(id) ? selectedIds.value.filter(x => x !== id) : [...selectedIds.value, id]
}
const allSelected = computed(() => rows.value.length > 0 && rows.value.every(r => selectedIds.value.includes(r.id)))
function toggleSelectAll() {
  selectedIds.value = allSelected.value ? [] : rows.value.map(r => r.id)
}
function batchUrge() {
  const list = system.tasks.filter(t => selectedIds.value.includes(t.id) && t.status === '处理中')
  if (!list.length) { toast('请先勾选处理中的核查任务', 'info'); return }
  for (const t of list) {
    const overdueDays = t.deadline < today() ? Math.max(1, Math.round((Date.parse(today()) - Date.parse(t.deadline)) / 86400000)) : 0
    system.urgeTarget(t.id, { module: t.module, targetLabel: t.title, assignee: t.assignee, overdueDays })
  }
  toast(`已批量催办 ${list.length} 项核查任务并同步驾驶舱`, 'ok')
  selectedIds.value = []
}
function batchReassign() {
  if (!batchAssignee.value || !selectedIds.value.length) return
  let count = 0
  for (const t of system.tasks) {
    if (selectedIds.value.includes(t.id) && t.status === '处理中') { t.assignee = batchAssignee.value; count++ }
  }
  if (count) {
    system.log('home', '修改', `批量分办(${count}项)`, `批量调整承办部门至「${batchAssignee.value}」`)
    toast(`已将 ${count} 项任务批量分办至「${batchAssignee.value}」`, 'ok')
  }
  selectedIds.value = []
  batchAssignee.value = ''
}
function exportTasksCsv() {
  const list = selectedIds.value.length ? rows.value.filter(r => selectedIds.value.includes(r.id)) : rows.value
  const header = ['任务编号', '任务名称', '来源', '级别', '承办部门', '期限', '状态', '催办次数'].map(csvSafeCell).join(',')
  const body = list.map(t => [t.id, t.title, t.sourceLabel, t.level, t.assignee, t.deadline, t.status, system.urgeOf(t.id, t.sourceId)?.count || 0].map(csvSafeCell).join(',')).join('\n')
  downloadText(`核查任务台账_${today()}.csv`, `\uFEFF${header}\n${body}`, 'text/csv;charset=utf-8')
  system.log('home', '导出', '核查任务台账', `导出 ${list.length} 项任务表格`)
  toast(`已导出 ${list.length} 项核查任务台账（CSV）`, 'ok')
}
function sendDirectiveReply(targetId: string, directiveId: string) {
  const text = (replyDrafts.value[directiveId] || '').trim()
  if (!text) return
  system.replyDirective(targetId, directiveId, text)
  replyDrafts.value[directiveId] = ''
  toast('已回传办理进展至驾驶舱并留痕', 'ok')
}
const rows = computed(() => system.tasks.filter(t =>
  (filter.value === '全部' || t.review?.state === filter.value || (filter.value === '超期' ? t.status === '处理中' && t.deadline < today() : filter.value === '即将到期' ? t.status === '处理中' && t.deadline >= today() && t.deadline <= addDays(today(),3) : filter.value === '今日到期' ? t.status === '处理中' && t.deadline === today() : t.status === filter.value)) &&
  (!query.value.trim() || `${t.id} ${t.title} ${t.sourceLabel}`.toLowerCase().includes(query.value.trim().toLowerCase())) &&
  (!assignee.value || t.assignee === assignee.value) && (!from.value || t.deadline >= from.value) && (!to.value || t.deadline <= to.value)
).sort((a, b) => Number(a.status === '已完成') - Number(b.status === '已完成') || a.deadline.localeCompare(b.deadline)))
const task = computed(() => system.tasks.find(t => t.id === openId.value))
const taskUrge = computed(() => task.value ? system.urgeOf(task.value.id, task.value.sourceId) : undefined)
const taskDirectives = computed(() => task.value ? system.directivesFor(task.value.id, task.value.sourceId) : [])
const linkedRisk = computed(() => task.value ? risk.items.find(r => r.id === task.value!.sourceId) : undefined)
const open = computed({ get: () => Boolean(task.value), set: v => { if (!v) openId.value = null } })
watch(openId, id => {
  const draft = id && editable.value ? drafts.value[id] : undefined
  const previous = typeof draft === 'object' ? draft : task.value?.review
  returnReason.value = ''
  result.value = typeof draft === 'string' ? draft : previous?.result ?? ''
  conclusion.value = previous?.conclusion || ''
  pickedAttachments.value = [...(previous?.attachments || [])]
  customFileNames.value = pickedAttachments.value.filter(a => !evidenceOptions.includes(a))
  if (id && task.value) system.log(task.value.module, '查看', id, '查看核查任务')
}, { immediate: true })
function complete() {
  if (!task.value || !result.value.trim() || !conclusion.value || !pickedAttachments.value.length) return
  if (!system.completeTask(task.value.id, result.value.trim(), {
    conclusion: conclusion.value,
    attachments: [...pickedAttachments.value],
  })) return toast('任务状态已变化，请检查核查材料', 'warn')
  delete drafts.value[task.value.id]
  if (!system.canApproveTask) return toast('已提交终审，可在待终审列表查看', 'ok')
  toast(`已办结核查任务 ${task.value.id}（结论：${conclusion.value}），可一键流转下阶段`, 'ok')
}
function decide(approve: boolean) {
  if (!task.value || !system.reviewTask(task.value.id, approve, returnReason.value)) return
  if (!approve) {
    result.value = task.value.review!.result
    conclusion.value = task.value.review!.conclusion
    pickedAttachments.value = [...task.value.review!.attachments]
  }
  toast(approve ? '终审通过，任务已办结' : '已退回补充', 'ok')
  returnReason.value = ''
}
function escalate(label: string, path: string) {
  if (!task.value) return
  system.escalateTask(task.value.id, label)
  toast(`已将 ${task.value.id} 流转至「${label}」并留痕`, 'ok')
  openId.value = null
  void router.push(path)
}
const sourcePath = (t: { module: string; feature: string; sourceId: string }) => t.module === 'opinion' ? `/opinion/alerts?topic=${encodeURIComponent(t.sourceId)}` : `/${t.module}/${t.feature}?id=${encodeURIComponent(t.sourceId)}`
</script>
<template>
  <div class="page">
    <UiCard flush>
      <template #title><UiTabs v-model="filter" size="sm" :items="[{ value: '处理中', label: '处理中', count: system.tasks.filter(t => t.status === '处理中').length }, { value: '待终审', label: '待终审', count: system.pendingReviews.length }, { value: '退回补充', label: '退回补充', count: system.tasks.filter(t=>t.review?.state==='退回补充').length }, { value: '今日到期', label: '今日到期', count: system.tasks.filter(t => t.status === '处理中' && t.deadline === today()).length }, { value: '即将到期', label: '三日内到期' }, { value: '超期', label: '超期', count: system.overdue.length }, { value: '已完成', label: '已完成' }, { value: '全部', label: '全部' }]" /></template>
      <template #extra>
        <div class="extra-bar">
          <UiButton size="sm" :icon="Download" @click="exportTasksCsv">{{ selectedIds.length ? `导出勾选(${selectedIds.length})` : '导出台账表格' }}</UiButton>
          <span class="muted note">人工确认疑点后生成，系统不自动立案</span>
        </div>
      </template>
      <div v-if="selectedIds.length" class="batch-bar" role="region" aria-label="批量办理工具栏">
        <strong>已勾选 {{ selectedIds.length }} 项</strong>
        <UiButton size="sm" variant="secondary" :icon="BellRing" @click="batchUrge">批量催办</UiButton>
        <select v-model="batchAssignee" class="select sm-sel" aria-label="批量调整承办部门">
          <option value="">选择批量分办部门…</option>
          <option v-for="a in assignees" :key="a" :value="a">{{ a }}</option>
        </select>
        <UiButton size="sm" variant="primary" :disabled="!batchAssignee" @click="batchReassign">确认分办</UiButton>
        <UiButton size="sm" variant="ghost" @click="selectedIds = []">取消勾选</UiButton>
      </div>
      <div class="record-filters" aria-label="任务筛选">
        <label>搜索任务<input v-model="query" class="input" type="search" placeholder="编号、事项、来源" /></label>
        <label>承办人员<select v-model="assignee" class="select"><option value="">全部承办</option><option v-for="a in assignees" :key="a">{{ a }}</option></select></label>
        <label>期限起始<input v-model="from" class="input" type="date" :max="to || undefined" /></label>
        <label>期限结束<input v-model="to" class="input" type="date" :min="from || undefined" /></label>
        <UiButton size="sm" @click="resetFilters">重置筛选</UiButton><span class="muted" role="status">{{ rows.length }} / {{ system.tasks.length }} 项 · 期限从近到远</span>
      </div>
      <UiEmpty v-if="!rows.length" :icon="ClipboardList" title="暂无匹配任务" text="可调整状态、关键词、承办或期限筛选。"><UiButton size="sm" @click="resetFilters">查看全部任务</UiButton></UiEmpty>
      <div v-else class="tbl-wrap task-cards"><table class="tbl">
        <thead><tr><th style="width:34px"><input type="checkbox" :checked="allSelected" aria-label="全选当前任务" @change="toggleSelectAll" /></th><th>任务编号</th><th>任务</th><th>来源</th><th>关注级别</th><th>承办</th><th>期限</th><th>办理状态 / 时限</th><th>操作</th></tr></thead>
        <tbody><tr v-for="t in rows" :key="t.id" :class="{ active: openId === t.id }" style="cursor:pointer" @click="openId = t.id">
          <td @click.stop><input type="checkbox" :checked="selectedIds.includes(t.id)" :aria-label="`勾选任务 ${t.id}`" @change="toggleSelect(t.id)" /></td>
          <td class="num link">{{ t.id }}</td><td><strong>{{ t.title }}</strong><div class="muted sub">{{ t.createdAt }} 创建<span v-if="system.urgeOf(t.id, t.sourceId)" class="urge-pill">已催{{ system.urgeOf(t.id, t.sourceId)!.count }}次</span><span v-if="system.directivesFor(t.id, t.sourceId).length" class="dir-pill">有批示</span></div></td>
          <td>{{ moduleOf(t.module)?.short }}<div class="muted sub">{{ t.sourceLabel }}</div></td>
          <td><RiskBadge :level="t.level" /></td><td>{{ t.assignee }}</td>
          <td class="num" :class="{ over: t.status === '处理中' && t.deadline < today() }">{{ t.deadline }}</td>
          <td><UiTag :tone="t.status === '已完成' ? 'green' : t.deadline < today() ? 'red' : 'blue'" dot>{{ t.status === '已完成' ? t.status : t.review?.state || t.status }}</UiTag><div v-if="t.status === '处理中'" class="sub" :class="{ over: t.status === '处理中' && t.deadline < today() }">{{ taskTimeState(t, today()) }}</div></td><td><UiButton size="sm" :aria-label="`查看任务 ${t.id}`" @click.stop="openId = t.id">{{ t.status === '处理中' ? '办理' : '查看' }}</UiButton></td>
        </tr></tbody>
      </table></div>
    </UiCard>
    <UiDrawer v-model="open" :title="task?.title" :subtitle="task ? `${task.id} · ${moduleOf(task.module)?.title} / ${featureOf(task.module, task.feature)?.title || task.sourceLabel}` : ''">
      <template v-if="task">
        <div class="tags"><RiskBadge :level="task.level" /><UiTag :tone="task.status === '已完成' ? 'green' : 'blue'">{{ task.status }}</UiTag><UiTag v-if="task.conclusion" :tone="task.conclusion === '失实' ? 'green' : 'red'">结论：{{ task.conclusion }}</UiTag><UiTag v-if="task.escalatedTo" tone="gold">已流转：{{ task.escalatedTo }}</UiTag><UiTag v-if="task.status === '处理中'" :tone="task.deadline < today() ? 'red' : 'gray'">{{ taskTimeState(task, today()) }}</UiTag><UiTag tone="gray">承办：{{ task.assignee }}</UiTag><UiTag :tone="task.deadline < today() && task.status === '处理中' ? 'red' : 'gray'">期限 {{ task.deadline }}</UiTag></div>

        <!-- 双向闭环：来自驾驶舱的催办提醒与领导批示（承办人可原地回传进展） -->
        <div v-if="taskUrge || taskDirectives.length" class="cockpit-sync-box">
          <div v-if="taskUrge" class="sync-urge">
            <BellRing :size="14" />
            <div>
              <strong>驾驶舱督办催办（累计 {{ taskUrge.count }} 次）</strong>
              <small>最近催办：{{ taskUrge.lastAt }}（{{ taskUrge.lastBy }}）{{ taskUrge.escalated ? ` · ${taskUrge.escalated}` : '' }}</small>
            </div>
          </div>
          <div v-for="d in taskDirectives" :key="d.id" class="sync-dir">
            <div class="sd-h"><span><FilePenLine :size="13" />领导批示 · {{ d.user }}</span><small class="num">{{ d.time }}</small></div>
            <p class="sd-txt">{{ d.text }}</p>
            <div v-if="d.reply" class="sd-replied">已回传进展（{{ d.replyBy }} {{ d.replyAt }}）：{{ d.reply }}</div>
            <div v-else class="sd-reply-row">
              <input v-model="replyDrafts[d.id]" class="input" placeholder="填报核查进展或延期说明，回传至驾驶舱…" />
              <UiButton size="sm" variant="secondary" :icon="Send" :disabled="!(replyDrafts[d.id] || '').trim()" @click="sendDirectiveReply(d.targetId, d.id)">回传</UiButton>
            </div>
          </div>
        </div>
        <div class="source-row">
          <RouterLink :to="sourcePath(task)" class="source"><div><small>业务依据</small><strong>{{ task.sourceLabel }}</strong><span class="num">{{ showCode(task.sourceId) }}</span></div><ArrowUpRight :size="18" /></RouterLink>
          <RouterLink v-if="linkedRisk?.town" :to="`/supervision/riskmap?town=${encodeURIComponent(townName(linkedRisk.town))}&focus=${encodeURIComponent(linkedRisk.id)}`" class="map-jump"><MapPin :size="15" /><span>回看地图定位</span></RouterLink>
        </div>
        <UiTimeline :items="[{ time: task.createdAt, title: '人工确认并生成任务', text: `来源：${task.sourceLabel}`, tone: 'red' }, ...(task.completedAt ? [{ time: task.completedAt, title: `人工完成核查${task.conclusion ? `（${task.conclusion}）` : ''}`, text: `${task.result || ''}${task.attachments?.length ? ` · 佐证：${task.attachments.join('、')}` : ''}`, tone: 'green' as const }] : []), ...(task.escalatedTo ? [{ time: task.completedAt || today(), title: `闭环流转至「${task.escalatedTo}」`, text: '已留痕并关联下阶段业务卷宗', tone: 'ai' as const }] : [])]" />
        <div v-if="task.review" class="review-info">
          <strong>{{ task.review.state }} · {{ task.review.submittedBy }} · {{ task.review.submittedAt }}</strong>
          <p>核查结论：{{ task.review.conclusion }} · {{ task.review.result }}</p>
          <p>佐证：{{ task.review.attachments.join('、') }}</p>
          <p v-if="task.review.reviewedBy">{{ task.review.reviewedBy }} · {{ task.review.reviewedAt }} {{ task.review.reason }}</p>
          <textarea v-if="task.review.state==='待终审' && system.canApproveTask" v-model="returnReason" class="textarea" rows="2" placeholder="退回时请填写补充要求" />
        </div>
        <details v-if="task.reviewHistory?.length"><summary>历次退回记录（{{ task.reviewHistory.length }}）</summary>
          <p v-for="(r,i) in task.reviewHistory" :key="i">{{ r.reviewedAt }} · {{ r.reviewedBy }} · {{ r.reason }}</p>
        </details>
        <div v-if="editable" class="complete">
          <div class="conc-row">
            <span class="label">核查结论（必填）</span>
            <div class="conc-pills">
              <button v-for="c in (['属实', '部分属实', '失实'] as TaskConclusion[])" :key="c" type="button" :class="{ on: conclusion === c }" @click="conclusion = c">{{ c }}</button>
            </div>
          </div>
          <div class="att-row">
            <div class="att-head">
              <span class="label">归档佐证材料</span>
              <label class="upload-pill"><Upload :size="12" /><span>登记本地附件名称</span><input type="file" multiple hidden @change="onUploadEvidence" /></label>
            </div>
            <div class="att-pills">
              <button v-for="a in [...evidenceOptions, ...customFileNames]" :key="a" type="button" :class="{ on: pickedAttachments.includes(a) }" @click="toggleAtt(a)">{{ a }}</button>
            </div>
          </div>
          <label class="label" for="task-result">核查情况与定性建议（由承办人员填写）</label>
          <p class="muted sub">草稿仅保存在当前浏览器。演示版只登记材料名称，不保存文件内容。</p>
          <textarea id="task-result" v-model="result" class="textarea" rows="3" placeholder="例如：已调阅原始合同与农商行流水，确认未入公账差额 24,000 元转入亲属关联账户，建议移送审查调查。" />
        </div>
        <div v-else-if="task.status === '已完成'" class="escalate-box">
          <h5>核查办结后续闭环处置</h5>
          <p class="muted sub">依据核查结论一键衔接审理案卷、整改销号或澄清正名，形成全链条工作闭环。</p>
          <div class="esc-btns">
            <UiButton v-if="task.conclusion !== '失实'" size="sm" variant="primary" :icon="Scale" @click="caseId = task.caseId || ''; caseDialog = true">关联审理案卷</UiButton>
            <UiButton v-if="task.conclusion !== '失实'" size="sm" variant="secondary" :icon="BadgeCheck" @click="linkRectify">下发整改销号</UiButton>
            <UiButton size="sm" variant="soft" :icon="ShieldCheck" @click="escalate('澄清正名建议', `/opinion/reports?kind=clarify&task=${encodeURIComponent(task.id)}&topic=${encodeURIComponent(task.sourceId)}`)">转入澄清正名</UiButton>
          </div>
        </div>
      </template>
      <template #footer>
        <template v-if="editable">
          <UiButton @click="saveDraft">保存草稿</UiButton>
          <UiButton variant="primary" :icon="CheckCheck" :disabled="!result.trim() || !conclusion || !pickedAttachments.length" @click="complete">{{ system.canApproveTask ? '记录结果并完成' : '提交终审' }}</UiButton>
        </template>
        <template v-else-if="task?.review?.state === '待终审' && system.canApproveTask">
          <UiButton :disabled="!returnReason.trim()" @click="decide(false)">退回补充</UiButton>
          <UiButton variant="primary" @click="decide(true)">通过并办结</UiButton>
        </template>
      </template>
    </UiDrawer>
    <UiModal v-model="caseDialog" title="选择关联案卷">
      <p>请选择经人工确认对应的既有案卷，保留来源任务关联。</p>
      <UiSelect v-model="caseId" label="关联案卷" :options="cases.cases.map(c => ({value: c.id, label: `${c.id} · ${c.title}`}))" />
      <template #footer><UiButton @click="caseDialog = false">取消</UiButton><UiButton variant="primary" :disabled="!caseId" @click="linkCase">确认关联并查看</UiButton></template>
    </UiModal>
  </div>
</template>
<style scoped>
.note{font-size:13px}
.link{color:var(--red);font-weight:600}
.sub{font-size:12px}
.over{color:var(--risk-high);font-weight:600}
.tags{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px}
.source-row{display:flex;gap:8px;align-items:stretch;margin-bottom:18px}
.source{flex:1;display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:var(--r-md);background:var(--cream);box-shadow:inset 0 0 0 1px var(--gold-line);color:#6E4E12}
.map-jump{display:inline-flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;padding:8px 12px;border-radius:var(--r-md);background:var(--surface-2);border:1px solid var(--line-2);color:var(--red);font-size:12px;font-weight:600;white-space:nowrap}
.map-jump:hover{border-color:var(--red);background:var(--red-25)}
.source div{flex:1}
.source small{display:block;font-size:12px;opacity:.8}
.source strong{display:block;font-size:15px}
.source span{font-size:12px}
.source:hover{box-shadow:inset 0 0 0 1px var(--gold)}
.review-info{padding:14px;background:var(--surface-2);border-left:3px solid var(--gold);display:grid;gap:8px;overflow-wrap:anywhere}
.complete{margin-top:8px;display:flex;flex-direction:column;gap:10px}
.conc-row,.att-row{display:flex;flex-direction:column;gap:5px}
.conc-pills,.att-pills{display:flex;flex-wrap:wrap;gap:6px}
.conc-pills button,.att-pills button{height:28px;padding:0 11px;border-radius:6px;font-size:12.5px;font-weight:600;background:var(--surface-2);border:1px solid var(--line-2);color:var(--text-2);transition:all 150ms}
.conc-pills button.on{background:var(--red);border-color:var(--red);color:#fff}
.att-pills button.on{background:var(--red-25);border-color:var(--red-line);color:var(--red)}
.escalate-box{margin-top:14px;padding:12px 14px;border-radius:var(--r-md);background:var(--surface-2);border:1px solid var(--line);display:flex;flex-direction:column;gap:6px}
.escalate-box h5{margin:0;font-size:13.5px;font-weight:700}
.esc-btns{display:flex;flex-wrap:wrap;gap:8px;margin-top:4px}
.extra-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.batch-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 14px;background:var(--red-25);border-bottom:1px solid var(--red-line);font-size:12.5px}
.sm-sel{height:30px;padding:0 8px;font-size:12.5px}
.urge-pill,.dir-pill{display:inline-block;margin-left:6px;padding:0 5px;border-radius:4px;font-size:11px;font-weight:600}
.urge-pill{background:rgba(217,119,6,.15);color:#B45309}
.dir-pill{background:var(--red-25);color:var(--red)}
.cockpit-sync-box{display:flex;flex-direction:column;gap:8px;margin-bottom:14px;padding:10px 12px;border-radius:var(--r-md);background:var(--cream);border:1px solid var(--gold-line)}
.sync-urge{display:flex;align-items:flex-start;gap:8px;color:#B45309}
.sync-urge strong{display:block;font-size:13px}
.sync-urge small{display:block;font-size:11.5px;opacity:.88}
.sync-dir{padding:8px 10px;border-radius:8px;background:var(--surface);border:1px solid var(--line);display:flex;flex-direction:column;gap:5px}
.sd-h{display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:700;color:var(--red)}
.sd-h span{display:inline-flex;align-items:center;gap:4px}
.sd-h small{font-weight:500;color:var(--text-3)}
.sd-txt{margin:0;font-size:13px;line-height:1.55}
.sd-replied{font-size:12px;color:var(--ok);padding-top:4px;border-top:1px dashed var(--line)}
.sd-reply-row{display:flex;gap:6px;margin-top:2px}
.att-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.upload-pill{display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:6px;background:var(--surface-2);border:1px dashed var(--red-line);color:var(--red);font-size:12px;font-weight:600;cursor:pointer}
.upload-pill:hover{background:var(--red-25)}
@media(max-width:720px){
  .task-cards .tbl{display:block;width:100%;min-width:0}
  .task-cards .tbl thead{display:block}
  .task-cards .tbl th:not(:first-child){display:none}
  .task-cards .tbl th:first-child{white-space:nowrap}
  .task-cards .tbl th:first-child::after{content:' 全选当前任务'}
  .task-cards .tbl tbody{display:grid;gap:10px}
  .task-cards .tbl tbody tr{display:grid;grid-template-columns:28px minmax(0,1fr) auto;gap:4px;border:1px solid var(--border);border-radius:8px;padding:10px}
  .task-cards .tbl tbody td{display:block;border:0;padding:3px;white-space:normal}
  .task-cards td:nth-child(3),.task-cards td:nth-child(4){grid-column:1/-1}
  .task-cards td:nth-child(5){grid-row:1;grid-column:3}
  .task-cards td:nth-child(6),.task-cards td:nth-child(8){grid-column:1/3}
  .task-cards td:nth-child(7)::before{content:'期限 '}
  .record-filters label{min-width:0}
}
</style>
