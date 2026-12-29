// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { persisted, flushPersisted, persistenceBackup, persistenceErrors } from './persist'
afterEach(() => { vi.restoreAllMocks(); flushPersisted(); localStorage.clear() })
describe('存储失败与恢复', () => {
  it('保存失败可见，备份包含当前内存数据，重试后消除错误', () => {
    const state = persisted('test.quota', () => ({ records: [] as string[] }))
    const setter = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError') })
    state.value.records.push('未保存材料')
    expect(flushPersisted()).toBe(false)
    expect(persistenceErrors.value['test.quota']).toBeTruthy()
    expect(JSON.parse(persistenceBackup()).data['xiajin-v2:test.quota'].records).toEqual(['未保存材料'])
    setter.mockRestore()
    expect(flushPersisted()).toBe(true)
    expect(JSON.parse(localStorage.getItem('xiajin-v2:test.quota')!).records).toEqual(['未保存材料'])
  })
})
