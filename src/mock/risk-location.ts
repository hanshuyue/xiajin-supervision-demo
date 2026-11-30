import { getXiajinBuildings, type BuildingFootprint } from './xiajin-buildings'
import type { MapPoint } from './xiajin-map'

export interface RiskLocationTarget {
  kind: 'village' | 'building' | 'site'
  name: string
  lngLat: MapPoint
  buildingId?: string
  /** 仅用于已有沙盘演示楼栋，真实资产应提供核验坐标及轮廓。 */
  modelBuilding?: BuildingFootprint
}
interface LocationInput {
  id?: string
  town?: string; village?: string; siteName?: string; title: string; featureKey?: string
  lngLat?: MapPoint; locationAccuracy?: 'verified' | 'village' | 'demo'
}
// Explicit demonstration association only. Never infer an actual asset building by proximity.
const demoBuildingBindings = [{ records: /^(AS-SZ-HT-2026-021-|XF-2026-0116$)/, town: 'qinghe', village: '禾丰村', modelIndex: 2795 }]

export function resolveRiskLocation(item: LocationInput): RiskLocationTarget | undefined {
  if (!item.lngLat) return
  const binding = demoBuildingBindings.find(b => b.records.test(item.id || '') && b.town === item.town && b.village === item.village)
  if (binding && item.locationAccuracy === 'demo') {
    const model = getXiajinBuildings()[binding.modelIndex]
    if (model?.townId === binding.town && Math.hypot((model.center[0] - item.lngLat[0]) * .8, model.center[1] - item.lngLat[1]) * 111320 <= 1200) return {
      kind: 'building', name: `${binding.village} · 示意楼栋`, lngLat: model.center,
      buildingId: `MODEL-${binding.modelIndex + 1}`, modelBuilding: model,
    }
  }
  const village = item.village && !/^(镇区核心|县城核心)$/.test(item.village)
  return { kind: village ? 'village' : 'site', name: village ? item.village! : item.siteName || item.village || '事件位置', lngLat: item.lngLat }
}

export function riskLocation(item: { lngLat?: MapPoint; locationTarget?: RiskLocationTarget }) {
  return item.locationTarget?.lngLat || item.lngLat
}
