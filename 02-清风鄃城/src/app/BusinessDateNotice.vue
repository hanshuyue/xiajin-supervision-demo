<script setup lang="ts">
import { businessDateLabel, isDemoDate } from '@/stores/persist'
defineProps<{ date?: string; message?: string }>()
</script>
<template><p class="business-date" role="note">{{ date ? `舆情业务日期：${date}` : businessDateLabel() }} · {{ message || (isDemoDate ? '到期、超期及统计均按此日期计算，非实时数据' : '按北京时间计算到期与超期') }}</p></template>
<style scoped>.business-date{padding:7px 12px;border:1px solid var(--gold-line);border-radius:var(--r-sm);background:var(--cream);color:var(--text-2);font-size:12px;margin-bottom:12px}</style>
