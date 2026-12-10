<script setup lang="ts">
import { useInspectionStore } from '@/stores/inspection'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  X, MapPin, ArrowUpRight, Send, CheckCircle2, Orbit, ShieldAlert,
  Link2, Sparkles, Clock3, Building2, BellRing, FilePenLine, Bot,
} from 'lucide-vue-next'
import type { RiskItem } from '@/stores/risk'
import { domainColors } from '@/stores/risk'
import { useSupervisionStore } from '@/stores/supervision'
import { useSystemStore } from '@/stores/system'
import { requestDossier } from '@/app/useDossierAgent'
import { townName } from '@/mock/geo'
import { addDays } from '@/engines/deadline'
import { today } from '@/stores/persist'
import { toast } from '@/app/toast'

const props = defineProps<{
  item: RiskItem | null
  dark?: boolean
  orbiting?: boolean
  fullbleed?: boolean
  inline?: boolean
}>()

const emit = defineEmits<{
  close: []
  'toggle-orbit': []
  dispatched: [item: RiskItem]
  'open-ai': [subject: string]
}>()

const router = useRouter()
const sup = useSupervisionStore()
const system = useSystemStore()
const inspection = useInspectionStore()

const showDispatchForm = ref(false)
const assignee = ref('')
const deadline = ref('')
const note = ref('')
const jointCheck = ref(false)
const conflictChecked = ref(true)
const showDirectiveForm = ref(false)
const directiveText = ref('')
const directivePresets = [
  '请于 3 个工作日内核实资金去向与村级决议程序并报结果。',
  '请联合相关业务室调取银行流水及合同原件交叉印证。',
]

const deptOptions = computed(() => {
  const base = ['监督检查室', '第一纪检监察室', '第二纪检监察室', '信访室', '巡察办', '派驻纪检监察组']
  const townOpt = props.item?.town ? `${townName(props.item.town)}纪委` : ''
  return townOpt ? [townOpt, ...base] : base
})

watch(() => props.item?.id, () => {
  showDispatchForm.value = false
  showDirectiveForm.value = false
  directiveText.value = ''
  jointCheck.value = false
  conflictChecked.value = true
  if (!props.item) return
  assignee.value = props.item.town ? `${townName(props.item.town)}纪委` : '监督检查室'
  deadline.value = addDays(today(), props.item.level === 'high' ? 7 : 15)
  note.value = `地图点位核查：${props.item.siteName || props.item.village || ''}「${props.item.title}」`
}, { immediate: true })

const existingTask = computed(() => (props.item ? system.taskFor(props.item.id) : undefined))
const currentUrge = computed(() => {
  if (!props.item) return undefined
  return existingTask.value ? system.urgeOf(existingTask.value.id, props.item.id) : system.urgeOf(props.item.id)
})
const currentDirectives = computed(() => {
  if (!props.item) return []
  return existingTask.value ? system.directivesFor(existingTask.value.id, props.item.id) : system.directivesFor(props.item.id)
})

function urgeExistingTask() {
  if (!existingTask.value) return
  const t = existingTask.value
  const overdueDays = t.deadline < today() ? Math.max(1, Math.round((Date.parse(today()) - Date.parse(t.deadline)) / 86400000)) : 0
  const rec = system.urgeTarget(t.id, { module: t.module, targetLabel: t.title, assignee: t.assignee, overdueDays })
  toast(`已第 ${rec.count} 次催办「${t.assignee}」${rec.escalated ? `（${rec.escalated}）` : ''}，已同步至任务办理单`, 'ok')
}

function saveDirective() {
  if (!props.item) return
  const text = directiveText.value.trim()
  if (!text) return
  const mod = props.item.domain === '信访线索' ? 'clues' : props.item.domain === '涉纪舆情' ? 'opinion' : 'supervision'
  const targetId = existingTask.value?.id || props.item.id
  system.addDirective(targetId, { module: mod, targetLabel: props.item.title, text })
  showDirectiveForm.value = false
  directiveText.value = ''
  toast('领导批示已持久化留痕，并同步推送至办理抽屉', 'ok')
}

function startDossier() {
  if (!props.item) return
  const subject = props.item.village || props.item.dept || (props.item.town ? townName(props.item.town) : props.item.title.slice(0, 8))
  requestDossier(subject)
  emit('open-ai', subject)
}

