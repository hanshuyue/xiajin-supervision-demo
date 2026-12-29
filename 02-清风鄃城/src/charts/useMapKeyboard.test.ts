// @vitest-environment happy-dom
import { defineComponent, h } from 'vue'
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { useMapKeyboard } from './useMapKeyboard'

describe('地图键盘平移', () => {
  it('支持四方向及持续按键，输入和弹窗期间不移动，卸载后清理监听', () => {
    const root = document.createElement('div')
    vi.spyOn(root, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
    const pan = vi.fn()
    const wrapper = mount(defineComponent({ setup() {
      useMapKeyboard(() => root, pan)
      return () => h('div')
    } }))
    const press = (code: string, target: EventTarget = window, options = {}) => {
      const event = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true, ...options })
      target.dispatchEvent(event)
      return event
    }
    for (const code of ['KeyW', 'KeyA', 'KeyS', 'KeyD']) expect(press(code).defaultPrevented).toBe(true)
    expect(pan.mock.calls).toEqual([[0, -32], [-40, 0], [0, 32], [40, 0]])
    for (const code of ['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight']) expect(press(code).defaultPrevented).toBe(true)
    expect(pan).toHaveBeenCalledTimes(8)
    press('KeyD', window, { repeat: true })
    expect(pan).toHaveBeenCalledTimes(9)
    for (const tag of ['input', 'textarea', 'select']) {
      const input = document.createElement(tag)
      document.body.append(input)
      expect(press('KeyA', input).defaultPrevented).toBe(false)
      input.remove()
    }
    const editor = document.createElement('div')
    editor.setAttribute('contenteditable', 'true')
    const child = document.createElement('span')
    editor.append(child)
    document.body.append(editor)
    press('KeyW', child)
    editor.remove()
    press('KeyW', window, { ctrlKey: true })
    press('KeyW', window, { isComposing: true })
    const modal = document.createElement('div')
    modal.setAttribute('aria-modal', 'true')
    document.body.append(modal)
    press('KeyW')
    modal.remove()
    expect(pan).toHaveBeenCalledTimes(9)
    wrapper.unmount()
    press('KeyW')
    expect(pan).toHaveBeenCalledTimes(9)
  })
})
