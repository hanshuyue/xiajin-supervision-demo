<script setup lang="ts">
import { ArrowUp, ArrowDown, ArrowLeft, ArrowRight, RotateCcw } from 'lucide-vue-next'
const emit = defineEmits<{ pan: [x: number, y: number]; reset: [] }>()
const mouseRotate = defineModel<boolean>('mouseRotate', { default: false })
</script>

<template>
  <div class="map-pan-controls" role="group" aria-label="地图方向平移" :title="mouseRotate ? '左键拖动旋转，右键拖动平移；滚轮缩放' : '左键拖动平移，右键拖动旋转；滚轮缩放'">
    <button type="button" aria-label="向上平移地图" title="向上微移（W）" @click.stop="emit('pan', 0, -32)"><ArrowUp :size="14" /></button>
    <button type="button" aria-label="向下平移地图" title="向下微移（S）" @click.stop="emit('pan', 0, 32)"><ArrowDown :size="14" /></button>
    <button type="button" aria-label="向左平移地图" title="向左微移（A）" @click.stop="emit('pan', -40, 0)"><ArrowLeft :size="14" /></button>
    <button type="button" aria-label="向右平移地图" title="向右微移（D）" @click.stop="emit('pan', 40, 0)"><ArrowRight :size="14" /></button>
    <button type="button" class="pan-reset" aria-label="还原地图" title="一键恢复当前地图初始视角" @click.stop="emit('reset')"><RotateCcw :size="12" /></button>
    <small class="pan-key-hint">W/A/S/D</small>
    <div class="pan-modes" role="group" aria-label="鼠标拖动方式">
      <button type="button" :aria-pressed="!mouseRotate" :class="{ on: !mouseRotate }" title="左键拖动平移地图" @click.stop="mouseRotate = false">平移</button>
      <button type="button" :aria-pressed="mouseRotate" :class="{ on: mouseRotate }" title="左键拖动旋转地图" @click.stop="mouseRotate = true">旋转</button>
    </div>
  </div>
</template>

<style scoped>
.map-pan-controls{display:grid;grid-template-columns:repeat(3,22px);grid-template-rows:repeat(3,22px);flex:none;gap:0;margin-left:auto;padding:3px;border:1px solid var(--map-hud-border);border-radius:8px;background:var(--map-hud-bg);pointer-events:auto;position:relative}
.map-pan-controls button{display:grid;place-items:center;width:22px;height:22px;padding:0;border:1px solid transparent;border-radius:4px;background:transparent;color:var(--map-hud-ink);cursor:pointer}
.map-pan-controls button:nth-child(1){grid-column:2;grid-row:1}
.map-pan-controls button:nth-child(2){grid-column:2;grid-row:3}
.map-pan-controls button:nth-child(3){grid-column:1;grid-row:2}
.map-pan-controls button:nth-child(4){grid-column:3;grid-row:2}
.map-pan-controls .pan-reset{grid-column:2;grid-row:2;color:var(--red);background:var(--red-25)}
.map-pan-controls button:hover{background:var(--red-25);border-color:var(--red);color:var(--red)}
.map-pan-controls button:focus-visible{outline:2px solid var(--red);outline-offset:2px}
.pan-key-hint{grid-column:1 / -1;grid-row:4;text-align:center;font-size:9px;line-height:14px;color:var(--map-hud-ink);white-space:nowrap}
.pan-modes{grid-column:1 / -1;grid-row:5;display:flex;gap:2px}
.pan-modes button{width:32px;height:21px;font-size:10px;white-space:nowrap}
.pan-modes button.on{background:var(--red-25);color:var(--red);border-color:var(--red-line)}
</style>
