<script setup lang="ts">
import { computed } from 'vue';
import { beaufort, compassPoint } from '@aos/contracts';

const props = defineProps<{
  headingRad: number;
  windFromRad: number;
  windSpeedMs: number;
}>();

const deg = (r: number): number => (r * 180) / Math.PI;
// Rose rotates so the ship's heading is at the top; the wind arrow points where the wind blows TO.
const roseRotation = computed(() => -deg(props.headingRad));
const windRotation = computed(() => deg(props.windFromRad) + 180);
const windLabel = computed(() => `Wind ${compassPoint(props.windFromRad)} · Force ${beaufort(props.windSpeedMs)}`);
</script>

<template>
  <div class="compass" :aria-label="`Heading ${compassPoint(headingRad)}. ${windLabel}`" role="img">
    <svg viewBox="-50 -50 100 100" aria-hidden="true">
      <circle r="47" class="ring" />
      <g :transform="`rotate(${roseRotation})`">
        <polygon points="0,-40 5,0 0,6 -5,0" class="north" />
        <polygon points="0,40 5,0 0,-6 -5,0" class="south" />
        <polygon points="40,0 0,4 -6,0 0,-4" class="ew" />
        <polygon points="-40,0 0,4 6,0 0,-4" class="ew" />
        <text y="-31" class="pt">N</text>
        <text y="38" class="pt">S</text>
        <text x="34" y="4" class="pt">E</text>
        <text x="-34" y="4" class="pt">W</text>
        <g :transform="`rotate(${windRotation})`">
          <line y1="22" y2="-22" class="wind" />
          <polyline points="-6,-14 0,-24 6,-14" class="wind" />
        </g>
      </g>
      <polygon points="0,-49 -4,-42 4,-42" class="lubber" />
    </svg>
    <div class="label">{{ windLabel }}</div>
  </div>
</template>

<style scoped>
.compass {
  width: 132px;
  text-align: center;
}
svg {
  width: 120px;
  height: 120px;
  filter: drop-shadow(0 2px 3px rgb(0 0 0 / 45%));
}
.ring {
  fill: #e9ddbf;
  stroke: #8a6a2e;
  stroke-width: 3;
}
.north {
  fill: #8e2f22;
}
.south,
.ew {
  fill: #3b2a1a;
}
.pt {
  font:
    700 9px Georgia,
    serif;
  fill: #3b2a1a;
  text-anchor: middle;
}
.wind {
  stroke: #173e59;
  stroke-width: 3;
  fill: none;
  stroke-linecap: round;
}
.lubber {
  fill: #dab075;
  stroke: #3b2a1a;
  stroke-width: 1;
}
.label {
  margin-top: 2px;
  font:
    600 13px Georgia,
    serif;
  color: #f4ecd8;
  text-shadow: 0 1px 2px #000;
}
</style>
