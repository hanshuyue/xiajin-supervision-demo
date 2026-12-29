// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { geographicBounds, observeMapViewport, readMapViewport, viewportMargins } from './map-viewport'
import { countyOutlineLngLat } from '@/mock/xiajin-map'

afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers() })
function rect(element: Element, x: number, y: number, width: number, height: number) {
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({ x, y, left: x, top: y, right: x + width, bottom: y + height, width, height, toJSON: () => ({}) })
}
describe('县域完整适配与面板避让', () => {
  it('纯图切换期间合并尺寸变化，等侧栏收起后只适配一次', () => {
    vi.useFakeTimers()
    let resized: () => void = () => {}, mutated: () => void = () => {}
    vi.stubGlobal('ResizeObserver', class { constructor(callback: () => void) { resized = callback } observe() {} disconnect() {} })
    vi.stubGlobal('MutationObserver', class { constructor(callback: () => void) { mutated = callback } observe() {} disconnect() {} })
    document.body.innerHTML = '<div class="cockpit"><main class="ck-stage"><div id="map"></div><aside class="ck-left"></aside></main></div>'
    const map = document.querySelector<HTMLElement>('#map')!, rail = document.querySelector<HTMLElement>('.ck-left')!
    rect(map, 0, 0, 1440, 900)
    rect(rail, 14, 10, 288, 880)
    const changed = vi.fn(), stop = observeMapViewport(map, true, changed)
    expect(changed).toHaveBeenCalledTimes(1)
    mutated()
    vi.advanceTimersByTime(80)
    resized()
    vi.advanceTimersByTime(200)
    expect(changed).toHaveBeenCalledTimes(1)
    rail.style.opacity = '0'
    resized()
    vi.advanceTimersByTime(80)
    expect(changed).toHaveBeenCalledTimes(2)
    expect(changed.mock.lastCall![0].left).toBe(16)
    stop()
    resized()
    stop()
    vi.advanceTimersByTime(500)
    expect(changed).toHaveBeenCalledTimes(2)
  })
  it.each([[1440, 900, 288, 304], [1920, 1080, 328, 344], [2560, 1440, 328, 344]])('在 %d×%d 大屏上避开面板和工具栏，使用整条真实县界', (width, height, leftWidth, rightWidth) => {
    document.body.innerHTML = '<main class="ck-stage"><div id="map"><div class="hud-bar"></div></div><aside class="ck-left"></aside><aside class="ck-right"></aside><div class="ck-top-overlay"></div><div class="ck-bottom-strip"></div></main>'
    const map = document.querySelector<HTMLElement>('#map')!
    rect(map, 0, 58, width, height - 58)
    rect(document.querySelector('.ck-left')!, 14, 68, leftWidth, height - 78)
    rect(document.querySelector('.ck-right')!, width - rightWidth - 14, 68, rightWidth, height - 78)
    rect(document.querySelector('.ck-top-overlay')!, leftWidth + 28, 68, width - leftWidth - rightWidth - 56, 142)
    rect(document.querySelector('.ck-bottom-strip')!, leftWidth + 28, height - 70, width - leftWidth - rightWidth - 56, 60)
    rect(document.querySelector('.hud-bar')!, leftWidth + 28, height - 150, width - leftWidth - rightWidth - 56, 75)
    const viewport = readMapViewport(map, true), margins = viewportMargins(viewport)
    expect(viewport.left).toBeGreaterThan(leftWidth + 14)
    expect(viewport.right).toBeLessThan(width - rightWidth - 14)
    expect(viewport.top).toBeGreaterThan(152)
    expect(viewport.bottom).toBeLessThan(height - 150 - 58)
    expect(margins[2] + margins[3]).toBeLessThan(width)
    expect(margins[0] + margins[1]).toBeLessThan(height - 58)
    const bounds = geographicBounds(countyOutlineLngLat)
    expect(countyOutlineLngLat.every(([lng, lat]) => lng >= bounds.southWest[0] && lng <= bounds.northEast[0] && lat >= bounds.southWest[1] && lat <= bounds.northEast[1])).toBe(true)
  })
  it('纯图时不为隐藏侧栏留白，小屏底部详情只避让底边', () => {
    document.body.innerHTML = '<main class="ck-stage"><div id="map"></div><aside class="ck-left" style="opacity:0"></aside><aside class="ck-right"></aside></main>'
    const map = document.querySelector<HTMLElement>('#map')!
    rect(map, 0, 0, 600, 900)
    rect(document.querySelector('.ck-left')!, -300, 0, 288, 900)
    rect(document.querySelector('.ck-right')!, 10, 620, 580, 270)
    const viewport = readMapViewport(map, true)
    expect(viewport.left).toBe(16)
    expect(viewport.right).toBe(584)
    expect(viewport.bottom).toBe(604)
  })
})
