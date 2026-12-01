export type CollectionPlatform = 'dy' | 'wb' | 'tieba' | 'xhs'
export interface PlatformLoginSettings {
  method: 'qrcode' | 'manual'
  timeoutSeconds: number
  reuseSession: boolean
}
export type CollectionLoginSettings = Record<CollectionPlatform, PlatformLoginSettings>
export const defaultLoginSettings: CollectionLoginSettings = {
  dy: { method: 'qrcode', timeoutSeconds: 600, reuseSession: true },
  wb: { method: 'qrcode', timeoutSeconds: 600, reuseSession: true },
  tieba: { method: 'qrcode', timeoutSeconds: 600, reuseSession: true },
  xhs: { method: 'qrcode', timeoutSeconds: 600, reuseSession: true },
}
export interface CollectionConfig {
  platforms: CollectionPlatform[]
  keywords: string[]
  maxNotes: number
  maxComments: number
  comments: boolean
  login?: CollectionLoginSettings
  mode?: 'test' | 'collect'
  continueOnError?: boolean
}
export interface CollectedPost {
  key: string
  platform: CollectionPlatform
  externalId: string
  url: string
  title: string
  content: string
  author: string
  publishedAt: string
  capturedAt: string
  sourceKeyword: string
  likes: number
  shares: number
  commentCount: number
  comments: { id: string; author: string; time: string; text: string; likes: number }[]
}
export interface CollectionTask {
  kind?: 'collect' | 'login' | 'test'
  id: string
  config: CollectionConfig
  state: 'running' | 'waiting_login' | 'stopping' | 'completed' | 'failed' | 'stopped' | 'interrupted'
  startedAt: string
  finishedAt?: string
  currentPlatform?: CollectionPlatform
  failedPlatform?: CollectionPlatform
  loginMessage?: string
  loginDiagnostic?: string
  error?: string
  logs: { time: string; text: string }[]
  results: CollectedPost[]
}
export interface CollectionStatus {
  loginSettings?: CollectionLoginSettings
  profiles?: Partial<Record<CollectionPlatform, { hasProfile: boolean; lastCheckedAt?: string; method?: 'qrcode' | 'manual' }>>
  ready: boolean
  checks: { label: string; ok: boolean; detail: string }[]
  tasks: CollectionTask[]
}
export const collectionPlatforms = [
  { key: 'dy' as const, name: '抖音', sourceId: 'douyin' as const },
  { key: 'wb' as const, name: '微博', sourceId: 'weibo' as const },
  { key: 'tieba' as const, name: '百度贴吧', sourceId: 'tieba' as const },
  { key: 'xhs' as const, name: '小红书', sourceId: 'xhs' as const },
]
export const defaultCollectionConfig: CollectionConfig = {
  platforms: ['dy', 'wb', 'tieba', 'xhs'],
  keywords: ['夏津', '夏津 补贴', '夏津 村务公开'],
  maxNotes: 10,
  maxComments: 10,
  comments: true,
}
