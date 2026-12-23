<script setup lang="ts">
/** A path's pennant: dyed once its first honour is held, with a gold star for each. */
import type { PathId } from './logRules';

defineProps<{ path: PathId; level: number; of: number }>();
const dye: Record<PathId, string> = {
  chapter: '#7b2d20',
  trader: '#94651a',
  explorer: '#1f5f69',
  fisher: '#2d6a52',
  merchants: '#2f4f86',
  pirate: '#26211f',
};
const emblem: Record<PathId, string> = {
  chapter: 'M0-10.500a2.300 2.300 0 1 0 .1 0ZM0-6V9M-5-2.500H5M-8 2.500C-7 7-4 9 0 9.500 4 9 7 7 8 2.500',
  trader: 'M0-10V8M-8-7H8M-8-7-11 2H-5ZM8-7 5 2H11ZM-4 8H4M-11 2C-10 5-6 5-5 2M5 2C6 5 10 5 11 2',
  explorer:
    'M0-11 2.500-2.500 11 0 2.500 2.500 0 11-2.500 2.500-11 0-2.500-2.500ZM-6-6-2.500-2.500M6-6 2.500-2.500M6 6 2.500 2.500M-6 6-2.500 2.500',
  fisher: 'M-9 0C-5-7 3-7 7 0 3 7-5 7-9 0ZM7 0 12-4.500V4.500ZM-5-1.200a.8.8 0 1 0 .1 0M-1-3.500C1-1 1 1-1 3.500',
  merchants:
    'M-4-6H4L6 6H-6ZM-6 9H6M-2.500-6V-9H2.500V-6M0-3C2 0 2 2 0 3-2 2-2 0 0-3M-10-4-7-3M10-4 7-3M-10 4-7 3M10 4 7 3',
  pirate:
    'M-6-2C-6-12 6-12 6-2 6 0 4 1 4 2V5H-4V2C-4 1-6 0-6-2ZM-2.600-3a1.300 1.300 0 1 0 .1 0M2.600-3a1.300 1.300 0 1 0 .1 0M-10 5 10 11M10 5-10 11',
};
</script>

<template>
  <svg
    class="pennant"
    viewBox="0 0 124 52"
    aria-hidden="true"
    :class="{ bare: !level }"
    :style="{ '--dye': dye[path] }"
  >
    <path class="staff" d="M8 3V50" />
    <path class="cloth" d="M9 6C32 0 58 12 118 7L98 24 118 41C58 46 32 34 9 40Z" />
    <path v-if="level" class="hem" d="M13 9.500C34 4 60 15 108 11M13 36.500C34 31 60 42 108 37.500" />
    <path class="emblem" :d="emblem[path]" transform="translate(32 22.500)" />
    <path
      v-for="n in of"
      :key="n"
      class="star"
      :class="{ held: n <= level }"
      :transform="`translate(${44 + n * 15} 24.500)`"
      d="M0-5.500 1.500-1.800 5.400-1.600 2.400.9 3.400 4.700 0 2.600-3.400 4.700-2.400.9-5.400-1.600-1.500-1.800Z"
    />
  </svg>
</template>

<style scoped>
.pennant {
  display: block;
  width: 100%;
}
path {
  fill: none;
  stroke-linejoin: round;
  stroke-linecap: round;
}
.staff {
  stroke: #6b481c;
  stroke-width: 3;
}
.cloth {
  fill: var(--dye);
  stroke: #2a1c10;
}
.hem {
  stroke: #f3d592;
  opacity: 0.7;
}
.emblem {
  stroke: #f8e6bb;
  stroke-width: 1.5;
}
.star {
  stroke: #f3d592;
}
.star.held {
  fill: #f3d592;
}
.bare {
  opacity: 0.55;
}
.bare :is(.emblem, .star) {
  stroke: #6b5638;
}
.bare .cloth {
  fill: none;
  stroke-dasharray: 3 2.5;
}
</style>
