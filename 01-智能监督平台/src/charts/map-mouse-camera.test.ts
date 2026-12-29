// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { bindMapMouseCamera } from './map-mouse-camera'

describe('高德地图鼠标旋转', () => {
  it('鼠标拖动仅调整旋转与俯仰视角、禁止鼠标平移，保留单击并清理全局监听', () => {
    const element = document.createElement('div')
    document.body.append(element)
    let tilt = 30, bearing = 0
    let status = { dragEnable: false, rotateEnable: true, pitchEnable: true }
    const camera = {
      getPitch: () => tilt, getRotation: () => bearing,
      setPitch: vi.fn((v: number) => { tilt = v }), setRotation: vi.fn((v: number) => { bearing = v }),
      panBy: vi.fn(),
      getStatus: () => status, setStatus: (value: typeof status) => { status = value },
    }
    const click = vi.fn(), changed = vi.fn()
    const unbind = bindMapMouseCamera(element, camera, { rotateWithLeft: () => true, onStart: vi.fn(), onDragging: vi.fn(), onChange: changed })
    element.addEventListener('click', click)
    const down = (button = 0, ctrlKey = false) => element.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'mouse', button, ctrlKey, clientX: 100, clientY: 100, bubbles: true, cancelable: true }))
    const move = (x: number, y: number, id = 1) => window.dispatchEvent(new PointerEvent('pointermove', { pointerId: id, clientX: x, clientY: y, cancelable: true }))
    const up = () => window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }))
    // A normal click is still delivered to the map's native target.
    down(); up(); element.click()
    expect(click).toHaveBeenCalledTimes(1)
    down()
    expect(status.dragEnable).toBe(false)
    move(101, 102)
    expect(changed).not.toHaveBeenCalled()
    move(240, 20, 2)
    expect(changed).not.toHaveBeenCalled()
    move(240, 20)
    expect(bearing).toBeGreaterThan(0)
    expect(tilt).toBeGreaterThan(30)
    move(240, -2000)
    expect(tilt).toBe(80)
    up(); element.click()
    expect(click).toHaveBeenCalledTimes(1)
    expect(status).toEqual({ dragEnable: false, rotateEnable: true, pitchEnable: true })
    // Right-drag also rotates/pitches and never pans
    camera.setRotation.mockClear()
    down(2); move(250, 20); up()
    expect(camera.setRotation).toHaveBeenCalled()
    expect(camera.panBy).not.toHaveBeenCalled()
    // Middle-drag does not pan
    down(1); move(250, 20); up()
    expect(camera.panBy).not.toHaveBeenCalled()
    window.dispatchEvent(new Event('blur'))
    expect(status.dragEnable).toBe(false)
    down(); unbind()
    expect(status.dragEnable).toBe(false)
    camera.setRotation.mockClear()
    down(); move(400, 20); up()
    expect(camera.setRotation).not.toHaveBeenCalled()
    element.remove()
  })
})
