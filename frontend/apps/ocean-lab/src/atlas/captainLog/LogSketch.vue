<script setup lang="ts">
/** One of the log's pen drawings. The page that shows it holds one `#log-hatch` pattern (LogInk.vue). */
import { computed } from 'vue';
import { creatures, sketches, type Layer } from './sketches';

const props = defineProps<{ name: string; faded?: boolean }>();
const layers = computed<readonly Layer[]>(
  () => creatures[props.name] ?? sketches[props.name as keyof typeof sketches] ?? sketches.port,
);
const sky = Array.from({ length: 9 }, (_, i) => `M${14 - i * 0.6 + (i % 2) * 3} ${8 + i * 5}h${92 - (i % 3) * 4}`).join(
  '',
);
const sea = 'M4 65h112M10 69h46M64 69h48M20 73h30M58 73h38M34 77h40';
</script>

<template>
  <svg class="sketch" :class="{ faded }" viewBox="0 0 120 80" aria-hidden="true">
    <path class="sky" :d="sky" />
    <path v-for="([ink, d], i) in layers" :key="i" :class="ink" :d="d" />
    <path class="line" :d="sea" />
  </svg>
</template>

<style scoped>
.sketch {
  --pen: #2a1c10;
  display: block;
  width: 100%;
  aspect-ratio: 3 / 2;
  background: #f1e3c2;
}
path {
  stroke-linejoin: round;
  stroke-linecap: round;
}
.paper {
  fill: #f8eed6;
  stroke: var(--pen);
}
.hatch {
  fill: url(#log-hatch);
}
.ink {
  fill: var(--pen);
}
.line,
.sky {
  fill: none;
  stroke: var(--pen);
  stroke-width: 0.9;
}
.sky {
  stroke-width: 0.35;
  opacity: 0.35;
}
.faded {
  --pen: #8a7452;
  opacity: 0.55;
}
</style>
