<script setup lang="ts">
import type { Stage } from './crisisRules';

/** One outline for each stage, so that the shape alone tells them apart: an open triangle, a filled diamond with a cross, a sun, a broken ring. */
defineProps<{ stage: Stage }>();
</script>

<template>
  <svg class="crisis-sign" :data-stage="stage" viewBox="0 0 40 40" aria-hidden="true">
    <template v-if="stage === 'warning'">
      <path class="sign-edge" d="M20 5 36 33H4Z" />
      <path class="sign-ring" d="M20 5 36 33H4Z" />
      <path class="sign-mark" d="M20 14.5v9M20 28v.2" />
    </template>
    <template v-else-if="stage === 'peak'">
      <path class="sign-edge" d="M20 2 38 20 20 38 2 20Z" />
      <path class="sign-face" d="M20 2 38 20 20 38 2 20Z" />
      <path class="sign-mark" d="M20 11.5v17M11.5 20h17" />
    </template>
    <template v-else-if="stage === 'better'">
      <path class="sign-edge" d="M20 2v36M2 20h36M7.3 7.3l25.4 25.4M32.7 7.3 7.3 32.7" />
      <path class="sign-rays" d="M20 2v36M2 20h36M7.3 7.3l25.4 25.4M32.7 7.3 7.3 32.7" />
      <circle class="sign-face" cx="20" cy="20" r="11.5" />
      <path class="sign-mark" d="m14.5 20.5 4 4 7.5-8.5" />
    </template>
    <template v-else>
      <path class="sign-edge" d="M26 5.2A16 16 0 1 0 35.5 16" />
      <path class="sign-ring" d="M26 5.2A16 16 0 1 0 35.5 16" />
      <path class="sign-mark" d="M12.5 20h15" />
    </template>
  </svg>
</template>

<style scoped>
.crisis-sign {
  --hue: #f4c430;
  flex: none;
  width: 32px;
  height: 32px;
  fill: none;
  stroke-linecap: round;
  stroke-linejoin: round;
  overflow: visible;
}
[data-stage='peak'] {
  --hue: #c8321f;
}
[data-stage='better'] {
  --hue: #2f8a4c;
}
[data-stage='worse'] {
  --hue: #b9a6cf;
}
/* A dark rim holds the shape on paper, a light one on wood would hide it. */
.sign-edge {
  stroke: #21130b;
  stroke-width: 8;
}
.sign-ring {
  stroke: var(--hue);
  stroke-width: 4.5;
}
.sign-rays {
  stroke: #f6cf6a;
  stroke-width: 4;
}
.sign-face {
  fill: var(--hue);
  stroke: #ffe9b4;
  stroke-width: 1.6;
}
.sign-mark {
  stroke: #fff6da;
  stroke-width: 4;
}
[data-stage='warning'] .sign-edge {
  fill: #21130b;
}
[data-stage='worse'] .sign-edge {
  fill: #21130b;
  stroke-width: 8;
}
</style>
