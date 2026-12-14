<script setup lang="ts">
import {
  computed,
  defineAsyncComponent,
  nextTick,
  ref,
  shallowRef,
  onMounted,
  onBeforeUnmount,
  watchEffect,
} from 'vue';
import type { QualityPreset, Vec2 } from '@aos/contracts';
import type { OnlineAccount } from '../gameBoot';
import { loadCaptainMenu, loadGuestBanner } from '../mode';
import { arrivalTimes, duration } from './arrival';
import { canvasToWorld } from '@aos/ui';
import { sail, type Reading } from './sailing';
import { browserStore, memoryStore } from './soloStore';
import { initialGraphics, recommendGraphics, saveGraphics, type GraphicsChoice } from './graphics';
import SailingInstruments from './SailingInstruments.vue';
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
const quality = ref(initialGraphics(params.get('quality')));
const renderer = ref('');
const recommendation = computed(() => recommendGraphics(renderer.value));
const settings = ref(false);
const ship = shallowRef<Reading>(),
  visit = shallowRef<Town>();
const error = ref(''),
  chart = ref(false),
  muted = ref(false),
  hide = ref(false);
const inset = ref<HTMLCanvasElement>();
const retrying = ref(false);
function reload() {
  window.location.reload();
}
// "Names over ships" on the shared sea, kept in this browser (multiplayer/nameplates.ts).
const nameplates = ref<NameplateFilter>(loadNameplateFilter(browserStorage()));
function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
const phone = matchMedia(
  '(max-width: 720px), (max-width: 1000px) and (max-height: 520px), (pointer: coarse) and (max-width: 1100px)',
);
const compact = ref(phone.matches);
const menu = ref(false);
const menuButton = ref<HTMLButtonElement>();
const tools = ref<HTMLDivElement>();
async function openMenu(wind = false) {
  game?.steer(0);
  menu.value = true;
  await nextTick();
  menuButton.value?.focus({ preventScroll: true });
  if (tools.value) tools.value.scrollTop = wind ? tools.value.scrollHeight : 0;
}
const expanded = computed(() => !compact.value || menu.value);
function resizeHud() {
  compact.value = phone.matches;
  menu.value = false;
  game?.steer(0);
}
function closeMenu() {
  menu.value = false;
  menuButton.value?.focus({ preventScroll: true });
}
const geo = computed(() => (ship.value ? coordinates(ship.value.pos) : null));
const town = computed(() => ship.value?.nearby.town);
/**
 * While a voyage sails to the destination, the server's time to it: the server decides when the
 * ship arrives. It replaces the local estimate wherever that estimate times the destination.
 */
