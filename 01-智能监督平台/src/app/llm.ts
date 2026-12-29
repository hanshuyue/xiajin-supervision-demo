/** DeepSeek（OpenAI 兼容）流式客户端：经本地 Vite 代理 /api/llm 转发，浏览器端不接触密钥。 */
export const llmModel = typeof __LLM_MODEL__ !== 'undefined' ? __LLM_MODEL__ : ''
export const llmConfigured = typeof __LLM_ENABLED__ !== 'undefined' ? __LLM_ENABLED__ : false
export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }
export type StreamChunk = { type: 'content' | 'reasoning'; text: string }

export async function* streamChat(messages: ChatMessage[], opts: { signal?: AbortSignal; thinking?: boolean; maxTokens?: number } = {}): AsyncGenerator<StreamChunk> {
  const res = await fetch('/api/llm/chat/completions', {
    method: 'POST', signal: opts.signal, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: llmModel, messages, stream: true, temperature: 0.3, max_tokens: opts.maxTokens || 2048, chat_template_kwargs: { thinking: Boolean(opts.thinking) } }),
  })
  if (!res.ok || !res.body) throw new Error(`模型服务返回 ${res.status}`)
  const reader = res.body.getReader(), decoder = new TextDecoder()
  let buf = '', completed = false
  function* parse(line: string): Generator<StreamChunk> {
    const text = line.trim()
    if (!text.startsWith('data:')) return
    const data = text.slice(5).trim()
    if (!data) return
    if (data === '[DONE]') { completed = true; return }
    const payload = JSON.parse(data)
    if (payload.error) throw new Error('模型生成失败，请重试')
    const choice = payload.choices?.[0]
    const delta = choice?.delta || {}
    const reasoning = delta.reasoning ?? delta.reasoning_content
    if (reasoning) yield { type: 'reasoning', text: reasoning }
    if (delta.content) yield { type: 'content', text: delta.content }
    if (choice?.finish_reason === 'length' || choice?.finish_reason === 'content_filter') throw new Error('模型输出未完整结束，请重试')
  }
  try {
    for (;;) {
      const { value, done } = await reader.read()
      buf += done ? decoder.decode() : decoder.decode(value, { stream: true })
      const lines = buf.split('\n'); buf = lines.pop() || ''
      for (const line of lines) { yield* parse(line); if (completed) return }
      if (done) {
        if (buf.trim()) yield* parse(buf)
        if (!completed) throw new Error('模型连接提前结束，结果不完整，请重试')
        return
      }
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
/** 连通性检测：发一个极短请求，3 秒内成功即视为可用。 */
export async function pingLlm(): Promise<boolean> {
  if (!llmConfigured) return false
  try {
    const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 8000)
    const res = await fetch('/api/llm/chat/completions', { method: 'POST', signal: ctrl.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: llmModel, messages: [{ role: 'user', content: '只回复OK' }], max_tokens: 4, chat_template_kwargs: { thinking: false } }) })
    clearTimeout(timer)
    return res.ok
  } catch { return false }
}
