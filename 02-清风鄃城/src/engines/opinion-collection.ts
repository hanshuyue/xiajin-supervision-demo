import type { CollectedPost, CollectionConfig, CollectionPlatform, CollectionLoginSettings } from '../types/opinion-collection'
import { collectionPlatforms, defaultLoginSettings } from '../types/opinion-collection'

export function validateLoginSettings(input: unknown): CollectionLoginSettings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('登录设置格式无效')
  const settings = input as CollectionLoginSettings
  const result = {} as CollectionLoginSettings
  for (const { key, name } of [...collectionPlatforms, { key: 'xhs' as const, name: '小红书（历史）' }]) {
    // Upgrade existing three-platform settings without losing their chosen methods/timeouts.
    const value = settings[key] === undefined ? defaultLoginSettings[key] : settings[key]
    if (!value || !['qrcode', 'manual'].includes(value.method) || ![300, 600, 900].includes(value.timeoutSeconds) || typeof value.reuseSession !== 'boolean') throw new Error(`${name}登录设置无效，请选择登录方式和 5、10 或 15 分钟等待时间`)
    result[key] = { method: value.method, timeoutSeconds: value.timeoutSeconds, reuseSession: value.reuseSession }
  }
  return result
}

export function validateCollectionConfig(input: unknown): CollectionConfig {
  const c = input as CollectionConfig | null
  if (!c || !Array.isArray(c.platforms) || !c.platforms.length || c.platforms.length > collectionPlatforms.length ||
    c.platforms.some(p => !collectionPlatforms.some(x => x.key === p))) throw new Error('请选择抖音、微博或贴吧')
  if (!Array.isArray(c.keywords) || !c.keywords.length || c.keywords.length > 100 ||
    c.keywords.some(k => typeof k !== 'string' || !k.trim() || k.trim().startsWith('-') || k.length > 60 || /[,，\r\n\x00]/.test(k))) throw new Error('请填写 1–100 个关键词，每个不超过 60 字，不能以短横线开头')
  if (!Number.isInteger(c.maxNotes) || c.maxNotes < 0 || c.maxNotes > 100000) throw new Error('每个关键词的正文上限须为 0（不限）或 1–100000 的整数')
  if (!Number.isInteger(c.maxComments) || c.maxComments < 0 || c.maxComments > 100000) throw new Error('每帖评论上限须为 0（不限）或 1–100000 的整数')
  if (typeof c.comments !== 'boolean') throw new Error('评论配置无效')
  const rawSleep = c.sleepSeconds === undefined ? 5 : c.sleepSeconds
  if (typeof rawSleep !== 'number' || !Number.isFinite(rawSleep) || rawSleep < 1 || rawSleep > 60) throw new Error('请求间隔须为 1–60 秒')
  const sleepSeconds = Math.round(rawSleep * 10) / 10
  if (c.mode !== undefined && c.mode !== 'test' && c.mode !== 'collect') throw new Error('请选择测试或采集模式')
  if (c.continueOnError !== undefined && typeof c.continueOnError !== 'boolean') throw new Error('失败处理方式无效')
  if (c.topic !== undefined && (typeof c.topic !== 'string' || c.topic.length > 30)) throw new Error('采集专题无效')
  const region = typeof c.region === 'string' ? c.region.trim() : undefined
  if (region !== undefined && (region.length > 20 || /[,，\r\n\x00]/.test(region))) throw new Error('目标地域格式无效，不超过 20 字且不能含逗号或换行')
  if (c.strictRegion !== undefined && typeof c.strictRegion !== 'boolean') throw new Error('属地过滤设置无效')
  if (c.requireAllKeywords !== undefined && typeof c.requireAllKeywords !== 'boolean') throw new Error('严格组合词设置无效')
  if (c.tiebaForumScan !== undefined && typeof c.tiebaForumScan !== 'boolean') throw new Error('贴吧直扫设置无效')
  const startDate = c.startDate || undefined
  if (startDate !== undefined && (typeof startDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(startDate) || Number.isNaN(Date.parse(startDate)) || new Date(startDate).toISOString().slice(0, 10) !== startDate)) throw new Error('请选择有效的起始日期')
  return {
    topic: c.topic,
    region: region || undefined,
    strictRegion: c.strictRegion ?? false,
    requireAllKeywords: c.requireAllKeywords ?? false,
    tiebaForumScan: c.tiebaForumScan ?? false,
    startDate,
    platforms: [...new Set(c.platforms)],
    keywords: [...new Set(c.keywords.map(k => k.trim()))],
    maxNotes: c.maxNotes,
    maxComments: c.maxComments,
    comments: c.comments,
    sleepSeconds,
    login: validateLoginSettings(c.login ?? defaultLoginSettings),
    mode: c.mode || 'collect',
    continueOnError: c.continueOnError ?? false,
  }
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
export function normalizeCollectedPosts(platform: CollectionPlatform, contents: Record<string, unknown>[], comments: Record<string, unknown>[], capturedAt: string, maxComments = Infinity): CollectedPost[] {
  const commentsByPost = new Map<string, Record<string, unknown>[]>()
  for (const c of comments) {
    const targetId = text(platform === 'dy' ? c.aweme_id : c.note_id)
    if (!targetId) continue
    const bucket = commentsByPost.get(targetId)
    if (bucket) bucket.push(c)
    else commentsByPost.set(targetId, [c])
  }
  const posts = new Map<string, CollectedPost>()
  for (const row of contents) {
    const id = text(platform === 'dy' ? row.aweme_id : row.note_id)
    const content = text(row.content || row.desc || row.title)
    if (!id || !content.trim() || !/^[\w-]{1,128}$/.test(id)) continue
    const title = text(row.title) || content.slice(0, 80)
    const related = commentsByPost.get(id) || []
    const uniqueComments = new Map<string, CollectedPost['comments'][number]>()
    for (const c of related) {
      const commentId = text(c.comment_id)
      const body = text(c.content)
      if (!commentId || !body.trim()) continue
      uniqueComments.set(commentId, { id: commentId, author: '公开评论用户', time: collectionDate(c.create_time || c.publish_time || c.create_date_time), text: body, likes: count(c.like_count || c.comment_like_count) })
    }
    const allComments = [...uniqueComments.values()]
    const forumName = text(row.tieba_name).trim().slice(0, 60) || undefined
    posts.set(`${platform}:${id}`, {
      key: `${platform}:${id}`, platform, externalId: id,
      url: safeCollectedUrl(platform, row.aweme_url || row.note_url, id),
      title: title.slice(0, 150), content, author: '公开平台用户',
      ...(forumName ? { forumName } : {}),
      publishedAt: collectionDate(row.create_time || row.time || row.publish_time || row.create_date_time), capturedAt,
      sourceKeyword: text(row.source_keyword).slice(0, 100), likes: count(row.liked_count),
      shares: count(row.share_count || row.shared_count),
      commentCount: count(row.comment_count || row.comments_count || row.total_replay_num),
      comments: Number.isFinite(maxComments) ? allComments.slice(0, maxComments) : allComments,
    })
  }
  return [...posts.values()]
}

/** 夏津独有强特征地名（避免与外地重名的常见乡镇泛称单独放行） */
export const XIAJIN_UNIQUE_PLACES = ['夏津', '鄃城', '苏留庄', '新盛店', '郑保屯', '香赵庄', '渡口驿'] as const
/** 需搭配“德州”或“夏津”共同出现的夏津乡镇/街道全称 */
export const XIAJIN_QUALIFIED_TOWNS = ['银城街道', '北城街道', '南城镇', '东李镇', '白马湖镇', '雷集镇', '宋楼镇', '双庙镇', '田庄乡'] as const

export function matchedRegionSignal(post: Pick<CollectedPost, 'title' | 'content' | 'forumName'>, region = '夏津'): string | null {
  const target = region.trim() || '夏津'
  const forum = (post.forumName || '').trim()
  const body = `${post.title} ${post.content}`
  if (forum && forum.includes(target)) return `来源${forum.endsWith('吧') ? forum : `${forum}吧`}`
  if (body.includes(target)) return `正文提及${target}`
  if (target === '夏津' || target === '夏津县') {
    const place = XIAJIN_UNIQUE_PLACES.find(name => body.includes(name) || forum.includes(name))
    if (place) return forum.includes(place) ? `来源${forum.endsWith('吧') ? forum : `${forum}吧`}` : `正文提及${place}`
    if (body.includes('德州')) {
      const town = XIAJIN_QUALIFIED_TOWNS.find(name => body.includes(name))
      if (town) return `正文提及德州·${town}`
    }
  }
  return null
}

export function matchesCollectionRegion(post: Pick<CollectedPost, 'title' | 'content' | 'forumName'>, region = '夏津'): boolean {
  return Boolean(matchedRegionSignal(post, region))
}

export function matchesAllCollectionTerms(post: Pick<CollectedPost, 'title' | 'content' | 'forumName' | 'sourceKeyword'>, region = '夏津'): boolean {
  const kw = (post.sourceKeyword || '').trim()
  if (!kw || kw.startsWith('贴吧：')) return true
  const combined = `${post.title} ${post.content} ${post.forumName || ''}`.toLocaleLowerCase()
  const target = (region.trim() || '夏津').toLocaleLowerCase()
  const terms = kw.split(/\s+/).map(t => t.trim().toLocaleLowerCase()).filter(Boolean)
  return terms.every(term => term === target ? matchesCollectionRegion(post, region) : combined.includes(term))
}

export function localityHint(post: Pick<CollectedPost, 'title' | 'content' | 'forumName'>, region = '夏津'): 'matched' | 'review' {
  // 搜索词不作为属地依据，避免把搜索结果中的外地内容误认成夏津。
  return matchesCollectionRegion(post, region) ? 'matched' : 'review'
}

/** Compare normalized publication dates in Beijing time; unknown dates cannot match. */
export function matchesCollectionStartDate(post: Pick<CollectedPost, 'publishedAt'>, startDate?: string): boolean {
  if (!startDate) return true
  const published = collectionDate(post.publishedAt)
  return Boolean(published && published.slice(0, 10) >= startDate)
}
