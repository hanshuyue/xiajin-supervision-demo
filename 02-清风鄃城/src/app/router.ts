import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'
import { modules } from './modules'
import { canVisit, seats } from './permissions'
import { useSystemStore } from '@/stores/system'
import { useSessionStore } from '@/stores/session'
import type { ModuleKey } from '@/types'

export function loadCockpit() {
  return import('@/modules/solemn/CockpitSolemn.vue')
}

const routes: RouteRecordRaw[] = [
  { path: '/login', name: 'login', component: () => import('./Login.vue'), meta: { title: '账号登录' } },
  { path: '/cockpit', name: 'cockpit', component: loadCockpit, meta: { title: '全县监督驾驶舱' } },
  { path:'/desk/county', name:'county.workbench', component:()=>import('@/modules/solemn/WorkbenchSolemn.vue'), meta:{module:'home',desk:'county',title:'全县综合工作台'} },
  { path: '/home/dashboard', name: 'home.dashboard', redirect: to => ({path:'/desk/'+useSystemStore().role, query:to.query}) },
  ...seats.map(seat => ({
    path: '/screen/' + seat.key, name: 'screen.' + seat.key,
    component: loadCockpit,
    meta: { module:'home', screen:true, desk:seat.key, title:seat.label + '大屏' },
  })),
  ...seats.map(seat => ({
    path: '/desk/' + seat.key, name: 'desk.' + seat.key,
    component: () => import('@/modules/solemn/WorkbenchSolemn.vue'),
    meta: { module:'home', desk:seat.key, title:seat.label + '工作台' },
  })),
  { path: '/cockpit:extra(.*)', redirect: '/cockpit' },
  {
    path: '/',
    component: () => import('@/modules/solemn/SolemnShell.vue'),
    children: [
      { path: '', redirect: '/cockpit' },
      { path: 'opinion/clarify', redirect: to => ({ path: '/opinion/reports', query: { ...to.query, kind: 'clarify' } }) },
      { path: 'outreach/opinion', redirect: '/opinion/overview' },
      { path: 'outreach/materials', redirect: '/archive/materials' },
      { path: 'outreach', redirect: '/opinion/overview' },
      { path: 'supervision/bankflow', redirect: to => to.query.id ? { path: '/bankflow/ledger', query: to.query } : to.query.batch ? { path: '/bankflow/graph', query: to.query } : { path: '/bankflow/batches', query: to.query } },
      ...modules.flatMap(m => [
        { path: m.key, redirect: `/${m.key}/${m.features[0]!.key}` },
        ...m.features.filter(f => m.key !== "home" || f.key !== "dashboard").map(f => ({ path: `${m.key}/${f.key}`, name: `${m.key}.${f.key}`, component: f.load, meta: { module: m.key, feature: f.key, title: f.title } })),
      ]),
      { path: 'forbidden', name: 'forbidden', component: () => import('./Forbidden.vue'), meta: { title: '无访问权限' } },
    ],
  },
  { path: '/:pathMatch(.*)*', redirect: '/home/dashboard' },
]

export const router = createRouter({
  history: createWebHashHistory(),
  routes,
  scrollBehavior: (to, from, saved) => saved || (to.path === from.path ? undefined : { top: 0 }),
})

router.beforeEach(async to => {
  const session = useSessionStore()
  const signedIn = await session.checkSession()
  if (to.name === 'login') return signedIn ? { name: 'cockpit' } : true
  if (!signedIn) return {
    name: 'login',
    query: to.fullPath === '/cockpit' ? {} : { redirect: to.fullPath },
    replace: true,
  }
  const seat = seats.find(s => s.key === to.meta.desk)
  if (seat && useSystemStore().role !== seat.key) useSystemStore().setRole(seat.key)
  const module = to.meta.module as ModuleKey | undefined
  if (!module) return true
  const system = useSystemStore()
  if (!canVisit(system.role, module)) {
    return { name: 'forbidden', query: { from: to.fullPath } }
  }
  return true
})
router.afterEach(to => { document.title = `${to.meta.title || '工作台'} · 清风夏津 · 夏津县纪检监察智慧监督平台` })

// 只保存功能页路径，不保存检索词、姓名、案号或其他查询参数。
router.afterEach((to, _from, failure) => {
  if (failure || to.meta.desk || !to.meta.module || to.path === '/home/dashboard') return
  const key = 'qingfeng:recent:' + useSystemStore().role
  try {
    const prev = JSON.parse(sessionStorage.getItem(key) || '[]') as string[]
    sessionStorage.setItem(key, JSON.stringify([to.path, ...prev.filter(p => p !== to.path)].slice(0, 6)))
  } catch { /* 浏览器限制存储时仍可正常导航 */ }
})
