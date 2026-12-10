<script setup lang="ts">
import DocEditor from '@/design/doc/DocEditor.vue'
import { computed, ref } from 'vue'
import { FileOutput, AlarmClock, Download, Printer, ClipboardList, Hourglass, CircleCheck, Siren, BellRing } from 'lucide-vue-next'
import { UiCard, UiTabs, UiTag, RiskBadge, UiButton, UiModal, UiStat, UiEmpty } from '@/design/ui'
import ClueDrawer from './parts/ClueDrawer.vue'
import { useCluesStore } from '@/stores/clues'
import { useSystemStore } from '@/stores/system'
import { useRecordQuery } from '@/app/useRecordQuery'
import { flowNodes, addDays } from '@/engines/deadline'
import { ledgerDraft } from '@/engines/ledger'
import { csvSafeCell, downloadText, printHtml } from '@/app/download'
import { today } from '@/stores/persist'
import { toast } from '@/app/toast'

const clues = useCluesStore(), system = useSystemStore()
const openId = useRecordQuery()
const query = ref(''), town = ref(''), assignee = ref(''), from = ref(''), to = ref('')
const townOptions = computed(() => [...new Set(active.value.map(c => c.townName))])
const assignees = computed(() => [...new Set(active.value.map(c => c.state.assignee))])
function resetFilters() { query.value = ''; town.value = ''; assignee.value = ''; from.value = ''; to.value = ''; filter.value = 'all' }
const filter = ref('all'), draftOpen = ref(false), draft = ref('')
const active = computed(() => clues.list.filter(c => !c.state.invalid && !c.state.mergedInto))
const count = (s: string) => active.value.filter(c => c.dl.state === s).length
const rows = computed(() => active.value.filter(c => (filter.value === 'all' || c.dl.state === filter.value) && (!query.value.trim() || `${c.id} ${c.parsed.fields.accused.value} ${c.parsed.fields.issue.value} ${c.village}`.toLowerCase().includes(query.value.trim().toLowerCase())) && (!town.value || c.townName === town.value) && (!assignee.value || c.state.assignee === assignee.value) && (!from.value || c.receivedAt >= from.value) && (!to.value || c.receivedAt <= to.value)).sort((a, b) => (a.dl.state === '已办结' ? 1 : 0) - (b.dl.state === '已办结' ? 1 : 0) || a.dl.left - b.dl.left))
const levelText = { high: '红色', mid: '橙色', low: '黄色' }
const selectedIds = ref<string[]>([])
const batchDept = ref('')
const deptChoices = ['信访室', '监督检查室', '第一纪检监察室', '第二纪检监察室', '巡察办', '东李镇纪委', '双庙镇纪委']
const allSelected = computed(() => rows.value.length > 0 && rows.value.every(r => selectedIds.value.includes(r.id)))
function toggleSelect(id: string) {
  selectedIds.value = selectedIds.value.includes(id) ? selectedIds.value.filter(x => x !== id) : [...selectedIds.value, id]
}
function toggleSelectAll() {
  selectedIds.value = allSelected.value ? [] : rows.value.map(r => r.id)
}
function batchAssign() {
  if (!batchDept.value || !selectedIds.value.length) return
  let count = 0
  for (const c of clues.list) {
    if (selectedIds.value.includes(c.id) && !c.state.done) { c.state.assignee = batchDept.value; count++ }
  }
  if (count) {
    system.log('clues', '流转', `批量分办(${count}条)`, `批量分办线索至「${batchDept.value}」`)
    toast(`已批量分办 ${count} 条线索至「${batchDept.value}」`, 'ok')
  }
  selectedIds.value = []
  batchDept.value = ''
}
function batchUrgeClues() {
  const list = active.value.filter(c => selectedIds.value.includes(c.id) && !c.state.done)
  if (!list.length) return
  for (const c of list) {
    system.urgeTarget(c.id, { module: 'clues', targetLabel: `${c.parsed.fields.accused.value || c.village} · ${c.parsed.fields.issue.value}`, assignee: c.state.assignee || `${c.townName}纪委`, overdueDays: c.dl.left < 0 ? Math.abs(c.dl.left) : 0 })
  }
  toast(`已批量催办 ${list.length} 条线索并同步至驾驶舱`, 'ok')
  selectedIds.value = []
}
function exportCsv() {
  const list = selectedIds.value.length ? rows.value.filter(r => selectedIds.value.includes(r.id)) : rows.value
  const header = ['线索编号', '被反映人', '问题摘要', '乡镇村居', '分级', '受理日期', '当前节点', '承办部门', '时限', '状态'].map(csvSafeCell).join(',')
  const body = list.map(c => [c.id, c.parsed.fields.accused.value || c.village, c.parsed.fields.issue.value, `${c.townName}${c.village}`, levelText[c.grading.level], c.receivedAt, flowNodes[c.state.node], c.state.assignee, c.dl.deadline, c.dl.state].map(csvSafeCell).join(',')).join('\n')
  downloadText(`线索督办台账_${today()}.csv`, `\uFEFF${header}\n${body}`, 'text/csv;charset=utf-8')
  system.log('clues', '导出', '线索督办台账', `导出 ${list.length} 条线索表格`)
  toast(`已导出 ${list.length} 条线索台账（CSV）`, 'ok')
}
function genDraft() {
  draft.value = ledgerDraft(active.value.map(c => ({ id: c.id, channel: c.channel, receivedAt: c.receivedAt, place: `${c.townName}${c.village}`, accused: c.parsed.fields.accused.value, issue: c.parsed.fields.issue.value, level: levelText[c.grading.level], node: flowNodes[c.state.node]!, deadline: c.dl.deadline, state: c.dl.state, assignee: c.state.assignee })), today())
  draftOpen.value = true
  system.log('clues', '生成', '线索处置台账初稿', `汇总 ${active.value.length} 条线索`)
}
function exportTxt() { downloadText(`线索处置台账_${today()}.txt`, draft.value); system.log('clues', '导出', '线索处置台账', '文本导出'); toast('台账已导出') }
function print() { printHtml('线索处置台账', `<h1>线索处置台账（初稿）</h1><pre>${draft.value.replace(/</g, '&lt;')}</pre>`); system.log('clues', '导出', '线索处置台账', '打印 / 另存为电子文档') }
function supervise() {
  const list = active.value.filter(c => c.dl.state === '已超期' && !system.taskFor(c.id))
  list.forEach(c => system.createTask({ title: `超期督办：${c.id} ${c.parsed.fields.accused.value || c.village}`, module: 'clues', feature: 'ledger', sourceId: c.id, sourceLabel: `信访线索 ${c.id}`, level: 'high', assignee: c.state.assignee === '待分办' ? '信访室' : c.state.assignee, deadline: addDays(today(), 5) }))
  toast(list.length ? `已对 ${list.length} 条超期线索发起督办任务` : '超期线索均已有督办任务', list.length ? 'ok' : 'info', list.length ? { label: '查看任务', to: '/home/tasks' } : undefined)
}
</script>
<template>
  <div class="page">
    <div class="stats">
      <UiStat label="在办线索" :value="active.length - count('已办结')" unit="条" :icon="ClipboardList" tone="blue" />
      <UiStat label="即将到期（≤3 日）" :value="count('即将到期')" unit="条" :icon="Hourglass" tone="orange" />
      <UiStat label="已超期" :value="count('已超期')" unit="条" :icon="AlarmClock" tone="red" />
      <UiStat label="已办结" :value="count('已办结')" unit="条" :icon="CircleCheck" tone="green" />
    </div>
    <UiCard flush>
      <template #title><UiTabs v-model="filter" size="sm" :items="[{ value: 'all', label: '全部' }, { value: '已超期', label: '已超期', count: count('已超期') }, { value: '即将到期', label: '即将到期', count: count('即将到期') }, { value: '正常', label: '正常' }, { value: '已办结', label: '已办结' }]" /></template>
      <template #extra><UiButton size="sm" :icon="Download" @click="exportCsv">{{ selectedIds.length ? `导出勾选(${selectedIds.length})` : '导出表格' }}</UiButton><UiButton v-if="system.can('task')" size="sm" variant="danger" :icon="Siren" @click="supervise">超期一键督办</UiButton><UiButton size="sm" variant="primary" :icon="FileOutput" @click="genDraft">生成台账初稿</UiButton></template>
      <div v-if="selectedIds.length" class="batch-bar" role="region" aria-label="线索批量处置栏">
        <strong>已勾选 {{ selectedIds.length }} 条线索</strong>
        <UiButton size="sm" variant="secondary" :icon="BellRing" @click="batchUrgeClues">批量催办</UiButton>
        <select v-model="batchDept" class="select sm-sel" aria-label="选择批量分办部门">
          <option value="">选择批量分办部门…</option>
          <option v-for="d in deptChoices" :key="d" :value="d">{{ d }}</option>
        </select>
        <UiButton size="sm" variant="primary" :disabled="!batchDept" @click="batchAssign">确认分办</UiButton>
        <UiButton size="sm" variant="ghost" @click="selectedIds = []">取消勾选</UiButton>
      </div>
      <div class="record-filters" aria-label="线索筛选">
        <label>搜索线索<input v-model="query" class="input" type="search" placeholder="编号、姓名、问题、村居" /></label>
        <label>乡镇街道<select v-model="town" class="select"><option value="">全部乡镇</option><option v-for="t in townOptions" :key="t">{{ t }}</option></select></label>
        <label>承办部门<select v-model="assignee" class="select"><option value="">全部承办</option><option v-for="a in assignees" :key="a">{{ a }}</option></select></label>
        <label>受理起始<input v-model="from" class="input" type="date" :max="to || undefined" /></label>
        <label>受理结束<input v-model="to" class="input" type="date" :min="from || undefined" /></label>
        <UiButton size="sm" @click="resetFilters">重置筛选</UiButton><span class="muted" role="status">{{ rows.length }} / {{ active.length }} 条</span>
      </div>
      <UiEmpty v-if="!rows.length" title="暂无匹配线索" text="请调整状态、关键词、乡镇、承办或日期范围。"><UiButton size="sm" @click="resetFilters">查看全部线索</UiButton></UiEmpty>
      <div v-else class="tbl-wrap"><table class="tbl">
        <thead><tr><th style="width:34px"><input type="checkbox" :checked="allSelected" aria-label="全选线索" @change="toggleSelectAll" /></th><th>线索编号</th><th>被反映人 / 问题</th><th>分级</th><th>受理</th><th>流转节点</th><th>承办</th><th>办理时限</th><th>状态</th><th>操作</th></tr></thead>
        <tbody><tr v-for="c in rows" :key="c.id" :class="{ active: openId === c.id }" style="cursor:pointer" @click="openId = c.id">
          <td @click.stop><input type="checkbox" :checked="selectedIds.includes(c.id)" :aria-label="`勾选线索 ${c.id}`" @change="toggleSelect(c.id)" /></td>
          <td class="num link">{{ c.id }}</td>
          <td><strong class="who">{{ c.parsed.fields.accused.value || c.village }}</strong><div class="muted sub">{{ c.parsed.fields.issue.value || '待研判' }}<span v-if="system.urgeOf(c.id)" class="urge-pill">已催{{ system.urgeOf(c.id)!.count }}次</span></div></td>
          <td><RiskBadge :level="c.grading.level" /></td>
          <td class="num">{{ c.receivedAt }}<div class="muted sub">{{ c.channel }}</div></td>
          <td><div class="nodes"><i v-for="(n, i) in flowNodes" :key="n" :class="{ on: i <= c.state.node }" :title="n" /></div><span class="sub">{{ flowNodes[c.state.node] }}</span></td>
          <td>{{ c.state.assignee }}</td>
          <td class="num">{{ c.dl.deadline }}<div v-if="c.dl.state !== '已办结'" class="sub" :class="c.dl.left < 0 ? 'over' : ''">{{ c.dl.left < 0 ? `超期 ${-c.dl.left} 天` : `剩余 ${c.dl.left} 天` }}</div></td>
          <td><UiTag :tone="c.dl.state === '已超期' ? 'red' : c.dl.state === '即将到期' ? 'orange' : c.dl.state === '已办结' ? 'green' : 'gray'" dot>{{ c.dl.state }}</UiTag><div v-if="system.taskFor(c.id)" class="sub muted num">{{ system.taskFor(c.id)!.id }}</div></td>
          <td><UiButton size="sm" :aria-label="`查看线索 ${c.id}`" @click.stop="openId = c.id">查看</UiButton></td>
        </tr></tbody>
      </table></div>
    </UiCard>
    <UiModal v-model="draftOpen" title="线索处置台账（初稿）" :width="820">
      <DocEditor v-model="draft" org="夏津县纪委监委信访室" />
      <p class="muted tip">可直接修改后导出；分级为初筛参考，正式使用前须核对。</p>
      <template #footer><UiButton :icon="Printer" @click="print">打印 / 另存为电子文档</UiButton><UiButton variant="primary" :icon="Download" @click="exportTxt">导出文本</UiButton></template>
    </UiModal>
    <ClueDrawer :id="openId" @close="openId = null" />
  </div>
</template>
<style scoped>
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.link{color:var(--red);font-weight:600}
.who{font-weight:600}
.sub{font-size:12px}
.over{color:var(--risk-high);font-weight:600}
.nodes{display:flex;gap:3px;margin-bottom:3px}
.nodes i{width:18px;height:5px;border-radius:3px;background:var(--surface-3)}
.nodes i.on{background:var(--red)}
.draft{font-family:var(--font-serif);font-size:14px}
.tip{font-size:13px;margin-top:6px}
.batch-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 14px;background:var(--red-25);border-bottom:1px solid var(--red-line);font-size:12.5px}
.sm-sel{height:30px;padding:0 8px;font-size:12.5px}
.urge-pill{display:inline-block;margin-left:6px;padding:0 5px;border-radius:4px;background:rgba(217,119,6,.15);color:#B45309;font-size:11px;font-weight:600}
</style>
