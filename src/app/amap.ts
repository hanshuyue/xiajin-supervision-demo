/**
 * 高德地图 JS API 2.0 轻量化单例加载器。
 * 严格遵循零费用原则：
 * - 仅加载免费基础地图 JS API 2.0（不加载付费 3DTiles / Loca / DistrictSearch / Geocoder / 路径规划插件）；
 * - 未配置 Key 或处于断网内网环境时静默返回 null，上层组件自动回退到纯本地离线政务沙盘。
 */
const AMAP_KEY = (import.meta.env.VITE_AMAP_KEY || '').trim()
const AMAP_SECURITY_CODE = (import.meta.env.VITE_AMAP_SECURITY_CODE || '').trim()

export const isAmapConfigured = Boolean(AMAP_KEY)

let loaderPromise: Promise<any | null> | null = null

export function loadAmap(timeoutMs = 8000): Promise<any | null> {
  if (!AMAP_KEY || typeof window === 'undefined') return Promise.resolve(null)
  if (window.AMap) return Promise.resolve(window.AMap)
  if (loaderPromise) return loaderPromise

  loaderPromise = new Promise(resolve => {
    if (AMAP_SECURITY_CODE) {
      window._AMapSecurityConfig = { securityJsCode: AMAP_SECURITY_CODE }
    }

    const done = (val: any | null) => {
      window.clearTimeout(timer)
      if (!val) loaderPromise = null
      resolve(val)
    }

    const timer = window.setTimeout(() => done(null), timeoutMs)
    const script = document.createElement('script')
    script.async = true
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(AMAP_KEY)}`
    script.onload = () => done(window.AMap || null)
    script.onerror = () => done(null)
    document.head.appendChild(script)
  })

  return loaderPromise
}
