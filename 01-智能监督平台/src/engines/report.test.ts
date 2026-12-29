import { describe, expect, it } from 'vitest'
import { buildReport, type ReportItem } from './report'
describe('月报统计周期', () => {
  it('只汇总所选月份，并在月份内应用领域筛选', () => {
    const items: ReportItem[] = [
      { date: '2026-09-05', domain: '三资管理', townName: '乡镇', level: 'high', title: '九月事项', status: 'open', amount: 10000 },
      { date: '2026-10-05', domain: '三资管理', townName: '乡镇', level: 'mid', title: '十月事项', status: 'confirmed', amount: 20000 },
      { domain: '三资管理', townName: '乡镇', level: 'mid', title: '缺少日期', status: 'open' },
    ]
    const report = buildReport(items, { month: '2026-10', scope: '领域', focus: '三资管理' })
    expect(report.sections[0]?.rows.map(r => r.title)).toEqual(['十月事项'])
    expect(report.summary).toContain('2.0 万元')
    expect(buildReport(items, { month: '2026-11', scope: '领域' }).sections).toHaveLength(0)
  })
})
