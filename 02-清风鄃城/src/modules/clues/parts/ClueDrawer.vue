<script setup lang="ts">
import OfficialDoc from '@/design/doc/OfficialDoc.vue'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowRight, ClipboardCheck, Network, Sparkles, Link2, ArrowUpRight, Scale, BellRing, FilePenLine, Send } from 'lucide-vue-next'
import { requestDossier } from '@/app/useDossierAgent'
import { UiDrawer, UiButton, UiTag, RiskBadge, UiTimeline, AiNotice } from '@/design/ui'
import { useCluesStore, type ClueDisposition } from '@/stores/clues'
import { useSystemStore } from '@/stores/system'
import { resolveCrossLinks } from '@/mock/risk-geo'
import { fieldOrder } from '@/engines/clue-parse'
import { flowNodes } from '@/engines/deadline'
import { addDays } from '@/engines/deadline'
import { today } from '@/stores/persist'
import { toast } from '@/app/toast'

const props = defineProps<{ id: string | null }>()
const emit = defineEmits<{ close: [] }>()
const router = useRouter()
const clues = useCluesStore(), system = useSystemStore()
const clue = computed(() => props.id ? clues.byId(props.id) : undefined)
const open = computed({ get: () => Boolean(clue.value), set: v => { if (!v) emit('close') } })
const active = ref(''), note = ref('')
const dispositions: ClueDisposition[] = ['谈话函询', '初步核实', '暂存待查', '予以了结', '立案审查']
const dispNote = ref('')
watch(() => props.id, id => { active.value = ''; note.value = ''; dispNote.value = ''; if (id) system.log('clues', '查看', id, '查看线索原文、解析要素与办理流程') })
const crossLinks = computed(() => {
  if (!clue.value) return []
  return resolveCrossLinks({
    id: clue.value.id,
    title: `${clue.value.parsed.fields.accused.value || ''} ${clue.value.parsed.fields.issue.value || ''}`,
    village: clue.value.village,
    domain: '信访线索',
  }).filter(l => !l.to.includes(clue.value!.id))
})
const spans = computed(() => {
  if (!clue.value) return []
  const f = fieldOrder.map(k => clue.value!.parsed.fields[k]).filter(x => x.span && !clue.value!.state.overrides[x.key]).map(x => ({ ...x.span!, tag: 'field', key: x.key }))
  const r = clue.value.grading.risks.map(x => ({ start: x.start, end: x.end, tag: 'risk', key: `risk:${x.word}` }))
  return [...r, ...f]
})
const task = computed(() => clue.value && system.taskFor(clue.value.id))
const clueUrge = computed(() => clue.value ? system.urgeOf(clue.value.id, task.value?.id) : undefined)
const clueDirectives = computed(() => clue.value ? system.directivesFor(clue.value.id, task.value?.id) : [])
const replyDrafts = ref<Record<string, string>>({})
function sendDirectiveReply(targetId: string, directiveId: string) {
  const text = (replyDrafts.value[directiveId] || '').trim()
  if (!text) return
  system.replyDirective(targetId, directiveId, text)
  replyDrafts.value[directiveId] = ''
  toast('已回传办理进展至驾驶舱并留痕', 'ok')
}
function advance() { if (!clue.value) return; if (!clues.advance(clue.value.id, note.value.trim())) return toast('请通过处置方式办理，待终审时不可流转', 'warn'); note.value = ''; toast(`已推进至「${flowNodes[clue.value.state.node]}」`) }
function applyDisposition(d: ClueDisposition) {
  if (!clue.value) return
  if (!clues.setDisposition(clue.value.id, d, dispNote.value.trim())) return toast('请填写处置意见，并确认线索未锁定', 'warn')
  dispNote.value = ''
  if (clue.value.state.review?.state === '待终审') return toast('已提交终审')
  toast(`已依规决定采取「${d}」方式处置并留痕`, 'ok')
}
function jumpLink(to: string) {
  void router.push(to)
}
function makeTask() {
  const c = clue.value!
  const t = system.createTask({ title: `初核：${c.parsed.fields.accused.value || c.village}${c.parsed.fields.issue.value ? ' · ' + c.parsed.fields.issue.value : ''}`, module: 'clues', feature: 'ledger', sourceId: c.id, sourceLabel: `信访线索 ${c.id}`, level: c.grading.level, assignee: '监督检查室', deadline: c.dl.state === '已超期' ? addDays(today(), 7) : c.dl.deadline })
  toast(`已生成核查任务 ${t.id}`, 'ok', { label: '查看任务', to: `/home/tasks?id=${t.id}` })
}
</script>
<template>
  <UiDrawer v-model="open" :width="720" :title="clue ? `${clue.id} · ${clue.parsed.fields.accused.value || clue.village}` : ''" :subtitle="clue ? `${clue.channel} · ${clue.townName}${clue.village} · ${clue.receivedAt} 受理 · ${clue.reporter}` : ''">
    <template v-if="clue">
      <div class="head-tags"><RiskBadge :level="clue.grading.level" /><UiTag v-for="t in clue.grading.tags" :key="t.name" tone="gold">{{ t.name }}</UiTag><UiTag v-if="clue.state.disposition" tone="red">处置：{{ clue.state.disposition }}</UiTag><UiTag v-if="clue.state.screened" tone="red">{{ clue.state.screened }}</UiTag><UiTag v-if="clue.state.mergedInto" tone="blue">已并入 {{ clue.state.mergedInto }}</UiTag><UiTag v-if="clue.state.invalid" tone="gray">无效诉求 · 转办答复</UiTag><span class="spacer" /><UiTag :tone="clue.dl.state === '已超期' ? 'red' : clue.dl.state === '即将到期' ? 'orange' : clue.dl.state === '已办结' ? 'green' : 'gray'" dot>{{ clue.dl.state }}<template v-if="!clue.state.done"> · 时限 {{ clue.dl.deadline }}</template></UiTag></div>
      <section v-if="clueUrge || clueDirectives.length" class="block sync-box">
        <div v-if="clueUrge" class="sync-urge">
          <BellRing :size="14" />
          <div>
            <strong>驾驶舱督办催办（累计 {{ clueUrge.count }} 次）</strong>
            <small>最近催办：{{ clueUrge.lastAt }}（{{ clueUrge.lastBy }}）{{ clueUrge.escalated ? ` · ${clueUrge.escalated}` : '' }}</small>
          </div>
        </div>
        <div v-for="d in clueDirectives" :key="d.id" class="sync-dir">
          <div class="sd-h"><span><FilePenLine :size="13" />领导批示 · {{ d.user }}</span><small class="num">{{ d.time }}</small></div>
          <p class="sd-txt">{{ d.text }}</p>
          <div v-if="d.reply" class="sd-replied">已回传进展（{{ d.replyBy }} {{ d.replyAt }}）：{{ d.reply }}</div>
          <div v-else class="sd-reply-row">
            <input v-model="replyDrafts[d.id]" class="input" placeholder="填报核查进展回传驾驶舱…" />
            <UiButton size="sm" variant="secondary" :icon="Send" :disabled="!(replyDrafts[d.id] || '').trim()" @click="sendDirectiveReply(d.targetId, d.id)">回传</UiButton>
          </div>
        </div>
      </section>
      <section v-if="crossLinks.length" class="block">
        <h4><Link2 :size="14" />跨库关联证据与闭环直达</h4>
        <div class="cl-links">
          <button v-for="lk in crossLinks" :key="lk.to" type="button" class="cl-lk" @click="jumpLink(lk.to)">
            <em>{{ lk.module }}</em><span>{{ lk.label }}</span><ArrowUpRight :size="13" />
          </button>
        </div>
      </section>
      <section class="block"><h4>原始材料 <small>金色为提取要素，红色为风险词，点击可对应</small></h4><OfficialDoc :text="clue.content" title="信访举报材料" :meta="[['登记编号', clue.id], ['来源渠道', clue.channel], ['受理日期', clue.receivedAt], ['反映人', clue.reporter], ['涉及地点', clue.townName + clue.village]]" :spans="spans" :active="active" compact @pick="active = $event" /></section>
      <section class="block"><h4>结构化要素</h4>
        <dl class="fields"><div v-for="k in fieldOrder" :key="k" :class="{ active: active === k }" @click="active = k"><dt>{{ clue.parsed.fields[k].label }}</dt><dd>{{ clue.parsed.fields[k].value || '原文未明确，需人工补充' }}<UiTag v-if="clue.state.overrides[k]" size="sm" tone="green">人工修正</UiTag><UiTag v-else-if="clue.parsed.fields[k].confidence === 'low'" size="sm" tone="orange">需核对</UiTag></dd></div></dl>
      </section>
      <section class="block"><h4>研判依据</h4><ul class="reasons"><li v-for="r in clue.grading.reasons" :key="r">{{ r }}</li><li v-if="!clue.grading.reasons.length">未命中风险规则</li></ul><AiNotice text="分级仅用于初筛排序，不代表问题属实或违纪定性。" /></section>
      <section v-if="!clue.state.invalid" class="block disp-box">
        <h4><Scale :size="14" />监督执纪五类处置方式 <small v-if="clue.state.disposition">当前已定：{{ clue.state.disposition }}</small></h4>
        <div class="disp-pills">
          <button v-for="d in dispositions" :key="d" type="button" :class="{ on: clue.state.disposition === d }" :disabled="!dispNote.trim() || clue.state.review?.state==='待终审'" @click="applyDisposition(d)">{{ d==='予以了结' && !clues.canReview ? '提交终审' : d }}</button>
        </div>
        <input v-model="dispNote" class="input" placeholder="补充处置审批依据或分办意见（必填，点选上方方式即留痕）" />
      </section>
      <section class="block"><h4>办理流程</h4><UiTimeline :items="clue.state.flow.map(f => ({ time: f.time, title: f.node, text: [f.actor, f.note].filter(Boolean).join(' · '), tone: 'green' }))" />
        <div v-if="!clue.state.done && !clue.state.invalid" class="advance"><input v-model="note" class="input" placeholder="办理说明（可选）" /><UiButton variant="secondary" :icon="ArrowRight" @click="advance">推进至「{{ flowNodes[clue.state.node + 1] }}」</UiButton></div>
      </section>
    </template>
    <template #footer>
      <RouterLink v-if="clue" :to="`/clues/graph?id=${clue.id}`" @click="emit('close')"><UiButton variant="ghost" :icon="Network">查看关联图谱</UiButton></RouterLink>
      <UiButton v-if="clue?.parsed.fields.accused.value" variant="ghost" :icon="Sparkles" @click="requestDossier(clue.parsed.fields.accused.value.replace(/（.*$/, '')); emit('close')">交给智能体研判</UiButton>
      <UiButton v-if="task" variant="soft" :icon="ClipboardCheck" @click="$router.push(`/home/tasks?id=${task.id}`)">已生成任务 {{ task.id }}</UiButton>
      <UiButton v-else-if="system.can('task') && clue && !clue.state.invalid" variant="primary" :icon="ClipboardCheck" @click="makeTask">人工确认 · 生成核查任务</UiButton>
    </template>
  </UiDrawer>
