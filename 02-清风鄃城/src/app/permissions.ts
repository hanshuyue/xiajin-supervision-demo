import type { ModuleKey, RoleKey } from '@/types'

export const roles: Record<RoleKey, { name: string; user: string; modules: ModuleKey[]; actions: string[] }> = {
  leader: { name: '委领导 / 管理员', user: '管理员', modules: ['home', 'clues', 'supervision', 'inspection', 'bankflow', 'cases', 'archive', 'opinion', 'assistant', 'system'], actions: ['task', 'export', 'confirm', 'audit'] },
  xinfang: { name: '信访室', user: '信访专员', modules: ['home', 'clues', 'cases', 'opinion', 'assistant'], actions: ['task', 'export', 'confirm'] },
  jiandu: { name: '监督检查室', user: '监督专员', modules: ['home', 'clues', 'supervision', 'bankflow', 'archive', 'opinion', 'assistant'], actions: ['task', 'export', 'confirm'] },
  xuncha: { name: '巡察办', user: '巡察专员', modules: ['home', 'inspection', 'supervision', 'bankflow', 'opinion', 'assistant'], actions: ['task', 'export', 'confirm'] },
  shenli: { name: '案件审理室', user: '审理专员', modules: ['home', 'bankflow', 'cases', 'archive', 'assistant'], actions: ['export', 'confirm'] },
}
export const canVisit = (role: RoleKey, module: ModuleKey) => roles[role].modules.includes(module)
export const canDo = (role: RoleKey, action: string) => roles[role].actions.includes(action)

// 三个界面共用席位名称和职责。允许访问的业务模块仍由 roles 决定。
export const seats: {
  key: RoleKey; label: string; tag: string
  domains: string[]
}[] = [
  { key:'leader', label:'委领导', tag:'核查督办 · 催办与审批', domains:[] },
  { key:'xinfang', label:'信访室', tag:'受理分流 · 重复访与交办', domains:['信访线索','涉纪舆情'] },
  { key:'jiandu', label:'监督检查室', tag:'专项监督 · 资金穿透与核查', domains:['三资管理','惠民资金','工程招投标','公务支出'] },
  { key:'xuncha', label:'巡察办', tag:'巡察整改 · 复核与销号', domains:['巡察问题','三资管理','公务支出'] },
  { key:'shenli', label:'案件审理室', tag:'证据复核 · 案卷审理与终审', domains:['三资管理','工程招投标'] },
]