const steps = computed(() => {
  const task = existingTask.value
  const researched = Boolean(task || props.item?.status === 'confirmed')
  const completed = task?.status === '已完成'
  return [
    { label: '预警发现', done: true, active: false },
    { label: '人工研判', done: researched, active: !researched },
    { label: '核查办理', done: completed, active: researched && !completed },
    { label: '后续处置', done: Boolean(task?.escalatedTo), active: completed && !task?.escalatedTo },
    { label: '整改验收', done: Boolean(task?.rectifyId && inspection.stateOf(task.rectifyId).status === '已销号'), active: Boolean(task?.rectifyId && inspection.stateOf(task.rectifyId).status !== '已销号') },
  ]
})

const levelText = computed(() => {
  const lv = props.item?.level
  return lv === 'high' ? '红色高危' : lv === 'mid' ? '橙色预警' : '黄色关注'
})

function confirmDispatch() {
  if (!props.item || !conflictChecked.value) return
  const finding = sup.all.find(f => f.id === props.item!.id)
  const finalAssignee = jointCheck.value ? `${assignee.value.trim() || '监督检查室'}（联合核查）` : (assignee.value.trim() || '监督检查室')
  if (finding) {
    const task = sup.confirm(finding, note.value.trim())
    if (task) {
      task.assignee = finalAssignee
      if (deadline.value) task.deadline = deadline.value
      task.jointCheck = jointCheck.value
    }
  } else {
    system.createTask({
      title: `核查：${props.item.title}`,
      module: props.item.domain === '信访线索' ? 'clues' : props.item.domain === '涉纪舆情' ? 'opinion' : 'supervision',
      feature: props.item.featureKey || 'riskmap',
      sourceId: props.item.id,
      sourceLabel: `${props.item.domain}疑点`,
      level: props.item.level,
      assignee: finalAssignee,
      deadline: deadline.value || addDays(today(), 7),
      jointCheck: jointCheck.value,
    })
  }
  showDispatchForm.value = false
  toast(`已派发核查督办任务至 ${finalAssignee}，地图督办光轨已激活`)
  emit('dispatched', props.item)
}

function goDetail(path: string) {
  void router.push(path)
}
</script>

