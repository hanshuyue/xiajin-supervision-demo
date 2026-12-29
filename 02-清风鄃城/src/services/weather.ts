/**
 * 夏津县气象预报服务（严格零费用实现）。
 * - 优先请求免 API Key 公益气象接口 Open-Meteo 获取夏津县及任意 15 个属地镇街/经开区的
 *   实时天气、日出日落、未来 24 小时逐时预报与未来 7 天预报（30 分钟本地缓存）；
 * - 若处于政务内网或离线环境超时/阻断，自动平滑降级为基于鲁西北（夏津 37°N）季节气候特征的
 *   本地确定性 7 天+24 小时气象推演，永不报错、永不白屏。
 */
import { towns } from '@/mock/geo'
import { XIAJIN_HQ_LNGLAT, townLayoutLngLat } from '@/mock/xiajin-map'
import { parseClockToMinutes } from '@/charts/solar'

export type WeatherKind = 'clear' | 'partly-cloudy' | 'cloudy' | 'fog' | 'rain' | 'heavy-rain' | 'snow'
export type WeatherSimMode = 'auto' | WeatherKind

export interface WeatherCurrent {
  temp: number
  feelsLike: number
  humidity: number
  windSpeed: number
  windScale: string
  visibilityKm: number
  pressureHpa: number
  kind: WeatherKind
  label: string
  sunrise: string
  sunset: string
  sunriseMin: number
  sunsetMin: number
  advice: string
}

export interface WeatherHourlyItem {
  time: string
  temp: number
  kind: WeatherKind
  label: string
  pop: number
}

export interface WeatherDailyItem {
  date: string
  weekday: string
  kind: WeatherKind
  label: string
  tempMin: number
  tempMax: number
  pop: number
  windMax: number
}

export interface XiajinWeatherForecast {
  locationId: string
  locationName: string
  source: 'live' | 'fallback'
  updatedAt: string
  current: WeatherCurrent
  hourly: WeatherHourlyItem[]
  daily: WeatherDailyItem[]
}

export const weatherSimOptions: { key: WeatherSimMode; label: string }[] = [
  { key: 'auto', label: '实况' },
  { key: 'clear', label: '晴朗' },
  { key: 'cloudy', label: '多云' },
  { key: 'rain', label: '小雨' },
  { key: 'heavy-rain', label: '暴雨' },
  { key: 'fog', label: '大雾' },
  { key: 'snow', label: '飞雪' },
]

export const weatherKindLabel: Record<WeatherKind, string> = {
  clear: '晴朗',
  'partly-cloudy': '多云间晴',
  cloudy: '阴天多云',
  fog: '轻雾',
  rain: '小到中雨',
  'heavy-rain': '强降水',
  snow: '降雪',
}

/** 天气对三维楼宇光照的漫反射衰减与大气雾效参数 */
export function weatherVisualParams(kind: WeatherKind): { dim: number; fog: number } {
  switch (kind) {
    case 'clear': return { dim: 0.0, fog: 0.0 }
    case 'partly-cloudy': return { dim: 0.14, fog: 0.05 }
    case 'cloudy': return { dim: 0.30, fog: 0.14 }
    case 'fog': return { dim: 0.36, fog: 0.58 }
    case 'rain': return { dim: 0.42, fog: 0.28 }
    case 'heavy-rain': return { dim: 0.56, fog: 0.44 }
    case 'snow': return { dim: 0.26, fog: 0.32 }
  }
}

export function wmoToWeather(code: number): { kind: WeatherKind; label: string } {
  if (code === 0) return { kind: 'clear', label: '晴朗' }
  if (code === 1) return { kind: 'partly-cloudy', label: '晴间多云' }
  if (code === 2) return { kind: 'partly-cloudy', label: '多云' }
  if (code === 3) return { kind: 'cloudy', label: '阴' }
  if (code === 45 || code === 48) return { kind: 'fog', label: code === 48 ? '冻雾' : '大雾' }
  if ((code >= 51 && code <= 63) || code === 80 || code === 81) return { kind: 'rain', label: code <= 55 ? '毛毛雨' : '小到中雨' }
  if (code === 65 || code === 67 || code === 82 || code >= 95) return { kind: 'heavy-rain', label: code >= 95 ? '雷阵雨' : '大雨' }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { kind: 'snow', label: code >= 75 ? '中到大雪' : '小雪' }
  return { kind: 'partly-cloudy', label: '多云' }
}

function windDirCn(deg: number): string {
  const dirs = ['北风', '东北风', '东风', '东南风', '南风', '西南风', '西风', '西北风']
  return dirs[Math.round((((deg % 360) + 360) % 360) / 45) % 8] || '东南风'
}

