import { describe, it, expect } from 'vitest'
import { REAL_GEO_BOUNDS } from './xiajin-boundaries'
import { resolveCrossLinks, resolveRiskGeo } from './risk-geo'

describe('夏津县村社级可疑点空间锚点与跨库闭环链路', () => {
  it('将重点村社定位到夏津县合法 GCJ-02 坐标范围内并保持稳定去重', () => {
    const a = resolveRiskGeo({ id: 'AS-SZ-HT-2026-018-unpaid', town: 'qinghe', title: '张法寺村场地租金差额 24,000 元', dept: '村级组织' })
    const b = resolveRiskGeo({ id: 'AS-SZ-HT-2026-018-low', town: 'qinghe', title: '张法寺村场地低价发包', dept: '村级组织' })
    expect(a.village).toBe('张法寺村')
    expect(a.lngLat![0]).toBeGreaterThanOrEqual(REAL_GEO_BOUNDS.minLng)
    expect(a.lngLat![0]).toBeLessThanOrEqual(REAL_GEO_BOUNDS.maxLng)
    expect(a.lngLat![1]).toBeGreaterThanOrEqual(REAL_GEO_BOUNDS.minLat)
    expect(a.lngLat![1]).toBeLessThanOrEqual(REAL_GEO_BOUNDS.maxLat)
    // 聚合由显示层处理，同村事项不再伪造不同地理位置。
    expect(a.lngLat).toEqual(b.lngLat)
    expect(a.locationAccuracy).toBe('village')
    expect(a.locationSource).toContain('非实际资产坐标')
  })

  it('头条主线（张法寺村·张某军 / 珠西村·李某华）具备完整跨库闭环穿透链接', () => {
    const zjLinks = resolveCrossLinks({ id: 'AS-SZ-HT-2026-018-unpaid', title: '张法寺村场地租金差额', village: '张法寺村', domain: '三资管理' })
    expect(zjLinks.some(l => l.to.includes('XF-2026-0102'))).toBe(true)
    expect(zjLinks.some(l => l.to.includes('PC-202611-03'))).toBe(true)
    expect(zjLinks.some(l => l.to.includes('AJ-2026-012'))).toBe(true)

    const lhLinks = resolveCrossLinks({ id: 'SB-multi-BT-001', title: '珠西村补贴异常', village: '珠西村', domain: '惠民资金' })
    expect(lhLinks.some(l => l.to.includes('XF-2026-0104'))).toBe(true)
    expect(lhLinks.some(l => l.to.includes('AJ-2026-009'))).toBe(true)
  })
})
