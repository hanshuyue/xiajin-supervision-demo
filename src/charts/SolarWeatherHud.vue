<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  Sun, CloudSun, Cloud, CloudFog, CloudRain, CloudLightning, Snowflake,
  RefreshCw, ChevronDown, ChevronUp, Compass, Droplets, Wind, Eye, Sunrise, Sunset, ShieldCheck, X,
} from 'lucide-vue-next'
import { towns } from '@/mock/geo'
import {
  weatherSimOptions, weatherKindLabel,
  type WeatherKind, type WeatherSimMode, type XiajinWeatherForecast,
} from '@/services/weather'

const props = defineProps<{
  forecast: XiajinWeatherForecast | null
  loadingWeather?: boolean
  weatherSim: WeatherSimMode
  activeWeather: WeatherKind
  locationId: string
  dark?: boolean
  fullbleed?: boolean
  compact?: boolean
}>()

const emit = defineEmits<{
  'update:weatherSim': [sim: WeatherSimMode]
  'update:locationId': [locId: string]
  'refresh-weather': []
}>()

const open = ref(false)

function weatherIcon(kind: WeatherKind) {
  if (kind === 'clear') return Sun
  if (kind === 'partly-cloudy') return CloudSun
  if (kind === 'cloudy') return Cloud
  if (kind === 'fog') return CloudFog
  if (kind === 'rain') return CloudRain
  if (kind === 'heavy-rain') return CloudLightning
  return Snowflake
}

const activeWeatherLabel = computed(() =>
  props.weatherSim === 'auto'
    ? (props.forecast?.current.label || weatherKindLabel[props.activeWeather])
    : `${weatherKindLabel[props.activeWeather]}·仿真`,
)

const weekRange = computed(() => {
  const days = props.forecast?.daily || []
  if (!days.length) return { min: 0, span: 20 }
  const min = Math.min(...days.map(d => d.tempMin))
  const max = Math.max(...days.map(d => d.tempMax))
  return { min, span: Math.max(6, max - min) }
})

function tempBarStyle(tMin: number, tMax: number) {
  const { min, span } = weekRange.value
  const left = ((tMin - min) / span) * 100
  const width = Math.max(12, ((tMax - tMin) / span) * 100)
  return { left: `${left.toFixed(1)}%`, width: `${width.toFixed(1)}%` }
}
</script>

