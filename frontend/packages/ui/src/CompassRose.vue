<script setup lang="ts">
import { computed, useId } from 'vue';
import { beaufort, compassPoint, msToKnots, type ShipRowing } from '@aos/contracts';
import { bearingLabel, noGoSectorPath, pointOfSail, svgBearingRotation, windToBearing } from './navigation';

const props = defineProps<{
  brief?: boolean;
  detailedWind?: boolean;
  moored?: boolean;
  rowing?: ShipRowing['phase'];
  inIrons?: boolean;
  /** Riding at anchor: the point of sail means nothing, so the line says so instead. */
  atAnchor?: boolean;
  headingRad: number;
  windFromRad: number;
  windSpeedMs: number;
  /** Wind the sails drive with (sailingWindMs), shown under the observed wind when given. */
  sailingWindMs?: number;
  noGoHalfAngleRad: number;
  waypointBearingRad: number | null;
}>();

const hatchId = useId();
const brassId = useId();
const headingRotation = computed(() => svgBearingRotation(props.headingRad));
const windRotation = computed(() => svgBearingRotation(windToBearing(props.windFromRad)));
const waypointRotation = computed(() =>
  props.waypointBearingRad === null ? null : svgBearingRotation(props.waypointBearingRad),
);
const sector = computed(() => noGoSectorPath(props.windFromRad, props.noGoHalfAngleRad, 31));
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
  <div class="compass" :class="{ brief }">
    <svg viewBox="-50 -50 100 100" class="dial" aria-hidden="true">
      <defs>
        <linearGradient :id="brassId" x2="0.45" y2="1">
          <stop stop-color="#ffe4ac" />
          <stop offset="0.38" stop-color="#ba8347" />
          <stop offset="0.74" stop-color="#edc989" />
          <stop offset="1" stop-color="#a97343" />
        </linearGradient>
        <pattern :id="hatchId" width="4.5" height="4.5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="4.5" height="4.5" fill="#582f24" fill-opacity="0.62" />
          <path d="M 2 0 V 4.5" stroke="#ef9f70" stroke-width="1.15" />
        </pattern>
      </defs>
      <circle r="48" fill="#0c2230" :stroke="`url(#${brassId})`" stroke-width="2.5" />
      <g fill="none" stroke="#e0bf85">
        <circle r="45" pathLength="72" stroke-dasharray=".23 .77" stroke-dashoffset=".115" stroke-width="2" />
        <circle r="44" pathLength="24" stroke-dasharray=".12 .88" stroke-dashoffset=".06" stroke-width="4" />
        <circle r="31" stroke-width=".7" opacity=".65" />
      </g>
      <g v-for="angle in [0, 90, 180, 270]" :key="angle" :transform="`rotate(${angle})`">
        <path d="M 0 0 L 16 -16 7 -2 Z" fill="#375260" />
        <path d="M 0 0 L 16 -16 2 -7 Z" fill="#607479" />
        <path d="M 0 -29 L 4 -4 0 0 -4 -4 Z" fill="#425863" />
        <path d="M 0 -29 L 0 0 -4 -4 Z" fill="#968768" />
      </g>
      <path :d="sector" :fill="`url(#${hatchId})`" class="sector" data-testid="compass-no-go" />
      <text class="north" y="-33">N</text>
      <text y="40">S</text>
      <text x="36.5" y="3.5">E</text>
      <text x="-36.5" y="3.5">W</text>
      <g :transform="`rotate(${headingRotation})`" data-testid="compass-needle">
        <path d="M 0 -31 L 5.5 -4 0 2 -5.5 -4 Z" fill="#fff9e6" stroke="#091923" stroke-width="1.5" />
        <polygon points="0,-27 4.5,-4 0,0" fill="#dcc298" />
      </g>
      <g :transform="`rotate(${windRotation})`" class="airflow" data-testid="compass-wind-arrow">
        <path d="M 0 30 V 13 M -5 19 L 0 12 5 19" />
      </g>
      <!-- Keep the bearing on the bezel so it cannot hide the heading or wind. -->
      <g v-if="waypointRotation !== null" :transform="`rotate(${waypointRotation})`" data-testid="compass-waypoint">
        <path d="M 0 -49 L 5 -45 0 -41 -5 -45 Z" fill="#ffca64" stroke="#291d12" stroke-width="1.6" />
      </g>
      <circle r="3.8" :fill="`url(#${brassId})`" stroke="#091923" stroke-width="1.1" />
      <circle r="1.2" fill="#583a23" />
    </svg>
    <div class="readings">
      <slot />
      <div class="heading" data-testid="hud-heading">
        <span :class="{ 'screen-reader': brief }">Heading </span><strong>{{ headingLabel }}</strong>
      </div>
      <div v-if="detailedWind" class="wind" data-testid="hud-wind">
        Wind from <strong>{{ bearingLabel(windFromRad) }}</strong><br />
        {{ msToKnots(windSpeedMs).toFixed(1) }} kn · Force {{ beaufort(windSpeedMs) }}
        <template v-if="sailingWindMs !== undefined"
          ><br /><span class="sailing-wind" data-testid="hud-sailing-wind"
            >Sails draw {{ msToKnots(sailingWindMs).toFixed(1) }} kn</span
          ></template
        >
      </div>
      <div
        v-else
        class="wind"
        data-testid="hud-wind"
        role="group"
        :aria-label="windLabel.replace('Wind ', 'Wind from ')"
      >
        <span aria-hidden="true">{{ windLabel }}</span>
      </div>
      <div
        v-show="!brief || inIrons || (rowing && rowing !== 'stowed')"
        class="sail-point"
        data-testid="hud-point-of-sail"
      >
        {{ sailPoint }}
      </div>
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
text {
  fill: #f3e5cb;
  font:
    700 10.5px Georgia,
    serif;
  text-anchor: middle;
}
.north {
  fill: #ffcd75;
}
.sector {
  stroke: #f4aa82;
  stroke-width: 1;
}
.airflow {
  fill: none;
  stroke: #96edff;
  stroke-width: 2.8;
  stroke-linecap: round;
  stroke-linejoin: round;
  filter: drop-shadow(0 0 1.2px #06141d);
}
.readings {
  display: grid;
  gap: 0.12em;
  overflow-wrap: anywhere;
}
.heading strong {
  color: #fff9e6;
  font-variant-numeric: tabular-nums;
}
.wind {
  color: #a9e7ef;
}
.sailing-wind {
  color: #e6dcc4;
}
.sail-point {
  color: var(--hud-gold, #ffda98);
}
.brief .readings {
  grid-template-columns: auto auto;
  align-items: baseline;
  column-gap: 0.6em;
  line-height: 1.21;
}
.brief .heading {
  grid-column: 2;
  grid-row: 1;
}
.brief .wind,
.brief .sail-point {
  grid-column: 1 / -1;
}
.screen-reader {
  position: absolute;
  width: 1px;
  height: 1px;
  clip-path: inset(50%);
  overflow: hidden;
}
</style>
