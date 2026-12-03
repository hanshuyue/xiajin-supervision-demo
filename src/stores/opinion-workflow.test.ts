// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useOpinionStore } from './opinion'
import { useSystemStore } from './system'
import { flushPersisted } from './persist'

beforeEach(() => { localStorage.clear(); setActivePinia(createPinia()) })
describe('舆情交办、反馈与复核', () => {
  it('交办不会办结，反馈后需人工复核；重复交办保持同一任务', () => {
    const store = useOpinionStore(), system = useSystemStore()
    const id = store.topics.find(t => t.stage === '待研判')!.id
    expect(store.prepareAssignment(id, '已核阅公开原文，建议核查合同')).toBe(true)
    expect(store.topicById(id)?.stage).toBe('待交办')
    const input = { assignee: '监督检查室', deadline: '2026-11-20', note: '调阅合同与公示记录核对反映事项' }
    const task = store.createVerifyTask(id, input)!
    expect(store.createVerifyTask(id, input)?.id).toBe(task.id)
    expect(system.tasks.filter(t => t.sourceId === id)).toHaveLength(1)
    expect(store.topicById(id)?.stage).toBe('核查中')
    expect(store.topicById(id)?.statusBucket).toBe('pending')
    expect(store.reviewTopic(id, true, '材料已审核')).toBe(false)
    expect(store.submitFeedback(id, '已查阅原始合同并核对公开公示记录，情况见附件', '合同核对记录、公开公示截图', '部分属实')).toBe(true)
    expect(store.topicById(id)?.stage).toBe('待复核')
    expect(store.reviewTopic(id, false, '需要补充原始凭证')).toBe(true)
    expect(store.topicById(id)?.stage).toBe('核查中')
    expect(store.submitFeedback(id, '已补充原始凭证并逐项核对反映事项', '凭证复印件及核查记录', '属实')).toBe(true)
    expect(store.reviewTopic(id, true, '已完成材料复核，同意办结')).toBe(true)
    expect(store.topicById(id)?.stage).toBe('已办结')
    expect(store.topicById(id)?.workflow?.history.at(-1)?.action).toBe('复核办结')
    store.reopenTopic(id)
    expect(store.topicById(id)?.stage).toBe('待研判')
    expect(store.topicById(id)?.disposition?.taskId).toBe(task.id)
    flushPersisted()
  })
  it('持续关注必须有复查日期；历史未办结事项不会沉底', () => {
    const store = useOpinionStore()
    const id = store.topics.find(t => t.stage === '待研判')!.id
    expect(store.markFollowUp(id, '等待补充公开材料', '')).toBe(false)
    expect(store.markFollowUp(id, '等待补充公开材料', '2026-11-10')).toBe(true)
    expect(store.topicById(id)?.stage).toBe('持续关注')
    expect(store.topicById(id)?.workflow?.nextReview).toBe('2026-11-10')
    expect(store.topics.filter(t => !['已办结','非涉纪归档'].includes(t.stage)).every(t => !t.historical)).toBe(true)
  })
  it('存档数据冻结，定稿后无法被润色覆盖', () => {
    const store = useOpinionStore()
    const report = store.snapshotReport('weekly')
    const original = JSON.stringify(report.events)
    const topic = store.topics[0]!
    store.editTopic(topic.id, { title: '测试修改标题', reason: '核对后调整标题' })
    expect(JSON.stringify(report.events)).toBe(original)
    expect(store.reviewReport(report.id, true, '审核通过')).toBe(false)
    expect(store.reviewReport(report.id, false, '提交当前初稿审核')).toBe(true)
    expect(store.reviewReport(report.id, true, '审核通过')).toBe(true)
    store.saveReportLlmDraft(report.id, '不应覆盖定稿')
    expect(store.savedReports.find(r => r.id === report.id)?.llmDraft).toBeUndefined()
  })
  it('从具体核查事项生成澄清专报时只引用该事件和人工反馈', () => {
    const store = useOpinionStore(), system = useSystemStore()
    const topic = store.topics.find(t => t.stage === '待研判')!
    const task = store.createVerifyTask(topic.id, { assignee: '测试承办', deadline: '2026-11-20', note: '核对测试原始资料' })!
    system.completeTask(task.id, '回归专用核查反馈，已逐项核对虚构材料', { conclusion: '失实', attachments: ['测试核对记录'] })
    const report = store.snapshotReport('clarify', topic.id)
    expect(report.events.map(event => event.topicId)).toEqual([topic.id])
    expect(report.title).toContain(topic.title)
    expect(report.markdown).toContain('回归专用核查反馈')
    expect(report.markdown).toContain('测试核对记录')
    expect(report.markdown).not.toContain('均未见违纪违法或异常信访记录')
  })
})
