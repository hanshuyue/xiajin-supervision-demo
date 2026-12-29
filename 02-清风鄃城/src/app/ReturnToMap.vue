<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { MapPin, ArrowLeft } from 'lucide-vue-next'
import { MAP_RETURN_KEY } from './useMapScope'
const route = useRoute()
const back = computed(() => {
  if (route.path === '/login' || route.path === '/cockpit' || route.path === '/supervision/riskmap') return null
  try {
    const saved = JSON.parse(sessionStorage.getItem(MAP_RETURN_KEY) || 'null')
    return saved && /^\/(cockpit|supervision\/riskmap)(\?|$)/.test(saved.to) ? saved as { to: string; label: string } : null
  } catch { return null }
})
</script>
<template><RouterLink v-if="back" :to="back.to" class="return-map"><ArrowLeft :size="14" /><MapPin :size="14" />返回{{ back.label }}<span>恢复原镇街与问题位置</span></RouterLink></template>
<style scoped>.return-map{display:flex;align-items:center;gap:6px;width:fit-content;padding:7px 12px;border:1px solid var(--red-line);border-radius:7px;color:var(--red);background:var(--surface);font-size:13px;margin-bottom:12px}.return-map span{color:var(--text-3);margin-left:8px;font-size:12px}@media(max-width:600px){.return-map span{display:none}}</style>
