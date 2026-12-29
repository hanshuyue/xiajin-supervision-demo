// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { defineComponent, h, KeepAlive } from 'vue'
import { createRouter, createMemoryHistory, RouterView } from 'vue-router'
import Alerts from './Alerts.vue'
import { useOpinionStore } from '@/stores/opinion'

let wrapper: ReturnType<typeof mount> | undefined
afterEach(() => { wrapper?.unmount(); wrapper = undefined; localStorage.clear() })
describe('舆情缓存页路由隔离', () => {
  it('跳转带有同一话题参数的专报页时关闭旧抽屉，返回列表后可再次打开', async () => {
    const pinia = createPinia()
    const store = useOpinionStore(pinia)
    const topicId = store.topics[0]!.id
    const router = createRouter({ history: createMemoryHistory(), routes: [
      { path: '/opinion/alerts', component: Alerts },
      { path: '/opinion/reports', component: { render: () => h('div', '专报页面') } },
    ] })
    await router.push(`/opinion/alerts?topic=${topicId}`)
    const Root = defineComponent({ setup: () => () => h(RouterView, null, { default: ({ Component }: { Component: any }) => h(KeepAlive, null, { default: () => h(Component) }) }) })
    wrapper = mount(Root, { attachTo: document.body, global: { plugins: [pinia, router] } })
    await flushPromises()
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1)
    await router.push(`/opinion/reports?kind=clarify&topic=${topicId}`)
    await flushPromises()
    expect(wrapper.text()).toContain('专报页面')
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(0)
    await router.push(`/opinion/alerts?topic=${topicId}`)
    await flushPromises()
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1)
  })
})
