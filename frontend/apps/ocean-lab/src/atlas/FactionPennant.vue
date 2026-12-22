<script setup lang="ts">
import type { Side } from './fleetStanding';

/** One outline per side, so the shape alone tells them apart: a crossed ensign, a bare pennant, a torn black flag. */
defineProps<{ side?: Side }>();
</script>

<template>
  <svg class="pennant" :data-side="side" viewBox="0 0 24 24" aria-hidden="true">
    <path class="staff" d="M4 2v20" />
    <template v-if="side === 'Merchants'">
      <path class="cloth" d="M4 4h17v11H4Z" />
      <path class="mark" d="M4 9.5h17M10 4v11" />
    </template>
    <template v-else-if="side === 'Pirates'">
      <path class="cloth" d="M4 3.5h18l-4 3 4 3-4 3 4 3.5H4Z" />
      <circle class="skull" cx="11" cy="7.6" r="2.5" />
      <path class="mark" d="m7.6 14 6.8-3.4M7.6 10.6l6.8 3.4" />
    </template>
    <path v-else-if="side" class="cloth bare" d="M4 4.5 21 9.5 4 14.5" />
    <path v-else class="cloth waiting" d="M4 4h16v11H4Z" />
  </svg>
</template>

<style scoped>
.pennant {
  flex: none;
  width: 24px;
  height: 24px;
  fill: none;
  stroke: #efdbb7;
  stroke-width: 1.6;
  stroke-linejoin: round;
  stroke-linecap: round;
}
.staff {
  stroke: #d5b275;
}
[data-side='Merchants'] .cloth {
  fill: #2f7568;
  stroke: #a5e3d4;
}
[data-side='Merchants'] .mark {
  stroke: #e9fff8;
}
[data-side='Pirates'] .cloth {
  fill: #230f10;
  stroke: #f5987e;
}
[data-side='Pirates'] .mark {
  stroke: #ffe9df;
  stroke-width: 1.5;
}
.skull {
  fill: #ffe9df;
  stroke: none;
}
.waiting {
  stroke-dasharray: 2 3;
}
</style>
