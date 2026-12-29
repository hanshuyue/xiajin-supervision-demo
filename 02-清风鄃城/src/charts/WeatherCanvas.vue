<script setup lang="ts">
import { onBeforeUnmount, onMounted, onActivated, onDeactivated, ref, watch } from 'vue'
import type { WeatherKind } from '@/services/weather'

/**
 * 实时天气粒子画布（纯 HTML5 Canvas 2D，零外部依赖、零费用）。
 * - 专注渲染多云流云影带、大雾分层流雾、小雨/暴雨斜向雨丝与水花涟漪、以及飞雪飘落；
 * - 不叠加太阳/昼夜/晨昏光照染色，保持地图底图原色清透，切出标签页自动休眠节电。
 */
const props = withDefaults(defineProps<{
  weather: WeatherKind
  enabled?: boolean
  isDarkBase?: boolean
}>(), {
  enabled: true,
  isDarkBase: false,
})

const canvasEl = ref<HTMLCanvasElement | null>(null)
let active = true
function stopAnimation() { if (rafId) window.cancelAnimationFrame(rafId); rafId = 0 }
function syncAnimation() {
  stopAnimation()
  if (active && !document.hidden && props.enabled && props.weather !== 'clear') {
    lastTs = 0
    lastDrawTs = 0
    rafId = window.requestAnimationFrame(renderFrame)
  } else if (props.weather === 'clear') {
    const el = canvasEl.value
    el?.getContext('2d')?.clearRect(0, 0, el.width, el.height)
  }
}

interface Particle {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  len: number
  phase: number
}

interface Splash {
  x: number
  y: number
  r: number
  maxR: number
  alpha: number
}

interface CloudWisp {
  x: number
  y: number
  rx: number
  ry: number
  speed: number
  alpha: number
}

let rafId = 0
let ro: ResizeObserver | null = null
let w = 0
let h = 0
let dpr = 1
let lastTs = 0
let lastDrawTs = 0
let flashAlpha = 0
let nextFlashIn = 4.5

const rainPool: Particle[] = []
const snowPool: Particle[] = []
const splashes: Splash[] = []
const clouds: CloudWisp[] = []

function seedPools() {
  rainPool.length = 0
  for (let i = 0; i < 190; i++) {
    const z = 0.45 + Math.random() * 0.95
    rainPool.push({
      x: Math.random(),
      y: Math.random(),
      z,
      vx: -0.11 * z,
      vy: (0.72 + Math.random() * 0.42) * z,
      len: 12 + z * 16,
      phase: Math.random() * Math.PI * 2,
    })
  }
  snowPool.length = 0
  for (let i = 0; i < 120; i++) {
    const z = 0.4 + Math.random() * 1.0
    snowPool.push({
      x: Math.random(),
      y: Math.random(),
      z,
      vx: (Math.random() - 0.5) * 0.03,
      vy: (0.055 + Math.random() * 0.065) * z,
      len: 1.4 + z * 2.4,
      phase: Math.random() * Math.PI * 2,
    })
  }
  clouds.length = 0
  for (let i = 0; i < 8; i++) {
    clouds.push({
      x: Math.random(),
      y: 0.08 + Math.random() * 0.72,
      rx: 0.14 + Math.random() * 0.16,
      ry: 0.055 + Math.random() * 0.065,
      speed: 0.004 + Math.random() * 0.006,
      alpha: 0.045 + Math.random() * 0.045,
    })
  }
}

function resizeCanvas() {
  const el = canvasEl.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  w = Math.max(1, Math.floor(rect.width))
  h = Math.max(1, Math.floor(rect.height))
  // 柔和云雾/雨雪使用 1x DPR 即可保持顺滑，降 75% 全屏 Canvas 填充开销
  dpr = 1
  el.width = w
  el.height = h
}

