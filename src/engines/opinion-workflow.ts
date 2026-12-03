import type { VerifyTask, TaskConclusion } from '@/types'

export type OpinionStage = '待研判' | '待交办' | '核查中' | '待复核' | '已办结' | '持续关注' | '非涉纪归档'
export interface OpinionWorkflow {
  stage: OpinionStage
  assignee?: string
  deadline?: string
  nextReview?: string
  feedback?: string
  materials?: string
  review?: string
  conclusion?: TaskConclusion
  history: { time: string; actor: string; action: string; note: string }[]
}

/** 旧记录按关联任务恢复进度；提交核查结果后进入复核，不能直接办结舆情。 */
export function opinionStage(workflow: OpinionWorkflow | undefined, action?: string, task?: VerifyTask): OpinionStage {
  if (workflow?.stage === '已办结' || workflow?.stage === '非涉纪归档') return workflow.stage
  if (workflow && workflow.stage !== '核查中') return workflow.stage
  if (task?.status === '已完成') return '待复核'
  if (workflow) return workflow.stage
  if (task) return '核查中'
  if (action === '非涉纪归档') return '非涉纪归档'
  if (action === '持续关注') return '持续关注'
  if (action === '转问题线索' || action === '建议澄清正名') return '待复核'
  if (action === '交办核查督办') return '核查中'
  return '待研判'
}

export function isFinished(stage: OpinionStage) { return stage === '已办结' || stage === '非涉纪归档' }

export function similarEventReason(a: { town: string; category: string; title: string; origin?: string; lastSeen: string }, b: typeof a): string | null {
  if (a.origin !== b.origin || a.town !== b.town || a.category !== b.category) return null
  if (Math.abs(Date.parse(a.lastSeen) - Date.parse(b.lastSeen)) > 7 * 86400000) return null
  const grams = (s: string) => new Set(s.replace(/[\s\p{P}\p{S}]/gu, '').match(/.{2}/gu) || [])
  const left = grams(a.title), right = grams(b.title)
  const shared = [...left].filter(x => right.has(x))
  if (shared.length < 2 || shared.length / Math.max(1, Math.min(left.size, right.size)) < 0.3) return null
  return `同属地、同领域、相隔不超过7天；标题共有「${shared.slice(0, 4).join('、')}」`
}
