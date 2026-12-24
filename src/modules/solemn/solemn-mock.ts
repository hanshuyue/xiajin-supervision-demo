/**
 * 夏津县纪委监委 · 执纪监督指挥中心（#/solemn 独立版）专属深度模拟测试数据仓
 * 完全独立于原版 #/cockpit，严格贴合夏津县 10 镇 2 乡 2 街道 1 经开区真实行政区划与纪检监察实务口径。
 */

export interface TownEcoProfile {
  /** 政治生态综合体检分（0-100） */
  ecoScore: number
  /** 联系纪检监察室 */
  supervisionRoom: string
  /** 村级“三资”线上公开率（%） */
  sanziOnlineRate: number
  /** 群众监督满意度（%） */
  massSatisfaction: number
  /** 本季廉政谈话/预警函次数 */
  talkWarnCount: number
  /** 巡察整改销号率（%） */
  rectifyRate: number
  /** 镇街纪（工）委书记 / 负责人（演示代称） */
  secretary: string
  /** 近期重点监督提示 */
  recentNote: string
}

/** 15 个属地单元深度政治生态档案（对应 src/mock/geo.ts 中的真实 id） */
export const townEcoProfiles: Record<string, TownEcoProfile> = {
  chengxi: {
    ecoScore: 86,
    supervisionRoom: '第一纪检监察室',
    sanziOnlineRate: 96,
    massSatisfaction: 94.2,
    talkWarnCount: 7,
    rectifyRate: 92,
    secretary: '王某某（银城街道纪工委）',
    recentNote: '城区老旧小区改造资金拨付需强化末端签收核验',
  },
  beichen: {
    ecoScore: 88,
    supervisionRoom: '第一纪检监察室',
    sanziOnlineRate: 95,
    massSatisfaction: 95.1,
    talkWarnCount: 5,
    rectifyRate: 94,
    secretary: '刘某某（北城街道纪工委）',
    recentNote: '艾庄村、董仓村拆迁安置补偿台账已纳入月度交叉抽查',
  },
  kaifaqu: {
    ecoScore: 91,
    supervisionRoom: '第二纪检监察室',
    sanziOnlineRate: 98,
    massSatisfaction: 96.4,
    talkWarnCount: 4,
    rectifyRate: 96,
    secretary: '赵某某（经开区纪检监察工委）',
    recentNote: '重点紧盯园区招商政策兑现与厂房代建招投标廉洁风险',
  },
  chengdong: {
    ecoScore: 84,
    supervisionRoom: '第二纪检监察室',
    sanziOnlineRate: 91,
    massSatisfaction: 92.8,
    talkWarnCount: 8,
    rectifyRate: 88,
    secretary: '孙某某（南城镇纪委）',
    recentNote: '白庙村集体林地发包合同超期未续签问题正限期整改',
  },
  qinghe: {
    ecoScore: 76,
    supervisionRoom: '第三纪检监察室',
    sanziOnlineRate: 84,
    massSatisfaction: 88.5,
    talkWarnCount: 14,
    rectifyRate: 81,
    secretary: '周某某（东李镇纪委）',
    recentNote: '张法寺村场地租赁差额与村级工程拆分招标列为县级挂牌督办',
  },
  sangyuan: {
    ecoScore: 87,
    supervisionRoom: '第三纪检监察室',
    sanziOnlineRate: 93,
    massSatisfaction: 93.6,
    talkWarnCount: 6,
    rectifyRate: 91,
    secretary: '吴某某（苏留庄镇纪委）',
    recentNote: '古桑产业园惠农补贴发放已实现一卡通直达比对',
  },
  xilin: {
    ecoScore: 83,
    supervisionRoom: '第四纪检监察室',
    sanziOnlineRate: 90,
    massSatisfaction: 91.7,
    talkWarnCount: 9,
    rectifyRate: 86,
    secretary: '郑某某（新盛店镇纪委）',
    recentNote: '五安庄村集体机井灌溉费收支台账正在开展专项审计',
  },
  qingyuan: {
    ecoScore: 79,
    supervisionRoom: '第四纪检监察室',
    sanziOnlineRate: 86,
    massSatisfaction: 89.3,
    talkWarnCount: 12,
    rectifyRate: 83,
    secretary: '冯某某（郑保屯镇纪委）',
    recentNote: '珠西村低保动态核查与优亲厚友线索已启动县乡联合初核',
  },
  baimahu: {
    ecoScore: 89,
    supervisionRoom: '第一纪检监察室',
    sanziOnlineRate: 94,
    massSatisfaction: 94.8,
    talkWarnCount: 5,
    rectifyRate: 93,
    secretary: '陈某某（白马湖镇纪委）',
    recentNote: '生态旅游基础设施管护资金使用规范，持续做好常态化抽检',
  },
  donghe: {
    ecoScore: 78,
    supervisionRoom: '第二纪检监察室',
    sanziOnlineRate: 85,
    massSatisfaction: 89.1,
    talkWarnCount: 11,
    rectifyRate: 84,
    secretary: '褚某某（雷集镇纪委）',
    recentNote: '常安集村农村“户户通”道路工程变更签证异常正在核实',
  },
  baita: {
    ecoScore: 85,
    supervisionRoom: '第三纪检监察室',
    sanziOnlineRate: 92,
    massSatisfaction: 93.0,
    talkWarnCount: 7,
    rectifyRate: 90,
    secretary: '卫某某（宋楼镇纪委）',
    recentNote: '许堤村粮食直补面积核验已与农业农村局数据完成碰撞',
  },
  maixiang: {
    ecoScore: 88,
    supervisionRoom: '第四纪检监察室',
    sanziOnlineRate: 94,
    massSatisfaction: 94.5,
    talkWarnCount: 5,
    rectifyRate: 92,
    secretary: '蒋某某（香赵庄镇纪委）',
    recentNote: '五龙堂村“小微权力”监督一点通投诉响应时效位居全县前列',
  },
  xinqiao: {
    ecoScore: 86,
    supervisionRoom: '第二纪检监察室',
    sanziOnlineRate: 92,
    massSatisfaction: 93.4,
    talkWarnCount: 6,
    rectifyRate: 89,
    secretary: '沈某某（双庙镇纪委）',
    recentNote: '六屯村高标准农田排灌设施验收台账正在复核',
  },
  tianzhuang: {
    ecoScore: 90,
    supervisionRoom: '第一纪检监察室',
    sanziOnlineRate: 95,
    massSatisfaction: 95.3,
    talkWarnCount: 4,
    rectifyRate: 95,
    secretary: '韩某某（田庄乡纪委）',
    recentNote: '持续巩固“清廉村居”示范创建成果，三资合同电子化率达标',
  },
  liuwan: {
    ecoScore: 81,
    supervisionRoom: '第三纪检监察室',
    sanziOnlineRate: 88,
    massSatisfaction: 90.6,
    talkWarnCount: 10,
    rectifyRate: 85,
    secretary: '杨某某（渡口驿乡纪委）',
    recentNote: '西渡口驿村涉农补助跨户归集预警已下发纪检监察建议书',
  },
}

