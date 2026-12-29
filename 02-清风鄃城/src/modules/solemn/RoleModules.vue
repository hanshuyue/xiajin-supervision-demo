<script setup lang="ts">
import { computed } from 'vue'
import { ClipboardList, Search, Layers, CalendarClock, FilePlus2, History, Radio } from 'lucide-vue-next'
import { modules } from '@/app/modules'
import { canVisit } from '@/app/permissions'
import type { RoleKey } from '@/types'

const props = defineProps<{side?:boolean;opened:string;role:RoleKey;county:boolean;active:string;count:number;totals:Record<string,number>}>()
const emit=defineEmits<{open:[target:string];select:[label:string]}>()
import {groups} from './deskGroups'
const available = computed(()=>groups[props.role].map(([name,paths])=>({
  name,features:paths.flatMap(path=>{
    const [key,id]=path.split('/')
    const m=modules.find(m=>m.key===key)
    const f=m?.features.find(f=>f.key===id)
    return m && f && canVisit(props.role,m.key) ? [{...f,path:'/'+path}] : []
  })
})).filter(g=>g.features.length))
const queues=[['事项办理',['待办理','临近到期','超期','高危']],['归档查询',['已办结','全部']]] as const
const names=computed(()=>props.county?['事项办理','归档查询','镇街分析','查询与常用']:['日常办理',...available.value.map(g=>g.name),'查询与常用'])
</script>

<template>
  <div v-if="side" class="directory">
    <button v-for="name in names" :key="name" class="group-name" :aria-pressed="name===opened" @click="emit('select',name)">{{name}}</button>
  </div>
  <section v-else class="function-panel" :aria-label="opened">

    <template v-if="county">
      <section v-for="[title,items] in queues" :key="title">
        <div v-if="opened===title" class="options">
          <button v-for="item in items" :key="item" :aria-pressed="active===item" :class="{chosen:active===item}" @click="emit('open',item)">
            <CalendarClock :size="17"/>{{item==='全部'?'全部事项':item}}<b>{{totals[item]}}</b>
          </button>
        </div>
      </section>
      <section>
        <div v-if="opened==='镇街分析'" class="options">
          <button :aria-pressed="active==='/cockpit?view=matrix'" :class="{chosen:active==='/cockpit?view=matrix'}" @click="emit('open','/cockpit?view=matrix')"><Layers :size="17"/>镇街矩阵</button>
        </div>
      </section>
    </template>
    <template v-else>
      <section>
        <div v-if="opened==='日常办理'" class="options">
          <button :aria-pressed="active==='work'" :class="{chosen:active==='work'}" @click="emit('open','work')"><ClipboardList :size="17"/>岗位待办<b>{{count}}</b></button>
          <button v-if="role==='xinfang'" :aria-pressed="active==='new'" :class="{chosen:active==='new'}" @click="emit('open','new')"><FilePlus2 :size="17"/>快速登记线索</button>
        </div>
      </section>
      <section v-for="group in available" :key="group.name" class="business-nav">
        <div v-if="opened===group.name" class="options">
          <button v-for="f in group.features" :key="f.path" :aria-pressed="active===f.path" :class="{chosen:active===f.path}" @click="emit('open',f.path)" :title="f.desc">
            <component :is="f.icon" :size="17"/>{{f.path==='/clues/intake'?'原始材料解析':f.path==='/home/tasks'?'核查任务台账':f.title}}
          </button>
        </div>
      </section>
    </template>
    <section>
        <div v-if="opened==='查询与常用'" class="options">
        <button :aria-pressed="active==='search'" :class="{chosen:active==='search'}" @click="emit('open','search')"><Search :size="17"/>综合检索</button>
        <button v-if="canVisit(role,'opinion')" :aria-pressed="active==='/opinion/feed'" :class="{chosen:active==='/opinion/feed'}" @click="emit('open','/opinion/feed')" title="抖音、微博、百度贴吧"><Radio :size="17"/>三平台检索</button>
        <button :aria-pressed="active==='links'" :class="{chosen:active==='links'}" @click="emit('open','links')"><History :size="17"/>常用与最近</button>
      </div>
    </section>
    </section>
</template>
<style scoped>
.directory{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px 6px;margin:4px 0 8px;padding:0 2px 9px;border-bottom:1px solid var(--border-soft)}
.group-name{display:flex;align-items:center;justify-content:center;min-width:0;width:100%;min-height:35px;padding:7px 4px;white-space:nowrap;font-size:13px;border-radius:5px;cursor:pointer;color:var(--ink-2);border:1px solid transparent;transition:background-color .15s,color .15s}
.group-name:hover{background:var(--surface-2);border-color:var(--border);color:var(--chrome)}
.group-name[aria-pressed=true]{background:var(--chrome);color:var(--chrome-ink);font-weight:600}
.group-name:focus-visible{outline:2px solid var(--gold);outline-offset:1px}

.function-panel{position:sticky;top:0;z-index:6;background:var(--surface);border-bottom:1px solid var(--border);margin:0 calc(-1 * var(--desk-pad)) 3px;padding:0 var(--desk-pad)}
.options{display:flex;align-items:stretch;gap:clamp(15px,2.35vw,40px);overflow-x:auto;scrollbar-width:thin}
.options button{position:relative;display:flex;align-items:center;gap:9px;white-space:nowrap;padding:0 4px;min-height:60px;color:var(--ink-2);font-size:15px;font-weight:500;cursor:pointer}
.options button:after{content:'';position:absolute;inset:auto 0 0;height:3px;border-radius:3px 3px 0 0;background:transparent}
.options button:hover,.options button.chosen{color:var(--chrome)}
.options button.chosen{font-weight:700}
.options button.chosen:after{background:var(--chrome)}
.options button:hover:not(.chosen):after{background:var(--border)}
.options button:focus-visible{outline:2px solid var(--gold);outline-offset:-4px}
.options b{font-size:12px;font-weight:600;line-height:21px;padding:0 7px;border-radius:12px;background:var(--surface-2);font-variant-numeric:tabular-nums}
.chosen b{background:var(--chrome);color:var(--chrome-ink)}
@media(max-width:1050px){.directory{margin:0;padding:0;border:none;width:min(100%,calc(100vw - 20px));position:sticky;left:0}}
@media(max-width:720px){.options button{min-height:42px;gap:4px;font-size:12px;padding:0 3px;justify-content:center;flex:auto}.options{gap:4px;flex-wrap:wrap}.options svg{display:none}.options b{font-size:10px;padding:0 4px;line-height:17px}
.directory{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px}.directory .group-name{font-size:12px;min-height:29px}
.function-panel{max-width:none!important}}
</style>