// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import Accounts from './Accounts.vue'
import { getCollectionStatus, startPlatformLogin, importPlatformCookie, controlCollectionLogin } from '@/app/opinionCollector'
import { defaultCollectionConfig, defaultLoginSettings } from '@/types/opinion-collection'

vi.mock('@/app/opinionCollector', () => ({
  getCollectionStatus: vi.fn(),
  startPlatformLogin: vi.fn(),
  importPlatformCookie: vi.fn(),
  controlCollectionLogin: vi.fn(),
  stopCollection: vi.fn(),
  saveCollectionLoginSettings: vi.fn(),
}))

let wrapper: ReturnType<typeof mount>
afterEach(() => { wrapper?.unmount(); vi.clearAllMocks(); vi.unstubAllGlobals() })

it('keeps unlogged cards minimal with direct window login and Cookie import only', async () => {
  const winTask = { id: 'WIN-dy', kind: 'login' as const, accountAction: 'window' as const, currentPlatform: 'dy' as const, officialWindowOpen: true, config: { ...defaultCollectionConfig, platforms: ['dy' as const] }, state: 'running' as const, startedAt: '2026-12-02', results: [], logs: [] }
  const cookieTask = { id: 'CK-wb', kind: 'login' as const, accountAction: 'cookie' as const, currentPlatform: 'wb' as const, config: { ...defaultCollectionConfig, platforms: ['wb' as const] }, state: 'completed' as const, startedAt: '2026-12-02', results: [], logs: [] }
  vi.mocked(getCollectionStatus).mockResolvedValue({ ready: true, checks: [], tasks: [], loginSettings: structuredClone(defaultLoginSettings) })
  vi.mocked(startPlatformLogin).mockResolvedValue(winTask)
  vi.mocked(importPlatformCookie).mockResolvedValue(cookieTask)
  wrapper = mount(Accounts, { global: { stubs: { RouterLink: true, UiModal: { template: '<div><slot/><slot name="footer"/></div>' } } } })
  await flushPromises()
  const cardButtons = wrapper.findAll('.account-card')[0]!.findAll('button').map(b => b.text())
  expect(cardButtons).toEqual(['窗口登录', '导入 Cookie'])
  await wrapper.findAll('button').find(b => b.text() === '窗口登录')!.trigger('click')
  await flushPromises()
  expect(startPlatformLogin).toHaveBeenCalledWith('dy', 'window')
  await wrapper.findAll('button').filter(b => b.text() === '导入 Cookie')[1]!.trigger('click')
  await flushPromises()
  await wrapper.get('textarea[aria-label="粘贴平台Cookie"]').setValue('SUB=abc123; _T_WM=1')
  await wrapper.findAll('button').find(b => b.text() === '导入并验证')!.trigger('click')
  await flushPromises()
  expect(importPlatformCookie).toHaveBeenCalledWith('wb', 'SUB=abc123; _T_WM=1')
})

it('shows saved sessions as pending and verifies explicitly without collecting', async () => {
  vi.mocked(getCollectionStatus).mockResolvedValue({ ready: true, checks: [], tasks: [], profiles: { dy: { hasProfile: true, verification: 'unverified' } }, loginSettings: structuredClone(defaultLoginSettings) })
  vi.mocked(startPlatformLogin).mockResolvedValue({ id: 'VERIFY-dy', kind: 'login', accountAction: 'verify', config: defaultCollectionConfig, state: 'running', startedAt: '2026-12-02', results: [], logs: [] })
  wrapper = mount(Accounts, { global: { stubs: { RouterLink: true, UiModal: true } } })
  await flushPromises()
  expect(wrapper.text()).toContain('待验证')
  expect(wrapper.findAll('.account-card')[0]!.findAll('button').map(b => b.text())).toEqual(['验证登录', '重新登录'])
  await wrapper.findAll('button').find(b => b.text() === '验证登录')!.trigger('click')
  await flushPromises()
  expect(startPlatformLogin).toHaveBeenCalledWith('dy', 'verify')
  expect(controlCollectionLogin).not.toHaveBeenCalled()
})