function windBeaufort(kmh: number): number {
  if (kmh < 1) return 0
  if (kmh < 6) return 1
  if (kmh < 12) return 2
  if (kmh < 20) return 3
  if (kmh < 29) return 4
  if (kmh < 39) return 5
  if (kmh < 50) return 6
  if (kmh < 62) return 7
  return 8
}

export function supervisionWeatherAdvice(kind: WeatherKind, temp: number, windKmh: number): string {
  if (kind === 'heavy-rain') return '强降水时段路面易积水，建议优先依托大数据监督平台线上核查，外勤督查注意防汛避险。'
  if (kind === 'rain') return '降水天气路面湿滑，乡镇实地核查与暗访请携带雨具并注意行车安全。'
  if (kind === 'snow') return '降雪低温易结冰，建议调整偏远村社外勤路线，优先线上函询与台账比对。'
  if (kind === 'fog') return '能见度偏低，跨镇街联合督查出行请减速慢行，优先安排城区就近核查。'
  if (windKmh >= 30) return '阵风较大，室外工程项目实地勘察请注意防风安全。'
  if (temp <= 2) return '气温较低，早晚下沉一线暗访核查请注意防寒保暖。'
  if (temp >= 34) return '高温时段建议避开正午户外踏勘，合理错峰安排下乡督查。'
  return '气象条件总体平稳、能见度佳，适宜开展乡镇一线明察暗访与“三资”实地核查。'
}

function resolveLocation(locationId: string): { id: string; name: string; lng: number; lat: number } {
  if (!locationId || locationId === 'county') {
    return { id: 'county', name: '夏津县（全县）', lng: XIAJIN_HQ_LNGLAT[0], lat: XIAJIN_HQ_LNGLAT[1] }
  }
  const t = towns.find(x => x.id === locationId)
  const pt = townLayoutLngLat[locationId] || XIAJIN_HQ_LNGLAT
  return {
    id: t?.id || 'county',
    name: t ? `夏津 · ${t.name}` : '夏津县（全县）',
    lng: pt[0],
    lat: pt[1],
  }
}

function weekdayLabel(dateStr: string, idx: number): string {
  if (idx === 0) return '今天'
  if (idx === 1) return '明天'
  const d = new Date(`${dateStr}T12:00:00`)
  const names = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  return names[d.getDay()] || ''
}

