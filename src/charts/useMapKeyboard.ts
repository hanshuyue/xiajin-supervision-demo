import { onActivated, onBeforeUnmount, onDeactivated, onMounted } from 'vue'

/** Share the direction buttons' screen-space movement in both map engines. */
export function useMapKeyboard(root: () => HTMLElement | null, pan: (x: number, y: number) => void) {
  let active = true
  const directions: Record<string, [number, number]> = {
    KeyW: [0, -32], KeyA: [-40, 0], KeyS: [0, 32], KeyD: [40, 0],
    ArrowUp: [0, -32], ArrowLeft: [-40, 0], ArrowDown: [0, 32], ArrowRight: [40, 0],
  }
  const pressed = new Set<string>()
  let rafId = 0
  let rafTicked = false
  let lastTs = 0

  function stopLoop() {
    if (rafId) {
      window.cancelAnimationFrame?.(rafId)
      rafId = 0
    }
    rafTicked = false
    lastTs = 0
    pressed.clear()
  }

  function step(ts: number) {
    if (!active || !pressed.size) {
      rafId = 0
      rafTicked = false
      lastTs = 0
      return
    }
    const element = root()
    if (!element || !element.getClientRects().length || document.querySelector('[aria-modal="true"], dialog[open]')) {
      stopLoop()
      return
    }
    rafTicked = true
    const dt = lastTs ? Math.min(0.05, Math.max(0.008, (ts - lastTs) / 1000)) : 0.016
    lastTs = ts
    let vx = 0
    let vy = 0
    for (const code of pressed) {
      const dir = directions[code]
      if (!dir) continue
      vx += Math.sign(dir[0])
      vy += Math.sign(dir[1])
    }
    if (vx !== 0 || vy !== 0) {
      const len = Math.hypot(vx, vy) || 1
      // 平滑 60fps 持续移动，支持 W+D 等斜向丝滑漫游
      const speedPxPerSec = 360
      pan((vx / len) * speedPxPerSec * dt, (vy / len) * speedPxPerSec * dt)
    }
    rafId = window.requestAnimationFrame(step)
  }

  function keydown(event: KeyboardEvent) {
    const element = root()
    if (!active || !element || !element.getClientRects().length || event.defaultPrevented
      || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return
    const target = event.target
    if (target instanceof Element && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"]')) return
    if (document.querySelector('[aria-modal="true"], dialog[open]')) return
    const direction = directions[event.code]
    if (!direction) return
    event.preventDefault()
    if (event.repeat && rafTicked) return
    pan(...direction)
    if (!pressed.has(event.code)) {
      pressed.add(event.code)
      if (!rafId && typeof window.requestAnimationFrame === 'function') {
        lastTs = 0
        rafId = window.requestAnimationFrame(step)
      }
    }
  }

  function keyup(event: KeyboardEvent) {
    if (!pressed.has(event.code)) return
    pressed.delete(event.code)
    if (!pressed.size) stopLoop()
  }

  onMounted(() => {
    window.addEventListener('keydown', keydown, true)
    window.addEventListener('keyup', keyup, true)
    window.addEventListener('blur', stopLoop)
  })
  onActivated(() => { active = true })
  onDeactivated(() => { active = false; stopLoop() })
  onBeforeUnmount(() => {
    stopLoop()
    window.removeEventListener('keydown', keydown, true)
    window.removeEventListener('keyup', keyup, true)
    window.removeEventListener('blur', stopLoop)
  })
}
