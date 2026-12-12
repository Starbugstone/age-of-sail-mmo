<script setup lang="ts">
import { computed, ref, watch, watchPostEffect } from 'vue';
import { clamp, type ChartData, type Vec2 } from '@aos/contracts';
import {
  boundedChartCentre,
  ChartCanvas,
  CHART_COLOURS,
  chartScale,
  panChart,
  transformChart,
  type AnchoredZoom,
  type ChartMarker,
  type ChartRoute,
} from '@aos/ui';
import { MAX_ROUTE_STOPS } from './route';

const props = defineProps<{
  chart: ChartData;
  markers: ReadonlyArray<ChartMarker>;
  route?: ChartRoute;
  waypointLine?: readonly Vec2[];
  shipPosition: Vec2;
  notice: string;
}>();
const open = defineModel<boolean>({ required: true });
const emit = defineEmits<{
  pick: [pos: Vec2, append: boolean];
  moveStop: [index: number, pos: Vec2];
  removeStop: [index: number];
  clear: [];
}>();
const addStop = ref(false);
const selectedStop = ref<number>();
const movingStop = ref(false);
const count = computed(() => props.route?.stops.length ?? Number(!!props.waypointLine));

watch([open, count], ([isOpen, length], [, previous]) => {
  if (!isOpen || length !== previous) {
    selectedStop.value = undefined;
    movingStop.value = false;
  }
  if (!isOpen || length === MAX_ROUTE_STOPS) addStop.value = false;
});

function selectStop(index: number | undefined): void {
  selectedStop.value = index;
  movingStop.value = false;
}

function pick(pos: Vec2, append: boolean): void {
  if (movingStop.value && selectedStop.value !== undefined) {
    emit('moveStop', selectedStop.value, pos);
    movingStop.value = false;
  } else {
    emit('pick', pos, append || addStop.value);
  }
}
const dialog = ref<HTMLDialogElement | null>(null);
const bounds = computed(() => props.chart.bounds);
const hasFishingGrounds = computed(() => props.chart.places.some(({ kind }) => kind === 'fishing-ground'));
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

function zoom(factor: number): void {
  span.value = clamp(span.value * factor, minSpan.value, maxSpan.value);
}

function zoomAt(anchor: AnchoredZoom, width: number, height: number): void {
  const next = transformChart(view.value, anchor, width, height, minSpan.value, maxSpan.value);
  centre.value = boundedChartCentre(next.center, bounds.value);
  span.value = next.spanM;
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
    <div class="chart-toolbar">
      <div class="chart-controls" role="group" aria-label="Chart view controls">
        <button type="button" aria-label="Zoom chart in" :disabled="span <= minSpan" @click="zoom(0.8)">+</button>
        <button type="button" aria-label="Zoom chart out" :disabled="span >= maxSpan" @click="zoom(1.25)">−</button>
        <button type="button" @click="centre = shipPosition">Find ship</button>
        <button type="button" @click="fitRegion">Fit region</button>
      </div>
      <div class="chart-controls" role="group" aria-label="Route controls">
        <button
          type="button"
          :aria-pressed="addStop"
          :disabled="count >= MAX_ROUTE_STOPS"
          @click="
            addStop = !addStop;
            movingStop = false;
          "
        >
          Add stop
        </button>
        <button type="button" :disabled="count === 0" @click="emit('removeStop', count - 1)">Undo last stop</button>
        <button type="button" :disabled="count === 0" @click="emit('clear')">Clear route</button>
      </div>
      <div v-if="route" class="chart-controls" role="group" aria-label="Stop editing">
        <select v-model="selectedStop" aria-label="Select route stop" @change="movingStop = false">
          <option :value="undefined">Select stop</option>
          <option v-for="(_, i) in route.stops" :key="i" :value="i">
            Stop {{ i + 1 }}{{ i === route.currentIndex ? ' (next)' : '' }}
          </option>
        </select>
        <button
          type="button"
          :aria-pressed="movingStop"
          :disabled="selectedStop === undefined"
          @click="
            movingStop = !movingStop;
            addStop = false;
          "
        >
          Move stop
        </button>
        <button
          type="button"
          :disabled="selectedStop === undefined"
          @click="selectedStop !== undefined && emit('removeStop', selectedStop)"
        >
          Remove stop
        </button>
      </div>
    </div>
    <div v-if="open" class="chart-body">
      <ChartCanvas
        :chart="chart"
        :view="view"
        :markers="markers"
        :route="route"
        :waypoint-line="waypointLine"
        :selected-stop="selectedStop"
        :editable-stops="!movingStop"
        labels
        grid
        pannable
        label="North-up chart. Arrow keys pan. Enter marks a waypoint. Shift Enter adds a stop."
        @pick="pick"
        @select-stop="selectStop"
        @move-stop="(index, pos) => emit('moveStop', index, pos)"
        @pan="pan"
        @zoom="zoomAt"
      />
      <div class="chart-scale">
        <span>{{ scale.nm }} nm</span>
        <span class="chart-scale-bar" :style="{ width: `${scale.percent}%` }" aria-hidden="true"></span>
      </div>
    </div>
    <p class="chart-notice" role="status">{{ notice }}</p>
    <ul v-if="route?.warningLegs.length" class="chart-warnings" aria-label="Route warnings" aria-live="polite">
      <li v-for="leg in route.warningLegs" :key="leg">Leg {{ leg + 1 }} crosses shoal water</li>
    </ul>
    <footer class="chart-foot">
      <span v-if="movingStop">Choose the new position. Arrow keys pan and Enter places the stop.</span>
      <span v-else-if="addStop">Choose water to add a stop. {{ count }} of {{ MAX_ROUTE_STOPS }} stops.</span>
      <span v-else>Click or Enter to mark a waypoint. Hold Shift to add a stop.</span>
      <div class="chart-key" role="group" aria-label="Chart legend">
        <span><span class="key-ship" aria-hidden="true">▲</span> Your ship</span>
        <span><span aria-hidden="true">△</span> Traffic</span>
        <span><span aria-hidden="true">⚑</span> Pirate patrol</span>
        <span><span aria-hidden="true">⚓︎</span> Harbour</span>
        <span><span aria-hidden="true">◇</span> Waypoint</span>
        <span v-if="hasFishingGrounds"><span class="key-fishing" aria-hidden="true"></span> Fishing ground</span>
      </div>
    </footer>
  </dialog>
</template>

<style scoped>
.chart-panel {
  --frame-side: min(91vw, 100dvh - 14em, 52em);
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
.chart-toolbar,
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
.chart-toolbar {
  margin-bottom: 0.55em;
}
.chart-controls button,
.chart-controls select {
  min-height: 2.45em;
}
.chart-controls select {
  font: inherit;
  color: #ffda98;
  background: #1c2831;
  border: 1px solid #b99661;
  border-radius: 0.3em;
}
.chart-controls button[aria-pressed='true'] {
  color: #1c2831;
  background: #ffda98;
}
.chart-warnings {
  margin: 0.5em 0 0;
  padding-inline-start: 1.3em;
  color: #ffda98;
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
  display: flex;
  flex-wrap: wrap;
  gap: 0.2em 0.7em;
  color: #ffda98;
}
.key-fishing {
  display: inline-block;
  vertical-align: -0.07em;
  width: 0.85em;
  height: 0.85em;
  border: 1px solid v-bind('CHART_COLOURS.fishing');
  border-radius: 50%;
  background: repeating-linear-gradient(135deg, #d7d1ad 0 2px, v-bind('CHART_COLOURS.fishing') 2px 3px);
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
