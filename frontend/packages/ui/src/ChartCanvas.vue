<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { ChartData, Vec2 } from '@aos/contracts';
import { canvasToWorld, drawChart, type ChartMarker, type ChartView } from './chart';

const props = defineProps<{
  chart: ChartData;
  view: ChartView;
  markers: ReadonlyArray<ChartMarker>;
  route?: ReadonlyArray<Vec2>;
  labels?: boolean;
  grid?: boolean;
  /** Redraw counter: bump to repaint without deep-watching large data. */
  tick: number;
  label: string;
}>();

const emit = defineEmits<{ pick: [pos: Vec2] }>();
const canvas = ref<HTMLCanvasElement | null>(null);
let observer: ResizeObserver | null = null;

function paint(): void {
  const el = canvas.value;
  const ctx = el?.getContext('2d');
  if (!el || !ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(el.clientWidth * dpr);
  const h = Math.round(el.clientHeight * dpr);
  if (el.width !== w || el.height !== h) {
    el.width = w;
    el.height = h;
  }
  drawChart(ctx, props.chart, props.view, props.markers, {
    labels: props.labels ?? true,
    grid: props.grid ?? false,
    ...(props.route ? { route: props.route } : {}),
  });
}

function onClick(ev: MouseEvent): void {
  const el = canvas.value;
  if (!el) return;
  const r = el.getBoundingClientRect();
  emit('pick', canvasToWorld(ev.clientX - r.left, ev.clientY - r.top, props.view, r.width, r.height));
}

onMounted(() => {
  paint();
  observer = new ResizeObserver(paint);
  if (canvas.value) observer.observe(canvas.value);
});
onBeforeUnmount(() => observer?.disconnect());
watch(() => props.tick, paint);
</script>

<template>
  <canvas ref="canvas" class="chart-canvas" role="img" :aria-label="label" @click="onClick" />
</template>

<style scoped>
.chart-canvas {
  width: 100%;
  height: 100%;
  display: block;
  cursor: crosshair;
}
</style>
