<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { ChartData, Vec2 } from '@aos/contracts';
import { drawChart, rescueAt, snapToChartSymbol, type ChartMarker, type ChartRoute } from './chart';
import { canvasToWorld, worldToCanvas, type ChartView } from './chartView';
import { PointerGesture, type AnchoredZoom } from './pointerGesture';

const props = defineProps<{
  chart: ChartData;
  view: ChartView;
  markers: ReadonlyArray<ChartMarker>;
  waypointLine?: readonly Vec2[];
  route?: ChartRoute;
  selectedStop?: number;
  editableStops?: boolean;
  labels?: boolean;
  grid?: boolean;
  pannable?: boolean;
  label: string;
}>();

const symbolDescription = computed(() => {
  const ports = props.chart.places.filter((p) => p.kind === 'port').map((p) => p.name);
  const grounds = props.chart.places.filter((p) => p.kind === 'fishing-ground').map((p) => p.name);
  const description = [];
  if (ports.length) description.push(`Offshore anchors mark the approaches to ${ports.join(' and ')}.`);
  if (grounds.length)
    description.push(`Fish symbols mark ${grounds.join(' and ')}. Hatched circles show where to cast.`);
  for (const place of props.chart.places) {
    if (place.kind === 'port' && place.owner) description.push(`${place.owner} control ${place.name}.`);
    if (place.kind === 'patrol') description.push(`A pennant marks the ${place.name} area, radius ${place.radiusM} m.`);
    if (place.kind === 'distress')
      description.push(
        `A red and ivory quartered flag marks ${place.name} in distress. Select it to mark the rescue site. Circle radius ${place.radiusM} m.`,
      );
  }
  return description.join(' ') || undefined;
});

const emit = defineEmits<{
  pick: [pos: Vec2, append: boolean];
  selectStop: [index: number];
  moveStop: [index: number, pos: Vec2];
  pan: [dx: number, dy: number, width: number, height: number];
  zoom: [zoom: AnchoredZoom, width: number, height: number];
}>();
const canvas = ref<HTMLCanvasElement | null>(null);
const target = ref({ x: 0, y: 0 });
let observer: ResizeObserver | null = null;
let repaint = 0;
const gesture = new PointerGesture();
let stop: number | null = null;
let flag: ReturnType<typeof drawChart>;
let pressedFlag: Vec2 | undefined;
const preview = ref<{ index: number; pos: Vec2 } | null>(null);

