import type { LngLatPoint } from './xiajin-boundaries'

/**
 * 真实村庄与村级公共服务点坐标，GCJ-02，核对日期 2026-11-30。
 * 名录：https://www.xzqh.org/show/china/2023/37/371427.html
 * 坐标：高德 JS API PlaceSearch，检索词「夏津县 + 村名」，保留实际村委会/村级服务站落点。
 * 珠西村坐标：https://www.poi86.com/poi/amap2/25753962.html
 * 这些是村庄级定位锚点，业务情节为模拟数据，并非真实资产位置或真实问题。
 */
export interface RealVillageAnchor { townId: string; village: string; lngLat: LngLatPoint; anchorName: string }
export const realVillageAnchors: RealVillageAnchor[] = [
  { townId: 'chengxi', village: '五里庄村', lngLat: [116.042061, 36.954817], anchorName: '银城街道办事处五里庄村退役军人服务站' },
  { townId: 'chengxi', village: '郭寨村', lngLat: [116.081715, 36.972172], anchorName: '郭寨村民委员会' },
  { townId: 'beichen', village: '艾庄村', lngLat: [116.046103, 37.027727], anchorName: '夏津县北城街道办事处艾庄村退役军人服务站' },
  { townId: 'beichen', village: '董仓村', lngLat: [116.029364, 37.01498], anchorName: '董仓村民委员会' },
  { townId: 'beichen', village: '宋仓村', lngLat: [116.036145, 37.014997], anchorName: '宋仓村' },
  { townId: 'chengdong', village: '白庙村', lngLat: [116.040627, 36.931468], anchorName: '白庙村民委员会' },
  { townId: 'chengdong', village: '丁坊村', lngLat: [116.039795, 36.944576], anchorName: '丁坊村民委员会' },
  { townId: 'qinghe', village: '张法寺村', lngLat: [116.178786, 36.988983], anchorName: '张法寺村民委员会' },
  { townId: 'qinghe', village: '宋桥村', lngLat: [116.181908, 36.961772], anchorName: '宋桥村民委员会' },
  { townId: 'qinghe', village: '陶桥村', lngLat: [116.17122, 36.954665], anchorName: '陶桥村民委员会' },
  { townId: 'sangyuan', village: '报效屯村', lngLat: [116.115447, 37.100831], anchorName: '报效屯村民委员会' },
  { townId: 'sangyuan', village: '苏留庄村', lngLat: [116.134351, 37.089949], anchorName: '苏留庄村民委员会' },
  { townId: 'xilin', village: '五安庄村', lngLat: [116.015071, 37.080028], anchorName: '五安庄村民委员会' },
  { townId: 'xilin', village: '忠信寨村', lngLat: [115.996697, 37.074526], anchorName: '忠信寨村民委员会' },
  { townId: 'qingyuan', village: '珠西村', lngLat: [115.822872, 37.026317], anchorName: '珠西村' },
  { townId: 'qingyuan', village: '五屯村', lngLat: [115.8666, 37.00691], anchorName: '五屯村民委员会' },
  { townId: 'baimahu', village: '白马湖村', lngLat: [115.827948, 36.953149], anchorName: '白马湖社区村民委员会' },
  { townId: 'baimahu', village: '韩桥村', lngLat: [115.833694, 36.960411], anchorName: '韩桥村民委员会' },
  { townId: 'donghe', village: '常安集村', lngLat: [116.189719, 37.120214], anchorName: '常安集村民委员会' },
  { townId: 'donghe', village: '大官屯村', lngLat: [116.213195, 37.009085], anchorName: '大官屯村民委员会' },
  { townId: 'baita', village: '许堤村', lngLat: [115.953572, 36.947572], anchorName: '许堤村民委员会' },
  { townId: 'baita', village: '赵官屯村', lngLat: [115.964331, 36.912715], anchorName: '赵官屯村村民委员会' },
  { townId: 'maixiang', village: '五龙堂村', lngLat: [116.150425, 36.916531], anchorName: '五龙堂村村委会' },
  { townId: 'maixiang', village: '王集村', lngLat: [116.126503, 36.928806], anchorName: '王集村民委员会' },
  { townId: 'xinqiao', village: '六屯村', lngLat: [115.878042, 36.985599], anchorName: '六屯村民委员会' },
  { townId: 'xinqiao', village: '清凉寺村', lngLat: [115.910927, 36.992696], anchorName: '清凉寺村民委员会' },
  { townId: 'tianzhuang', village: '田庄村', lngLat: [115.96562, 37.030491], anchorName: '田庄村民委员会' },
  { townId: 'tianzhuang', village: '八方塔村', lngLat: [115.969378, 37.046364], anchorName: '八方塔村民委员会' },
  { townId: 'liuwan', village: '西渡口驿村', lngLat: [115.850379, 37.045991], anchorName: '西渡口驿村民委员会' },
  { townId: 'liuwan', village: '东渡口驿村', lngLat: [115.852851, 37.045859], anchorName: '东渡口驿村民委员会' },
]
