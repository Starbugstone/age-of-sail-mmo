<script setup lang="ts">
import type { OutpostNews } from './outpostStores';

/**
 * Whether a place that takes provisions was short of them when last seen: a sack, then "!" for
 * short and a tick for well stocked. Decorative: the mark's title and the place card say it in words.
 */
defineProps<{ state: OutpostNews['state'] }>();
</script>
<template>
  <svg class="needs" :class="state" viewBox="0 0 14 14" aria-hidden="true">
    <circle cx="7" cy="7" r="6.4" />
    <path v-if="state === 'short'" d="M7 3v4.6M7 10v.6" />
    <path v-else-if="state === 'stocked'" d="m4 7.3 2.1 2.2L10.2 5" />
    <path
      v-else
      class="sack"
      d="M5.2 3.2h3.6L8 4.7c2 1 2.8 2.7 2.8 4C10.8 10.2 9.8 11 7 11S3.2 10.2 3.2 8.7c0-1.3.8-3 2.8-4Z"
    />
  </svg>
</template>
<style scoped>
.needs {
  flex: none;
  width: 14px;
  height: 14px;
  fill: var(--m-text);
  stroke: #4a3a22;
  stroke-width: 1.2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.needs path {
  fill: none;
  stroke-width: 1.8;
}
.needs .sack {
  fill: #4a3a22;
  stroke: none;
}
.needs.short {
  fill: #a13d1c;
  stroke: var(--m-text);
}
.needs.stocked {
  fill: var(--m-ink);
  stroke: var(--m-text);
}
</style>