/** 监督执纪「四种形态」年度处置统计（纪检核心专业指标） */
export interface FourFormItem {
  form: string
  short: string
  count: number
  pct: number
  delta: string
  color: string
  desc: string
  measures: string
}

export const fourFormsData: FourFormItem[] = [
  {
    form: '第一种形态',
    short: '红脸出汗',
    count: 186,
    pct: 68.4,
    delta: '+4.2%',
    color: '#1E6F5C',
    desc: '批评教育、谈话函询、责令检查、诫勉谈话',
    measures: '抓早抓小、防微杜渐，咬耳扯袖成为常态',
  },
  {
    form: '第二种形态',
    short: '轻处分调整',
    count: 58,
    pct: 21.3,
    delta: '-1.5%',
    color: '#B68936',
    desc: '党纪轻处分（警告、严重警告）、组织调整',
    measures: '对苗头性违纪及时亮剑，防止小错酿大祸',
  },
  {
    form: '第三种形态',
    short: '重处分降职',
    count: 19,
    pct: 7.0,
    delta: '-0.8%',
    color: '#C8601A',
    desc: '党纪重处分（撤销党内职务、留党察看等）、重大职务调整',
    measures: '严查群众身边腐败与不担当不作为典型',
  },
  {
    form: '第四种形态',
    short: '立案移送',
    count: 9,
    pct: 3.3,
    delta: '-1.9%',
    color: '#AE1922',
    desc: '严重违纪涉嫌违法立案审查调查、移送司法',
    measures: '保持零容忍高压态势，强化不敢腐震慑',
  },
]

