<script setup lang="ts">
/** How far a mission reaches: a drawn sign, always with its words (quest/reach.ts). */
import { reachName, reachShort, type Reach } from './reach';

defineProps<{ reach: Reach; short?: boolean }>();
const signs: Record<Reach, string> = {
  // One figure, a town wall with its tower, the rose of the whole chart.
  self: 'M12 4a4 4 0 1 0 .01 0M4.500 20.500c0-5 3-7.500 7.500-7.500s7.500 2.500 7.500 7.500Z',
  town: 'M3 20.500V11h3V8.500h3V4.500h1.800v1.700h2.400V4.500H15v4h3V11h3v9.500h-6.500V16a2.500 2.500 0 0 0-5 0v4.500Z',
  sea: 'M12 1.500 14.300 9.700 22.500 12l-8.200 2.300L12 22.500 9.700 14.300 1.500 12l8.200-2.300ZM5 5l4 2.500L7.500 9ZM19 5l-2.500 4L15 7.500ZM19 19l-4-2.500 1.500-1.500ZM5 19l2.500-4L9 16.500Z',
};
</script>

<template>
  <span class="reach" :data-reach="reach"
    ><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="signs[reach]" /></svg
    >{{ short ? reachShort[reach] : reachName[reach] }}</span
  >
</template>

<style scoped>
.reach {
  display: inline-flex;
  align-items: baseline;
  gap: 0.35em;
  font-weight: 700;
  white-space: nowrap;
}
svg {
  flex: none;
  align-self: center;
  width: 1.2em;
  height: 1.2em;
  fill: currentColor;
}
</style>
