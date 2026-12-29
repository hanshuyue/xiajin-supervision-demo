import { describe, expect, it } from 'vitest'
import { taskTimeState } from './deadline'

describe('任务办理时限', () => {
  it('跨月计算超期，并区分今日到期和未来期限', () => {
    expect(taskTimeState({ status: '处理中', deadline: '2026-10-31' }, '2026-11-07')).toBe('已超期 7 天')
    expect(taskTimeState({ status: '处理中', deadline: '2026-11-07' }, '2026-11-07')).toBe('今日到期')
    expect(taskTimeState({ status: '处理中', deadline: '2026-11-12' }, '2026-11-07')).toBe('剩余 5 天')
  })
  it('已完成任务不再显示为超期', () => {
    expect(taskTimeState({ status: '已完成', deadline: '2026-10-01' }, '2026-11-07')).toBe('已完成')
  })
})
