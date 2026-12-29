<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowLeft, ChevronRight, MapPin, Search } from 'lucide-vue-next'
import { towns, townName } from '@/mock/geo'
import type { RiskItem } from '@/stores/risk'
import { filterTownIssues, issuesForTown } from './map-issues'

const props = defineProps<{ items: RiskItem[]; selected?: string; focusedId?: string; village?: string; deptOnly?: boolean; backLabel?: string; allowOverviewBack?: boolean }>()
const emit = defineEmits<{ select: [id: string]; focus: [id: string]; 'update:village': [village: string]; back: [] }>()
const query = ref(''), domain = ref(''), stage = ref('')
watch([() => props.selected, () => props.deptOnly], () => { query.value = ''; domain.value = ''; stage.value = '' })
const deptItems = computed(() => props.items.filter(i => !i.town))
const townItems = computed(() => props.deptOnly ? deptItems.value : issuesForTown(props.items, props.selected))
const villages = computed(() => props.deptOnly ? [] : [...new Set([...(towns.find(t => t.id === props.selected)?.villages || []), ...townItems.value.map(i => i.village || i.siteName || '镇区事项')])])
const domains = computed(() => [...new Set(townItems.value.map(i => i.domain))])
const stages = computed(() => [...new Set(townItems.value.map(i => i.processStage || '待研判'))])
const rows = computed(() => {
  if (props.deptOnly) {
    const q = query.value.trim().toLowerCase()
    return deptItems.value.filter(i =>
      (!q || `${i.id} ${i.title} ${i.dept || ''}`.toLowerCase().includes(q)) &&
      (!domain.value || i.domain === domain.value) &&
      (!stage.value || (i.processStage || '待研判') === stage.value),
    )
  }
  return filterTownIssues(props.items, props.selected || '', { query: query.value, village: props.village, domain: domain.value, stage: stage.value })
})
const townRows = computed(() => towns.map(t => {
  const list = props.items.filter(i => i.town === t.id)
  return { ...t, tone: list.length >= 5 ? 'high' : list.length >= 3 ? 'mid' : list.length > 0 ? 'low' : 'none', count: list.length, pending: list.filter(i => i.processStage === '待研判').length }
}).sort((a, b) => b.count - a.count))
function reset() { query.value = ''; domain.value = ''; stage.value = ''; emit('update:village', '') }
function handleBack() {
  if (props.deptOnly || props.allowOverviewBack) emit('back')
  if (props.selected) emit('select', '')
}
</script>

