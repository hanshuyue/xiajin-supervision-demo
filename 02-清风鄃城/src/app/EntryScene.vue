<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import LakeView from './LakeView.vue'

defineProps<{ exiting: boolean }>()
const emit = defineEmits<{ finish: [], skip: [] }>()
function skip(e: KeyboardEvent) {
  if (e.key === 'Escape') emit('skip')
}
onMounted(() => window.addEventListener('keydown', skip))
onUnmounted(() => window.removeEventListener('keydown', skip))
</script>

<template>
  <div class="gateway" :class="{ exiting }" role="status">
    <LakeView class="panorama" transition-only/>
    <div class="clouds" aria-hidden="true"><i/><i/></div>
    <div class="veil" aria-hidden="true" @animationend.self="emit('finish')" />
    <span class="sr-only">{{ exiting ? '已退出登录，正在返回登录页' : '登录成功，正在进入系统' }}</span>
    <button type="button" @click="emit('skip')">跳过 <span>››</span></button>
  </div>
</template>

<style scoped>
:global(html:has(.gateway)) {scrollbar-gutter:auto}
.gateway {
  position:fixed;inset:0;z-index:3000;overflow:hidden;isolation:isolate;
  background:#f7f3e8;
}
.panorama{transform-origin:51% 67%;animation:approach 1.65s cubic-bezier(.45,.12,.58,1) both}
.clouds,.clouds i,.veil{position:absolute;inset:0;pointer-events:none}
.clouds i{inset:15% -6% -5%;background:radial-gradient(ellipse closest-side,#fffffff7,#f4fffd8c 52%,transparent);animation:clear 1.65s ease-in-out both}
.clouds i+i{animation-name:clear-right;top:0}
.veil{background:linear-gradient(#fffef7a6,#edfffc);animation:light 1.65s both}
.exiting{animation:reveal .38s ease-out both}
@keyframes reveal{from{opacity:0}to{opacity:1}}
.exiting :is(.veil,.clouds i,.panorama){animation-direction:reverse}
button{position:absolute;right:3vw;bottom:4vh;padding:9px 18px;color:#14564f;background:#ffffffa8;border:1px solid #fff;border-radius:24px;font-size:13px}
@keyframes approach{to{transform:scale(1.19)}}
@keyframes clear{from{opacity:0;transform:translate(-14%,15%)}48%{opacity:.65;transform:none}to{opacity:0;transform:translateX(-60%)}}
@keyframes clear-right{from{opacity:0;transform:translate(15%,10%)}48%{opacity:.55;transform:none}to{opacity:0;transform:translateX(62%)}}
@keyframes light{0%,40%{opacity:0}100%{opacity:.55}}
</style>
