<script setup lang="ts">
import { persistenceErrors, flushPersisted, persistenceBackup } from '@/stores/persist'
import { downloadText } from './download'
function backup() { downloadText('当前浏览器业务备份.json', persistenceBackup(), 'application/json;charset=utf-8') }
</script>
<template>
  <aside v-if="Object.keys(persistenceErrors).length" class="storage-notice" role="alert">
    <strong>当前修改尚未保存</strong><span>浏览器存储空间不足或不可用。请先导出备份，避免刷新或关闭后丢失。</span>
    <button type="button" @click="backup">导出当前数据备份</button><button type="button" @click="flushPersisted">重试保存</button>
  </aside>
</template>
<style scoped>
.storage-notice{position:sticky;top:var(--header-h);z-index:110;display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:12px 18px;background:var(--surface);border:2px solid var(--risk-high);color:var(--text);font-size:13px}.storage-notice button{padding:6px 10px;border:1px solid var(--line);border-radius:6px;color:var(--red)}
</style>
