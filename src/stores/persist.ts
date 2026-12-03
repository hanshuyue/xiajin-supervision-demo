import { ref, watch, type Ref } from 'vue'
import { replaceLegacyVillageNames } from './legacy-village-names'
import { replaceLegacyTownNames } from './legacy-town-names'

const PREFIX = 'xiajin-v2:'
const resets: (() => void)[] = []
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value))
export const persistenceErrors = ref<Record<string, string>>({})
const writers = new Map<string, () => boolean>()
const timers = new Map<string, ReturnType<typeof setTimeout>>()
/** 在成功提示、离开页面和用户重试时写入最新状态。失败记录保留供备份。 */
export function flushPersisted() {
  for (const timer of timers.values()) clearTimeout(timer)
  timers.clear()
  for (const write of writers.values()) write()
  return Object.keys(persistenceErrors.value).length === 0
}
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushPersisted)
  window.addEventListener('beforeunload', flushPersisted)
}
const snapshots = new Map<string, () => unknown>()
export function persistenceBackup() {
  return JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), data: Object.fromEntries([...snapshots].map(([key, read]) => [PREFIX + key, read()])) }, null, 2)
}

/** 持久化到 localStorage 的响应式状态；读取失败时回退初始值，不影响演示。 */
export function persisted<T>(key: string, initial: () => T): Ref<T> {
  let start = initial()
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(PREFIX + key) : null
    if (raw) {
      const updated = replaceLegacyVillageNames(replaceLegacyTownNames(raw))
      const parsed = JSON.parse(updated)
      const sameShape = Array.isArray(start) ? Array.isArray(parsed) : start !== null && typeof start === 'object' ? parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) : typeof parsed === typeof start
      if (!sameShape) throw new Error('存储结构不匹配')
      start = parsed
      if (updated !== raw) localStorage.setItem(PREFIX + key, updated)
    }
  } catch { /* 使用初始值 */ }
  const state = ref(start) as Ref<T>
  let dirty = false
  snapshots.set(key, () => state.value)
  writers.set(key, () => {
    if (!dirty) return true
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(state.value))
      dirty = false
      if (persistenceErrors.value[key]) { const errors = { ...persistenceErrors.value }; delete errors[key]; persistenceErrors.value = errors }
      return true
    } catch {
      persistenceErrors.value = { ...persistenceErrors.value, [key]: '浏览器存储空间不足或不可用，当前修改尚未保存' }
      return false
    }
  })
  watch(state, () => {
    dirty = true
    clearTimeout(timers.get(key))
    timers.set(key, setTimeout(() => { timers.delete(key); writers.get(key)?.() }, 250))
  }, { deep: true, flush: 'sync' })
  resets.push(() => { state.value = clone(initial()) })
  return state
}
export function resetAll() {
  resets.forEach(fn => fn())
  try { Object.keys(localStorage).filter(k => k.startsWith(PREFIX)).forEach(k => localStorage.removeItem(k)) } catch { /* ignore */ }
}
export const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase()
/** 演示默认使用固定日期；配置 VITE_BUSINESS_DATE=live 可切换北京时间。 */
export const isDemoDate = import.meta.env.VITE_BUSINESS_DATE !== 'live'
export const today = () => isDemoDate ? '2026-11-07' : new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' })
export const businessDateLabel = () => `${isDemoDate ? '演示基准日 / 数据截止' : '业务日期'}：${today()}`
export function nowText() {
  const time = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit' })
  return `${today()} ${time}`
}
