<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Compass, ChevronLeft, ChevronRight, RotateCcw, X, Check, Sparkles,
} from 'lucide-vue-next'
import { useSystemStore } from '@/stores/system'
import { toast } from './toast'

const props = withDefaults(defineProps<{ dark?: boolean; cockpit?: boolean; inline?: boolean; hideFab?: boolean; offsetRight?: boolean }>(), {
  dark: false,
  cockpit: false,
  hideFab: false,
  offsetRight: false,
})

const route = useRoute()
const router = useRouter()
const system = useSystemStore()

const STORAGE_KEY = 'xiajin-v2:demoGuideOpen'
const readOpen = () => {
  try { return sessionStorage.getItem(STORAGE_KEY) === '1' } catch { return false }
}
const open = ref(readOpen())
const confirmingReset = ref(false)

function setOpen(v: boolean) {
  open.value = v
  confirmingReset.value = false
  try { sessionStorage.setItem(STORAGE_KEY, v ? '1' : '0') } catch { /* noop */ }
}

function toggle() {
  setOpen(!open.value)
}

function onEsc(e: KeyboardEvent) {
  if (e.key === 'Escape' && open.value) setOpen(false)
}
onMounted(() => window.addEventListener('keydown', onEsc))
onBeforeUnmount(() => window.removeEventListener('keydown', onEsc))

defineExpose({ open, setOpen, toggle })

const tourSteps = [
  {
    key: 'cockpit',
    short: '① 镇街总览',
    title: '镇街监督态势总览',
    talk: '覆盖 10 镇 2 乡 2 街道与 1 个省级经开区，高德真实底图展示镇街分布，点击镇街后展开该镇问题清单与示意点位。',
    to: '/cockpit',
    match: (p: string) => p.startsWith('/cockpit'),
  },
  {
    key: 'riskmap',
    short: '② 点位穿透',
    title: '地图下钻东李镇张法寺村可疑标位',
    talk: '直达张法寺村村北集体场地租赁疑点（差额 2.4 万元），地图内打开处置抽屉即可派发核查或查看跨库印证。',
    to: '/supervision/riskmap?town=%E4%B8%9C%E6%9D%8E%E9%95%87&focus=AS-SZ-HT-2026-018-unpaid',
    match: (p: string) => p.startsWith('/supervision/riskmap') || p.startsWith('/supervision/assets'),
  },
  {
    key: 'tasks',
    short: '③ 人工核查',
    title: '核查任务督办与结构化办结',
    talk: '人工把关核查结论（属实/部分属实/失实）并归档佐证材料，支持一键流转案件审理、整改销号或澄清正名。',
    to: '/home/tasks?id=HC-2026-098',
    match: (p: string) => p.startsWith('/home/tasks'),
  },
  {
    key: 'clues',
    short: '④ 线索舆情',
    title: '信访解析五类处置与舆情印证',
    talk: '对应信访件 XF-2026-0102，支持谈话函询/初步核实/立案审查等五类处置，联动涉纪舆情保全快照交叉印证。',
    to: '/clues/ledger?id=XF-2026-0102',
    match: (p: string) => p.startsWith('/clues/') || p.startsWith('/opinion/'),
  },
  {
    key: 'bankflow',
    short: '⑤ 资金查账',
    title: '关联资金流向与深夜过桥穿透',
    talk: '批次 PC-202611-03 自动捕捉禾川农机 24,000 元未入公账尾款及深夜快转妻弟关联账户轨迹，直供查账固定书证。',
    to: '/bankflow/graph?batch=PC-202611-03',
    match: (p: string) => p.startsWith('/bankflow/'),
  },
  {
    key: 'cases',
    short: '⑥ 审理销号',
    title: '案件证据链校验与整改闭环',
    talk: '案卷 AJ-2026-012 完整溯源上游地图、三资、信访与流水依据，校验要件程序后闭环衔接整改销号与以案促改。',
    to: '/cases/evidence?case=AJ-2026-012',
    match: (p: string) => p.startsWith('/cases/') || p.startsWith('/inspection/') || p.startsWith('/archive/'),
  },
]

