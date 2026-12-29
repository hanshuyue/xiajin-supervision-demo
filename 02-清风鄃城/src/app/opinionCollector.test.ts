import { afterEach, describe, expect, it, vi } from 'vitest'
import { getCollectionStatus } from './opinionCollector'

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers() })

describe('local collector connection', () => {
  it('works without AbortSignal.timeout and requests fresh status', async () => {
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => { throw new Error('unsupported browser API') })
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ready: true, tasks: [], checks: [] }), { headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', fetch)
    expect((await getCollectionStatus()).ready).toBe(true)
    expect(fetch).toHaveBeenCalledWith('/api/opinion-collector/status', expect.objectContaining({ cache: 'no-store', signal: expect.any(AbortSignal) }))
  })
  it('aborts a stalled request with a readable timeout message', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn((_url: string, options: RequestInit) => new Promise((_resolve, reject) => {
      options.signal!.addEventListener('abort', () => reject(new Error('aborted')))
    })))
    const result = expect(getCollectionStatus()).rejects.toThrow('采集服务响应超时')
    await vi.advanceTimersByTimeAsync(20000)
    await result
  })
})
