<script setup lang="ts">
import { computed, ref } from 'vue';
import { soundCredits, type AudioBus } from '@aos/audio';
import { METRES_PER_NM, msToKnots, type QualityPreset, type SeaStateId, type Vec2 } from '@aos/contracts';
import { ChartCanvas, CompassRose, type ChartMarker } from '@aos/ui';
import type { LabHandle } from './lab';
import { buildProfile } from './profile';
import type { LabState } from './state';

const props = defineProps<{ state: LabState; lab: () => LabHandle | null }>();
const s = props.state;

const knots = computed(() => msToKnots(s.ship.speedMs).toFixed(1));
const sailLabel = computed(() => ({ furled: 'Sails furled', reefed: 'Sails reefed', full: 'Full sail' })[s.ship.sails]);
const markers = computed<ChartMarker[]>(() => {
  void s.tick;
  const m: ChartMarker[] = [{ pos: s.ship.pos, headingRad: s.ship.headingRad, kind: 'player', label: 'You' }];
  for (const t of s.traffic) m.push({ pos: t.pos, headingRad: t.headingRad, kind: 'ship' });
  if (s.ship.waypoint) m.push({ pos: s.ship.waypoint, headingRad: 0, kind: 'waypoint' });
  return m;
});
const route = computed<Vec2[] | undefined>(() => (s.ship.waypoint ? [s.ship.pos, s.ship.waypoint] : undefined));
const minimapView = computed(() => ({ center: s.ship.pos, spanM: 3200, rotationRad: 0 }));
const chartView = computed(() => {
  const b = s.chart?.bounds;
  if (!b) return { center: { x: 0, z: 0 }, spanM: 8000, rotationRad: 0 };
  return {
    center: { x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 },
    spanM: (b.maxX - b.minX) * 1.05,
    rotationRad: 0,
  };
});
const warning = computed(() => {
  if (s.ship.grounded) return 'Aground — turn away from the shore';
  if (s.ship.elevationAhead > -4) return 'Shoal water ahead';
  if (s.ship.autopilot?.mustTack) return 'Destination is upwind — holding close-hauled, tack when needed';
  return '';
});
const distance = computed(() =>
  s.ship.autopilot ? `${(s.ship.autopilot.distanceM / METRES_PER_NM).toFixed(2)} nm` : '',
);

const pick = (p: Vec2): void => props.lab()?.setWaypoint(p);
const setSea = (e: Event): void =>
  props.lab()?.setEnvironment({ seaState: (e.target as HTMLSelectElement).value as SeaStateId });
const setQuality = (e: Event): void => props.lab()?.setQuality((e.target as HTMLSelectElement).value as QualityPreset);
const setHour = (e: Event): void =>
  props.lab()?.setEnvironment({ timeOfDayHours: Number((e.target as HTMLInputElement).value) });
const setWindDir = (e: Event): void =>
  props.lab()?.setEnvironment({
    wind: { ...s.environment.wind, fromRad: (Number((e.target as HTMLInputElement).value) * Math.PI) / 180 },
  });
const setWindSpeed = (e: Event): void =>
  props
    .lab()
    ?.setEnvironment({ wind: { ...s.environment.wind, speedMs: Number((e.target as HTMLInputElement).value) } });
const setLoad = (e: Event): void => props.lab()?.setLoad(Number((e.target as HTMLInputElement).value));
const setVolume = (e: Event): void => props.lab()?.setVolume(Number((e.target as HTMLInputElement).value));
const toggleMute = (): void => props.lab()?.setMuted(!s.audio.muted);
const setBus =
  (bus: AudioBus) =>
  (e: Event): void =>
    props.lab()?.setBusVolume(bus, Number((e.target as HTMLInputElement).value));
const setAmbient = setBus('ambient');
const setEffects = setBus('effects');
const recordingsLabel = computed(() => {
  const a = s.audio;
  switch (a.recordings) {
    case 'off':
      return 'starts with your first click or key';
    case 'loading':
      return `loading ${a.loaded}/${a.total}`;
    case 'ready':
      return `${a.loaded} recordings`;
    case 'partial':
      return `${a.loaded}/${a.total} recordings, synthesised fallback for the rest`;
    case 'failed':
      return 'recordings unavailable, synthesised fallback';
  }
  return '';
});
// One data file (packages/audio/src/sounds.ts) feeds this list, the prepare script and the docs check.
const credits = soundCredits();
const creditsOpen = ref(false);
const setReduced = (e: Event): void => props.lab()?.setReducedMotion((e.target as HTMLInputElement).checked);
const ms = (v: number): string => v.toFixed(1);

