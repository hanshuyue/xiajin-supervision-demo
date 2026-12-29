import { expect, it } from 'vitest'
import { realVillageAnchors } from './xiajin-villages'
import { realTownPolygonsLngLat, type LngLatPoint } from './xiajin-boundaries'
import { towns } from './geo'
import { resolveRiskGeo } from './risk-geo'
import { resolveRiskLocation } from './risk-location'
import { replaceLegacyVillageNames } from '@/stores/legacy-village-names'

function inside([x, y]: LngLatPoint, polygon: LngLatPoint[]) {
  let result = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!, b = polygon[j]!
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) result = !result
  }
  return result
}
it('所有演示村名都有真实坐标，坐标位于所属镇街且标题与地图使用同一位置', () => {
  expect(realVillageAnchors).toHaveLength(30)
  for (const town of towns) for (const village of town.villages) {
    const point = realVillageAnchors.find(p => p.townId === town.id && p.village === village)
    expect(point, `${town.name}/${village}`).toBeDefined()
    expect(inside(point!.lngLat, realTownPolygonsLngLat[town.id]!), `${village}应位于${town.name}`).toBe(true)
    const geo = resolveRiskGeo({ id: 'village', town: town.id, title: `${village}演示事项` })
    expect(geo.lngLat).toEqual(point!.lngLat)
    expect(geo.locationAccuracy).toBe('village')
    expect(resolveRiskLocation({ ...geo, id: 'AS-SZ-HT-2026-021-lowprice', town: town.id, title: village })?.lngLat).toEqual(point!.lngLat)
  }
})
it('未知村名不会伪造落点，旧缓存迁移保留业务编号和办理状态', () => {
  expect(resolveRiskGeo({ id: 'unknown', town: 'qinghe', title: '未知村', village: '不存在的村' }).lngLat).toBeUndefined()
  const old = JSON.stringify({ id: 'AS-SZ-HT-2026-018', village: '和盛村', note: '禾丰村已核查', status: '核查中' })
  expect(JSON.parse(replaceLegacyVillageNames(old))).toEqual({ id: 'AS-SZ-HT-2026-018', village: '张法寺村', note: '宋桥村已核查', status: '核查中' })
})
