import { describe, it, expect } from 'vitest'
import { towns } from './geo'
import { REAL_GEO_BOUNDS } from './xiajin-boundaries'
import { getXiajinBuildings, getXiajinScene, XIAJIN_BUILDING_COUNT } from './xiajin-buildings'

describe('夏津县全域完整三维楼宇与景观沙盘建模', () => {
  it('覆盖全部 15 个属地单元、具备复合屋顶构件与公园/水系/树阵景观，且坐标合法稳定', () => {
    const scene = getXiajinScene()
    const list = getXiajinBuildings()
    expect(scene.buildings).toBe(list)
    expect(scene.buildingCount).toBe(XIAJIN_BUILDING_COUNT)
    expect(scene.buildingCount).toBeGreaterThanOrEqual(3000)

    // 景观台基（公园绿地 + 湖泊水系）与微缩树阵完整性
    expect(scene.zones.filter(z => z.kind === 'park').length).toBeGreaterThanOrEqual(15)
    expect(scene.zones.filter(z => z.kind === 'water').length).toBeGreaterThanOrEqual(4)
    expect(scene.trees.length).toBeGreaterThanOrEqual(200)

    const countsByTown = new Map<string, number>()
    const roofStyles = new Set<string>()
    let hasHq = false
    let hasEdz = false
    let hasCivic = false
    let hasPodiumTower = false

    for (const b of list) {
      countsByTown.set(b.townId, (countsByTown.get(b.townId) || 0) + 1)
      roofStyles.add(b.roofStyle)
      if (b.kind === 3) hasHq = true
      if (b.kind === 2) hasEdz = true
      if (b.kind === 4) hasCivic = true
      if ((b.baseHeight ?? 0) > 0) hasPodiumTower = true

      expect(b.height).toBeGreaterThan(b.baseHeight ?? 0)
      expect(b.height).toBeLessThanOrEqual(160)
      expect(b.corners).toHaveLength(4)

      for (const [lng, lat] of b.corners) {
        expect(Number.isFinite(lng)).toBe(true)
        expect(Number.isFinite(lat)).toBe(true)
        expect(lng).toBeGreaterThanOrEqual(REAL_GEO_BOUNDS.minLng - 0.01)
        expect(lng).toBeLessThanOrEqual(REAL_GEO_BOUNDS.maxLng + 0.01)
        expect(lat).toBeGreaterThanOrEqual(REAL_GEO_BOUNDS.minLat - 0.01)
        expect(lat).toBeLessThanOrEqual(REAL_GEO_BOUNDS.maxLat + 0.01)
      }
    }

    expect(hasHq).toBe(true)
    expect(hasEdz).toBe(true)
    expect(hasCivic).toBe(true)
    expect(hasPodiumTower).toBe(true)
    expect(roofStyles.has('penthouse')).toBe(true)
    expect(roofStyles.has('ridge')).toBe(true)
    expect(roofStyles.has('crown')).toBe(true)

    // 全部 10镇2乡2街道 + 1省级经开区均有饱满建筑建模覆盖
    for (const t of towns) {
      expect(countsByTown.get(t.id) || 0, `镇街 ${t.name}(${t.id}) 应有完整楼宇白模`).toBeGreaterThanOrEqual(50)
    }
  })
})
