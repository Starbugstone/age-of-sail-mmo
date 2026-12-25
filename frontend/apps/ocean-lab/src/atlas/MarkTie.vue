<script setup lang="ts">
/** Ties a mark that had to stand aside to its true place on the chart, or points there where controls hide it. */
import { computed } from 'vue';

const props = defineProps<{
  x: number;
  y: number;
  left: number;
  top: number;
  /** Where the chart's own controls begin above that place. */
  foot?: number;
}>();
const end = computed(() => {
  const { x, y, left, top, foot = Infinity } = props;
  if (y <= foot || top >= foot) return { x, y };
  // Right above the place, so it keeps still when the mark gives way to a ship.
  return { x, y: foot, turn: (Math.atan2(foot - top, x - left) * 180) / Math.PI };
});
</script>

<template>
  <svg class="tie" aria-hidden="true">
    <line class="edge" :x1="end.x" :y1="end.y" :x2="left" :y2="top" />
    <line :x1="end.x" :y1="end.y" :x2="left" :y2="top" />
    <path
      v-if="end.turn !== undefined"
      d="M-11-7 0 0-11 7Z"
      :transform="`translate(${end.x} ${end.y}) rotate(${end.turn})`"
    />
    <circle v-else :cx="x" :cy="y" r="5" />
  </svg>
</template>

<style scoped>
.tie {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
line {
  stroke: #21130b;
  stroke-width: 2;
}
.edge {
  stroke: #fff1bc;
  stroke-width: 5;
}
circle,
path {
  fill: var(--tie, #c8321f);
  stroke: #fff1bc;
  stroke-width: 2;
}
</style>
