<script setup lang="ts">
/** Ties a mark that had to stand aside to its true place on the chart. */
defineProps<{ x: number; y: number; left: number; top: number }>();
</script>

<template>
  <svg class="tie" aria-hidden="true">
    <line :x1="x" :y1="y" :x2="left" :y2="top" />
    <circle :cx="x" :cy="y" r="5" />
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
circle {
  fill: var(--tie, #c8321f);
  stroke: #fff1bc;
  stroke-width: 2;
}
</style>
