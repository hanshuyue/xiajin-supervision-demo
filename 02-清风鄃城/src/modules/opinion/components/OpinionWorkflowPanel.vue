<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { UiButton, UiTag, UiSelect } from '@/design/ui'
import type { TaskConclusion } from '@/types'
import { useOpinionStore } from '@/stores/opinion'
import { useSystemStore } from '@/stores/system'
import { toast } from '@/app/toast'
const props = defineProps<{ topicId: string }>()
const store = useOpinionStore(), system = useSystemStore()
const topic = computed(() => store.topicById(props.topicId))
const task = computed(() => system.tasks.find(t => t.id === topic.value?.disposition?.taskId))
const note = ref(''), materials = ref('')
const conclusion = ref<TaskConclusion | ''>('')
watch(() => props.topicId, () => { note.value = ''; materials.value = ''; conclusion.value = '' })
const canReview = computed(() => Boolean(topic.value?.workflow?.feedback || task.value?.result))
function act(action: 'prepare' | 'feedback' | 'approve' | 'return') {
  const ok = action === 'prepare' ? store.prepareAssignment(props.topicId, note.value)
    : action === 'feedback' && conclusion.value ? store.submitFeedback(props.topicId, note.value, materials.value, conclusion.value)
      : store.reviewTopic(props.topicId, action === 'approve', note.value)
  if (!ok) { toast('请补齐当前步骤所需的说明及核查材料', 'warn'); return }
  note.value = ''; materials.value = ''
  toast('办理进度已更新并留痕')
}
</script>
<template>
  <section v-if="topic" class="workflow" aria-label="事件办理工作单">
    <header><strong>事件办理工作单</strong><UiTag :tone="topic.overdue ? 'red' : 'blue'">{{ topic.stage }}{{ topic.overdue ? ' · 已超期' : '' }}</UiTag></header>
    <dl>
      <div><dt>承办</dt><dd>{{ task?.assignee || topic.workflow?.assignee || '待分派' }}</dd></div>
      <div><dt>反馈期限</dt><dd>{{ task?.deadline || topic.workflow?.deadline || '待设定' }}</dd></div>
      <div><dt>事实核实</dt><dd>{{ topic.workflow?.conclusion || task?.conclusion || '待核实' }}{{ canReview && topic.stage !== '已办结' ? '（待复核）' : '' }}</dd></div>
      <div v-if="topic.workflow?.nextReview"><dt>下次复查</dt><dd>{{ topic.workflow.nextReview }}</dd></div>
    </dl>
    <p v-if="topic.workflow?.feedback || task?.result"><b>核查反馈：</b>{{ topic.workflow?.feedback || task?.result }}</p>
    <p v-if="topic.workflow?.materials || task?.attachments?.length"><b>材料记录：</b>{{ topic.workflow?.materials || task?.attachments?.join('、') }}</p>
    <div class="links">
      <RouterLink v-if="task" :to="`/home/tasks?id=${encodeURIComponent(task.id)}`">查看核查任务 {{ task.id }}</RouterLink>
      <RouterLink v-if="topic.disposition?.clueId" :to="`/clues/ledger?id=${encodeURIComponent(topic.disposition.clueId)}`">查看关联线索 {{ topic.disposition.clueId }}</RouterLink>
      <RouterLink v-if="topic.disposition?.clarifyId" :to="`/opinion/reports?kind=clarify&topic=${encodeURIComponent(topic.id)}`">查看澄清专报</RouterLink>
    </div>
    <template v-if="['待研判','核查中','待复核'].includes(topic.stage)">
      <label :for="`workflow-note-${topicId}`">{{ topic.stage === '待复核' ? '复核意见（至少5字）' : topic.stage === '核查中' ? '核查情况（至少10字）' : '初步研判意见' }}</label>
      <textarea :id="`workflow-note-${topicId}`" v-model="note" class="textarea" rows="3" placeholder="填写原文依据、已核实情况或需要补充的事项" />
      <template v-if="topic.stage === '核查中'">
        <label>承办人核查结论（必填）</label>
        <UiSelect v-model="conclusion" label="承办人核查结论" placeholder="请人工选择核查结论" :options="['属实','部分属实','失实']" />
        <label :for="`workflow-materials-${topicId}`">佐证材料说明（必填）</label>
        <input :id="`workflow-materials-${topicId}`" v-model="materials" class="input" placeholder="材料名称、来源或业务记录编号；原件请在业务库留存" />
      </template>
      <div class="actions">
        <UiButton v-if="topic.stage === '待研判'" size="sm" :disabled="!note.trim()" @click="act('prepare')">完成研判，进入待交办</UiButton>
        <UiButton v-if="topic.stage === '核查中'" size="sm" :disabled="note.trim().length < 10 || !materials.trim() || !conclusion" @click="act('feedback')">提交反馈，进入待复核</UiButton>
        <template v-if="topic.stage === '待复核'">
          <UiButton size="sm" :disabled="note.trim().length < 5" @click="act('return')">退回补充</UiButton>
          <UiButton size="sm" variant="primary" :disabled="note.trim().length < 5 || !canReview" @click="act('approve')">复核通过并办结</UiButton>
        </template>
      </div>
      <small v-if="topic.stage === '待复核' && !canReview">当前没有核查反馈，请退回交办补充材料后复核。</small>
    </template>
    <ol v-if="topic.workflow?.history.length" aria-label="办理历史">
      <li v-for="(item, index) in topic.workflow.history" :key="index"><time>{{ item.time }}</time> · {{ item.actor }} · <b>{{ item.action }}</b><p>{{ item.note }}</p></li>
    </ol>
  </section>
</template>
<style scoped>
.workflow{padding:14px;border:1px solid var(--line);background:var(--surface-2);border-radius:var(--r-sm);display:grid;gap:10px;color:var(--text-2);font-size:13px}
header,.actions,.links{display:flex;gap:12px;align-items:center;flex-wrap:wrap}header{justify-content:space-between}dl{display:flex;gap:18px;flex-wrap:wrap}dl div{display:flex;gap:8px}dt,small,time{color:var(--text-3)}dd{margin:0}p{white-space:pre-wrap;overflow-wrap:anywhere}.links a{color:var(--red)}ol{padding-left:20px;max-height:220px;overflow:auto}li{padding:5px 0;border-bottom:1px solid var(--line)}
</style>
