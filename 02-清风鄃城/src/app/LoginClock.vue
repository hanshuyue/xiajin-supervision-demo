<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'

const now = ref(new Date())
const time = computed(() => now.value.toTimeString().slice(0,8))
const date = computed(() => {
  const value = now.value
  const two = (n:number) => String(n).padStart(2,'0')
  return `${value.getFullYear()}年${two(value.getMonth()+1)}月${two(value.getDate())}日`
})
const weekday = new Intl.DateTimeFormat('zh-CN',{weekday:'long'})
let timer: number
onMounted(() => { timer=window.setInterval(()=>{ now.value=new Date() },1000) })
onBeforeUnmount(()=>window.clearInterval(timer))
</script>
<template>
  <time class="clock" :datetime="now.toISOString()" aria-live="off">
    <span>{{time.slice(0,6)}}<span>{{time.slice(6)}}</span></span>
    <span>{{date}}　{{weekday.format(now)}}</span>
  </time>
</template>
<style scoped>
.clock{position:absolute;bottom:calc(100% + clamp(24px,4vh,52px));right:-2px;display:grid;justify-items:end;gap:7px;white-space:nowrap;color:#0c4545;letter-spacing:.1em;font-size:clamp(14px,1.14vw,19px)}
.clock>span:first-child{font:300 clamp(33px,3vw,50px)/1.1 'Segoe UI',sans-serif;letter-spacing:.085em;font-variant-numeric:tabular-nums}
.clock span span{color:#34746e}
@media(max-height:850px){.clock{bottom:calc(100% + 19px);gap:4px;font-size:14px}.clock>span:first-child{font-size:32px}}
@media(max-height:760px){.clock{display:flex;align-items:center;gap:18px;bottom:calc(100% + 14px)}.clock>span:first-child{font-size:24px}}
@media(max-width:900px),(max-height:610px){.clock{display:none}}
</style>
