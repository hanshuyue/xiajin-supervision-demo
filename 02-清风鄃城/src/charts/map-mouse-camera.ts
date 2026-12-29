interface Camera {
  getPitch(): number
  getRotation(): number
  setPitch(value: number, immediately: boolean): void
  setRotation(value: number, immediately: boolean): void
  panBy(x: number, y: number): void
  getStatus(): { dragEnable: boolean; rotateEnable: boolean; pitchEnable: boolean }
  setStatus(value: { dragEnable: boolean; rotateEnable: boolean; pitchEnable: boolean }): void
}

/** Capture mouse drag gestures to adjust 3D view (rotate & pitch) only — no mouse panning. Ordinary clicks remain native. */
export function bindMapMouseCamera(element: HTMLElement, camera: Camera, options: {
  rotateWithLeft: () => boolean
  onStart: () => void
  onChange: (tilt: number, bearing: number) => void
  onDragging: (dragging: boolean) => void
}) {
  let gesture: { id: number; x: number; y: number; tilt: number; bearing: number; moved: boolean } | null = null
  let suppressClick = false
  let savedStatus: ReturnType<Camera['getStatus']> | null = null
  const stop = (event: Event) => { event.preventDefault(); event.stopImmediatePropagation() }
  function down(event: PointerEvent) {
    if (event.pointerType === 'touch' || gesture || ![0, 2].includes(event.button)) return
    suppressClick = false
    options.onStart()
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, tilt: camera.getPitch(), bearing: camera.getRotation(), moved: false }
    const status = camera.getStatus()
    savedStatus = { dragEnable: false, rotateEnable: status.rotateEnable, pitchEnable: status.pitchEnable }
    // Keep native click events, but prevent native pan/rotation from fighting this gesture.
    camera.setStatus({ dragEnable: false, rotateEnable: false, pitchEnable: false })
  }
  function move(event: PointerEvent) {
    if (!gesture || gesture.id !== event.pointerId) return
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y
    if (!gesture.moved && Math.hypot(dx, dy) < 4) return
    gesture.moved = true
    // Keep receiving the gesture even when the pointer crosses an overlay or leaves the map.
    if (!element.hasPointerCapture?.(event.pointerId)) element.setPointerCapture?.(event.pointerId)
    suppressClick = true
    options.onDragging(true)
    stop(event)
    camera.setRotation(((gesture.bearing + dx * .42) % 360 + 360) % 360, true)
    camera.setPitch(Math.max(0, Math.min(80, gesture.tilt - dy * .28)), true)
    options.onChange(camera.getPitch(), camera.getRotation())
  }
  function end(event?: Event) {
    if (event && 'pointerId' in event && gesture && gesture.id !== event.pointerId) return
    if (gesture && element.hasPointerCapture?.(gesture.id)) element.releasePointerCapture(gesture.id)
    gesture = null
    if (savedStatus) { camera.setStatus(savedStatus); savedStatus = null }
    options.onDragging(false)
  }
  function click(event: MouseEvent) {
    if (!suppressClick) return
    suppressClick = false
    stop(event)
  }
  function menu(event: MouseEvent) { event.preventDefault() }
  element.addEventListener('pointerdown', down, true)
  element.addEventListener('click', click, true)
  element.addEventListener('contextmenu', menu)
  window.addEventListener('pointermove', move, { capture: true, passive: false })
  window.addEventListener('pointerup', end, true)
  window.addEventListener('pointercancel', end, true)
  window.addEventListener('blur', end)
  return () => {
    end()
    element.removeEventListener('pointerdown', down, true)
    element.removeEventListener('click', click, true)
    element.removeEventListener('contextmenu', menu)
    window.removeEventListener('pointermove', move, true)
    window.removeEventListener('pointerup', end, true)
    window.removeEventListener('pointercancel', end, true)
    window.removeEventListener('blur', end)
  }
}
