<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Search } from 'lucide-vue-next'
import { seats,canVisit } from '@/app/permissions'
import { useSystemStore } from '@/stores/system'

import { today } from '@/stores/persist'
const system=useSystemStore()
const router=useRouter()
const props=defineProps<{entries:Array<{seat:typeof seats[number],id:string,title:string,group:string,detail:string,tag:string,soon:boolean,done:boolean}>}>()
const tabs=['待办理','超期','临近到期','高危','已办结','全部']
const role=ref('')
const status=defineModel<string>('status',{required:true})
const keyword=ref('')
const page=ref(1)
const size=10
const rows=computed(()=>props.entries.map(r=>{
  const order=['已超期','超期未结','临近到期','高危','待终审','待复核'].indexOf(r.tag)
  return {...r,late:r.tag.includes('超期'),order:order<0?7:order}
}).sort((a,b)=>a.order-b.order))
const filtered=computed(()=>rows.value.filter(r=>(!role.value||r.seat.key===role.value)&&
  [r.title,r.group,r.id,r.detail,r.tag,r.seat.label].join(' ').toLowerCase().includes(keyword.value.trim().toLowerCase())))
function match(r:typeof rows.value[number],tab:string){
  if(tab==='全部')return true
  if(tab==='临近到期')return r.soon
  if(tab==='超期')return r.late
  if(tab==='已办结')return r.done
  if(tab==='待办理')return !r.done
  return r.tag===tab
}
const counts=computed(()=>tabs.map(t=>filtered.value.filter(r=>match(r,t)).length))
const emit=defineEmits<{counts:[value:Record<string,number>]}>()
watch(counts,values=>emit('counts',Object.fromEntries(tabs.map((t,i)=>[t,values[i]!]))),{immediate:true})
const list=computed(()=>filtered.value.filter(r=>match(r,status.value)))
const pages=computed(()=>Math.max(1,Math.ceil(list.value.length/size)))
watch([keyword,status,role],()=>page.value=1)
function reset(){keyword.value='';role.value='';page.value=1}
</script>

<template>
  <div class="county-desk">
    <header><div><h2>全县事项清单</h2><small>数据基准日 {{today()}}　·　按岗位统计，同一事项可涉及多个岗位　·　临近到期含今日至未来三天</small></div>
    </header>
    <article>
      <header>
        <select v-model="role" aria-label="按岗位筛选"><option value="">全部岗位</option><option v-for="seat in seats" :key="seat.key" :value="seat.key">{{seat.label}}</option></select>
        <label><Search :size="15"/><input v-model="keyword" type="search" placeholder="搜索事项、编号、属地或承办人" aria-label="检索岗位事项"/></label>
        <button class="reset" @click="reset">重置</button>
      </header>
      <div class="line head"><span>办理岗位</span><span>事项名称</span><span>分类 / 承办人</span><span>办理信息</span><span>当前状态</span><span>操作</span></div>
      <button v-for="r in list.slice((page-1)*size,page*size)" :key="r.seat.key+r.id" class="line item"
        @click="router.push({path:'/desk/'+r.seat.key,query:{focus:r.id}})">
        <span>{{r.seat.label}}</span><strong :title="r.title">{{r.title}}</strong><span :title="r.group">{{r.group}}</span>
        <span :title="r.detail">{{r.detail}}</span><span><em :class="{hot:r.late||r.tag==='高危'}">{{r.soon && r.tag!=='临近到期' ? (r.tag==='正常办理'?'临近到期':r.tag+' · 临近到期') : r.tag}}</em></span>
        <span>{{r.done?'查看':'去办理'}} </span>
      </button>
      <p v-if="!list.length">没有匹配的事项，<button @click="reset">清除筛选</button></p>
      <footer>共 {{list.length}} 条 <button :disabled="page===1" @click="page--">上一页</button>{{page}} / {{pages}}<button :disabled="page>=pages" @click="page++">下一页</button></footer>
    </article>
  </div>
</template>

<style scoped>
.county-desk{min-width:0;font-size:14px;color:var(--chrome)}
header,footer,nav,label,a{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
header{justify-content:space-between}
h2{font-size:19px;margin:0 0 3px;font-weight:700}
small{color:var(--ink-2)}
button,a{color:inherit;cursor:pointer}
article{background:var(--surface);border:1px solid var(--border-soft);border-radius:9px;box-shadow:var(--desk-shadow);margin-top:16px}
select{background:var(--surface);border:1px solid var(--border);border-radius:5px;padding:8px 12px;color:inherit}
input{border:none;outline:none}select,label,.reset{min-height:38px;font-size:13px}
label:focus-within{border-color:var(--chrome)}
a:hover,button:hover{color:var(--crimson)}
article{padding:20px} article header{margin-bottom:16px}
label{margin-left:auto;border:1px solid var(--border);padding:8px 10px;border-radius:5px}
input{background:transparent;color:inherit;width:min(310px,60vw)}
nav{margin:12px 0;gap:6px}
nav button,footer button,.reset{border-radius:5px;padding:7px 12px;border:1px solid var(--border-soft)}
nav button[aria-pressed=true]{background:var(--chrome);color:white}
.line{display:grid;grid-template-columns:1fr 3fr 1.4fr 1.9fr 1fr 60px;gap:12px;align-items:center;padding:12px;width:100%;text-align:left}
.line>*{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.head{font-size:13px;font-weight:600;border-radius:5px}.head,.item:hover{background:var(--surface-2)}
.item span:last-child{font-weight:600;color:var(--chrome)}
.item:hover span:last-child{text-decoration:underline;color:var(--crimson)}
.item strong{font-weight:550}.item{padding-block:15px;color:var(--ink);border-bottom:1px solid var(--border-soft)}
.item span:nth-child(4){font-size:12px;color:var(--ink-2)}
em{font-style:normal;font-size:12px;background:var(--surface-2);padding:3px 6px;display:inline-block;border-radius:4px}
.hot{color:var(--crimson);background:#be25200e}
footer{justify-content:flex-end;margin-top:13px}
button:disabled{opacity:.45;cursor:default}
p{text-align:center;padding:25px}
@media(max-width:960px){
.county-desk{padding:12px}

.line{grid-template-columns:1fr 2fr 1fr;gap:6px;padding:10px 4px}
.head{display:none}
.line strong{grid-column:1/-1;grid-row:1;white-space:normal}
.line span:nth-child(3){display:none}
.line span:last-child{grid-column:1/-1;text-align:right}
}
</style>