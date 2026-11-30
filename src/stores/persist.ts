import { ref, watch, type Ref } from 'vue'
import { replaceLegacyVillageNames } from './legacy-village-names'
import { replaceLegacyTownNames } from './legacy-town-names'

const PREFIX = 'xiajin-v2:'
const resets: (() => void)[] = []
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value))

/** 持久化到 localStorage 的响应式状态；读取失败时回退初始值，不影响演示。 */
export function persisted<T>(key: string, initial: () => T): Ref<T> {
  let start = initial()
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(PREFIX + key) : null
    if (raw) {
      const updated = replaceLegacyVillageNames(replaceLegacyTownNames(raw))
      start = JSON.parse(updated)
      if (updated !== raw) localStorage.setItem(PREFIX + key, updated)
    }
  } catch { /* 使用初始值 */ }
  const state = ref(start) as Ref<T>
  watch(state, value => { try { localStorage.setItem(PREFIX + key, JSON.stringify(value)) } catch { /* 存储不可用时继续演示 */ } }, { deep: true })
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
