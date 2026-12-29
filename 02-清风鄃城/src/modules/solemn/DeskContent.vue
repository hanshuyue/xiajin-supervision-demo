<script setup lang="ts">
import { computed, provide, shallowReactive, ref, onBeforeUnmount } from 'vue'
import { createMemoryHistory, createRouter, useRouter, routerKey, routeLocationKey, routerViewLocationKey, viewDepthKey, START_LOCATION, type RouteLocationNormalizedLoaded, type RouteRecordRaw } from 'vue-router'
import { modules } from '@/app/modules'
import { canVisit } from '@/app/permissions'
import type { ModuleKey } from '@/types'
import { useSystemStore } from '@/stores/system'

const props=defineProps<{target:string}>()
const emit=defineEmits<{close:[]}>()
const system=useSystemStore()
const outer=useRouter()
const routes:RouteRecordRaw[]=modules.flatMap(m=>m.features.filter(f=>f.key!=='dashboard').map(f=>({
  path:'/'+m.key+'/'+f.key,name:m.key+'.'+f.key,component:f.load,
  meta:{module:m.key,feature:f.key,title:f.title}
})))
for(const m of modules) routes.push({path:'/'+m.key,redirect:m.key==='home'?'/home/tasks':'/'+m.key+'/'+m.features[0]!.key})
for(const route of outer.options.routes){
  if(route.name==='cockpit'||route.name==='screen.'+system.role)routes.push(route)
  if(route.path==='/')for(const child of route.children||[]){
    if(child.redirect && child.path.includes('/')) routes.push({...child,path:'/'+child.path} as RouteRecordRaw)
  }
}
routes.push({path:'/:other(.*)*',component:{render:()=>null},meta:{outside:true}})
const inner=createRouter({history:createMemoryHistory(),routes})
const current=inner.currentRoute
const route={} as RouteLocationNormalizedLoaded
for(const key of Object.keys(START_LOCATION)) Object.defineProperty(route,key,{enumerable:true,get:()=>current.value[key as keyof RouteLocationNormalizedLoaded]})
provide(routerKey,inner)
provide(routeLocationKey,shallowReactive(route))
provide(routerViewLocationKey,current)
provide(viewDepthKey,0)
const failure=ref('')
const loaded=ref(false)
let disposed=false
const map=computed(()=>current.value.name==='cockpit'||current.value.meta.screen)
const nested=computed(()=>loaded.value && current.value.path!==inner.resolve(props.target).path)
inner.beforeEach(to=>{
  if(disposed)return false
  if(to.meta.outside){
    if(to.path==='/home/dashboard')emit('close')
    else if(to.path.startsWith('/desk/')||to.path.startsWith('/screen/'))void outer.push(to.fullPath)
    else failure.value='此功能暂时无法打开'
    return false
  }
  if(to.meta.module&&!canVisit(system.role,to.meta.module as ModuleKey)){
    failure.value='当前岗位无权访问此功能'
    return false
  }
  failure.value=''
  return true
})
inner.afterEach((to,from,err)=>{
  if(err||disposed)return
  if(props.target.startsWith('/home/tasks?') && from.path==='/home/tasks' && to.path===from.path && from.query.id && !to.query.id){
    emit('close')
    return
  }
  loaded.value=true
  if(!to.meta.feature)return
  const key='qingfeng:recent:'+system.role
  try{
    const prev=JSON.parse(sessionStorage.getItem(key)||'[]') as string[]
    sessionStorage.setItem(key,JSON.stringify([to.path,...prev.filter(x=>x!==to.path)].slice(0,6)))
  }catch{}
})
function load(){
  failure.value=''
  void inner.replace(props.target).catch(()=>{failure.value='加载失败，请重试'})
}
load()
onBeforeUnmount(()=>{disposed=true;inner.options.history.destroy()})
</script>
<template>
  <section class="desk-content" :class="{map}">
    <div v-if="failure" class="hint">{{failure}} <button @click="load">重试</button></div>
    <div v-else-if="!loaded" class="hint">正在加载…</div>
    <template v-else>
      <div v-if="nested" class="hint"><button @click="load">‹ 返回上级功能</button>　{{current.meta.title}}</div>
      <RouterView v-slot="{Component,route:page}">
        <component :is="Component" :key="String(page.name)" />
      </RouterView>
    </template>
  </section>
