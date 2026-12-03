import type { CollectedPost } from '../types/opinion-collection'
import { matchedRegionSignal } from './opinion-collection'

export const collectionTopics = [
  { key: 'official', name: '官方动态', terms: ['纪委监委', '纪检监察', '廉洁文化', '清廉建设', '廉政教育'] },
  { key: 'livelihood', name: '民生资金', terms: ['补贴', '低保', '救助金', '征地补偿', '拖欠'] },
  { key: 'village', name: '村务管理', terms: ['村干部', '村务公开', '集体资产', '土地承包', '宅基地'] },
  { key: 'service', name: '办事作风', terms: ['不作为', '推诿', '办事难', '吃拿卡要', '乱收费'] },
  { key: 'project', name: '工程采购', terms: ['招标', '工程款', '围标', '项目资金', '偷工减料'] },
] as const
const issues = ['举报', '投诉', '反映', '拖欠', '不作为', '推诿', '办事难', '吃拿卡要', '乱收费', '侵占', '冒领', '骗取', '克扣', '围标', '偷工减料']
const official = ['召开', '全会精神', '学习贯彻', '廉政教育', '廉洁文化', '工作会议', '主题活动']
export function analyzeCollectedPost(post: CollectedPost, keywords: string[] = [], targetRegion = '夏津') {
  const body = `${post.title} ${post.content}`
  const regionSignal = matchedRegionSignal(post, targetRegion)
  const region = Boolean(regionSignal)
  const issueHits = issues.filter(word => body.includes(word))
  const commentHits = issues.filter(word => post.comments.some(comment => comment.text.includes(word)))
  const combinedForKeyword = `${body} ${post.forumName || ''}`
  const keywordHits = keywords.filter(keyword => keyword.split(/\s+/).every(word => combinedForKeyword.includes(word)))
  const category = !region ? '地域待核对' : /通报|审查调查|接受调查|党纪处分/.test(body) ? '通报相关' : issueHits.length ? '问题反映待核实' : official.some(word => body.includes(word)) ? '工作宣传相关' : /记者|报道|新闻/.test(body) ? '报道相关' : '一般信息'
  return { region, regionSignal, issueHits, commentHits, keywordHits, category, priority: region && issueHits.length > 0,
    evidence: [regionSignal || `标题正文未明确提及${targetRegion || '夏津'}`, issueHits.length ? `事项词：${issueHits.join('、')}` : '未命中问题反映词', keywordHits.length ? `组合词命中：${keywordHits.join('；')}` : '组合词未完整命中', commentHits.length ? `评论另有事项词：${commentHits.join('、')}（不作为正文依据）` : ''].filter(Boolean).join('；') }
}
export function collectedContentKey(post: CollectedPost) {
  return post.content.replace(/\s+/g, '').replace(/[，。！？、,.!?]/g, '') || post.key
}
