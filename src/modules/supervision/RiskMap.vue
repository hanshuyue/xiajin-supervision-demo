<script setup lang="ts">
import { computed, onActivated, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Map, FileBarChart, Download, Printer, History, ArrowUpRight, MonitorPlay, Siren, ShieldAlert, Building2, Coins, Crosshair } from 'lucide-vue-next'
import { UiCard, UiStat, UiTabs, UiTag, RiskBadge, UiButton, UiModal, UiEmpty, AiNotice, UiSelect } from '@/design/ui'
import TownHeatMap, { type TownMetaInfo } from '@/charts/TownHeatMap.vue'
import TownStrip from '@/charts/TownStrip.vue'
import DonutChart from '@/charts/DonutChart.vue'
import BarList from '@/charts/BarList.vue'
import { useRiskStore, domainColors } from '@/stores/risk'
import { useSupervisionStore } from '@/stores/supervision'
import { useCluesStore } from '@/stores/clues'
import { useSystemStore } from '@/stores/system'
import { useQueryTab } from '@/app/useQueryTab'
import { towns, townName } from '@/mock/geo'
import { aggregateByTown } from '@/engines/supervision'
import { buildReport, renderReportHtml } from '@/engines/report'
import { downloadText, printHtml, reportDocument } from '@/app/download'
import { toast } from '@/app/toast'

const risk = useRiskStore(), sup = useSupervisionStore(), clues = useCluesStore(), system = useSystemStore()
const dim = useQueryTab('dim', 'town')
const domains = ref<string[]>([])
const route = useRoute(), router = useRouter()
const town = ref('dongli')
const focusedRiskId = ref('')

const syncTown = () => {
  const selected = towns.find(t => t.name === route.query.town || t.id === route.query.town)
  if (selected) { town.value = selected.id; dim.value = 'town' }
  if (typeof route.query.focus === 'string' && route.query.focus) {
    focusedRiskId.value = route.query.focus
    const hit = risk.active.find(i => i.id === route.query.focus)
    if (hit?.town) town.value = hit.town
    dim.value = 'town'
  }
}
watch(() => [route.query.town, route.query.focus], () => { if (route.path === '/supervision/riskmap') syncTown() }, { immediate: true })
onActivated(syncTown)

const scoped = computed(() => risk.active.filter(i => !domains.value.length || domains.value.includes(i.domain)))
const heat = computed(() => aggregateByTown(scoped.value))
const townObj = computed(() => towns.find(t => t.id === town.value))
const townItems = computed(() => scoped.value.filter(i => i.town === town.value).sort((a, b) => ({ high: 0, mid: 1, low: 2 }[a.level] - { high: 0, mid: 1, low: 2 }[b.level])))
const ranking = computed(() => towns.map(t => ({ label: t.name, value: heat.value[t.id]?.count || 0, color: heat.value[t.id]?.level === 'high' ? 'var(--risk-high)' : heat.value[t.id]?.level === 'mid' ? '#E07B2A' : '#E5B53A' })).filter(x => x.value).sort((a, b) => b.value - a.value))
const domainLevels = computed(() => Object.keys(domainColors).map(d => ({ d, items: scoped.value.filter(i => i.domain === d) })).filter(x => x.items.length))
const depts = computed(() => { const m: Record<string, typeof scoped.value> = {}; scoped.value.forEach(i => { (m[i.dept] = m[i.dept] || []).push(i) }); return Object.entries(m).map(([dept, items]) => ({ dept, items, high: items.filter(i => i.level === 'high').length })).sort((a, b) => b.high - a.high || b.items.length - a.items.length) })

const highTownCount = computed(() => Object.values(heat.value).filter(x => x.level === 'high').length)
const highItemCount = computed(() => scoped.value.filter(i => i.level === 'high').length)
const totalAmount = computed(() => scoped.value.reduce((s, i) => s + (i.amount || 0), 0))
const townMeta = computed<Record<string, TownMetaInfo>>(() => {
  const out: Record<string, TownMetaInfo> = {}
  for (const t of towns) {
    const list = scoped.value.filter(i => i.town === t.id)
    const countMap: Record<string, number> = {}
    list.forEach(x => { countMap[x.domain] = (countMap[x.domain] || 0) + 1 })
    const topDomain = Object.entries(countMap).sort((a, b) => b[1] - a[1])[0]?.[0]
    const overdue = clues.list.filter(c => c.town === t.id && !c.state.done && !c.state.invalid && c.dl.state === '已超期').length
    out[t.id] = { topDomain, overdue, pending: list.filter(x => x.status === 'open').length }
  }
  return out
})

