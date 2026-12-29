import { evidenceChain } from '@/engines/cases'
import { evidenceRequirements } from '@/mock/cases'
import { addDays } from '@/engines/deadline'
import { computed } from 'vue'
import { useSystemStore } from '@/stores/system'
import { useRiskStore } from '@/stores/risk'
import { useCasesStore } from '@/stores/cases'
import { useInspectionStore } from '@/stores/inspection'
import { seats } from '@/app/permissions'
import { today } from '@/stores/persist'
import { townName } from '@/mock/geo'
import { caseEnrichFallback } from './solemn-mock'
import { useDeskMetrics } from './useDeskMetrics'

import type { RoleKey } from '@/types'

export function useRoleBoard(role?: RoleKey) {
  const system = useSystemStore()
  const risk = useRiskStore()
  const insp = useInspectionStore()
  const cs = useCasesStore()
  const { pendingClues } = useDeskMetrics()
  const seat = computed(() => seats.find(s=>s.key===(role ?? system.role))!)
  const risks = computed(() => risk.active.filter(r => r.status==='open' && seat.value.domains.includes(r.domain)))
  const issues = computed(() => insp.issues.map(i => {
    const {status} = insp.stateOf(i.id)
    return {...i,status,isOver:status!=='已销号' && i.deadline<today()}
  }))
  const files = computed(() => cs.cases.map((c,i)=>{
    const chain = evidenceChain(c,evidenceRequirements[c.violation] || [],cs.supplemented[c.id] || [])
    const total = chain.items.length + chain.nodes.length
    const missing = chain.items.filter(x=>x.status==='missing').length + chain.nodes.filter(x=>!x.ok).length
    const evidencePct = total ? Math.round(100*(total-missing)/total) : 0
    return {...c,missing,total,enrich:{...caseEnrichFallback[i % caseEnrichFallback.length]!,evidencePct}}
  }))
  const board = computed(() => {
    switch (seat.value.key) {
      case 'leader': return {
        title:'核查督办', total:'核查任务', split:'承办人任务量', focus:'在办任务时限', ratio:'办结率', unit:'项',
        rows:system.tasks.map(t=>({id:t.id,title:t.title,group:t.assignee,soon:t.status!=='已完成' && t.deadline>=today() && t.deadline<=addDays(today(),3),tag:t.status==='已完成'?'已办结':t.deadline<today()?'已超期':t.review?.state==='待终审'?'待终审':'正常办理',detail:t.deadline+' · '+t.assignee,hit:t.status==='已完成',rank:t.status==='已完成'?2:0})).sort((a,b)=>a.rank-b.rank || a.detail.localeCompare(b.detail))
      }
      case 'xinfang': return {
        title:'信访受理', total:'待处置信访', split:'信访来源', focus:'交办时限', ratio:'高价值线索占比',unit:'件',
        rows:pendingClues.value.map(c=>({id:c.id,title:c.parsed.fields.issue.value||c.id,group:c.channel,tag:c.dl.state==='已超期'?'已超期':c.dl.left<=3?'临近到期':'正常办理',detail:c.townName+' · '+(c.dl.left<0?'超期 '+(-c.dl.left)+' 天':'剩余 '+c.dl.left+' 天'),hit:c.grading.highValue,rank:c.dl.left})).sort((a,b)=>a.rank-b.rank)
      }
      case 'jiandu': return {
        title:'专项监督', total:'待研判疑点', split:'监督领域', focus:'重点资金疑点', ratio:'高危疑点占比',unit:'条',
        rows:risks.value.map(r=>({id:r.id,title:r.title,group:r.domain,tag:r.level==='high'?'高危':r.level==='mid'?'中危':'低危',detail:(r.town?townName(r.town):'县直部门')+' · '+(r.amount ? r.amount.toLocaleString()+' 元':'金额未标注'),hit:r.level==='high',rank:r.amount||0})).sort((a,b)=>b.rank-a.rank)
      }
      case 'xuncha': return {
        title:'巡察整改', total:'整改问题', split:'责任单位', focus:'整改期限', ratio:'销号率',unit:'项',
        rows:issues.value.map(i=>({id:i.id,title:i.title,group:i.owner,soon:i.status!=='已销号' && i.deadline>=today() && i.deadline<=addDays(today(),3),tag:i.isOver?'超期未结':i.status,detail:i.deadline+' · '+i.owner,hit:i.status==='已销号',rank:i.status==='已销号'?1:0})).sort((a,b)=>a.rank-b.rank || a.detail.localeCompare(b.detail))
      }
      case 'shenli': return {
        title:'案件审理', total:'案卷总数', split:'案卷阶段', focus:'证据核对', ratio:'平均证据齐备度',unit:'卷',
        rows:files.value.map(c=>({id:c.id,title:c.title,group:c.stage||'待分期',tag:c.enrich.evidencePct+'% 齐备',detail:c.id+' · 缺 '+c.missing+' 项',hit:false,rank:c.enrich.evidencePct})).sort((a,b)=>a.rank-b.rank)
      }
    }
  })
  type Item = {id:string}
  const metric = (label:string,list:Item[],value:string|number=list.length) => ({label,value,ids:list.map(x=>x.id)})
  function group<T extends Item>(list:T[],by:(x:T)=>string,weight:(x:T)=>number=()=>1) {
    const buckets = new Map<string,T[]>()
    for(const x of list) {
      const label=by(x)||'未分类'
      if(!buckets.has(label)) buckets.set(label,[])
      buckets.get(label)!.push(x)
    }
    return Array.from(buckets,([label,items])=>metric(label,items,items.reduce((sum,x)=>sum+weight(x),0)))
      .sort((a,b)=>Number(b.value)-Number(a.value))
  }
  const analysis = computed(()=>{
    const date=today(), nextWeek=addDays(date,7)
    switch(system.role) {
      case 'leader': {
        const list=system.tasks, open=list.filter(t=>t.status==='处理中')
        return {title:'督办进度',stats:[
          metric('近七日新增',list.filter(t=>t.createdAt.slice(0,10)>=addDays(date,-6)&&t.createdAt.slice(0,10)<=date)),
          metric('近七日办结',list.filter(t=>t.completedAt && t.completedAt.slice(0,10)>=addDays(date,-6)&&t.completedAt.slice(0,10)<=date)),
          metric('已催办在办',open.filter(t=>system.urgeOf(t.id,t.sourceId))),
          metric('七日内到期',open.filter(t=>t.deadline>=date&&t.deadline<=nextWeek))],
          charts:[{name:'任务来源',unit:'项',bars:group(list,t=>({clues:'信访线索',supervision:'专项监督',inspection:'巡察',cases:'审查调查',bankflow:'银行流水',opinion:'舆情'} as Record<string,string>)[t.module]||'其他业务')},
          {name:'办理结果',unit:'项',bars:group(list,t=>t.status==='处理中'?'在办':t.caseId?'转入案件':t.rectifyId?'转入整改':'其他办结')}],
          links:[['核查台账','/home/tasks'],['审计记录','/system/audit']]}
      }
      case 'xinfang': {
        const list=pendingClues.value
        return {title:'信访分办',stats:[metric('高价值线索',list.filter(c=>c.grading.highValue)),metric('待终审',list.filter(c=>c.state.review?.state==='待终审')),
          metric('超期一周以上',list.filter(c=>c.dl.left<=-7)),metric('今日到期',list.filter(c=>c.dl.left===0))],
          charts:[{name:'属地分布',unit:'件',bars:group(list,c=>c.townName)},{name:'期限分布',unit:'件',bars:group(list,c=>c.dl.left<0?'超期':c.dl.left<=3?'三天内到期':c.dl.left<=7?'四至七天':'七天以上')}],
          links:[['重复访识别','/clues/dedupe'],['关联图谱','/clues/graph']]}
      }
      case 'jiandu': {
        const list=risks.value
        const amount=(items:typeof list)=>(items.reduce((n,r)=>n+(r.amount||0),0)/10000).toFixed(2)
        const high=list.filter(r=>r.level==='high')
        return {title:'疑点涉及金额',stats:[metric('合计（万元）',list,amount(list)),metric('高危（万元）',high,amount(high)),metric('十万元及以上',list.filter(r=>(r.amount||0)>=100000)),metric('涉及属地',list.filter(r=>r.town),new Set(list.map(r=>r.town).filter(Boolean)).size)],
          charts:[{name:'领域金额',unit:'元',bars:group(list,r=>r.domain,r=>r.amount||0)},{name:'属地疑点',unit:'条',bars:group(list,r=>r.town?townName(r.town):'县直部门')}],
          links:[['资金穿透','/bankflow/batches'],['专项整治','/supervision/campaign']]}
      }
      case 'xuncha': {
        const list=issues.value, open=list.filter(i=>i.status!=='已销号')
        return {title:'整改材料核对',stats:[metric('待复核',list.filter(i=>i.status==='待复核')),metric('七日内到期',open.filter(i=>i.deadline>=date&&i.deadline<=nextWeek)),
          metric('未填整改说明',open.filter(i=>!insp.stateOf(i.id).text.trim())),metric('未附佐证',open.filter(i=>!insp.stateOf(i.id).attachments.length))],
          charts:[{name:'整改进度',unit:'项',bars:group(list,i=>i.status)},{name:'到期月份',unit:'项',bars:group(open,i=>i.deadline.slice(0,7))}],
          links:[['巡察阅卷','/inspection/reading'],['问题底稿','/inspection/issues']]}
      }
      case 'shenli': {
        const list=files.value
        return {title:'案卷材料核对',stats:[metric('证据缺项',list.filter(c=>c.missing),list.reduce((n,c)=>n+c.missing,0)),metric('已补证案卷',list.filter(c=>cs.supplemented[c.id]?.length)),
          metric('已提取要素',list.filter(c=>cs.extracted.includes(c.id))),metric('已有文书',list.filter(c=>Object.keys(cs.drafts).some(k=>k.startsWith(c.id+'|')&&cs.drafts[k]?.trim())))],
          charts:[{name:'逐卷齐备度',unit:'%',bars:list.map(c=>metric(c.id,[c],c.enrich.evidencePct))},{name:'案由分布',unit:'卷',bars:group(list,c=>c.violation)}],
          links:[['证据链核对','/cases/evidence'],['文书起草','/cases/draft']]}
      }
    }
  })
  return { seat, board, risks, issues, files, analysis }
}
