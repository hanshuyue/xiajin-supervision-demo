import { nextTick, onBeforeUnmount, watch, type Ref } from 'vue'

type Layer = { element: HTMLElement; close: () => void; restore: HTMLElement | null }
const layers: Layer[] = []
const inerted = new Map<HTMLElement, boolean>()
const focusable = 'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]'
function updateBackground() {
  for (const [element, previous] of inerted) element.inert = previous
  inerted.clear()
  const top = layers.at(-1)
  if (!top) return
  for (const element of document.body.children) {
    if (!(element instanceof HTMLElement) || element.contains(top.element) || element.matches('.ui-select-pop,.ui-select-mask')) continue
    inerted.set(element, element.inert)
    element.inert = true
  }
}
function keydown(event: KeyboardEvent) {
  const top = layers.at(-1)
  if (!top) return
  if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); top.close() }
  if (event.key === 'Tab') {
    const items = [...top.element.querySelectorAll<HTMLElement>(focusable)].filter(el => el.getClientRects().length && !el.closest('[inert]'))
    const first = items[0] || top.element, last = items.at(-1) || top.element
    if (event.shiftKey && (document.activeElement === first || !top.element.contains(document.activeElement))) { event.preventDefault(); last.focus() }
    else if (!event.shiftKey && (document.activeElement === last || !top.element.contains(document.activeElement))) { event.preventDefault(); first.focus() }
  }
}
export function useOverlay(open: () => boolean, element: Ref<HTMLElement | undefined>, close: () => void) {
  let layer: Layer | undefined
  function release() {
    if (!layer) return
    const wasTop = layers.at(-1) === layer
    const index = layers.indexOf(layer)
    if (index >= 0) layers.splice(index, 1)
    const restore = layer.restore
    layer = undefined
    updateBackground()
    if (wasTop && restore?.isConnected && !restore.closest('[inert]')) restore.focus()
    if (!layers.length) document.removeEventListener('keydown', keydown)
  }
  watch(open, async value => {
    if (!value) { release(); return }
    const restore = document.activeElement instanceof HTMLElement ? document.activeElement : null
    await nextTick()
    if (!open() || !element.value || layer) return
    layer = { element: element.value, close, restore }
    layers.push(layer)
    updateBackground()
    document.addEventListener('keydown', keydown)
    ;(element.value.querySelector<HTMLElement>(focusable) || element.value).focus()
  }, { immediate: true, flush: 'post' })
  onBeforeUnmount(release)
}
