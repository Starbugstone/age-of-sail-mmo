<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { ChartData, Vec2 } from '@aos/contracts';
import { drawChart, type ChartMarker } from './chart';
import { canvasToWorld, type ChartView } from './chartView';

const props = defineProps<{
  chart: ChartData;
  view: ChartView;
  markers: ReadonlyArray<ChartMarker>;
  route?: ReadonlyArray<Vec2>;
  labels?: boolean;
  grid?: boolean;
  pannable?: boolean;
  /** Redraw counter: repaint on a HUD tick or when the canvas size changes. */
  tick: number;
  label: string;
}>();

const emit = defineEmits<{
  pick: [pos: Vec2];
  pan: [dx: number, dy: number, width: number, height: number];
  zoom: [factor: number, x: number, y: number, width: number, height: number];
}>();
const canvas = ref<HTMLCanvasElement | null>(null);
const target = ref({ x: 0, y: 0 });
let paintedView = props.view;
let observer: ResizeObserver | null = null;
let drag: { id: number; x: number; y: number; moved: boolean } | null = null;

function paint(): void {
  const el = canvas.value;
  const ctx = el?.getContext('2d');
  if (!el || !ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(el.clientWidth * dpr);
  const h = Math.round(el.clientHeight * dpr);
  if (!w || !h) return;
  if (el.width !== w || el.height !== h) {
    el.width = w;
    el.height = h;
  }
  paintedView = props.view;
  drawChart(ctx, props.chart, paintedView, props.markers, {
    dpr,
    labels: props.labels ?? true,
    grid: props.grid ?? false,
    ...(props.route ? { route: props.route } : {}),
  });
}

function pick(x: number, y: number, box: DOMRect): void {
  emit('pick', canvasToWorld(x, y, paintedView, box.width, box.height));
}

function pointerDown(event: PointerEvent): void {
  if (!event.isPrimary || event.button !== 0 || !props.pannable || !canvas.value) return;
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
  canvas.value.setPointerCapture(event.pointerId);
}

function pointerMove(event: PointerEvent): void {
  if (drag?.id !== event.pointerId || !canvas.value) return;
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < 6) return;
  const { width, height } = canvas.value.getBoundingClientRect();
  emit('pan', dx, dy, width, height);
  Object.assign(drag, { x: event.clientX, y: event.clientY, moved: true });
}

function pointerCancel(): void {
  drag = null;
}

function click(event: MouseEvent): void {
  const box = canvas.value?.getBoundingClientRect();
  if (event.detail > 0 && box && !drag?.moved) pick(event.clientX - box.left, event.clientY - box.top, box);
  drag = null;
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
    if (!event.repeat) pick(box.width * (0.5 + target.value.x), box.height * (0.5 + target.value.y), box);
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
  observer = new ResizeObserver(paint);
  if (canvas.value) observer.observe(canvas.value);
});
onBeforeUnmount(() => observer?.disconnect());
watch(() => props.tick, paint);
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
      @click="click"
      @pointerdown="pointerDown"
      @pointermove="pointerMove"
      @pointercancel="pointerCancel"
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
