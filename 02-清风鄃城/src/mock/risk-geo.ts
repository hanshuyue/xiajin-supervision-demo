/**
 * 真实村庄位置与演示业务的跨模块关联。
 * 使用本地固化的30个村庄/村级公共服务点GCJ-02坐标，不按镇中心偏移，不新增运行时检索。
 * 地理落点仅代表村庄级位置；问题情节、金额、人物及资产均为模拟演示。
 * 主线记录ID保持稳定，继续关联三资、信访、舆情、核查任务、资金流水、案卷和整改。
 */
import { type LngLatPoint } from './xiajin-boundaries'
import { townLayoutLngLat, XIAJIN_HQ_LNGLAT } from './xiajin-map'
import { towns } from './geo'
import { villagePosition } from '@/services/village-locations'

export interface CrossModuleLink {
  label: string
  module: string
  to: string
  tone?: 'red' | 'orange' | 'blue' | 'green' | 'gold'
}

export interface SiteAnchor {
  townId: string
  village: string
  siteName: string
  lngLat?: LngLatPoint
  locationAccuracy: 'demo' | 'village'
  locationSource: string
}

/** 从标题或部门中识别具体村社/园区名称 */
export function extractVillageName(text: string): string {
  for (const name of towns.flatMap(t => t.villages)) {
    if (text.includes(name)) return name
  }
  return ''
}

/** 为任意风险疑点匹配真实村庄地理位置（同村事项保持一致，聚合由显示层处理） */
export function resolveRiskGeo(input: {
  id: string
  town?: string
  title: string
  dept?: string
  village?: string
}): SiteAnchor {
  const townId = input.town || 'chengxi'
  const seat = townLayoutLngLat[townId] || XIAJIN_HQ_LNGLAT
  const detectedVillage = input.village || extractVillageName(`${input.title} ${input.dept || ''}`)
  if (detectedVillage) {
    const position = villagePosition(townId, detectedVillage)
    return { townId, village: detectedVillage, siteName: `${detectedVillage} · 演示业务事项`,
      lngLat: position?.lngLat, locationAccuracy: position ? 'village' : 'demo',
      locationSource: position?.source || '真实村名，村庄坐标尚待核验，暂不展示地理落点' }
  }
  return { townId, village: input.town ? '镇区核心' : '县城核心', siteName: `${input.dept || '镇街'}驻地演示事项`, lngLat: seat,
    locationAccuracy: 'demo', locationSource: '镇街驻地示意，未核验为实际资产位置' }

}

/** 真实村庄名录；只有检索核验成功的位置才出现在地图上。 */
export function businessPlaceLabels(townId?: string) {
  const town = towns.find(t => t.id === townId)
  return (town?.villages || []).map(village =>
    resolveRiskGeo({ id: `place-${townId}-${village}`, town: townId, title: village, village }),
  ).filter((p): p is SiteAnchor & { lngLat: LngLatPoint } => Boolean(p.lngLat))
}

/** 跨模块闭环关联检索（将三资、信访、舆情、资金流水、审理案卷、巡察整改互相打通） */
export function resolveCrossLinks(input: {
  id: string
  title: string
  village?: string
  domain: string
}): CrossModuleLink[] {
  const txt = `${input.id} ${input.title} ${input.village || ''}`
  const links: CrossModuleLink[] = []

  // 主线 1：东李镇张法寺村 · 张某军三资违规低价发包 + 租金差额 2.4 万全闭环
  if (/张法寺村|SZ-HT-2026-018|张某军|XF-2026-0102|XF-2026-0103|OP-T01/.test(txt)) {
    if (input.domain !== '三资管理') links.push({ label: '三资合同差额 2.4 万', module: '三资监督', to: '/supervision/assets?id=AS-SZ-HT-2026-018-unpaid', tone: 'red' })
    if (input.domain !== '信访线索') links.push({ label: '信访线索 XF-2026-0102', module: '信访台账', to: '/clues/ledger?id=XF-2026-0102', tone: 'orange' })
    if (input.domain !== '涉纪舆情') links.push({ label: '涉纪舆情删帖快照', module: '舆情监测', to: '/opinion/alerts', tone: 'red' })
    links.push({ label: '资金流水批次 PC-202611-03（张某军）', module: '资金穿透', to: '/bankflow/graph?batch=PC-202611-03', tone: 'blue' })
    links.push({ label: '审理案卷 AJ-2026-012（张某军）', module: '案件审理', to: '/cases/evidence?case=AJ-2026-012', tone: 'gold' })
    links.push({ label: '巡察整改销号跟踪', module: '整改闭环', to: '/inspection/rectify', tone: 'green' })
    return links
  }

  // 主线 2：郑保屯镇珠西村 · 李某华惠民补助优亲厚友全闭环
  if (/珠西村|李某华|李某芳|BT-001|XF-2026-0104|XF-2026-0105/.test(txt)) {
    if (input.domain !== '惠民资金') links.push({ label: '惠民补贴重复申领', module: '惠民比对', to: '/supervision/subsidy?id=SB-multi-BT-001', tone: 'orange' })
    if (input.domain !== '信访线索') links.push({ label: '信访线索 XF-2026-0104', module: '信访台账', to: '/clues/ledger?id=XF-2026-0104', tone: 'red' })
    links.push({ label: '审理案卷 AJ-2026-009（李某华）', module: '案件审理', to: '/cases/evidence?case=AJ-2026-009', tone: 'gold' })
    links.push({ label: '廉政档案与动态标签', module: '廉政档案', to: '/archive/records', tone: 'blue' })
    return links
  }

  // 主线 3：双庙镇新桥/清凉寺村 · 王某民工程围串标
  if (/六屯村|清凉寺村|王某民|鑫路|XF-2026-0106|XF-2026-0107|XQ-GC/.test(txt)) {
    if (input.domain !== '工程招投标') links.push({ label: '招投标围串标筛查', module: '招投标', to: '/supervision/procurement', tone: 'gold' })
    if (input.domain !== '信访线索') links.push({ label: '信访线索 XF-2026-0106', module: '信访台账', to: '/clues/ledger?id=XF-2026-0106', tone: 'red' })
    links.push({ label: '线索人物企业关系图谱', module: '关联图谱', to: '/clues/graph', tone: 'blue' })
    return links
  }

  // 主线 4：东李镇宋桥村 · 闲置厂房违规发包
  if (/宋桥村|SZ-HT-2026-021|XF-2026-0116/.test(txt)) {
    if (input.domain !== '三资管理') links.push({ label: '宋桥村厂房低价发包', module: '三资监督', to: '/supervision/assets?id=AS-SZ-HT-2026-021-lowprice', tone: 'red' })
    if (input.domain !== '信访线索') links.push({ label: '信访线索 XF-2026-0116', module: '信访台账', to: '/clues/ledger?id=XF-2026-0116', tone: 'orange' })
    return links
  }

  // 主线 5：宋楼镇许堤村 · 赵某平农机补贴作风
  if (/许堤村|赵某平|XF-2026-0109/.test(txt)) {
    if (input.domain !== '信访线索') links.push({ label: '信访线索 XF-2026-0109', module: '信访台账', to: '/clues/ledger?id=XF-2026-0109', tone: 'orange' })
    links.push({ label: '涉纪舆情跨库预警', module: '舆情监测', to: '/opinion/alerts', tone: 'red' })
    return links
  }

  return links
}
