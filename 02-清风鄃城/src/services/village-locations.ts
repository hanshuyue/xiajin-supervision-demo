import { realVillageAnchors } from '@/mock/xiajin-villages'

/** Static verified public village anchors: no runtime geocoding, offset points or paid service. */
export function villagePosition(townId: string, name: string) {
  const anchor = realVillageAnchors.find(p => p.townId === townId && p.village === name)
  return anchor ? { lngLat: anchor.lngLat, source: `高德地图 · ${anchor.anchorName} · GCJ-02 · 村庄级公共服务点，非实际资产坐标` } : undefined
}
