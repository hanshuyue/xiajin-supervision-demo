<script setup lang="ts">
import { Monitor, ArrowRight } from 'lucide-vue-next'
</script>
<template>
  <section class="local-only">
    <Monitor :size="27"/>
    <h3>采集操作仅在服务主机上提供</h3>
    <p>局域网演示版不连接采集平台。如需管理平台账号或新建采集任务，请在运行服务的电脑上打开本机版。</p>
    <p>你仍可在此浏览器查看已有的舆情信息和研判记录。各设备的数据独立保存。</p>
    <RouterLink to="/opinion/feed">查看涉纪信息 <ArrowRight :size="15"/></RouterLink>
    <RouterLink to="/opinion/alerts">查看预警研判 <ArrowRight :size="15"/></RouterLink>
  </section>
</template>
<style scoped>
.local-only{padding:32px;background:var(--surface);border:1px solid var(--line);border-radius:10px}
h3{margin:10px 0}
p{margin:6px 0}
a{display:inline-flex;align-items:center;gap:5px;color:var(--chrome);font-weight:bold;margin:18px 24px 0 0}
</style>