// Profile export for real-hardware runs (recipe: .claude/skills/ocean-lab-verify/journeys/profile-real-hardware.md).
const profileStatus = ref('');
const profileJson = (): string | null => {
  const h = props.lab();
  return h ? JSON.stringify(buildProfile(s, h), null, 2) : null;
};
const downloadProfile = (): void => {
  const json = profileJson();
  if (!json) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  a.download = `aos-lab-profile-${s.quality}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  profileStatus.value = 'Profile downloaded';
};
const copyProfile = async (): Promise<void> => {
  const json = profileJson();
  if (!json) return;
  try {
    // The Clipboard API needs a secure context (https or localhost); a LAN http URL is not one.
    await navigator.clipboard.writeText(json);
    profileStatus.value = 'Profile copied to the clipboard';
  } catch {
    profileStatus.value = 'Clipboard unavailable here: use Download';
  }
};
const resetStats = (): void => {
  props.lab()?.resetFrameStats();
  profileStatus.value = 'Frame statistics reset';
};
</script>

<template>
  <div class="hud" :class="{ reduced: s.reducedMotion }">
    <div v-if="s.error" class="error" role="alert">Ocean laboratory failed to start: {{ s.error }}</div>
    <div v-else-if="!s.ready" class="loading" role="status">Raising sail…</div>

    <template v-if="s.ui.hudVisible">
      <header class="title panel">Ocean Laboratory <span class="sub">prototype · no backend</span></header>

      <section class="nav" aria-label="Navigation">
        <CompassRose
          :heading-rad="s.ship.headingRad"
          :wind-from-rad="s.environment.wind.fromRad"
          :wind-speed-ms="s.environment.wind.speedMs"
        />
        <div class="panel readout">
          <div data-testid="hud-speed" class="speed">
            <span class="num">{{ knots }}</span> kn
          </div>
          <div>{{ sailLabel }}</div>
          <div v-if="distance">Waypoint {{ distance }}</div>
        </div>
      </section>

      <div v-if="warning" class="warning panel" role="status" aria-live="polite">⚠ {{ warning }}</div>

      <section class="minimap panel" data-testid="minimap" aria-label="Minimap">
        <ChartCanvas
          v-if="s.chart"
          :chart="s.chart"
          :view="minimapView"
          :markers="markers"
          :route="route"
          :labels="false"
          :tick="s.tick"
          label="Minimap, north up, your ship at the centre. Click to set a waypoint."
          @pick="pick"
        />
        <button class="chip" type="button" @click="s.ui.chartOpen = true">Chart (M)</button>
      </section>

      <div
        v-if="s.ui.chartOpen && s.chart"
        class="chart-overlay"
        data-testid="chart"
        role="dialog"
        aria-label="Nautical chart"
      >
        <div class="chart-frame panel">
          <div class="chart-head">
            <strong>Chart of the laboratory waters</strong>
            <span>Click to set a waypoint · Esc clears it</span>
            <button type="button" @click="s.ui.chartOpen = false">Close (M)</button>
          </div>
          <div class="chart-body">
            <ChartCanvas
              :chart="s.chart"
              :view="chartView"
              :markers="markers"
              :route="route"
              :labels="true"
              :grid="true"
              :tick="s.tick"
              label="Nautical chart of the region, north up"
              @pick="pick"
            />
          </div>
        </div>
      </div>

      <aside v-if="s.ui.diagnosticsOpen" class="diag panel" aria-label="Diagnostics">
        <h2>Diagnostics</h2>
        <dl>
          <dt>Frame</dt>
          <dd>
            {{ s.stats.fps.toFixed(0) }} fps · p50 {{ ms(s.stats.p50) }} · p95 {{ ms(s.stats.p95) }} · p99
            {{ ms(s.stats.p99) }} ms
          </dd>
          <dt>Long frames</dt>
          <dd>{{ s.stats.longFrames }} (&gt;50 ms)</dd>
          <dt>Session</dt>
          <dd data-testid="diag-session">
            {{ s.session.durationSec.toFixed(0) }} s · p95 {{ ms(s.session.p95) }} · p99 {{ ms(s.session.p99) }} ms ·
            {{ s.session.longFrames }} long
          </dd>
          <dt>Draw calls</dt>
          <dd>{{ s.stats.drawCalls }} · meshes {{ s.stats.meshes }}</dd>
          <dt>Position</dt>
          <dd>{{ s.ship.pos.x.toFixed(0) }}, {{ s.ship.pos.z.toFixed(0) }} m</dd>
          <dt>Sim time</dt>
          <dd>{{ s.sim.timeSec.toFixed(1) }} s{{ s.sim.paused ? ' (paused)' : '' }}</dd>
        </dl>
        <p v-for="w in s.paramWarnings" :key="w" class="param-warning" role="status">URL: {{ w }}</p>
        <label
          >Quality
          <select data-testid="diag-quality" :value="s.quality" @change="setQuality">
            <option>low</option>
            <option>medium</option>
            <option>high</option>
          </select></label
        >
        <label
          >Sea state
          <select data-testid="diag-sea" :value="s.environment.seaState" @change="setSea">
            <option>calm</option>
            <option>breeze</option>
            <option>rough</option>
            <option>storm</option>
          </select></label
        >
        <label
          >Time of day {{ s.environment.timeOfDayHours.toFixed(1) }} h
          <input
            data-testid="diag-hour"
            type="range"
            min="0"
            max="24"
            step="0.25"
            :value="s.environment.timeOfDayHours"
            @input="setHour"
        /></label>
        <label
          >Wind from {{ Math.round((s.environment.wind.fromRad * 180) / Math.PI) }}°
          <input
            data-testid="diag-wind-from"
            type="range"
            min="0"
            max="359"
            step="1"
            :value="Math.round((s.environment.wind.fromRad * 180) / Math.PI)"
            @input="setWindDir"
        /></label>
        <label
          >Wind speed {{ s.environment.wind.speedMs.toFixed(1) }} m/s
          <input
            data-testid="diag-wind-speed"
            type="range"
            min="0"
            max="25"
            step="0.5"
            :value="s.environment.wind.speedMs"
            @input="setWindSpeed"
        /></label>
        <label
          >Cargo load {{ Math.round(s.loadFraction * 100) }}%
          <input
            data-testid="diag-load"
            type="range"
            min="0"
            max="1"
            step="0.05"
            :value="s.loadFraction"
            @input="setLoad"
        /></label>
        <label class="check"
          ><input data-testid="diag-reduced-motion" type="checkbox" :checked="s.reducedMotion" @change="setReduced" />
          Reduced motion</label
        >
        <label
          >Sound volume {{ Math.round(s.audio.volume * 100) }}%
          <input type="range" min="0" max="1" step="0.05" :value="s.audio.volume" @input="setVolume"
        /></label>
        <label
          >Ambience {{ Math.round(s.audio.ambient * 100) }}%
          <input
            data-testid="diag-ambient"
            type="range"
            min="0"
            max="1"
            step="0.05"
            :value="s.audio.ambient"
            @input="setAmbient"
        /></label>
        <label
          >Effects {{ Math.round(s.audio.effects * 100) }}%
          <input
            data-testid="diag-effects"
            type="range"
            min="0"
            max="1"
            step="0.05"
            :value="s.audio.effects"
            @input="setEffects"
        /></label>
        <p class="audio-status" data-testid="diag-audio" role="status">Sound: {{ recordingsLabel }}</p>
        <button type="button" data-testid="sound-credits-open" @click="creditsOpen = true">Sound credits</button>
        <button type="button" @click="lab()?.resetShip()">Reset ship (R)</button>
        <div class="profile-actions">
          <button type="button" data-testid="profile-reset" @click="resetStats">Reset frame stats</button>
          <button type="button" data-testid="profile-download" @click="downloadProfile">Download profile JSON</button>
          <button type="button" data-testid="profile-copy" @click="copyProfile">Copy profile JSON</button>
        </div>
        <p v-if="profileStatus" class="profile-status" role="status">{{ profileStatus }}</p>
      </aside>

      <footer class="keys panel">
        A/D steer · W/S sail · wheel zoom · drag orbit · click map for waypoint · M chart · F3 diagnostics
        <button type="button" class="chip" :aria-pressed="s.audio.muted" @click="toggleMute">
          {{ s.audio.muted ? 'Sound off' : 'Sound on' }}
        </button>
        <button type="button" class="chip" @click="s.ui.diagnosticsOpen = !s.ui.diagnosticsOpen">Diagnostics</button>
        <button type="button" class="chip" @click="creditsOpen = true">Sound credits</button>
      </footer>

      <div
        v-if="creditsOpen"
        class="credits-overlay"
        data-testid="sound-credits"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sound-credits-title"
        @keydown.esc.stop="creditsOpen = false"
      >
        <div class="credits panel">
          <div class="credits-head">
            <h2 id="sound-credits-title">Sound credits</h2>
            <button type="button" autofocus @click="creditsOpen = false">Close</button>
          </div>
          <p>
            Field recordings from Freesound, released under Creative Commons 0 (public domain) by their authors and
            edited for this laboratory. Thank you to every recordist below.
          </p>
          <ul>
            <li v-for="c in credits" :key="c.source.page">
              <a :href="c.source.page" target="_blank" rel="noopener">“{{ c.source.title }}”</a> by
              {{ c.source.author }} ·
              <a :href="c.source.licenceUrl" target="_blank" rel="noopener">{{ c.source.licence }}</a>
              <ul class="credit-files">
                <li v-for="f in c.files" :key="f.file">
                  <code>{{ f.file }}</code> — {{ f.edits }}
                </li>
              </ul>
            </li>
          </ul>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.hud {
  position: fixed;
  inset: 0;
  pointer-events: none;
  font:
    14px/1.35 Georgia,
    'Times New Roman',
    serif;
  color: #f4ecd8;
}
.hud > * {
  pointer-events: auto;
}
.panel {
  background: rgb(24 32 40 / 78%);
  border: 1px solid #8a6a2e;
  border-radius: 6px;
  box-shadow: 0 2px 8px rgb(0 0 0 / 40%);
}
.title {
  position: absolute;
  top: 12px;
  left: 12px;
  padding: 6px 12px;
  font-size: 17px;
  letter-spacing: 0.03em;
}
.sub {
  font-size: 12px;
  opacity: 0.75;
  margin-left: 6px;
}
.nav {
  position: absolute;
  left: 12px;
  bottom: 44px;
  display: flex;
  align-items: flex-end;
  gap: 8px;
  pointer-events: none;
}
.readout {
  padding: 8px 12px;
  min-width: 130px;
  pointer-events: auto;
}
.speed {
  font-size: 15px;
}
.speed .num {
  font-size: 26px;
  font-weight: 700;
  color: #dab075;
}
.warning {
  position: absolute;
  top: 60px;
  left: 50%;
  transform: translateX(-50%);
  padding: 6px 14px;
  border-color: #dab075;
}
.minimap {
  position: absolute;
  right: 12px;
  bottom: 44px;
  width: 220px;
  height: 220px;
  border-radius: 50%;
  overflow: hidden;
  border: 3px solid #8a6a2e;
}
.minimap .chip {
  position: absolute;
  bottom: 10px;
  left: 50%;
  transform: translateX(-50%);
}
button,
.chip,
select,
input {
  font: inherit;
}
button {
  background: #2b3a46;
  color: #f4ecd8;
  border: 1px solid #dab075;
  border-radius: 4px;
  padding: 3px 10px;
  cursor: pointer;
}
button:focus-visible,
select:focus-visible,
input:focus-visible {
  outline: 2px solid #dab075;
  outline-offset: 2px;
}
.chart-overlay {
  position: absolute;
  inset: 0;
  background: rgb(0 0 0 / 45%);
  display: grid;
  place-items: center;
}
.chart-frame {
  width: min(92vw, 92vh);
  padding: 10px;
  background: #2b2117;
}
.chart-head {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}
.chart-head span {
  opacity: 0.8;
  font-size: 13px;
}
.chart-body {
  aspect-ratio: 1;
  border: 2px solid #8a6a2e;
}
.diag {
  position: absolute;
  top: 56px;
  right: 12px;
  width: 300px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
}
.diag h2 {
  margin: 0;
  font-size: 15px;
  color: #dab075;
}
.diag dl {
  margin: 0;
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 2px 8px;
}
.diag dt {
  opacity: 0.75;
}
.diag dd {
  margin: 0;
  font-variant-numeric: tabular-nums;
}
.diag label {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.diag .profile-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.diag .param-warning,
.diag .profile-status {
  margin: 0;
  font-size: 12px;
  color: #dab075;
}
.diag label.check {
  flex-direction: row;
  align-items: center;
  gap: 6px;
}
.diag .audio-status {
  margin: 0;
  font-size: 12px;
  opacity: 0.85;
}
.credits-overlay {
  position: absolute;
  inset: 0;
  background: rgb(0 0 0 / 45%);
  display: grid;
  place-items: center;
  padding: 16px;
}
.credits {
  width: min(760px, 100%);
  max-height: min(80vh, 100%);
  overflow-y: auto;
  padding: 12px 16px;
  background: #2b2117;
  font-size: 13px;
}
.credits-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}
.credits h2 {
  margin: 0;
  font-size: 16px;
  color: #dab075;
}
.credits a {
  color: #f0d29c;
}
.credits ul {
  margin: 6px 0;
  padding-left: 18px;
}
.credits .credit-files {
  font-size: 12px;
  opacity: 0.85;
}
.keys {
  position: absolute;
  left: 50%;
  bottom: 8px;
  transform: translateX(-50%);
  padding: 4px 10px;
  font-size: 12px;
  white-space: nowrap;
}
.loading,
.error {
  position: absolute;
  top: 45%;
  left: 50%;
  transform: translate(-50%, -50%);
  padding: 12px 18px;
  background: rgb(0 0 0 / 70%);
  border-radius: 6px;
}
.error {
  color: #ffd7c2;
}
@media (max-width: 720px) {
  .keys {
    display: none;
  }
  .minimap {
    width: 150px;
    height: 150px;
  }
}
</style>
