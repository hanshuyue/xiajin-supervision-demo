<script setup lang="ts">
import EntryScene from './app/EntryScene.vue'
import { computed, ref, provide } from 'vue'
import { useRoute } from 'vue-router'
import { useSystemStore } from '@/stores/system'
import { roles } from '@/app/permissions'

// 动画和目标页面同时加载，两者都就绪后才揭开画面。
// 跨路由保留成功后的水波，让表单淡出与山水推进自然交叠。
const exiting = ref(false)
const skipped = ref(false)
const wave=ref<{inward:boolean;style:{left:string;top:string;width:string}}>()
provide('loginWave',(x:number,y:number)=>{
  const diameter=2*Math.hypot(Math.max(x,innerWidth-x),Math.max(y,innerHeight-y))
  wave.value={inward:exiting.value && sceneOpen.value,style:{left:x+'px',top:y+'px',width:diameter+'px'}}
})
const sceneOpen = ref(false)
provide('sceneOpen', sceneOpen)
// 离场淡出阶段仍在合成全屏动画，底图可预绘，等图层移除再启动连续特效。
const sceneVisible=ref(false)
provide('sceneVisible',sceneVisible)
function afterScene(){
  if(!sceneOpen.value) sceneVisible.value=false
}
let finishScene: (() => void) | undefined
provide('playScene', (exit = false) => new Promise<void>(resolve => {
  if(exit) wave.value=undefined
  exiting.value = exit
  skipped.value = false
  sceneVisible.value = true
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
  if(skipped.value || !wave.value?.inward) wave.value=undefined
  sceneOpen.value = false
})
const route = useRoute()
const system = useSystemStore()
const isCockpit = computed(() => route.name === 'cockpit')
const wmText = computed(() => `夏津县纪检监察 · 样例/演示 · ${roles[system.role]?.name || '演示视角'}`)
</script>

<template>
  <RouterView :key="String(route.meta.screen ? 0 : route.meta.desk || 0)" :class="{ 'login-return': route.name === 'login' && exiting && !sceneOpen && !skipped }" />
  <Transition @after-leave="afterScene" :name="skipped ? 'skip' : exiting ? 'exit' : 'entry'" type="transition" :duration="{enter:0,leave:skipped ? 120 : exiting ? 1450 : 560}">
    <EntryScene v-if="sceneOpen" :exiting="exiting" @finish="finishScene?.()" @skip="skipped = true; finishScene?.()" />
  </Transition>
  <Teleport to="body">
    <div v-if="wave" class="login-wave" :class="{inward:wave.inward}" aria-hidden="true">
      <i :key="Number(wave.inward)" :style="wave.style" @animationend="wave=undefined"/>
    </div>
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
  .login[inert]:not(.departing){background:#eaf4ee}
  .login[inert] :deep(.lake){visibility:hidden}
  .login[inert] :deep(.lake *){animation-play-state:paused!important}
  .login[inert]:not(.departing) :deep(:is(.hero,.panel,small)){opacity:0}
  .login-return :deep(:is(.hero,small)){animation:return-title 1.1s .08s both}
  .login-return :deep(.panel){animation:return-panel 1.12s .16s cubic-bezier(.22,.68,.25,1) both}
  @keyframes return-title{from{opacity:0}to{opacity:1}}
  @keyframes return-panel{from{opacity:0;translate:0 6px}to{opacity:1;translate:0 0}}
}
.exit-leave-active {pointer-events:none;transition:opacity 1.45s cubic-bezier(.4,0,.25,1)}
.exit-leave-to {opacity:0}
.skip-leave-active {transition:opacity .12s}
.skip-leave-to {opacity:0}
.entry-leave-active {
  transition:opacity .56s ease;
  transform-origin:50% 65%;
  pointer-events:none;
}
.entry-leave-to {opacity:0}

.login-wave{position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:3001}
.login-wave i{position:absolute;aspect-ratio:1;translate:-50% -50%;border-radius:50%;opacity:0;
  background:radial-gradient(circle closest-side,transparent 45%,#ffffff3d 68%,#fff9 69%,#cee7f525 70%,transparent 81%,#faffff70 94%,#fff 96%,transparent 97%);
  animation:unfold 1.18s .14s cubic-bezier(.34,.1,.28,1) both}
/* 山水回退时出现外圈，表单显现时减速收至按钮。 */
.login-wave.inward i{animation:gather 2.18s .68s cubic-bezier(.36,.06,.25,1) both}
@keyframes gather{
  0%{scale:1.04;opacity:0}
  32%{opacity:.31}
  68%{scale:.22;opacity:.52}
  86%{opacity:.46}
  100%{scale:.012;opacity:0}
}
@keyframes unfold{0%{scale:.035;opacity:0}18%{opacity:.62}54%{opacity:.33}100%{scale:1.03;opacity:0}}
@media(prefers-reduced-motion:reduce){.login-wave{display:none}}
.demo-watermark{position:fixed;inset:0;z-index:1000;pointer-events:none;user-select:none}
.demo-watermark.is-cockpit{opacity:.42}
.wm-g{font-family:var(--font);font-size:13.5px;font-weight:500;letter-spacing:2.4px;fill:var(--wm-ink,#5A3A3C);fill-opacity:var(--wm-opacity,.055)}
@media print{.demo-watermark,.paper-grain{display:none}}
</style>
