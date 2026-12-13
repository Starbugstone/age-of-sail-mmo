<script setup lang="ts">
import { computed, defineAsyncComponent, ref, shallowRef, onMounted, onBeforeUnmount, watchEffect } from 'vue';
import type { QualityPreset, Vec2 } from '@aos/contracts';
import type { OnlineAccount } from '../gameBoot';
import { loadCaptainMenu, loadGuestBanner } from '../mode';
import { sail, type Reading } from './sailing';
import { browserStore, memoryStore } from './soloStore';
import { coordinates, draw, type Town } from './chart';
import { distance } from './geography';
import { headingDeg } from '../multiplayer/intent';
import { landmarks } from './town';
import WorldAtlas from './WorldAtlas.vue';
import {
  NAMEPLATE_FILTERS,
  NAMEPLATE_FILTER_LABELS,
  loadNameplateFilter,
  saveNameplateFilter,
  type NameplateFilter,
} from '../multiplayer/nameplates';

/**
 * The online build's player (null in the demo). A guest keeps its purse, hold and market in this
 * page only; it sails the shared sea when the server gave it a guest identity (a label).
 */
const props = defineProps<{ account?: OnlineAccount | null }>();
const params = new URLSearchParams(location.search);
const identity = props.account?.identity;
const guest = identity?.kind === 'guest';
// The shared sea: a captain in the online build (or ?mp=1 in dev), or a guest the server admitted.
const online = guest
  ? identity.label !== null
  : import.meta.env.MODE === 'online' || (import.meta.env.MODE !== 'demo' && params.get('mp') === '1');
// Server markets and weather need an account: a guest uses the local solo market.
const services = online && !guest;
const store = guest ? memoryStore() : browserStore();
// Online build only: the demo bundle never loads account code (mode.ts).
const CaptainMenu =
  props.account?.identity.kind === 'captain' && loadCaptainMenu && defineAsyncComponent(loadCaptainMenu);
const GuestBanner = guest && loadGuestBanner && defineAsyncComponent(loadGuestBanner);
// The guest warning is a band above the HUD, so it never covers a control and is never covered.
const strip = ref<HTMLElement>();
const stripHeight = ref(0);
let stripSize: ResizeObserver | undefined;
const preset = params.get('quality');
const quality = ref<QualityPreset>(preset === 'low' || preset === 'high' ? preset : 'medium');
const ship = shallowRef<Reading>(),
  visit = shallowRef<Town>();
const error = ref(''),
  chart = ref(false),
  muted = ref(false),
  hide = ref(false);
const inset = ref<HTMLCanvasElement>();
// "Names over ships" on the shared sea, kept in this browser (multiplayer/nameplates.ts).
const nameplates = ref<NameplateFilter>(loadNameplateFilter(browserStorage()));
function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
const geo = computed(() => (ship.value ? coordinates(ship.value.pos) : null));
const town = computed(() => ship.value?.nearby.town);
const caption = computed(() => town.value && landmarks[town.value.id]?.name);
const canvas = document.getElementById('renderCanvas') as HTMLCanvasElement;
let game: Awaited<ReturnType<typeof sail>> | undefined;
const range = (metres: number) => (metres < 1000 ? Math.round(metres) + ' m' : (metres / 1852).toFixed(1) + ' nm');
function toggleChart(place?: Town) {
  if (!ship.value?.ready) return;
  visit.value = place;
  chart.value = !chart.value;
  if (!chart.value) canvas.focus();
}
// A guest's local hold never weighs on a ship the server sails (its plans carry an empty hold).
function cargo(kg: number) {
  if (!(guest && online)) game?.cargo(kg);
}
function depart(id: string) {
  if (online || !game) return;
  game.depart(id);
  toggleChart();
}
function plot(p: Vec2) {
  game?.plot(p);
  toggleChart();
}
function key(e: KeyboardEvent) {
  if (e.code === 'Escape' && chart.value) toggleChart();
  if (e.code === 'KeyH' && !chart.value && !e.repeat) hide.value = !hide.value;
}
function steer(e: PointerEvent, dir: number) {
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  game?.steer(dir);
}
onMounted(async () => {
  window.addEventListener('keydown', key);
  if (strip.value) {
    stripSize = new ResizeObserver(() => (stripHeight.value = strip.value?.offsetHeight ?? 0));
    stripSize.observe(strip.value);
  }
  try {
    game = await sail(
      canvas,
      online,
      quality.value,
      {
        report: (r) => (ship.value = r),
        chart: () => toggleChart(),
        covered: () => chart.value,
        fail: (text) => (error.value = text),
        nameplates: () => (hide.value ? 'off' : nameplates.value),
      },
      store,
    );
    canvas.focus();
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
    console.error(e);
  }
});
watchEffect(
  () => {
    if (!chart.value && inset.value && ship.value)
      draw(inset.value, { center: ship.value.pos, spanM: 3400, rotationRad: 0 }, undefined, false, ship.value, true);
  },
  { flush: 'post' },
);
onBeforeUnmount(() => {
  window.removeEventListener('keydown', key);
  stripSize?.disconnect();
  game?.dispose();
});
</script>

