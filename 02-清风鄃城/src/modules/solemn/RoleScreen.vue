<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowRight, ChevronRight } from 'lucide-vue-next'
import { useRoleBoard } from './useRoleBoard'
const { seat, board } = useRoleBoard()
const router = useRouter()
const rows = computed(()=>board.value.rows)
const ratio = computed(()=>rows.value.length ? Math.round(rows.value.reduce((n,r)=>n+(seat.value.key==='shenli'?r.rank:100*Number(r.hit)),0)/rows.value.length) : null)
function distribution(by:'group'|'tag') {
  const counts = new Map<string,number>()
  for (const row of rows.value) counts.set(row[by],(counts.get(row[by])||0)+1)
  return [...counts].sort((a,b)=>b[1]-a[1])
}
const groups = computed(()=>distribution('group'))
const tags = computed(()=>distribution('tag'))
const filter = ref('')
const featured = computed(()=>rows.value.filter(r=>!filter.value || r.tag===filter.value))
function desk(query:Record<string,string>={}) {
  void router.push({path:'/desk/'+seat.value.key,query})
}
</script>

<template>
  <section class="side-board" :aria-label="seat.label+'大屏'">
    <div class="role-head">
      <div><strong>{{ board.title }}</strong><small>{{ board.ratio }}</small></div>
      <div class="meter" :style="{'--progress':(ratio||0)+'%'}"><b>{{ ratio===null?'—':ratio+'%' }}</b></div>
    </div>
    <button class="enter" @click="desk()">进入{{ seat.label }}工作台 <ArrowRight :size="15"/></button>
    <div class="part">
      <h3>{{ board.split }}<small>点击查看明细</small></h3>
      <div class="groups">
        <button v-for="[group,n] in groups" :key="group" class="bar" @click="desk({group})">
          <span :title="group">{{ group }}</span><div><i :style="{width:100*n/rows.length+'%'}"/></div><b>{{ n }} {{ board.unit }}</b>
        </button>
        <p v-if="!groups.length">暂无数据</p>
      </div>
    </div>
    <div class="part">
      <h3>{{ board.focus }}<small>{{ featured.length }} {{ board.unit }}</small></h3>
      <div class="filters">
        <button :class="{active:!filter}" @click="filter=''">全部</button>
        <button v-for="[tag,n] in tags" :key="tag" :class="{active:filter===tag}" @click="filter=tag">{{tag}} {{n}}</button>
      </div>
      <button v-for="row in featured" :key="row.id" class="record" @click="desk({focus:row.id})">
        <span :title="row.title">{{ row.title }}</span><ChevronRight :size="14"/>
        <small><b :class="{urgent:/超期|高危/.test(row.tag)}">{{ row.tag }}</b>{{ row.detail }}</small>
      </button>
      <p v-if="!featured.length">暂无匹配事项</p>
    </div>
  </section>
</template>

<style scoped>
.filters{display:flex;gap:4px;flex-wrap:wrap;margin-bottom:7px}
.filters button{width:auto;background:var(--surface-2);font-size:11px;border-radius:4px;padding:4px 6px}
.filters button.active{background:var(--chrome);color:white}

.side-board{height:100%;overflow:auto;padding:13px;background:var(--surface);color:var(--chrome);font-size:12px;scrollbar-width:thin}
.role-head,h3,.enter,.bar{display:flex;align-items:center;justify-content:space-between;gap:8px}
.role-head{padding:0 5px 10px}
.role-head strong{font-size:16px;display:block;margin-bottom:5px}
small{font-weight:400;font-size:11px;opacity:.8}
.meter{border-radius:50%;padding:4px;background:conic-gradient(var(--chrome) var(--progress),var(--border-soft) 0)}
.meter b{border-radius:50%;background:var(--surface);display:grid;place-items:center;width:43px;height:43px}
button{width:100%;color:inherit;cursor:pointer;text-align:left}
.enter{background:var(--chrome);color:white;padding:9px 13px;border-radius:5px;font-weight:600;justify-content:center}
.enter:hover{background:var(--crimson)}
.part{margin-top:13px}
h3{margin:0 0 6px;font-size:13px}
.groups{max-height:138px;overflow:auto;scrollbar-width:thin}
.bar{padding:6px 3px}
.bar span{width:42%}
.bar div{flex:1;background:var(--border-soft);height:5px;border-radius:5px}
.bar i{display:block;height:100%;border-radius:5px;background:var(--chrome)}
.bar b{text-align:right;min-width:35px}
.record{display:grid;grid-template-columns:1fr auto;align-items:center;gap:5px;padding:8px;background:var(--surface-2);border:1px solid var(--border-soft);border-radius:5px;margin-bottom:6px}
.record span,.bar span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.record small{grid-column:1/-1}
.record b{margin-right:10px}
.urgent,.bar:hover,.record:hover{color:var(--crimson)}
</style>
