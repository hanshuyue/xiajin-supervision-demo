<script setup lang="ts">
import { ArrowUp, ArrowDown, ArrowLeft, ArrowRight, RotateCcw } from 'lucide-vue-next'
const emit = defineEmits<{ pan: [x: number, y: number]; reset: [] }>()
</script>

<template>
  <div class="map-pan-controls" role="group" aria-label="地图方向平移">
    <button type="button" aria-label="向上平移地图" title="向上微移" @click.stop="emit('pan', 0, -32)"><ArrowUp :size="14" /></button>
    <button type="button" aria-label="向下平移地图" title="向下微移" @click.stop="emit('pan', 0, 32)"><ArrowDown :size="14" /></button>
    <button type="button" aria-label="向左平移地图" title="向左微移" @click.stop="emit('pan', -40, 0)"><ArrowLeft :size="14" /></button>
    <button type="button" aria-label="向右平移地图" title="向右微移" @click.stop="emit('pan', 40, 0)"><ArrowRight :size="14" /></button>
    <button type="button" class="pan-reset" aria-label="还原地图" title="一键恢复当前地图初始视角" @click.stop="emit('reset')"><RotateCcw :size="12" /></button>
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
</style>
