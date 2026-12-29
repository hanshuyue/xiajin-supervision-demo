import { expect, it } from 'vitest'
import { fitProjectedMap } from './map-screen-fit'
import type { MapPoint } from '@/mock/xiajin-map'

it.each([6, 14])('在倾斜投影下校正过小或过大的县界，避开侧栏和底部工具条（初始缩放 %d）', initialZoom => {
  let zoom = initialZoom, cx = 0, cy = 0
  const map = {
    getZoom: () => zoom,
    setZoom: (value: number) => { zoom = value },
    panBy: (x: number, y: number) => { const scale = 2 ** (zoom - 8); cx -= x / scale; cy -= y / (scale * .55) },
    lngLatToContainer: ([x, y]: MapPoint) => ({ x: 720 + (x - cx) * 2 ** (zoom - 8), y: 420 + (y - cy) * 2 ** (zoom - 8) * .55 }),
  }
  const points: MapPoint[] = [[0, 0], [240, 10], [210, 160], [-10, 140]]
  const viewport = { left: 318, top: 180, right: 1096, bottom: 620, width: 778, height: 440, mapWidth: 1440, mapHeight: 842 }
  fitProjectedMap(map, points, viewport, 13)
  const projected = points.map(map.lngLatToContainer)
  const xs = projected.map(p => p.x), ys = projected.map(p => p.y)
  expect(Math.min(...xs)).toBeGreaterThanOrEqual(viewport.left + 23)
  expect(Math.max(...xs)).toBeLessThanOrEqual(viewport.right - 23)
  expect(Math.min(...ys)).toBeGreaterThanOrEqual(viewport.top + 23)
  expect(Math.max(...ys)).toBeLessThanOrEqual(viewport.bottom - 23)
  expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo((viewport.left + viewport.right) / 2)
  expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(viewport.width * .9)
})

it('无效投影不会写入无效视角', () => {
  const map = { getZoom: () => 10, lngLatToContainer: () => ({ x: NaN, y: 0 }), setZoom: () => { throw new Error('invalid zoom') }, panBy: () => { throw new Error('invalid pan') } }
  fitProjectedMap(map, [[116, 37]], { left: 0, top: 0, right: 500, bottom: 400, width: 500, height: 400, mapWidth: 500, mapHeight: 400 }, 13)
})