<template>
  <div class="sw-root" :class="{ dark, fullbleed, compact, open }">
    <!-- 顶部轻盈气象胶囊：夏津实况天气 + 一键展开查天气预报 -->
    <div class="sw-pill">
      <button type="button" class="sw-wbtn" title="展开/收起夏津县天气预报与天气系统" @click="open = !open">
        <component :is="weatherIcon(activeWeather)" :size="15" class="sw-wic" :class="`w-${activeWeather}`" />
        <strong class="num">{{ forecast ? `${forecast.current.temp}°` : '--°' }}</strong>
        <span class="sw-wlbl">{{ activeWeatherLabel }}</span>
      </button>

      <i class="sw-sep" aria-hidden="true" />

      <button type="button" class="sw-expand" :class="{ on: open }" @click="open = !open">
        <span>天气预报</span>
        <ChevronUp v-if="open" :size="12" />
        <ChevronDown v-else :size="12" />
      </button>
    </div>

    <!-- 展开面板：夏津县及 15 镇街天气预报查询 + 天气实景切换 -->
    <section v-if="open" class="sw-panel scroll-thin" aria-label="夏津县天气预报与天气系统">
      <header class="sw-ph">
        <div class="sw-loc-wrap">
          <select
            class="sw-loc"
            aria-label="选择查询夏津县或镇街天气预报"
            :value="locationId"
            @change="emit('update:locationId', ($event.target as HTMLSelectElement).value)"
          >
            <option value="county">夏津县（全县实况）</option>
            <option v-for="t in towns" :key="t.id" :value="t.id">{{ t.name }}（{{ t.kind }}）</option>
          </select>
          <span v-if="forecast" class="sw-src" :class="forecast.source">
            {{ forecast.source === 'live' ? '实时气象' : '离线气象推演' }} · {{ forecast.updatedAt }}
          </span>
        </div>
        <div class="sw-ph-acts">
          <button type="button" class="sw-icbtn" :class="{ spin: loadingWeather }" title="刷新最新天气预报" @click="emit('refresh-weather')">
            <RefreshCw :size="13" />
          </button>
          <button type="button" class="sw-icbtn" title="收起面板" @click="open = false">
            <X :size="13" />
          </button>
        </div>
      </header>

      <!-- 1. 实况气象概览 -->
      <div v-if="forecast" class="sw-now">
        <div class="sw-now-main">
          <component :is="weatherIcon(forecast.current.kind)" :size="32" class="sw-big-ic" :class="`w-${forecast.current.kind}`" />
          <div class="sw-temp-box">
            <strong class="num">{{ forecast.current.temp }}°C</strong>
            <span>{{ forecast.current.label }} · 体感 {{ forecast.current.feelsLike }}°C</span>
          </div>
          <div class="sw-sun-times">
            <span><Sunrise :size="11" />{{ forecast.current.sunrise }}</span>
            <span><Sunset :size="11" />{{ forecast.current.sunset }}</span>
          </div>
        </div>

        <div class="sw-metrics">
          <div><Droplets :size="11" /><span>湿度</span><b class="num">{{ forecast.current.humidity }}%</b></div>
          <div><Wind :size="11" /><span>风力</span><b>{{ forecast.current.windScale }}</b></div>
          <div><Eye :size="11" /><span>能见度</span><b class="num">{{ forecast.current.visibilityKm }}km</b></div>
          <div><Compass :size="11" /><span>气压</span><b class="num">{{ forecast.current.pressureHpa }}hPa</b></div>
        </div>

        <div class="sw-advice">
          <ShieldCheck :size="13" class="sw-adv-ic" />
          <span>{{ forecast.current.advice }}</span>
        </div>
      </div>

      <!-- 2. 未来 24 小时逐时预报 -->
      <div v-if="forecast?.hourly.length" class="sw-sec">
        <div class="sw-sec-t"><span>未来 24 小时逐时预报</span><small>每 2 小时节点</small></div>
        <div class="sw-hourly scroll-thin">
          <div v-for="(hItem, idx) in forecast.hourly" :key="idx" class="sw-hitem">
            <span class="num">{{ hItem.time }}</span>
            <component :is="weatherIcon(hItem.kind)" :size="15" :class="`w-${hItem.kind}`" />
            <b class="num">{{ hItem.temp }}°</b>
            <small class="num">{{ hItem.pop > 0 ? `${hItem.pop}%` : '—' }}</small>
          </div>
        </div>
      </div>

      <!-- 3. 未来 7 天天气预报 -->
      <div v-if="forecast?.daily.length" class="sw-sec">
        <div class="sw-sec-t"><span>未来 7 天天气预报</span><small>{{ forecast.locationName }}</small></div>
        <ul class="sw-daily">
          <li v-for="d in forecast.daily" :key="d.date">
            <span class="sd-day"><b>{{ d.weekday }}</b><small class="num">{{ d.date }}</small></span>
            <span class="sd-cond">
              <component :is="weatherIcon(d.kind)" :size="14" :class="`w-${d.kind}`" />
              <em>{{ d.label }}</em>
            </span>
            <span class="sd-pop num">{{ d.pop >= 15 ? `${d.pop}%` : '' }}</span>
            <span class="sd-range">
              <i class="num">{{ d.tempMin }}°</i>
              <span class="sd-track"><b :style="tempBarStyle(d.tempMin, d.tempMax)" /></span>
              <i class="num hi">{{ d.tempMax }}°</i>
            </span>
          </li>
        </ul>
      </div>

      <!-- 4. 沙盘天气实景仿真切换 -->
      <div class="sw-sec">
        <div class="sw-sec-t"><span>沙盘实景天气系统</span><small>即时切换雨雪雾云实景</small></div>
        <div class="sw-chips">
          <button
            v-for="opt in weatherSimOptions"
            :key="opt.key"
            type="button"
            :class="{ on: weatherSim === opt.key }"
            @click="emit('update:weatherSim', opt.key)"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.sw-root{position:absolute;left:10px;top:10px;z-index:16;display:flex;flex-direction:column;align-items:flex-start;gap:6px;pointer-events:none}
.sw-root.fullbleed{left:var(--ck-map-left,16px);top:var(--ck-map-top,16px)}
.sw-root.compact{top:8px;left:8px}
.sw-pill,.sw-panel{pointer-events:auto}