it('shows ready cards with verify + relogin and supports optional account reset inside relogin modal', async () => {
  vi.mocked(getCollectionStatus).mockResolvedValue({ ready: true, checks: [], tasks: [], profiles: { dy: { hasProfile: true, verification: 'ready', lastCheckedAt: '2026-12-02 17:00:00' } }, loginSettings: structuredClone(defaultLoginSettings) })
  vi.mocked(startPlatformLogin).mockResolvedValue({ id: 'REP-dy', kind: 'login', accountAction: 'replace', currentPlatform: 'dy', officialWindowOpen: true, config: { ...defaultCollectionConfig, platforms: ['dy'] }, state: 'running', startedAt: '2026-12-02', results: [], logs: [] })
  wrapper = mount(Accounts, { global: { stubs: { RouterLink: true, UiModal: { template: '<div><slot/><slot name="footer"/></div>' } } } })
  await flushPromises()
  const dyCard = wrapper.findAll('.account-card')[0]!
  expect(dyCard.findAll('button').map(b => b.text())).toEqual(['验证登录', '重新登录'])
  await dyCard.findAll('button').find(b => b.text() === '重新登录')!.trigger('click')
  await flushPromises()
  await wrapper.get('.reset-check input[type="checkbox"]').setValue(true)
  await wrapper.get('.choice-card').trigger('click')
  await flushPromises()
  expect(startPlatformLogin).toHaveBeenCalledWith('dy', 'replace')
})

it('lets operator confirm official-window login directly from modal', async () => {
  const task = { id: 'WIN-tieba', kind: 'login' as const, accountAction: 'window' as const, currentPlatform: 'tieba' as const, officialWindowOpen: true, config: { ...defaultCollectionConfig, platforms: ['tieba' as const] }, state: 'waiting_login' as const, startedAt: '2026-12-02', results: [], logs: [] }
  vi.mocked(getCollectionStatus).mockResolvedValueOnce({ ready: true, checks: [], tasks: [] }).mockResolvedValue({ ready: true, checks: [], tasks: [task] })
  vi.mocked(startPlatformLogin).mockResolvedValue(task)
  vi.mocked(controlCollectionLogin).mockResolvedValue({ ok: true })
  wrapper = mount(Accounts, { global: { stubs: { RouterLink: true, UiModal: { template: '<div><slot/><slot name="footer"/></div>' } } } })
  await flushPromises()
  await wrapper.findAll('button').filter(b => b.text() === '窗口登录')[2]!.trigger('click')
  await flushPromises()
  expect(wrapper.text()).toContain('官方浏览器窗口已打开')
  await wrapper.findAll('button').find(b => b.text() === '我已完成登录')!.trigger('click')
  await flushPromises()
  expect(controlCollectionLogin).toHaveBeenCalledWith('WIN-tieba', 'tieba', 'confirm_login')
})

it('renders a legacy waiting QR task cleanly when opened from active banner', async () => {
  const task = { id: 'LOGIN-tieba', kind: 'login' as const, accountAction: 'login' as const, currentPlatform: 'tieba' as const, config: defaultCollectionConfig, state: 'waiting_login' as const, startedAt: '2026-12-02', results: [], logs: [] }
  vi.mocked(getCollectionStatus).mockResolvedValue({ ready: true, checks: [], tasks: [task] })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, headers: new Headers({ 'content-type': 'image/png' }), blob: async () => new Blob(['png'], { type: 'image/png' }) }))
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:official-qr', revokeObjectURL: vi.fn() })
  wrapper = mount(Accounts, { global: { stubs: { RouterLink: true, UiModal: { template: '<div><slot/><slot name="footer"/></div>' } } } })
  await flushPromises()
  await wrapper.findAll('button').find(b => b.text() === '查看进度')!.trigger('click')
  await flushPromises()
  expect(wrapper.get('img[alt="平台官网登录二维码"]').attributes('src')).toBe('blob:official-qr')
})
