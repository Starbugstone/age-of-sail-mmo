<script setup lang="ts">
import { computed, ref, watchPostEffect } from 'vue';
import { clamp, type ChartData, type Vec2 } from '@aos/contracts';
import { boundedChartCentre, ChartCanvas, chartScale, panChart, zoomChartAt, type ChartMarker } from '@aos/ui';

const props = defineProps<{
  chart: ChartData;
  markers: ReadonlyArray<ChartMarker>;
  route?: ReadonlyArray<Vec2>;
  shipPosition: Vec2;
  tick: number;
  notice: string;
}>();
const open = defineModel<boolean>({ required: true });
const emit = defineEmits<{ pick: [pos: Vec2] }>();
const dialog = ref<HTMLDialogElement | null>(null);
const bounds = props.chart.bounds;
const regionCentre = { x: (bounds.minX + bounds.maxX) / 2, z: (bounds.minZ + bounds.maxZ) / 2 };
const regionSpanM = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) * 1.05;
const centre = ref(regionCentre);
const span = ref(regionSpanM);
const minSpan = regionSpanM / 12;
const maxSpan = regionSpanM * 1.5;
const view = computed(() => ({ center: centre.value, spanM: span.value, rotationRad: 0 }));
const scale = computed(() => chartScale(span.value));

watchPostEffect(() => {
  if (open.value && dialog.value && !dialog.value.open) dialog.value.showModal();
  if (!open.value && dialog.value?.open) dialog.value.close();
});

function pan(dx: number, dy: number, w: number, h: number): void {
  centre.value = boundedChartCentre(panChart(view.value, dx, dy, w, h), bounds);
}

function zoom(factor: number, x?: number, y?: number, w?: number, h?: number): void {
  const next = clamp(span.value * factor, minSpan, maxSpan);
  if (x !== undefined && y !== undefined && w !== undefined && h !== undefined) {
    centre.value = boundedChartCentre(zoomChartAt(view.value, next, x, y, w, h), bounds);
  }
  span.value = next;
}

function fitRegion(): void {
  span.value = regionSpanM;
  centre.value = regionCentre;
}
</script>

<template>
  <dialog
    ref="dialog"
    class="chart-panel"
    data-testid="chart"
    aria-label="Nautical chart"
    @cancel.prevent="open = false"
  >
    <header class="chart-head">
      <h2>Chart of the laboratory waters</h2>
      <button autofocus type="button" @click="open = false">Close <kbd>M</kbd></button>
    </header>
    <div class="chart-controls" role="group" aria-label="Chart view controls">
      <button type="button" aria-label="Zoom chart in" :disabled="span <= minSpan" @click="zoom(0.8)">+</button>
      <button type="button" aria-label="Zoom chart out" :disabled="span >= maxSpan" @click="zoom(1.25)">−</button>
      <button type="button" @click="centre = shipPosition">Find ship</button>
      <button type="button" @click="fitRegion">Fit region</button>
    </div>
    <div v-if="open" class="chart-body">
      <ChartCanvas
        :chart="chart"
        :view="view"
        :markers="markers"
        :route="route"
        :tick="tick"
        labels
        grid
        pannable
        label="North-up chart. Arrow keys pan. Enter marks the centre."
        @pick="emit('pick', $event)"
        @pan="pan"
        @zoom="zoom"
      />
      <svg class="chart-rose" viewBox="-35 -35 70 70" aria-hidden="true">
        <circle r="25" fill="none" stroke="#674b35" />
        <path d="M 0,-25 L 5,-5 25,0 5,5 0,25 -5,5 -25,0 -5,-5 Z" fill="#79563c" />
        <path d="M 0,-25 L 5,-5 0,0 Z M 25,0 L 5,5 0,0 Z M 0,25 L -5,5 0,0 Z M -25,0 L -5,-5 0,0 Z" fill="#d9c497" />
        <text y="-27">N</text>
        <text x="30" y="3">E</text>
        <text y="34">S</text>
        <text x="-30" y="3">W</text>
      </svg>
      <div class="chart-scale" :style="{ width: `${scale.percent}%` }">{{ scale.nm }} nm</div>
    </div>
    <p v-if="notice" class="chart-notice" role="status">{{ notice }}</p>
    <footer class="chart-foot">
      Click or press Enter to mark a waypoint. Drag or use arrow keys to pan.
      <span class="chart-key"
        ><span class="key-ship" aria-hidden="true">▲</span> Your ship · △ Traffic · ◇ Waypoint</span
      >
    </footer>
  </dialog>
</template>

<style scoped>
.chart-panel {
  --frame-side: min(91vw, 100dvh - 11.4em, 52em);
  width: var(--frame-side);
  max-width: none;
  max-height: calc(100dvh - 1em);
  box-sizing: content-box;
  overflow: auto;
  pointer-events: auto;
  padding: 0.65em;
  color: #f7ebd8;
  background: #1c2831;
  border: 1px solid #b99661;
  border-radius: 0.5em;
  box-shadow: 0 0.7em 2em #070e15b3;
}
.chart-panel::backdrop {
  background: #050e16b8;
}
.chart-head,
.chart-controls,
.chart-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4em 0.7em;
}
.chart-head {
  justify-content: space-between;
  margin-bottom: 0.45em;
}
h2 {
  margin: 0;
  font:
    600 1.27em/1.1 Georgia,
    serif;
  color: #ffda98;
}
.chart-controls {
  margin-bottom: 0.55em;
}
.chart-controls button {
  min-height: 2.45em;
}
.chart-body {
  position: relative;
  aspect-ratio: 1;
  background: #d9cdae;
  box-shadow: 0 0 0 1px #b99661;
}
.chart-rose {
  width: 4.65em;
  position: absolute;
  bottom: 0.35em;
  left: 0.4em;
  pointer-events: none;
  filter: drop-shadow(0 0 1px #eee0ba);
}
.chart-rose text {
  font:
    700 8px Georgia,
    serif;
  text-anchor: middle;
  fill: #302218;
  stroke: #eee0ba;
  stroke-width: 1.5px;
  paint-order: stroke;
}
.chart-scale {
  position: absolute;
  bottom: 0.8em;
  right: 0.8em;
  border: solid #312217;
  border-width: 0 1.5px 2px;
  text-align: center;
  line-height: 1.15;
  white-space: nowrap;
  color: #282016;
  background: #eee0ba;
  font-weight: 650;
  pointer-events: none;
}
.chart-foot {
  justify-content: space-between;
  margin-top: 0.65em;
  font-size: 0.88em;
}
.chart-notice {
  margin: 0.5em 0 0;
  color: #ffda98;
}
.chart-key {
  color: #ffda98;
}
.key-ship {
  color: #b7ddeb;
}
@media (max-height: 440px) {
  .chart-panel {
    --frame-side: min(91vw, 70dvh);
  }
}
</style>
