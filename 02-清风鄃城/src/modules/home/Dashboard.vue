<script setup lang="ts">
import { showCode } from '@/app/code'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  Inbox, Siren, ClipboardList, AlarmClock, FilePlus2, Map, Sparkles,
  ArrowUpRight, ArrowRight, Star, Activity, Bot, Gauge, Network,
  ClipboardCheck, Scale, BadgeCheck, Megaphone, Radio, MonitorPlay,
} from 'lucide-vue-next'
import { useInspectionStore } from '@/stores/inspection'
import { useCasesStore } from '@/stores/cases'
import { useSessionStore } from '@/stores/session'
import BrandMark from '@/app/BrandMark.vue'
import { educationCases } from '@/mock/outreach'
import { UiCard, UiTag, RiskBadge, UiEmpty } from '@/design/ui'
import LineChart from '@/charts/LineChart.vue'
import DonutChart from '@/charts/DonutChart.vue'
import TownHeatMap, { type TownMetaInfo } from '@/charts/TownHeatMap.vue'
import TownStrip from '@/charts/TownStrip.vue'
import { useSystemStore } from '@/stores/system'
import { useCluesStore } from '@/stores/clues'
import { useSupervisionStore } from '@/stores/supervision'
import { useRiskStore } from '@/stores/risk'
import { useOpinionStore } from '@/stores/opinion'
import { aggregateByTown } from '@/engines/supervision'
import { roles } from '@/app/permissions'
import { addDays, taskTimeState } from '@/engines/deadline'
import { today } from '@/stores/persist'
import { moduleOf } from '@/app/modules'
import { towns, townName } from '@/mock/geo'
import { archivedWeekly } from '@/mock/clues'

const system = useSystemStore(), clues = useCluesStore(), sup = useSupervisionStore(), risk = useRiskStore(), insp = useInspectionStore(), cs = useCasesStore(), opinion = useOpinionStore(), router = useRouter()

const pendingClues = computed(() => clues.list.filter(c => !c.state.done && !c.state.invalid && !c.state.mergedInto))
const openFindings = computed(() => sup.all.filter(x => !sup.decisions[x.id]))
const doing = computed(() => system.tasks.filter(t => t.status === '处理中'))
const weeks = computed(() => Array.from({ length: 8 }, (_, i) => addDays(today(), -7 * (7 - i))))
const inWeek = (d: string | undefined, start: string) => !!d && d > addDays(start, -7) && d <= start
const trend = computed(() => [
  { name: '线索登记', color: 'var(--chart-1)', values: weeks.value.map(w => (archivedWeekly[w]?.[0] || 0) + clues.list.filter(c => inWeek(c.receivedAt, w)).length) },
  { name: '核查任务', color: 'var(--chart-2)', values: weeks.value.map(w => (archivedWeekly[w]?.[1] || 0) + system.tasks.filter(t => inWeek(t.createdAt.slice(0, 10), w)).length) },
])
const highValue = computed(() => clues.list.filter(c => (c.state.screened === '高价值' || c.grading.highValue) && !c.state.done && !c.state.mergedInto).slice(0, 5))
const todo = computed(() => [...doing.value].sort((a, b) => a.deadline.localeCompare(b.deadline)).slice(0, 4))
const recentAudit = computed(() => {
  const out: typeof system.audit = []
  let seenLogin = false
  for (const a of system.audit) {
    if (a.action === '登录') {
      if (seenLogin) continue
      seenLogin = true
    }
    out.push(a)
    if (out.length >= 6) break
  }
  return out
})

