<script setup lang="ts">
import { useOpinionStore } from '@/stores/opinion'
const store = useOpinionStore()
</script>
<template>
  <div class="scope-bar" aria-label="舆情数据范围">
    <span>数据范围</span>
    <button type="button" :aria-pressed="store.dataScope === 'auto'" @click="store.dataScope = 'auto'">自动选择</button>
    <button type="button" :aria-pressed="store.dataScope === 'collected'" @click="store.dataScope = 'collected'">公开采集</button>
    <button type="button" :aria-pressed="store.dataScope === 'demo'" @click="store.dataScope = 'demo'">演示样例</button>
    <small>当前：{{ store.usingCollected ? '公开采集记录' : '演示样例' }} · 分别统计，截止 {{ store.referenceDate }}</small>
  </div>
</template>
<style scoped>
.scope-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:13px;color:var(--text-2)}button{padding:7px 12px;min-height:32px;border:1px solid var(--line);border-radius:6px;background:var(--surface)}button[aria-pressed=true]{background:var(--red-50);color:var(--red);border-color:var(--red-line)}small{color:var(--text-3)}
</style>
