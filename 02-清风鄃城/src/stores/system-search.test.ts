import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it } from 'vitest'
import { useSystemStore } from './system'
import { searchAll } from '@/app/search'

describe('核查任务全局检索', () => {
  it('按编号、事项、承办检索，并跟随新增和办结状态更新', () => {
    setActivePinia(createPinia())
    const system = useSystemStore()
    expect(searchAll('hc-2026-098')).toContainEqual(expect.objectContaining({ id: 'HC-2026-098', type: '核查任务', to: '/home/tasks?id=HC-2026-098' }))
    expect(searchAll('场地租赁差额')).toContainEqual(expect.objectContaining({ id: 'HC-2026-098' }))
    const task = system.createTask({ title: '检索回归专用事项', module: 'clues', feature: 'ledger', sourceId: 'test-search-source', sourceLabel: '人工确认', assignee: '测试承办', deadline: '2026-11-15', level: 'mid' })
    expect(searchAll('测试承办')).toContainEqual(expect.objectContaining({ id: task.id }))
    system.completeTask(task.id, '测试核查结果', { conclusion: '属实', attachments: ['测试材料'] })
    expect(searchAll(task.id)[0]?.title).toContain('已完成')
  })
})
