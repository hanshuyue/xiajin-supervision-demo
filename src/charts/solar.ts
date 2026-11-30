/**
 * 夏津县（36.98°N, 116.01°E）天文太阳轨迹与连续 24 小时光照计算引擎（纯前端零依赖）。
 * - 根据连续时刻（0..1440 分钟）与实况日出/日落时间，实时输出归一化 3D 光源方向向量 `sunDir`、
 *   昼夜过渡权重 `dayFactor`、晨昏霞光权重 `twilight` 以及天空光晕屏幕落点；
 * - 坐标系严格匹配高德 3D 世界坐标：+X 东、+Y 北、+Z 竖直向上。
 */
import type { LightMood } from '@/mock/xiajin-map'

export type SolarPeriod = '深夜' | '凌晨' | '清晨' | '上午' | '正午' | '午后' | '傍晚' | '入夜'

export interface SolarState {
  /** 0..1440 分钟 */
  minutes: number
  /** HH:MM 格式化时刻 */
  timeText: string
  /** 中文时段名称 */
  period: SolarPeriod
  /** 对应的四态光影简码 */
  mood: LightMood
  /** 归一化 3D 光源方向向量（白天为太阳、夜间平滑切为清冷月光，+X东 +Y北 +Z上） */
  sunDir: [number, number, number]
  /** 太阳高度角（度，地平线以下为负） */
  elevationDeg: number
  /** 太阳方位角（度，0=北 90=东 180=南 270=西） */
  azimuthDeg: number
  /** 方位中文简述 */
  azimuthLabel: string
  /** 0 = 深夜，1 = 晴昼正午 */
  dayFactor: number
  /** 0..1 晨昏琥珀霞光强度 */
  twilight: number
  /** 天空太阳/月亮光晕的水平百分比位置（12..88） */
  skyX: number
  /** 天空太阳/月亮光晕的垂直百分比位置（6..34） */
  skyY: number
}

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v))
}

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1e-6), 0, 1)
  return t * t * (3 - 2 * t)
}

function normalize3(x: number, y: number, z: number): [number, number, number] {
  const len = Math.hypot(x, y, z) || 1
  return [x / len, y / len, z / len]
}

export function normalizeMinutes(minutes: number): number {
  const m = minutes % 1440
  return m < 0 ? m + 1440 : m
}

export function formatMinutes(minutes: number): string {
  const m = Math.floor(normalizeMinutes(minutes))
  const hh = String(Math.floor(m / 60)).padStart(2, '0')
  const mm = String(m % 60).padStart(2, '0')
  return `${hh}:${mm}`
}

export function getCurrentLocalMinutes(date = new Date()): number {
  return date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60
}

export function parseClockToMinutes(hhmm: string, fallback: number): number {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm.trim())
  if (!m) return fallback
  const h = Number(m[1])
  const min = Number(m[2])
  if (!Number.isFinite(h) || !Number.isFinite(min)) return fallback
  return clamp(h * 60 + min, 0, 1439)
}

function azimuthToLabel(deg: number): string {
  const d = ((deg % 360) + 360) % 360
  if (d < 22.5 || d >= 337.5) return '正北'
  if (d < 67.5) return '东北'
  if (d < 112.5) return '正东'
  if (d < 157.5) return '东南'
  if (d < 202.5) return '正南'
  if (d < 247.5) return '西南'
  if (d < 292.5) return '正西'
  return '西北'
}