<template>
  <div v-if="GuestBanner" ref="strip" class="guest-strip"><GuestBanner /></div>
  <main
    class="sailing"
    :class="{ online }"
    :style="GuestBanner ? { top: `calc(var(--safe-top) + ${stripHeight}px)` } : undefined"
    aria-label="Mediterranean sailing"
  >
    <div v-if="error || !ship?.ready" class="loading plaque" role="status">
      {{ error || (online ? 'Joining the Mediterranean…' : 'Preparing the Mediterranean…') }}
    </div>
    <template v-else-if="!chart && !hide">
      <section class="location plaque" :data-port="town?.id">
        <strong>{{ town?.name }} · {{ range(ship.range) }}</strong>
        <span v-if="caption && ship.range < 2300">{{ caption }}</span>
        <small v-if="geo"
          >{{ geo.lat.toFixed(3) }}° N · {{ Math.abs(geo.lon).toFixed(3) }}° {{ geo.lon < 0 ? 'W' : 'E' }}</small
        >
        <button v-if="ship.range < 475 && ship.speed < 1" @click="toggleChart(town)">Visit {{ town?.name }}</button>
      </section>
      <button class="map plaque" data-testid="minimap" aria-label="Open chart" @click="toggleChart()">
        <canvas ref="inset"></canvas><span>Chart · M</span>
      </button>
      <section class="conditions plaque">
        <span>Wind {{ ship.wind.toFixed(1) }} kn from {{ Math.round(ship.from) % 360 }}°</span>
        <small v-if="online && (ship.source === 'met-norway' || ship.source === 'open-meteo')"
          >{{ ship.source === 'met-norway' ? 'MET Norway' : 'Open-Meteo.com' }} ·
          {{ ship.stale ? 'stale blend' : 'interpolated' }} ·
          <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a></small
        >
        <small v-else>{{
          online ? (ship.source === 'fallback' ? 'Fallback weather' : 'Regional weather') : 'Solo · simulated wind'
        }}</small>
        <div class="options">
          <select v-model="quality" aria-label="Graphics quality" @change="game?.setQuality(quality)">
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
          <select
            v-if="online"
            v-model="nameplates"
            aria-label="Names over ships"
            data-testid="nameplate-filter"
            @change="saveNameplateFilter(browserStorage(), nameplates)"
          >
            <option v-for="f in NAMEPLATE_FILTERS" :key="f" :value="f">{{ NAMEPLATE_FILTER_LABELS[f] }}</option>
          </select>
          <button
            @click="
              muted = !muted;
              game?.mute(muted);
            "
          >
            {{ muted ? 'Unmute' : 'Mute' }}
          </button>
        </div>
        <CaptainMenu v-if="CaptainMenu && account" :account="account" />
      </section>
      <section class="helm plaque" aria-label="Helm">
        <div v-if="ship.target || ship.message" class="course">
          <template v-if="ship.target">Pilot · {{ range(distance(ship.pos, ship.target)) }}</template>
          <template v-else>{{ ship.message }}</template>
          <button @click="game?.cancel()">Cancel</button>
        </div>
        <div class="readings">
          <span data-testid="hud-speed">{{ ship.speed.toFixed(1) }} kn</span>
          <strong>{{ String(Math.round(headingDeg(ship.headingRad)) % 360).padStart(3, '0') }}°</strong>
          <span data-testid="sail-setting">{{ ship.sails }}</span>
        </div>
        <div class="orders">
          <button aria-label="Steer port" @pointerdown="steer($event, -1)" @lostpointercapture="game?.steer(0)">
            ‹ A
          </button>
          <button @click="game?.trim(-1)">− S</button>
          <button @click="game?.trim(1)">+ W</button>
          <button :aria-pressed="ship.rowing" @click="game?.row()">Oars</button>
          <button :aria-pressed="ship.anchored" @click="game?.anchor()">
            {{ online ? 'Furl' : ship.anchored ? 'Weigh' : 'Anchor' }}
          </button>
          <button aria-label="Steer starboard" @pointerdown="steer($event, 1)" @lostpointercapture="game?.steer(0)">
            D ›
          </button>
        </div>
      </section>
    </template>
    <WorldAtlas
      v-if="chart && ship"
      class="full"
      :ship="ship"
      :visit="visit"
      :online="services"
      :shared-sea="online"
      :store="store"
      @back="toggleChart()"
      @close="toggleChart()"
      @depart="depart"
      @plot="plot"
      @cargo="cargo"
    />
  </main>
