<script setup lang="ts">
/** One of the stories' engravings. Its hatches are its own, so it needs no `LogInk` beside it. */
import { computed, useId } from 'vue';
import { marksOf, scenes, seaLines, skyLines } from './storyArt';

const props = defineProps<{ name: string }>();
const id = useId();
const scene = computed(() => scenes[props.name] ?? scenes['quay-figure']!);
const set = computed(() =>
  scene.value.set.map(([prop, x, y, scale = 1]) => ({
    marks: marksOf(prop),
    place: `translate(${x} ${y}) scale(${scale} ${Math.abs(scale)})`,
  })),
);
</script>

<template>
  <svg class="engraving" :class="scene.sky" viewBox="0 0 320 200" aria-hidden="true">
    <defs>
      <pattern :id="id + 'a'" width="2.6" height="2.6" patternUnits="userSpaceOnUse" patternTransform="rotate(52)">
        <path d="M0 1.3h2.6" stroke="#2a1c10" stroke-width=".7" />
      </pattern>
      <pattern :id="id + 'b'" width="2.2" height="2.2" patternUnits="userSpaceOnUse" patternTransform="rotate(38)">
        <path d="M0 1.1h2.2M1.1 0v2.200" stroke="#2a1c10" stroke-width=".72" />
      </pattern>
      <radialGradient :id="id + 'v'" cx=".5" cy=".46" r=".72">
        <stop offset=".62" stop-color="#6e4a1c" stop-opacity="0" />
        <stop offset="1" stop-color="#4a2d10" stop-opacity=".42" />
      </radialGradient>
    </defs>
    <path class="sky" :d="skyLines(scene)" />
    <template v-if="scene.sea">
      <rect class="water" x="0" :y="scene.sea" width="320" :height="200 - scene.sea" />
      <path class="sea" :d="seaLines(scene.sea)" />
    </template>
    <g v-for="(prop, i) in set" :key="i" :transform="prop.place">
      <path
        v-for="([ink, d], j) in prop.marks"
        :key="j"
        :class="ink"
        :d="d"
        :fill="ink === 'shade' ? `url(#${id}a)` : ink === 'dark' ? `url(#${id}b)` : undefined"
      />
    </g>
    <rect width="320" height="200" :fill="`url(#${id}v)`" />
    <path class="border" d="M4 4H316V196H4Z" />
  </svg>
</template>

<style scoped>
.engraving {
  --pen: #2a1c10;
  --sheet: #f3e6c6;
  display: block;
  width: 100%;
  aspect-ratio: 8 / 5;
  background: var(--sheet);
}
path {
  stroke: var(--pen);
  stroke-linecap: round;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
}
.paper {
  fill: #faf1da;
  stroke-width: 1.1;
}
.shade,
.dark {
  stroke: none;
}
.dark {
  background: none;
}
.ink {
  fill: var(--pen);
  stroke-width: 0.5;
}
.line {
  fill: none;
  stroke-width: 1.15;
}
.fine {
  fill: none;
  stroke-width: 0.6;
  opacity: 0.8;
}
.glow {
  fill: #fffbe9;
  stroke: none;
}
.sky,
.sea {
  fill: none;
  stroke-width: 0.55;
  opacity: 0.5;
}
.sea {
  opacity: 0.75;
}
.water {
  fill: var(--sheet);
}
.night {
  --sheet: #dccba3;
}
.night .sky {
  stroke-width: 1;
  opacity: 0.85;
}
.night .sea {
  stroke-width: 0.9;
}
.dusk .sky {
  stroke-width: 0.8;
  opacity: 0.6;
}
.room .sky {
  opacity: 0.32;
}
.border {
  fill: none;
  stroke-width: 1.4;
}
</style>
