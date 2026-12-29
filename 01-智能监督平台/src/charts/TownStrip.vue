<script setup lang="ts">
import { computed } from 'vue'
import { towns, divisionLabel } from '@/mock/geo'
import type { RiskLevel } from '@/types'

/**
 * 夏津县 10 镇 2 乡 2 个街道 + 1 个省级经济开发区监督态势带。
 * 与高德实景地图、右侧明细联动：点击任意单元地图直接飞转定位，点击「全县总览」飞回全县全景。
 */
const props = withDefaults(defineProps<{
  data: Record<string, { count: number; level: RiskLevel | null }>
  selected?: string
  compact?: boolean
  dark?: boolean
  showAll?: boolean
  totalOverride?: number
}>(), { selected: '', compact: false, dark: false, showAll: true })

const emit = defineEmits<{ select: [townId: string] }>()

const items = computed(() => towns.map(t => {
  const info = props.data[t.id] || { count: 0, level: null }
  const statusText = info.level === 'high'
    ? `红警 ${info.count}`
    : info.level === 'mid'
      ? `橙警 ${info.count}`
      : info.level === 'low'
        ? `关注 ${info.count}`
        : '平稳'
  const kindTag = t.kind === '街道' ? '街' : t.kind === '开发区' ? '区' : t.kind
  return { ...t, ...info, statusText, kindTag }
}))

const totalCount = computed(() => props.totalOverride ?? items.value.reduce((s, i) => s + i.count, 0))
</script>

