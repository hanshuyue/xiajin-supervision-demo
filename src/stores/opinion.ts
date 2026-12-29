import { computed } from 'vue'
import { defineStore } from 'pinia'
import {
  keywordGroupsSeed,
  mediaSources,
  opinionPostsSeed,
  sourceById,
  topicSeeds,
  type AcceptanceTag,
  type KeywordGroup,
  type MediaSourceId,
  type OpinionCategory,
  type OpinionPost,
  type OpinionTopicSeed,
} from '@/mock/opinion'
import {
  analyzeSimulatedPost,
  build14DaySeries,
  buildReportData,
  findCrossMatches,
  isHistoricalTopic,
  matchKeywords,
  type CrossMatch,
  type CrossSourcePool,
  type OpinionReport,
  type ReportKind,
} from '@/engines/opinion'
import { townName, towns } from '@/mock/geo'
import { collectionPlatforms, type CollectedPost } from '@/types/opinion-collection'
import { safeCollectedUrl } from '@/engines/opinion-collection'
import { registerSearch } from '@/app/search'
import { registerRisk } from './risk'
import { nowText, persisted, today, uid } from './persist'
import { useSystemStore } from './system'
import { useCluesStore } from './clues'
import { useSupervisionStore } from './supervision'
import { useInspectionStore } from './inspection'
import { useArchiveStore } from './outreach'
import { useBankFlowStore } from './bankflow'
import type { RiskLevel, TaskConclusion } from '@/types'
import { opinionStage, isFinished, similarEventReason, type OpinionWorkflow, type OpinionStage } from '@/engines/opinion-workflow'
import { ref } from 'vue'

export type DispositionAction = '转问题线索' | '交办核查督办' | '建议澄清正名' | '非涉纪归档' | '持续关注'

export interface TopicDisposition {
  action: DispositionAction
  time: string
  actor: string
  note: string
  archivedReasonType?: string
  clueId?: string
  taskId?: string
  clarifyId?: string
}

export interface TopicOverride {
  title?: string
  level?: RiskLevel | 'info'
  mergedInto?: string
  reason?: string
  updatedAt?: string
  actor?: string
}

export interface PostOverride {
  acceptance?: AcceptanceTag
  category?: OpinionCategory
  topicId?: string
  actor: string
  time: string
}

export interface EnrichedPost extends OpinionPost {
  townName: string
  sourceName: string
  sourceShort: string
  matchedWords: string[]
  matchedGroups: string[]
  effectiveTopicId: string
  effectiveAcceptance: AcceptanceTag
  effectiveCategory: OpinionCategory
  manualTagged: boolean
}

export interface EnrichedTopic {
  stage: OpinionStage
  workflow?: OpinionWorkflow
  overdue: boolean
  origin?: 'collected'
  id: string
  title: string
  originalTitle: string
  summary: string
  category: OpinionCategory
  acceptance: AcceptanceTag
  level: RiskLevel | 'info'
  town: string
  townName: string
  village?: string
  firstSeen: string
  lastSeen: string
  historical: boolean
  posts: EnrichedPost[]
  postCount: number
  repostCount: number
  platformIds: MediaSourceId[]
  platformCount: number
  snapshotCount: number
  commentCount: number
  primaryPost: EnrichedPost
  entities: { people: string[]; villages: string[]; codes: string[]; companies: string[] }
  crossMatches: CrossMatch[]
  disposition?: TopicDisposition
  statusBucket: 'pending' | 'handled' | 'historical'
  statusText: string
  override?: TopicOverride
}

export interface KeywordAuditItem {
  id: string
  time: string
  actor: string
  groupName: string
  detail: string
}

