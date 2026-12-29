import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { collectionDate, localityHint, normalizeCollectedPosts, safeCollectedUrl, validateCollectionConfig, validateLoginSettings } from './opinion-collection'
import { defaultCollectionConfig, defaultLoginSettings } from '@/types/opinion-collection'
import { useOpinionStore } from '@/stores/opinion'
import { buildOpinionAgentContext, buildOpinionAgentLocalReport } from './opinion-agent'

describe('public collection normalization and import', () => {
  beforeEach(() => setActivePinia(createPinia()))
  it('validates unlimited and bounded collection configs while rejecting invalid options', () => {
    const base = validateCollectionConfig(defaultCollectionConfig)
    expect(base.platforms).toEqual(['dy', 'wb', 'tieba'])
    expect(() => validateCollectionConfig({ ...defaultCollectionConfig, platforms: ['xhs'] })).toThrow()
    expect(base.sleepSeconds).toBe(5)
    expect(validateCollectionConfig({ ...defaultCollectionConfig, maxNotes: 0, maxComments: 0, sleepSeconds: 2.5 })).toMatchObject({ maxNotes: 0, maxComments: 0, sleepSeconds: 2.5 })
    expect(validateCollectionConfig({ ...defaultCollectionConfig, maxNotes: 500, maxComments: 200 }).maxNotes).toBe(500)
    expect(() => validateCollectionConfig({ ...defaultCollectionConfig, maxNotes: -1 })).toThrow()
    expect(() => validateCollectionConfig({ ...defaultCollectionConfig, maxComments: -1 })).toThrow()
    expect(() => validateCollectionConfig({ ...defaultCollectionConfig, sleepSeconds: 0.5 })).toThrow('请求间隔')
    expect(() => validateCollectionConfig({ ...defaultCollectionConfig, sleepSeconds: 61 })).toThrow('请求间隔')
    expect(() => validateCollectionConfig({ ...defaultCollectionConfig, platforms: ['unknown'] })).toThrow()
    expect(() => validateCollectionConfig({ ...defaultCollectionConfig, keywords: ['夏津,外地'] })).toThrow()
    expect(() => validateCollectionConfig({ ...defaultCollectionConfig, keywords: Array.from({ length: 101 }, (_, i) => `词${i}`) })).toThrow('1–100')
  })
  it('adds Xiaohongshu defaults to old settings without overwriting prior choices', () => {
    const old = { dy: { method: 'manual', timeoutSeconds: 900, reuseSession: false }, wb: defaultLoginSettings.wb, tieba: defaultLoginSettings.tieba }
    const upgraded = validateLoginSettings(old)
    expect(upgraded.dy).toEqual(old.dy)
    expect(upgraded.xhs).toEqual(defaultLoginSettings.xhs)
    expect(() => validateLoginSettings({ ...old, xhs: null })).toThrow()
  })
  it('imports Xiaohongshu notes and comments with millisecond dates and working source links', () => {
    const link = 'https://www.xiaohongshu.com/explore/abc123?xsec_token=content-link-token&xsec_source=pc_search'
    const row = normalizeCollectedPosts('xhs', [{ note_id: 'abc123', title: '夏津村务公示', desc: '公示材料希望补全，请核实。', time: 1796083200000, note_url: link, liked_count: '1.2万', share_count: '20', comment_count: '12', source_keyword: '夏津' }], [{ note_id: 'abc123', comment_id: 'c1', content: '希望进一步说明', create_time: 1796083200000, like_count: '2' }], '2026-12-01 12:00:00')[0]!
    expect(row.platform).toBe('xhs')
    expect(row.url).toBe(link)
    expect(row.likes).toBe(12000)
    expect(row.publishedAt).toBe(collectionDate(1796083200000))
    expect(row.comments[0]?.likes).toBe(2)
    expect(safeCollectedUrl('xhs', 'https://xiaohongshu.com.evil.test/abc123', 'abc123')).toBe('https://www.xiaohongshu.com/explore/abc123')
    const store = useOpinionStore()
    const imported = store.ingestCollectedPost(row, { town: 'county', village: '', taskId: 'COL-xhs' })!
    expect(store.postById(imported.postId)?.sourceName).toBe('小红书公开笔记')
    expect(store.postById(imported.postId)?.collection?.url).toBe(link)
    expect(store.ingestCollectedPost(row, { town: 'county', village: '', taskId: 'COL-xhs-again' })).toBeNull()
  })
  it('adapts all three upstream schemas, joins comments and deduplicates platform IDs', () => {
    for (const platform of ['dy', 'wb', 'tieba'] as const) {
      const content = platform === 'dy' ? { aweme_id: '123', desc: '夏津村务公开', create_time: 1796083200, comment_count: '15' }
        : platform === 'wb' ? { note_id: '123', content: '夏津村务公开', create_time: 1796083200, comments_count: 15 }
          : { note_id: '123', title: '夏津村务公开', desc: '夏津村务公开', publish_time: '2026-12-01 10:00:00', total_replay_num: 15 }
      const comment = { aweme_id: '123', note_id: '123', comment_id: 'c1', content: '请核实公示', user_id: 'private-id', nickname: '真实姓名', create_time: 1796083200 }
      const rows = normalizeCollectedPosts(platform, [content, content], [comment, comment, { ...comment, note_id: '456', aweme_id: '456' }], '2026-12-01 12:00:00')
      expect(rows).toHaveLength(1)
      expect(rows[0]!.comments).toHaveLength(1)
      expect(rows[0]!.commentCount).toBe(15)
      expect(JSON.stringify(rows)).not.toContain('private-id')
      expect(JSON.stringify(rows)).not.toContain('真实姓名')
      expect(rows[0]!.url).toMatch(/^https:/)
    }
  })
  it('does not invent publication dates, trust search keywords as locality, or allow malicious links', () => {
    expect(collectionDate('')).toBe('')
    expect(collectionDate('2026-12-01 10:00:00')).toBe('2026-12-01 10:00:00')
    expect(safeCollectedUrl('dy', 'javascript:alert(1)', '12')).toBe('https://www.douyin.com/video/12')
    expect(safeCollectedUrl('wb', 'https://weibo.com.evil.test/123', '12')).toBe('https://m.weibo.cn/detail/12')
    const row = normalizeCollectedPosts('wb', [{ note_id: '12', content: '外地路灯报修', source_keyword: '夏津' }], [], '2026-12-01 12:00:00')[0]!
    expect(localityHint(row)).toBe('review')
    expect(row.publishedAt).toBe('')
  })
  it('imports idempotently, preserves provenance and avoids mock entity collisions', () => {
    const store = useOpinionStore()
    const rows = normalizeCollectedPosts('dy', [{ aweme_id: '123', desc: '夏津张某军涉及集体场地低价出租，请核实', create_time: 1796083200 }], [], '2026-12-01 12:00:00')
    const result = store.ingestCollectedPost(rows[0]!, { town: 'qinghe', village: '张法寺村', taskId: 'COL-test' })!
    expect(result).toBeTruthy()
    expect(store.ingestCollectedPost(rows[0]!, { town: 'qinghe', village: '', taskId: 'COL-repeat' })).toBeNull()
    const post = store.postById(result.postId)!
    const topic = store.topicById(result.topicId)!
    expect(post.collection?.key).toBe('dy:123')
    expect(post.comments).toEqual([])
    expect(post.publishedAt).toBe(collectionDate(1796083200))
    expect(store.postCrossMatches(post)).toEqual([])
    expect(topic.origin).toBe('collected')
    expect(topic.crossMatches).toEqual([])
    expect(topic.entities.people).toEqual([])
    store.mergeTopicInto(topic.id, 'TP-01', '不得与演示数据合并')
    expect(store.topicById(topic.id)?.id).toBe(topic.id)
    const ctx = buildOpinionAgentContext([topic], 'clarify', topic.id)
    expect(buildOpinionAgentLocalReport(ctx)).not.toContain('均无异常')
  })
})
