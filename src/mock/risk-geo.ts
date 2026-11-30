/**
 * 夏津县可疑点空间锚点库与全链路案件溯源映射（纯前端确定性配置，零外部接口调用）。
 * - 为全部 15 个属地单元（10镇2乡2街道+1省级经开区）下辖的 30+ 个村社/园区提供演示 GCJ-02 片区锚点，
 *   所有落点严格位于对应真实行政区划多边形内，确保地图点击任意可疑点均可俯冲定位到具体村社/楼宇；
 * - 串联“一案到底”标杆主线（东李镇和盛村·张某军、郑保屯镇清源村·李某华），关联三资、信访、
 *   舆情、核查任务、资金流水批次、案件审理与整改销号全流程 ID。
 */
import { realTownPolygonsLngLat, type LngLatPoint } from './xiajin-boundaries'
import { townLayoutLngLat, XIAJIN_HQ_LNGLAT, XIAJIN_EDZ_LNGLAT } from './xiajin-map'
import { towns } from './geo'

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
  lngLat: LngLatPoint
  locationAccuracy: 'demo'
  locationSource: string
}

function pip(pt: LngLatPoint, poly: LngLatPoint[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i]![0], yi = poly[i]![1], xj = poly[j]![0], yj = poly[j]![1]
    if (((yi > pt[1]) !== (yj > pt[1])) && (pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi)) {
      inside = !inside
    }
  }
  return inside
}

/** 各镇街下辖重点村社/园区空间偏移（相对真实镇街几何质心的 [dLng, dLat]，自动回落校验在真实镇界内） */
const VILLAGE_OFFSETS: Record<string, { siteName: string; dLng: number; dLat: number; abs?: LngLatPoint }> = {
  // 东李镇（标杆主线片区）
  和盛村: { siteName: '东李镇和盛村北 12 亩集体场地', dLng: -0.009, dLat: 0.006 },
  禾丰村: { siteName: '东李镇禾丰村西集体厂房区', dLng: 0.011, dLat: -0.005 },
  前屯村: { siteName: '东李镇前屯村党群服务中心片区', dLng: -0.005, dLat: -0.010 },
  // 郑保屯镇（第二主线片区）
  清源村: { siteName: '郑保屯镇清源村集体鱼塘与农补公示栏', dLng: -0.008, dLat: 0.005 },
  水泉村: { siteName: '郑保屯镇水泉村原小学校舍闲置资产', dLng: 0.009, dLat: -0.006 },
  // 双庙镇
  新桥村: { siteName: '双庙镇新桥村硬化道路工程段', dLng: -0.007, dLat: 0.006 },
  石桥村: { siteName: '双庙镇石桥村排水沟施工段', dLng: 0.009, dLat: -0.005 },
  // 雷集镇
  东河村: { siteName: '雷集镇东河村集体耕地与村委院落', dLng: -0.006, dLat: 0.006 },
  河湾村: { siteName: '雷集镇河湾村便民服务点', dLng: 0.008, dLat: -0.005 },
  // 宋楼镇
  白塔村: { siteName: '宋楼镇白塔村旧址院落与农服站', dLng: -0.007, dLat: 0.004 },
  塔前村: { siteName: '宋楼镇塔前村光伏配套用房片区', dLng: 0.008, dLat: -0.006 },
  // 香赵庄镇
  麦香村: { siteName: '香赵庄镇麦香村文化广场工程点', dLng: -0.006, dLat: 0.005 },
  丰收村: { siteName: '香赵庄镇丰收村集体耕地片区', dLng: 0.008, dLat: -0.004 },
  // 渡口驿乡
  柳湾村: { siteName: '渡口驿乡柳湾村低保评议与补贴片区', dLng: -0.006, dLat: 0.005 },
  东柳村: { siteName: '渡口驿乡东柳村集体鱼塘片区', dLng: 0.007, dLat: -0.005 },
  // 苏留庄镇
  桑园村: { siteName: '苏留庄镇桑园村农机补贴核查点', dLng: -0.008, dLat: 0.006 },
  椹果村: { siteName: '苏留庄镇椹果村农产品展销棚', dLng: 0.010, dLat: -0.005 },
  // 新盛店镇
  杏林村: { siteName: '新盛店镇杏林村便民服务站', dLng: -0.008, dLat: 0.005 },
  红杏村: { siteName: '新盛店镇红杏村扶贫冷藏库资产点', dLng: 0.009, dLat: -0.006 },
  // 白马湖镇
  湖滨村: { siteName: '白马湖镇湖滨村综合治理片区', dLng: -0.007, dLat: 0.004 },
  芦庄村: { siteName: '白马湖镇芦庄村村务监督点', dLng: 0.008, dLat: -0.005 },
  // 田庄乡
  田东村: { siteName: '田庄乡田东村党群监督点', dLng: -0.005, dLat: 0.005 },
  槐树村: { siteName: '田庄乡槐树村村务公开片区', dLng: 0.007, dLat: -0.004 },
  // 银城街道（精确落在县城真实建成区，避开空白区）
  西关社区: { siteName: '银城街道西关社区与德百商圈片区', dLng: 0, dLat: 0, abs: [115.9932, 36.9535] },
  纺织社区: { siteName: '银城街道纺织社区与银龙广场片区', dLng: 0, dLat: 0, abs: [116.0086, 36.9518] },
  // 北城街道（华夏新城/市民中心周边真实城区）
  北辰社区: { siteName: '北城街道北辰社区与市民中心片区', dLng: 0, dLat: 0, abs: [116.0042, 36.9688] },
  花园社区: { siteName: '北城街道花园社区老旧小区改造片区', dLng: 0, dLat: 0, abs: [116.0156, 36.9652] },
  // 南城镇
  东关社区: { siteName: '南城镇东关社区片区', dLng: -0.005, dLat: 0.006 },
  运河社区: { siteName: '南城镇运河社区惠民服务点', dLng: 0.006, dLat: -0.005 },
  // 省级经济开发区
  高端装备产业园: { siteName: '夏津经济开发区高端装备产业园', dLng: 0, dLat: 0, abs: [XIAJIN_EDZ_LNGLAT[0] - 0.003, XIAJIN_EDZ_LNGLAT[1] + 0.002] },
  棉纺食品园区: { siteName: '夏津经济开发区棉纺食品产业园', dLng: 0, dLat: 0, abs: [XIAJIN_EDZ_LNGLAT[0] + 0.004, XIAJIN_EDZ_LNGLAT[1] - 0.002] },
}