// 沙盘专题视角切换
const mapTopics = [
  { key: 'all', label: '全域态势', domains: [] as string[] },
  { key: 'assets', label: '三资惠民', domains: ['三资管理', '惠民资金'] },
  { key: 'gov', label: '招投公务', domains: ['工程招投标', '公务支出'] },
  { key: 'clues', label: '信访巡察', domains: ['信访线索', '巡察问题'] },
]
const mapExpanded = ref(false)
const topicKey = ref('all')
const activeTown = ref('')
const topicItems = computed(() => {
  const doms = mapTopics.find(t => t.key === topicKey.value)?.domains || []
  return risk.active.filter(i => !doms.length || doms.includes(i.domain))
})
const topicHeat = computed(() => aggregateByTown(topicItems.value))
const townMeta = computed<Record<string, TownMetaInfo>>(() => {
  const out: Record<string, TownMetaInfo> = {}
  for (const t of towns) {
    const list = topicItems.value.filter(i => i.town === t.id)
    const countMap: Record<string, number> = {}
    list.forEach(x => { countMap[x.domain] = (countMap[x.domain] || 0) + 1 })
    const topDomain = Object.entries(countMap).sort((a, b) => b[1] - a[1])[0]?.[0]
    const overdue = clues.list.filter(c => c.town === t.id && !c.state.done && !c.state.invalid && c.dl.state === '已超期').length
    out[t.id] = { topDomain, overdue, pending: list.filter(x => x.status === 'open').length }
  }
  return out
})

function pickTownOnMap(id: string) {
  if (!id) { activeTown.value = ''; return }
  if (activeTown.value === id) {
    void router.push({ path: '/supervision/riskmap', query: { town: townName(id) } })
    return
  }
  activeTown.value = id
}

// 线索全生命周期
const lifecycle = computed(() => [
  { label: '信访受理', icon: Inbox, value: clues.list.length, unit: '条', note: '多渠道解析入库', to: '/clues/intake' },
  { label: '研判分级', icon: Gauge, value: clues.list.filter(c => c.grading.level === 'high' && !c.state.mergedInto).length, unit: '条', note: '红色预警线索', to: '/clues/grading' },
  { label: '关联研判', icon: Network, value: clues.graph.repeated.length, unit: '个', note: '多次出现的人员与单位', to: '/clues/graph' },
  { label: '初步核实', icon: ClipboardCheck, value: doing.value.length, unit: '项', note: '办理中核查任务', to: '/home/tasks' },
  { label: '审查审理', icon: Scale, value: cs.cases.length, unit: '件', note: '在办案卷', to: '/cases/evidence' },
  { label: '整改销号', icon: BadgeCheck, value: insp.issues.length, unit: '项', note: '巡察整改问题', to: '/inspection/rectify' },
  { label: '以案促改', icon: Megaphone, value: educationCases.length, unit: '个', note: '警示教育典型案例', to: '/archive/materials' },
])

const aiWork = computed(() => {
  const parsed = clues.list.length, findings = sup.all.length + insp.findings.length, read = insp.readIds.length
  const generated = system.audit.filter(a => a.action === '生成').length
  const hours = Math.round(parsed * 0.5 + findings * 1 + read * 0.75 + generated * 1)
  return { parsed, findings, read, generated, hours }
})

const highOpen = computed(() => openFindings.value.filter(x => x.level === 'high').length)
const overdueCount = computed(() => system.overdue.length + clues.list.filter(c => c.dl.state === '已超期').length)
const kpis = computed(() => [
  { label: '待处置线索', value: pendingClues.value.length, unit: '条', icon: Inbox, to: '/clues/ledger', tone: 'red', hint: `高价值 ${highValue.value.length} 条` },
  { label: '穿透监督待研判', value: openFindings.value.length, unit: '条', icon: Siren, to: '/supervision/riskmap', tone: 'orange', hint: `红 ${highOpen.value} · 橙 ${openFindings.value.filter(x => x.level === 'mid').length}` },
  { label: '办理中核查任务', value: doing.value.length, unit: '项', icon: ClipboardList, to: '/home/tasks', tone: 'green', hint: `今日到期 ${doing.value.filter(t => t.deadline === today()).length} · 超期 ${system.overdue.length}` },
  { label: '超期督办提醒', value: overdueCount.value, unit: '项', icon: AlarmClock, to: '/clues/linkage', tone: 'gold', hint: `任务 ${system.overdue.length} · 线索 ${clues.list.filter(c => c.dl.state === '已超期').length}` },
])

