import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'
import { modules } from './modules'
import { canVisit } from './permissions'
import { useSystemStore } from '@/stores/system'
import { useSessionStore } from '@/stores/session'
import type { ModuleKey } from '@/types'

const routes: RouteRecordRaw[] = [
  { path: '/login', name: 'login', component: () => import('./Login.vue'), meta: { title: '账号登录' } },
  { path: '/cockpit', name: 'cockpit', component: () => import('@/modules/home/Cockpit.vue'), meta: { title: '监督态势驾驶舱' } },
  { path: '/solemn', name: 'cockpit-solemn', component: () => import('@/modules/solemn/CockpitSolemn.vue'), meta: { title: '纪检典雅版 · 监督态势指挥屏' } },
  { path: '/solemn/workbench', name: 'workbench-solemn', component: () => import('@/modules/solemn/WorkbenchSolemn.vue'), meta: { title: '清风鄃城 · 执纪监督管理工作台' } },
  {
    path: '/solemn/app',
    component: () => import('@/modules/solemn/SolemnShell.vue'),
    children: [
      { path: '', redirect: '/solemn/workbench' },
      ...modules.flatMap(m => [
        { path: m.key, redirect: `/solemn/app/${m.key}/${m.features[0]!.key}` },
        ...m.features.map(f => ({ path: `${m.key}/${f.key}`, name: `solemn.${m.key}.${f.key}`, component: f.load, meta: { module: m.key, feature: f.key, title: `清风鄃城 · ${f.title}` } })),
      ]),
      { path: 'forbidden', name: 'solemn.forbidden', component: () => import('./Forbidden.vue'), meta: { title: '清风鄃城 · 无访问权限' } },
    ],
  },
  { path: '/cockpit:extra(.*)', redirect: '/cockpit' },
  {
    path: '/',
    component: () => import('./AppShell.vue'),
    children: [
      { path: '', redirect: '/cockpit' },
      { path: 'opinion/clarify', redirect: to => ({ path: '/opinion/reports', query: { ...to.query, kind: 'clarify' } }) },
      { path: 'outreach/opinion', redirect: '/opinion/overview' },
      { path: 'outreach/materials', redirect: '/archive/materials' },
      { path: 'outreach', redirect: '/opinion/overview' },
      { path: 'supervision/bankflow', redirect: to => to.query.id ? { path: '/bankflow/ledger', query: to.query } : to.query.batch ? { path: '/bankflow/graph', query: to.query } : { path: '/bankflow/batches', query: to.query } },
      ...modules.flatMap(m => [
        { path: m.key, redirect: `/${m.key}/${m.features[0]!.key}` },
        ...m.features.map(f => ({ path: `${m.key}/${f.key}`, name: `${m.key}.${f.key}`, component: f.load, meta: { module: m.key, feature: f.key, title: f.title } })),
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

const SOLEMN_AUTO_PREFIXES = ['/clues', '/supervision', '/inspection', '/bankflow', '/cases', '/archive', '/opinion', '/assistant', '/system', '/home/tasks', '/home/overview']

router.beforeEach(async (to, from) => {
  const session = useSessionStore()
  const signedIn = await session.checkSession()
  if (to.name === 'login') return signedIn ? { name: 'cockpit' } : true
  if (!signedIn) return {
    name: 'login',
    query: to.fullPath === '/cockpit' ? {} : { redirect: to.fullPath },
    replace: true,
  }
  // 彻底隔离两套系统：从第二套（/solemn*）内部点击公共组件或深层子页内链时，自动保留在 /solemn/app/* 外壳内
  if (from.path.startsWith('/solemn') && !to.path.startsWith('/solemn') && to.query.orig !== '1') {
    if (SOLEMN_AUTO_PREFIXES.some(p => to.path === p || to.path.startsWith(`${p}/`))) {
      return { path: `/solemn/app${to.path}`, query: to.query, replace: false }
    }
  }
  const module = to.meta.module as ModuleKey | undefined
  if (!module) return true
  const system = useSystemStore()
  if (!canVisit(system.role, module)) {
    return { name: to.path.startsWith('/solemn') ? 'solemn.forbidden' : 'forbidden', query: { from: to.fullPath } }
  }
  return true
})
router.afterEach(to => { document.title = `${to.meta.title || '工作台'} · 夏津县纪检监察智能监督平台` })
