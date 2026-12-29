<script setup lang="ts">
import EntryScene from './app/EntryScene.vue'
import { computed, ref, provide } from 'vue'
import { useRoute } from 'vue-router'
import { useSystemStore } from '@/stores/system'
import { roles } from '@/app/permissions'

// 动画和目标页面同时加载，两者都就绪后才揭开画面。
const sceneOpen = ref(false)
provide('sceneOpen', sceneOpen)
const exiting = ref(false)
const skipped = ref(false)
let finishScene: (() => void) | undefined
provide('playScene', (exit = false) => new Promise<void>(resolve => {
  exiting.value = exit
  skipped.value = false
  sceneOpen.value = true
  const timer = window.setTimeout(done, 3000)
  function done() {
    window.clearTimeout(timer)
    finishScene = undefined
    resolve()
  }
  finishScene = done
}))
provide('hideScene', () => {
  finishScene?.()
  sceneOpen.value = false
})
const route = useRoute()
const system = useSystemStore()
const isCockpit = computed(() => route.name === 'cockpit')
const wmText = computed(() => `夏津县纪检监察 · 样例/演示 · ${roles[system.role]?.name || '演示视角'}`)
</script>

<template>
  <RouterView :key="String(route.meta.screen ? 0 : route.meta.desk || 0)" :class="{ 'login-return': route.name === 'login' && exiting && !sceneOpen && !skipped }" />
  <Transition :name="skipped ? 'skip' : exiting ? 'exit' : 'entry'" type="transition" :duration="{enter:0,leave:skipped ? 120 : exiting ? 1450 : 560}">
    <EntryScene v-if="sceneOpen" :exiting="exiting" @finish="finishScene?.()" @skip="skipped = true; finishScene?.()" />
  </Transition>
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
@media(prefers-reduced-motion:no-preference){
  .login-return :deep(.hero){animation:return-title 1.25s .25s both}
  .login-return :deep(.panel){animation:return-panel 1.2s .55s cubic-bezier(.22,.68,.25,1) both}
  @keyframes return-title{from{opacity:0}to{opacity:1}}
  @keyframes return-panel{from{opacity:0;translate:0 12px}to{opacity:1;translate:0 0}}
}
.exit-leave-active {transition:opacity 1.45s cubic-bezier(.4,0,.25,1)}
.exit-leave-to {opacity:0}
.skip-leave-active {transition:opacity .12s}
.skip-leave-to {opacity:0}
.entry-leave-active {
  transition:opacity .56s ease,transform .64s cubic-bezier(.42,0,.24,1);
  transform-origin:50% 65%;
  pointer-events:none;
}
.entry-leave-to {opacity:0;transform:scale(1.45)}

.demo-watermark{position:fixed;inset:0;z-index:1000;pointer-events:none;user-select:none}
.demo-watermark.is-cockpit{opacity:.42}
.wm-g{font-family:var(--font);font-size:13.5px;font-weight:500;letter-spacing:2.4px;fill:var(--wm-ink,#5A3A3C);fill-opacity:var(--wm-opacity,.055)}
@media print{.demo-watermark,.paper-grain{display:none}}
</style>
