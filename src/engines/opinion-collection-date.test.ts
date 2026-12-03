import { describe, expect, it } from 'vitest'
import { matchesCollectionStartDate, validateCollectionConfig } from './opinion-collection'
import { defaultCollectionConfig } from '../types/opinion-collection'
describe('collection publication date filter', () => {
 it('includes the selected day and compares publication time in Beijing', () => {
  expect(matchesCollectionStartDate({publishedAt:'2026-12-01 23:59:59'},'2026-12-02')).toBe(false)
  expect(matchesCollectionStartDate({publishedAt:'2026-12-02 00:00:00'},'2026-12-02')).toBe(true)
  expect(matchesCollectionStartDate({publishedAt:'2026-12-01T16:00:00Z'},'2026-12-02')).toBe(true)
  expect(matchesCollectionStartDate({publishedAt:''},'2026-12-02')).toBe(false)
  expect(matchesCollectionStartDate({publishedAt:''})).toBe(true)
 })
 it('persists a valid start date and rejects invalid calendar dates', () => {
  expect(validateCollectionConfig({...defaultCollectionConfig,startDate:'2026-12-02'}).startDate).toBe('2026-12-02')
  expect(()=>validateCollectionConfig({...defaultCollectionConfig,startDate:'2026-02-30'})).toThrow('起始日期')
 })
})
