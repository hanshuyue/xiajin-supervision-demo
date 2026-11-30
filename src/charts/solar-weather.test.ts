import { describe, it, expect } from 'vitest'
import { computeSolarState, formatMinutes } from './solar'
import { buildFallbackForecast, wmoToWeather, weatherVisualParams } from '@/services/weather'

describe('夏津县天文光照与气象预报系统', () => {
  it('太阳方向随时间由东经南向西连续旋转，晨昏昼夜系数平滑变化', () => {
    const dawn = computeSolarState(390)  // 06:30
    const noon = computeSolarState(735)  // 12:15
    const dusk = computeSolarState(1065) // 17:45
    const night = computeSolarState(60)  // 01:00

    expect(formatMinutes(390)).toBe('06:30')
    // 太阳向量归一化
    for (const s of [dawn, noon, dusk, night]) {
      const len = Math.hypot(...s.sunDir)
      expect(len).toBeCloseTo(1, 3)
      expect(s.sunDir[2]).toBeGreaterThan(0)
    }
    // 清晨太阳偏东（+X），正午偏南（-Y 且高度角最高），傍晚偏西（-X）
    expect(dawn.sunDir[0]).toBeGreaterThan(0.5)
    expect(noon.sunDir[1]).toBeLessThan(-0.4)
    expect(noon.elevationDeg).toBeGreaterThan(dawn.elevationDeg)
    expect(dusk.sunDir[0]).toBeLessThan(-0.5)

    // 昼夜系数与霞光强度合理
    expect(noon.dayFactor).toBeGreaterThan(0.95)
    expect(night.dayFactor).toBeLessThan(0.05)
    expect(dawn.twilight).toBeGreaterThan(0.5)
    expect(dusk.twilight).toBeGreaterThan(0.5)
  })

  it('本地离线气象推演提供完整 7 天与 24 小时夏津及镇街预报', () => {
    const county = buildFallbackForecast('county', new Date('2026-11-28T11:30:00'))
    expect(county.locationName).toContain('夏津')
    expect(county.hourly).toHaveLength(12)
    expect(county.daily).toHaveLength(7)
    expect(county.current.sunriseMin).toBeLessThan(county.current.sunsetMin)
    expect(county.current.advice.length).toBeGreaterThan(8)

    const edz = buildFallbackForecast('kaifaqu', new Date('2026-11-28T11:30:00'))
    expect(edz.locationName).toContain('夏津经济开发区')

    expect(wmoToWeather(0).kind).toBe('clear')
    expect(wmoToWeather(61).kind).toBe('rain')
    expect(wmoToWeather(95).kind).toBe('heavy-rain')
    expect(wmoToWeather(73).kind).toBe('snow')
    expect(wmoToWeather(45).kind).toBe('fog')
    expect(weatherVisualParams('fog').fog).toBeGreaterThan(0.4)
  })
})
