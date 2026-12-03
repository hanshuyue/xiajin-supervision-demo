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
  topic?: string
  /** 目标监测地域，默认“夏津” */
  region?: string
  /** 采集期强制过滤非目标地域内容，并开启连续无关页自动止损 */
  strictRegion?: boolean
  /** 要求标题/正文同时命中关键词中空格分隔的全部词汇 */
  requireAllKeywords?: boolean
  /** 选中百度贴吧时，顺带直扫目标地域同名贴吧（如“夏津吧”）最新帖 */
  tiebaForumScan?: boolean
  startDate?: string
  platforms: CollectionPlatform[]
  keywords: string[]
  /** 每词每平台正文上限；0 表示不限上限 */
  maxNotes: number
  /** 每帖一级评论上限；开启评论时 0 表示不限上限 */
  maxComments: number
  comments: boolean
  /** 每次请求间隔（秒），范围 1–60，默认 5 */
  sleepSeconds?: number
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
  /** 社区/贴吧来源名称（如“夏津吧”） */
  forumName?: string
  publishedAt: string
  capturedAt: string
  sourceKeyword: string
  likes: number
  shares: number
  commentCount: number
  comments: { id: string; author: string; time: string; text: string; likes: number }[]
}
export interface CollectionTask {
  accountAction?: 'login' | 'verify' | 'replace' | 'window' | 'cookie'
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
  officialWindowOpen?: boolean
  error?: string
  logs: { time: string; text: string }[]
  results: CollectedPost[]
}
export interface CollectionStatus {
  storageError?: string
  loginSettings?: CollectionLoginSettings
  profiles?: Partial<Record<CollectionPlatform, { hasProfile: boolean; lastCheckedAt?: string; lastLoginAt?: string; verification?: 'ready' | 'unverified' | 'expired'; method?: 'qrcode' | 'manual' }>>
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
  sleepSeconds: 5,
}
