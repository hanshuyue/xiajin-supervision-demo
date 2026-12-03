<script setup lang="ts">
import { showCode } from '@/app/code'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowUpRight, CheckCheck, ClipboardList, Scale, BadgeCheck, ShieldCheck, MapPin } from 'lucide-vue-next'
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
import { taskTimeState } from '@/engines/deadline'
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
const query = ref(''), assignee = ref(''), from = ref(''), to = ref('')
const assignees = computed(() => [...new Set(system.tasks.map(t => t.assignee))])
const drafts = persisted<Record<string, string>>('task-result-drafts', () => ({}))
function resetFilters() { query.value = ''; assignee.value = ''; from.value = ''; to.value = ''; filter.value = '全部' }
function saveDraft() { if (!task.value) return; drafts.value[task.value.id] = result.value; toast('核查结果草稿已保存') }
function toggleAtt(name: string) {
  pickedAttachments.value = pickedAttachments.value.includes(name)
    ? pickedAttachments.value.filter(x => x !== name)
    : [...pickedAttachments.value, name]
}
const rows = computed(() => system.tasks.filter(t =>
  (filter.value === '全部' || (filter.value === '超期' ? t.status === '处理中' && t.deadline < today() : filter.value === '今日到期' ? t.status === '处理中' && t.deadline === today() : t.status === filter.value)) &&
  (!query.value.trim() || `${t.id} ${t.title} ${t.sourceLabel}`.toLowerCase().includes(query.value.trim().toLowerCase())) &&
  (!assignee.value || t.assignee === assignee.value) && (!from.value || t.deadline >= from.value) && (!to.value || t.deadline <= to.value)
).sort((a, b) => Number(a.status === '已完成') - Number(b.status === '已完成') || a.deadline.localeCompare(b.deadline)))
const task = computed(() => system.tasks.find(t => t.id === openId.value))
const linkedRisk = computed(() => task.value ? risk.items.find(r => r.id === task.value!.sourceId) : undefined)
const open = computed({ get: () => Boolean(task.value), set: v => { if (!v) openId.value = null } })
watch(openId, id => {
  result.value = id ? drafts.value[id] || '' : ''
  conclusion.value = ''
  pickedAttachments.value = []
  if (id && task.value) system.log(task.value.module, '查看', id, '查看核查任务')
}, { immediate: true })
function complete() {
  if (!task.value || !result.value.trim() || !conclusion.value || !pickedAttachments.value.length) return
  system.completeTask(task.value.id, result.value.trim(), {
    conclusion: conclusion.value,
    attachments: [...pickedAttachments.value],
  })
  delete drafts.value[task.value.id]
  toast(`已办结核查任务 ${task.value.id}（结论：${conclusion.value}），可一键流转下阶段`, 'ok')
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
      <template #title><UiTabs v-model="filter" size="sm" :items="[{ value: '处理中', label: '处理中', count: system.tasks.filter(t => t.status === '处理中').length }, { value: '今日到期', label: '今日到期', count: system.tasks.filter(t => t.status === '处理中' && t.deadline === today()).length }, { value: '超期', label: '超期', count: system.overdue.length }, { value: '已完成', label: '已完成' }, { value: '全部', label: '全部' }]" /></template>
      <template #extra><span class="muted note">任务均由工作人员人工确认疑点后生成，系统不自动立案</span></template>
      <div class="record-filters" aria-label="任务筛选">
        <label>搜索任务<input v-model="query" class="input" type="search" placeholder="编号、事项、来源" /></label>
        <label>承办人员<select v-model="assignee" class="select"><option value="">全部承办</option><option v-for="a in assignees" :key="a">{{ a }}</option></select></label>
        <label>期限起始<input v-model="from" class="input" type="date" :max="to || undefined" /></label>
        <label>期限结束<input v-model="to" class="input" type="date" :min="from || undefined" /></label>
        <UiButton size="sm" @click="resetFilters">重置筛选</UiButton><span class="muted" role="status">{{ rows.length }} / {{ system.tasks.length }} 项 · 期限从近到远</span>
      </div>
      <UiEmpty v-if="!rows.length" :icon="ClipboardList" title="暂无匹配任务" text="可调整状态、关键词、承办或期限筛选。"><UiButton size="sm" @click="resetFilters">查看全部任务</UiButton></UiEmpty>
      <div v-else class="tbl-wrap"><table class="tbl">
        <thead><tr><th>任务编号</th><th>任务</th><th>来源</th><th>关注级别</th><th>承办</th><th>期限</th><th>办理状态 / 时限</th><th>操作</th></tr></thead>
        <tbody><tr v-for="t in rows" :key="t.id" :class="{ active: openId === t.id }" style="cursor:pointer" @click="openId = t.id">
          <td class="num link">{{ t.id }}</td><td><strong>{{ t.title }}</strong><div class="muted sub">{{ t.createdAt }} 创建</div></td>
          <td>{{ moduleOf(t.module)?.short }}<div class="muted sub">{{ t.sourceLabel }}</div></td>
          <td><RiskBadge :level="t.level" /></td><td>{{ t.assignee }}</td>
          <td class="num" :class="{ over: t.status === '处理中' && t.deadline < today() }">{{ t.deadline }}</td>
          <td><UiTag :tone="t.status === '已完成' ? 'green' : t.deadline < today() ? 'red' : 'blue'" dot>{{ t.status }}</UiTag><div v-if="t.status === '处理中'" class="sub" :class="{ over: t.status === '处理中' && t.deadline < today() }">{{ taskTimeState(t, today()) }}</div></td><td><UiButton size="sm" :aria-label="`查看任务 ${t.id}`" @click.stop="openId = t.id">{{ t.status === '处理中' ? '办理' : '查看' }}</UiButton></td>
        </tr></tbody>
      </table></div>
    </UiCard>
    <UiDrawer v-model="open" :title="task?.title" :subtitle="task ? `${task.id} · ${moduleOf(task.module)?.title} / ${featureOf(task.module, task.feature)?.title || task.sourceLabel}` : ''">
      <template v-if="task">
        <div class="tags"><RiskBadge :level="task.level" /><UiTag :tone="task.status === '已完成' ? 'green' : 'blue'">{{ task.status }}</UiTag><UiTag v-if="task.conclusion" :tone="task.conclusion === '失实' ? 'green' : 'red'">结论：{{ task.conclusion }}</UiTag><UiTag v-if="task.escalatedTo" tone="gold">已流转：{{ task.escalatedTo }}</UiTag><UiTag v-if="task.status === '处理中'" :tone="task.deadline < today() ? 'red' : 'gray'">{{ taskTimeState(task, today()) }}</UiTag><UiTag tone="gray">承办：{{ task.assignee }}</UiTag><UiTag :tone="task.deadline < today() && task.status === '处理中' ? 'red' : 'gray'">期限 {{ task.deadline }}</UiTag></div>
        <div class="source-row">
          <RouterLink :to="sourcePath(task)" class="source"><div><small>业务依据</small><strong>{{ task.sourceLabel }}</strong><span class="num">{{ showCode(task.sourceId) }}</span></div><ArrowUpRight :size="18" /></RouterLink>
          <RouterLink v-if="linkedRisk?.town" :to="`/supervision/riskmap?town=${encodeURIComponent(townName(linkedRisk.town))}&focus=${encodeURIComponent(linkedRisk.id)}`" class="map-jump"><MapPin :size="15" /><span>回看地图定位</span></RouterLink>
        </div>
        <UiTimeline :items="[{ time: task.createdAt, title: '人工确认并生成任务', text: `来源：${task.sourceLabel}`, tone: 'red' }, ...(task.completedAt ? [{ time: task.completedAt, title: `人工完成核查${task.conclusion ? `（${task.conclusion}）` : ''}`, text: `${task.result || ''}${task.attachments?.length ? ` · 佐证：${task.attachments.join('、')}` : ''}`, tone: 'green' as const }] : []), ...(task.escalatedTo ? [{ time: task.completedAt || today(), title: `闭环流转至「${task.escalatedTo}」`, text: '已留痕并关联下阶段业务卷宗', tone: 'ai' as const }] : [])]" />
        <div v-if="task.status === '处理中'" class="complete">
          <div class="conc-row">
            <span class="label">核查结论（必填）</span>
            <div class="conc-pills">
              <button v-for="c in (['属实', '部分属实', '失实'] as TaskConclusion[])" :key="c" type="button" :class="{ on: conclusion === c }" @click="conclusion = c">{{ c }}</button>
            </div>
          </div>
          <div class="att-row">
            <span class="label">归档佐证材料</span>
            <div class="att-pills">
              <button v-for="a in evidenceOptions" :key="a" type="button" :class="{ on: pickedAttachments.includes(a) }" @click="toggleAtt(a)">{{ a }}</button>
            </div>
          </div>
          <label class="label" for="task-result">核查情况与定性建议（由承办人员填写）</label>
          <p class="muted sub">草稿仅保存在当前浏览器，保存草稿不会完成任务。</p>
          <textarea id="task-result" v-model="result" class="textarea" rows="3" placeholder="例如：已调阅原始合同与农商行流水，确认未入公账差额 24,000 元转入亲属关联账户，建议移送审查调查。" />
        </div>
        <div v-else class="escalate-box">
          <h5>核查办结后续闭环处置</h5>
          <p class="muted sub">依据核查结论一键衔接审理案卷、整改销号或澄清正名，形成全链条工作闭环。</p>
          <div class="esc-btns">
            <UiButton v-if="task.conclusion !== '失实'" size="sm" variant="primary" :icon="Scale" @click="caseId = task.caseId || ''; caseDialog = true">关联审理案卷</UiButton>
            <UiButton v-if="task.conclusion !== '失实'" size="sm" variant="secondary" :icon="BadgeCheck" @click="linkRectify">下发整改销号</UiButton>
            <UiButton size="sm" variant="soft" :icon="ShieldCheck" @click="escalate('澄清正名建议', `/opinion/reports?kind=clarify&task=${encodeURIComponent(task.id)}&topic=${encodeURIComponent(task.sourceId)}`)">转入澄清正名</UiButton>
          </div>
        </div>
      </template>
      <template #footer><UiButton v-if="task?.status === '处理中'" @click="saveDraft">保存草稿</UiButton><UiButton v-if="task?.status === '处理中'" variant="primary" :icon="CheckCheck" :disabled="!result.trim() || !conclusion || !pickedAttachments.length" @click="complete">记录结果并完成</UiButton></template>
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
.complete{margin-top:8px;display:flex;flex-direction:column;gap:10px}
.conc-row,.att-row{display:flex;flex-direction:column;gap:5px}
.conc-pills,.att-pills{display:flex;flex-wrap:wrap;gap:6px}
.conc-pills button,.att-pills button{height:28px;padding:0 11px;border-radius:6px;font-size:12.5px;font-weight:600;background:var(--surface-2);border:1px solid var(--line-2);color:var(--text-2);transition:all 150ms}
.conc-pills button.on{background:var(--red);border-color:var(--red);color:#fff}
.att-pills button.on{background:var(--red-25);border-color:var(--red-line);color:var(--red)}
.escalate-box{margin-top:14px;padding:12px 14px;border-radius:var(--r-md);background:var(--surface-2);border:1px solid var(--line);display:flex;flex-direction:column;gap:6px}
.escalate-box h5{margin:0;font-size:13.5px;font-weight:700}
.esc-btns{display:flex;flex-wrap:wrap;gap:8px;margin-top:4px}
</style>
