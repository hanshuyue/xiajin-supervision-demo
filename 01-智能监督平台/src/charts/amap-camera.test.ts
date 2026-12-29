// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import AmapXiajin from './AmapXiajin.vue'
import type { RiskItem } from '@/stores/risk'

const sdk = vi.hoisted(() => {
  class Overlay {
    on() {} setOptions() {} setStyle() {} setContent() {} show() {} hide() {}
  }
  class Map {
    bearing = 0; tilt = 0; zoom = 10; center: unknown
    zoomCalls = 0
    handlers: Record<string, (() => void)[]> = {}
    on(event: string, callback: () => void) { (this.handlers[event] ||= []).push(callback) }
    emit(event: string) { this.handlers[event]?.forEach(callback => callback()) }
    getRotation() { return this.bearing } getPitch() { return this.tilt } getZoom() { return this.zoom }
    setRotation(value: number) { this.bearing = value; this.emit('rotatechange') }
    setPitch(value: number) { this.tilt = value; this.emit('pitchchange') }
    setZoomAndCenter(zoom: number, center: unknown) { this.zoomCalls++; this.zoom = zoom; this.center = center; this.bearing = 0; this.tilt = 0 }
    getFitZoomAndCenterByBounds() { return [10, [116, 37]] }
    getStatus() { return { dragEnable: true, rotateEnable: true, pitchEnable: true } }
    setStatus() {} setFeatures() {} setMapStyle() {} resize() {} add() {} remove() {}
    destroy() { this.bearing = 0; this.emit('rotatechange') }
  }
  let map: Map
  const AMap = {
    Map: class extends Map { constructor() { super(); map = this } },
    Buildings: Overlay, Polygon: Overlay, Polyline: Overlay, Circle: Overlay, Marker: Overlay,
    Bounds: class {}, Pixel: class {},
    TileLayer: { Satellite: Overlay, RoadNet: Overlay }, createDefaultLayer: () => ({}),
  }
  return { AMap, current: () => map }
})
vi.mock('@/app/amap', () => ({ loadAmap: async () => sdk.AMap }))
vi.mock('./amap-buildings-gl', () => ({ createAmapBuildingLayer: () => null }))
vi.mock('@/services/weather', async original => ({ ...await original<typeof import('@/services/weather')>(), fetchXiajinWeather: vi.fn().mockResolvedValue(null) }))

it('受控方向按钮使用新值，下钻只定位一次，底图和数据更新保留视角，卸载不回写方向', async () => {
  const item: RiskItem = { id: 'one', town: 'qinghe', village: '张法寺村', title: '租金问题', domain: '三资管理', dept: '村级', level: 'high', status: 'open', lngLat: [116.16, 36.98], to: '/test' }
  const updateBearing = vi.fn((value: number) => { void wrapper.setProps({ bearing: value }) })
  const wrapper = mount(AmapXiajin, { props: { data: {}, items: [item], mode: 'amap-3d', showDetail: false, bearing: 0, 'onUpdate:bearing': updateBearing }, global: { stubs: { WeatherCanvas: true, SolarWeatherHud: true, RiskPointDrawer: true } } })
  await flushPromises()
  expect(wrapper.emitted('fallback')).toBeUndefined()
  const map = sdk.current()
  expect(map.getPitch()).toBe(55)
  await wrapper.get('[aria-label="向右旋转地图"]').trigger('click')
  expect(map.getRotation()).toBe(30)
  const before = map.zoomCalls
  await wrapper.setProps({ selected: 'qinghe', selectedVillage: '张法寺村', focusedRiskId: 'one' })
  expect(map.zoomCalls - before).toBe(1)
  expect(map.center).toEqual(item.lngLat)
  expect(map.getRotation()).toBe(30)
  const positioned = map.zoomCalls
  await wrapper.setProps({ mode: 'amap-sat', items: [{ ...item, status: 'confirmed' }] })
  expect(map.zoomCalls).toBe(positioned)
  expect(map.getRotation()).toBe(30)
  updateBearing.mockClear()
  wrapper.unmount()
  expect(updateBearing).not.toHaveBeenCalled()
})
