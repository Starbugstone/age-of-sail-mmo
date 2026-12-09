<script setup lang="ts">
import { computed, useId } from 'vue';
import { beaufort, compassPoint, type ShipRowing } from '@aos/contracts';
import { bearingLabel, noGoSectorPath, pointOfSail, svgBearingRotation, windToBearing } from './navigation';

const props = defineProps<{
  moored?: boolean;
  rowing?: ShipRowing['phase'];
  inIrons?: boolean;
  /** Riding at anchor: the point of sail means nothing, so the line says so instead. */
  atAnchor?: boolean;
  headingRad: number;
  windFromRad: number;
  windSpeedMs: number;
  noGoHalfAngleRad: number;
  waypointBearingRad: number | null;
}>();

const hatchId = useId();
const headingRotation = computed(() => svgBearingRotation(props.headingRad));
const windRotation = computed(() => svgBearingRotation(windToBearing(props.windFromRad)));
const waypointRotation = computed(() =>
  props.waypointBearingRad === null ? null : svgBearingRotation(props.waypointBearingRad),
);
const sector = computed(() => noGoSectorPath(props.windFromRad, props.noGoHalfAngleRad, 36));
const headingLabel = computed(() => bearingLabel(props.headingRad));
const windLabel = computed(() => `Wind ${compassPoint(props.windFromRad)} · Force ${beaufort(props.windSpeedMs)}`);
const sailPoint = computed(() => {
  if (props.moored) return 'Moored';
  if (props.atAnchor) return 'At anchor';
  if (props.rowing === 'running-out') return 'Running out sweeps…';
  if (props.rowing === 'shipping') return 'Shipping sweeps…';
  if (props.rowing === 'rowing') return 'Under oars';
  return props.inIrons ? 'In irons' : pointOfSail(props.headingRad, props.windFromRad, props.noGoHalfAngleRad);
});
</script>

<template>
  <div class="compass">
    <svg viewBox="-50 -50 100 100" class="dial" aria-hidden="true">
      <defs>
        <pattern :id="hatchId" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M 0 0 V 4" stroke="#f4aa82" stroke-width="1.25" />
        </pattern>
      </defs>
      <circle r="48" class="rim" />
      <circle r="43" class="face" />
      <circle r="36" class="graduated" pathLength="72" />
      <path d="M 0,-30 L 5,-5 30,0 5,5 0,30 -5,5 -30,0 -5,-5 Z" class="star" />
      <path :d="sector" :fill="`url(#${hatchId})`" class="sector" data-testid="compass-no-go" />
      <text class="north" y="-38">N</text>
      <text y="44">S</text>
      <text x="40" y="3">E</text>
      <text x="-40" y="3">W</text>
      <g :transform="`rotate(${windRotation})`" class="airflow" data-testid="compass-wind-arrow">
        <path d="M 0,34 V 17 M -4,22 L 0,16 4,22" />
      </g>
      <g :transform="`rotate(${headingRotation})`" data-testid="compass-needle">
        <path d="M 0,-34 L 5,-3 0,2 -5,-3 Z" class="needle" />
      </g>
      <g v-if="waypointRotation !== null" :transform="`rotate(${waypointRotation})`" data-testid="compass-waypoint">
        <path d="M 0,-34 L 4.5,-29 0,-24 -4.5,-29 Z" class="waypoint" />
      </g>
      <circle r="2.5" class="hub" />
    </svg>
    <div class="readings">
      <slot />
      <div class="heading" data-testid="hud-heading">
        Heading <strong>{{ headingLabel }}</strong>
      </div>
      <div data-testid="hud-wind" role="group" :aria-label="windLabel.replace('Wind ', 'Wind from ')">
        <span aria-hidden="true">{{ windLabel }}</span>
      </div>
      <div class="sail-point" data-testid="hud-point-of-sail">{{ sailPoint }}</div>
    </div>
  </div>
</template>

<style scoped>
.compass {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: var(--compass-gap, 0.7em);
}
.dial {
  display: block;
  width: var(--compass-size, 7.4em);
  height: auto;
}
.rim {
  fill: #103141;
  stroke: #c5965d;
  stroke-width: 1.5;
}
.face {
  fill: #112839;
  stroke: #a88355;
  stroke-width: 0.6;
}
.graduated {
  fill: none;
  stroke: #b89c75;
  stroke-dasharray: 0.6 1.4;
  stroke-width: 1.5;
}
.star {
  fill: #a68961;
  opacity: 0.25;
}
text {
  fill: #f3e5cb;
  font:
    700 8px Georgia,
    serif;
  text-anchor: middle;
  paint-order: stroke;
  stroke: #112839;
  stroke-width: 2px;
}
.north {
  fill: #ffe2a6;
}
.sector {
  stroke: #f4aa82;
  stroke-width: 0.85;
}
.airflow {
  fill: none;
  stroke: #a9e7ef;
  stroke-width: 2.5;
  stroke-linecap: round;
  stroke-linejoin: round;
  paint-order: stroke;
  filter: drop-shadow(0 0 1px #101e2b);
}
.needle {
  fill: #f9f0da;
  stroke: #5c3c22;
  stroke-width: 1.45;
}
.waypoint {
  fill: #152431;
  stroke: #ffce75;
  stroke-width: 1.8;
}
.hub {
  fill: #d3a365;
  stroke: #162733;
  stroke-width: 1;
}
.readings {
  display: grid;
  gap: 0.12em;
  overflow-wrap: anywhere;
}
.heading strong {
  font-variant-numeric: tabular-nums;
}
.sail-point {
  color: #ffda98;
}
</style>