export const useOpinionStore = defineStore('opinion', () => {
  const system = useSystemStore()
  const clues = useCluesStore()
  const sup = useSupervisionStore()
  const insp = useInspectionStore()
  const archive = useArchiveStore()
  const bankflow = useBankFlowStore()

  const addedPosts = persisted<OpinionPost[]>('opinion.addedPosts', () => [])
  const addedTopics = persisted<OpinionTopicSeed[]>('opinion.addedTopics', () => [])
  const keywordGroups = persisted<KeywordGroup[]>('opinion.keywords', () => JSON.parse(JSON.stringify(keywordGroupsSeed)))
  const dispositions = persisted<Record<string, TopicDisposition>>('opinion.dispositions', () => {
    const seed: Record<string, TopicDisposition> = {}
    for (const t of topicSeeds) {
      if (t.seedDisposition) seed[t.id] = { ...t.seedDisposition }
    }
    return seed
  })
  const topicOverrides = persisted<Record<string, TopicOverride>>('opinion.topicOverrides', () => ({}))
  const postOverrides = persisted<Record<string, PostOverride>>('opinion.postOverrides', () => ({}))
  const keywordLogs = persisted<KeywordAuditItem[]>('opinion.kwLogs', () => [
    { id: 'KWL-01', time: '2026-11-05 09:20', actor: '监督专员', groupName: '校园餐与民生救助词包', detail: '新增重点监测词「配送价」「陪餐」' },
    { id: 'KWL-02', time: '2026-11-03 16:05', actor: '管理员', groupName: '农村集体“三资”监管词包', detail: '新增噪词排除「房屋中介」「个人出租」' },
  ])
  const savedReports = persisted<OpinionReport[]>('opinion.reports', () => [])
  const reportLlmDrafts = persisted<Record<string, string>>('opinion.reportDrafts', () => ({}))
  const workflows = persisted<Record<string, OpinionWorkflow>>('opinion.workflows', () => ({}))
  const dataScope = persisted<'auto' | 'demo' | 'collected'>('opinion.scope', () => 'auto')
  const hasCollected = computed(() => addedPosts.value.some(p => p.collection))
  const usingCollected = computed(() => dataScope.value === 'collected' || (dataScope.value === 'auto' && hasCollected.value))
  const reportFrom = ref(''), reportTo = ref('')
  // 真实记录保留真实日期；首次导入后，舆情统计切换至北京时间，不改动其他演示模块的日期。
  const referenceDate = computed(() => usingCollected.value
    ? new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' }) : today())
  const opinionNow = () => usingCollected.value ? new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }) : nowText()

  /** 主站实时跨库数据池 */
  const crossPool = computed<CrossSourcePool>(() => ({
    clues: clues.list
      .filter(c => !c.state.invalid && !c.state.mergedInto)
      .map(c => ({
        id: c.id,
        content: c.content,
        town: c.town,
        village: c.village,
        accused: c.parsed.fields.accused.value,
        issue: c.parsed.fields.issue.value,
        codes: c.parsed.codes,
        receivedAt: c.receivedAt,
        level: c.grading.level,
      })),
    findings: sup.all.map(f => ({
      id: f.id,
      feature: f.feature,
      rule: f.rule,
      title: f.title,
      subject: f.subject,
      town: f.town,
      level: f.level,
      evidenceText: f.evidence.map(e => e.value).join(' '),
    })),
    inspDocs: insp.docs.map(d => ({
      id: d.id,
      title: d.title,
      target: d.target,
      excerpt: d.text.slice(0, 120),
    })),
    cadres: archive.list.map(c => ({
      id: c.id,
      name: c.name,
      title: c.title,
      unit: c.unit,
      town: c.town,
      openCount: c.records.filter(r => r.open).length,
      cleanNote: '个人事项与经济责任审计均未见异常（客观归集）',
    })),
    bankHits: bankflow.allAlertTransactions.map(({ batch, tx }) => ({
      id: tx.id,
      subject: batch.subjectName,
      counterparty: tx.counterparty,
      amount: tx.amount,
      summary: tx.summary,
    })),
  }))

  /** 解析合并链条后的最终归属话题 ID */
  function resolveTopicId(id: string): string {
    let cur = id
    const seen = new Set<string>()
    while (topicOverrides.value[cur]?.mergedInto && !seen.has(cur)) {
      seen.add(cur)
      cur = topicOverrides.value[cur]!.mergedInto!
    }
    return cur
  }

  /** 全部公开舆情帖文（实时叠加词包命中与人工标签纠偏） */
  const posts = computed<EnrichedPost[]>(() => {
    const raw = [...addedPosts.value, ...opinionPostsSeed].filter(p => usingCollected.value ? Boolean(p.collection) : !p.collection)
    return raw
      .map(p => {
        const ov = postOverrides.value[p.id]
        const hits = matchKeywords(`${p.title} ${p.content} ${p.originalContent || ''}`, keywordGroups.value)
        const src = sourceById(p.sourceId)
        const effectiveTopicId = resolveTopicId(ov?.topicId || p.topicId)
        return {
          ...p,
          townName: townName(p.town),
          sourceName: src.name,
          sourceShort: src.short,
          matchedWords: [...new Set(hits.flatMap(h => h.words))],
          matchedGroups: hits.map(h => h.groupName),
          effectiveTopicId,
          effectiveAcceptance: ov?.acceptance || p.acceptance,
          effectiveCategory: ov?.category || p.category,
          manualTagged: Boolean(ov),
        }
      })
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
  })

  /** 全部活跃与历史话题（含合并后重新聚合、跨库印证与三态分桶） */
  const topics = computed<EnrichedTopic[]>(() => {
    const seeds = [...addedTopics.value, ...topicSeeds]
    const out: EnrichedTopic[] = []
    for (const seed of seeds) {
      const ov = topicOverrides.value[seed.id]
      if (ov?.mergedInto) continue
      const members = posts.value.filter(p => p.effectiveTopicId === seed.id)
      if (!members.length) continue
      const sortedAsc = [...members].sort((a, b) => a.publishedAt.localeCompare(b.publishedAt))
      const firstSeen = sortedAsc[0]!.publishedAt.slice(0, 10)
      const lastSeen = sortedAsc[sortedAsc.length - 1]!.publishedAt.slice(0, 10)
      const platformIds = [...new Set(members.map(m => m.sourceId))]
      const repostCount = members.reduce((s, m) => s + m.reposts.length, 0)
      const snapshotCount = members.filter(m => m.evidenceStatus.startsWith('已')).length
      const commentCount = members.reduce((s, m) => s + m.comments.length, 0)
      const primaryPost = [...members].sort((a, b) => {
        const sa = (a.evidenceStatus.startsWith('已') ? 5000 : 0) + a.engagement.reads
        const sb = (b.evidenceStatus.startsWith('已') ? 5000 : 0) + b.engagement.reads
        return sb - sa
      })[0]!

      const entities = {
        people: [...new Set([...seed.entities.people, ...members.flatMap(m => m.entities.people)])],
        villages: [...new Set([...seed.entities.villages, ...members.flatMap(m => m.entities.villages)])],
        codes: [...new Set([...seed.entities.codes, ...members.flatMap(m => m.entities.codes)])],
        companies: [...new Set([...seed.entities.companies, ...members.flatMap(m => m.entities.companies)])],
      }
      const crossMatches = seed.origin === 'collected' ? [] : findCrossMatches(entities, seed.town, crossPool.value)
      const disp = dispositions.value[seed.id]
      const linkedTask = system.tasks.find(t => t.id === disp?.taskId)
      const stage = opinionStage(workflows.value[seed.id], disp?.action, linkedTask)
      const historical = isFinished(stage) && isHistoricalTopic(lastSeen, referenceDate.value)
      const statusBucket: EnrichedTopic['statusBucket'] = historical
        ? 'historical'
        : isFinished(stage)
          ? 'handled'
          : 'pending'

      const statusText = `${stage}${disp?.clueId ? `（${disp.clueId}）` : disp?.taskId ? `（${disp.taskId}）` : ''}`

      out.push({
        stage, workflow: workflows.value[seed.id],
        overdue: !isFinished(stage) && Boolean((stage === '持续关注' ? workflows.value[seed.id]?.nextReview : linkedTask?.deadline || workflows.value[seed.id]?.deadline) && (stage === '持续关注' ? workflows.value[seed.id]?.nextReview! : linkedTask?.deadline || workflows.value[seed.id]?.deadline!) < referenceDate.value),
        origin: seed.origin,
        id: seed.id,
        title: ov?.title || seed.title,
        originalTitle: seed.title,
        summary: seed.summary,
        category: seed.category,
        acceptance: seed.acceptance,
        level: ov?.level || seed.baseLevel,
        town: seed.town,
        townName: townName(seed.town),
        village: seed.village,
        firstSeen,
        lastSeen,
        historical,
        posts: members,
        postCount: members.length,
        repostCount,
        platformIds,
        platformCount: platformIds.length,
        snapshotCount,
        commentCount,
        primaryPost,
        entities,
        crossMatches,
        disposition: disp,
        statusBucket,
        statusText,
        override: ov,
      })
    }
    const order = { high: 0, mid: 1, low: 2, info: 3 }
    return out.sort((a, b) => (order[a.level] - order[b.level]) || b.lastSeen.localeCompare(a.lastSeen))
  })

  const postById = (id: string) => posts.value.find(p => p.id === id)
  const topicById = (id: string) => topics.value.find(t => t.id === resolveTopicId(id))

  /** 单条帖文的跨库印证 */
  function postCrossMatches(post: EnrichedPost): CrossMatch[] {
    if (post.collection) return []
    return findCrossMatches(post.entities, post.town, crossPool.value)
  }

  /** 近 14 日活跃统计与一句话态势结论 */
  const recentPosts = computed(() => posts.value.filter(p => {
    const day = p.publishedAt.slice(0, 10)
    const age = (new Date(`${referenceDate.value}T00:00:00+08:00`).getTime() - new Date(`${day}T00:00:00+08:00`).getTime()) / 86400000
    return age >= 0 && age < 14
  }))
  const activeTopics = computed(() => topics.value.filter(t => !t.historical))
  const pendingTopics = computed(() => topics.value.filter(t => t.stage === '待研判' || t.stage === '待交办'))
  const processingTopics = computed(() => topics.value.filter(t => t.stage === '核查中'))
  const reviewTopics = computed(() => topics.value.filter(t => t.stage === '待复核'))
  const overdueTopics = computed(() => topics.value.filter(t => t.overdue))
  const todayTopics = computed(() => topics.value.filter(t => t.firstSeen === referenceDate.value))
  const handledTopics = computed(() => topics.value.filter(t => t.statusBucket === 'handled'))
  const historicalTopics = computed(() => topics.value.filter(t => t.statusBucket === 'historical'))
  const highPendingCount = computed(() => pendingTopics.value.filter(t => t.level === 'high').length)
  const midPendingCount = computed(() => pendingTopics.value.filter(t => t.level === 'mid').length)
  const crossMatchedTopics = computed(() => activeTopics.value.filter(t => t.crossMatches.length > 0))
  const snapshotPosts = computed(() => posts.value.filter(p => p.evidenceStatus.startsWith('已')))
  const series14d = computed(() => build14DaySeries(recentPosts.value, referenceDate.value))

  const headline = computed(() => {
    if (posts.value.some(p => p.collection)) {
      const collected = topics.value.filter(t => t.origin === 'collected')
      return `已导入 ${collected.length} 个公开采集话题，其中 ${collected.filter(t => t.statusBucket === 'pending').length} 个待人工研判；采集按任务手动执行，属地与反映事项均须核实。`
    }
    const clarifyReady = pendingTopics.value.filter(t => t.category === '涉纪不实传言').length
    if (!pendingTopics.value.length) {
      return `近 14 日属地公开监测平稳，${activeTopics.value.length} 个活跃话题均已完成人工研判分流，系统持续保持公开渠道巡检。`
    }
    const otherPendingCount = Math.max(0, pendingTopics.value.length - highPendingCount.value - midPendingCount.value)
    const levelBreakdown = [
      `红色 ${highPendingCount.value}`,
      `橙色 ${midPendingCount.value}`,
      ...(otherPendingCount > 0 ? [`一般 ${otherPendingCount}`] : []),
    ].join(' · ')
    return `近 14 日汇集属地公开信息 ${recentPosts.value.length} 条，聚类 ${activeTopics.value.length} 个活跃话题（${crossMatchedTopics.value.length} 项已与信访/监督库自动印证）；现有 ${pendingTopics.value.length} 项待研判（${levelBreakdown}）${clarifyReady ? `，另有 ${clarifyReady} 起疑似不实传言具备核实澄清条件` : ''}。`
  })

  // ───────── 四大人工分流闭环动作（全部真写库 + 审计留痕） ─────────

  function recordWorkflow(topicId: string, stage: OpinionStage, action: string, note: string, patch: Partial<OpinionWorkflow> = {}) {
    const topic = topicById(topicId)
    if (!topic) return false
    const time = topic.origin === 'collected' ? new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }) : nowText()
    const old = workflows.value[topicId]
    workflows.value[topicId] = { ...old, ...patch, stage, history: [...(old?.history || []), { time, actor: system.user, action, note }] }
    system.log('opinion', '确认', topic.title, `${action}：${note}`)
    return true
  }

  function prepareAssignment(topicId: string, note: string) {
    const topic = topicById(topicId)
    if (!topic || topic.stage !== '待研判' || !note.trim()) return false
    return recordWorkflow(topicId, '待交办', '完成初步研判', note.trim())
  }

  function submitFeedback(topicId: string, feedback: string, materials: string, conclusion: TaskConclusion) {
    const topic = topicById(topicId)
    if (!topic || topic.stage !== '核查中' || feedback.trim().length < 10 || !materials.trim() || !['属实', '部分属实', '失实'].includes(conclusion)) return false
    const task = system.tasks.find(t => t.id === topic.disposition?.taskId)
    if (task && task.status !== '已完成') system.completeTask(task.id, feedback.trim(), { conclusion, attachments: [materials.trim()] })
    return recordWorkflow(topicId, '待复核', '提交核查反馈', feedback.trim(), { feedback: feedback.trim(), materials: materials.trim(), conclusion })
  }

  function reviewTopic(topicId: string, approved: boolean, note: string) {
    if (!system.can('confirm')) return false
    const topic = topicById(topicId)
    if (!topic || topic.stage !== '待复核' || note.trim().length < 5) return false
    const task = system.tasks.find(t => t.id === topic.disposition?.taskId)
    // 没有核查材料的转线索/澄清建议，不能直接作为已办结舆情。
    if (approved && !topic.workflow?.feedback && !task?.result) return false
    if (!approved && task) { task.status = '处理中'; task.completedAt = undefined }
    return recordWorkflow(topicId, approved ? '已办结' : task ? '核查中' : '待交办', approved ? '复核办结' : '退回补充', note.trim(), { review: note.trim() })
  }

  function mergeCandidates(topicId: string) {
    const topic = topicById(topicId)
    if (!topic) return []
    return topics.value.filter(t => t.id !== topic.id && !isFinished(t.stage)).flatMap(t => {
      const reason = similarEventReason(topic, t)
      return reason ? [{ id: t.id, title: t.title, reason }] : []
    }).slice(0, 5)
  }

  function undoMerge(sourceId: string) {
    const override = topicOverrides.value[sourceId]
    if (!override?.mergedInto) return false
    const targetId = override.mergedInto
    delete override.mergedInto
    recordWorkflow(sourceId, workflows.value[sourceId]?.stage || '待研判', '撤销事件归并', `恢复独立事件，原目标 ${targetId}`)
    return true
  }

  function transferToClue(topicId: string, payload: { accused: string; issue: string; content: string; note: string }) {
    const t = topicById(topicId)
    if (!t) return null
    if (t.disposition?.clueId) return t.disposition.clueId
    const clueId = clues.register(
      {
        channel: '舆情转办',
        receivedAt: t.origin === 'collected' ? referenceDate.value : today(),
        town: t.town,
        village: t.village || '村居待核实',
        reporter: `公开舆情研判转办 · ${t.id}`,
        content: payload.content.trim(),
      },
      {
        ...(payload.accused.trim() ? { accused: payload.accused.trim() } : {}),
        ...(payload.issue.trim() ? { issue: payload.issue.trim() } : {}),
      },
    )
    dispositions.value[t.id] = {
      ...dispositions.value[t.id],
      action: '转问题线索',
      time: nowText(),
      actor: system.user,
      note: payload.note.trim() || `经人工研判涉纪要素较明确，已转信访线索库（${clueId}）按程序办理`,
      clueId,
    }
    system.log('opinion', '流转', `${t.title}`, `拟转问题线索入库 ${clueId}（来源：舆情转办）`)
    recordWorkflow(t.id, '待交办', '转问题线索', `已关联 ${clueId}，继续跟踪核查办理`)
    return clueId
  }

  function createVerifyTask(topicId: string, payload: { assignee: string; deadline: string; note: string }) {
    const t = topicById(topicId)
    if (!t) return null
    if (!payload.assignee.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(payload.deadline) || payload.deadline < referenceDate.value || !payload.note.trim()) return null
    const task = system.createTask({
      title: `核查舆情苗头：${t.title}`,
      module: 'opinion',
      feature: 'alerts',
      sourceId: t.id,
      sourceLabel: `涉纪舆情 · ${t.townName}${t.village || ''}`,
      level: t.level === 'info' ? 'low' : t.level,
      assignee: payload.assignee,
      deadline: payload.deadline,
    })
    dispositions.value[t.id] = {
      ...dispositions.value[t.id],
      action: '交办核查督办',
      time: nowText(),
      actor: system.user,
      note: payload.note.trim() || `已交办 ${payload.assignee} 开展核查督办（${task.id}）`,
      taskId: task.id,
    }
    if (task.status !== '已完成') { task.assignee = payload.assignee; task.deadline = payload.deadline }
    recordWorkflow(t.id, task.status === '已完成' ? '待复核' : '核查中', '交办核查', payload.note, { assignee: task.assignee, deadline: task.deadline })
    return task
  }

  function proposeClarification(topicId: string, payload: { targetName: string; basis: string; scope: string }) {
    const t = topicById(topicId)
    if (!t) return null
    const clarifyId = `CQ-${today().slice(0, 4)}-${String(Object.values(dispositions.value).filter(d => d.clarifyId).length + 11).padStart(3, '0')}`
    dispositions.value[t.id] = {
      ...dispositions.value[t.id],
      action: '建议澄清正名',
      time: nowText(),
      actor: system.user,
      note: `对象：${payload.targetName}；范围：${payload.scope}；依据：${payload.basis.trim()}`,
      clarifyId,
    }
    system.log('opinion', '生成', `${t.title}`, `形成澄清正名建议单 ${clarifyId}（对象：${payload.targetName}，须按程序审批实施）`)
    recordWorkflow(t.id, '待复核', '形成澄清建议', payload.basis)
    return clarifyId
  }

  function archiveNonDiscipline(topicId: string, reasonType: string, reason: string) {
    const t = topicById(topicId)
    if (!t) return false
    if (reason.trim().length < 10) return false
    dispositions.value[t.id] = {
      ...dispositions.value[t.id],
      action: '非涉纪归档',
      time: nowText(),
      actor: system.user,
      archivedReasonType: reasonType,
      note: `【${reasonType}】${reason.trim()}`,
    }
    system.log('opinion', '确认', `${t.title}`, `非涉纪归档（${reasonType}）：${reason.trim()}`)
    recordWorkflow(t.id, '非涉纪归档', '人工归档', reason.trim())
    return true
  }

  function markFollowUp(topicId: string, note: string, nextReview: string) {
    const t = topicById(topicId)
    if (!t || !note.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(nextReview) || nextReview < referenceDate.value) return false
    dispositions.value[t.id] = {
      ...dispositions.value[t.id],
      action: '持续关注',
      time: nowText(),
      actor: system.user,
      note: note.trim() || '继续跟踪公开平台动态，视发酵情况再行研判',
    }
    system.log('opinion', '确认', t.title, `标记持续关注：${note.trim() || '保持监测'}`)
    return recordWorkflow(t.id, '持续关注', '设定复查', note.trim(), { nextReview })
  }

  function reopenTopic(topicId: string) {
    const t = topicById(topicId)
    if (!t) return
    const task = system.tasks.find(task => task.id === t.disposition?.taskId)
    if (task) { task.status = '处理中'; task.completedAt = undefined }
    recordWorkflow(t.id, '待研判', '重新研判', '保留原有关联记录，重新进入待研判队列')
    system.log('opinion', '修改', t.title, '恢复为待研判状态')
  }

  // ───────── 话题人工纠偏与单帖人工纠偏 ─────────

  function editTopic(topicId: string, patch: { title?: string; level?: RiskLevel | 'info'; reason: string }) {
    const t = topicById(topicId)
    if (!t) return
    topicOverrides.value[t.id] = {
      ...topicOverrides.value[t.id],
      ...(patch.title?.trim() ? { title: patch.title.trim() } : {}),
      ...(patch.level ? { level: patch.level } : {}),
      reason: patch.reason.trim(),
      updatedAt: nowText(),
      actor: system.user,
    }
    system.log('opinion', '修改', t.title, `人工纠偏话题信息：${patch.reason.trim() || '调整标题或关注级别'}`)
  }

  function mergeTopicInto(sourceTopicId: string, targetTopicId: string, reason: string) {
    if (sourceTopicId === targetTopicId) return
    const src = topicById(sourceTopicId), dst = topicById(targetTopicId)
    if (!src || !dst || src.id === dst.id || src.origin !== dst.origin || !reason.trim()) return false
    if (src.stage !== '待研判' || dst.stage !== '待研判' || src.disposition || dst.disposition) return false
    topicOverrides.value[src.id] = {
      ...topicOverrides.value[src.id],
      mergedInto: dst.id,
      reason: reason.trim() || '同源事件归并',
      updatedAt: nowText(),
      actor: system.user,
    }
    system.log('opinion', '修改', `${src.title} → ${dst.title}`, `人工合并话题：${reason.trim() || '同一事项跨渠道聚合'}`)
    return true
  }

  function tagPost(postId: string, acceptance: AcceptanceTag, category?: OpinionCategory) {
    const p = postById(postId)
    if (!p) return
    postOverrides.value[postId] = {
      ...postOverrides.value[postId],
      acceptance,
      category: category || p.effectiveCategory,
      actor: system.user,
      time: nowText(),
    }
    system.log('opinion', '修改', p.title.slice(0, 24), `人工纠正受理标签为「${acceptance}」`)
  }

  function resetPostTag(postId: string) {
    const p = postById(postId)
    if (!p || !postOverrides.value[postId]) return
    delete postOverrides.value[postId]
    system.log('opinion', '修改', p.title.slice(0, 24), '撤销人工标注，交还系统规则判断')
  }

  // ───────── 现场模拟网帖实时研判 & 纳入监测池 ─────────

  function simulatePost(input: { title: string; content: string; sourceId: MediaSourceId; town: string; village: string }) {
    return analyzeSimulatedPost(input.title, input.content, input.sourceId, input.town, input.village, keywordGroups.value, crossPool.value)
  }

  function ingestSimulatedPost(input: { title: string; content: string; sourceId: MediaSourceId; town: string; village: string }) {
    const res = simulatePost(input)
    // 判断是否能并入同村同类别的已有活跃话题，否则创建新话题
    const matchedTopic = activeTopics.value.find(t => t.origin !== 'collected' && t.category === res.category && (t.town === input.town || (input.village && t.village === input.village)))
    let topicId = matchedTopic?.id
    if (!topicId) {
      topicId = `TP-SIM-${String(addedTopics.value.length + 1).padStart(2, '0')}`
      addedTopics.value.unshift({
        id: topicId,
        title: input.title.trim().slice(0, 32),
        summary: res.aiReason,
        category: res.category,
        acceptance: res.acceptance,
        baseLevel: res.level,
        town: input.town,
        village: input.village || undefined,
        firstSeen: today(),
        lastSeen: today(),
        entities: res.entities,
      })
    }
    const postId = `OP-SIM-${String(addedPosts.value.length + 1).padStart(2, '0')}`
    const newPost: OpinionPost = {
      id: postId,
      topicId,
      title: input.title.trim(),
      content: input.content.trim(),
      sourceId: input.sourceId,
      author: '模拟演练样本',
      publishedAt: nowText(),
      capturedAt: nowText(),
      town: input.town,
      village: input.village || undefined,
      category: res.category,
      acceptance: res.acceptance,
      evidenceStatus: '原帖在架',
      reposts: [],
      comments: [],
      engagement: { reads: 120, likes: 8, comments: 2, shares: 1 },
      entities: res.entities,
      aiReason: res.aiReason,
      aiQuote: res.aiQuote,
    }
    addedPosts.value.unshift(newPost)
    system.log('opinion', '生成', newPost.title.slice(0, 24), `现场模拟研判并纳入监测池（${res.acceptance}，碰撞 ${res.crossMatches.length} 项记录）`)
    return { postId, topicId, analysis: res }
  }

  /** 实际采集记录按平台 ID 幂等导入；不与演示样本聚类或跨库印证。 */
  function ingestCollectedPost(row: CollectedPost, location: { town: string; village: string; taskId: string }) {
    if (posts.value.some(p => p.collection?.key === row.key)) return null
    if (!row.externalId || !row.content.trim() || !row.key || !row.capturedAt) return null
    if (location.town !== 'county' && !towns.some(t => t.id === location.town)) return null
    const source = collectionPlatforms.find(p => p.key === row.platform)
    if (!source) return null
    const town = location.town === 'county' ? '夏津县（乡镇待核实）' : location.town
    const emptyPool: CrossSourcePool = { clues: [], findings: [], inspDocs: [], cadres: [], bankHits: [] }
    const analysis = analyzeSimulatedPost(row.title, row.content, source.sourceId, town, location.village, keywordGroups.value, emptyPool)
    // 规则引擎现有姓名/企业样本不作为真实采集实体。
    const entities = { people: [], companies: [], villages: location.village ? [location.village] : [], codes: analysis.entities.codes }
    const topicId = uid('TP-COL')
    const postId = `OP-COL-${row.platform}-${row.externalId}`
    const importedAt = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' })
    addedTopics.value.unshift({
      id: topicId, origin: 'collected', title: row.title, summary: analysis.aiReason,
      category: analysis.category, acceptance: analysis.acceptance, baseLevel: analysis.level,
      town, village: location.village || undefined, firstSeen: row.publishedAt.slice(0, 10), lastSeen: row.publishedAt.slice(0, 10), entities,
    })
    addedPosts.value.unshift({
      id: postId, topicId, title: row.title, content: row.content, sourceId: source.sourceId,
      author: row.author, publishedAt: row.publishedAt, capturedAt: row.capturedAt,
      town, village: location.village || undefined, category: analysis.category, acceptance: analysis.acceptance,
      evidenceStatus: '采集时可访问', reposts: [], comments: row.comments.map(c => ({ ...c })),
      engagement: { reads: 0, likes: row.likes, shares: row.shares, comments: row.commentCount },
      entities, aiReason: analysis.aiReason, aiQuote: analysis.aiQuote,
      collection: { key: row.key, taskId: location.taskId, url: safeCollectedUrl(row.platform, row.url, row.externalId), sourceKeyword: row.sourceKeyword, importedAt },
    })
    system.log('opinion', '生成', row.title.slice(0, 40), `人工确认属地后导入采集记录 ${row.key}；来源任务 ${location.taskId}；与演示库隔离关联`)
    return { postId, topicId }
  }

  // ───────── 关键词词包实时维护 ─────────

  function addKeyword(groupId: string, word: string, isExclude = false) {
    const w = word.trim()
    const g = keywordGroups.value.find(x => x.id === groupId)
    if (!g || !w) return false
    const arr = isExclude ? g.excludes : g.words
    if (arr.includes(w)) return false
    arr.push(w)
    keywordLogs.value.unshift({ id: uid('KWL'), time: nowText(), actor: system.user, groupName: g.name, detail: `新增${isExclude ? '排除噪词' : '监测词'}「${w}」` })
    system.log('opinion', '修改', g.name, `新增${isExclude ? '噪词' : '关键词'}「${w}」`)
    return true
  }

  function removeKeyword(groupId: string, word: string, isExclude = false) {
    const g = keywordGroups.value.find(x => x.id === groupId)
    if (!g) return
    const arr = isExclude ? g.excludes : g.words
    const idx = arr.indexOf(word)
    if (idx < 0) return
    arr.splice(idx, 1)
    keywordLogs.value.unshift({ id: uid('KWL'), time: nowText(), actor: system.user, groupName: g.name, detail: `移除${isExclude ? '排除噪词' : '监测词'}「${word}」` })
    system.log('opinion', '修改', g.name, `移除${isExclude ? '噪词' : '关键词'}「${word}」`)
  }

  function toggleKeywordGroup(groupId: string) {
    const g = keywordGroups.value.find(x => x.id === groupId)
    if (!g) return
    g.enabled = !g.enabled
    keywordLogs.value.unshift({ id: uid('KWL'), time: nowText(), actor: system.user, groupName: g.name, detail: g.enabled ? '启用词包规则' : '停用词包规则' })
    system.log('opinion', '修改', g.name, g.enabled ? '启用词包' : '停用词包')
  }

  function keywordHitCount(word: string): number {
    return recentPosts.value.filter(p => p.matchedWords.includes(word)).length
  }

  // ───────── 专报实时合成与存档 ─────────

  function buildLiveReport(kind: ReportKind, sourceTopicId?: string): OpinionReport {
    const focused = sourceTopicId ? topicById(sourceTopicId) : undefined
    const sourceTask = focused ? system.tasks.find(task => task.id === focused.disposition?.taskId) : undefined
    const hasCollected = posts.value.some(p => p.collection)
    const reportTopics = topics.value.filter(t => (hasCollected ? t.origin === 'collected' : t.origin !== 'collected') && (!focused || t.id === focused.id))
    const reportPosts = posts.value.filter(p => (hasCollected ? Boolean(p.collection) : !p.collection) && (!focused || p.effectiveTopicId === focused.id))
    const base = buildReportData(
      kind,
      reportTopics.map(t => ({
        id: t.id,
        title: t.title,
        summary: t.summary,
        category: t.category,
        level: t.level,
        town: t.town,
        village: t.village,
        postCount: t.postCount,
        repostCount: t.repostCount,
        platformCount: t.platformCount,
        statusText: t.statusText,
        primaryPostId: t.primaryPost.id,
        primarySourceId: t.primaryPost.sourceId,
        primaryEvidenceStatus: t.primaryPost.evidenceStatus,
        crossCount: t.crossMatches.length,
        historical: t.historical,
      })),
      reportPosts.map(p => ({ ...p, topicId: p.effectiveTopicId, category: p.effectiveCategory, acceptance: p.effectiveAcceptance })),
      referenceDate.value,
      opinionNow(),
      reportFrom.value && reportTo.value ? { from: reportFrom.value, to: reportTo.value } : focused ? { from: focused.firstSeen || referenceDate.value, to: referenceDate.value } : undefined,
      focused ? { id: focused.id, feedback: focused.workflow?.feedback || sourceTask?.result, conclusion: focused.workflow?.conclusion || sourceTask?.conclusion, materials: focused.workflow?.materials || sourceTask?.attachments?.join('、') } : undefined,
    )
    base.id = `${base.id}-${usingCollected.value ? 'collected' : 'demo'}-${reportFrom.value || 'default'}-${reportTo.value || 'default'}${focused ? `-${focused.id}` : ''}`
    base.dataScope = usingCollected.value ? '公开采集' : '演示样例'
    if (reportLlmDrafts.value[base.id]) base.llmDraft = reportLlmDrafts.value[base.id]
    return base
  }

  const presetReports = computed<OpinionReport[]>(() => [
    buildLiveReport('weekly'),
    buildLiveReport('campaign'),
    buildLiveReport('clarify'),
  ])

  const allReports = computed<OpinionReport[]>(() => [...savedReports.value, ...presetReports.value])

  function snapshotReport(kind: ReportKind, sourceTopicId?: string) {
    const rep = buildLiveReport(kind, sourceTopicId)
    const archived: OpinionReport = { ...JSON.parse(JSON.stringify(rep)), id: uid('OP-REPORT'), generatedAt: nowText(), reviewStatus: '初稿', dataScope: usingCollected.value ? '公开采集' : '演示样例' }
    savedReports.value.unshift(archived)
    system.log('opinion', '生成', archived.title, `生成并冻结存档专报 ${archived.id}`)
    return archived
  }

  function saveReportLlmDraft(reportId: string, draft: string) {
    if (savedReports.value.find(r => r.id === reportId)?.reviewStatus === '已定稿') return
    reportLlmDrafts.value[reportId] = draft
    const found = savedReports.value.find(r => r.id === reportId)
    if (found) found.llmDraft = draft
  }

  function reviewReport(reportId: string, approve: boolean, note: string) {
    if (!system.can('confirm')) return false
    const report = savedReports.value.find(r => r.id === reportId)
    if (!report || !note.trim() || report.reviewStatus === '已定稿') return false
    if (approve && report.reviewStatus !== '待审核') return false
    report.reviewStatus = approve ? '已定稿' : '待审核'
    report.reviewHistory = [...(report.reviewHistory || []), { time: nowText(), actor: system.user, action: report.reviewStatus, note: note.trim() }]
    system.log('opinion', '确认', report.title, `${report.reviewStatus}：${note.trim()}`)
    return true
  }

  // ───────── 注册到全局检索与县域风险一张图 ─────────

  registerSearch(() => [
    ...topics.value.map(t => ({
      id: t.id,
      title: `${t.title}（${t.townName} · ${t.category}）`,
      type: '涉纪舆情',
      to: `/opinion/alerts?topic=${t.id}`,
    })),
    ...posts.value.slice(0, 24).map(p => ({
      id: p.id,
      title: `${p.title}（${p.sourceShort}）`,
      type: '舆情原声',
      to: `/opinion/feed?post=${p.id}`,
    })),
  ])

  /** 红线：仅将经人工确认转线索/交办核查的涉纪舆情汇入县域风险一张图，未核实网帖绝不污染风险图 */
  registerRisk(() =>
    topics.value
      .filter(t => !t.historical && t.stage === '已办结' && ['属实', '部分属实'].includes(t.workflow?.conclusion || system.tasks.find(task => task.id === t.disposition?.taskId)?.conclusion || '') && (t.disposition?.action === '转问题线索' || t.disposition?.action === '交办核查督办'))
      .map(t => ({
        id: `OP-${t.id}`,
        domain: '涉纪舆情',
        town: t.town,
        dept: t.village || '公开舆情研判',
        level: t.level === 'info' ? 'low' : t.level,
        title: `${t.title}（${t.disposition!.action}）`,
        to: `/opinion/alerts?topic=${t.id}`,
        date: t.lastSeen,
        status: 'confirmed' as const,
      })),
  )

  return {
    mediaSources,
    posts,
    recentPosts,
    topics,
    reportFrom, reportTo,
    buildLiveReport,
    dataScope, usingCollected, hasCollected, workflows,
    processingTopics, reviewTopics, overdueTopics, todayTopics,
    prepareAssignment, submitFeedback, reviewTopic, mergeCandidates, undoMerge, reviewReport,
    mergedSources: computed(() => Object.entries(topicOverrides.value).filter(([, v]) => v.mergedInto).map(([id, v]) => ({ id, targetId: v.mergedInto!, reason: v.reason }))),
    activeTopics,
    pendingTopics,
    handledTopics,
    historicalTopics,
    highPendingCount,
    midPendingCount,
    crossMatchedTopics,
    snapshotPosts,
    series14d,
    headline,
    keywordGroups,
    keywordLogs,
    dispositions,
    postById,
    topicById,
    postCrossMatches,
    transferToClue,
    createVerifyTask,
    proposeClarification,
    archiveNonDiscipline,
    markFollowUp,
    reopenTopic,
    editTopic,
    mergeTopicInto,
    tagPost,
    resetPostTag,
    simulatePost,
    ingestSimulatedPost,
    ingestCollectedPost,
    referenceDate,
    addKeyword,
    removeKeyword,
    toggleKeywordGroup,
    keywordHitCount,
    allReports,
    presetReports,
    savedReports,
    snapshotReport,
    saveReportLlmDraft,
  }
})
