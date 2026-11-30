/**
 * 夏津县真实行政区划与官方县情数据。
 * 依据夏津县人民政府官网「夏津县人口概况（夏津县统计局 2026-11-04）」与「机构职能 · 乡镇大厅」：
 * 现辖 10 镇 2 乡 2 个街道和 1 个省级经济开发区，470 个行政村、18 个城市社区，
 * 总面积 882 平方公里，耕地 90 万亩，总人口 54 万（常住人口 45.8 万），1115 个基层党组织，24823 名党员。
 * 保留既有业务记录的稳定关联 id，演示地点采用2023年统计用区划名录中的真实村庄；开发区仅为业务覆盖视图，董仓村、宋仓村行政隶属北城街道。
 */
export type DivisionKind = '街道' | '开发区' | '镇' | '乡'

export interface Town {
  id: string
  name: string
  short: string
  kind: DivisionKind
  villages: string[]
}

export const xiajinProfile = {
  source: '夏津县人民政府官网（县统计局 2026-11-04）',
  divisionSummary: '10 镇 2 乡 2 个街道 · 1 个省级经济开发区',
  townsCount: 10,
  townshipsCount: 2,
  subdistrictsCount: 2,
  devZonesCount: 1,
  villagesCount: 470,
  communitiesCount: 18,
  areaKm2: 882,
  farmlandWanMu: 90,
  totalPopWan: 54,
  residentPopWan: 45.8,
  partyOrgs: 1115,
  partyMembers: 24823,
} as const

/** 按夏津县政府官网「机构职能 · 乡镇大厅」官方序列排列（2 街道 + 1 省级经开区 + 10 镇 + 2 乡） */
export const towns: Town[] = [
  // 2 个街道
  { id: 'chengxi', name: '银城街道', short: '银城', kind: '街道', villages: ['五里庄村', '郭寨村'] },
  { id: 'beichen', name: '北城街道', short: '北城', kind: '街道', villages: ['艾庄村', '董仓村', '宋仓村'] },
  // 1 个省级经济开发区
  { id: 'kaifaqu', name: '夏津经济开发区', short: '经开区', kind: '开发区', villages: [] },
  // 10 个镇（与官网机构职能顺序一致）
  { id: 'chengdong', name: '南城镇', short: '南城', kind: '镇', villages: ['白庙村', '丁坊村'] },
  { id: 'qinghe', name: '东李镇', short: '东李', kind: '镇', villages: ['张法寺村', '宋桥村', '陶桥村'] },
  { id: 'sangyuan', name: '苏留庄镇', short: '苏留庄', kind: '镇', villages: ['报效屯村', '苏留庄村'] },
  { id: 'xilin', name: '新盛店镇', short: '新盛店', kind: '镇', villages: ['五安庄村', '忠信寨村'] },
  { id: 'qingyuan', name: '郑保屯镇', short: '郑保屯', kind: '镇', villages: ['珠西村', '五屯村'] },
  { id: 'baimahu', name: '白马湖镇', short: '白马湖', kind: '镇', villages: ['白马湖村', '韩桥村'] },
  { id: 'donghe', name: '雷集镇', short: '雷集', kind: '镇', villages: ['常安集村', '大官屯村'] },
  { id: 'baita', name: '宋楼镇', short: '宋楼', kind: '镇', villages: ['许堤村', '赵官屯村'] },
  { id: 'maixiang', name: '香赵庄镇', short: '香赵庄', kind: '镇', villages: ['五龙堂村', '王集村'] },
  { id: 'xinqiao', name: '双庙镇', short: '双庙', kind: '镇', villages: ['六屯村', '清凉寺村'] },
  // 2 个乡
  { id: 'tianzhuang', name: '田庄乡', short: '田庄', kind: '乡', villages: ['田庄村', '八方塔村'] },
  { id: 'liuwan', name: '渡口驿乡', short: '渡口驿', kind: '乡', villages: ['西渡口驿村', '东渡口驿村'] },
]

export const divisionLabel = (kind: DivisionKind) => ({
  街道: '街道办事处',
  开发区: '省级经济开发区',
  镇: '建制镇',
  乡: '建制乡',
})[kind]

export const townName = (id: string) => towns.find(t => t.id === id)?.name || id
export const townShort = (id: string) => towns.find(t => t.id === id)?.short || id
export const townOf = (village: string) => towns.find(t => t.villages.includes(village))
