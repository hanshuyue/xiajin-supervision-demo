import type { MapPoint } from '@/mock/xiajin-map'
import type { MapViewport } from './map-viewport'

interface ProjectedMap {
  lngLatToContainer(point: MapPoint): { x: number; y: number }
  getZoom(): number
  setZoom(zoom: number, immediately: boolean): void
  panBy(x: number, y: number): void
}

/** Fit the actual pitched outline, rather than a flat geographic bounding rectangle. */
export function fitProjectedMap(map: ProjectedMap, points: MapPoint[], viewport: MapViewport, maxZoom: number) {
  const gutter = 24
  const availableWidth = Math.max(48, viewport.width - gutter * 2)
  const availableHeight = Math.max(48, viewport.height - gutter * 2)
  const centerX = (viewport.left + viewport.right) / 2
  const centerY = (viewport.top + viewport.bottom) / 2
  for (let pass = 0; pass < 6; pass++) {
    const pixels = points.map(point => map.lngLatToContainer(point))
    if (!pixels.length || pixels.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return
    const left = Math.min(...pixels.map(p => p.x)), right = Math.max(...pixels.map(p => p.x))
    const top = Math.min(...pixels.map(p => p.y)), bottom = Math.max(...pixels.map(p => p.y))
    if (right - left < 1 || bottom - top < 1) return
    const ratio = Math.min(availableWidth / (right - left), availableHeight / (bottom - top))
    const zoom = map.getZoom()
    const nextZoom = Math.max(3, Math.min(maxZoom, zoom + Math.max(-2, Math.min(2, Math.log2(ratio)))))
    // Recenter first. The SDK keeps the pan and zoom synchronous when animation is disabled.
    const dx = centerX - (left + right) / 2, dy = centerY - (top + bottom) / 2
    map.panBy(dx, dy)
    if (Math.abs(nextZoom - zoom) > .01) map.setZoom(nextZoom, true)
    if (Math.abs(nextZoom - zoom) < .01 && Math.abs(dx) < 1 && Math.abs(dy) < 1) break
  }
}