function renderFrame(ts: number) {
  if (!active || document.hidden || !props.enabled || props.weather === 'clear') { rafId = 0; return }
  rafId = window.requestAnimationFrame(renderFrame)
  const minInterval = (props.weather === 'rain' || props.weather === 'heavy-rain' || props.weather === 'snow') ? 33 : 66
  if (lastDrawTs && ts - lastDrawTs < minInterval) return
  lastDrawTs = ts
  const el = canvasEl.value
  if (!el || w < 2 || h < 2) return
  const ctx = el.getContext('2d')
  if (!ctx) return

  const dt = lastTs ? Math.min(0.08, (ts - lastTs) / 1000) : 0.033
  lastTs = ts
  const sec = ts / 1000

  ctx.save()
  ctx.scale(dpr, dpr)
  ctx.clearRect(0, 0, w, h)

  const weather = props.weather
  const darkScene = !!props.isDarkBase

  // 1. 多云 / 阴天缓慢移动的体积云影带
  if (weather === 'partly-cloudy' || weather === 'cloudy' || weather === 'rain' || weather === 'heavy-rain') {
    const mult = weather === 'partly-cloudy' ? 0.72 : weather === 'cloudy' ? 1.25 : 1.5
    for (const c of clouds) {
      c.x = (c.x + c.speed * dt) % 1.35
      const cx = (c.x - 0.18) * w
      const cy = c.y * h
      const rx = c.rx * w
      const ry = c.ry * h
      const cg = ctx.createRadialGradient(cx, cy, 4, cx, cy, rx)
      const col = darkScene ? '22,36,58' : '90,104,124'
      const a = Math.min(0.18, c.alpha * mult)
      cg.addColorStop(0, `rgba(${col},${a.toFixed(3)})`)
      cg.addColorStop(1, `rgba(${col},0)`)
      ctx.save()
      ctx.translate(cx, cy)
      ctx.scale(1, ry / Math.max(1, rx))
      ctx.fillStyle = cg
      ctx.beginPath()
      ctx.arc(0, 0, rx, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }
  }

  // 2. 大雾分层流雾幕
  if (weather === 'fog') {
    const fogRgb = darkScene ? '125,148,176' : '236,241,246'
    const fg = ctx.createLinearGradient(0, 0, 0, h)
    fg.addColorStop(0, `rgba(${fogRgb},0.34)`)
    fg.addColorStop(0.5, `rgba(${fogRgb},0.16)`)
    fg.addColorStop(1, `rgba(${fogRgb},0.32)`)
    ctx.fillStyle = fg
    ctx.fillRect(0, 0, w, h)

    for (let i = 0; i < 4; i++) {
      const shift = ((sec * (0.015 + i * 0.005) + i * 0.27) % 1.4) - 0.2
      const bx = shift * w
      const by = (0.22 + i * 0.19) * h
      const bg = ctx.createRadialGradient(bx, by, 10, bx, by, w * 0.36)
      bg.addColorStop(0, `rgba(${fogRgb},0.24)`)
      bg.addColorStop(1, `rgba(${fogRgb},0)`)
      ctx.fillStyle = bg
      ctx.fillRect(0, by - h * 0.2, w, h * 0.4)
    }
  }

  // 3. 小雨 / 暴雨斜向雨丝与水花涟漪
  if (weather === 'rain' || weather === 'heavy-rain') {
    const heavy = weather === 'heavy-rain'
    const count = heavy ? rainPool.length : Math.floor(rainPool.length * 0.62)
    const speedMult = heavy ? 1.42 : 0.96
    const slant = heavy ? -0.22 : -0.13

    ctx.fillStyle = darkScene
      ? `rgba(12,24,44,${heavy ? 0.20 : 0.10})`
      : `rgba(48,66,92,${heavy ? 0.18 : 0.09})`
    ctx.fillRect(0, 0, w, h)

    ctx.lineCap = 'round'
    const strokeRgb = darkScene ? '182,218,255' : '64,108,166'
    for (let i = 0; i < count; i++) {
      const p = rainPool[i]!
      p.x += slant * p.vy * dt * speedMult
      p.y += p.vy * dt * speedMult
      if (p.y > 1.04) {
        if (splashes.length < (heavy ? 28 : 14) && Math.random() < 0.20) {
          splashes.push({ x: p.x * w, y: (0.28 + Math.random() * 0.60) * h, r: 1, maxR: 6 + p.z * 5.5, alpha: 0.58 })
        }
        p.y = -0.04
        p.x = Math.random() * 1.18
      }
      if (p.x < -0.05) p.x += 1.15
      const px = p.x * w
      const py = p.y * h
      const len = p.len * (heavy ? 1.32 : 0.98)
      ctx.strokeStyle = `rgba(${strokeRgb},${(0.32 + p.z * (heavy ? 0.42 : 0.30)).toFixed(2)})`
      ctx.lineWidth = heavy ? 1.0 + p.z * 0.8 : 0.85 + p.z * 0.55
      ctx.beginPath()
      ctx.moveTo(px, py)
      ctx.lineTo(px + slant * len * 1.4, py + len)
      ctx.stroke()
    }

    for (let i = splashes.length - 1; i >= 0; i--) {
      const sp = splashes[i]!
      sp.r += dt * 19
      sp.alpha -= dt * 1.1
      if (sp.alpha <= 0 || sp.r >= sp.maxR) {
        splashes.splice(i, 1)
        continue
      }
      ctx.strokeStyle = `rgba(${strokeRgb},${sp.alpha.toFixed(2)})`
      ctx.lineWidth = 1.0
      ctx.beginPath()
      ctx.ellipse(sp.x, sp.y, sp.r, sp.r * 0.42, 0, 0, Math.PI * 2)
      ctx.stroke()
    }

    if (heavy) {
      nextFlashIn -= dt
      if (nextFlashIn <= 0) {
        flashAlpha = 0.20
        nextFlashIn = 4.2 + Math.random() * 6.5
      }
      if (flashAlpha > 0.005) {
        ctx.fillStyle = `rgba(218,236,255,${flashAlpha.toFixed(3)})`
        ctx.fillRect(0, 0, w, h)
        flashAlpha = Math.max(0, flashAlpha - dt * 1.4)
      }
    }
  }

  // 4. 飞雪轻盈飘落
  if (weather === 'snow') {
    ctx.fillStyle = darkScene
      ? 'rgba(18,32,56,0.14)'
      : 'rgba(132,162,196,0.14)'
    ctx.fillRect(0, 0, w, h)

    for (const p of snowPool) {
      p.y += p.vy * dt
      p.x += (p.vx + Math.sin(sec * 1.3 + p.phase) * 0.022) * dt
      if (p.y > 1.03) {
        p.y = -0.03
        p.x = Math.random()
      }
      if (p.x < -0.02) p.x = 1.02
      if (p.x > 1.02) p.x = -0.02
      const px = p.x * w
      const py = p.y * h
      const a = 0.56 + p.z * 0.38
      if (!darkScene) {
        ctx.fillStyle = `rgba(92,132,178,${(a * 0.34).toFixed(2)})`
        ctx.beginPath()
        ctx.arc(px, py, p.len + 1.1, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.fillStyle = `rgba(255,255,255,${Math.min(0.96, a).toFixed(2)})`
      ctx.beginPath()
      ctx.arc(px, py, p.len, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  ctx.restore()
}

onMounted(() => {
  seedPools()
  resizeCanvas()
  if (canvasEl.value) {
    ro = new ResizeObserver(resizeCanvas)
    ro.observe(canvasEl.value)
  }
  syncAnimation()
  document.addEventListener('visibilitychange', syncAnimation)
})

watch(() => [props.weather, props.enabled], syncAnimation)
onActivated(() => { active = true; syncAnimation() })
onDeactivated(() => { active = false; stopAnimation() })

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', syncAnimation)
  if (rafId) window.cancelAnimationFrame(rafId)
  ro?.disconnect()
})
</script>

<template>
  <canvas ref="canvasEl" class="weather-canvas" aria-hidden="true" />
</template>

<style scoped>
.weather-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: 4;
}
</style>
