<script setup lang="ts">
/** How far a mission reaches: a drawn sign, always with its words (quest/reach.ts). */
import { reachName, reachShort, type Reach } from './reach';

defineProps<{ reach: Reach; short?: boolean }>();
const signs: Record<Reach, string> = {
  // One figure, two sails side by side, a town wall with its tower.
  self: 'M12 4a4 4 0 1 0 .01 0M4.500 20.500c0-5 3-7.500 7.500-7.500s7.500 2.500 7.500 7.500Z',
  crews:
    'M8 2v13H2.500C6 12 7.500 7.500 8 2ZM9.500 4.500c4 3 5 7 4.500 10.500H9.500ZM17 6v9h5.500C22 11.500 20 8 17 6ZM2 17h20l-3 4.500H5Z',
  town: 'M3 20.500V11h3V8.500h3V4.500h1.800v1.700h2.400V4.500H15v4h3V11h3v9.500h-6.500V16a2.500 2.500 0 0 0-5 0v4.500Z',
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
