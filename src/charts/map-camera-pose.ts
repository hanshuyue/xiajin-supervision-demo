export const DEFAULT_MAP_TILT = 55

interface CameraPort {
  getRotation(): number
  getPitch(): number
  setZoomAndCenter(zoom: number, center: unknown, immediately: boolean): void
  setRotation(bearing: number, immediately: boolean): void
  setPitch(tilt: number, immediately: boolean): void
}
/** Restore the same complete pose after changing center/zoom; do not race SDK animations. */
export function applyMapCameraPose(map: CameraPort, zoom: number, center: unknown, pose = { bearing: map.getRotation(), tilt: map.getPitch() }) {
  map.setZoomAndCenter(zoom, center, true)
  map.setRotation(pose.bearing, true)
  map.setPitch(pose.tilt, true)
  return pose
}
