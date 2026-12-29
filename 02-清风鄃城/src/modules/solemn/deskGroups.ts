import type {RoleKey} from '@/types'
type Group = [name:string, paths:string[]]
export const groups: Record<RoleKey,Group[]> = {
  leader:[
    ['督办与跟踪',['home/tasks','clues/ledger','inspection/rectify']],
    ['监督研判',['supervision/campaign','supervision/riskmap','opinion/overview','opinion/reports']],
    ['队伍与档案',['archive/records','archive/tags','archive/materials']],
    ['系统管理',['system/roles','system/integration','system/deploy','system/audit']],
  ],
  xinfang:[
    ['信访受理',['clues/intake','clues/dedupe','clues/grading']],
    ['线索研判',['clues/graph','clues/ledger','clues/linkage']],
    ['舆情处置',['opinion/alerts','opinion/topics','opinion/reports']],
  ],
  jiandu:[
    ['专项监督',['supervision/assets','supervision/subsidy','supervision/procurement','supervision/expense']],
    ['资金穿透',['bankflow/batches','bankflow/graph','bankflow/ledger','bankflow/agent']],
    ['核查与整治',['home/tasks','supervision/campaign','supervision/riskmap']],
    ['廉政档案',['archive/records','archive/tags','archive/materials']],
  ],
  xuncha:[
    ['巡察准备',['inspection/reading','supervision/riskmap','opinion/overview']],
    ['问题核查',['inspection/issues','supervision/assets','supervision/expense','bankflow/ledger']],
    ['整改督办',['inspection/rectify','home/tasks']],
  ],
  shenli:[
    ['案卷审查',['cases/extract','cases/evidence','cases/qa']],
    ['证据核实',['bankflow/batches','bankflow/graph','bankflow/ledger']],
    ['文书与类案',['cases/draft','cases/similar']],
    ['以案促改',['archive/records','archive/materials']],
  ],
}