function toggle(d: string) { domains.value = domains.value.includes(d) ? domains.value.filter(x => x !== d) : [...domains.value, d] }
function pickTown(id: string) {
  if (!id) { focusedRiskId.value = ''; return }
  if (town.value !== id) focusedRiskId.value = ''
  town.value = id
  system.log('supervision', '查看', townName(id), '查看乡镇风险详情')
}

const reportOpen = ref(false), scope = ref<'领域' | '乡镇'>('领域'), focus = ref(''), month = ref('2026-10')
const report = computed(() => buildReport(risk.active.map(i => ({ domain: i.domain, townName: i.town ? townName(i.town) : '县直部门', level: i.level, title: i.title, status: i.status, amount: i.amount })), { month: month.value, scope: scope.value, focus: focus.value || undefined }))
const focusOptions = computed(() => scope.value === '领域' ? Object.keys(domainColors) : towns.map(t => t.name))
function openReport() { reportOpen.value = true; system.log('supervision', '生成', '监督分析月报', `按${scope.value}生成初稿`) }
function exportHtml() { downloadText(`${report.value.title}.html`, reportDocument(report.value.title, renderReportHtml(report.value)), 'text/html;charset=utf-8'); sup.addReport(report.value.title, scope.value); system.log('supervision', '导出', report.value.title, 'HTML 导出'); toast('月报已导出') }
function print() { printHtml(report.value.title, renderReportHtml(report.value)); sup.addReport(report.value.title, scope.value); system.log('supervision', '导出', report.value.title, '打印 / 另存为电子文档') }
</script>