/** 实时执纪指挥动态流（右侧抽屉 & 态势感知） */
export interface LiveDispatchItem {
  id: string
  time: string
  type: '督办' | '预警' | '销号' | '穿透' | '谈话'
  tone: 'red' | 'warn' | 'gold' | 'ok' | 'chrome'
  room: string
  town: string
  content: string
}

export const liveDispatches: LiveDispatchItem[] = [
  {
    id: 'LD-01',
    time: '08:52',
    type: '督办',
    tone: 'red',
    room: '第三纪检监察室',
    town: '东李镇',
    content: '向东李镇纪委签发《超期信访挂牌督办函》，限 3 个工作日内报送张法寺村租赁差额初核报告。',
  },
  {
    id: 'LD-02',
    time: '08:36',
    type: '穿透',
    tone: 'gold',
    room: '党风政风监督室',
    town: '郑保屯镇',
    content: '资金穿透模型命中珠西村 4 笔低保补贴流向同一亲属银行卡，已推送核查任务至县乡联动组。',
  },
  {
    id: 'LD-03',
    time: '08:15',
    type: '预警',
    tone: 'warn',
    room: '第二纪检监察室',
    town: '雷集镇',
    content: '常安集村道路硬化工程 3 家竞标单位存在关联人员交叉持股特征，已触发招投标红色拦截。',
  },
  {
    id: 'LD-04',
    time: '昨日 17:40',
    type: '销号',
    tone: 'ok',
    room: '县委巡察办',
    town: '北城街道',
    content: '第十五届县委第五轮巡察反馈的“艾庄村集体资产台账不全”问题通过复核验收，正式销号。',
  },
  {
    id: 'LD-05',
    time: '昨日 16:18',
    type: '谈话',
    tone: 'chrome',
    room: '第一纪检监察室',
    town: '银城街道',
    content: '对银城街道 2 名项目经办人员开展“第一种形态”提醒谈话，督促规范工程变更审批留痕。',
  },
  {
    id: 'LD-06',
    time: '昨日 15:05',
    type: '穿透',
    tone: 'gold',
    room: '第四纪检监察室',
    town: '渡口驿乡',
    content: '完成西渡口驿村 2025-2026 年度涉农补助一卡通银行流水比对，锁定异常代领 1.84 万元。',
  },
]

/** 信访举报渠道来源分布 */
export const petitionChannels = [
  { name: '12388 举报电话', count: 28, pct: 34, color: '#163C3D' },
  { name: '基层小微权力一点通', count: 22, pct: 27, color: '#B68936' },
  { name: '群众来信来访', count: 16, pct: 19, color: '#AE1922' },
  { name: '网络举报平台', count: 11, pct: 13, color: '#2563EB' },
  { name: '上级纪委转交办', count: 6, pct: 7, color: '#187552' },
]

/** 县乡信访交办办理时限结构 */
export const petitionSlaStats = [
  { label: '3 日内快办', count: 19, tone: 'ok' as const, desc: '一般民生诉求当日转办、快速答复' },
  { label: '7 日内办理', count: 24, tone: 'chrome' as const, desc: '按期推进初核、谈话与账目调取' },
  { label: '临期预警(≤3天)', count: 7, tone: 'warn' as const, desc: '系统自动向承办镇街发送黄色提醒' },
  { label: '超期挂牌督办', count: 5, tone: 'red' as const, desc: '发函催办并计入季度考核扣分项' },
]

