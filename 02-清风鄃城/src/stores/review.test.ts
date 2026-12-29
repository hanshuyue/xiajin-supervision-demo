import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it } from 'vitest'
import { useSystemStore } from './system'

beforeEach(() => setActivePinia(createPinia()))
const materials = { conclusion:'属实' as const, attachments:['记录'] }
it('空结论或空佐证不能办结', () => {
  const s = useSystemStore()
  const task = s.tasks.find(t => t.status === '处理中')!
  expect(s.completeTask(task.id,' ',materials)).toBe(false)
  expect(s.completeTask(task.id,'核查',{...materials,attachments:[' ']})).toBe(false)
  expect(task.status).toBe('处理中')
})
it('提交、退回、补充、通过均留痕，不允许重复提交或自行批准', () => {
  const s = useSystemStore()
  const task = s.tasks.find(t => t.status === '处理中')!
  s.setRole('xinfang')
  expect(s.completeTask(task.id,'第一次',materials)).toBe(true)
  expect(s.pendingReviews).toHaveLength(1)
  expect(s.completeTask(task.id,'重复',materials)).toBe(false)
  expect(s.reviewTask(task.id,true)).toBe(false)
  s.setRole('leader')
  expect(s.reviewTask(task.id,false,' ')).toBe(false)
  expect(s.reviewTask(task.id,false,'补原件')).toBe(true)
  s.setRole('xinfang')
  expect(s.completeTask(task.id,'补充材料',materials)).toBe(true)
  expect(task.reviewHistory?.[0]?.reason).toBe('补原件')
  s.setRole('shenli')
  expect(s.reviewTask(task.id,true)).toBe(true)
  expect(s.reviewTask(task.id,true)).toBe(false)
  expect(task.status).toBe('已完成')
  expect(task.result).toBe('补充材料')
  expect(s.pendingReviews).toHaveLength(0)
})
