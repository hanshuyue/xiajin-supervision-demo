// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import TownHeatMap from './TownHeatMap.vue'
import { resolveRiskGeo } from '@/mock/risk-geo'
import { resolveRiskLocation } from '@/mock/risk-location'
import { lngLatToSvg } from '@/mock/xiajin-map'
import type { RiskItem } from '@/stores/risk'

vi.mock('@/app/amap', () => ({ isAmapConfigured: false }))
vi.mock('@/services/weather', async importOriginal => ({
  ...await importOriginal<typeof import('@/services/weather')>(),
  fetchXiajinWeather: vi.fn().mockResolvedValue(null),
}))

describe('离线建模的鼠标视角', () => {
  it('切换底图、下钻和刷新数据不擅自转动，复位保留当前范围并归北', async () => {
    const wrapper = mount(TownHeatMap, { props: { data: {}, showDetail: false }, global: { stubs: { AmapXiajin: true, WeatherCanvas: true, SolarWeatherHud: true, RiskPointDrawer: true } } })
    expect(wrapper.get('[aria-label="切换鼠标旋转模式"]').attributes('aria-pressed')).toBe('true')
    await wrapper.get('[aria-label="向右旋转地图"]').trigger('click')
    await wrapper.setProps({ initialMode: 'gov' })
    expect(wrapper.get('.st-stage').attributes('style')).toContain('rotateZ(30.0deg)')
    await wrapper.get('[aria-label="向右平移地图"]').trigger('click')
    const camera = wrapper.get('.st-stage').attributes('style')
    await wrapper.setProps({ data: { qinghe: { count: 5, level: 'high' } } })
    expect(wrapper.get('.st-stage').attributes('style')).toBe(camera)
    await wrapper.setProps({ selected: 'qinghe', selectedVillage: '和盛村' })
    expect(wrapper.get('.st-stage').attributes('style')).toContain('rotateZ(30.0deg)')
    const scope = wrapper.get('[aria-label="夏津县乡镇监督风险沙盘图"]').attributes('viewBox')
    await wrapper.findAll('button').find(b => b.text() === '复位')!.trigger('click')
    expect(wrapper.get('[aria-label="夏津县乡镇监督风险沙盘图"]').attributes('viewBox')).toBe(scope)
    expect(wrapper.get('.st-stage').attributes('style')).toContain('rotateZ(0.0deg)')
    wrapper.unmount()
  })
  it('平移按钮四向移动且保持角度，已命名无事件村社也可定位', async () => {
    const wrapper = mount(TownHeatMap, { props: { data: {}, selected: 'qinghe', showDetail: false }, global: { stubs: { AmapXiajin: true, WeatherCanvas: true, SolarWeatherHud: true, RiskPointDrawer: true } } })
    expect(wrapper.find('[aria-label="定位和盛村演示片区"]').exists()).toBe(true)
    const stage = wrapper.get('.st-stage'), start = stage.attributes('style')
    await wrapper.get('[aria-label="向右平移地图"]').trigger('click')
    expect(stage.attributes('style')).not.toBe(start)
    await wrapper.get('[aria-label="向左平移地图"]').trigger('click')
    expect(stage.attributes('style')).toBe(start)
    await wrapper.get('[aria-label="向上平移地图"]').trigger('click')
    expect(stage.attributes('style')).not.toBe(start)
    await wrapper.get('[aria-label="向下平移地图"]').trigger('click')
    expect(stage.attributes('style')).toBe(start)
    const beforeZoom = stage.attributes('style')
    await wrapper.get('[aria-label="放大地图"]').trigger('click')
    expect(stage.attributes('style')).not.toBe(beforeZoom)
    await wrapper.get('[aria-label="定位和盛村演示片区"]').trigger('click')
    expect(wrapper.emitted('select-village')?.[0]).toEqual(['和盛村'])
    await wrapper.setProps({ selectedVillage: '和盛村' })
    expect(wrapper.get('[aria-label="夏津县乡镇监督风险沙盘图"]').attributes('viewBox')).not.toBe('0 0 480 350')
    wrapper.unmount()
  })
  it('选村进入村社近景，点击建筑事件直接居中该模型，关闭后返回原村', async () => {
    const geo = resolveRiskGeo({ id: 'factory', town: 'qinghe', title: '禾丰村厂房问题' })
    const item: RiskItem = { ...geo, id: 'AS-SZ-HT-2026-021-lowprice', town: 'qinghe', title: '禾丰村厂房问题', featureKey: 'assets', domain: '三资管理', dept: '村级', level: 'high', status: 'open', to: '/test' }
    item.locationTarget = resolveRiskLocation(item)
    const wrapper = mount(TownHeatMap, { props: { data: {}, items: [item], selected: 'qinghe', showDetail: false }, global: { stubs: { AmapXiajin: true, WeatherCanvas: true, SolarWeatherHud: true, RiskPointDrawer: true } } })
    const svg = wrapper.get('[aria-label="夏津县乡镇监督风险沙盘图"]')
    const overview = svg.attributes('viewBox')
    await wrapper.setProps({ selectedVillage: '禾丰村' })
    expect(svg.attributes('viewBox')).not.toBe(overview)
    const villageView = svg.attributes('viewBox')
    await wrapper.setProps({ focusedRiskId: item.id })
    const box = svg.attributes('viewBox')!.split(' ').map(Number)
    const [x, y] = lngLatToSvg(item.locationTarget!.lngLat)
    expect(box[0]! + box[2]! / 2).toBeCloseTo(x)
    expect(box[1]! + box[3]! / 2).toBeCloseTo(y)
    expect(box[2]).toBeLessThan(Number(villageView!.split(' ')[2]))
    expect(wrapper.find('path > title').text()).toBe('当前事件示意楼栋')
    await wrapper.setProps({ focusedRiskId: '' })
    expect(svg.attributes('viewBox')).toBe(villageView)
    wrapper.unmount()
  })
  it('左键平移，右键和 Ctrl 左键旋转倾斜，滚轮缩放，拖动不误选镇街', async () => {
    const wrapper = mount(TownHeatMap, {
      props: { data: {} },
      global: { stubs: { AmapXiajin: true, WeatherCanvas: true, SolarWeatherHud: true, RiskPointDrawer: true } },
    })
    const map = wrapper.get('.sandtable'), stage = wrapper.get('.st-stage')
    const start = stage.attributes('style')!
    const tilt = () => Number(wrapper.get('[aria-label="地图倾斜角度"]').element.getAttribute('value'))
    await wrapper.get('[aria-label="展开自由视角设置"]').trigger('click')
    const startTilt = tilt()
    await wrapper.get('[aria-label="切换鼠标平移模式"]').trigger('click')
    await map.trigger('pointerdown', { button: 0, pointerId: 1, clientX: 200, clientY: 200 })
    await map.trigger('pointermove', { pointerId: 1, clientX: 280, clientY: 240 })
    await map.trigger('pointerup', { pointerId: 1 })
    expect(stage.attributes('style')).not.toBe(start)
    expect(tilt()).toBe(startTilt)
    await wrapper.get('.cell').trigger('click')
    expect(wrapper.emitted('select')).toBeUndefined()
    await wrapper.get('.cell').trigger('click')
    expect(wrapper.emitted('select')).toHaveLength(1)
    await map.trigger('pointerdown', { button: 2, pointerId: 2, clientX: 200, clientY: 200 })
    await map.trigger('pointermove', { pointerId: 2, clientX: 400, clientY: -600 })
    await map.trigger('pointerup', { pointerId: 2 })
    expect(tilt()).toBe(60)
    await map.trigger('pointerdown', { button: 0, ctrlKey: true, pointerId: 3, clientX: 200, clientY: 200 })
    await map.trigger('pointermove', { pointerId: 3, clientX: 200, clientY: 1200 })
    await map.trigger('pointerup', { pointerId: 3 })
    expect(tilt()).toBe(0)
    await wrapper.get('[aria-label="切换鼠标旋转模式"]').trigger('click')
    await map.trigger('pointerdown', { button: 0, pointerId: 5, clientX: 200, clientY: 200 })
    await map.trigger('pointermove', { pointerId: 5, clientX: 300, clientY: 100 })
    await map.trigger('pointerup', { pointerId: 5 })
    expect(tilt()).toBeGreaterThan(0)
    const beforeZoom = stage.attributes('style')
    await map.trigger('wheel', { deltaY: -120 })
    expect(stage.attributes('style')).not.toBe(beforeZoom)
    // Slider interaction must not also start a map drag.
    const afterZoom = stage.attributes('style')
    await wrapper.get('[aria-label="地图旋转方向"]').trigger('pointerdown', { button: 0, pointerId: 4, clientX: 0, clientY: 0 })
    await map.trigger('pointermove', { pointerId: 4, clientX: 300, clientY: 300 })
    expect(stage.attributes('style')).toBe(afterZoom)
    wrapper.unmount()
  })
})