</template>
<style scoped>
.desk-content{min-width:0;max-width:100%}
.desk-content:not(.map){
  --text:var(--ink);--text-2:var(--ink-2);--text-3:var(--ink-3);--text-4:var(--ink-3);
  --red:var(--chrome);--red-600:var(--chrome-2);--red-700:var(--chrome);
  --red-50:var(--surface-2);--red-25:color-mix(in srgb,var(--surface-2) 65%,var(--surface));
  --red-line:var(--border);--focus:var(--chrome);--on-brand:var(--chrome-ink);
  --line:var(--border-soft);--line-2:var(--border);--surface-3:var(--surface-2);
  --cream:var(--surface-2);--cream-2:var(--bg);--soft-hover:var(--surface-2);
  --card-bg:var(--surface);--card-edge:inset 0 0 transparent;--card-border:var(--line);
  --shadow-1:var(--desk-shadow);--shadow-red:none;--table-head-rule:1px solid var(--line);
  --r-md:9px;--r-sm:6px;color:var(--ink)
}
.desk-content :deep(.page){gap:var(--desk-gap)}
.desk-content :deep(.ui-card-head){padding:18px 20px 0}
.desk-content :deep(.flush .ui-card-head){padding-bottom:15px}
.desk-content :deep(.ui-card-title h3){color:var(--chrome);font-size:16px;font-weight:650}
.desk-content :deep(.ui-card-dot){display:none}
.desk-content :deep(.ui-card-icon){border:none;border-radius:7px;width:32px;height:32px}
.desk-content :deep(.ui-tabs){border:none;background:var(--surface-2);gap:3px;border-radius:7px}
.desk-content :deep(.ui-tabs .tab.active){box-shadow:0 1px 4px #12333316}
.desk-content :deep(.record-filters){gap:14px;padding:16px 20px}
.desk-content :deep(.record-filters label){gap:6px}
.desk-content :deep(.record-filters :is(input,select)){min-height:37px}
.desk-content :deep(.tbl thead th){font-size:13px;padding-block:12px;color:var(--chrome);border-top:0}
.desk-content :deep(.tbl td){padding-block:14px;line-height:1.6}
.desk-content :deep(.ui-btn){font-weight:500}
.desk-content :deep(.ui-btn.v-primary){box-shadow:none}
@media(max-width:760px){.desk-content :deep(.ui-card-head),.desk-content :deep(.record-filters){padding:12px}}
.hint{padding:12px;color:var(--chrome);font-size:13px}
.hint button{color:var(--crimson);cursor:pointer}
.map{height:calc(100dvh - 190px);min-height:460px;overflow:hidden;position:relative}
.map :deep(.cmd-system){width:100%;height:100%;min-width:0}
.map :deep(.cmd-topbar),.map :deep(.cmd-rail),.map :deep(.county-footer),.map :deep(.cmd-footer){display:none!important}
@media(max-width:720px){
  .desk-content :deep(.ui-tabs){width:100%;flex-wrap:wrap}
  .desk-content :deep(.ui-tabs .tab){height:28px;padding:0 8px;font-size:12px}
  .desk-content :deep(.record-filters){gap:9px}
  .desk-content :deep(.record-filters label){max-width:100%;min-width:0}
  .desk-content :deep(.record-filters input){min-width:0}
  .desk-content :deep(.intake-grid),.desk-content :deep(.read-grid){grid-template-columns:minmax(0,1fr)}
}
</style>
