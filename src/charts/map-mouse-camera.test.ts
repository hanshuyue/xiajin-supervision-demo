// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { bindMapMouseCamera } from './map-mouse-camera'

describe('高德地图鼠标旋转', () => {
  it('默认左键拖动更新镜头，保留单击，恢复 SDK 状态并清理全局监听', () => {
    const element = document.createElement('div')
    document.body.append(element)
    let tilt = 30, bearing = 0, rotate = true
    let status = { dragEnable: true, rotateEnable: true, pitchEnable: true }
    const camera = {
      getPitch: () => tilt, getRotation: () => bearing,
      setPitch: vi.fn((v: number) => { tilt = v }), setRotation: vi.fn((v: number) => { bearing = v }),
      panBy: vi.fn(),
      getStatus: () => status, setStatus: (value: typeof status) => { status = value },
    }
    const click = vi.fn(), changed = vi.fn()
    const unbind = bindMapMouseCamera(element, camera, { rotateWithLeft: () => rotate, onStart: vi.fn(), onDragging: vi.fn(), onChange: changed })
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
    expect(tilt).toBe(60)
    up(); element.click()
    expect(click).toHaveBeenCalledTimes(1)
    expect(status).toEqual({ dragEnable: true, rotateEnable: true, pitchEnable: true })
    rotate = false
    camera.setRotation.mockClear()
    down(); move(250, 20); up()
    expect(camera.setRotation).not.toHaveBeenCalled()
    expect(camera.panBy).toHaveBeenLastCalledWith(150, -80)
    down(2); move(250, 20); up()
    expect(camera.setRotation).toHaveBeenCalled()
    rotate = true
    camera.panBy.mockClear()
    down(2); move(160, 140); move(180, 150); up()
    expect(camera.panBy.mock.calls).toEqual([[60, 40], [20, 10]])
    rotate = false
    camera.setRotation.mockClear()
    down(0, true); move(250, 20)
    expect(camera.setRotation).toHaveBeenCalled()
    window.dispatchEvent(new Event('blur'))
    expect(status.dragEnable).toBe(true)
    down(); unbind()
    expect(status.dragEnable).toBe(true)
    camera.setRotation.mockClear()
    down(); move(400, 20); up()
    expect(camera.setRotation).not.toHaveBeenCalled()
    element.remove()
  })
})
