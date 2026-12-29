<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import LoginMap from './LoginMap.vue'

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
    <div class="horizon" aria-hidden="true" />
    <div class="title">
      <h2><span v-for="(char,i) in '清风夏津'" :key="char" :style="{ '--i': i }">{{ char }}</span><b aria-hidden="true">廉政</b></h2>
      <p>{{ exiting ? '已安全退出' : '夏津县纪检监察智慧监督平台' }}</p>
    </div>
    <LoginMap :exiting="exiting" />
    <div class="veil" aria-hidden="true" @animationend.self="emit('finish')" />
    <span class="sr-only">{{ exiting ? '已退出登录，正在返回登录页' : '登录成功，正在进入系统' }}</span>
    <button type="button" @click="emit('skip')">跳过 <span>››</span></button>
  </div>
</template>

<style scoped>
:global(html:has(.gateway)) {scrollbar-gutter:auto}
.gateway {
  position:fixed;inset:0;z-index:3000;overflow:hidden;isolation:isolate;
  background:#efe9d7 url('../assets/login/lake.png') center / cover;

}
.horizon {
  position:absolute;inset:0;
  background:radial-gradient(ellipse at 50% 69%,#046c68aa,#033a3ddb 59%,#032527ef);
  animation:dusk .8s ease both;
}
.title {
  position:absolute;top:23%;left:50%;transform:translate(-50%,-50%);
  color:#fff8de;white-space:nowrap;text-align:center;
}
h2 {font:normal min(8.6vw,11vh)/1.25 STXingkai,STKaiti,KaiTi,serif;letter-spacing:.12em}
h2 span {display:inline-block;animation:ink .68s calc(.17s + var(--i)*.085s) both}
b {
  display:inline-block;vertical-align:middle;writing-mode:vertical-rl;font:normal .21em/1.38 KaiTi,serif;
  letter-spacing:.1em;padding:.1em 0;background:#ae4836;border:1px solid #ffe6bf;border-radius:3px;
  animation:ink .45s .68s both;
}
p {display:flex;align-items:center;justify-content:center;gap:1em;font-size:min(3.7vw,clamp(13px,2.1vh,24px));letter-spacing:min(.28em,.65vw);white-space:nowrap;margin-top:1vh;animation:ink .65s .43s both}
p::before,p::after {content:'';width:4em;height:1px;background:linear-gradient(90deg,transparent,#ecce8e)}
p::after {transform:rotate(180deg)}
button {position:absolute;right:3vw;bottom:4vh;padding:10px 16px;color:#ffffffe0;letter-spacing:.12em;font-size:13px}
button span {color:#ffe0a6;font-size:18px}
.veil {
  position:absolute;inset:0;pointer-events:none;
  background:radial-gradient(ellipse at 50% 65%,#fff9e6 0%,#fffdea80 18%,transparent 57%);
  animation:glow 2.28s both;
}
.exiting {animation:none}
.exiting .horizon {animation:dawn 1.65s both}
.exiting .title {animation:disperse .48s 1.04s both}
.exiting h2 span,.exiting b,.exiting p {animation:ink .42s .08s both}
.exiting .veil {animation:afterglow 1.65s both}
.exiting button {animation:disperse .3s 1.15s both}
@keyframes dawn {0%,51%{opacity:1}100%{opacity:0}}
@keyframes disperse {to{opacity:0;filter:blur(6px)}}
@keyframes afterglow {0%{opacity:.7}28%,100%{opacity:0}}

@keyframes dusk {from{opacity:0}to{opacity:1}}
@keyframes ink {from{opacity:0;filter:blur(10px);transform:translateY(14px) scale(1.15)}to{opacity:1;filter:blur(0);transform:none}}
@keyframes glow {0%,83%{opacity:0;transform:scale(.25)}100%{opacity:.55;transform:scale(1.3)}}
@media(max-aspect-ratio:4/5){
 .gateway {background-position:23% center}
 .title {top:31%}
 h2 {font-size:14vw}
}
</style>