/** 集中整治阶段性成效指标（群众身边不正之风与腐败问题集中整治） */
export const campaignAchievements = [
  { label: '挽回集体经济损失', value: '318.6', unit: '万元', sub: '规范三资合同 47 份', tone: 'gold' as const },
  { label: '追缴/返还惠民资金', value: '46.8', unit: '万元', sub: '惠及群众 1,240 户', tone: 'ok' as const },
  { label: '下发纪检监察建议书', value: '19', unit: '份', sub: '推动建章立制 14 项', tone: 'chrome' as const },
  { label: '通报曝光典型案例', value: '6', unit: '期', sub: '覆盖警示教育 2,860 人次', tone: 'red' as const },
]

/** 银行流水与资金穿透典型预警链路 */
export interface BankflowAlertItem {
  id: string
  code: string
  title: string
  town: string
  townId: string
  domain: string
  amountWan: string
  accountsCount: number
  pattern: string
  summary: string
  riskLevel: 'high' | 'mid'
  steps: string[]
}

export const bankflowAlerts: BankflowAlertItem[] = [
  {
    id: 'BF-2026-01',
    code: 'LS-2026-041',
    title: '张法寺村集体场地租赁租金差额回流亲属账户',
    town: '东李镇',
    townId: 'qinghe',
    domain: '三资管理',
    amountWan: '18.40',
    accountsCount: 4,
    pattern: '差额截留 · 亲属账户回流',
    summary: '村集体冷库场地实际承租年租金 9.2 万元，入账仅 6.8 万元，2.4 万元差额经承租方配偶微信转入村会计亲属卡。',
    riskLevel: 'high',
    steps: ['承租方对公户 → 个人卡', '拆分 3 笔避开大额阈值', '72 小时内转入村干部亲属户'],
  },
  {
    id: 'BF-2026-02',
    code: 'LS-2026-038',
    title: '常安集村农村道路硬化工程中标方与陪标方资金往来',
    town: '雷集镇',
    townId: 'donghe',
    domain: '工程招投标',
    amountWan: '62.50',
    accountsCount: 6,
    pattern: '围标串标 · 保证金同源代缴',
    summary: '3 家参投公司投标保证金均由同一劳务公司账户于开标前 2 日分批转出，工程结算后回流管理费 8.6 万元。',
    riskLevel: 'high',
    steps: ['同一资金池垫付保证金', '中标后按 13.7% 回流劳务户', '关联方提现去向异常'],
  },
  {
    id: 'BF-2026-03',
    code: 'LS-2026-033',
    title: '珠西村低保及困难补助“一卡通”集中异常代领',
    town: '郑保屯镇',
    townId: 'qingyuan',
    domain: '惠民资金',
    amountWan: '4.92',
    accountsCount: 5,
    pattern: '一卡多领 · 夜间同终端取现',
    summary: '4 户低保户补贴发放后 24 小时内在同一乡镇 ATM 机被连续取现，取现人关联信息指向村报账员近亲属。',
    riskLevel: 'high',
    steps: ['财政惠民直补入账', '同日同网点连续取现', '疑似截留代管存折'],
  },
  {
    id: 'BF-2026-04',
    code: 'LS-2026-029',
    title: '西渡口驿村公务接待拆分报销与虚列办公耗材',
    town: '渡口驿乡',
    townId: 'liuwan',
    domain: '公务支出',
    amountWan: '3.15',
    accountsCount: 3,
    pattern: '化整为零 · 同一商贸行连号发票',
    summary: '两个月内在同一百货商行开具 9 张 3,500 元以下连号办公用品发票，经查实际系冲抵违规接待支出。',
    riskLevel: 'mid',
    steps: ['连号定额发票集中入账', '供货商无对应进销存记录', '资金回流经办人个人账户'],
  },
]

/** 审查调查案卷深度画像（为 store 案卷补充五阶段程序与证据链齐备率） */
export interface CaseEnrichInfo {
  stageIndex: number // 0初核 1立案 2审查调查 3案件审理 4处分执行
  evidencePct: number
  handler: string
  daysElapsed: number
  deadline: string
  keyEvidence: string
  reviewOpinion: string
}

