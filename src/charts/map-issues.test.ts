// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import MapIssuePanel from './MapIssuePanel.vue'
import { groupTownIssues, filterTownIssues, issuesForTown } from './map-issues'
import type { RiskItem } from '@/stores/risk'

const items: RiskItem[] = [
  { id: 'one', title: '租金差额', town: 'qinghe', village: '张法寺村', lngLat: [116.1, 37], domain: '三资管理', dept: '村级', level: 'high', status: 'open', to: '/one', processStage: '待研判' },
  { id: 'two', title: '合同低价', town: 'qinghe', village: '张法寺村', lngLat: [116.1, 37], domain: '三资管理', dept: '村级', level: 'mid', status: 'confirmed', to: '/two', processStage: '核查中' },
  { id: 'three', title: '资金问题', town: 'xinqiao', village: '六屯村', lngLat: [116, 37], domain: '惠民资金', dept: '村级', level: 'high', status: 'open', to: '/three', processStage: '待研判' },
]
describe('镇街优先的问题导航', () => {
  it('总览不显示具体点位，聚合同村问题且保持原坐标', () => {
    expect(issuesForTown(items, '')).toEqual([])
    expect(groupTownIssues(items, '')).toEqual([])
    const groups = groupTownIssues(items, 'qinghe')
    expect(groups).toHaveLength(1)
    expect(groups[0]?.items.map(i => i.id)).toEqual(['one', 'two'])
    expect(groups[0]?.position).toEqual([116.1, 37])
    expect(filterTownIssues(items, 'qinghe', { village: '张法寺村', domain: '三资管理', stage: '核查中' }).map(i => i.id)).toEqual(['two'])
  })
  it('总览进镇后才展示问题，组合筛选和点击定位正确', async () => {
    const wrapper = mount(MapIssuePanel, { props: { items } })
    expect(wrapper.text()).toContain('镇街总览')
    expect(wrapper.text()).not.toContain('租金差额')
    await wrapper.get('[aria-label="进入东李镇，2条疑点"]').trigger('click')
    expect(wrapper.emitted('select')?.[0]).toEqual(['qinghe'])
    await wrapper.setProps({ selected: 'qinghe' })
    expect(wrapper.text()).toContain('租金差额')
    expect(wrapper.text()).not.toContain('资金问题')
    await wrapper.get('[aria-label="搜索本镇问题"]').setValue('合同')
    expect(wrapper.text()).not.toContain('租金差额')
    await wrapper.get('[aria-label="查看问题：合同低价"]').trigger('click')
    expect(wrapper.emitted('focus')?.[0]).toEqual(['two'])
    await wrapper.get('[aria-label="筛选办理状态"]').setValue('待研判')
    expect(wrapper.text()).toContain('暂无匹配问题')
    wrapper.unmount()
  })
})
