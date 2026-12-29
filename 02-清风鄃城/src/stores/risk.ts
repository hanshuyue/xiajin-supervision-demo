import { computed } from 'vue'
import { defineStore } from 'pinia'
import type { RiskLevel } from '@/types'
import { useSupervisionStore } from './supervision'
import { useCluesStore } from './clues'
import { useSystemStore } from './system'
import { aggregateByTown } from '@/engines/supervision'
import { resolveCrossLinks, resolveRiskGeo, type CrossModuleLink } from '@/mock/risk-geo'
import { resolveRiskLocation, type RiskLocationTarget } from '@/mock/risk-location'

export type RiskProcessStage = '待研判' | '核查中' | '核查已完成' | '已立案' | '已办结'

export interface RiskItem {
  id: string
  domain: string
  town?: string
  dept: string
  level: RiskLevel
  title: string
  to: string
  amount?: number
  date?: string
  status: 'open' | 'confirmed' | 'dismissed'
  /** 空间定位与全链路闭环扩展字段 */
  village?: string
  siteName?: string
  lngLat?: [number, number]
  locationAccuracy?: 'verified' | 'village' | 'demo'
  locationSource?: string
  locationTarget?: RiskLocationTarget
  ruleSummary?: string
  featureKey?: string
  taskId?: string
  processStage?: RiskProcessStage
  crossLinks?: CrossModuleLink[]
}
export const domainColors: Record<string, string> = { 三资管理: '#C91519', 惠民资金: '#E07B2A', 工程招投标: '#C8962E', 公务支出: '#4C55A6', 信访线索: '#2C7A57', 巡察问题: '#8A5A9E', 涉纪舆情: '#9B2C52' }
const domainOf: Record<string, string> = { assets: '三资管理', subsidy: '惠民资金', procurement: '工程招投标', expense: '公务支出' }
type Extra = () => RiskItem[]
const extras: Extra[] = []
/** 其他模块（如巡察、舆情）注册自己的风险项，汇入一张图。 */
export function registerRisk(fn: Extra) { extras.push(fn) }

export const useRiskStore = defineStore('risk', () => {
  const sup = useSupervisionStore(), clues = useCluesStore(), system = useSystemStore()
  const items = computed<RiskItem[]>(() => {
    const raw: RiskItem[] = [
      ...sup.all.map(x => {
        const dec = sup.decisions[x.id]?.decision
        const linkedTask = system.taskFor(x.id)
        const stage: RiskProcessStage = linkedTask?.status === '已完成'
          ? '核查已完成'
          : linkedTask || dec === 'confirmed'
            ? '核查中'
            : '待研判'
        return {
          id: x.id,
          domain: domainOf[x.feature]!,
          town: x.town,
          dept: x.feature === 'expense' ? x.subject : x.feature === 'procurement' ? (sup.data.projects.find(p => x.subject.startsWith(p.id))?.owner || '采购单位') : '村级组织',
          level: x.level,
          title: x.title,
          to: `/supervision/${x.feature}?id=${x.id}`,
          amount: x.amount,
          date: x.date,
          status: (dec === 'confirmed' ? 'confirmed' : dec === 'dismissed' ? 'dismissed' : 'open') as RiskItem['status'],
          ruleSummary: x.basis || x.rule,
          featureKey: x.feature,
          taskId: linkedTask?.id,
          processStage: stage,
        }
      }),
      ...clues.list.filter(c => c.grading.level !== 'low' && !c.state.invalid && !c.state.mergedInto).map(c => {
        const linkedTask = system.taskFor(c.id)
        const stage: RiskProcessStage = c.state.done
          ? '已办结'
          : c.state.disposition === '立案审查'
            ? '已立案'
            : linkedTask || c.state.node >= 1
              ? '核查中'
              : '待研判'
        const tagSummary = (c.grading.tags || []).map(t => t.name).join(' / ') || (c.grading.reasons || [])[0] || '纪检风险初筛'
        return {
          id: c.id,
          domain: '信访线索',
          town: c.town,
          village: c.village,
          dept: `${c.village} · 信访线索`,
          level: c.grading.level,
          title: `${c.parsed.fields.accused.value || c.village} · ${c.parsed.fields.issue.value}`,
          to: `/clues/ledger?id=${c.id}`,
          date: c.receivedAt,
          status: (c.state.done ? 'confirmed' : 'open') as RiskItem['status'],
          ruleSummary: `${c.channel}反映 · ${tagSummary}`,
          featureKey: 'ledger',
          taskId: linkedTask?.id,
          processStage: stage,
        }
      }),
      ...extras.flatMap(fn => fn()),
    ]

    return raw.map(item => {
      // 待核实记录仅参与镇级汇总，不推定村庄、坐标或关联对象。
      if (item.village === '村居待核实') return { ...item, village: undefined, crossLinks: [] }
      const geo = resolveRiskGeo({ id: item.id, town: item.town, title: item.title, dept: item.dept, village: item.village })
      const crossLinks = resolveCrossLinks({ id: item.id, title: item.title, village: geo.village, domain: item.domain })
      const located = {
        ...item,
        village: item.village || geo.village,
        siteName: item.siteName || geo.siteName,
        lngLat: item.lngLat || geo.lngLat,
        locationAccuracy: item.locationAccuracy || geo.locationAccuracy,
        locationSource: item.locationSource || geo.locationSource,
        processStage: item.processStage || (item.status === 'confirmed' ? '核查中' : '待研判'),
        crossLinks,
      }
      return { ...located, locationTarget: item.locationTarget || resolveRiskLocation(located) }
    })
  })
  const active = computed(() => items.value.filter(i => i.status !== 'dismissed'))
  const byTown = computed(() => aggregateByTown(active.value))
  const byDomain = computed(() => Object.keys(domainColors).map(d => ({ label: d, value: active.value.filter(i => i.domain === d).length, color: domainColors[d]! })).filter(x => x.value))
  return { items, active, byTown, byDomain }
})