function hashCode(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** 从标题或部门中识别具体村社/园区名称 */
export function extractVillageName(text: string): string {
  for (const name of Object.keys(VILLAGE_OFFSETS)) {
    if (text.includes(name)) return name
  }
  return ''
}

/** 为任意风险疑点计算确定性的演示地理锚点（同村事项保持一致，聚合由显示层处理） */
export function resolveRiskGeo(input: {
  id: string
  town?: string
  title: string
  dept?: string
  village?: string
}): SiteAnchor {
  const townId = input.town || 'chengxi'
  const poly = realTownPolygonsLngLat[townId]
  const seat = townLayoutLngLat[townId] || XIAJIN_HQ_LNGLAT
  const detectedVillage = input.village || extractVillageName(`${input.title} ${input.dept || ''}`)
  const cfg = detectedVillage ? VILLAGE_OFFSETS[detectedVillage] : undefined

  let baseLng = seat[0]
  let baseLat = seat[1]
  let siteName = cfg?.siteName || (detectedVillage ? `${detectedVillage}重点监督片区` : `${input.dept || '县直机关'}核查点位`)

  if (cfg?.abs) {
    baseLng = cfg.abs[0]
    baseLat = cfg.abs[1]
  } else if (cfg) {
    baseLng = seat[0] + cfg.dLng
    baseLat = seat[1] + cfg.dLat
  } else if (!input.town) {
    // 县直部门公务支出/招投标类落于县城核心区
    baseLng = XIAJIN_HQ_LNGLAT[0]
    baseLat = XIAJIN_HQ_LNGLAT[1] + 0.0032
    siteName = `${input.dept || '县直单位'} · 县城办公驻地`
  }

  // 样例只提供片区锚点。同村事项保持同一坐标，由地图聚合处理重叠。
  const [lng, lat] = poly && !pip([baseLng, baseLat], poly) ? seat : [baseLng, baseLat]

  return {
    townId,
    locationAccuracy: 'demo',
    locationSource: '演示片区锚点，未核验为实际资产位置',
    village: detectedVillage || (input.town ? '镇区核心' : '县城核心'),
    siteName,
    lngLat: [Number(lng.toFixed(6)), Number(lat.toFixed(6))],
  }
}

/** 既有业务演示村社名称及锚点；真实小区/村庄名称交由高德底图标注。 */
export function businessPlaceLabels(townId?: string) {
  const town = towns.find(t => t.id === townId)
  return (town?.villages || []).filter(village => VILLAGE_OFFSETS[village]).map(village =>
    resolveRiskGeo({ id: `place-${townId}-${village}`, town: townId, title: village, village }),
  )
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

  // 主线 1：东李镇和盛村 · 张某军三资违规低价发包 + 租金差额 2.4 万全闭环
  if (/和盛村|SZ-HT-2026-018|张某军|XF-2026-0102|XF-2026-0103|OP-T01/.test(txt)) {
    if (input.domain !== '三资管理') links.push({ label: '三资合同差额 2.4 万', module: '三资监督', to: '/supervision/assets?id=AS-SZ-HT-2026-018-unpaid', tone: 'red' })
    if (input.domain !== '信访线索') links.push({ label: '信访线索 XF-2026-0102', module: '信访台账', to: '/clues/ledger?id=XF-2026-0102', tone: 'orange' })
    if (input.domain !== '涉纪舆情') links.push({ label: '涉纪舆情删帖快照', module: '舆情监测', to: '/opinion/alerts', tone: 'red' })
    links.push({ label: '资金流水批次 PC-202611-03（张某军）', module: '资金穿透', to: '/bankflow/graph?batch=PC-202611-03', tone: 'blue' })
    links.push({ label: '审理案卷 AJ-2026-012（张某军）', module: '案件审理', to: '/cases/evidence?case=AJ-2026-012', tone: 'gold' })
    links.push({ label: '巡察整改销号跟踪', module: '整改闭环', to: '/inspection/rectify', tone: 'green' })
    return links
  }

  // 主线 2：郑保屯镇清源村 · 李某华惠民补助优亲厚友全闭环
  if (/清源村|李某华|李某芳|BT-001|XF-2026-0104|XF-2026-0105/.test(txt)) {
    if (input.domain !== '惠民资金') links.push({ label: '惠民补贴重复申领', module: '惠民比对', to: '/supervision/subsidy?id=SB-multi-BT-001', tone: 'orange' })
    if (input.domain !== '信访线索') links.push({ label: '信访线索 XF-2026-0104', module: '信访台账', to: '/clues/ledger?id=XF-2026-0104', tone: 'red' })
    links.push({ label: '审理案卷 AJ-2026-009（李某华）', module: '案件审理', to: '/cases/evidence?case=AJ-2026-009', tone: 'gold' })
    links.push({ label: '廉政档案与动态标签', module: '廉政档案', to: '/archive/records', tone: 'blue' })
    return links
  }

  // 主线 3：双庙镇新桥/石桥村 · 王某民工程围串标
  if (/新桥村|石桥村|王某民|鑫路|XF-2026-0106|XF-2026-0107|XQ-GC/.test(txt)) {
    if (input.domain !== '工程招投标') links.push({ label: '招投标围串标筛查', module: '招投标', to: '/supervision/procurement', tone: 'gold' })
    if (input.domain !== '信访线索') links.push({ label: '信访线索 XF-2026-0106', module: '信访台账', to: '/clues/ledger?id=XF-2026-0106', tone: 'red' })
    links.push({ label: '线索人物企业关系图谱', module: '关联图谱', to: '/clues/graph', tone: 'blue' })
    return links
  }

  // 主线 4：东李镇禾丰村 · 闲置厂房违规发包
  if (/禾丰村|SZ-HT-2026-021|XF-2026-0116/.test(txt)) {
    if (input.domain !== '三资管理') links.push({ label: '禾丰村厂房低价发包', module: '三资监督', to: '/supervision/assets?id=AS-SZ-HT-2026-021-lowprice', tone: 'red' })
    if (input.domain !== '信访线索') links.push({ label: '信访线索 XF-2026-0116', module: '信访台账', to: '/clues/ledger?id=XF-2026-0116', tone: 'orange' })
    return links
  }

  // 主线 5：宋楼镇白塔村 · 赵某平农机补贴作风
  if (/白塔村|赵某平|XF-2026-0109/.test(txt)) {
    if (input.domain !== '信访线索') links.push({ label: '信访线索 XF-2026-0109', module: '信访台账', to: '/clues/ledger?id=XF-2026-0109', tone: 'orange' })
    links.push({ label: '涉纪舆情跨库预警', module: '舆情监测', to: '/opinion/alerts', tone: 'red' })
    return links
  }

  return links
}
