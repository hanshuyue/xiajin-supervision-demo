import { describe, expect, it } from 'vitest'
import { resolveRiskGeo } from './risk-geo'
import { resolveRiskLocation, riskLocation } from './risk-location'
import { getXiajinBuildings } from './xiajin-buildings'

describe('事件直接定位村社或楼栋', () => {
  it('村级事件保留村社坐标，建筑资产关联同镇已有模型且不改写原始锚点', () => {
    const village = resolveRiskGeo({ id: 'land', town: 'qinghe', title: '和盛村租金差额' })
    const villageTarget = resolveRiskLocation({ ...village, town: village.townId, title: '和盛村租金差额' })!
    expect(villageTarget.kind).toBe('village')
    expect(villageTarget.lngLat).toEqual(village.lngLat)
    const factory = resolveRiskGeo({ id: 'factory', town: 'qinghe', title: '禾丰村闲置厂房租金问题' })
    const anchor = [...factory.lngLat]
    const target = resolveRiskLocation({ ...factory, id: 'AS-SZ-HT-2026-021-lowprice', town: factory.townId, title: '禾丰村场地低价发包', featureKey: 'assets' })!
    expect(target.kind).toBe('building')
    expect(target.name).toContain('示意楼栋')
    expect(target.modelBuilding?.townId).toBe('qinghe')
    expect(getXiajinBuildings()).toContain(target.modelBuilding)
    expect(riskLocation({ lngLat: factory.lngLat, locationTarget: target })).toEqual(target.modelBuilding?.center)
    expect(factory.lngLat).toEqual(anchor)
  })
  it('核验坐标不吸附到演示楼栋，缺少位置时不编造目标', () => {
    const verified = resolveRiskLocation({ title: '厂房问题', town: 'qinghe', village: '禾丰村', lngLat: [116.1, 37], locationAccuracy: 'verified' })!
    expect(verified.lngLat).toEqual([116.1, 37])
    expect(verified.modelBuilding).toBeUndefined()
    expect(resolveRiskLocation({ id: 'unbound', title: '厂房问题', town: 'qinghe', village: '禾丰村', lngLat: [116.1, 37], locationAccuracy: 'demo' })?.kind).toBe('village')
    expect(resolveRiskLocation({ title: '待定位事件' })).toBeUndefined()
  })
})