export function computeSolarState(
  rawMinutes: number,
  sunriseMin = 372, // 默认 ~06:12
  sunsetMin = 1092, // 默认 ~18:12
): SolarState {
  const minutes = normalizeMinutes(rawMinutes)
  const sr = clamp(sunriseMin, 240, 510)
  const ss = clamp(sunsetMin, 930, 1230)
  const noon = (sr + ss) / 2
  const halfDay = Math.max(180, (ss - sr) / 2)

  // 将白天映射到 [0, PI]：sr -> 0（东升），noon -> PI/2（正南最高），ss -> PI（西落）
  const dayProgress = (minutes - sr) / (2 * halfDay)
  const isDaySpan = minutes >= sr - 55 && minutes <= ss + 55

  // 高度角：日出/日落 0°，正午约 58°（夏津 37°N 春秋平均高度角）
  let elevationDeg: number
  let azimuthDeg: number
  if (minutes >= sr && minutes <= ss) {
    const theta = clamp(dayProgress, 0, 1) * Math.PI
    elevationDeg = Math.sin(theta) * 58
    // 方位角从东偏北 78° 经正南 180° 至西偏北 282°
    azimuthDeg = 78 + clamp(dayProgress, 0, 1) * 204
  } else {
    // 夜间太阳在地平线以下（-2° ~ -36°）
    const nightDist = minutes < sr
      ? (sr - minutes) / Math.max(60, sr)
      : (minutes - ss) / Math.max(60, 1440 - ss)
    elevationDeg = -Math.sin(clamp(nightDist, 0, 1) * Math.PI * 0.85) * 34 - 2
    azimuthDeg = minutes < sr ? 68 - (1 - clamp(nightDist, 0, 1)) * 20 : 292 + clamp(nightDist, 0, 1) * 20
  }

  // 平滑昼夜系数：日出前 35 分钟开始泛白，日出后 55 分钟进入全昼；日落前 55 分钟渐暮，日落后 40 分钟入夜
  const riseFactor = smoothstep(sr - 35, sr + 55, minutes)
  const setFactor = 1 - smoothstep(ss - 55, ss + 40, minutes)
  const dayFactor = clamp(riseFactor * setFactor, 0, 1)

  // 晨昏黄金霞光强度（日出附近与日落附近形成钟形峰值）
  const dawnPeak = Math.exp(-Math.pow((minutes - (sr + 12)) / 52, 2))
  const duskPeak = Math.exp(-Math.pow((minutes - (ss - 14)) / 56, 2))
  const twilight = clamp(Math.max(dawnPeak, duskPeak), 0, 1)

  // 计算白天太阳 3D 方向向量（+X 东，+Y 北，+Z 上）
  // 高度角下限保持在 11° 以便晨昏产生修长而不破面的斜射光影
  const clampedElevRad = (Math.max(11, elevationDeg) * Math.PI) / 180
  const azRad = (azimuthDeg * Math.PI) / 180
  const cosE = Math.cos(clampedElevRad)
  const sunVec = normalize3(
    Math.sin(azRad) * cosE, // +X 东（sin(90°)=+1, sin(270°)=-1）
    Math.cos(azRad) * cosE, // +Y 北（cos(180°)=-1 南方来光）
    Math.sin(clampedElevRad),
  )

  // 夜间平滑过渡到高角度月光方向（随深夜时辰缓慢微移）
  const nightPhase = (minutes / 1440) * Math.PI * 2
  const moonVec = normalize3(
    -0.36 + Math.sin(nightPhase) * 0.24,
    -0.44 + Math.cos(nightPhase) * 0.12,
    0.78,
  )

  const blend = smoothstep(0.06, 0.34, dayFactor)
  const sunDir = normalize3(
    moonVec[0] * (1 - blend) + sunVec[0] * blend,
    moonVec[1] * (1 - blend) + sunVec[1] * blend,
    moonVec[2] * (1 - blend) + sunVec[2] * blend,
  )

  // 屏幕光晕位置：太阳自左东（或右东？上北下南左西右东 -> 东在右侧 86%，正午居中 50%，西在左侧 14%！）
  const skyX = isDaySpan
    ? clamp(86 - clamp(dayProgress, 0, 1) * 72, 12, 88)
    : 74 - ((minutes / 1440) * 48)
  const skyY = isDaySpan
    ? clamp(32 - Math.sin(clamp(dayProgress, 0, 1) * Math.PI) * 24, 6, 34)
    : 12

  let period: SolarPeriod = '正午'
  if (minutes < 240) period = '深夜'
  else if (minutes < sr - 15) period = '凌晨'
  else if (minutes < sr + 105) period = '清晨'
  else if (minutes < noon - 45) period = '上午'
  else if (minutes < noon + 90) period = '正午'
  else if (minutes < ss - 75) period = '午后'
  else if (minutes < ss + 35) period = '傍晚'
  else if (minutes < 1320) period = '入夜'
  else period = '深夜'

  let mood: LightMood = 'day'
  if (dayFactor < 0.24) mood = 'night'
  else if (dawnPeak > 0.42 && minutes < noon) mood = 'dawn'
  else if (duskPeak > 0.42 && minutes >= noon) mood = 'dusk'

  return {
    minutes,
    timeText: formatMinutes(minutes),
    period,
    mood,
    sunDir,
    elevationDeg: Number(elevationDeg.toFixed(1)),
    azimuthDeg: Number((((azimuthDeg % 360) + 360) % 360).toFixed(0)),
    azimuthLabel: azimuthToLabel(azimuthDeg),
    dayFactor: Number(dayFactor.toFixed(3)),
    twilight: Number(twilight.toFixed(3)),
    skyX: Number(skyX.toFixed(1)),
    skyY: Number(skyY.toFixed(1)),
  }
}

export const solarMoodMinutes: Record<LightMood, number> = {
  dawn: 390,   // 06:30 清晨（默认回退）
  day: 735,    // 12:15 晴昼
  dusk: 1065,  // 17:45 暮色
  night: 1290, // 21:30 暗夜
}

/** 结合夏津当日真实日出/日落时刻动态计算四时辰最佳光影时刻（确保冬夏点击「日落」均为黄金斜阳） */
export function computeMoodPresets(sunriseMin = 372, sunsetMin = 1092): Record<LightMood, number> {
  const sr = clamp(sunriseMin, 240, 510)
  const ss = clamp(sunsetMin, 930, 1230)
  return {
    dawn: Math.round(sr + 15),
    day: Math.round((sr + ss) / 2),
    dusk: Math.round(ss - 18),
    night: Math.min(1350, Math.round(ss + 150)),
  }
}
