import { reactive } from 'vue'
import { flushPersisted } from '@/stores/persist'
export const toasts = reactive<{ id: number; text: string; tone: 'ok' | 'info' | 'warn'; action?: { label: string; to: string } }[]>([])
let seq = 0
export function toast(text: string, tone: 'ok' | 'info' | 'warn' = 'ok', action?: { label: string; to: string }) {
  if (tone === 'ok' && !flushPersisted()) { text = '当前操作已在页面生效，但尚未保存。请导出备份或重试保存。'; tone = 'warn' }
  const id = ++seq
  toasts.push({ id, text, tone, action })
  setTimeout(() => { const i = toasts.findIndex(t => t.id === id); if (i >= 0) toasts.splice(i, 1) }, 4200)
}
