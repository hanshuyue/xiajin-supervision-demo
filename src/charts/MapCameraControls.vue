<script setup lang="ts">
import { ref, watch } from 'vue'
import { RotateCcw, RotateCw, Plus, Minus, SlidersHorizontal, ArrowUp, ArrowDown, ArrowLeft, ArrowRight } from 'lucide-vue-next'
const props = defineProps<{ tilt: number; bearing: number; mouseRotate: boolean; settingsOpen?: boolean }>()
const emit = defineEmits<{ tilt: [value: number]; bearing: [value: number]; zoom: [delta: number]; pan: [x: number, y: number]; reset: []; open: []; 'update:mouseRotate': [value: boolean] }>()
const expanded = ref(false)
watch(() => props.settingsOpen, open => { if (open) expanded.value = false })
function togglePanel() { expanded.value = !expanded.value; if (expanded.value) emit('open') }
</script>
<template>
  <div class="camera-area" :title="mouseRotate ? '左键旋转 · 右键平移 · 滚轮缩放' : '左键平移 · 右键旋转 · 滚轮缩放'">
    <strong class="camera-section-label">视角操作</strong>
    <div class="camera-navigation">
      <div class="pan-tools" role="group" aria-label="地图上下左右平移">
        <button aria-label="向上平移地图" title="向上平移" @click="emit('pan', 0, -100)"><ArrowUp :size="13" /></button>
        <button aria-label="向下平移地图" title="向下平移" @click="emit('pan', 0, 100)"><ArrowDown :size="13" /></button>
        <button aria-label="向左平移地图" title="向左平移" @click="emit('pan', -120, 0)"><ArrowLeft :size="13" /></button>
        <button aria-label="向右平移地图" title="向右平移" @click="emit('pan', 120, 0)"><ArrowRight :size="13" /></button>
      </div>

    </div>
  <div class="camera-tools" role="group" aria-label="地图自由视角">
    <div v-if="expanded" class="camera-panel">
      <strong>自由调整视角</strong><small>旋转浏览：左键旋转和倾斜、右键平移。平移浏览：左键平移、右键旋转。中键或 Shift＋左键始终平移，Ctrl＋左键始终旋转。</small>
      <label>倾斜 {{ Math.round(tilt) }}°<input type="range" min="0" max="60" :value="tilt" aria-label="地图倾斜角度" @input="emit('tilt', Number(($event.target as HTMLInputElement).value))" /></label>
      <label>方向 {{ Math.round(bearing) }}°<input type="range" min="-180" max="180" :value="bearing" aria-label="地图旋转方向" @input="emit('bearing', Number(($event.target as HTMLInputElement).value))" /></label>
    </div>
    <button class="mouse-mode" :class="{ active: mouseRotate }" :aria-pressed="mouseRotate" aria-label="切换鼠标旋转模式" @click="emit('update:mouseRotate', true)">旋转浏览</button>
    <button class="mouse-mode" :class="{ active: !mouseRotate }" :aria-pressed="!mouseRotate" aria-label="切换鼠标平移模式" @click="emit('update:mouseRotate', false)">平移浏览</button>
    <button @click="emit('tilt', 0)">俯视</button><button @click="emit('tilt', 45)">斜视</button>
    <button aria-label="向左旋转地图" title="向左旋转" @click="emit('bearing', bearing - 30)"><RotateCcw :size="14" /></button>
    <button aria-label="向右旋转地图" title="向右旋转" @click="emit('bearing', bearing + 30)"><RotateCw :size="14" /></button>
    <button aria-label="放大地图" @click="emit('zoom', 1)"><Plus :size="14" /></button><button aria-label="缩小地图" @click="emit('zoom', -1)"><Minus :size="14" /></button>
    <button aria-label="地图方向归北" title="仅恢复上北下南，保留当前位置" @click="emit('bearing', 0)">归北</button>
    <button title="复位当前县域、镇街、村社或事件范围" @click="emit('reset')">复位</button>
    <button :aria-expanded="expanded" aria-label="展开自由视角设置" @click="togglePanel"><SlidersHorizontal :size="14" /></button>
  </div>
  </div>
</template>
<style scoped>
.camera-navigation{display:flex;align-items:center;justify-content:space-between;gap:6px;width:100%}.pan-tools{display:flex;gap:1px;padding:2px;background:var(--map-hud-bg,#fffdf9);border:1px solid var(--map-hud-border,#e4d8cf);border-radius:7px}.pan-tools button{width:25px;height:25px;display:grid;place-items:center;color:var(--map-hud-ink,#352627);border-radius:4px}.pan-tools button:hover{background:var(--red-25);color:var(--red)}
.mouse-mode.active{color:var(--red);background:var(--red-25)}
.camera-area{display:flex;flex-direction:column;align-items:flex-end;gap:5px;align-self:flex-end;pointer-events:auto}.mouse-help{padding:3px 7px;border-radius:5px;background:var(--map-hud-bg,#fffdf9);color:var(--map-hud-ink,#352627);font-size:11px;line-height:1.5;white-space:nowrap}
.camera-tools{display:flex;position:relative;align-self:flex-end;pointer-events:auto;padding:3px;background:var(--map-hud-bg,#fffdf9);border:1px solid var(--map-hud-border,#e4d8cf);border-radius:8px;color:var(--map-hud-ink,#352627);box-shadow:0 2px 8px #33222212}.camera-tools button{height:32px;min-width:30px;padding:0 7px;display:flex;align-items:center;justify-content:center;font-size:12px;border-radius:5px;white-space:nowrap}.camera-tools button:hover{color:var(--red);background:var(--red-25)}.camera-panel{position:absolute;bottom:calc(100% + 8px);right:0;width:260px;padding:14px;background:var(--surface,#fffdf9);border:1px solid var(--red-line);border-radius:10px;box-shadow:var(--shadow-2);color:var(--text);display:flex;flex-direction:column;gap:10px}.camera-panel strong{font-size:14px}.camera-panel small{font-size:12px;color:var(--text-2)}.camera-panel label{display:flex;flex-direction:column;gap:4px;font-size:13px}.camera-panel input{width:100%;accent-color:var(--red)}
</style>