const activeIdx = computed(() => {
  const idx = tourSteps.findIndex(s => s.match(route.path))
  return idx >= 0 ? idx : 0
})
const currentStep = computed(() => tourSteps[activeIdx.value] || tourSteps[0]!)

function goStep(idx: number) {
  const clamped = (idx + tourSteps.length) % tourSteps.length
  const target = tourSteps[clamped]!
  void router.push(target.to)
}

function resetDemo() {
  if (!confirmingReset.value) {
    confirmingReset.value = true
    return
  }
  system.reset()
  confirmingReset.value = false
  toast('全部演示数据已一键恢复初始状态，可随时开启新一轮汇报', 'ok')
}
</script>

<template>
  <Teleport to="body" :disabled="inline">
    <div v-if="!open && !hideFab" class="dg-root" :class="{ dark, 'is-cockpit': cockpit, 'is-inline': inline, 'offset-right': offsetRight }">
      <button
        type="button"
        class="dg-fab"
        title="打开对外展示 6 步全闭环汇报导览条"
        @click="setOpen(true)"
      >
        <Compass :size="14" />
        <span>汇报导览</span>
        <i class="dg-dot" />
      </button>
    </div>
  </Teleport>

  <Teleport to="body">
    <div v-if="open" class="dg-root open" :class="{ dark, 'is-cockpit': cockpit, 'offset-right': offsetRight }">
      <section class="dg-bar" aria-label="对外汇报全闭环导览条">
        <div class="dg-top">
          <span class="dg-badge"><Sparkles :size="12" />对外汇报闭环导览（东李镇张法寺村主线）</span>
          <div class="dg-steps" role="tablist">
            <button
              v-for="(st, i) in tourSteps"
              :key="st.key"
              type="button"
              class="dg-step"
              :class="{ on: i === activeIdx, past: i < activeIdx }"
              @click="goStep(i)"
            >{{ st.short }}</button>
          </div>
          <div class="dg-ctrls">
            <button type="button" class="dg-ic" title="上一步" @click="goStep(activeIdx - 1)"><ChevronLeft :size="14" /></button>
            <button type="button" class="dg-ic" title="下一步" @click="goStep(activeIdx + 1)"><ChevronRight :size="14" /></button>
            <button
              type="button"
              class="dg-reset"
              :class="{ warn: confirmingReset }"
              :title="confirmingReset ? '再次点击确认恢复全部演示数据' : '一键恢复全部演示样例至初始状态'"
              @click="resetDemo"
            >
              <component :is="confirmingReset ? Check : RotateCcw" :size="12" />
              <span>{{ confirmingReset ? '确认复位' : '复位演示' }}</span>
            </button>
            <button type="button" class="dg-ic" title="收起导览条 (Esc)" @click="setOpen(false)"><X :size="14" /></button>
          </div>
        </div>
        <div class="dg-talk">
          <strong>{{ currentStep.title }}：</strong>
          <span>{{ currentStep.talk }}</span>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.dg-root{position:fixed;right:18px;bottom:18px;z-index:280;pointer-events:none;transition:right 260ms var(--ease),left 260ms var(--ease)}
.dg-root.offset-right{right:444px}
.dg-root.open{left:50%;right:auto;bottom:16px;transform:translateX(-50%)}
.dg-root.open.offset-right{left:calc(50% - 216px)}
.dg-root.is-cockpit{left:auto;right:18px;bottom:76px;transform:none}
.dg-root.is-cockpit.open{left:50%;right:auto;bottom:74px;transform:translateX(-50%)}