const session = useSessionStore()
const entering = ref(session.justSignedIn)
if (entering.value) { session.justSignedIn = false; setTimeout(() => { entering.value = false }, 1600) }
const hour = new Date().getHours()
const dateText = (() => { const [y, m, d] = today().split('-').map(Number); return `${y}年${m}月${d}日 星期${'日一二三四五六'[new Date(y!, m! - 1, d).getDay()]}` })()
const greet = hour < 11 ? '上午好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好'
</script>

<template>
  <div class="page" :class="{ entering }">
    <Teleport to="body"><div v-if="entering" class="enter-veil" aria-hidden="true"><BrandMark :size="64" /></div></Teleport>

    <!-- 监督业务简报通栏（借鉴长河深墨黑金门户简报 + 驾驶舱直达主按钮） -->
    <section class="brief-banner">
      <div class="bb-main">
        <div class="bb-copy">
          <div class="bb-meta">
            <span class="bb-pill">监督业务简报 · 10镇2乡2街道 1经开区 · 470村18社区</span>
            <span class="bb-date">{{ dateText }} · {{ roles[system.role].name }}</span>
          </div>
          <h2>{{ greet }}，{{ system.user }}</h2>
          <p class="bb-line">
            当前待处置线索 <b class="num gold">{{ pendingClues.length }}</b> 条，穿透监督待研判 <b class="num gold">{{ openFindings.length }}</b> 条（红色 <b class="num hot">{{ highOpen }}</b> 条），超期督办 <b class="num hot">{{ overdueCount }}</b> 项<template v-if="opinion.pendingTopics.length">，涉纪舆情 <b class="num gold">{{ opinion.pendingTopics.length }}</b> 项</template>。
          </p>
          <div class="bb-quick">
            <button type="button" class="qa" @click="router.push('/clues/intake')"><FilePlus2 :size="15" />登记新线索</button>
            <button type="button" class="qa" @click="router.push('/supervision/riskmap')"><Map :size="15" />风险一张图</button>
            <button type="button" class="qa" @click="router.push('/assistant/chat')"><Sparkles :size="15" />问智能助手</button>
            <RouterLink v-if="opinion.pendingTopics.length" to="/opinion/overview" class="qa"><Radio :size="15" />舆情研判 ({{ opinion.pendingTopics.length }})</RouterLink>
          </div>
        </div>

        <div class="bb-cta">
          <RouterLink to="/cockpit" class="cockpit-btn">
            <MonitorPlay :size="18" />
            <span>进入监督态势驾驶舱</span>
            <ArrowRight :size="16" />
          </RouterLink>
          <small>全屏五章汇报 · 三维/政务沙盘 · 深浅大屏切换</small>
        </div>
      </div>

      <div class="ai-strip" title="按人工逐份处理平均用时估算节省工时">
        <span class="ai-tag"><Bot :size="14" />智能引擎累计</span>
        <span>线索解析 <b class="num">{{ aiWork.parsed }}</b></span><i />
        <span>疑点识别 <b class="num">{{ aiWork.findings }}</b></span><i />
        <span>台账阅卷 <b class="num">{{ aiWork.read }}</b></span><i />
        <span>初稿与摘要 <b class="num">{{ aiWork.generated }}</b></span>
        <span class="save">折合节省人工约 <b class="num">{{ aiWork.hours }}</b> 小时<small>（估算）</small></span>
      </div>
    </section>

    <!-- 日常办理优先，地图按需展开；阅读顺序与视觉顺序保持一致。 -->
    <div class="hero-split">


      <aside class="core-panel">
        <div class="cp-head">
          <div class="cp-title"><i class="cp-dot" /><h3>全县核心实数与急办直达</h3></div>
          <RouterLink to="/cockpit" class="more">全屏驾驶舱 <ArrowUpRight :size="13" /></RouterLink>
        </div>

        <div class="kpi-2x2">
          <RouterLink v-for="k in kpis" :key="k.label" :to="k.to" class="k-tile" :class="`t-${k.tone}`">
            <div class="kt-top"><span>{{ k.label }}</span><component :is="k.icon" :size="15" /></div>
            <strong class="num">{{ k.value }}<small>{{ k.unit }}</small></strong>
            <em>{{ k.hint }}</em>
          </RouterLink>
        </div>

        <div class="todo-sec">
          <div class="ts-head">
            <h4>优先办理 · 核查任务 <span class="num">({{ doing.length }})</span></h4>
            <RouterLink to="/home/tasks" class="more">全部 <ArrowUpRight :size="13" /></RouterLink>
          </div>
          <div class="todo-shortcuts"><RouterLink to="/home/tasks?view=今日到期">今日到期 {{ doing.filter(t => t.deadline === today()).length }} 项</RouterLink><RouterLink to="/home/tasks?view=超期">超期核查 {{ system.overdue.length }} 项</RouterLink><RouterLink to="/clues/ledger">线索台账</RouterLink></div>
          <UiEmpty v-if="!todo.length" title="暂无待办" />
          <ul v-else class="todo-list">
            <li v-for="t in todo" :key="t.id">
              <RouterLink :to="`/home/tasks?id=${t.id}`">
                <RiskBadge :level="t.level" />
                <div class="tl-body" :title="t.title">
                  <strong>{{ t.title }}</strong>
                  <small>{{ moduleOf(t.module)?.short }} · {{ t.assignee }}</small>
                </div>
                <UiTag :tone="t.deadline < today() ? 'red' : 'gray'" size="sm">{{ taskTimeState(t, today()) }}</UiTag>
              </RouterLink>
            </li>
          </ul>
        </div>
      </aside>
      <section class="sand-card" :class="{ expanded: mapExpanded }">
        <header class="sc-head">
          <div class="sc-title">
            <span class="sc-dot" aria-hidden="true" />
            <strong>夏津县 10镇2乡2街道+1经开区 · 立体沙盘</strong>
            <span class="sc-scope">{{ activeTown ? townName(activeTown) : '全县' }}</span>
          </div>
          <button type="button" class="sc-more" :aria-expanded="mapExpanded" @click="mapExpanded = !mapExpanded">{{ mapExpanded ? '收起地图' : '展开地图' }}</button>
          <div v-if="mapExpanded" class="sc-tabs" role="group" aria-label="地图专题">
            <button v-for="t in mapTopics" :key="t.key" type="button" :class="{ on: topicKey === t.key }" @click="topicKey = t.key">{{ t.label }}</button>
          </div>
          <RouterLink :to="activeTown ? `/supervision/riskmap?town=${townName(activeTown)}` : '/supervision/riskmap'" class="sc-more">
            {{ activeTown ? `${townName(activeTown)}详情` : '一张图' }} <ArrowUpRight :size="13" />
          </RouterLink>
        </header>
        <div v-if="mapExpanded" class="sc-body">
          <TownHeatMap
            :data="topicHeat"
            :items="topicItems"
            :selected="activeTown"
            :town-meta="townMeta"
            compact
            compact-hud
            :show-weather="false"
            default-heat
            :min-height="360"
            @select="pickTownOnMap"
          />
          <TownStrip
            :data="topicHeat"
            :selected="activeTown"
            :total-override="topicItems.length"
            compact
            @select="id => activeTown = id"
          />
        </div>
      </section>
    </div>

    <!-- 线索全生命周期 7 阶段 -->
    <UiCard class="life" title="线索全生命周期" subtitle="从信访受理到以案促改，各环节数据实时汇总，点击进入对应功能">
      <ol class="stages">
        <li v-for="(st, i) in lifecycle" :key="st.label">
          <RouterLink :to="st.to">
            <span class="si"><component :is="st.icon" :size="18" /></span>
            <small class="sn num">{{ String(i + 1).padStart(2, '0') }}</small>
            <strong>{{ st.label }}</strong>
            <b class="num">{{ st.value }}<em>{{ st.unit }}</em></b>
            <span class="sd">{{ st.note }}</span>
          </RouterLink>
        </li>
      </ol>
    </UiCard>

    <!-- 趋势 + 领域分布 -->
    <div class="row-charts">
      <UiCard title="线索与任务趋势" subtitle="近 8 周，含已办结归档，按业务日期统计">
        <LineChart :labels="weeks.map(w => w.slice(5))" :series="trend" :height="196" unit=" 条" />
      </UiCard>
      <UiCard class="dist" title="风险领域分布" subtitle="点击领域直达穿透分析">
        <DonutChart :items="risk.byDomain" center-label="疑点总数" :size="144" @select="router.push('/supervision/riskmap?dim=domain')" />
      </UiCard>
    </div>

    <!-- 高价值线索 + 最新操作动态 -->
    <div class="row-lists">
      <UiCard class="b-clue" :icon="Star" title="高价值线索" flush>
        <template #extra><RouterLink to="/clues/grading" class="more">初筛分级 <ArrowUpRight :size="13" /></RouterLink></template>
        <ul class="list"><li v-for="c in highValue" :key="c.id"><RouterLink :to="`/clues/ledger?id=${c.id}`"><span class="num cid">{{ c.id.slice(-4) }}</span><div><strong>{{ c.parsed.fields.accused.value }} · {{ c.parsed.fields.issue.value }}</strong><small>{{ c.townName }}{{ c.village }} · {{ c.channel }}</small></div><UiTag :tone="c.dl.state === '已超期' ? 'red' : 'gray'" size="sm">{{ c.dl.state }}</UiTag></RouterLink></li></ul>
      </UiCard>
      <UiCard class="b-log" :icon="Activity" title="最新动态与审计留痕" flush>
        <template #extra><RouterLink v-if="system.can('audit')" to="/system/audit" class="more">审计日志 <ArrowUpRight :size="13" /></RouterLink></template>
        <ul class="log"><li v-for="a in recentAudit" :key="a.id"><i /><div><strong>{{ a.user }} {{ a.action }} · {{ showCode(a.target) }}</strong><small>{{ a.detail }}</small></div><time class="num">{{ a.time.slice(5) }}</time></li></ul>
      </UiCard>
    </div>
  </div>
