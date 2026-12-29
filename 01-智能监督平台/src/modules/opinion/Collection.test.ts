// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, KeepAlive, ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import Collection from './Collection.vue'
import { controlCollectionLogin, getCollectionStatus, saveCollectionLoginSettings, startPlatformLogin, startCollection, stopCollection } from '@/app/opinionCollector'
import { defaultCollectionConfig, defaultLoginSettings, type CollectionStatus } from '@/types/opinion-collection'
import { normalizeCollectedPosts } from '@/engines/opinion-collection'
import { useOpinionStore } from '@/stores/opinion'

vi.mock('@/app/opinionCollector', () => ({ getCollectionStatus: vi.fn(), startCollection: vi.fn(), stopCollection: vi.fn(), controlCollectionLogin: vi.fn(), saveCollectionLoginSettings: vi.fn(), startPlatformLogin: vi.fn() }))
vi.mock('@/app/toast', () => ({ toast: vi.fn() }))
let wrapper: ReturnType<typeof mount> | undefined
afterEach(() => { wrapper?.unmount(); localStorage.clear(); vi.clearAllMocks() })

describe('collection workbench', () => {
  it('loads an editable five-keyword topic pack and persists its task draft', async () => {
    vi.mocked(getCollectionStatus).mockResolvedValue({ ready: true, checks: [], tasks: [] })
    wrapper = mount(Collection, { global: { plugins: [createPinia()], stubs: { RouterLink: true } } })
    await flushPromises()
    await wrapper.get('[aria-label="采集专题"]').setValue('livelihood')
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value.split('\n')).toEqual(['夏津 补贴','夏津 低保','夏津 救助金','夏津 征地补偿','夏津 拖欠'])
    expect(JSON.parse(localStorage.getItem('xiajin-collector-draft')!).topic).toBe('livelihood')
    await wrapper.get('textarea').setValue('夏津 村务公开')
    expect(JSON.parse(localStorage.getItem('xiajin-collector-draft')!).keywords).toEqual(['夏津 村务公开'])
  })
  it('starts only the selected platform with editable keywords and a one-post limit', async () => {
    vi.mocked(getCollectionStatus).mockResolvedValue({ ready: true, checks: [], profiles: { wb: { hasProfile: true, verification: 'ready' } }, tasks: [], loginSettings: structuredClone(defaultLoginSettings) })
    vi.mocked(saveCollectionLoginSettings).mockResolvedValue(structuredClone(defaultLoginSettings))
    vi.mocked(startCollection).mockResolvedValue({ id: 'TEST-wb', kind: 'test', config: defaultCollectionConfig, state: 'running', startedAt: '2026-12-01', results: [], logs: [] })
    wrapper = mount(Collection, { global: { plugins: [createPinia()], stubs: { RouterLink: true } } })
    await flushPromises()
    expect(wrapper.findAll('input[aria-label^="选择采集平台"]').every(w => !(w.element as HTMLInputElement).checked)).toBe(true)
    const start = wrapper.findAll('button').find(b => b.text() === '开始采集')!
    expect(start.attributes('disabled')).toBeDefined()
    await wrapper.get('[aria-label="选择采集平台微博"]').setValue(true)
    await wrapper.get('textarea').setValue('自定义测试词')
    await wrapper.get('input[type="number"]').setValue(1)
    const comments = wrapper.findAll('input[type="checkbox"]').find(w => w.element.parentElement?.textContent?.includes('采集公开一级评论'))!
    await comments.setValue(false)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(startCollection).toHaveBeenCalledWith(expect.objectContaining({ platforms: ['wb'], keywords: ['自定义测试词'], maxNotes: 1, comments: false, mode: 'collect' }))
    expect(JSON.parse(localStorage.getItem('xiajin-collector-draft')!).platforms).toEqual(['wb'])
  })
  it('refreshes immediately on returning to a cached page and recovers from a connection failure on focus', async () => {
    const shown = ref(true)
    const current = { id: 'COL-old', config: defaultCollectionConfig, state: 'running' as const, startedAt: '2026-12-01', logs: [], results: [] }
    vi.mocked(getCollectionStatus).mockResolvedValueOnce({ ready: true, checks: [], tasks: [current] })
    const host = defineComponent({ setup: () => () => h(KeepAlive, null, { default: () => shown.value ? h(Collection) : h('div', 'other page') }) })
    wrapper = mount(host, { global: { plugins: [createPinia()], stubs: { RouterLink: true } } })
    await flushPromises()
    expect(getCollectionStatus).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[aria-label="选择采集平台小红书"]').exists()).toBe(true)
    shown.value = false
    await flushPromises()
    vi.mocked(getCollectionStatus).mockRejectedValueOnce(new Error('连接暂时中断'))
    shown.value = true
    await flushPromises()
    expect(getCollectionStatus).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('连接暂时中断')
    vi.mocked(getCollectionStatus).mockResolvedValue({ ready: true, checks: [], tasks: [{ ...current, state: 'completed' }] })
    window.dispatchEvent(new Event('focus'))
    await flushPromises()
    expect(getCollectionStatus).toHaveBeenCalledTimes(3)
    expect(wrapper.text()).not.toContain('连接暂时中断')
    expect(wrapper.findAll('button').find(b => b.text() === '开始采集')).toBeTruthy()
  })
  it('requires an explicit locality selection, imports actual results, and hides already imported rows', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const row = normalizeCollectedPosts('wb', [{ note_id: 'ui-123', content: '夏津村务公开情况待核实', create_time: 1796083200 }], [], '2026-12-01 12:00:00')[0]!
    const response: CollectionStatus = {
      ready: true, checks: [{ label: '采集引擎', ok: true, detail: '就绪' }],
      tasks: [{ id: 'COL-ui', config: defaultCollectionConfig, state: 'completed', startedAt: '2026-12-01 12:00:00', logs: [], results: [row] }],
    }
    vi.mocked(getCollectionStatus).mockResolvedValue(response)
    wrapper = mount(Collection, { global: { plugins: [pinia] } })
    await flushPromises()
    expect(wrapper.text()).toContain('夏津村务公开情况待核实')
    await wrapper.get('input[aria-label="选择夏津村务公开情况待核实"]').setValue(true)
    const importButton = wrapper.findAll('button').find(b => b.text() === '确认属地并导入')!
    expect(importButton.attributes('disabled')).toBeDefined()
    await wrapper.get('select[aria-label="人工确认属地乡镇"]').setValue('county')
    expect(importButton.attributes('disabled')).toBeUndefined()
    await importButton.trigger('click')
    await flushPromises()
    expect(useOpinionStore().posts.filter(p => p.collection?.key === row.key)).toHaveLength(1)
    expect(wrapper.text()).toContain('已导入舆情池')
    expect(startCollection).not.toHaveBeenCalled()
  })
  it('shows connection failures without offering a working start button', async () => {
    vi.mocked(getCollectionStatus).mockRejectedValue(new Error('本地采集服务未连接'))
    wrapper = mount(Collection, { global: { plugins: [createPinia()], stubs: { RouterLink: true } } })
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain('未连接')
    expect(wrapper.findAll('button').find(b => b.text() === '开始采集')!.attributes('disabled')).toBeDefined()
  })
  it('distinguishes a historical view from the live task and exposes accumulated results and current search parameters', async () => {
    const row = normalizeCollectedPosts('xhs', [{ note_id: 'live-one', desc: '正在返回的夏津正文' }], [{ note_id: 'live-one', comment_id: 'c-live', content: '已返回评论' }], '2026-12-01 12:00:00')[0]!
    const current = { id: 'COL-current', kind: 'test' as const, config: { ...defaultCollectionConfig, platforms: ['xhs' as const], keywords: ['夏津新词'], maxNotes: 10 }, state: 'running' as const, currentPlatform: 'xhs' as const, startedAt: '2026-12-01 12:00:00', logs: [{ time: '2026-12-01 12:00:10', text: '正在读取公开评论，第 1 条' }], results: [row] }
    const older = { ...current, id: 'COL-old', state: 'completed' as const, startedAt: '2026-12-01 11:00:00', results: [], logs: [] }
    vi.mocked(getCollectionStatus).mockResolvedValue({ ready: true, checks: [], tasks: [current, older] })
    wrapper = mount(Collection, { global: { plugins: [createPinia()], stubs: { RouterLink: true } } })
    await flushPromises()
    expect(wrapper.get('[aria-label="当前采集状态"]').text()).toContain('搜索词：夏津新词')
    expect(wrapper.get('[aria-label="当前任务实时结果"]').text()).toContain('已取得 1 条正文、1 条评论')
    expect(wrapper.get('[aria-label="当前处理阶段"]').text()).toContain('正在读取公开评论')
    await wrapper.get('[aria-label="任务记录"]').setValue('COL-old')
    expect(wrapper.text()).toContain('正在查看历史任务')
    expect(wrapper.get('[aria-label="当前任务实时结果"]').text()).toContain('已取得 1 条正文')
    await wrapper.findAll('button').find(button => button.text() === '返回当前任务')!.trigger('click')
    expect(wrapper.get('[aria-label="任务记录"]').element).toHaveProperty('value', 'COL-current')
    expect(wrapper.text()).toContain('正在返回的夏津正文')
    expect(wrapper.text()).not.toContain('正在查看历史任务')
  })
  it('reconciles a timed-out creation with the observed new task instead of submitting again', async () => {
    const created = { id: 'COL-after-timeout', kind: 'test' as const, config: { ...defaultCollectionConfig, platforms: ['xhs' as const], keywords: ['夏津'], maxNotes: 3, mode: 'test' as const }, state: 'running' as const, currentPlatform: 'xhs' as const, startedAt: '2026-12-01 12:00:00', logs: [], results: [] }
    vi.mocked(getCollectionStatus).mockResolvedValueOnce({ ready: true, checks: [], profiles: { xhs: { hasProfile: true, verification: 'ready' } }, tasks: [] }).mockResolvedValue({ ready: true, checks: [], tasks: [created] })
    vi.mocked(saveCollectionLoginSettings).mockResolvedValue(structuredClone(defaultLoginSettings))
    vi.mocked(startCollection).mockRejectedValue(new Error('采集服务响应超时'))
    wrapper = mount(Collection, { global: { plugins: [createPinia()], stubs: { RouterLink: true } } })
    await flushPromises()
    await wrapper.get('[aria-label="选择采集平台小红书"]').setValue(true)
    await wrapper.findAll('button').find(b => b.text() === '小量试采')!.trigger('click')
    await flushPromises()
    expect(startCollection).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[aria-label="任务记录"]').element).toHaveProperty('value', 'COL-after-timeout')
    expect(wrapper.get('[role="alert"]').text()).toContain('发现同参数的新任务')
    expect(wrapper.get('[aria-label="当前采集状态"]').text()).toContain('小红书')
  })
  it('does not treat an unrelated new task as confirmation of a failed creation request', async () => {
    const unrelated = { id: 'COL-unrelated', kind: 'test' as const, config: { ...defaultCollectionConfig, platforms: ['wb' as const], mode: 'test' as const }, state: 'running' as const, startedAt: '2026-12-01', logs: [], results: [] }
    vi.mocked(getCollectionStatus).mockResolvedValueOnce({ ready: true, checks: [], profiles: { xhs: { hasProfile: true, verification: 'ready' } }, tasks: [] }).mockResolvedValue({ ready: true, checks: [], tasks: [unrelated] })
    vi.mocked(saveCollectionLoginSettings).mockResolvedValue(structuredClone(defaultLoginSettings))
    vi.mocked(startCollection).mockRejectedValue(new Error('采集服务响应超时'))
    wrapper = mount(Collection, { global: { plugins: [createPinia()], stubs: { RouterLink: true } } })
    await flushPromises()
    await wrapper.get('[aria-label="选择采集平台小红书"]').setValue(true)
    await wrapper.findAll('button').find(b => b.text() === '小量试采')!.trigger('click')
    await flushPromises()
    expect(startCollection).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[role="alert"]').text()).toContain('响应超时')
    expect(wrapper.get('[role="alert"]').text()).not.toContain('发现同参数')
  })
  it('explains filtered-out results and clears all result filters on request', async () => {
    const row = normalizeCollectedPosts('xhs', [{ note_id: 'filtered-one', desc: '夏津公开内容' }], [], '2026-12-01')[0]!
    vi.mocked(getCollectionStatus).mockResolvedValue({ ready: true, checks: [], tasks: [{ id: 'COL-filtered', config: defaultCollectionConfig, state: 'completed', startedAt: '2026-12-01', results: [row], logs: [] }] })
    wrapper = mount(Collection, { global: { plugins: [createPinia()], stubs: { RouterLink: true } } })
    await flushPromises()
    await wrapper.get('[aria-label="检索采集结果"]').setValue('完全不匹配')
    expect(wrapper.text()).toContain('本任务已有 1 条正文，当前筛选未显示')
    await wrapper.findAll('button').find(button => button.text() === '清除结果筛选')!.trigger('click')
    expect(wrapper.get('[aria-label="检索采集结果"]').element).toHaveProperty('value', '')
    expect(wrapper.text()).toContain('夏津公开内容')
  })
  it('submits unlimited notes/comments and custom sleep interval while keeping test mode capped at 3', async () => {
    vi.mocked(getCollectionStatus).mockResolvedValue({ ready: true, checks: [], profiles: { wb: { hasProfile: true, verification: 'ready' } }, tasks: [], loginSettings: structuredClone(defaultLoginSettings) })
    vi.mocked(startCollection).mockResolvedValue({ id: 'COL-unlim', kind: 'collect', config: { ...defaultCollectionConfig, platforms: ['wb'], maxNotes: 0, maxComments: 0, sleepSeconds: 3 }, state: 'running', startedAt: '2026-12-01', results: [], logs: [] })
    wrapper = mount(Collection, { global: { plugins: [createPinia()], stubs: { RouterLink: true } } })
    await flushPromises()
    await wrapper.get('[aria-label="选择采集平台微博"]').setValue(true)
    await wrapper.get('[aria-label="请求间隔秒数"]').setValue(3)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(startCollection).toHaveBeenCalledWith(expect.objectContaining({ platforms: ['wb'], maxNotes: 0, maxComments: 0, comments: true, sleepSeconds: 3, mode: 'collect' }))
  })
  it('orders multi-platform runs safely with Xiaohongshu last regardless of checkbox click order', async () => {
    vi.mocked(getCollectionStatus).mockResolvedValue({
      ready: true, checks: [],
      profiles: {
        dy: { hasProfile: true, verification: 'ready' },
        wb: { hasProfile: true, verification: 'ready' },
        tieba: { hasProfile: true, verification: 'ready' },
        xhs: { hasProfile: true, verification: 'ready' },
      },
      tasks: [], loginSettings: structuredClone(defaultLoginSettings),
    })
    vi.mocked(startCollection).mockResolvedValue({ id: 'COL-ordered', kind: 'collect', config: { ...defaultCollectionConfig, platforms: ['tieba', 'wb', 'dy', 'xhs'] }, state: 'running', startedAt: '2026-12-02', results: [], logs: [] })
    wrapper = mount(Collection, { global: { plugins: [createPinia()], stubs: { RouterLink: true } } })
    await flushPromises()
    await wrapper.get('[aria-label="选择采集平台小红书"]').setValue(true)
    await wrapper.get('[aria-label="选择采集平台抖音"]').setValue(true)
    await wrapper.get('[aria-label="选择采集平台微博"]').setValue(true)
    await wrapper.get('[aria-label="选择采集平台百度贴吧"]').setValue(true)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(startCollection).toHaveBeenCalledWith(expect.objectContaining({ platforms: ['tieba', 'wb', 'dy', 'xhs'] }))
  })
  it('updates an already open post preview when new comments arrive during collection', async () => {
    const first = normalizeCollectedPosts('xhs', [{ note_id: 'live-preview', title: '夏津实时预览', desc: '夏津正文' }], [], '2026-12-01')[0]!
    const updated = normalizeCollectedPosts('xhs', [{ note_id: 'live-preview', title: '夏津实时预览', desc: '夏津正文' }], [{ note_id: 'live-preview', comment_id: 'next-comment', content: '本次新增的评论' }], '2026-12-01')[0]!
    const task = { id: 'COL-preview', config: defaultCollectionConfig, state: 'running' as const, startedAt: '2026-12-01', results: [first], logs: [] }
    vi.mocked(getCollectionStatus).mockResolvedValueOnce({ ready: true, checks: [], tasks: [task] }).mockResolvedValue({ ready: true, checks: [], tasks: [{ ...task, results: [updated] }] })
    wrapper = mount(Collection, { global: { plugins: [createPinia()], stubs: { RouterLink: true, Teleport: true } } })
    await flushPromises()
    await wrapper.get('.post-title').trigger('click')
    expect(wrapper.get('.post-preview').text()).toContain('本次未取得评论')
    window.dispatchEvent(new Event('focus'))
    await flushPromises()
    expect(wrapper.get('.post-preview').text()).toContain('本次新增的评论')
    expect(wrapper.get('.post-preview').text()).toContain('已采集公开评论（1 条）')
  })
})
