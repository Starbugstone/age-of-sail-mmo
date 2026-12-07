<script setup lang="ts">
import { computed, ref, watch, watchPostEffect } from 'vue';
import { clamp, type ChartData, type Vec2 } from '@aos/contracts';
import { boundedChartCentre, ChartCanvas, chartScale, panChart, zoomChartAt, type ChartMarker } from '@aos/ui';

const props = defineProps<{
  chart: ChartData;
  markers: ReadonlyArray<ChartMarker>;
  route?: ReadonlyArray<Vec2>;
  shipPosition: Vec2;
  notice: string;
}>();
const open = defineModel<boolean>({ required: true });
const emit = defineEmits<{ pick: [pos: Vec2] }>();
const dialog = ref<HTMLDialogElement | null>(null);
const bounds = computed(() => props.chart.bounds);
const regionCentre = computed(() => {
  const { minX, maxX, minZ, maxZ } = bounds.value;
  return { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 };
});
const regionSpanM = computed(() => {
  const { minX, maxX, minZ, maxZ } = bounds.value;
  return Math.max(maxX - minX, maxZ - minZ) * 1.05;
});
const centre = ref(regionCentre.value);
const span = ref(regionSpanM.value);
const minSpan = computed(() => regionSpanM.value / 12);
const maxSpan = computed(() => regionSpanM.value * 1.5);
watch(bounds, fitRegion);
const view = computed(() => ({ center: centre.value, spanM: span.value, rotationRad: 0 }));
const scale = computed(() => chartScale(span.value));

watchPostEffect(() => {
  if (open.value && dialog.value && !dialog.value.open) dialog.value.showModal();
  if (!open.value && dialog.value?.open) dialog.value.close();
});

function pan(dx: number, dy: number, w: number, h: number): void {
  centre.value = boundedChartCentre(panChart(view.value, dx, dy, w, h), bounds.value);
}

function zoom(factor: number, x?: number, y?: number, w?: number, h?: number): void {
  const next = clamp(span.value * factor, minSpan.value, maxSpan.value);
  if (x !== undefined && y !== undefined && w !== undefined && h !== undefined) {
    centre.value = boundedChartCentre(zoomChartAt(view.value, next, x, y, w, h), bounds.value);
  }
  span.value = next;
}

function fitRegion(): void {
  span.value = regionSpanM.value;
  centre.value = regionCentre.value;
}
</script>

<template>
  <dialog
    ref="dialog"
    class="chart-panel"
    data-testid="chart"
    aria-label="Nautical chart"
    @cancel="open = false"
    @close="open = false"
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
        labels
        grid
        pannable
        label="North-up chart. Arrow keys pan. Enter marks the centre."
        @pick="emit('pick', $event)"
        @pan="pan"
        @zoom="zoom"
      />
      <div class="chart-scale">
        <span>{{ scale.nm }} nm</span>
        <span class="chart-scale-bar" :style="{ width: `${scale.percent}%` }" aria-hidden="true"></span>
      </div>
    </div>
    <p class="chart-notice" role="status">{{ notice }}</p>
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
.chart-scale {
  display: grid;
  justify-items: end;
  position: absolute;
  width: 100%;
  right: 0.8em;
  bottom: 0.75em;
  text-align: center;
  line-height: 1.15;
  color: #282016;
  font-weight: 650;
  pointer-events: none;
}
.chart-scale > span:first-child {
  padding-inline: 0.22em;
  background: #eee0ba;
}
.chart-scale-bar {
  box-sizing: border-box;
  height: 0.3em;
  border: solid #312217;
  border-width: 0 1.5px 2px;
  background: #eee0ba;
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
.chart-notice:empty {
  margin: 0;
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