</template>

<style scoped>
.entering>*:not(.enter-veil){animation:enter .7s var(--ease) both}
.entering>*:nth-child(2){animation-delay:.14s}
.entering>*:nth-child(3){animation-delay:.24s}
.entering>*:nth-child(4){animation-delay:.34s}
.entering>*:nth-child(5){animation-delay:.44s}
.enter-veil{position:fixed;inset:0;z-index:500;display:grid;place-items:center;background:var(--brand-grad);pointer-events:none;animation:veil .7s .05s var(--ease) forwards}
.enter-veil svg{animation:veilmark .5s var(--ease) forwards}
@keyframes enter{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}
@keyframes veil{to{opacity:0;visibility:hidden}}
@keyframes veilmark{to{opacity:0;transform:scale(1.15)}}
@media(prefers-reduced-motion:reduce){.entering>*,.enter-veil{animation:none}.enter-veil{display:none}}

/* 监督业务简报通栏（深墨金韵，对标长河门户首屏） */
.brief-banner{position:relative;overflow:hidden;border-radius:var(--r-lg);background:var(--cta-bg);color:var(--cta-ink);border:1px solid var(--cta-border);box-shadow:0 12px 30px rgba(28,16,16,.18)}
.brief-banner::before{content:"";position:absolute;left:0;right:0;top:0;height:2px;background:linear-gradient(90deg,var(--red) 0%,#E8C484 48%,transparent 92%)}
.brief-banner::after{content:"";position:absolute;width:440px;height:440px;right:-140px;top:-220px;border-radius:50%;border:1px solid rgba(242,207,141,.10);box-shadow:0 0 0 56px rgba(242,207,141,.025);pointer-events:none}
.bb-main{position:relative;z-index:1;display:flex;align-items:center;justify-content:space-between;gap:20px 28px;flex-wrap:wrap;padding:20px 24px 18px}
.bb-copy{flex:1 1 540px;min-width:0}
.bb-meta{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:6px}
.bb-pill{display:inline-flex;align-items:center;padding:2px 9px;border-radius:4px;background:rgba(242,207,141,.16);border:1px solid rgba(242,207,141,.35);color:#F7D998;font-size:11.5px;font-weight:600;letter-spacing:.04em}
.bb-date{font-size:12.5px;color:var(--cta-muted)}
.bb-copy h2{font-size:22px;font-weight:700;letter-spacing:.04em;line-height:1.3;color:#fff}
.bb-line{margin-top:6px;font-size:14px;line-height:1.7;color:rgba(255,250,244,.90)}
.bb-line b{font-size:17px;margin:0 2px}
.bb-line .gold{color:#F7D998}
.bb-line .hot{color:#FCA5A5}
.bb-quick{display:flex;flex-wrap:wrap;gap:8px;margin-top:13px}
.qa{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 12px;border-radius:7px;font-size:13px;font-weight:500;color:#FAF6F0;background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.16);transition:background var(--dur),border-color var(--dur)}
.qa:hover{background:rgba(255,255,255,.17);border-color:rgba(242,207,141,.42)}

.bb-cta{display:flex;flex-direction:column;align-items:flex-end;gap:7px;flex:none}
.bb-cta-row{display:flex;align-items:center;gap:8px}
.demo2-cta{display:inline-flex;align-items:center;gap:6px;height:46px;padding:0 16px;border-radius:10px;background:linear-gradient(135deg,#163C3D,#1E4D4E);color:#F0D395;font-size:14px;font-weight:700;border:1px solid rgba(223,192,125,.65);box-shadow:0 8px 22px rgba(16,44,45,.28);transition:transform var(--dur),filter var(--dur);text-decoration:none}
.demo2-cta:hover{transform:translateY(-1px);filter:brightness(1.08)}
.cockpit-btn{display:inline-flex;align-items:center;gap:9px;height:46px;padding:0 22px;border-radius:10px;background:var(--brand-grad);color:#fff;font-size:15px;font-weight:700;letter-spacing:.04em;border:1px solid rgba(242,207,141,.48);box-shadow:0 8px 22px rgba(184,28,40,.36);transition:transform var(--dur),filter var(--dur)}
.cockpit-btn:hover{transform:translateY(-1px);filter:brightness(1.08)}
.bb-cta small{font-size:11.5px;color:var(--cta-muted)}

.ai-strip{position:relative;z-index:1;display:flex;align-items:center;flex-wrap:wrap;gap:8px 16px;padding:9px 24px;font-size:12.5px;background:rgba(0,0,0,.22);border-top:1px solid rgba(255,255,255,.10);color:rgba(255,250,244,.88)}
.ai-strip>i{width:1px;height:12px;background:rgba(255,255,255,.22)}
.ai-strip b{font-size:15px;color:#F7D998;margin-left:2px}
.ai-tag{display:inline-flex;align-items:center;gap:6px;font-weight:600;color:#F7D998}
.save{margin-left:auto}
.save small{font-size:11px;opacity:.85;margin-left:2px}

/* Hero 双栏：左立体沙盘 + 右核心实数与急办 */
.hero-split{display:flex;flex-direction:column;gap:16px}
.sand-card{background:var(--card-bg,var(--surface));border:1px solid var(--card-border,var(--line));border-radius:var(--r-md);box-shadow:var(--card-edge,none),var(--shadow-1);overflow:hidden;display:flex;flex-direction:column;min-width:0}
.sc-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 12px;padding:11px 16px;background:var(--surface-2);color:var(--text);border-bottom:1px solid var(--line);transition:background 180ms,color 180ms}
.sand-card.expanded .sc-head{background:var(--cta-bg);color:#FFF8EB;border-bottom-color:rgba(242,207,141,.22)}
.sc-title{display:flex;align-items:center;gap:8px;min-width:0}
.sc-dot{width:8px;height:8px;border-radius:50%;background:var(--red);box-shadow:0 0 0 3px var(--red-25);flex:none}
.sand-card.expanded .sc-dot{background:#F7D998;box-shadow:0 0 0 3px rgba(247,217,152,.22)}
.sc-title strong{font-size:14.5px;font-weight:700;letter-spacing:.03em;white-space:normal}
.sc-scope{font-size:11px;padding:1px 7px;border-radius:999px;background:var(--red-25);color:var(--red);border:1px solid var(--red-line)}
.sand-card.expanded .sc-scope{background:rgba(247,217,152,.18);color:#F7D998;border-color:rgba(247,217,152,.35)}
.sc-tabs{display:inline-flex;gap:3px;padding:2px;border-radius:7px;background:rgba(255,255,255,.08)}
.sc-tabs button{height:24px;padding:0 10px;border-radius:5px;font-size:12px;color:rgba(255,255,255,.78);transition:all 160ms}
.sc-tabs button:hover{color:#fff}
.sc-tabs button.on{background:var(--red);color:#fff;font-weight:600}
.sc-more{display:inline-flex;align-items:center;gap:3px;font-size:12.5px;color:var(--red);font-weight:600;white-space:nowrap}
.sand-card.expanded .sc-more{color:#F7D998}
.sc-more:hover{text-decoration:underline}
.sc-body{padding:12px;display:flex;flex-direction:column;gap:10px;flex:1}

.core-panel{background:var(--card-bg,var(--surface));border:1px solid var(--card-border,var(--line));border-radius:var(--r-md);box-shadow:var(--card-edge,none),var(--shadow-1);padding:16px 18px;display:flex;flex-direction:column;gap:14px;min-width:0}
.cp-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.cp-title{display:flex;align-items:center;gap:9px}
.cp-dot{width:7px;height:7px;border-radius:50%;background:var(--accent-dot);box-shadow:0 0 0 4px var(--accent-dot-soft)}
.cp-title h3{font-size:15px;font-weight:700}

.kpi-2x2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.k-tile{--tk:var(--red);position:relative;overflow:hidden;padding:12px 14px;border-radius:var(--r-sm);background:var(--surface-2);border:1px solid var(--line);display:flex;flex-direction:column;gap:2px;transition:transform 180ms,border-color 180ms,background 180ms}
.k-tile::before{content:"";position:absolute;left:0;right:0;top:0;height:2.5px;background:var(--tk)}
.k-tile:hover{transform:translateY(-2px);border-color:var(--red-line);background:var(--surface)}
.k-tile.t-red{--tk:var(--risk-high)}.k-tile.t-orange{--tk:var(--risk-mid)}.k-tile.t-green{--tk:var(--ok)}.k-tile.t-gold{--tk:var(--gold)}
.kt-top{display:flex;align-items:center;justify-content:space-between;font-size:12px;color:var(--text-3);font-weight:500}
.kt-top svg{color:var(--tk)}
.k-tile strong{font-size:28px;line-height:1.15;font-weight:800;color:var(--text);margin-top:2px}
.k-tile strong small{font-size:12px;font-weight:500;color:var(--text-3);margin-left:3px;font-family:var(--font)}
.k-tile em{font-style:normal;font-size:11.5px;color:var(--text-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

.todo-sec{display:flex;flex-direction:column;gap:8px;flex:1;padding-top:10px;border-top:1px solid var(--line)}
.ts-head{display:flex;align-items:center;justify-content:space-between}
.ts-head h4{font-size:13.5px;font-weight:700;color:var(--text)}
.ts-head h4 span{color:var(--text-3);font-weight:500}
.todo-list{display:flex;flex-direction:column;gap:6px}
.todo-list a{display:flex;align-items:center;gap:9px;padding:9px 10px;border-radius:var(--r-sm);background:var(--surface-2);border:1px solid var(--line);transition:border-color var(--dur),background var(--dur)}
.todo-list a:hover{border-color:var(--red-line);background:var(--red-25)}
.tl-body{flex:1;min-width:0}
.tl-body strong{display:block;font-size:13.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tl-body small{font-size:11.5px;color:var(--text-3)}

/* 线索全生命周期 */
.stages{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(7,minmax(0,1fr));position:relative}
.stages::before{content:"";position:absolute;left:7%;right:7%;top:21px;height:2px;background:linear-gradient(90deg,var(--red-line),var(--gold-line))}
.stages a{position:relative;display:flex;flex-direction:column;align-items:center;text-align:center;gap:2px;padding:2px 4px 6px;border-radius:10px;transition:background var(--dur)}
.stages a:hover{background:var(--red-25)}
.si{width:42px;height:42px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:var(--surface);color:var(--red);box-shadow:0 0 0 2px var(--red-line),var(--shadow-1);margin-bottom:6px;transition:background var(--dur),color var(--dur)}
.stages a:hover .si{background:var(--red);color:var(--on-brand)}
.sn{font-size:11px;color:var(--text-4)}
.stages strong{font-size:14px;font-weight:600}
.stages b{font-size:22px;line-height:1.2;color:var(--red);font-weight:700}
.stages em{font-style:normal;font-size:12px;color:var(--text-3);margin-left:2px;font-family:var(--font)}
.sd{font-size:12px;color:var(--text-3)}

.row-charts{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(320px,1fr);gap:16px}
.dist :deep(.ui-card-body){display:flex;align-items:center}
.dist :deep(.ui-card-body)>*{flex:1}
.row-lists{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}

.more{display:inline-flex;align-items:center;gap:2px;font-size:12.5px;color:var(--red);font-weight:500}
.list{padding:6px 8px}
.list a{display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:8px}
.list a:hover{background:var(--red-25)}
.list div{flex:1;min-width:0}
.list strong{display:block;font-size:14px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.list small{font-size:12px;color:var(--text-3)}
.cid{width:38px;height:28px;border-radius:7px;background:var(--red-50);color:var(--red);font-size:13px;font-weight:700;display:flex;align-items:center;justify-content:center;flex:none}
.log{padding:8px 18px 12px}
.log li{display:flex;gap:10px;padding:7px 0;position:relative}
.log li:not(:last-child)::before{content:"";position:absolute;left:4px;top:20px;bottom:-6px;width:1px;background:var(--line)}
.log i{width:9px;height:9px;border-radius:50%;margin-top:6px;background:var(--surface);box-shadow:inset 0 0 0 2px var(--red);flex:none}
.log div{flex:1;min-width:0}
.log strong{display:block;font-size:13px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.log small{display:block;font-size:12px;color:var(--text-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.log time{font-size:12px;color:var(--text-4)}

@media(max-width:1300px){
  .hero-split,.row-charts,.row-lists{grid-template-columns:1fr}
  .stages{grid-template-columns:repeat(4,minmax(0,1fr));gap:12px 6px}
  .stages::before{display:none}
}
.core-panel .kpi-2x2{grid-template-columns:repeat(4,minmax(0,1fr))}.todo-list a{min-height:64px}.k-tile em,.tl-body small,.bb-pill,.bb-cta small{font-size:12px}
@media(max-width:760px){.core-panel .kpi-2x2,.todo-list{grid-template-columns:1fr 1fr}.todo-list{display:flex}.bb-main{padding:16px}.sc-title strong{font-size:13px}}
.todo-shortcuts{display:flex;gap:8px;flex-wrap:wrap}.todo-shortcuts a{padding:5px 10px;border:1px solid var(--line);border-radius:6px;font-size:13px;color:var(--red)}.todo-shortcuts a:hover{background:var(--red-25)}
</style>