</template>
<style scoped>
.head-tags{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:14px}
.block{margin-bottom:20px}
h4{font-size:14px;font-weight:600;margin-bottom:8px;display:flex;align-items:baseline;gap:8px}
h4 small{font-size:12px;color:var(--text-3);font-weight:400}

.fields{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0}
.fields>div{padding:10px 12px;border-radius:var(--r-sm);background:var(--surface-2);border:1px solid var(--line);cursor:pointer;transition:border-color var(--dur)}
.fields>div:hover,.fields>div.active{border-color:var(--gold-line);background:var(--cream)}
.fields>div:last-child{grid-column:1/-1}
dt{font-size:12px;color:var(--text-3)}
dd{margin:2px 0 0;font-size:14px;display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.reasons{display:flex;flex-direction:column;gap:4px;margin-bottom:10px}
.reasons li{font-size:14px;padding-left:14px;position:relative}
.reasons li::before{content:"";position:absolute;left:2px;top:10px;width:5px;height:5px;border-radius:50%;background:var(--red)}
.advance{display:flex;gap:8px;margin-top:4px}
.cl-links{display:flex;flex-wrap:wrap;gap:6px}
.cl-lk{display:inline-flex;align-items:center;gap:6px;padding:6px 10px;border-radius:7px;background:var(--cream);border:1px solid var(--gold-line);font-size:12.5px;color:#5D4110;transition:all 150ms}
.cl-lk:hover{border-color:var(--red);color:var(--red);background:var(--red-25)}
.cl-lk em{font-style:normal;font-size:11px;font-weight:700;padding:1px 5px;border-radius:4px;background:rgba(184,28,40,.12);color:var(--red)}
.disp-box{padding:12px 14px;border-radius:var(--r-md);background:var(--surface-2);border:1px solid var(--line)}
.disp-pills{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px}
.disp-pills button{height:30px;padding:0 12px;border-radius:6px;font-size:12.5px;font-weight:600;background:var(--surface);border:1px solid var(--line-2);color:var(--text-2);transition:all 150ms}
.disp-pills button:hover{border-color:var(--red-line);color:var(--red)}
.disp-pills button.on{background:var(--red);border-color:var(--red);color:#fff}
.sync-box{display:flex;flex-direction:column;gap:8px;padding:10px 12px;border-radius:var(--r-md);background:var(--cream);border:1px solid var(--gold-line)}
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
</style>
