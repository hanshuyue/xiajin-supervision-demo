<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useSystemStore } from '@/stores/system'
import { roles } from '@/app/permissions'

const route = useRoute()
const system = useSystemStore()
const isCockpit = computed(() => route.name === 'cockpit')
const wmText = computed(() => `夏津县纪检监察 · 样例/演示 · ${roles[system.role]?.name || '演示视角'}`)
</script>

<template>
  <RouterView />
  <Teleport to="body">
    <div class="paper-grain" aria-hidden="true" />
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="100%"
      height="100%"
      class="demo-watermark"
      :class="{ 'is-cockpit': isCockpit }"
      role="img"
      aria-label="样例/演示"
      focusable="false"
    >
      <defs>
        <pattern id="demo-watermark-tile" width="540" height="300" patternUnits="userSpaceOnUse">
          <g class="wm-g" text-anchor="middle">
            <text x="145" y="84" transform="rotate(-18 145 84)">{{ wmText }}</text>
            <text x="415" y="232" transform="rotate(-18 415 232)">{{ wmText }}</text>
          </g>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#demo-watermark-tile)" />
    </svg>
  </Teleport>
</template>

<style scoped>
.demo-watermark{position:fixed;inset:0;z-index:1000;pointer-events:none;user-select:none}
.demo-watermark.is-cockpit{opacity:.42}
.wm-g{font-family:var(--font);font-size:13.5px;font-weight:500;letter-spacing:2.4px;fill:var(--wm-ink,#5A3A3C);fill-opacity:var(--wm-opacity,.055)}
@media print{.demo-watermark,.paper-grain{display:none}}
</style>
