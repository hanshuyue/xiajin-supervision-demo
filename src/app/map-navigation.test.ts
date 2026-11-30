// @vitest-environment happy-dom
import { defineComponent, h, KeepAlive } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import { createRouter, createMemoryHistory, RouterView, useRouter } from 'vue-router'
import { describe, expect, it } from 'vitest'
import { useRecordQuery } from './useRecordQuery'
import { useMapScope, MAP_RETURN_KEY } from './useMapScope'

const destination = defineComponent({ render: () => h('p', '目标记录') })
const root = defineComponent({ render: () => h(RouterView, {}, { default: ({ Component }: any) => h(KeepAlive, {}, { default: () => Component }) }) })
describe('地图与跨库导航回归', () => {
  it('关闭记录后跨库跳转不被查询同步覆盖，返回时重新打开原记录', async () => {
    const record = defineComponent({ setup() {
      const id = useRecordQuery(), router = useRouter()
      return () => h('button', { onClick: () => { id.value = null; void router.push('/opinion?id=OP-1') } }, id.value || '无记录')
    } })
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/clues', component: record }, { path: '/opinion', component: destination }] })
    await router.push('/clues?id=XF-1')
    const wrapper = mount(root, { global: { plugins: [router] } })
    await flushPromises()
    await wrapper.get('button').trigger('click'); await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/opinion?id=OP-1')
    await router.push('/clues?id=XF-1'); await flushPromises()
    expect(wrapper.get('button').text()).toBe('XF-1')
    wrapper.unmount()
  })
  it('镇街筛选写入URL并保存跨库返回路径，回到总览会清空旧镇街', async () => {
    sessionStorage.clear()
    const mapPage = defineComponent({ setup() {
      const scope = useMapScope()
      return () => h('button', { onClick: () => scope.selectTown('qinghe') }, `${scope.town.value}/${scope.focus.value}`)
    } })
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/cockpit', component: mapPage }, { path: '/record', component: destination }] })
    await router.push('/cockpit')
    const wrapper = mount(root, { global: { plugins: [router] } }); await flushPromises()
    await wrapper.get('button').trigger('click'); await flushPromises()
    expect(router.currentRoute.value.query.town).toBe('qinghe')
    await router.push('/cockpit?town=qinghe&focus=one&village=张法寺村'); await flushPromises()
    await router.push('/record'); await flushPromises()
    const saved = JSON.parse(sessionStorage.getItem(MAP_RETURN_KEY)!)
    expect(saved.to).toContain('focus=one')
    expect(saved.label).toContain('东李镇')
    await router.push(saved.to); await flushPromises()
    expect(wrapper.get('button').text()).toBe('qinghe/one')
    await router.push('/cockpit'); await flushPromises()
    expect(wrapper.get('button').text()).toBe('/')
    wrapper.unmount()
  })
})
