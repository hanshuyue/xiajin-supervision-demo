import type { CollectedPost, CollectionConfig, CollectionPlatform, CollectionLoginSettings } from '../types/opinion-collection'
import { collectionPlatforms, defaultLoginSettings } from '../types/opinion-collection'

export function validateLoginSettings(input: unknown): CollectionLoginSettings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('登录设置格式无效')
  const settings = input as CollectionLoginSettings
  const result = {} as CollectionLoginSettings
  for (const { key, name } of collectionPlatforms) {
    // Upgrade existing three-platform settings without losing their chosen methods/timeouts.
    const value = key === 'xhs' && !Object.prototype.hasOwnProperty.call(settings, key) ? defaultLoginSettings.xhs : settings[key]
    if (!value || !['qrcode', 'manual'].includes(value.method) || ![300, 600, 900].includes(value.timeoutSeconds) || typeof value.reuseSession !== 'boolean') throw new Error(`${name}登录设置无效，请选择登录方式和 5、10 或 15 分钟等待时间`)
    result[key] = { method: value.method, timeoutSeconds: value.timeoutSeconds, reuseSession: value.reuseSession }
  }
  return result
}

export function validateCollectionConfig(input: unknown): CollectionConfig {
  const c = input as CollectionConfig | null
  if (!c || !Array.isArray(c.platforms) || !c.platforms.length || c.platforms.length > collectionPlatforms.length ||
    c.platforms.some(p => !collectionPlatforms.some(x => x.key === p))) throw new Error('请选择抖音、微博、贴吧或小红书')
  if (!Array.isArray(c.keywords) || !c.keywords.length || c.keywords.length > 5 ||
    c.keywords.some(k => typeof k !== 'string' || !k.trim() || k.length > 60 || /[,，\r\n\x00]/.test(k))) throw new Error('请填写 1–5 个关键词，每个不超过 60 字')
  if (!Number.isInteger(c.maxNotes) || c.maxNotes < 1 || c.maxNotes > 30) throw new Error('每个关键词的采集上限为 1–30 条')
  if (!Number.isInteger(c.maxComments) || c.maxComments < 0 || c.maxComments > 20) throw new Error('每帖评论上限为 0–20 条')
  if (typeof c.comments !== 'boolean') throw new Error('评论配置无效')
  if (c.mode !== undefined && c.mode !== 'test' && c.mode !== 'collect') throw new Error('请选择测试或采集模式')
  if (c.continueOnError !== undefined && typeof c.continueOnError !== 'boolean') throw new Error('失败处理方式无效')
  return { platforms: [...new Set(c.platforms)], keywords: [...new Set(c.keywords.map(k => k.trim()))], maxNotes: c.maxNotes, maxComments: c.maxComments, comments: c.comments, login: validateLoginSettings(c.login ?? defaultLoginSettings), mode: c.mode || 'collect', continueOnError: c.continueOnError ?? false }
}

const text = (v: unknown) => typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, 30000) : ''
const count = (v: unknown) => {
  const raw = String(v ?? '').replace(/,/g, '').trim()
  const match = raw.match(/^(\d+(?:\.\d+)?)\s*([万亿千kK]?)\+?$/)
  if (!match) return 0
  const multiplier: Record<string, number> = { 万: 10000, 亿: 100000000, 千: 1000, k: 1000, K: 1000 }
  const value = Number(match[1]) * (multiplier[match[2] || ''] || 1)
  return Number.isFinite(value) ? Math.round(value) : 0
}
export function collectionDate(v: unknown): string {
  const raw = text(v)
  if (!raw) return ''
  const numeric = /^\d{10,13}$/.test(raw)
  // 上游无时区的中文日期按北京时间解释，避免服务端所在时区改变原帖日期。
  const value = numeric ? Number(raw) * (raw.length === 10 ? 1000 : 1)
    : /^\d{4}-\d\d-\d\d(?:[ T]\d\d:\d\d(?::\d\d)?)?$/.test(raw)
      ? `${raw.slice(0, 10)}T${raw.slice(11) || '00:00:00'}+08:00` : raw
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' })
}

export function safeCollectedUrl(platform: CollectionPlatform, value: unknown, id: string): string {
  const fallback = platform === 'dy' ? `https://www.douyin.com/video/${encodeURIComponent(id)}`
    : platform === 'wb' ? `https://m.weibo.cn/detail/${encodeURIComponent(id)}`
      : platform === 'xhs' ? `https://www.xiaohongshu.com/explore/${encodeURIComponent(id)}` : `https://tieba.baidu.com/p/${encodeURIComponent(id)}`
  try {
    const u = new URL(text(value))
    const allowed = platform === 'dy' ? ['www.douyin.com', 'v.douyin.com']
      : platform === 'wb' ? ['weibo.com', 'www.weibo.com', 'm.weibo.cn']
        : platform === 'xhs' ? ['www.xiaohongshu.com', 'xiaohongshu.com'] : ['tieba.baidu.com']
    return u.protocol === 'https:' && !u.username && !u.password && allowed.includes(u.hostname) ? u.href : fallback
  } catch { return fallback }
}

/** 仅适配上游已导出的公开正文和评论，不保留 Cookie、个人主页或原始用户标识。 */
export function normalizeCollectedPosts(platform: CollectionPlatform, contents: Record<string, unknown>[], comments: Record<string, unknown>[], capturedAt: string, maxComments = 20): CollectedPost[] {
  const posts = new Map<string, CollectedPost>()
  for (const row of contents) {
    const id = text(platform === 'dy' ? row.aweme_id : row.note_id)
    const content = text(row.content || row.desc || row.title)
    if (!id || !content.trim() || !/^[\w-]{1,128}$/.test(id)) continue
    const title = text(row.title) || content.slice(0, 80)
    const related = comments.filter(c => text(platform === 'dy' ? c.aweme_id : c.note_id) === id)
    const uniqueComments = new Map<string, CollectedPost['comments'][number]>()
    for (const c of related) {
      const commentId = text(c.comment_id)
      const body = text(c.content)
      if (!commentId || !body.trim()) continue
      uniqueComments.set(commentId, { id: commentId, author: '公开评论用户', time: collectionDate(c.create_time || c.publish_time || c.create_date_time), text: body, likes: count(c.like_count || c.comment_like_count) })
    }
    posts.set(`${platform}:${id}`, {
      key: `${platform}:${id}`, platform, externalId: id,
      url: safeCollectedUrl(platform, row.aweme_url || row.note_url, id),
      title: title.slice(0, 150), content, author: '公开平台用户',
      publishedAt: collectionDate(row.create_time || row.time || row.publish_time || row.create_date_time), capturedAt,
      sourceKeyword: text(row.source_keyword).slice(0, 100), likes: count(row.liked_count),
      shares: count(row.share_count || row.shared_count),
      commentCount: count(row.comment_count || row.comments_count || row.total_replay_num),
      comments: [...uniqueComments.values()].slice(0, maxComments),
    })
  }
  return [...posts.values()]
}

export function localityHint(post: CollectedPost): 'matched' | 'review' {
  // 搜索词不作为属地依据，避免把搜索结果中的外地内容误认成夏津。
  return /夏津/.test(`${post.title} ${post.content}`) ? 'matched' : 'review'
}