const voyageEta = computed(() => {
  const v = ship.value?.voyage;
  return v?.status === 'sailing' && v.toDestination ? v.remainingSeconds : null;
});
/** The helm times the active stop: the server's figure only once that stop is the destination. */
const helmEta = computed(() => (ship.value && ship.value.legs.length <= 1 ? voyageEta.value : null));
const remaining = computed(() => {
  const r = ship.value;
  if (!r?.target) return '';
  return duration(helmEta.value ?? arrivalTimes(r, [r.target])[0]!);
});
const caption = computed(() => town.value && landmarks[town.value.id]?.name);
const canvas = document.getElementById('renderCanvas') as HTMLCanvasElement;
let game: Awaited<ReturnType<typeof sail>> | undefined;
const range = (metres: number) => (metres < 1000 ? Math.round(metres) + ' m' : (metres / 1852).toFixed(1) + ' nm');
function graphics(adapter: string): QualityPreset {
  renderer.value = adapter;
  return quality.value === 'auto' ? recommendation.value : quality.value;
}
function changeQuality(choice: GraphicsChoice) {
  quality.value = choice;
  game?.setQuality(choice === 'auto' ? recommendation.value : choice);
  saveGraphics(choice);
}
function changeMuted(value: boolean) {
  muted.value = value;
  game?.mute(value);
}
function toggleChart(place?: Town) {
  if (!ship.value?.ready) return;
  menu.value = false;
  visit.value = place;
  chart.value = !chart.value;
  if (!chart.value) {
    game?.abortPlot();
    canvas.focus();
  }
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
const insetView = computed(() => ship.value && { center: ship.value.pos, spanM: 3400, rotationRad: 0 });
async function plotInset(e: MouseEvent) {
  const el = inset.value;
  if (!el || !insetView.value) return;
  if (
    (await game?.plot(canvasToWorld(e.offsetX, e.offsetY, insetView.value, el.clientWidth, el.clientHeight))) &&
    menu.value
  )
    closeMenu();
}
async function plot(p: Vec2) {
  if ((await game?.plot(p)) && chart.value) toggleChart();
}
function key(e: KeyboardEvent) {
  if (menu.value && e.code === 'Escape') {
    e.preventDefault();
    closeMenu();
    return;
  }
  if (chart.value && (e.code === 'Escape' || (e.code === 'KeyM' && !(e.target instanceof HTMLInputElement)))) {
    e.stopImmediatePropagation();
    if (!e.repeat) toggleChart();
    return;
  }
  if (e.code === 'KeyH' && !chart.value && !e.repeat) {
    menu.value = false;
    hide.value = !hide.value;
  }
}
function dismissAway() {
  game?.dismissAway();
}
function steer(e: PointerEvent, dir: number) {
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  game?.steer(dir);
}
onMounted(async () => {
  phone.addEventListener('change', resizeHud);
  window.addEventListener('keydown', key);
  if (strip.value) {
    stripSize = new ResizeObserver(() => (stripHeight.value = strip.value?.offsetHeight ?? 0));
    stripSize.observe(strip.value);
  }
  try {
    game = await sail(
      canvas,
      online,
      {
        graphics,
        report: (r) => (ship.value = r),
        course: (legs, message) => {
          // Solo physics and regular HUD reports pause under the atlas.
          if (ship.value) ship.value = { ...ship.value, legs, target: legs[0] ?? null, message };
        },
        chart: () => toggleChart(),
        covered: () => chart.value || settings.value,
        hidden: () => hide.value,
        fail: (text) => (error.value = text),
        retryingJoin: (value) => (retrying.value = value),
        nameplates: () => (hide.value ? 'off' : nameplates.value),
      },
      store,
      // Offline voyages are for registered captains; a guest's courses stay local.
      online && !guest,
    );
    canvas.focus();
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
    console.error(e);
  }
});
watchEffect(
  () => {
    if (expanded.value && !chart.value && inset.value && insetView.value && ship.value)
      draw(inset.value, insetView.value, undefined, false, ship.value, true);
  },
  { flush: 'post' },
);
onBeforeUnmount(() => {
  phone.removeEventListener('change', resizeHud);
  window.removeEventListener('keydown', key);
  stripSize?.disconnect();
  game?.dispose();
});
</script>

<template>
  <div v-if="GuestBanner" ref="strip" class="guest-strip"><GuestBanner /></div>
  <main
    class="sailing"
    :class="{ online, compact, expanded: menu }"
    :style="GuestBanner ? { top: `calc(var(--safe-top) + ${stripHeight}px)` } : undefined"
    aria-label="Mediterranean sailing"
  >
    <div v-if="error || !ship?.ready" class="loading plaque">
      <div role="status">
        <template v-if="error">{{ error }}</template>
        <template v-else-if="retrying">Could not join the shared sea. Retrying automatically.</template>
        <template v-else>{{ online ? 'Joining the Mediterranean…' : 'Preparing the Mediterranean…' }}</template>
      </div>
      <button v-if="retrying || error" @click="reload">{{ guest ? 'Back to sign-in' : 'Reload' }}</button>
    </div>
    <template v-else-if="!chart && !hide">
      <div v-if="menu" class="dismiss" aria-hidden="true" @click="closeMenu"></div>
      <button
        v-if="compact"
        ref="menuButton"
        class="menu-button"
        aria-label="Sailing menu"
        aria-controls="sailing-tools"
        :aria-description="ship.message || (ship.target ? 'Pilot active' : undefined)"
        :aria-expanded="menu"
        @click="menu ? closeMenu() : openMenu()"
      >
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
          <path
            :d="menu ? 'M5 5l14 14M19 5L5 19' : 'M3 5h18M3 12h18M3 19h18'"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
          />
        </svg>
        <span v-if="ship.message" class="flag" :title="ship.message">!</span>
        <span v-else-if="ship.target" class="flag" title="Pilot active">◆</span>
      </button>
      <div id="sailing-tools" ref="tools" class="tools" :class="{ plaque: menu }">
        <section v-show="expanded" class="location plaque" :data-port="town?.id">
          <strong>{{ town?.name }} · {{ range(ship.range) }}</strong>
          <span v-if="caption && ship.range < 2300">{{ caption }}</span>
          <small v-if="geo"
            >{{ geo.lat.toFixed(3) }}° N · {{ Math.abs(geo.lon).toFixed(3) }}° {{ geo.lon < 0 ? 'W' : 'E' }} ·
            {{ ship.phase }}</small
          >
          <button v-if="ship.range < 475 && ship.speed < 1" @click="toggleChart(town)">Visit {{ town?.name }}</button>
        </section>
        <div v-show="expanded" id="mobile-course"></div>
        <div v-show="expanded" class="map plaque" data-testid="minimap">
          <canvas
            ref="inset"
            title="Tap water to set a waypoint"
            aria-label="Set waypoint on water or open chart for keyboard navigation"
            @click="plotInset"
          ></canvas>
          <button aria-label="Open chart" @click="toggleChart()">{{ compact ? 'Open chart' : 'Chart · M' }}</button>
        </div>
        <SailingInstruments
          class="conditions"
          :class="{ plaque: expanded }"
          :collapsed="!expanded"
          :ship="ship"
          :online="online"
          :quality="quality"
          :muted="muted"
          :renderer="renderer"
          :recommendation="recommendation"
          @expand="openMenu(true)"
          @settings="settings = $event"
          @update:quality="changeQuality"
          @update:muted="changeMuted"
        >
          <CaptainMenu v-if="CaptainMenu && account" :account="account" />
          <template v-if="online" #settings>
            <label for="nameplates">Names over ships</label>
            <select
              id="nameplates"
              v-model="nameplates"
              data-testid="nameplate-filter"
              @change="saveNameplateFilter(browserStorage(), nameplates)"
            >
              <option v-for="f in NAMEPLATE_FILTERS" :key="f" :value="f">{{ NAMEPLATE_FILTER_LABELS[f] }}</option>
            </select>
          </template>
        </SailingInstruments>
      </div>
      <section v-show="!menu" class="helm plaque" aria-label="Helm">
        <Teleport to="#mobile-course" :disabled="!compact">
          <div v-if="ship.awayNote" class="away" role="status" data-testid="away-note">
            <span>{{ ship.awayNote }}</span>
            <button @click="dismissAway">Dismiss</button>
          </div>
          <div v-if="ship.target || ship.message" class="course">
            <template v-if="ship.target"
              ><span>Pilot · {{ range(distance(ship.pos, ship.target)) }}</span>
              <span
                data-testid="waypoint-eta"
                :data-source="helmEta === null ? 'estimate' : 'server'"
                :title="
                  helmEta === null
                    ? 'Estimated real sailing time remaining with the current wind'
                    : 'Voyage time left from the server: the ship sails on while you are away'
                "
                >Est. {{ remaining }}</span
              >
              <small v-if="ship.message">{{ ship.message }}</small></template
            >
            <template v-else>{{ ship.message }}</template>
            <button @click="game?.cancel()">Cancel</button>
          </div>
        </Teleport>
        <div class="readings">
          <span data-testid="hud-speed">{{ ship.speed.toFixed(1) }} kn</span>
          <strong>{{ String(Math.round(headingDeg(ship.headingRad)) % 360).padStart(3, '0') }}°</strong>
          <span data-testid="sail-setting">{{ ship.sails }}</span>
        </div>
        <div class="orders">
          <button aria-label="Steer port" @pointerdown="steer($event, -1)" @lostpointercapture="game?.steer(0)">
            {{ compact ? '‹' : '‹ A' }}
          </button>
          <button :aria-label="compact ? 'Reduce sail' : undefined" @click="game?.trim(-1)">
            <svg v-if="compact" width="31" height="24" viewBox="0 0 31 24" aria-hidden="true">
              <path d="M14 19 25 3v16ZM27 10l3 9h-3Z" fill="currentColor" />
              <path d="M1 12h10" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
            </svg>
            <template v-else>− S</template>
          </button>
          <button :aria-label="compact ? 'Raise sail' : undefined" @click="game?.trim(1)">
            <svg v-if="compact" width="31" height="24" viewBox="0 0 31 24" aria-hidden="true">
              <path d="M14 19 25 3v16ZM27 10l3 9h-3Z" fill="currentColor" />
              <path d="M1 12h10M6 7v10" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
            </svg>
            <template v-else>+ W</template>
          </button>
          <button :aria-pressed="ship.rowing" @click="game?.row()">Oars</button>
          <button :aria-pressed="ship.anchored" @click="game?.anchor()">
            {{ online ? 'Furl' : ship.anchored ? 'Weigh' : 'Anchor' }}
          </button>
          <button aria-label="Steer starboard" @pointerdown="steer($event, 1)" @lostpointercapture="game?.steer(0)">
            {{ compact ? '›' : 'D ›' }}
          </button>
        </div>
      </section>
    </template>
    <WorldAtlas
      v-if="chart && ship"
      class="full"
      :ship="ship"
      :passage="ship"
      :voyage-seconds="voyageEta"
      :visit="visit"
      :online="services"
      :shared-sea="online"
      :store="store"
      :utc-now="game?.utcNow"
      @back="toggleChart()"
      @close="toggleChart()"
      @depart="depart"
      @plot="plot"
      @edit="(i, original, p) => game?.edit(i, original, p)"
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
.tools,
#mobile-course {
  display: contents;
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
  display: grid;
  justify-items: center;
  gap: 0.75em;
  width: max-content;
  max-width: calc(100% - 3em);
  text-align: center;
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
small {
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
  cursor: crosshair;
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
.course {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.32em;
}
.away {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.32em;
  padding: 0.25em 0.6em;
  font-size: 0.85em;
}
.readings {
  padding: 0.25em 0.6em;
}
button {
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
@media (max-width: 1100px) {
  .conditions {
    bottom: auto;
    top: 11.5em;
    left: 1em;
  }
}
@media (max-width: 870px) {
  .sailing {
    font-size: 12px;
  }
  .location {
    max-width: min(16em, var(--safe-width) - 14em);
    overflow-wrap: anywhere;
  }
  .location button {
    white-space: normal;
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
@media (min-width: 480px) and (max-height: 520px) {
  .sailing {
    font-size: 11px;
  }
  .conditions,
  .online .conditions {
    left: calc(50% + 1.65em);
    top: 1em;
    bottom: auto;
    transform: translateX(-50%);
  }
  .online .conditions {
    top: 3em;
  }
  .location {
    max-width: calc(50% - 11.5em);
  }
  .helm {
    bottom: 0.45em;
  }
  .orders button {
    min-height: 35px;
  }
  .conditions {
    padding: 0.4em;
    gap: 0;
  }
}
</style>
<style scoped src="./mobileSailing.css"></style>
