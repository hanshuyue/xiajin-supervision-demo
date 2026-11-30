import { expect, it } from 'vitest'
import { applyMapCameraPose } from './map-camera-pose'

it('跨镇街和事件改变位置时，保持方向和倾角，即便 SDK 缩放过程重置了镜头', () => {
  let bearing = 30, tilt = 45, zoom = 11, center: unknown = [116, 37]
  const map = {
    getRotation: () => bearing, getPitch: () => tilt,
    setZoomAndCenter: (z: number, point: unknown) => { zoom = z; center = point; bearing = 0; tilt = 0 },
    setRotation: (v: number) => { bearing = v }, setPitch: (v: number) => { tilt = v },
  }
  const destination = [116.1, 37.1]
  applyMapCameraPose(map, 17.4, destination)
  expect({ bearing, tilt, zoom, center }).toEqual({ bearing: 30, tilt: 45, zoom: 17.4, center: destination })
  applyMapCameraPose(map, 10, [116, 37], { bearing: 0, tilt: 0 })
  expect({ bearing, tilt }).toEqual({ bearing: 0, tilt: 0 })
})
