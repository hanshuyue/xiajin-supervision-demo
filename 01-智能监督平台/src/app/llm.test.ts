import { afterEach, describe, expect, it, vi } from 'vitest'
import { streamChat } from './llm'
afterEach(() => vi.unstubAllGlobals())
function mockStream(chunks: string[]) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(new ReadableStream({ start(controller) { chunks.forEach(s => controller.enqueue(new TextEncoder().encode(s))); controller.close() } }))))
}
describe('模型流完整性', () => {
  it('接收分片中文及没有末尾换行的完成标记', async () => {
    mockStream(['data: {"choices":[{"delta":{"content":"核查"}}]}\n\n', 'data: [DONE]'])
    const result = []
    for await (const chunk of streamChat([])) result.push(chunk.text)
    expect(result.join('')).toBe('核查')
  })
  it('输出部分文本后正常断开时报告中断', async () => {
    mockStream(['data: {"choices":[{"delta":{"content":"半篇"}}]}'])
    let text = ''
    await expect((async () => { for await (const chunk of streamChat([])) text += chunk.text })()).rejects.toThrow('不完整')
    expect(text).toBe('半篇')
  })
})