<template>
  <section class="issue-panel" :aria-label="deptOnly ? '县直部门问题清单' : selected ? `${townName(selected)}问题清单` : '镇街总览'">
    <header class="ip-head">
      <button v-if="selected || deptOnly || allowOverviewBack" class="ip-back" :aria-label="backLabel || '返回镇街总览'" :title="backLabel || '返回镇街总览'" @click="handleBack"><ArrowLeft :size="16" /></button>
      <div>
        <h3>{{ deptOnly ? '县直部门疑点' : selected ? townName(selected) : '镇街总览' }}</h3>
        <p>{{ deptOnly ? `县直单位 ${deptItems.length} 条疑点 · 与全县同口径闭环` : selected ? `本镇 ${townItems.length} 条疑点 · 点击查看依据与办理` : '先选择镇街，再查看具体问题' }}</p>
      </div>
    </header>
    <template v-if="!selected && !deptOnly">
      <p class="ip-note">地图区域、镇名和下方列表均可进入。数量为演示疑点，不代表已认定问题。</p>
      <div class="town-cards scroll-thin">
        <button v-for="t in townRows" :key="t.id" class="town-card" :data-risk="t.tone" :aria-label="`进入${t.name}，${t.count}条疑点`" @click="emit('select', t.id)">
          <MapPin :size="16" /><span><strong>{{ t.name }}</strong><small>{{ t.kind }} · 待研判 {{ t.pending }} 条</small></span><b>{{ t.count }}<small>条</small></b><ChevronRight :size="14" />
        </button>
      </div>
      <p class="ip-note" v-if="items.some(i => !i.town)">县直单位事项共 {{ deptItems.length }} 条，可点击顶栏指标或进入“风险一张图”部门视图查看。</p>
    </template>
    <template v-else>
      <p class="ip-note" role="status">{{ deptOnly ? '县直机关及下属单位监督疑点明细，点击可原地开展批示、核查交办或智能研判。' : '真实地名 · 业务事项为模拟演示。地图定位到真实村庄或村级公共服务点。' }}</p>
      <div class="ip-filters" :class="{ 'two-col': deptOnly }">
        <label class="ip-search"><Search :size="15" /><input v-model="query" type="search" :aria-label="deptOnly ? '搜索县直问题' : '搜索本镇问题'" :placeholder="deptOnly ? '搜索问题、编号或责任单位' : '搜索问题、编号或村社'" /></label>
        <label v-if="!deptOnly">村社<select :value="village || ''" aria-label="筛选村社" @change="emit('update:village', ($event.target as HTMLSelectElement).value)"><option value="">全部村社</option><option v-for="v in villages" :key="v">{{ v }}</option></select></label>
        <label>领域<select v-model="domain" aria-label="筛选问题领域"><option value="">全部领域</option><option v-for="d in domains" :key="d">{{ d }}</option></select></label>
        <label>办理状态<select v-model="stage" aria-label="筛选办理状态"><option value="">全部状态</option><option v-for="s in stages" :key="s">{{ s }}</option></select></label>
      </div>
      <div class="ip-result"><span role="status">显示 {{ rows.length }} / {{ townItems.length }} 条</span><button @click="reset">重置筛选</button></div>
      <div v-if="!rows.length" class="ip-empty">暂无匹配问题，可调整筛选或返回其他镇街。</div>
      <ol v-else class="issue-cards scroll-thin">
        <li v-for="(i, n) in rows" :key="i.id"><button :class="{ selected: focusedId === i.id }" :aria-label="`查看问题：${i.title}`" @click="emit('focus', i.id)">
          <span class="ic-top"><span class="ic-level" :class="i.level">{{ i.level === 'high' ? '红色预警' : i.level === 'mid' ? '橙色预警' : '黄色关注' }}</span><span>{{ i.processStage || '待研判' }}</span></span>
          <strong>{{ n + 1 }}. {{ i.title }}</strong><small>{{ deptOnly ? i.dept : i.village }} · {{ i.domain }}</small><small class="ic-location"><MapPin :size="12" />{{ deptOnly ? '县直单位事项 · 点击展开处置抽屉' : !i.lngLat ? '村庄位置待核验 · 可查看业务详情' : i.locationTarget?.kind === 'building' ? '点击直达示意楼栋' : `点击直达${i.village || '事件位置'}` }}</small><span class="ic-bottom"><span>{{ i.amount ? `${i.amount.toLocaleString()} 元` : '金额待核实' }}</span><span>查看依据与办理 ›</span></span>
        </button></li>
      </ol>
    </template>
  </section>
</template>