<template>
  <div class="page">
    <!-- 顶部四项态势指标（带语义顶色条） -->
    <div class="stats">
      <UiStat label="全县有效疑点线索" :value="scoped.length" unit="条" :icon="Siren" tone="red" :hint="domains.length ? `已按 ${domains.length} 个领域筛选` : '汇总全领域未排除疑点'" />
      <UiStat label="红色高危预警" :value="highItemCount" unit="条" :icon="ShieldAlert" tone="orange" :hint="`橙色预警 ${scoped.filter(i => i.level === 'mid').length} 条`" />
      <UiStat label="重点预警镇街/区" :value="highTownCount" unit="个" :icon="Building2" tone="blue" :hint="`橙色 ${Object.values(heat).filter(x => x.level === 'mid').length} 个 · 10镇2乡2街1经开区`" />
      <UiStat label="疑点涉及金额" :value="(totalAmount / 10000).toFixed(1)" unit="万元" :icon="Coins" tone="gold" hint="仅为待核查台账口径" />
    </div>

    <div class="row toolbar">
      <UiTabs v-model="dim" :items="[{ value: 'town', label: '按镇街/经开区' }, { value: 'domain', label: '按监督领域' }, { value: 'dept', label: '按部门单位' }]" />
      <div class="domains"><button v-for="(c, d) in domainColors" :key="d" :class="{ on: domains.includes(String(d)) }" @click="toggle(String(d))"><i :style="{ background: c }" />{{ d }}</button></div>
      <span class="spacer" />
      <UiButton variant="secondary" :icon="MonitorPlay" @click="router.push('/cockpit')">全屏驾驶舱</UiButton>
      <UiButton variant="primary" :icon="FileBarChart" @click="openReport">生成监督分析月报</UiButton>
    </div>

    <template v-if="dim === 'town'">
      <div class="map-grid">
        <UiCard :icon="Map" title="夏津县域风险立体一张图" subtitle="覆盖 10 镇 2 乡 2 个街道与 1 个省级经济开发区，点击镇街或村社可疑标位直达 1:1 实景穿透">
          <div class="map-stack">
            <TownHeatMap
              :data="heat"
              :items="scoped"
              :selected="town"
              :focused-risk-id="focusedRiskId"
              :town-meta="townMeta"
              :min-height="460"
              @select="pickTown"
              @focus-risk="id => focusedRiskId = id"
            />
            <TownStrip :data="heat" :selected="town" :show-all="false" compact @select="pickTown" />
          </div>
        </UiCard>
        <div class="side">
          <UiCard :title="townName(town)" :subtitle="`全部 ${townItems.length} 条疑点线索（点击条目地图直飞定位） · ${townObj?.villages.join('、') || ''}`">
            <template #extra><RiskBadge v-if="heat[town]?.level" :level="heat[town]!.level!" /></template>
            <UiEmpty v-if="!townItems.length" title="该属地暂无疑点" />
            <ul v-else class="items scroll-thin">
              <li v-for="i in townItems" :key="i.id" :class="{ on: focusedRiskId === i.id }">
                <button type="button" class="it-main" @click="focusedRiskId = i.id">
                  <i :style="{ background: domainColors[i.domain] }" />
                  <div>
                    <strong>{{ i.title }}</strong>
                    <small>{{ i.village || townName(town) }} · {{ i.domain }} · {{ i.processStage || (i.status === 'confirmed' ? '核查中' : '待研判') }}</small>
                  </div>
                  <Crosshair :size="13" class="it-pin" />
                </button>
                <RouterLink :to="i.to" class="it-go" title="进入原卷明细"><ArrowUpRight :size="14" /></RouterLink>
              </li>
            </ul>
          </UiCard>
          <UiCard title="镇街（经开区）风险排行" subtitle="点击任意名称地图立即飞转定位"><BarList :items="ranking.slice(0, 6)" unit="条" @select="l => pickTown(towns.find(t => t.name === l)!.id)" /></UiCard>
        </div>
      </div>
    </template>

    <div v-else-if="dim === 'domain'" class="dom-grid">
      <UiCard title="风险领域分布"><DonutChart :items="risk.byDomain.filter(d => !domains.length || domains.includes(d.label))" center-label="疑点总数" @select="toggle" /></UiCard>
      <UiCard title="各领域分级构成" flush>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>领域</th><th>红色</th><th>橙色</th><th>黄色</th><th style="width:40%">构成</th></tr></thead>
          <tbody><tr v-for="x in domainLevels" :key="x.d"><td><span class="dl"><i :style="{ background: domainColors[x.d] }" />{{ x.d }}</span></td><td class="num">{{ x.items.filter(i => i.level === 'high').length }}</td><td class="num">{{ x.items.filter(i => i.level === 'mid').length }}</td><td class="num">{{ x.items.filter(i => i.level === 'low').length }}</td>
            <td><div class="stack"><i class="h" :style="{ flex: x.items.filter(i => i.level === 'high').length }" /><i class="m" :style="{ flex: x.items.filter(i => i.level === 'mid').length }" /><i class="l" :style="{ flex: x.items.filter(i => i.level === 'low').length }" /></div></td></tr></tbody></table></div>
      </UiCard>
    </div>

    <UiCard v-else title="按部门 / 单位" subtitle="县直部门与村级组织的疑点分布" flush>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>部门 / 单位</th><th>疑点数</th><th>红色预警</th><th>涉及领域</th><th>典型疑点</th></tr></thead>
        <tbody><tr v-for="d in depts" :key="d.dept"><td><strong>{{ d.dept }}</strong></td><td class="num">{{ d.items.length }}</td><td><UiTag v-if="d.high" tone="red">{{ d.high }}</UiTag><span v-else class="muted">0</span></td><td><div class="chips"><UiTag v-for="x in [...new Set(d.items.map(i => i.domain))]" :key="x" size="sm" tone="gold">{{ x }}</UiTag></div></td><td><RouterLink :to="d.items[0]!.to" class="link">{{ d.items[0]!.title }}</RouterLink></td></tr></tbody></table></div>
    </UiCard>

    <UiCard :icon="History" title="月报记录" flush>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>编号</th><th>标题</th><th>维度</th><th>生成时间</th></tr></thead><tbody><tr v-for="r in sup.reports" :key="r.id"><td class="num">{{ r.id }}</td><td>{{ r.title }}</td><td>{{ r.scope }}</td><td class="num">{{ r.time }}</td></tr></tbody></table></div>
    </UiCard>
    <AiNotice text="夏津县界及 10 镇 2 乡 2 个街道、1 个省级经济开发区依据夏津县人民政府官网公开行政区划展示；监督疑点、人员与金额均为本地演示样例。" />

    <UiModal v-model="reportOpen" title="监督分析月报（初稿预览）" :width="860">
      <div class="report-opts">
        <div><span class="label">统计月份</span><UiSelect v-model="month" label="统计月份" :options="[{ value: '2026-10', label: '2026年10月' }, { value: '2026-09', label: '2026年9月' }]" /></div>
        <div><span class="label">汇总维度</span><UiSelect :model-value="scope" label="汇总维度" :options="[{ value: '领域', label: '按领域' }, { value: '乡镇', label: '按乡镇' }]" @update:model-value="v => { scope = v as '领域' | '乡镇'; focus = '' }" /></div>
        <div><span class="label">导出范围</span><UiSelect v-model="focus" label="导出范围" :options="[{ value: '', label: '全部' }, ...focusOptions]" /></div>
      </div>
      <div class="doc-desk compact"><article class="doc-page report" v-html="renderReportHtml(report)" /></div>
      <template #footer><UiButton :icon="Printer" @click="print">打印 / 另存为电子文档</UiButton><UiButton variant="primary" :icon="Download" @click="exportHtml">导出网页版</UiButton></template>
    </UiModal>
  </div>