function formatDateMD(d: Date): string {
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function formatDateISO(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function formatHHMM(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

// 鲁西北夏津县（37°N）月平均气温（°C）及日出/日落经验时刻
const MONTHLY_TEMP: [number, number][] = [
  [-5, 4], [-2, 8], [4, 15], [10, 22], [16, 28], [21, 32],
  [23, 33], [22, 31], [17, 27], [10, 21], [3, 13], [-3, 6],
]
const MONTHLY_SUN: [string, string][] = [
  ['07:28', '17:16'], ['07:03', '17:51'], ['06:22', '18:22'], ['05:35', '18:52'],
  ['05:00', '19:21'], ['04:49', '19:41'], ['05:03', '19:36'], ['05:29', '19:04'],
  ['05:56', '18:19'], ['06:24', '17:33'], ['06:57', '17:02'], ['07:24', '16:59'],
]

function hashStr(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** 政务内网/离线环境下的高可信鲁西北夏津县 7 天+24 小时气候推演 */
export function buildFallbackForecast(locationId = 'county', now = new Date()): XiajinWeatherForecast {
  const loc = resolveLocation(locationId)
  const monthIdx = now.getMonth()
  const [baseMin, baseMax] = MONTHLY_TEMP[monthIdx] || [4, 15]
  const [sunrise, sunset] = MONTHLY_SUN[monthIdx] || ['06:30', '17:30']
  const seed = hashStr(`${loc.id}-${now.getFullYear()}-${monthIdx}-${now.getDate()}`)
  const townDelta = ((seed % 5) - 2) * 0.4

  const pattern: WeatherKind[] = monthIdx === 11 || monthIdx <= 1
    ? ['clear', 'partly-cloudy', 'cloudy', 'snow', 'clear', 'partly-cloudy', 'fog']
    : monthIdx >= 5 && monthIdx <= 7
      ? ['partly-cloudy', 'clear', 'rain', 'heavy-rain', 'cloudy', 'clear', 'partly-cloudy']
      : ['clear', 'partly-cloudy', 'cloudy', 'rain', 'clear', 'partly-cloudy', 'clear']

  const curHour = now.getHours()
  const curKind = pattern[seed % 3] || 'clear'
  const diurnal = Math.sin(((curHour - 5) / 24) * Math.PI * 2)
  const curTemp = Math.round((baseMin + baseMax) / 2 + diurnal * ((baseMax - baseMin) / 2) + townDelta)
  const windKmh = 9 + (seed % 14)
  const windDir = windDirCn((seed * 37) % 360)
  const humidity = curKind === 'rain' ? 76 : curKind === 'fog' ? 84 : 46 + (seed % 18)

  const hourly: WeatherHourlyItem[] = []
  for (let i = 0; i < 12; i++) {
    const dt = new Date(now.getTime() + i * 2 * 3600 * 1000)
    const h = dt.getHours()
    const dWave = Math.sin(((h - 5) / 24) * Math.PI * 2)
    const t = Math.round((baseMin + baseMax) / 2 + dWave * ((baseMax - baseMin) / 2) + townDelta)
    const k = i >= 6 && i <= 8 && pattern[(seed + 1) % pattern.length] === 'rain' ? 'rain' : curKind
    hourly.push({
      time: i === 0 ? '现在' : `${String(h).padStart(2, '0')}:00`,
      temp: t,
      kind: k,
      label: weatherKindLabel[k],
      pop: k === 'rain' ? 55 : k === 'cloudy' ? 20 : 5,
    })
  }

  const daily: WeatherDailyItem[] = []
  for (let i = 0; i < 7; i++) {
    const dt = new Date(now.getTime() + i * 86400 * 1000)
    const k = pattern[(seed + i) % pattern.length]!
    const shift = (((seed + i * 7) % 5) - 2)
    const tMin = Math.round(baseMin + shift + townDelta)
    const tMax = Math.round(baseMax + shift + townDelta + (k === 'clear' ? 1 : -1))
    daily.push({
      date: formatDateMD(dt),
      weekday: weekdayLabel(formatDateISO(dt), i),
      kind: k,
      label: weatherKindLabel[k],
      tempMin: tMin,
      tempMax: Math.max(tMin + 4, tMax),
      pop: k === 'heavy-rain' ? 85 : k === 'rain' ? 60 : k === 'snow' ? 50 : k === 'cloudy' ? 20 : 5,
      windMax: 12 + ((seed + i * 5) % 18),
    })
  }

  return {
    locationId: loc.id,
    locationName: loc.name,
    source: 'fallback',
    updatedAt: formatHHMM(now),
    current: {
      temp: curTemp,
      feelsLike: curTemp - (windKmh > 18 ? 2 : 0),
      humidity,
      windSpeed: windKmh,
      windScale: `${windDir} ${windBeaufort(windKmh)}级`,
      visibilityKm: curKind === 'fog' ? 2.4 : curKind === 'rain' ? 7.5 : 16.0,
      pressureHpa: 1018 + ((seed % 11) - 5),
      kind: curKind,
      label: weatherKindLabel[curKind],
      sunrise,
      sunset,
      sunriseMin: parseClockToMinutes(sunrise, 390),
      sunsetMin: parseClockToMinutes(sunset, 1050),
      advice: supervisionWeatherAdvice(curKind, curTemp, windKmh),
    },
    hourly,
    daily,
  }
}

const CACHE_TTL_MS = 30 * 60 * 1000
const memCache = new Map<string, { ts: number; data: XiajinWeatherForecast }>()

function readStorageCache(key: string): XiajinWeatherForecast | null {
  try {
    const raw = localStorage.getItem(`xj_weather_${key}`)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { ts: number; data: XiajinWeatherForecast }
    if (Date.now() - parsed.ts < CACHE_TTL_MS && parsed.data?.daily?.length) return parsed.data
  } catch { /* ignore */ }
  return null
}

function writeStorageCache(key: string, data: XiajinWeatherForecast) {
  try {
    localStorage.setItem(`xj_weather_${key}`, JSON.stringify({ ts: Date.now(), data }))
  } catch { /* ignore */ }
}

export async function fetchXiajinWeather(locationId = 'county', forceRefresh = false): Promise<XiajinWeatherForecast> {
  const loc = resolveLocation(locationId)
  if (!forceRefresh) {
    const hit = memCache.get(loc.id)
    if (hit && Date.now() - hit.ts < CACHE_TTL_MS) return hit.data
    const stored = readStorageCache(loc.id)
    if (stored) {
      memCache.set(loc.id, { ts: Date.now(), data: stored })
      return stored
    }
  }

  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat.toFixed(4)}&longitude=${loc.lng.toFixed(4)}` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m,surface_pressure` +
    `&hourly=temperature_2m,weather_code,precipitation_probability,visibility` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max,wind_speed_10m_max` +
    `&timezone=Asia%2FShanghai&forecast_days=7`

  const ctrl = new AbortController()
  const timer = typeof window !== 'undefined' ? window.setTimeout(() => ctrl.abort(), 4500) : null
  try {
    const res = await fetch(url, { signal: ctrl.signal })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const json = await res.json()
    const cur = json.current
    const dailyRaw = json.daily
    const hourlyRaw = json.hourly
    if (!cur || !dailyRaw?.time?.length) throw new Error('Malformed Open-Meteo response')

    const wCur = wmoToWeather(Number(cur.weather_code ?? 0))
    const srIso = String(dailyRaw.sunrise?.[0] || '')
    const ssIso = String(dailyRaw.sunset?.[0] || '')
    const sunrise = srIso.includes('T') ? srIso.slice(11, 16) : '06:30'
    const sunset = ssIso.includes('T') ? ssIso.slice(11, 16) : '17:30'
    const windKmh = Math.round(Number(cur.wind_speed_10m ?? 10))
    const windDir = windDirCn(Number(cur.wind_direction_10m ?? 135))
    const curTemp = Math.round(Number(cur.temperature_2m ?? 14))

    // 找到当前最接近的小时索引，构造未来 24 小时逐 2 小时预报（12 节点）
    const nowTimeStr = String(cur.time || '').slice(0, 13)
    const hTimes: string[] = hourlyRaw?.time || []
    let startIdx = hTimes.findIndex(t => t.slice(0, 13) >= nowTimeStr)
    if (startIdx < 0) startIdx = 0

    const visMeters = Number(hourlyRaw?.visibility?.[startIdx] ?? 15000)
    const visibilityKm = Number(Math.max(0.5, Math.min(30, visMeters / 1000)).toFixed(1))

    const hourly: WeatherHourlyItem[] = []
    for (let step = 0; step < 12; step++) {
      const idx = startIdx + step * 2
      if (idx >= hTimes.length) break
      const w = wmoToWeather(Number(hourlyRaw.weather_code?.[idx] ?? cur.weather_code ?? 0))
      hourly.push({
        time: step === 0 ? '现在' : hTimes[idx]!.slice(11, 16),
        temp: Math.round(Number(hourlyRaw.temperature_2m?.[idx] ?? curTemp)),
        kind: w.kind,
        label: w.label,
        pop: Math.round(Number(hourlyRaw.precipitation_probability?.[idx] ?? 0)),
      })
    }

    const daily: WeatherDailyItem[] = (dailyRaw.time as string[]).slice(0, 7).map((dateStr, i) => {
      const w = wmoToWeather(Number(dailyRaw.weather_code?.[i] ?? 0))
      return {
        date: dateStr.slice(5),
        weekday: weekdayLabel(dateStr, i),
        kind: w.kind,
        label: w.label,
        tempMin: Math.round(Number(dailyRaw.temperature_2m_min?.[i] ?? curTemp - 4)),
        tempMax: Math.round(Number(dailyRaw.temperature_2m_max?.[i] ?? curTemp + 4)),
        pop: Math.round(Number(dailyRaw.precipitation_probability_max?.[i] ?? 0)),
        windMax: Math.round(Number(dailyRaw.wind_speed_10m_max?.[i] ?? 14)),
      }
    })

    const forecast: XiajinWeatherForecast = {
      locationId: loc.id,
      locationName: loc.name,
      source: 'live',
      updatedAt: formatHHMM(new Date()),
      current: {
        temp: curTemp,
        feelsLike: Math.round(Number(cur.apparent_temperature ?? curTemp)),
        humidity: Math.round(Number(cur.relative_humidity_2m ?? 50)),
        windSpeed: windKmh,
        windScale: `${windDir} ${windBeaufort(windKmh)}级`,
        visibilityKm,
        pressureHpa: Math.round(Number(cur.surface_pressure ?? 1015)),
        kind: wCur.kind,
        label: wCur.label,
        sunrise,
        sunset,
        sunriseMin: parseClockToMinutes(sunrise, 390),
        sunsetMin: parseClockToMinutes(sunset, 1050),
        advice: supervisionWeatherAdvice(wCur.kind, curTemp, windKmh),
      },
      hourly,
      daily,
    }
    memCache.set(loc.id, { ts: Date.now(), data: forecast })
    writeStorageCache(loc.id, forecast)
    return forecast
  } catch {
    const fb = buildFallbackForecast(loc.id)
    memCache.set(loc.id, { ts: Date.now(), data: fb })
    return fb
  } finally {
    if (timer !== null) clearTimeout(timer)
  }
}