<style scoped>
.ic-location{display:flex;align-items:center;gap:4px;color:var(--red)!important}
.issue-panel{height:100%;min-height:0;display:flex;flex-direction:column;background:var(--surface,#fffdf9);color:var(--text,#261e1d);border:1px solid var(--red-line,#ead4d1);border-radius:12px;overflow:hidden;box-shadow:var(--shadow-1)}
.ip-head{display:flex;gap:8px;align-items:center;padding:14px;border-bottom:1px solid var(--line);background:var(--red-25,#fff7f5);flex:none}.ip-head h3{font-size:17px;color:var(--red,#b81c28)}.ip-head p{font-size:12px;color:var(--text-2);margin-top:3px}.ip-back{width:32px;height:32px;display:grid;place-items:center;border:1px solid var(--red-line);border-radius:7px;color:var(--red);flex:none}
.ip-note{font-size:12px;color:var(--text-2);padding:8px 12px;flex:none}.town-cards{overflow-y:auto;min-height:0;padding:0 9px 18px;display:flex;flex-direction:column;gap:5px;-webkit-mask-image:linear-gradient(180deg,#000 calc(100% - 22px),transparent 100%);mask-image:linear-gradient(180deg,#000 calc(100% - 22px),transparent 100%)}.town-card{display:flex;align-items:center;gap:8px;padding:7px 9px;border:1px solid var(--line);border-radius:8px;text-align:left;min-height:48px;flex:none}.town-card{--town-risk:var(--risk-high,#c91519)}.town-card[data-risk="none"]{--town-risk:var(--ok,#237853)}.town-card[data-risk="low"]{--town-risk:#A77B18}.town-card[data-risk="mid"]{--town-risk:var(--risk-mid,#DF792B)}.town-card>svg{color:var(--town-risk)}.town-card>span{flex:1;min-width:0}.town-card strong{font-size:14px;display:block}.town-card small{font-size:12px;color:var(--text-3)}.town-card>span small{display:block}.town-card b{font-size:20px;color:var(--town-risk);white-space:nowrap}.town-card b small{margin-left:3px;font-weight:400}.town-card:hover,.issue-cards button:hover,.issue-cards button.selected{background:var(--red-25);border-color:var(--red-line)}
.ip-filters{padding:8px 10px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;flex:none}.ip-filters.two-col{grid-template-columns:repeat(2,minmax(0,1fr))}.ip-filters label{display:flex;flex-direction:column;gap:3px;min-width:0;font-size:11px;color:var(--text-2)}.ip-filters .ip-search{grid-column:1/-1;flex-direction:row;align-items:center;border:1px solid var(--line-2);border-radius:7px;padding:0 8px}.ip-search input{width:100%;min-width:0;border:0;background:transparent;padding:7px 0;outline:none;font-size:12.5px;color:var(--text)}.ip-search:focus-within{outline:2px solid var(--red)}.ip-filters select{width:100%;min-width:0;background:var(--surface);color:var(--text);border:1px solid var(--line-2);border-radius:6px;padding:5px 4px;font-size:11.5px}.ip-result{display:flex;justify-content:space-between;padding:2px 12px 7px;font-size:12px;color:var(--text-2)}.ip-result button{color:var(--red)}.ip-empty{padding:22px 14px;font-size:13px;color:var(--text-2)}.issue-cards{overflow-y:auto;min-height:0;padding:0 9px 20px;display:flex;flex-direction:column;gap:7px;-webkit-mask-image:linear-gradient(180deg,#000 calc(100% - 22px),transparent 100%);mask-image:linear-gradient(180deg,#000 calc(100% - 22px),transparent 100%)}.issue-cards button{display:flex;flex-direction:column;gap:6px;width:100%;border:1px solid var(--line);border-radius:8px;padding:10px;text-align:left;background:var(--surface-2);color:var(--text)}.issue-cards strong{font-size:13.5px;line-height:1.5}.issue-cards small{font-size:12px;color:var(--text-2)}.ic-top,.ic-bottom{display:flex;justify-content:space-between;gap:6px;font-size:12px}.ic-top{color:var(--text-2)}.ic-level{color:var(--red);font-weight:600}.ic-level.mid{color:var(--risk-mid)}.ic-level.low{color:#8b681d}.ic-bottom{color:var(--red)}
.town-cards,.issue-cards{scrollbar-width:thin;scrollbar-color:var(--line-2,var(--line)) transparent}.town-cards::-webkit-scrollbar,.issue-cards::-webkit-scrollbar{width:5px}.town-cards::-webkit-scrollbar-thumb,.issue-cards::-webkit-scrollbar-thumb{background:var(--line-2,var(--line));border-radius:6px}
</style>
