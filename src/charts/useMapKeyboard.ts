import { onActivated, onBeforeUnmount, onDeactivated, onMounted } from 'vue'

/** Share the direction buttons' screen-space movement in both map engines. */
export function useMapKeyboard(root: () => HTMLElement | null, pan: (x: number, y: number) => void) {
  let active = true
  const directions: Record<string, [number, number]> = {
    KeyW: [0, -32], KeyA: [-40, 0], KeyS: [0, 32], KeyD: [40, 0],
    ArrowUp: [0, -32], ArrowLeft: [-40, 0], ArrowDown: [0, 32], ArrowRight: [40, 0],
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
    pan(...direction)
  }
  onMounted(() => window.addEventListener('keydown', keydown, true))
  onActivated(() => { active = true })
  onDeactivated(() => { active = false })
  onBeforeUnmount(() => window.removeEventListener('keydown', keydown, true))
}
