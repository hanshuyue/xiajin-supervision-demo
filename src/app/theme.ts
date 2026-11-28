import { ref } from 'vue'

/** 页面配色（6 套政务主题）：党建红（宣瓷墨印·默认）、政务端庄、珍珠玻璃、晴蓝云智、翠松玉青、星曜深色。
 * 选择单独保存在浏览器（键 xiajin-theme），重置演示数据时不受影响。 */
export type ThemeKey = 'red' | 'blue' | 'pearl' | 'cloud' | 'jade' | 'dark'

export interface ThemeMeta {
  key: ThemeKey
  name: string
  short: string
  swatch: [string, string]
  dot: string
  dark?: boolean
}

export const themes: ThemeMeta[] = [
  { key: 'red', name: '宣瓷墨印', short: '宣瓷', swatch: ['#B81C28', '#FBF4E6'], dot: '#B81C28' },
  { key: 'blue', name: '政务端庄', short: '政务', swatch: ['#1A56B8', '#EEF3FA'], dot: '#1A56B8' },
  { key: 'pearl', name: '珍珠玻璃', short: '珍珠', swatch: ['#FBFCFB', '#236DE9'], dot: '#58A021' },
  { key: 'cloud', name: '晴蓝云智', short: '晴蓝', swatch: ['#1464E6', '#3B9EF8'], dot: '#2A88F5' },
  { key: 'jade', name: '翠松玉青', short: '翠松', swatch: ['#0F766E', '#ECF7F2'], dot: '#0F766E' },
  { key: 'dark', name: '星曜深色', short: '深色', swatch: ['#0E1828', '#4FD3F2'], dot: '#1E3A5F', dark: true },
]

const VALID = new Set<ThemeKey>(themes.map(t => t.key))
const KEY = 'xiajin-theme'
const read = (): ThemeKey => {
  try {
    const v = localStorage.getItem(KEY) as ThemeKey | null
    return v && VALID.has(v) ? v : 'red'
  } catch {
    return 'red'
  }
}

export const theme = ref<ThemeKey>(read())

export function applyTheme(t: ThemeKey = theme.value) {
  const next = VALID.has(t) ? t : 'red'
  theme.value = next
  const root = document.documentElement
  if (next === 'red') delete root.dataset.theme
  else root.dataset.theme = next
  try { localStorage.setItem(KEY, next) } catch { /* 存储不可用时仅本次生效 */ }
}