<template>
  <aside v-if="item" class="rp-drawer scroll-thin" :class="{ dark, fullbleed, inline }" aria-label="问题证据与办理详情">
    <header class="rp-head">
      <div class="rp-badges">
        <span class="rp-lv" :class="item.level"><ShieldAlert :size="11" />{{ levelText }}</span>
        <span class="rp-dom" :style="{ '--dc': domainColors[item.domain] || '#B81C28' }"><i />{{ item.domain }}</span>
        <span class="rp-stage" :class="item.processStage === '已办结' ? 'done' : item.processStage === '待研判' ? 'open' : 'doing'">
          {{ item.processStage || '待研判' }}
        </span>
      </div>
      <button type="button" class="rp-close" aria-label="返回本镇问题清单" title="返回本镇问题清单" @click="emit('close')"><X :size="14" /></button>
    </header>

    <h3 class="rp-title">{{ item.title }}</h3>

    <div class="rp-loc">
      <MapPin :size="13" class="rp-loc-ic" />
      <div>
        <strong>{{ item.siteName || `${item.town ? townName(item.town) : '夏津县'} · ${item.village || '核心片区'}` }}</strong>
        <small class="num">
          {{ item.town ? townName(item.town) : '县直机关' }} · {{ item.village || '驻地' }}
          <template v-if="item.locationTarget?.lngLat || item.lngLat"> · {{ (item.locationTarget?.lngLat || item.lngLat)![0].toFixed(4) }}°E, {{ (item.locationTarget?.lngLat || item.lngLat)![1].toFixed(4) }}°N</template>
        </small>
      </div>
    </div>

    <p class="location-note">{{ item.locationAccuracy === 'verified' ? '已核验坐标' : item.locationAccuracy === 'village' ? '村社级位置' : '演示示意位置' }} · {{ item.locationSource || '位置精度待核验' }}</p>
    <p v-if="item.locationTarget?.buildingId" class="location-note">定位至{{ item.locationTarget.name }}（{{ item.locationTarget.buildingId }}），使用既有沙盘模型展示，未核验实际资产楼栋。</p>
    <!-- 关键信息条 -->
    <div class="rp-kpis">
      <div><span>涉及金额</span><b class="num">{{ item.amount ? `${(item.amount / 10000).toFixed(2)} 万` : '待核实' }}</b></div>
      <div><span>责任主体</span><b>{{ item.dept }}</b></div>
      <div><span>发现日期</span><b class="num">{{ item.date || '2026-10' }}</b></div>
    </div>

    <!-- 5 步闭环流程进度 -->
    <div class="rp-flow">
      <div class="rp-sec-h"><span>人工核查与后续进度</span><small>人工把关 · 留痕可溯</small></div>
      <ol class="rp-steps">
        <li v-for="(s, idx) in steps" :key="s.label" :class="{ done: s.done, active: s.active }">
          <i class="num">{{ idx + 1 }}</i>
          <span>{{ s.label }}</span>
        </li>
      </ol>
    </div>

    <p class="location-note">后续处置及整改验收以对应卷宗的人工记录为准。</p>
    <!-- 规则命中依据 -->
    <div v-if="item.ruleSummary" class="rp-box">
      <div class="rp-sec-h"><span><Sparkles :size="11" />智能预警依据（疑点·非结论）</span></div>
      <p>{{ item.ruleSummary }}</p>
    </div>

    <!-- 现场一键交办核查 / 原地催办 / 领导批示 / 全景研判 -->
    <div class="rp-dispatch">
      <div v-if="existingTask" class="rp-task-hit">
        <CheckCircle2 :size="14" class="rp-ok" />
        <div>
          <strong>已转核查任务 {{ existingTask.id }}（{{ existingTask.status }}）</strong>
          <small>承办：{{ existingTask.assignee }} · 期限 {{ existingTask.deadline }}</small>
        </div>
        <div class="rp-task-acts">
          <button
            v-if="existingTask.status === '处理中'"
            type="button"
            class="rp-urge-btn"
            :class="{ done: Boolean(currentUrge) }"
            :title="currentUrge ? `已催办 ${currentUrge.count} 次（最近 ${currentUrge.lastAt.slice(5)}）` : '向承办部门发送催办提醒'"
            @click="urgeExistingTask"
          >
            <BellRing :size="11" />{{ currentUrge ? `已催${currentUrge.count}次` : '催办' }}
          </button>
          <button type="button" class="rp-link-btn" @click="goDetail(`/home/tasks?id=${existingTask.id}`)">办理 ›</button>
        </div>
      </div>

      <template v-else>
        <div v-if="!showDispatchForm" class="rp-act-row" :class="{ single: inline }">
          <button type="button" class="rp-btn pri" @click="showDispatchForm = true"><Send :size="13" />现场确认 · 派发核查督办</button>
          <button v-if="!inline" type="button" class="rp-btn" :class="{ on: orbiting }" title="围绕该点位低空 360° 环绕特写" @click="emit('toggle-orbit')">
            <Orbit :size="13" />{{ orbiting ? '停止环绕' : '低空环绕' }}
          </button>
        </div>

        <div v-else class="rp-form">
          <div class="rp-sec-h"><span>确认派发核查任务</span><small><Clock3 :size="10" />提交即激活地图督办光轨</small></div>
          <label>
            <span>承办部门（组织选择）</span>
            <select v-model="assignee">
              <option v-for="d in deptOptions" :key="d" :value="d">{{ d }}</option>
            </select>
          </label>
          <label>
            <span>办结时限</span>
            <input v-model="deadline" type="date" />
          </label>
          <div class="rp-checks">
            <label class="rp-chk"><input v-model="jointCheck" type="checkbox" /> <span>启动室地联合核查</span></label>
            <label class="rp-chk"><input v-model="conflictChecked" type="checkbox" /> <span>已核对人员回避要求</span></label>
          </div>
          <label>
            <span>核查要点</span>
            <textarea v-model="note" rows="2" />
          </label>
          <div class="rp-form-acts">
            <button type="button" class="rp-btn" @click="showDispatchForm = false">取消</button>
            <button type="button" class="rp-btn pri" :disabled="!conflictChecked" @click="confirmDispatch"><Send :size="12" />确认派发</button>
          </div>
        </div>
      </template>

      <div class="rp-quick-row">
        <button type="button" class="rp-btn ai-call" @click="startDossier"><Bot :size="13" />智能全景研判</button>
        <button type="button" class="rp-btn" :class="{ on: showDirectiveForm }" @click="showDirectiveForm = !showDirectiveForm">
          <FilePenLine :size="13" />{{ currentDirectives.length ? `追加批示(${currentDirectives.length})` : '领导批示' }}
        </button>
      </div>

      <div v-if="currentUrge?.escalated" class="rp-esc-note">{{ currentUrge.escalated }} · 最近催办 {{ currentUrge.lastAt.slice(5) }}</div>

      <div v-for="d in currentDirectives.slice(0, 2)" :key="d.id" class="rp-directive-card">
        <div class="rp-sec-h"><span><FilePenLine :size="11" />领导批示留痕</span><small>{{ d.user }} · {{ d.time.slice(5) }}</small></div>
        <p>{{ d.text }}</p>
        <div v-if="d.reply" class="rp-reply"><b>承办回执（{{ d.replyBy }} {{ d.replyAt?.slice(5) }}）：</b>{{ d.reply }}</div>
      </div>

      <div v-if="showDirectiveForm" class="rp-form">
        <div class="rp-sec-h"><span>登记领导批示意见</span><small>提交后写入审计日志</small></div>
        <div class="rp-presets">
          <button v-for="p in directivePresets" :key="p" type="button" @click="directiveText = p">{{ p }}</button>
        </div>
        <textarea v-model="directiveText" rows="2" placeholder="输入批示意见，如：请督促镇纪委限期核实并反馈…" />
        <div class="rp-form-acts">
          <button type="button" class="rp-btn" @click="showDirectiveForm = false">取消</button>
          <button type="button" class="rp-btn pri" :disabled="!directiveText.trim()" @click="saveDirective">确认留痕</button>
        </div>
      </div>
    </div>

    <!-- 跨模块一案到底穿透联动 -->
    <div v-if="item.crossLinks?.length" class="rp-cross">
      <div class="rp-sec-h"><span><Link2 :size="11" />跨库关联穿透（一案到底）</span><small>{{ item.crossLinks.length }} 项联动</small></div>
      <div class="rp-links">
        <button
          v-for="lk in item.crossLinks"
          :key="lk.to + lk.label"
          type="button"
          class="rp-lk"
          :class="lk.tone || 'blue'"
          @click="goDetail(lk.to)"
        >
          <em>{{ lk.module }}</em>
          <span>{{ lk.label }}</span>
          <ArrowUpRight :size="12" />
        </button>
      </div>
    </div>

    <!-- 底部直达 -->
    <footer class="rp-foot">
      <button type="button" class="rp-btn full" @click="goDetail(item.to)">
        <Building2 :size="13" />进入「{{ item.domain }}」原卷明细 <ArrowUpRight :size="13" />
      </button>
    </footer>
  </aside>
