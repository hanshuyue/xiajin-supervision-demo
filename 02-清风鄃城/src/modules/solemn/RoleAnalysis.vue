<script setup lang="ts">
import { ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import { useRoleBoard } from './useRoleBoard'
import { ArrowUpRight } from 'lucide-vue-next'
const { analysis,seat } = useRoleBoard()
const tab = ref(0)
const chart = computed(()=>analysis.value.charts[tab.value]!)
const maximum = computed(()=>chart.value.unit==='%' ? 100 : Math.max(1,...chart.value.bars.map(b=>Number(b.value))))
const router = useRouter()
function drill(index:string|number,label:string){
  void router.push({path:'/desk/'+seat.value.key,query:{slice:index+'|'+label}})
}
</script>
<template>
  <section class="analysis">
    <header><strong>{{ analysis.title }}</strong><small>点击查看明细</small></header>
    <div class="stats">
      <button v-for="item in analysis.stats" :key="item.label" @click="drill('stats',item.label)">
        {{item.label}}<b>{{item.value}}</b>
      </button>
    </div>
    <div class="tabs">
      <button v-for="(c,i) in analysis.charts" :key="c.name" :aria-pressed="tab===i" @click="tab=i">{{c.name}}</button>
    </div>
    <div class="bars" :key="tab">
      <button v-for="b in chart.bars" :key="b.label" @click="drill(tab,b.label)">
        <span :title="b.label">{{b.label}}</span><b>{{b.value.toLocaleString()}} {{chart.unit}}</b>
        <i><em :style="{width:100*Number(b.value)/maximum+'%'}"/></i>
      </button>
      <small v-if="!chart.bars.length">暂无对应记录</small>
    </div>
    <div class="links"><RouterLink v-for="link in analysis.links" :key="link[1]" :to="link[1]!">{{link[0]}} <ArrowUpRight :size="12"/></RouterLink></div>
  </section>
</template>
<style scoped>
.analysis{font-size:12px;color:var(--chrome);max-height:clamp(206px,calc(100dvh - 322px),476px);overflow:auto;scrollbar-width:thin}
header,.links,.tabs,.bars button{display:flex;justify-content:space-between;align-items:center;gap:5px}
header{padding:3px 1px;font-size:14px}
small{font-size:11px;color:var(--ink-3)}
.stats{display:grid;grid-template-columns:1fr 1fr;gap:5px}
button{cursor:pointer;color:inherit}
.stats button{background:var(--surface-2);border-radius:4px;text-align:left;padding:6px 9px;font-size:11px}
.stats b{display:block;font-size:18px;margin-top:2px;font-variant-numeric:tabular-nums}
.stats button:hover,.bars button:hover,.links a:hover{color:var(--crimson)}
.tabs button,.links a{flex:1;border:1px solid var(--border);border-radius:4px;padding:5px 0;font-size:12px}
.tabs button[aria-pressed=true]{background:var(--chrome);color:white}
.bars{min-height:68px;max-height:168px;overflow:auto;scrollbar-width:thin}
.bars button{width:100%;flex-wrap:wrap;padding:5px 3px;font-size:12px}
.bars span{max-width:65%;text-overflow:ellipsis;overflow:hidden;white-space:nowrap}
.bars i,.bars em{width:100%;height:5px;border-radius:4px;background:var(--border-soft);display:block}
.bars em{background:var(--chrome)}
.links a{display:flex;justify-content:center;align-items:center;color:inherit;gap:3px}
</style>
