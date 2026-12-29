import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it } from 'vitest'
import { useSystemStore } from './system'
import { useCluesStore } from './clues'
beforeEach(() => { setActivePinia(createPinia()) })
it('信访意见必填，待审锁定，退回补充后方可重新提交', () => {
  const sys = useSystemStore(), clues = useCluesStore()
  const id = 'XF-2026-0103'
  sys.setRole('xinfang')
  expect(clues.setDisposition(id, '予以了结', '  ')).toBe(false)
  expect(clues.setDisposition(id, '予以了结', '提交意见')).toBe(true)
  expect(clues.submitForApproval(id, '重复提交')).toBe(false)
  expect(clues.advance(id, '推进')).toBe(false)
  expect(clues.setDisposition(id, '初步核实', '覆盖')).toBe(false)
  expect(clues.decideReview(id, true, '自行批准')).toBe(false)
  sys.setRole('shenli')
  expect(clues.pendingReviews[0]?.state.review?.note).toBe('提交意见')
  expect(clues.decideReview(id, false, '')).toBe(false)
  expect(clues.decideReview(id, false, '补原件')).toBe(true)
  sys.setRole('xinfang')
  expect(clues.submitForApproval(id, '补齐原件')).toBe(true)
  sys.setRole('leader')
  expect(clues.decideReview(id, true, '批准')).toBe(true)
  expect(clues.byId(id)?.state.done).toBe(true)
  expect(clues.pendingReviews.length).toBe(0)
  expect(clues.byId(id)?.state.flow.map(e=>e.note)).toEqual(expect.arrayContaining(['提交意见','补原件','补齐原件','批准']))
})
