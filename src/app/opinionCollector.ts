import type { CollectionConfig, CollectionStatus, CollectionTask, CollectionLoginSettings, CollectionPlatform } from '@/types/opinion-collection'

async function request<T>(path: string, data?: unknown): Promise<T> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 20000)
  try {
    const response = await fetch(`/api/opinion-collector/${path}`, {
      method: data === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Opinion-Client': 'local-console' },
      body: data === undefined ? undefined : JSON.stringify(data),
      cache: 'no-store',
      signal: controller.signal,
    })
    if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('本地采集服务未连接，请使用 npm start 启动本机系统；远程静态站点不提供本机采集')
    const result = await response.json()
    if (!response.ok) throw new Error(result.error || '采集服务请求失败')
    return result as T
  } catch (error) {
    if (controller.signal.aborted) throw new Error('采集服务响应超时，请检查连接后重试')
    throw error
  } finally { clearTimeout(timeout) }
}
export const getCollectionStatus = () => request<CollectionStatus>('status')
export const startCollection = (config: CollectionConfig) => request<CollectionTask>('tasks', config)
export const stopCollection = (id: string) => request<{ ok: boolean }>('stop', { id })
export const controlCollectionLogin = (id: string, platform: string, action: 'confirm_login' | 'reopen_login' | 'open_official') => request<{ ok: boolean }>('login', { id, platform, action })
export const saveCollectionLoginSettings = (settings: CollectionLoginSettings) => request<CollectionLoginSettings>('settings', settings)
export const startPlatformLogin = (platform: CollectionPlatform, action: 'login' | 'verify' | 'replace' | 'window' = 'login') => request<CollectionTask>('accounts/login', { platform, action })
export const importPlatformCookie = (platform: CollectionPlatform, cookie: string) => request<CollectionTask>('accounts/cookie', { platform, cookie })