<template>
  <div class="town-strip" :class="{ compact, dark }" role="region" aria-label="夏津县 10 镇 2 乡 2 街道 1 省级经开区监督态势带">
    <button
      v-if="showAll"
      type="button"
      class="ts-all"
      :class="{ on: !selected }"
      title="返回夏津县全景（10 镇 2 乡 2 个街道 1 个省级经济开发区）"
      @click="emit('select', '')"
    >
      <strong>全县总览</strong>
      <span class="num">10镇2乡2街1区</span>
      <em class="num">共 {{ totalCount }} 条</em>
    </button>
    <div class="ts-grid">
      <button
        v-for="t in items"
        :key="t.id"
        type="button"
        class="ts-cell"
        :class="[t.level ? `lv-${t.level}` : 'lv-none', `k-${t.kind}`, { on: selected === t.id }]"
        :title="`${t.name}（${divisionLabel(t.kind)} · 样例：${t.villages.join('、')}）：${t.count} 条疑点线索 · 点击地图直达`"
        @click="emit('select', selected === t.id && showAll ? '' : t.id)"
      >
        <span class="ts-name"><i class="dot" /><span>{{ t.short }}</span><em class="ts-k">{{ t.kindTag }}</em></span>
        <span class="ts-val num">{{ t.statusText }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.town-strip{display:flex;align-items:stretch;gap:5px;padding:5px;border-radius:var(--r-md);background:var(--map-hud-bg,var(--surface));border:1px solid var(--map-hud-border,var(--line));box-shadow:var(--shadow-1)}
.ts-all{flex:none;width:96px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;padding:4px 5px;border-radius:calc(var(--r-md) - 3px);background:var(--surface-2);color:var(--text-2);border:1px solid var(--line);transition:all var(--dur)}
.ts-all strong{font-size:11.5px;font-weight:700;line-height:1.15}
.ts-all span{font-size:9.5px;opacity:.92;white-space:nowrap}
.ts-all em{font-style:normal;font-size:9.5px;opacity:.85}
.ts-all.on,.ts-all:hover{background:var(--brand-grad);color:var(--on-brand);border-color:transparent;box-shadow:var(--shadow-red)}
.ts-grid{flex:1;min-width:0;display:grid;grid-template-columns:repeat(15,minmax(0,1fr));gap:3px}
.ts-cell{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-height:42px;padding:3px 2px;border-radius:6px;background:var(--surface-2);border:1px solid var(--line);color:var(--text);transition:all 180ms var(--ease);min-width:0}
.ts-cell:hover{transform:translateY(-1px);border-color:var(--red-line);background:var(--surface)}
.ts-cell.on{background:var(--red-50);border-color:var(--red);box-shadow:inset 0 0 0 1px var(--red)}
.ts-name{display:inline-flex;align-items:center;gap:2px;font-size:10px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.ts-k{font-style:normal;font-size:8.5px;padding:0 2px;border-radius:3px;line-height:1.3;background:var(--surface-3);color:var(--text-3);font-weight:700;flex:none}
.k-街道 .ts-k{background:var(--red-50);color:var(--red)}
.k-开发区 .ts-k{background:var(--ok-bg);color:var(--ok)}
.k-乡 .ts-k{background:var(--info-bg);color:var(--info)}
.dot{width:5px;height:5px;border-radius:50%;flex:none;background:var(--ok)}
.ts-val{font-size:9.5px;color:var(--text-3);white-space:nowrap}
.lv-high .dot{background:var(--risk-high);box-shadow:0 0 0 0 rgba(201,21,25,.42);animation:dotBreath 3.2s ease-in-out infinite}
@keyframes dotBreath{0%,100%{box-shadow:0 0 0 0 rgba(201,21,25,.38)}50%{box-shadow:0 0 0 3.5px rgba(201,21,25,0)}}
@media(prefers-reduced-motion:reduce){.lv-high .dot{animation:none}}
.lv-high .ts-val{color:var(--risk-high);font-weight:700}
.lv-high{background:color-mix(in srgb,var(--risk-high) 6%,var(--surface))}
.lv-mid .dot{background:var(--risk-mid)}
.lv-mid .ts-val{color:var(--risk-mid);font-weight:600}
.lv-low .dot{background:var(--risk-low)}
.lv-low .ts-val{color:var(--risk-low)}
.lv-none .dot{background:var(--ok)}
.lv-none .ts-val{color:var(--ok)}

.compact .ts-grid{grid-template-columns:repeat(5,minmax(0,1fr))}
.compact .ts-all{width:88px}

/* 暗夜/深色驾驶舱适配 */
.town-strip.dark{background:rgba(14,18,27,.95);border-color:rgba(232,204,154,.24)}
.town-strip.dark .ts-all{background:rgba(255,255,255,.06);border-color:rgba(255,255,255,.12);color:#E8EEF6}
.town-strip.dark .ts-all.on,.town-strip.dark .ts-all:hover{background:linear-gradient(135deg,#B81C28,#7A0D16);border-color:rgba(242,207,141,.55);color:#fff}
.town-strip.dark .ts-cell{background:rgba(255,255,255,.05);border-color:rgba(255,255,255,.10);color:#E8EEF6}
.town-strip.dark .ts-cell:hover{background:rgba(255,255,255,.11);border-color:rgba(242,207,141,.42)}
.town-strip.dark .ts-cell.on{background:rgba(184,28,40,.34);border-color:#F2CF8D;box-shadow:inset 0 0 0 1px #F2CF8D}
.town-strip.dark .ts-k{background:rgba(255,255,255,.10);color:#CBD5E1}
.town-strip.dark .k-街道 .ts-k{background:rgba(242,207,141,.20);color:#F2CF8D}
.town-strip.dark .k-开发区 .ts-k{background:rgba(52,211,153,.20);color:#6EE7B7}
.town-strip.dark .k-乡 .ts-k{background:rgba(96,165,250,.20);color:#93C5FD}
.town-strip.dark .lv-high{background:rgba(248,113,113,.13);border-color:rgba(248,113,113,.28)}
.town-strip.dark .lv-high .ts-val{color:#FCA5A5}
.town-strip.dark .lv-mid .ts-val{color:#FDBA74}
.town-strip.dark .lv-low .ts-val{color:#FDE047}
.town-strip.dark .lv-none .ts-val{color:#6EE7B7}

@media(max-width:1580px){
  .ts-all{width:86px}
  .ts-grid{gap:2px}
  .ts-name{font-size:9.5px;gap:1.5px}
  .ts-k{display:none}
  .k-街道{border-top:2px solid var(--red)}
  .k-开发区{border-top:2px solid var(--ok)}
  .k-乡{border-top:2px solid var(--info)}
}
@media(max-width:1360px){.ts-grid{grid-template-columns:repeat(8,minmax(0,1fr))}.ts-k{display:inline}}
@media(max-width:1100px){.ts-grid{grid-template-columns:repeat(5,minmax(0,1fr))}}
@media(max-width:760px){.town-strip{flex-direction:column}.ts-all{width:100%;flex-direction:row;gap:8px}.ts-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
</style>