export const caseStageNames = ['初步核实', '立案审批', '审查调查', '案件审理', '处分执行']

export const caseEnrichFallback: CaseEnrichInfo[] = [
  {
    stageIndex: 3,
    evidencePct: 94,
    handler: '第三纪检监察室 · 案件审理室联审',
    daysElapsed: 38,
    deadline: '2026-12-30',
    keyEvidence: '租赁协议原件、银行流水穿透图谱、3 份谈话笔录已闭环印证',
    reviewOpinion: '事实清楚、证据确凿、定性准确，拟提请县纪委常委会审议。',
  },
  {
    stageIndex: 2,
    evidencePct: 82,
    handler: '第四纪检监察室',
    daysElapsed: 24,
    deadline: '2027-01-12',
    keyEvidence: '低保审核签字表、银行取现监控记录已调取，尚待补充村两委会议纪要',
    reviewOpinion: '建议进一步核清涉案补贴退赔路径及乡镇民政审核把关责任。',
  },
  {
    stageIndex: 1,
    evidencePct: 68,
    handler: '第二纪检监察室',
    daysElapsed: 14,
    deadline: '2027-01-25',
    keyEvidence: '招投标电子标书雷同度比对报告、保证金银行回单已完成固定',
    reviewOpinion: '已履行立案审批手续，正同步向财政、住建部门调取验收档案。',
  },
]

/** 十五届夏津县委巡察轮次进度台账 */
export interface InspectionRound {
  round: string
  focus: string
  unitsCount: number
  issuesFound: number
  rectified: number
  cluesTransferred: number
  status: '已全部销号' | '整改验收中' | '集中整改期'
}

export const inspectionRounds: InspectionRound[] = [
  {
    round: '十五届县委第六轮',
    focus: '涉农资金与村级“三资”专项巡察',
    unitsCount: 12,
    issuesFound: 68,
    rectified: 52,
    cluesTransferred: 11,
    status: '集中整改期',
  },
  {
    round: '十五届县委第五轮',
    focus: '镇街党（工）委与重点村居延伸巡察',
    unitsCount: 15,
    issuesFound: 94,
    rectified: 86,
    cluesTransferred: 14,
    status: '整改验收中',
  },
  {
    round: '十五届县委第四轮',
    focus: '教育医疗与民政社保民生领域巡察',
    unitsCount: 10,
    issuesFound: 73,
    rectified: 73,
    cluesTransferred: 8,
    status: '已全部销号',
  },
]

/** 「清风鄃城 · 以案促改」典型警示与制度补丁 */
export interface ReformCaseItem {
  id: string
  code: string
  title: string
  domain: string
  town: string
  measure: string
  institutionFix: string
}

export const reformCases: ReformCaseItem[] = [
  {
    id: 'RC-01',
    code: '夏纪通〔2026〕11号',
    title: '东李镇某村集体资产发包“暗箱操作”及租金截留以案促改案例',
    domain: '三资管理',
    town: '东李镇',
    measure: '党内严重警告 · 追缴违纪所得 2.4 万元',
    institutionFix: '全县推行农村集体资产资源 100% 进产权交易中心阳光竞价制度',
  },
  {
    id: 'RC-02',
    code: '夏纪通〔2026〕09号',
    title: '郑保屯镇基层惠民补贴审核把关不严、优亲厚友典型问题通报',
    domain: '惠民资金',
    town: '郑保屯镇',
    measure: '政务记过 · 责令退赔违规领取补贴',
    institutionFix: '建立民政低保与村干部近亲属信息月度大数据自动比对机制',
  },
  {
    id: 'RC-03',
    code: '夏纪通〔2026〕07号',
    title: '农村小型基础设施工程化整为零规避招投标专项治理通报',
    domain: '工程招投标',
    town: '雷集镇',
    measure: '诫勉谈话 3 人 · 批评教育 5 人',
    institutionFix: '出台《夏津县村级小微工程全流程阳光公示与变更签证管理办法》',
  },
]