</template>

<style scoped>
.rp-drawer{position:absolute;right:12px;top:12px;bottom:86px;z-index:20;width:320px;overflow-y:auto;padding:12px 13px;border-radius:11px;background:rgba(255,253,249,.96);border:1px solid rgba(184,28,40,.30);color:#261E1D;box-shadow:0 16px 38px rgba(24,14,12,.24);backdrop-filter:blur(16px);display:flex;flex-direction:column;gap:9px;animation:rpSlide 220ms cubic-bezier(.22,1,.36,1)}
.rp-drawer.fullbleed{right:328px;top:156px;bottom:146px}
.rp-drawer.dark{background:rgba(12,18,32,.95);border-color:rgba(242,207,141,.36);color:#EBF2FB;box-shadow:0 18px 42px rgba(0,0,0,.52)}

.rp-head{display:flex;align-items:center;justify-content:space-between;gap:6px}
.rp-badges{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
.rp-lv{display:inline-flex;align-items:center;gap:3px;padding:1.5px 6px;border-radius:4px;font-size:10.5px;font-weight:700}
.rp-lv.high{background:rgba(220,38,38,.14);color:#C91519}
.rp-lv.mid{background:rgba(234,88,12,.14);color:#C8601A}
.rp-lv.low{background:rgba(202,138,4,.14);color:#A16207}
.rp-drawer.dark .rp-lv.high{background:rgba(239,68,68,.24);color:#FCA5A5}
.rp-drawer.dark .rp-lv.mid{background:rgba(245,158,11,.24);color:#FDBA74}

.rp-dom{display:inline-flex;align-items:center;gap:4px;padding:1.5px 6px;border-radius:4px;font-size:10.5px;font-weight:600;background:rgba(0,0,0,.05)}
.rp-drawer.dark .rp-dom{background:rgba(255,255,255,.08)}
.rp-dom i{width:6px;height:6px;border-radius:50%;background:var(--dc)}

.rp-stage{padding:1.5px 6px;border-radius:4px;font-size:10px;font-weight:700}
.rp-stage.open{background:rgba(220,38,38,.10);color:#B81C28}
.rp-stage.doing{background:rgba(37,99,235,.12);color:#1D4ED8}
.rp-stage.done{background:rgba(22,163,74,.14);color:#15803D}
.rp-drawer.dark .rp-stage.open{background:rgba(239,68,68,.2);color:#FCA5A5}
.rp-drawer.dark .rp-stage.doing{background:rgba(59,130,246,.22);color:#93C5FD}
.rp-drawer.dark .rp-stage.done{background:rgba(34,197,94,.22);color:#86EFAC}

.rp-close{width:24px;height:24px;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;color:var(--text-3,#706260);flex:none}
.rp-close:hover{background:rgba(0,0,0,.08);color:inherit}
.rp-drawer.dark .rp-close:hover{background:rgba(255,255,255,.1)}

.rp-title{font-size:14px;line-height:1.4;font-weight:800;margin:0}

.rp-loc{display:flex;align-items:flex-start;gap:7px;padding:7px 9px;border-radius:7px;background:rgba(184,28,40,.06);border:1px solid rgba(184,28,40,.14)}
.rp-drawer.dark .rp-loc{background:rgba(242,207,141,.08);border-color:rgba(242,207,141,.2)}
.rp-loc-ic{color:#B81C28;flex:none;margin-top:2px}
.rp-drawer.dark .rp-loc-ic{color:#F2CF8D}
.rp-loc strong{display:block;font-size:12px;font-weight:700}
.rp-loc small{display:block;font-size:10.5px;color:#6E6260;margin-top:1px}
.rp-drawer.dark .rp-loc small{color:#9FB0C7}

.rp-kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:5px}
.rp-kpis div{padding:5px 6px;border-radius:6px;background:rgba(0,0,0,.035);border:1px solid rgba(0,0,0,.06);text-align:center}
.rp-drawer.dark .rp-kpis div{background:rgba(255,255,255,.05);border-color:rgba(255,255,255,.08)}
.rp-kpis span{display:block;font-size:10px;color:#7B6E6B}
.rp-drawer.dark .rp-kpis span{color:#94A3B8}
.rp-kpis b{display:block;font-size:11.5px;font-weight:700;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

.rp-sec-h{display:flex;align-items:center;justify-content:space-between;font-size:11px;font-weight:700;margin-bottom:5px}
.rp-sec-h span{display:inline-flex;align-items:center;gap:4px}
.rp-sec-h small{font-size:10px;font-weight:500;color:#7B6E6B;display:inline-flex;align-items:center;gap:3px}
.rp-drawer.dark .rp-sec-h small{color:#94A3B8}

.rp-steps{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(5,1fr);gap:3px}
.rp-steps li{display:flex;flex-direction:column;align-items:center;gap:3px;font-size:9.5px;color:#8A7E7B;text-align:center}
.rp-steps li i{width:18px;height:18px;border-radius:50%;font-style:normal;font-size:10px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;background:rgba(0,0,0,.08);color:#6E6260}
.rp-steps li.done i{background:#237853;color:#fff}
.rp-steps li.active i{background:#B81C28;color:#fff;box-shadow:0 0 0 3px rgba(184,28,40,.22)}
.rp-steps li.active span{color:#B81C28;font-weight:700}
.rp-drawer.dark .rp-steps li{color:#94A3B8}
.rp-drawer.dark .rp-steps li i{background:rgba(255,255,255,.1);color:#CBD5E1}
.rp-drawer.dark .rp-steps li.active span{color:#F2CF8D}

.rp-box{padding:8px 9px;border-radius:7px;background:rgba(0,0,0,.03);border:1px solid rgba(0,0,0,.06)}
.rp-drawer.dark .rp-box{background:rgba(255,255,255,.04);border-color:rgba(255,255,255,.08)}
.rp-box p{margin:0;font-size:11.5px;line-height:1.5;color:#4B403E}
.rp-drawer.dark .rp-box p{color:#CBD5E1}

.rp-act-row{display:grid;grid-template-columns:1.45fr 1fr;gap:6px}
.rp-act-row.single{grid-template-columns:1fr}
.rp-dispatch{display:flex;flex-direction:column;gap:6px}
.rp-quick-row{display:grid;grid-template-columns:1.25fr 1fr;gap:6px}
.rp-btn.ai-call{background:rgba(184,28,40,.08);border-color:rgba(184,28,40,.28);color:#9E121B}
.rp-drawer.dark .rp-btn.ai-call{background:rgba(242,207,141,.14);border-color:rgba(242,207,141,.38);color:#F2CF8D}
.rp-task-acts{display:inline-flex;align-items:center;gap:4px;flex:none}
.rp-urge-btn{display:inline-flex;align-items:center;gap:3px;height:24px;padding:0 7px;border-radius:5px;background:rgba(217,119,6,.16);border:1px solid rgba(217,119,6,.36);color:#B45309;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;flex:none}
.rp-link-btn{white-space:nowrap}
.rp-esc-note{padding:5px 8px;border-radius:6px;background:rgba(220,38,38,.09);border:1px solid rgba(220,38,38,.22);color:#B81C28;font-size:11px;font-weight:600}
.rp-drawer.dark .rp-esc-note{color:#FCA5A5;background:rgba(239,68,68,.18)}
.rp-reply{margin-top:5px;padding-top:5px;border-top:1px dashed rgba(202,138,4,.3);font-size:11px;color:#15803D}
.rp-drawer.dark .rp-reply{color:#6EE7B7}
.rp-checks{display:flex;flex-direction:column;gap:4px;padding:2px 0}
.rp-chk{flex-direction:row!important;align-items:center;gap:6px;font-size:11px!important;font-weight:500!important;cursor:pointer}
.rp-form select{padding:5px 7px;border-radius:5px;border:1px solid rgba(0,0,0,.15);background:#fff;color:#261E1D;font-size:11.5px;font-family:inherit}
.rp-drawer.dark .rp-form select{background:rgba(10,16,28,.9);border-color:rgba(255,255,255,.16);color:#F1F5FA}
.rp-urge-btn:hover{background:#D97706;color:#fff}
.rp-urge-btn.done{background:rgba(35,120,83,.14);border-color:rgba(35,120,83,.3);color:#15803D}
.rp-drawer.dark .rp-urge-btn{color:#FDBA74;background:rgba(245,158,11,.18);border-color:rgba(245,158,11,.36)}
.rp-directive-card{padding:7px 9px;border-radius:7px;background:rgba(202,138,4,.09);border:1px solid rgba(202,138,4,.26)}
.rp-directive-card p{margin:0;font-size:11.5px;line-height:1.5;color:inherit}
.rp-presets{display:flex;flex-direction:column;gap:4px}
.rp-presets button{text-align:left;font-size:10.5px;padding:4px 6px;border-radius:5px;background:rgba(0,0,0,.04);border:1px solid rgba(0,0,0,.08);color:inherit;cursor:pointer}
.rp-presets button:hover{border-color:#B81C28;color:#B81C28}
.rp-drawer.dark .rp-presets button{background:rgba(255,255,255,.06);border-color:rgba(255,255,255,.1)}
.rp-btn{display:inline-flex;align-items:center;justify-content:center;gap:4px;height:30px;padding:0 9px;border-radius:7px;font-size:11.5px;font-weight:600;background:rgba(0,0,0,.05);border:1px solid rgba(0,0,0,.1);color:inherit;transition:all 160ms;cursor:pointer}
.rp-btn:hover,.rp-btn.on{border-color:#B81C28;color:#B81C28;background:rgba(184,28,40,.08)}
.rp-btn.pri{background:linear-gradient(135deg,#C91519,#9E121B);border-color:transparent;color:#FFF8EB;box-shadow:0 4px 12px rgba(160,16,24,.26)}
.rp-btn.pri:hover{filter:brightness(1.06);color:#fff}
.rp-btn.full{width:100%}
.rp-drawer.dark .rp-btn{background:rgba(255,255,255,.07);border-color:rgba(255,255,255,.14);color:#E2E8F0}
.rp-drawer.dark .rp-btn:hover,.rp-drawer.dark .rp-btn.on{border-color:#F2CF8D;color:#F2CF8D;background:rgba(242,207,141,.14)}

.rp-task-hit{display:flex;align-items:center;gap:7px;padding:8px 9px;border-radius:7px;background:rgba(35,120,83,.09);border:1px solid rgba(35,120,83,.25)}
.rp-ok{color:#15803D;flex:none}
.rp-drawer.dark .rp-ok{color:#4ADE80}
.rp-task-hit div{flex:1;min-width:0}
.rp-task-hit strong{display:block;font-size:11.5px}
.rp-task-hit small{display:block;font-size:10px;color:#5D5250}
.rp-drawer.dark .rp-task-hit small{color:#9FB0C7}
.rp-link-btn{height:24px;padding:0 8px;border-radius:5px;background:#237853;color:#fff;font-size:11px;font-weight:700;flex:none}

.rp-form{display:flex;flex-direction:column;gap:6px;padding:8px 9px;border-radius:8px;background:rgba(184,28,40,.05);border:1px solid rgba(184,28,40,.2)}
.rp-drawer.dark .rp-form{background:rgba(242,207,141,.07);border-color:rgba(242,207,141,.24)}
.rp-form label{display:flex;flex-direction:column;gap:2px;font-size:10.5px;font-weight:600}
.rp-form input,.rp-form textarea{padding:5px 7px;border-radius:5px;border:1px solid rgba(0,0,0,.15);background:#fff;color:#261E1D;font-size:11.5px;font-family:inherit}
.rp-drawer.dark .rp-form input,.rp-drawer.dark .rp-form textarea{background:rgba(10,16,28,.9);border-color:rgba(255,255,255,.16);color:#F1F5FA}
.rp-form-acts{display:grid;grid-template-columns:1fr 1.4fr;gap:6px;margin-top:2px}

.rp-links{display:flex;flex-direction:column;gap:4px}
.rp-lk{display:flex;align-items:center;gap:6px;width:100%;padding:6px 8px;border-radius:6px;background:rgba(0,0,0,.035);border:1px solid rgba(0,0,0,.07);font-size:11px;color:inherit;text-align:left;transition:all 160ms;cursor:pointer}
.rp-lk:hover{border-color:#B81C28;background:rgba(184,28,40,.06);transform:translateX(2px)}
.rp-drawer.dark .rp-lk{background:rgba(255,255,255,.05);border-color:rgba(255,255,255,.1)}
.rp-drawer.dark .rp-lk:hover{border-color:#F2CF8D;background:rgba(242,207,141,.12)}
.rp-lk em{font-style:normal;font-size:9.5px;font-weight:700;padding:1px 5px;border-radius:3px;flex:none;background:rgba(184,28,40,.12);color:#B81C28}
.rp-lk.orange em{background:rgba(234,88,12,.14);color:#C8601A}
.rp-lk.blue em{background:rgba(37,99,235,.12);color:#1D4ED8}
.rp-lk.gold em{background:rgba(202,138,4,.15);color:#A16207}
.rp-lk.green em{background:rgba(22,163,74,.14);color:#15803D}
.rp-drawer.dark .rp-lk em{background:rgba(242,207,141,.18);color:#F2CF8D}
.rp-lk span{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600}

.rp-foot{margin-top:auto;padding-top:4px;border-top:1px solid rgba(0,0,0,.07)}
.rp-drawer.dark .rp-foot{border-color:rgba(255,255,255,.1)}

@keyframes rpSlide{from{opacity:0;transform:translateX(14px)}to{opacity:1;transform:translateX(0)}}
.rp-drawer.inline{position:static;inset:auto;width:100%;height:100%;min-height:0;box-shadow:none;border-radius:12px;animation:none;padding:14px;box-sizing:border-box}.location-note{font-size:12px;color:var(--text-2);line-height:1.6;margin:0}.rp-drawer.inline .rp-title{font-size:16px}.rp-drawer.inline :is(.rp-lv,.rp-dom,.rp-stage,.rp-loc small,.rp-kpis span,.rp-sec-h small,.rp-steps li,.rp-steps li i,.rp-task-hit small,.rp-lk em){font-size:12px}.rp-drawer.inline :is(.rp-box p,.rp-btn,.rp-task-hit strong,.rp-lk){font-size:13px}.rp-drawer.inline .rp-btn{min-height:36px;height:auto;padding:7px 9px}.rp-drawer.inline .rp-kpis{grid-template-columns:1fr}.rp-drawer.inline .rp-kpis div{display:flex;justify-content:space-between;text-align:left;padding:7px}.rp-drawer.inline .rp-close{width:32px;height:32px}.rp-drawer.inline .rp-lk span{white-space:normal;overflow:visible}.rp-drawer.inline .rp-loc strong{font-size:13px}
</style>
