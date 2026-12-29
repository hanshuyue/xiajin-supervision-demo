<script setup lang="ts">
defineProps<{ label: string; value: string | number; unit?: string; icon?: any; tone?: 'red' | 'orange' | 'blue' | 'gold' | 'green'; hint?: string; to?: any }>()
</script>
<template>
  <component :is="to ? 'RouterLink' : 'div'" :to="to" class="ui-stat" :class="[`t-${tone || 'red'}`, { link: to }]">
    <span class="icon"><component :is="icon" :size="19" /></span>
    <div class="body"><span class="label">{{ label }}</span><strong class="num">{{ value }}<small v-if="unit">{{ unit }}</small></strong><span v-if="hint" class="hint">{{ hint }}</span></div>
  </component>
</template>
<style scoped>
.ui-stat{--tone-c:var(--red);position:relative;overflow:hidden;display:flex;align-items:center;gap:14px;padding:16px 18px 15px;background:var(--card-bg,var(--surface));border:1px solid var(--card-border,var(--line));border-radius:var(--r-md);box-shadow:var(--card-edge,none),var(--shadow-1);transition:transform var(--dur) var(--ease),box-shadow var(--dur),border-color var(--dur);min-width:0}
.ui-stat::before{content:"";position:absolute;left:0;right:0;top:0;height:3px;background:var(--tone-c);opacity:.92}
.ui-stat.link:hover{transform:translateY(-2px);box-shadow:var(--shadow-2);border-color:var(--red-line)}
.t-red{--tone-c:var(--risk-high)}.t-orange{--tone-c:var(--risk-mid)}.t-blue{--tone-c:var(--info)}.t-gold{--tone-c:var(--gold)}.t-green{--tone-c:var(--ok)}
.icon{width:42px;height:42px;border-radius:var(--r-sm);display:flex;align-items:center;justify-content:center;flex:none;border:1px solid transparent}
.t-red .icon{background:var(--risk-high-bg);color:var(--risk-high);border-color:var(--risk-high-line)}
.t-orange .icon{background:var(--risk-mid-bg);color:var(--risk-mid)}
.t-blue .icon{background:var(--info-bg);color:var(--info)}
.t-gold .icon{background:var(--cream);color:var(--gold);border-color:var(--gold-line)}
.t-green .icon{background:var(--ok-bg);color:var(--ok);border-color:var(--ok-line)}
.body{min-width:0}
.label{display:block;font-size:12.5px;color:var(--text-3);font-weight:500}
strong{display:block;font-size:28px;line-height:1.15;font-weight:700;color:var(--text);margin-top:2px}
small{font-size:13px;font-weight:500;color:var(--text-3);margin-left:3px;font-family:var(--font)}
.hint{display:block;font-size:12px;color:var(--text-3);margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
</style>
