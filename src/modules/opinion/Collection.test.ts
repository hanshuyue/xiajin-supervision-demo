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
  it('starts only the selected platform with editable keywords and a one-post limit', async () => {
    vi.mocked(getCollectionStatus).mockResolvedValue({ ready: true, checks: [], tasks: [], loginSettings: structuredClone(defaultLoginSettings) })
    vi.mocked(saveCollectionLoginSettings).mockResolvedValue(structuredClone(defaultLoginSettings))
    vi.mocked(startCollection).mockResolvedValue({ id: 'TEST-wb', kind: 'test', config: defaultCollectionConfig, state: 'running', startedAt: '2026-12-01', results: [], logs: [] })
    wrapper = mount(Collection, { global: { plugins: [createPinia()] } })
    await flushPromises()
    expect(wrapper.findAll('input[aria-label^="选择采集平台"]').every(w => !(w.element as HTMLInputElement).checked)).toBe(true)
    const start = wrapper.findAll('button').find(b => b.text() === '开始测试')!
    expect(start.attributes('disabled')).toBeDefined()
    await wrapper.get('[aria-label="选择采集平台微博"]').setValue(true)
    await wrapper.get('textarea').setValue('自定义测试词')
    await wrapper.get('input[type="number"]').setValue(1)
    const comments = wrapper.findAll('input[type="checkbox"]').find(w => w.element.parentElement?.textContent?.includes('采集公开一级评论'))!
    await comments.setValue(false)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(startCollection).toHaveBeenCalledWith(expect.objectContaining({ platforms: ['wb'], keywords: ['自定义测试词'], maxNotes: 1, comments: false, mode: 'test' }))
    expect(JSON.parse(localStorage.getItem('xiajin-collector-draft')!).platforms).toEqual(['wb'])
  })
  it('runs a single-platform shortcut independently of the current multiple selection', async () => {
    vi.mocked(getCollectionStatus).mockResolvedValue({ ready: true, checks: [], tasks: [], loginSettings: structuredClone(defaultLoginSettings) })
    vi.mocked(saveCollectionLoginSettings).mockResolvedValue(structuredClone(defaultLoginSettings))
    vi.mocked(startCollection).mockResolvedValue({ id: 'TEST-xhs', kind: 'test', config: defaultCollectionConfig, state: 'running', startedAt: '2026-12-01', results: [], logs: [] })
    wrapper = mount(Collection, { global: { plugins: [createPinia()] } })
    await flushPromises()
    await wrapper.get('[aria-label="选择采集平台抖音"]').setValue(true)
    await wrapper.get('[aria-label="选择采集平台微博"]').setValue(true)
    await wrapper.get('[aria-label="单独测试小红书"]').trigger('click')
    await flushPromises()
    expect(startCollection).toHaveBeenCalledWith(expect.objectContaining({ platforms: ['xhs'], mode: 'test' }))
    expect((wrapper.get('[aria-label="选择采集平台抖音"]').element as HTMLInputElement).checked).toBe(true)
  })
  it('exposes Xiaohongshu login and collection controls', async () => {
    vi.mocked(getCollectionStatus).mockResolvedValue({ ready: true, checks: [], tasks: [], loginSettings: structuredClone(defaultLoginSettings) })
    vi.mocked(saveCollectionLoginSettings).mockResolvedValue(structuredClone(defaultLoginSettings))
    vi.mocked(startPlatformLogin).mockResolvedValue({ id: 'LOGIN-xhs', kind: 'login', config: { ...defaultCollectionConfig, platforms: ['xhs'] }, state: 'running', startedAt: '2026-12-01', results: [], logs: [] })
    wrapper = mount(Collection, { global: { plugins: [createPinia()] } })
    await flushPromises()
    expect((wrapper.get('[aria-label="小红书登录方式"]').element as HTMLSelectElement).value).toBe('qrcode')
    expect(wrapper.findAll('input[type="checkbox"]').some(w => (w.element as HTMLInputElement).value === 'xhs')).toBe(true)
    await wrapper.get('[aria-label="小红书登录或检查"]').trigger('click')
    await flushPromises()
    expect(startPlatformLogin).toHaveBeenCalledWith('xhs')
    expect(startCollection).not.toHaveBeenCalled()
  })
  it('stops the occupied task before testing another platform with the newly edited parameters', async () => {
    const occupied = { id: 'COL-old', config: { ...defaultCollectionConfig, platforms: ['dy' as const] }, state: 'waiting_login' as const, currentPlatform: 'dy' as const, startedAt: '2026-12-01', logs: [], results: [] }
    const next = { ...occupied, id: 'COL-wb', currentPlatform: 'wb' as const, state: 'running' as const, config: { ...defaultCollectionConfig, platforms: ['wb' as const] } }
    vi.mocked(getCollectionStatus).mockResolvedValueOnce({ ready: true, checks: [], tasks: [occupied] })
      .mockResolvedValueOnce({ ready: true, checks: [], tasks: [{ ...occupied, state: 'stopped' }] })
      .mockResolvedValue({ ready: true, checks: [], tasks: [next, { ...occupied, state: 'stopped' }] })
    vi.mocked(stopCollection).mockResolvedValue({ ok: true })
    vi.mocked(saveCollectionLoginSettings).mockResolvedValue(structuredClone(defaultLoginSettings))
    vi.mocked(startCollection).mockResolvedValue(next)
    wrapper = mount(Collection, { global: { plugins: [createPinia()] } })
    await flushPromises()
    expect(wrapper.get('[aria-label="当前采集状态"]').text()).toContain('抖音')
    expect(wrapper.get('[aria-label="停止后测试微博"]').attributes('disabled')).toBeUndefined()
    await wrapper.get('textarea').setValue('夏津 新测试')
    await wrapper.get('input[type="number"]').setValue(1)
    await wrapper.get('[aria-label="停止后测试微博"]').trigger('click')
    await flushPromises()
    expect(stopCollection).toHaveBeenCalledWith('COL-old')
    expect(startCollection).toHaveBeenCalledWith(expect.objectContaining({ platforms: ['wb'], keywords: ['夏津 新测试'], maxNotes: 1, mode: 'test' }))
    expect(vi.mocked(stopCollection).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(startCollection).mock.invocationCallOrder[0]!)
    expect(wrapper.get('[aria-label="当前采集状态"]').text()).toContain('微博')
  })
  it('preserves the current task when new test parameters are invalid and displays the reason', async () => {
    vi.mocked(getCollectionStatus).mockResolvedValue({ ready: true, checks: [], tasks: [{ id: 'COL-old', config: defaultCollectionConfig, state: 'running', startedAt: '2026-12-01', logs: [], results: [] }] })
    wrapper = mount(Collection, { global: { plugins: [createPinia()] } })
    await flushPromises()
    await wrapper.get('textarea').setValue('')
    await wrapper.get('[aria-label="停止后测试小红书"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toBeTruthy()
    expect(stopCollection).not.toHaveBeenCalled()
    expect(startCollection).not.toHaveBeenCalled()
    expect(wrapper.get('[aria-label="停止后测试小红书"]').attributes('disabled')).toBeUndefined()
  })
  it('does not start another platform if stopping fails and leaves its button usable', async () => {
    vi.mocked(getCollectionStatus).mockResolvedValue({ ready: true, checks: [], tasks: [{ id: 'COL-old', config: defaultCollectionConfig, state: 'running', startedAt: '2026-12-01', logs: [], results: [] }] })
    vi.mocked(stopCollection).mockRejectedValue(new Error('停止失败，请重试'))
    wrapper = mount(Collection, { global: { plugins: [createPinia()] } })
    await flushPromises()
    await wrapper.get('[aria-label="停止后测试小红书"]').trigger('click')
    await flushPromises()
    expect(startCollection).not.toHaveBeenCalled()
    expect(wrapper.get('[role="alert"]').text()).toContain('停止失败')
    expect(wrapper.get('[aria-label="停止后测试小红书"]').attributes('disabled')).toBeUndefined()
  })
  it('refreshes immediately on returning to a cached page and recovers from a connection failure on focus', async () => {
    const shown = ref(true)
    const current = { id: 'COL-old', config: defaultCollectionConfig, state: 'running' as const, startedAt: '2026-12-01', logs: [], results: [] }
    vi.mocked(getCollectionStatus).mockResolvedValueOnce({ ready: true, checks: [], tasks: [current] })
    const host = defineComponent({ setup: () => () => h(KeepAlive, null, { default: () => shown.value ? h(Collection) : h('div', 'other page') }) })
    wrapper = mount(host, { global: { plugins: [createPinia()] } })
    await flushPromises()
    expect(getCollectionStatus).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[aria-label="停止后测试小红书"]').exists()).toBe(true)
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
    expect(wrapper.get('[aria-label="单独测试小红书"]').attributes('disabled')).toBeUndefined()
  })
  it('configures each platform independently and starts a login-only check after saving', async () => {
    vi.mocked(getCollectionStatus).mockResolvedValue({ ready: true, checks: [], tasks: [], loginSettings: structuredClone(defaultLoginSettings) })
    vi.mocked(saveCollectionLoginSettings).mockResolvedValue(structuredClone(defaultLoginSettings))
    vi.mocked(startPlatformLogin).mockResolvedValue({ id: 'LOGIN-wb', kind: 'login', config: defaultCollectionConfig, state: 'running', startedAt: '2026-12-01', results: [], logs: [] })
    wrapper = mount(Collection, { global: { plugins: [createPinia()] } })
    await flushPromises()
    await wrapper.get('[aria-label="微博登录方式"]').setValue('manual')
    await wrapper.get('[aria-label="微博登录等待时间"]').setValue('900')
    expect((wrapper.get('[aria-label="抖音登录方式"]').element as HTMLSelectElement).value).toBe('qrcode')
    await wrapper.get('[aria-label="微博登录或检查"]').trigger('click')
    await flushPromises()
    expect(saveCollectionLoginSettings).toHaveBeenCalledWith(expect.objectContaining({ wb: { method: 'manual', timeoutSeconds: 900, reuseSession: true } }))
    expect(startPlatformLogin).toHaveBeenCalledWith('wb')
    expect(startCollection).not.toHaveBeenCalled()
  })
  it('keeps a waiting login task active and only checks the session after operator confirmation', async () => {
    vi.mocked(getCollectionStatus).mockResolvedValue({ ready: true, checks: [], tasks: [{ id: 'COL-login', config: defaultCollectionConfig, state: 'waiting_login', currentPlatform: 'wb', startedAt: '2026-12-01', logs: [], results: [] }] })
    vi.mocked(controlCollectionLogin).mockResolvedValue({ ok: true })
    wrapper = mount(Collection, { global: { plugins: [createPinia()] } })
    await flushPromises()
    expect(wrapper.get('[aria-label="人工登录确认"]').text()).toContain('等待登录 微博')
    expect(wrapper.findAll('button').find(b => b.text() === '开始测试')!.attributes('disabled')).toBeDefined()
    expect(controlCollectionLogin).not.toHaveBeenCalled()
    await wrapper.findAll('button').find(b => b.text() === '我已登录，继续采集')!.trigger('click')
    await flushPromises()
    expect(controlCollectionLogin).toHaveBeenCalledWith('COL-login', 'wb', 'confirm_login')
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
    expect(wrapper.text()).toContain('暂无符合条件的采集结果')
    expect(startCollection).not.toHaveBeenCalled()
  })
  it('shows connection failures without offering a working start button', async () => {
    vi.mocked(getCollectionStatus).mockRejectedValue(new Error('本地采集服务未连接'))
    wrapper = mount(Collection, { global: { plugins: [createPinia()] } })
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain('未连接')
    expect(wrapper.findAll('button').find(b => b.text() === '开始测试')!.attributes('disabled')).toBeDefined()
  })
  it('distinguishes a historical view from the live task and exposes accumulated results and current search parameters', async () => {
    const row = normalizeCollectedPosts('xhs', [{ note_id: 'live-one', desc: '正在返回的夏津正文' }], [{ note_id: 'live-one', comment_id: 'c-live', content: '已返回评论' }], '2026-12-01 12:00:00')[0]!
    const current = { id: 'COL-current', kind: 'test' as const, config: { ...defaultCollectionConfig, platforms: ['xhs' as const], keywords: ['夏津新词'], maxNotes: 10 }, state: 'running' as const, currentPlatform: 'xhs' as const, startedAt: '2026-12-01 12:00:00', logs: [{ time: '2026-12-01 12:00:10', text: '正在读取公开评论，第 1 条' }], results: [row] }
    const older = { ...current, id: 'COL-old', state: 'completed' as const, startedAt: '2026-12-01 11:00:00', results: [], logs: [] }
    vi.mocked(getCollectionStatus).mockResolvedValue({ ready: true, checks: [], tasks: [current, older] })
    wrapper = mount(Collection, { global: { plugins: [createPinia()] } })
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
    vi.mocked(getCollectionStatus).mockResolvedValueOnce({ ready: true, checks: [], tasks: [] }).mockResolvedValue({ ready: true, checks: [], tasks: [created] })
    vi.mocked(saveCollectionLoginSettings).mockResolvedValue(structuredClone(defaultLoginSettings))
    vi.mocked(startCollection).mockRejectedValue(new Error('采集服务响应超时'))
    wrapper = mount(Collection, { global: { plugins: [createPinia()] } })
    await flushPromises()
    await wrapper.get('[aria-label="单独测试小红书"]').trigger('click')
    await flushPromises()
    expect(startCollection).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[aria-label="任务记录"]').element).toHaveProperty('value', 'COL-after-timeout')
    expect(wrapper.get('[role="alert"]').text()).toContain('发现同参数的新任务')
    expect(wrapper.get('[aria-label="当前采集状态"]').text()).toContain('小红书')
  })
  it('does not treat an unrelated new task as confirmation of a failed creation request', async () => {
    const unrelated = { id: 'COL-unrelated', kind: 'test' as const, config: { ...defaultCollectionConfig, platforms: ['wb' as const], mode: 'test' as const }, state: 'running' as const, startedAt: '2026-12-01', logs: [], results: [] }
    vi.mocked(getCollectionStatus).mockResolvedValueOnce({ ready: true, checks: [], tasks: [] }).mockResolvedValue({ ready: true, checks: [], tasks: [unrelated] })
    vi.mocked(saveCollectionLoginSettings).mockResolvedValue(structuredClone(defaultLoginSettings))
    vi.mocked(startCollection).mockRejectedValue(new Error('采集服务响应超时'))
    wrapper = mount(Collection, { global: { plugins: [createPinia()] } })
    await flushPromises()
    await wrapper.get('[aria-label="单独测试小红书"]').trigger('click')
    await flushPromises()
    expect(startCollection).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[role="alert"]').text()).toContain('响应超时')
    expect(wrapper.get('[role="alert"]').text()).not.toContain('发现同参数')
  })
  it('explains filtered-out results and clears all result filters on request', async () => {
    const row = normalizeCollectedPosts('xhs', [{ note_id: 'filtered-one', desc: '夏津公开内容' }], [], '2026-12-01')[0]!
    vi.mocked(getCollectionStatus).mockResolvedValue({ ready: true, checks: [], tasks: [{ id: 'COL-filtered', config: defaultCollectionConfig, state: 'completed', startedAt: '2026-12-01', results: [row], logs: [] }] })
    wrapper = mount(Collection, { global: { plugins: [createPinia()] } })
    await flushPromises()
    await wrapper.get('[aria-label="检索采集结果"]').setValue('完全不匹配')
    expect(wrapper.text()).toContain('本任务已有 1 条正文，当前筛选未显示')
    await wrapper.findAll('button').find(button => button.text() === '清除结果筛选')!.trigger('click')
    expect(wrapper.get('[aria-label="检索采集结果"]').element).toHaveProperty('value', '')
    expect(wrapper.text()).toContain('夏津公开内容')
  })
  it('updates an already open post preview when new comments arrive during collection', async () => {
    const first = normalizeCollectedPosts('xhs', [{ note_id: 'live-preview', title: '夏津实时预览', desc: '夏津正文' }], [], '2026-12-01')[0]!
    const updated = normalizeCollectedPosts('xhs', [{ note_id: 'live-preview', title: '夏津实时预览', desc: '夏津正文' }], [{ note_id: 'live-preview', comment_id: 'next-comment', content: '本次新增的评论' }], '2026-12-01')[0]!
    const task = { id: 'COL-preview', config: defaultCollectionConfig, state: 'running' as const, startedAt: '2026-12-01', results: [first], logs: [] }
    vi.mocked(getCollectionStatus).mockResolvedValueOnce({ ready: true, checks: [], tasks: [task] }).mockResolvedValue({ ready: true, checks: [], tasks: [{ ...task, results: [updated] }] })
    wrapper = mount(Collection, { global: { plugins: [createPinia()] } })
    await flushPromises()
    await wrapper.get('.post-title').trigger('click')
    expect(wrapper.get('.post-preview').text()).toContain('本次未取得评论')
    window.dispatchEvent(new Event('focus'))
    await flushPromises()
    expect(wrapper.get('.post-preview').text()).toContain('本次新增的评论')
    expect(wrapper.get('.post-preview').text()).toContain('已采集公开评论（1 条）')
  })
})
