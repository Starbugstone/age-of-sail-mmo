<script setup lang="ts">
/** A small painted likeness of one ornament, for the Ship page. */
import { computed } from 'vue';
import type { Ornament } from './dress';
import { emblemPaths, figurePaths } from './ornamentArt';

const props = defineProps<{ ornament: Ornament }>();
/** The shipwright's colours are linear light. */
const paint = (rgb: unknown) =>
  'rgb(' + (rgb as number[]).map((c) => Math.round(255 * Math.min(1, c) ** (1 / 2.2))).join(' ') + ')';
const look = computed(() => props.ornament.look);
const flag = computed(() => (look.value.colours as number[][] | undefined)?.map(paint) ?? []);
</script>

<template>
  <svg viewBox="0 0 96 64" aria-hidden="true">
    <template v-if="ornament.slot === 'emblem'">
      <path class="cloth" d="M16 5C36 9 60 9 80 5C74 24 76 44 84 59C60 53 36 53 12 59C20 44 22 24 16 5Z" />
      <path :d="emblemPaths[look.pattern as string]" :fill="paint(look.pigment)" fill-rule="evenodd" />
      <path class="seam" d="M31 8C28 26 28 40 26 56M48 8V54M65 8C68 26 68 40 70 56" />
    </template>
    <template v-else-if="ornament.slot === 'lantern'">
      <circle cx="48" cy="34" r="27" :fill="paint(look.rgb)" opacity=".25" />
      <circle cx="48" cy="34" r="17" :fill="paint(look.rgb)" opacity=".4" />
      <path :fill="paint(look.rgb)" d="M38 22H58L55 48H41Z" />
      <path class="iron" d="M36 22 48 9 60 22ZM39 48H57V53H39Z" />
      <path class="seam" d="M44 22 45 48M52 22 51 48M48 9C42 1 54 1 48 9" />
    </template>
    <template v-else-if="ornament.slot === 'trim'">
      <path class="oak" d="M4 10C30 20 66 20 92 8V54H4Z" />
      <path :fill="paint(look.paint)" d="M4 20C30 30 66 30 92 18V36C66 47 30 47 4 38Z" />
      <path class="seam" d="M4 20C30 30 66 30 92 18M4 38C30 47 66 47 92 36M4 46C30 55 66 55 92 45" />
    </template>
    <template v-else-if="ornament.slot === 'pennant'">
      <path class="seam" d="M13 4V62" />
      <path :fill="flag[0]" d="M14 8C34 2 58 16 88 8V46C58 54 34 40 14 46Z" />
      <path
        v-if="look.design === 'horizontal'"
        :fill="flag[1]"
        d="M14 21C34 15 58 29 88 21V33.500C58 41.500 34 27.500 14 33.500Z"
      />
      <path
        v-else-if="look.design === 'vertical'"
        :fill="flag[1]"
        d="M38 7.500C48 9 56 11 63 11V48.500C56 48 48 46 38 44.500Z"
      />
      <path
        v-else-if="look.design === 'saltire'"
        :stroke="flag[1]"
        stroke-width="6"
        fill="none"
        d="M17 11 85 43M17 43 85 11"
      />
      <path v-else-if="look.design === 'lozenge'" :fill="flag[1]" d="M51 13 72 28 51 43 30 28Z" />
      <circle v-else-if="look.design === 'roundel'" cx="50" cy="28" r="11" :fill="flag[1]" />
    </template>
    <template v-else-if="ornament.slot === 'name'">
      <path class="oak" d="M3 20C32 14 64 14 93 20V44C64 38 32 38 3 44Z" />
      <text x="48" y="33" text-anchor="middle" textLength="76" lengthAdjust="spacingAndGlyphs">{{ look.board }}</text>
    </template>
    <path v-else class="gilt" :d="figurePaths[ornament.id.slice('figurehead-'.length)]" />
  </svg>
</template>

<style scoped>
svg {
  display: block;
  width: 100%;
  aspect-ratio: 3 / 2;
  background: linear-gradient(#cfdcd9, #e6dcc0);
}
.cloth {
  fill: #f6ecd2;
  stroke: #6b5335;
}
.seam {
  fill: none;
  stroke: #2a1c10;
  stroke-width: 1.2;
  opacity: 0.55;
}
.iron {
  fill: #2a1c10;
}
.oak {
  fill: #8a5a33;
  stroke: #3b2413;
}
.gilt {
  fill: #c08d3b;
  stroke: #3b2413;
  stroke-width: 1.3;
  stroke-linejoin: round;
}
text {
  fill: #f3cf7e;
  font: 700 12px var(--m-serif, Georgia, serif);
  letter-spacing: 0.04em;
}
</style>
