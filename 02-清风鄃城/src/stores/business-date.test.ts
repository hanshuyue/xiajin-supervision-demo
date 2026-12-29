import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); vi.resetModules() })
describe('业务日期基准', () => {
  it('演示日期和提示使用同一基准', async () => {
    vi.stubEnv('VITE_BUSINESS_DATE', '')
    const clock = await import('./persist')
    expect(clock.today()).toBe('2026-11-07')
    expect(clock.businessDateLabel()).toContain('演示基准日 / 数据截止：2026-11-07')
  })
  it('实时模式按北京时间跨日，日期与时间保持一致', async () => {
    vi.stubEnv('VITE_BUSINESS_DATE', 'live')
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-27T18:30:00Z'))
    const clock = await import('./persist')
    expect(clock.today()).toBe('2026-11-28')
    expect(clock.nowText()).toBe('2026-11-28 02:30')
    expect(clock.businessDateLabel()).toBe('业务日期：2026-11-28')
  })
})