.sw-pill{display:inline-flex;align-items:center;gap:6px;height:31px;padding:0 5px 0 9px;border-radius:999px;background:var(--map-hud-bg,rgba(255,253,249,.92));border:1px solid var(--map-hud-border,rgba(184,28,40,.22));color:var(--map-hud-ink,#261E1D);box-shadow:0 4px 14px rgba(24,16,14,.12);backdrop-filter:blur(12px);font-size:11.5px}
.sw-root.dark .sw-pill{background:rgba(14,20,34,.88);border-color:rgba(242,207,141,.28);color:#E8EFF9}

.sw-wbtn{display:inline-flex;align-items:center;gap:5px;color:inherit;font-size:11.5px;padding:2px 2px}
.sw-wbtn strong{font-size:12.5px;font-weight:800}
.sw-wlbl{font-weight:600;opacity:.88;max-width:74px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

.sw-sep{width:1px;height:14px;background:var(--line,rgba(0,0,0,.12))}
.sw-root.dark .sw-sep{background:rgba(255,255,255,.16)}

.sw-expand{display:inline-flex;align-items:center;gap:3px;height:22px;padding:0 8px;border-radius:999px;background:rgba(184,28,40,.10);color:var(--red,#B81C28);font-size:11px;font-weight:700;transition:all 160ms}
.sw-expand:hover,.sw-expand.on{background:var(--red,#B81C28);color:#fff}
.sw-root.dark .sw-expand{background:rgba(242,207,141,.16);color:#F2CF8D}
.sw-root.dark .sw-expand:hover,.sw-root.dark .sw-expand.on{background:#B81C28;color:#FFF8EB}

/* 天气图标色彩 */
.w-clear{color:#E08A1E}.w-partly-cloudy{color:#D97706}.w-cloudy{color:#64748B}
.w-fog{color:#94A3B8}.w-rain{color:#2563EB}.w-heavy-rain{color:#4F46E5}.w-snow{color:#0EA5E9}
.sw-root.dark .w-clear{color:#FBBF24}.sw-root.dark .w-rain{color:#60A5FA}.sw-root.dark .w-snow{color:#7DD3FC}

/* 展开面板 */
.sw-panel{width:356px;max-height:min(520px,calc(100vh - 250px));overflow-y:auto;padding:11px 12px;border-radius:11px;background:rgba(255,253,249,.96);border:1px solid rgba(184,28,40,.22);color:#261E1D;box-shadow:0 16px 38px rgba(24,14,12,.22);backdrop-filter:blur(16px);display:flex;flex-direction:column;gap:9px}
.sw-root.fullbleed .sw-panel{max-height:min(460px,calc(100vh - 352px))}
.sw-root.dark .sw-panel{background:rgba(13,19,32,.94);border-color:rgba(242,207,141,.28);color:#E8EFF9;box-shadow:0 18px 40px rgba(0,0,0,.48)}

.sw-ph{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:7px;border-bottom:1px solid var(--line,rgba(0,0,0,.08))}
.sw-root.dark .sw-ph{border-color:rgba(255,255,255,.10)}
.sw-loc-wrap{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}
.sw-loc{height:26px;padding:0 6px;border-radius:6px;border:1px solid var(--line-2,rgba(0,0,0,.14));background:var(--surface,#fff);color:inherit;font-size:12px;font-weight:700;cursor:pointer}
.sw-root.dark .sw-loc{background:rgba(255,255,255,.07);border-color:rgba(242,207,141,.26);color:#F1F5FA}
.sw-root.dark .sw-loc option{background:#111827;color:#F1F5FA}
.sw-src{font-size:10px;color:#6E6260;padding-left:2px}
.sw-src.live{color:#15803D}
.sw-root.dark .sw-src{color:#94A3B8}
.sw-root.dark .sw-src.live{color:#4ADE80}

.sw-ph-acts{display:flex;align-items:center;gap:4px}
.sw-icbtn{width:25px;height:25px;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;background:var(--surface-2,rgba(0,0,0,.05));color:var(--text-2,#554A48);transition:all 160ms}
.sw-icbtn:hover{background:rgba(184,28,40,.12);color:var(--red,#B81C28)}
.sw-root.dark .sw-icbtn{background:rgba(255,255,255,.08);color:#CBD5E1}
.sw-icbtn.spin svg{animation:swSpin .9s linear infinite}

.sw-now{display:flex;flex-direction:column;gap:7px;padding:8px 9px;border-radius:8px;background:rgba(184,28,40,.04);border:1px solid rgba(184,28,40,.10)}
.sw-root.dark .sw-now{background:rgba(255,255,255,.04);border-color:rgba(242,207,141,.14)}
.sw-now-main{display:flex;align-items:center;gap:10px}
.sw-temp-box{display:flex;flex-direction:column;flex:1}
.sw-temp-box strong{font-size:24px;line-height:1.1;font-weight:800}
.sw-temp-box span{font-size:11px;color:var(--text-2,#5E5250)}
.sw-root.dark .sw-temp-box span{color:#B6C4D8}
.sw-sun-times{display:flex;flex-direction:column;gap:3px;font-size:10.5px;color:var(--text-3,#706260)}
.sw-sun-times span{display:inline-flex;align-items:center;gap:3px}
.sw-root.dark .sw-sun-times{color:#A3B4CA}

.sw-metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:5px}
.sw-metrics div{display:flex;flex-direction:column;align-items:center;gap:1px;padding:5px 4px;border-radius:6px;background:rgba(255,255,255,.72);border:1px solid rgba(0,0,0,.06);font-size:10px;color:#6E6260}
.sw-metrics div b{font-size:11px;color:#261E1D;font-weight:700;white-space:nowrap}
.sw-root.dark .sw-metrics div{background:rgba(255,255,255,.05);border-color:rgba(255,255,255,.08);color:#94A3B8}
.sw-root.dark .sw-metrics div b{color:#F1F5FA}

.sw-advice{display:flex;align-items:flex-start;gap:6px;padding:6px 8px;border-radius:6px;background:rgba(15,118,110,.08);color:#0F5D56;font-size:11px;line-height:1.45}
.sw-adv-ic{flex:none;margin-top:1px}
.sw-root.dark .sw-advice{background:rgba(52,211,153,.12);color:#A7F3D0}

.sw-sec{display:flex;flex-direction:column;gap:5px}
.sw-sec-t{display:flex;align-items:center;justify-content:space-between;font-size:11.5px;font-weight:700}
.sw-sec-t small{font-size:10px;font-weight:500;color:#7B6E6B}
.sw-root.dark .sw-sec-t small{color:#94A3B8}

.sw-hourly{display:flex;gap:5px;overflow-x:auto;padding-bottom:3px}
.sw-hitem{flex:none;width:48px;padding:5px 4px;border-radius:7px;background:var(--surface-2,rgba(0,0,0,.04));border:1px solid rgba(0,0,0,.06);display:flex;flex-direction:column;align-items:center;gap:2px;font-size:10px}
.sw-hitem b{font-size:11.5px}
.sw-hitem small{font-size:9.5px;color:#2563EB}
.sw-root.dark .sw-hitem{background:rgba(255,255,255,.05);border-color:rgba(255,255,255,.08)}
.sw-root.dark .sw-hitem small{color:#60A5FA}

.sw-daily{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:3px}
.sw-daily li{display:grid;grid-template-columns:66px 76px 28px 1fr;align-items:center;gap:4px;padding:4px 6px;border-radius:6px;font-size:11px;background:rgba(0,0,0,.025)}
.sw-root.dark .sw-daily li{background:rgba(255,255,255,.035)}
.sd-day{display:flex;align-items:baseline;gap:4px}
.sd-day small{font-size:10px;color:#7B6E6B}
.sw-root.dark .sd-day small{color:#94A3B8}
.sd-cond{display:inline-flex;align-items:center;gap:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sd-cond em{font-style:normal;font-size:10.5px}
.sd-pop{font-size:10px;color:#2563EB;text-align:right}
.sw-root.dark .sd-pop{color:#60A5FA}
.sd-range{display:flex;align-items:center;gap:5px}
.sd-range i{font-style:normal;font-size:10.5px;width:24px;text-align:right;color:#706260}
.sd-range i.hi{text-align:left;color:inherit;font-weight:700}
.sw-root.dark .sd-range i{color:#94A3B8}
.sw-root.dark .sd-range i.hi{color:#F8FAFC}
.sd-track{position:relative;flex:1;height:5px;border-radius:999px;background:rgba(0,0,0,.09);overflow:hidden}
.sw-root.dark .sd-track{background:rgba(255,255,255,.12)}
.sd-track b{position:absolute;top:0;bottom:0;border-radius:999px;background:linear-gradient(90deg,#38BDF8,#F59E0B,#EF4444)}

.sw-chips{display:flex;flex-wrap:wrap;gap:4px}
.sw-chips button{height:23px;padding:0 8px;border-radius:5px;font-size:11px;background:var(--surface-2,rgba(0,0,0,.05));border:1px solid transparent;color:var(--text-2,#554A48);transition:all 160ms}
.sw-chips button.on{background:var(--red,#B81C28);color:#fff;font-weight:600}
.sw-root.dark .sw-chips button{background:rgba(255,255,255,.07);color:#CBD5E1}
.sw-root.dark .sw-chips button.on{background:#B81C28;color:#FFF8EB;border-color:rgba(242,207,141,.5)}

@keyframes swSpin{to{transform:rotate(360deg)}}
</style>