</template>

<style scoped>
.guest-strip {
  position: fixed;
  top: var(--safe-top);
  right: var(--safe-right);
  left: var(--safe-left);
  z-index: 11;
  box-sizing: border-box;
  padding: 0.45em 0.9em;
  border-bottom: 1px solid #d5b275b3;
  background: #102633f0;
  color: #fff4d6;
  font:
    13px/1.35 system-ui,
    sans-serif;
}
.sailing {
  position: fixed;
  inset: var(--safe-top) var(--safe-right) var(--safe-bottom) var(--safe-left);
  font:
    14px/1.35 system-ui,
    sans-serif;
  pointer-events: none;
  color: #fff4d6;
  font-variant-numeric: tabular-nums;
}
.plaque,
.full {
  position: absolute;
  pointer-events: auto;
  border: 1px solid #d5b275b3;
  border-radius: 6px;
  background: #102633e8;
  box-shadow:
    0 2px 12px #0f172540,
    inset 0 0 0 3px #142631;
  padding: 0.75em;
}
.full {
  inset: 0.65em;
  z-index: 10;
  background: #102633;
}
.loading {
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  font:
    20px Georgia,
    serif;
}
strong {
  font:
    600 1.27em Georgia,
    serif;
  color: #ffdf9e;
}
small,
a {
  color: #efdbb7;
}
.location,
.conditions,
.map,
.helm {
  display: grid;
  gap: 0.32em;
}
.location {
  top: 1em;
  left: 1em;
}
.map {
  top: 1em;
  right: 1em;
  justify-items: center;
  overflow: hidden;
  padding: 0.45em;
}
.map canvas {
  width: 10em;
  height: 7em;
  border-radius: 2px;
}
.conditions {
  bottom: 1em;
  left: 1em;
}
.helm {
  bottom: 1em;
  left: 50%;
  transform: translateX(-50%);
  max-width: calc(100% - 3em);
}
.readings,
.orders,
.course,
.options {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.32em;
}
.readings {
  padding: 0.25em 0.6em;
}
button,
select {
  font: inherit;
  color: #ffe4ae;
  border-radius: 4px;
  background: #1a3745;
  border: 1px solid #ac925e;
  padding: 0.45em 0.75em;
  cursor: pointer;
  touch-action: none;
  user-select: none;
  white-space: nowrap;
}
.orders button {
  flex: 1;
  min-height: 42px;
}
button:hover,
button:active,
button[aria-pressed='true'] {
  color: #102633;
  background: #ffdc95;
}
.map:hover {
  background: #193644;
  color: #fff1d2;
}
@media (max-width: 870px) {
  .sailing {
    font-size: 12px;
  }
  .conditions {
    bottom: auto;
    top: 11.5em;
    left: 1em;
  }
  .map canvas {
    width: 8em;
    height: 6.5em;
  }
  .online .location,
  .online .map {
    top: 3em;
  }
  .online .conditions {
    top: 13.6em;
  }
  .orders button {
    padding: 0.4em 0.5em;
  }
}
@media (max-height: 520px) {
  .sailing {
    font-size: 11px;
  }
  .conditions,
  .online .conditions {
    left: 50%;
    top: 1em;
    transform: translateX(-50%);
  }
  .online .conditions {
    top: 3em;
  }
  .options {
    display: none;
  }
  .helm {
    bottom: 0.45em;
  }
  .orders button {
    min-height: 35px;
  }
}
</style>
