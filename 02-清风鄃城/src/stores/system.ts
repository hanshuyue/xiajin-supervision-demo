import { computed } from 'vue'
import { defineStore } from 'pinia'
import type { AuditEntry, DirectiveRecord, ModuleKey, RoleKey, UrgeRecord, VerifyTask } from '@/types'
import { roles, canDo } from '@/app/permissions'
import { nowText, persisted, resetAll, today, uid } from './persist'
import { addDays } from '@/engines/deadline'
import { seedTasks, seedAudit } from '@/mock/system'
import { showCode } from '@/app/code'
import { registerSearch } from '@/app/search'

export const useSystemStore = defineStore('system', () => {
  const role = persisted<RoleKey>('role', () => 'leader')
  const audit = persisted<AuditEntry[]>('audit', () => seedAudit())
  const tasks = persisted<VerifyTask[]>('tasks', () => seedTasks())
  const urges = persisted<Record<string, UrgeRecord>>('urges', () => ({}))
  const directives = persisted<Record<string, DirectiveRecord[]>>('directives', () => ({}))
  registerSearch(() => tasks.value.map(t => ({ id: t.id, title: `${t.title} · ${t.assignee} · ${t.status}`, type: '核查任务', to: `/home/tasks?id=${encodeURIComponent(t.id)}` })))
  const user = computed(() => roles[role.value].user)

  /** 保证同日审计日志时间单调递增，避免演示基准日叠加实时钟点造成倒序。 */
  function nextAuditTime() {
    const base = nowText()
    const head = audit.value[0]?.time
    if (!head || head.slice(0, 10) !== base.slice(0, 10) || base > head) return base
    const [hh, mm] = head.slice(11, 16).split(':').map(Number)
    const total = Math.min(23 * 60 + 59, (hh || 0) * 60 + (mm || 0) + 1)
    return `${base.slice(0, 10)} ${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
  }

  function log(module: ModuleKey, action: AuditEntry['action'], target: string, detail = '', actorOverride?: string) {
    audit.value.unshift({ id: uid('AU'), time: nextAuditTime(), role: role.value, user: actorOverride || user.value, action, target: showCode(target), detail, module })
    if (audit.value.length > 400) audit.value.length = 400
  }

  function urgeTarget(id: string, opts: { module: ModuleKey; targetLabel: string; assignee: string; overdueDays?: number }) {
    const prev = urges.value[id]
    const time = nextAuditTime()
    const escalated = (opts.overdueDays ?? 0) >= 7
      ? '超期≥7天 · 已抄送分管副书记'
      : (opts.overdueDays ?? 0) >= 3
        ? '超期≥3天 · 已抄送业务室主任'
        : prev?.escalated
    const next: UrgeRecord = {
      count: (prev?.count || 0) + 1,
      lastAt: time,
      lastBy: user.value,
      assignee: opts.assignee,
      escalated,
    }
    urges.value[id] = next
    log(opts.module, '流转', id, `第 ${next.count} 次催办「${opts.assignee}」办理「${opts.targetLabel}」${escalated ? `（${escalated}）` : ''}`)
    return next
  }

  function addDirective(targetId: string, opts: { module: ModuleKey; targetLabel: string; text: string }) {
    const text = opts.text.trim()
    if (!text) return null
    const time = nextAuditTime()
    const rec: DirectiveRecord = { id: uid('DR'), targetId, text, time, user: roles[role.value].name }
    directives.value[targetId] = [rec, ...(directives.value[targetId] || [])]
    log(opts.module, '确认', targetId, `领导批示留痕（${opts.targetLabel}）：${text}`)
    return rec
  }

  function replyDirective(targetId: string, directiveId: string, replyText: string) {
    const list = directives.value[targetId]
    const rec = list?.find(d => d.id === directiveId)
    const text = replyText.trim()
    if (!rec || !text) return
    rec.reply = text
    rec.replyAt = nextAuditTime()
    rec.replyBy = user.value
    log('home', '流转', targetId, `承办人回传批示进展：${text}`)
  }

  function urgeOf(id: string, sourceId?: string): UrgeRecord | undefined {
    return urges.value[id] || (sourceId ? urges.value[sourceId] : undefined)
  }

  function directivesFor(id: string, sourceId?: string): DirectiveRecord[] {
    const a = directives.value[id] || []
    const b = sourceId && sourceId !== id ? (directives.value[sourceId] || []) : []
    return [...a, ...b]
  }
  const can = (action: string) => canDo(role.value, action)
  function taskFor(sourceId: string) { return tasks.value.find(t => t.sourceId === sourceId) }
  /** 人工确认后生成核查任务；同一来源只生成一次。 */
  function createTask(input: Omit<VerifyTask, 'id' | 'status' | 'createdAt'>) {
    const existing = taskFor(input.sourceId)
    if (existing) return existing
    const task: VerifyTask = { ...input, id: `HC-2026-${String(tasks.value.length + 101).padStart(3, '0')}`, status: '处理中', createdAt: nowText() }
    tasks.value.unshift(task)
    log(input.module, '流转', task.id, `人工确认疑点并生成核查任务：${task.title}`)
    return task
  }
  const canApproveTask = computed(() => ['leader', 'shenli', 'jiandu'].includes(role.value))
  const pendingReviews = computed(() => tasks.value.filter(t => t.review?.state === '待终审'))
  function completeTask(id: string, result: string, opts: { conclusion: NonNullable<VerifyTask['conclusion']>; attachments: string[]; escalatedTo?: string }) {
    const task = tasks.value.find(t => t.id === id)
    const attachments = [...new Set(opts?.attachments?.map(name => name.trim()).filter(Boolean))]
    if (!task || task.status !== '处理中' || task.review?.state === '待终审' || !result.trim()
      || !attachments.length || !['属实','部分属实','失实'].includes(opts?.conclusion)) return false
    if (task.review) (task.reviewHistory ??= []).push(task.review)
    task.review = { state: '待终审', result: result.trim(), conclusion: opts.conclusion, attachments,
      submittedBy: user.value, submittedAt: nowText() }
    if (!canApproveTask.value) {
      log(task.module, '流转', id, '核查材料已提交终审，佐证 ' + attachments.length + ' 项')
      return true
    }
    if (opts.escalatedTo) task.escalatedTo = opts.escalatedTo
    return reviewTask(id, true)
  }
  function reviewTask(id: string, approve: boolean, reason = '') {
    const task = tasks.value.find(t => t.id === id)
    const review = task?.review
    if (!canApproveTask.value || !task || task.status !== '处理中' || review?.state !== '待终审') return false
    if (!approve && !reason.trim()) return false
    review.reviewedBy = user.value
    review.reviewedAt = nowText()
    if (!approve) {
      review.state = '退回补充'
      review.reason = reason.trim()
      log(task.module, '修改', id, '退回补充：' + review.reason)
      return true
    }
    review.state = '已通过'
    task.status = '已完成'
    task.completedAt = review.reviewedAt
    task.result = review.result
    task.conclusion = review.conclusion
    task.attachments = [...review.attachments]
    log(task.module, '确认', id, '人工完成核查【' + task.conclusion + '】：' + task.result)
    return true
  }
  function escalateTask(id: string, target: string) {
    const task = tasks.value.find(t => t.id === id)
    if (!task) return
    task.escalatedTo = target
    log(task.module, '流转', task.id, `核查任务后续处置流转至「${target}」`)
  }
  function extendTaskDeadline(id: string, days = 7) {
    const task = tasks.value.find(t => t.id === id)
    if (!canApproveTask.value || !task || task.status === '已完成') return
    const base = task.deadline < today() ? today() : task.deadline
    const next = addDays(base, days)
    task.deadline = next
    log(task.module, '流转', task.id, `经审批同意核查期限延长 ${days} 日，新限期 ${next}`)
    return next
  }
  const overdue = computed(() => tasks.value.filter(t => t.status === '处理中' && t.deadline < today()))
  function setRole(next: RoleKey) {
    const prevName = roles[role.value].name
    role.value = next
    log('system', '查看', roles[next].name, `由「${prevName}」切换业务查看视角至「${roles[next].name}」`, '管理员')
  }
  function reset() { resetAll(); log('system', '重置', '业务数据', '恢复初始样例数据', '管理员') }
  return {
    role, audit, tasks, urges, directives, user, log, can,
    taskFor, createTask, completeTask, reviewTask, pendingReviews, canApproveTask, escalateTask, extendTaskDeadline,
    urgeTarget, addDirective, replyDirective, urgeOf, directivesFor,
    overdue, setRole, reset,
  }
})
