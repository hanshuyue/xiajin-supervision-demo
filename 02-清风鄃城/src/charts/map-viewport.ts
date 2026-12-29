import type { MapPoint } from '@/mock/xiajin-map'

export interface MapViewport { left: number; top: number; right: number; bottom: number; width: number; height: number; mapWidth: number; mapHeight: number }
const overlays = '.ck-left,.ck-right,.ck-top-overlay,.ck-bottom-dock,.ck-bottom-strip,.hud-bar,.amap-crumb,.map-arrival,.offline-status'

/** Read the actual free map area, including presentation panels and the map toolbar. */
export function readMapViewport(element: HTMLElement, fullbleed = false): MapViewport {
  const box = element.getBoundingClientRect()
  const width = box.width || element.clientWidth || 480, height = box.height || element.clientHeight || 350
  let left = 16, top = 16, right = width - 16, bottom = height - 16
  const cockpit = element.closest('.bm-stage')
  if(cockpit){
    const dock=cockpit.querySelector('.bm-left-dock')
    const drawer=cockpit.querySelector('.bm-drawer')
    if(dock) left=Math.max(left,dock.getBoundingClientRect().right-box.left+10)
    if(drawer) right=Math.min(right,drawer.getBoundingClientRect().left-box.left-10)
    top=100
    bottom=height-32
  }
  const stage = cockpit ? null : fullbleed ? element.closest('.ck-stage') : element
  for (const overlay of stage?.querySelectorAll<HTMLElement>(overlays) || []) {
    const style = getComputedStyle(overlay), rect = overlay.getBoundingClientRect()
    if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0 || !rect.width || !rect.height) continue
    const x0 = rect.left - box.left, x1 = rect.right - box.left, y0 = rect.top - box.top, y1 = rect.bottom - box.top
    if (x1 <= 0 || x0 >= width || y1 <= 0 || y0 >= height) continue
    if (overlay.matches('.ck-left')) left = Math.max(left, x1 + 16)
    else if (overlay.matches('.ck-right') && rect.width < width * .65) right = Math.min(right, x0 - 16)
    else if (overlay.matches('.ck-bottom-dock,.ck-bottom-strip,.hud-bar,.ck-right')) bottom = Math.min(bottom, y0 - 16)
    else top = Math.max(top, y1 + 16)
  }
  // Keep a usable viewport when a small embedding surface has not finished laying out.
  if (right - left < 100) { left = 16; right = width - 16 }
  if (bottom - top < 100) { top = 16; bottom = height - 16 }
  return { left, top, right, bottom, width: right - left, height: bottom - top, mapWidth: width, mapHeight: height }
}

/** AMap's margin order is top, bottom, left, right. */
export function viewportMargins(viewport: MapViewport, gutter = 24): [number, number, number, number] {
  return [viewport.top + gutter, viewport.mapHeight - viewport.bottom + gutter, viewport.left + gutter, viewport.mapWidth - viewport.right + gutter]
}

export function geographicBounds(points: MapPoint[]) {
  return {
    southWest: [Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1]))] as MapPoint,
    northEast: [Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1]))] as MapPoint,
  }
}

export function observeMapViewport(element: HTMLElement, fullbleed: boolean, onChange: (viewport: MapViewport) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined, last = '', settlingUntil = 0
  const notify = () => {
    const viewport = readMapViewport(element, fullbleed), key = JSON.stringify(viewport)
    if (key !== last) { last = key; onChange(viewport) }
  }
  // 切换双栏/纯图时，ResizeObserver 不能抢在侧栏过渡结束前反复适配镜头。
  const schedule = (delay = 40) => { clearTimeout(timer); timer = setTimeout(notify, Math.max(delay, settlingUntil - Date.now())) }
  const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => schedule())
  const stage = fullbleed ? element.closest('.ck-stage') : element
  resize?.observe(element)
  for (const overlay of stage?.querySelectorAll<HTMLElement>(overlays) || []) resize?.observe(overlay)
  const mutation = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => {
    settlingUntil = Date.now() + 360
    schedule()
  })
  const cockpit = element.closest('.bm-stage,.cockpit')
  if (cockpit) mutation?.observe(cockpit, { attributes: true, attributeFilter: ['class'] })
  notify()
  return () => { clearTimeout(timer); resize?.disconnect(); mutation?.disconnect() }
}
