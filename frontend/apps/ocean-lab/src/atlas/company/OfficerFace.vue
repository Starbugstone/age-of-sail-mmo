<script setup lang="ts">
/** An officer's portrait. The page that shows it holds one `#log-hatch` pattern (captainLog/LogInk.vue). */
import type { OfficerId } from './companyRules';
import { faces } from './faces';

defineProps<{ id: OfficerId; unknown?: boolean }>();
const ground = Array.from({ length: 24 }, (_, i) => `M0 ${2 + i * 4}h80`).join('');
</script>

<template>
  <svg class="portrait" :class="{ unknown }" viewBox="0 0 80 96" aria-hidden="true">
    <clipPath :id="'oval-' + id"><ellipse cx="40" cy="48" rx="36.500" ry="44.500" /></clipPath>
    <ellipse class="ground" cx="40" cy="48" rx="36.500" ry="44.500" />
    <g :clip-path="`url(#oval-${id})`">
      <path class="rule" :d="ground" />
      <path v-for="([ink, d], i) in faces[id]" :key="i" :class="ink" :d="d" />
    </g>
    <ellipse class="rim" cx="40" cy="48" rx="38.500" ry="46.500" />
    <ellipse class="line" cx="40" cy="48" rx="36.500" ry="44.500" />
  </svg>
</template>

<style scoped>
.portrait {
  --pen: #2a1c10;
  display: block;
  width: 100%;
  aspect-ratio: 5 / 6;
}
path {
  stroke-linejoin: round;
  stroke-linecap: round;
}
.ground {
  fill: #ecdcb6;
}
.rule {
  stroke: var(--pen);
  stroke-width: 0.5;
  opacity: 0.32;
}
.paper {
  fill: #f8eed6;
  stroke: var(--pen);
  stroke-width: 0.9;
}
.wash {
  fill: var(--pen);
  opacity: 0.13;
}
.hatch {
  fill: url(#log-hatch);
}
.ink {
  fill: var(--pen);
}
.line,
.rim {
  fill: none;
  stroke: var(--pen);
  stroke-width: 0.8;
}
.rim {
  stroke-width: 0.6;
}
/* Only a shape by the tavern window. */
.unknown :is(.paper, .hatch, .wash) {
  fill: #6f5a3c;
  stroke: #6f5a3c;
  opacity: 1;
}
.unknown path:is(.line, .ink) {
  display: none;
}
</style>
