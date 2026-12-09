<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { ChartData, Vec2 } from '@aos/contracts';
import { drawChart, type ChartMarker, type ChartRoute } from './chart';
import { canvasToWorld, worldToCanvas, type ChartView } from './chartView';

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
  if (ports.length) description.push(`Harbour anchor symbols mark ${ports.join(' and ')}.`);
  if (grounds.length) description.push(`Hatched circles mark ${grounds.join(' and ')} fishing grounds.`);
  return description.join(' ') || undefined;
});

const emit = defineEmits<{
  pick: [pos: Vec2, append: boolean];
  selectStop: [index: number];
  moveStop: [index: number, pos: Vec2];
  pan: [dx: number, dy: number, width: number, height: number];
  zoom: [factor: number, x: number, y: number, width: number, height: number];
}>();
const canvas = ref<HTMLCanvasElement | null>(null);
const target = ref({ x: 0, y: 0 });
let observer: ResizeObserver | null = null;
let repaint = 0;
let drag: { id: number; x: number; y: number; moved: boolean; stop: number | null } | null = null;
const preview = ref<{ index: number; pos: Vec2 } | null>(null);
let suppressClick = false;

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
  drawChart(ctx, props.chart, props.view, props.markers, {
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
  if (!event.isPrimary || event.button !== 0) return;
  suppressClick = false;
  const el = canvas.value;
  if (!props.pannable || !el) return;
  const stop = props.editableStops && !event.shiftKey ? stopAt(event, el.getBoundingClientRect()) : null;
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, stop };
  el.setPointerCapture(event.pointerId);
}

function pointerMove(event: PointerEvent): void {
  if (drag?.id !== event.pointerId || !canvas.value) return;
  if (event.buttons === 0) {
    endDrag(event);
    return;
  }
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < 6) return;
  const box = canvas.value.getBoundingClientRect();
  if (drag.stop === null) emit('pan', dx, dy, box.width, box.height);
  else {
    if (!drag.moved) emit('selectStop', drag.stop);
    preview.value = { index: drag.stop, pos: atPointer(event, box) };
  }
  Object.assign(drag, { x: event.clientX, y: event.clientY, moved: true });
}

function endDrag(event: PointerEvent): void {
  if (drag?.id !== event.pointerId) return;
  const stop = drag.stop;
  suppressClick = drag.moved;
  if (event.type === 'pointerup' && stop !== null) {
    if (drag.moved && canvas.value) emit('moveStop', stop, atPointer(event, canvas.value.getBoundingClientRect()));
    else emit('selectStop', stop);
    suppressClick = true;
  }
  drag = null;
  preview.value = null;
}

function click(event: MouseEvent): void {
  const box = canvas.value?.getBoundingClientRect();
  if (event.detail > 0 && box && !suppressClick) emit('pick', atPointer(event, box), event.shiftKey);
}

function wheel(event: WheelEvent): void {
  const box = canvas.value?.getBoundingClientRect();
  if (!props.pannable || !box || event.deltaY === 0) return;
  event.preventDefault();
  emit('zoom', event.deltaY < 0 ? 0.8 : 1.25, event.clientX - box.left, event.clientY - box.top, box.width, box.height);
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
      const pos = canvasToWorld(
        box.width * (0.5 + target.value.x),
        box.height * (0.5 + target.value.y),
        props.view,
        box.width,
        box.height,
      );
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
      @click="click"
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
}
.chart-canvas.pannable {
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
