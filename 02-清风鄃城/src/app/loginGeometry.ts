import { towns } from '@/mock/geo'
import { REAL_GEO_BOUNDS as bounds, realTownCentersLngLat, realCountyOutlineLngLat, realInternalBordersLngLat, type LngLatPoint } from '@/mock/xiajin-boundaries'

function project([lng,lat]: LngLatPoint) {
  return [Math.round((lng-bounds.minLng)*1320),Math.round((bounds.maxLat-lat)*1060)]
}
const path = (points: LngLatPoint[]) => 'M'+points.map(project).join('L')
const outline = path(realCountyOutlineLngLat)+'Z'
const borders = realInternalBordersLngLat.map(path).join(' ')
const nodes = towns.filter(t=>t.kind!=='开发区').map(t=>project(realTownCentersLngLat[t.id]!)).sort((a,b)=>a[0]-b[0])
export { outline, borders, nodes }
