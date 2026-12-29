import { expect, it } from 'vitest'
import { analyzeCollectedPost, collectedContentKey, collectionTopics } from './opinion-relevance'
import type { CollectedPost } from '../types/opinion-collection'
const post = (content: string): CollectedPost => ({key:'dy:1',platform:'dy',externalId:'1',url:'https://www.douyin.com/video/1',title:'',content,author:'',publishedAt:'',capturedAt:'',sourceKeyword:'夏津 举报',likes:0,shares:0,commentCount:0,comments:[]})
it('does not infer locality from search terms or comments',()=>{
 const row = post('外地村干部被投诉')
 row.comments = [{id:'1',author:'',time:'',text:'夏津有人举报',likes:0}]
 expect(analyzeCollectedPost(row,['夏津 投诉']).priority).toBe(false)
 expect(analyzeCollectedPost(row).category).toBe('地域待核对')
})
it('shows evidence and treats issue reports as unverified',()=>{
 const result = analyzeCollectedPost(post('夏津村民反映补贴被克扣'),['夏津 补贴'])
 expect(result.priority).toBe(true)
 expect(result.category).toBe('问题反映待核实')
 expect(result.keywordHits).toEqual(['夏津 补贴'])
 expect(result.issueHits).toContain('克扣')
})
it('separates publicity and keeps comments distinct from body evidence',()=>{
 const row = post('夏津召开廉政教育工作会议')
 row.comments = [{id:'1',author:'',time:'',text:'反映乱收费',likes:0}]
 expect(analyzeCollectedPost(row).category).toBe('工作宣传相关')
 expect(analyzeCollectedPost(row).priority).toBe(false)
 expect(analyzeCollectedPost(row).commentHits).toContain('乱收费')
})
it('offers five terms per topic and groups identical body text without deleting records',()=>{
 expect(collectionTopics.every(t=>t.terms.length===5)).toBe(true)
 expect(collectedContentKey(post('夏津 村务公开。'))).toBe(collectedContentKey(post('夏津村务公开')))
})
it('recognizes Xiajin unique townships, Dezhou-qualified towns, and Xiajin Tieba forum while rejecting unrelated places',()=>{
 const forumPost: CollectedPost = { ...post('来聊聊今年的合作医疗，有的村有补贴是怎么回事啊？'), platform: 'tieba', forumName: '夏津吧' }
 expect(analyzeCollectedPost(forumPost).region).toBe(true)
 expect(analyzeCollectedPost(forumPost).regionSignal).toBe('来源夏津吧')
 expect(analyzeCollectedPost(post('郑保屯村民反映道路维修资金问题')).region).toBe(true)
 expect(analyzeCollectedPost(post('德州雷集镇反映村务公开不及时')).region).toBe(true)
 expect(analyzeCollectedPost(post('辽宁沈阳企业拆迁补偿标准，白马湖镇无关')).region).toBe(false)
})