function paint(): void {
  const el = canvas.value;
  const ctx = el?.getContext('2d');
  if (!el || !ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const { width, height } = el.getBoundingClientRect();
  if (!width || !height) return;
  const w = Math.max(1, Math.round(width * dpr));
  const h = Math.max(1, Math.round(height * dpr));
  if (el.width !== w || el.height !== h) {
    el.width = w;
    el.height = h;
  }
  const route = props.route;
  const move = preview.value;
  flag = drawChart(ctx, props.chart, props.view, props.markers, {
    width,
    height,
    labels: props.labels ?? true,
    grid: props.grid ?? false,
    ...(props.waypointLine ? { waypointLine: props.waypointLine } : {}),
    ...(route
      ? { route: move ? { ...route, stops: route.stops.map((p, i) => (i === move.index ? move.pos : p)) } : route }
      : {}),
    ...(props.selectedStop === undefined ? {} : { selectedStop: props.selectedStop }),
  });
}

function schedulePaint(): void {
  if (repaint) return;
  repaint = requestAnimationFrame(() => {
    repaint = 0;
    paint();
  });
}

function atPointer(event: MouseEvent, box: DOMRect): Vec2 {
  return canvasToWorld(event.clientX - box.left, event.clientY - box.top, props.view, box.width, box.height);
}

function stopAt(event: MouseEvent, box: DOMRect): number | null {
  let nearest: number | null = null;
  let distance = 18;
  props.route?.stops.forEach((stop, i) => {
    const point = worldToCanvas(stop, props.view, box.width, box.height);
    const d = Math.hypot(event.clientX - box.left - point.x, event.clientY - box.top - point.y);
    if (d < distance) {
      nearest = i;
      distance = d;
    }
  });
  return nearest;
}

function pointerDown(event: PointerEvent): void {
  const el = canvas.value;
  if (!el) return;
  const start = gesture.start(event);
  if (!start) return;
  const box = el.getBoundingClientRect();
  // Traffic can move the flag between press and release. A tap follows the original mark.
  pressedFlag = start === 'press' ? rescueAt(flag, event.clientX - box.left, event.clientY - box.top) : undefined;
  stop = start === 'press' && !pressedFlag && props.editableStops && !event.shiftKey ? stopAt(event, box) : null;
  preview.value = null;
  el.setPointerCapture(event.pointerId);
}

function pointerMove(event: PointerEvent): void {
  const el = canvas.value;
  if (!el) return;
  if (event.buttons === 0) {
    endDrag(event);
    return;
  }
  const motion = gesture.move(event);
  if (!motion) return;
  const box = el.getBoundingClientRect();
  if (motion.kind === 'pinch') {
    const { factor, from, to } = motion.zoom;
    emit(
      'zoom',
      { factor, from: { x: from.x - box.left, y: from.y - box.top }, to: { x: to.x - box.left, y: to.y - box.top } },
      box.width,
      box.height,
    );
  } else if (stop !== null) {
    if (!preview.value) emit('selectStop', stop);
    preview.value = { index: stop, pos: atPointer(event, box) };
  } else if (props.pannable) {
    emit('pan', motion.dx, motion.dy, box.width, box.height);
  }
}

function endDrag(event: PointerEvent): void {
  const result = gesture.end(event, event.type !== 'pointerup');
  if (!result) return;
  const box = canvas.value?.getBoundingClientRect();
  if (result === 'tap' && box) {
    if (flag && pressedFlag) emit('pick', pressedFlag, event.shiftKey);
    else if (stop === null) {
      const ctx = canvas.value?.getContext('2d');
      const tap = atPointer(event, box);
      const pos = ctx
        ? snapToChartSymbol(tap, props.chart.places, props.view, box.width, props.labels ?? true, ctx)
        : tap;
      emit('pick', pos, event.shiftKey);
    } else emit('selectStop', stop);
  } else if (result === 'drag' && box && preview.value) {
    emit('moveStop', preview.value.index, atPointer(event, box));
  }
  stop = null;
  pressedFlag = undefined;
  preview.value = null;
}

function wheel(event: WheelEvent): void {
  const box = canvas.value?.getBoundingClientRect();
  if (!box || event.deltaY === 0) return;
  event.preventDefault();
  const anchor = { x: event.clientX - box.left, y: event.clientY - box.top };
  const factor = event.ctrlKey ? Math.exp(event.deltaY * 0.01) : event.deltaY < 0 ? 0.8 : 1.25;
  emit('zoom', { factor, from: anchor, to: anchor }, box.width, box.height);
}

const arrows: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

function keydown(event: KeyboardEvent): void {
  const box = canvas.value?.getBoundingClientRect();
  if (!box || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) {
      const x = box.width * (0.5 + target.value.x);
      const y = box.height * (0.5 + target.value.y);
      const pos = rescueAt(flag, x, y) ?? canvasToWorld(x, y, props.view, box.width, box.height);
      emit('pick', pos, event.shiftKey);
    }
    return;
  }
  const direction = arrows[event.key];
  if (!direction) return;
  event.preventDefault();
  event.stopPropagation();
  const [dx, dy] = direction;
  if (props.pannable) {
    emit('pan', -dx * box.width * 0.13, -dy * box.height * 0.13, box.width, box.height);
  } else {
    const x = target.value.x + dx * 0.1;
    const y = target.value.y + dy * 0.1;
    if (Math.hypot(x, y) <= 0.41) target.value = { x, y };
  }
}

onMounted(() => {
  observer = new ResizeObserver(schedulePaint);
  if (canvas.value) observer.observe(canvas.value);
  schedulePaint();
});
onBeforeUnmount(() => {
  observer?.disconnect();
  cancelAnimationFrame(repaint);
});
watch(
  () => [
    props.view,
    props.chart,
    props.markers,
    props.waypointLine,
    props.route,
    props.selectedStop,
    props.labels,
    props.grid,
    preview.value,
  ],
  schedulePaint,
);
</script>

<template>
  <div class="chart-surface">
    <canvas
      ref="canvas"
      class="chart-canvas"
      :class="{ pannable }"
      role="application"
      tabindex="0"
      :aria-label="label"
      :aria-description="symbolDescription"
      @pointerdown="pointerDown"
      @pointermove="pointerMove"
      @pointerup="endDrag"
      @pointercancel="endDrag"
      @lostpointercapture="endDrag"
      @wheel="wheel"
      @keydown="keydown"
      @blur="target = { x: 0, y: 0 }"
    />
    <span class="target" aria-hidden="true" :style="{ left: `${50 + target.x * 100}%`, top: `${50 + target.y * 100}%` }"
      >+</span
    >
  </div>
</template>

<style scoped>
.chart-surface {
  position: relative;
  width: 100%;
  height: 100%;
}
.chart-canvas {
  width: 100%;
  height: 100%;
  display: block;
  cursor: crosshair;
  border-radius: var(--chart-radius, 0);
  touch-action: none;
}
.chart-canvas.pannable:active {
  cursor: grabbing;
}
.chart-canvas:focus-visible {
  outline: 3px solid #fff4ca;
  outline-offset: -5px;
}
.target {
  display: none;
  position: absolute;
  transform: translate(-50%, -50%);
  pointer-events: none;
  color: #fff;
  text-shadow:
    0 0 2px #000,
    0 0 5px #000;
  font:
    800 24px/1 system-ui,
    sans-serif;
}
.chart-canvas:focus-visible + .target {
  display: block;
}
</style>