</template>

<style scoped>
.stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.toolbar{flex-wrap:wrap;gap:6px 8px;align-items:center}
.domains{display:flex;flex-wrap:wrap;gap:4px}
.domains button{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 9px;border-radius:14px;background:var(--surface);border:1px solid var(--line);font-size:12px;transition:border-color var(--dur);white-space:nowrap}
.domains button:hover{border-color:var(--red-line)}
.domains button i{width:7px;height:7px;border-radius:50%}
.domains button.on{border-color:var(--red);background:var(--red-25);color:var(--red);font-weight:600}
.map-grid{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(320px,1fr);gap:16px;align-items:start}
.map-stack{display:flex;flex-direction:column;gap:12px}
.side{display:flex;flex-direction:column;gap:16px}
.items{display:flex;flex-direction:column;gap:3px;max-height:390px;overflow-y:auto;padding-right:2px}
.items li{display:flex;align-items:center;gap:4px;border-radius:8px;border:1px solid transparent;transition:background var(--dur),border-color var(--dur)}
.items li:hover,.items li.on{background:var(--red-25);border-color:var(--red-line)}
.it-main{flex:1;min-width:0;display:flex;align-items:center;gap:9px;padding:7px 8px;text-align:left;cursor:pointer}
.it-pin{color:var(--red);opacity:.72;flex:none}
.it-go{width:28px;height:28px;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;color:var(--text-3);flex:none;margin-right:4px}
.it-go:hover{background:var(--surface);color:var(--red)}
.items i{width:8px;height:8px;border-radius:50%;flex:none}
.items div{flex:1;min-width:0}
.items strong{display:block;font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.items small{font-size:11.5px;color:var(--text-3)}
.dom-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.3fr);gap:16px;align-items:start}
.dl{display:inline-flex;align-items:center;gap:6px}
.dl i{width:9px;height:9px;border-radius:3px}
.stack{display:flex;height:10px;border-radius:5px;overflow:hidden;background:var(--surface-3)}
.stack .h{background:var(--risk-high)}.stack .m{background:#E07B2A}.stack .l{background:#E5B53A}
.chips{display:flex;flex-wrap:wrap;gap:4px}
.link{color:var(--red);font-size:13px}
.report-opts{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:14px}
.doc-desk{max-height:58vh;overflow:auto;align-items:flex-start}
.report :deep(h1){font-family:'STZhongsong','Songti SC',serif;font-size:22px;text-align:center;color:#111;margin:0 0 4px}
.report :deep(p){text-indent:2em}
.report :deep(h2){font-family:'SimHei','Heiti SC',sans-serif;font-size:16px;margin:14px 0 4px}
.report :deep(h3){font-family:'KaiTi','STKaiti',serif;font-size:16px;margin:10px 0 2px}
.report :deep(table){margin:6px 0}
.report :deep(th){background:var(--cream)}
@media(max-width:1280px){.stats{grid-template-columns:repeat(2,1fr)}.map-grid,.dom-grid{grid-template-columns:1fr}}
</style>