.dg-fab{pointer-events:auto;display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 12px;border-radius:999px;background:rgba(158,20,32,.94);color:#FFF8EB;border:1px solid rgba(247,217,152,.65);font-size:12px;font-weight:700;letter-spacing:.03em;box-shadow:0 8px 22px rgba(120,14,22,.32);cursor:pointer;transition:transform 160ms,filter 160ms}
.dg-fab:hover{transform:translateY(-2px);filter:brightness(1.06)}
.dg-dot{width:6px;height:6px;border-radius:50%;background:#F7D998;box-shadow:0 0 8px #F7D998}

.dg-bar{pointer-events:auto;width:min(880px,calc(100vw - 36px));padding:8px 12px;border-radius:11px;background:rgba(255,253,249,.97);border:1px solid rgba(184,28,40,.34);color:#261E1D;box-shadow:0 14px 36px rgba(24,14,12,.22);backdrop-filter:blur(14px);display:flex;flex-direction:column;gap:5px}
.dg-root.dark .dg-bar{background:rgba(12,18,32,.96);border-color:rgba(242,207,141,.38);color:#EBF2FB;box-shadow:0 16px 40px rgba(0,0,0,.52)}

.dg-top{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dg-badge{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:5px;background:rgba(184,28,40,.11);color:#B81C28;font-size:11px;font-weight:700;white-space:nowrap}
.dg-root.dark .dg-badge{background:rgba(242,207,141,.16);color:#F2CF8D}

.dg-steps{display:flex;align-items:center;gap:4px;flex:1;flex-wrap:wrap}
.dg-step{height:24px;padding:0 8px;border-radius:6px;font-size:11.5px;font-weight:600;background:rgba(0,0,0,.045);color:#5A4E4C;border:1px solid transparent;cursor:pointer;transition:all 150ms;white-space:nowrap}
.dg-step:hover{border-color:rgba(184,28,40,.38);color:#B81C28}
.dg-step.past{color:#237853;background:rgba(35,120,83,.09)}
.dg-step.on{background:linear-gradient(135deg,#C91519,#96111B);color:#FFF8EB;border-color:rgba(247,217,152,.7)}
.dg-root.dark .dg-step{background:rgba(255,255,255,.07);color:#B8C7DC}
.dg-root.dark .dg-step:hover{color:#F2CF8D;border-color:rgba(242,207,141,.42)}
.dg-root.dark .dg-step.past{color:#6EE7B7;background:rgba(16,185,129,.14)}

.dg-ctrls{display:inline-flex;align-items:center;gap:4px;flex:none}
.dg-ic{width:24px;height:24px;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;background:rgba(0,0,0,.05);color:inherit;cursor:pointer}
.dg-ic:hover{background:rgba(184,28,40,.12);color:#B81C28}
.dg-root.dark .dg-ic{background:rgba(255,255,255,.08)}
.dg-root.dark .dg-ic:hover{background:rgba(242,207,141,.18);color:#F2CF8D}

.dg-reset{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;border-radius:6px;font-size:11px;font-weight:600;background:rgba(0,0,0,.05);border:1px solid rgba(0,0,0,.1);color:inherit;cursor:pointer;white-space:nowrap}
.dg-reset:hover,.dg-reset.warn{background:#C91519;border-color:#C91519;color:#fff}
.dg-root.dark .dg-reset{background:rgba(255,255,255,.08);border-color:rgba(255,255,255,.15)}

.dg-talk{font-size:12px;line-height:1.45;color:#4B403E;padding-top:3px;border-top:1px dashed rgba(0,0,0,.09)}
.dg-talk strong{color:#9E121B}
.dg-root.dark .dg-talk{color:#CBD5E1;border-top-color:rgba(255,255,255,.1)}
.dg-root.dark .dg-talk strong{color:#F2CF8D}
.dg-root.is-inline{position:relative;left:auto;right:auto;top:auto;bottom:auto;transform:none;z-index:45;flex:none}
.dg-root.is-inline .dg-fab{border-radius:7px;height:30px;padding:0 9px;box-shadow:none}
</style>
