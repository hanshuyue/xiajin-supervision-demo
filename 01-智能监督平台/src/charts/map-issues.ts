import type { RiskItem } from '@/stores/risk'

export function issuesForTown(items: RiskItem[], town?: string) {
  return town ? items.filter(i => i.town === town) : []
}

/** 聚合只改变显示方式，不移动或伪造业务坐标。 */
export function groupTownIssues(items: RiskItem[], town?: string) {
  const groups = new Map<string, { key: string; label: string; position: [number, number]; items: RiskItem[] }>()
  for (const item of issuesForTown(items, town)) {
    if (!item.lngLat) continue
    const key = item.village || item.siteName || '镇区事项'
    const group = groups.get(key)
    if (group) group.items.push(item)
    else groups.set(key, { key, label: key, position: item.lngLat, items: [item] })
  }
  return [...groups.values()]
}

export function filterTownIssues(items: RiskItem[], town: string, filters: { query?: string; village?: string; domain?: string; stage?: string } = {}) {
  const query = filters.query?.trim().toLowerCase()
  return issuesForTown(items, town).filter(i =>
    (!query || `${i.id} ${i.title} ${i.village || ''}`.toLowerCase().includes(query)) &&
    (!filters.village || (i.village || i.siteName || '镇区事项') === filters.village) &&
    (!filters.domain || i.domain === filters.domain) &&
    (!filters.stage || i.processStage === filters.stage),
  )
}
