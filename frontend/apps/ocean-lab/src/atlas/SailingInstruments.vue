<script setup lang="ts">
import { computed, ref } from 'vue';
import type { QualityPreset } from '@aos/contracts';
import type { SoundSettings } from '@aos/game-api';
import type { SessionState } from '../account/session';
import HelmKeys from './HelmKeys.vue';
import PracticeLinks from './PracticeLinks.vue';
import WeatherSource from './WeatherSource.vue';
import { CompassRose } from '@aos/ui';
import type { Reading } from './sailing';
import type { GraphicsChoice } from './graphics';

const props = defineProps<{
  ship: Reading;
  compact: boolean;
  collapsed: boolean;
  online: boolean;
  renderer: string;
  recommendation: QualityPreset;
  sound: SoundSettings;
  soundStatus?: SessionState['soundStatus'];
}>();
const quality = defineModel<GraphicsChoice>('quality', { required: true });
const emit = defineEmits<{
  expand: [];
  settings: [open: boolean];
  sound: [patch: Partial<SoundSettings>, previewOnly?: boolean];
}>();
const muted = computed({
  get: () => props.sound.muted,
  set: (value: boolean) => emit('sound', { muted: value }),
});
const levels = { volume: 'Master volume', ambient: 'Ambience', effects: 'Effects' };
function level(key: keyof typeof levels, event: Event) {
  if (event.target instanceof HTMLInputElement)
    emit('sound', { [key]: event.target.valueAsNumber }, event.type === 'input');
}
const settings = ref<HTMLDialogElement>();
const waypoint = computed(() => {
  const { pos, target } = props.ship;
  return target ? Math.atan2(target.x - pos.x, target.z - pos.z) : null;
});
function openSettings() {
  settings.value?.showModal();
  emit('settings', true);
}
function closeSettings() {
  settings.value?.close();
}
defineExpose({ openSettings, closeSettings });
</script>

<template>
  <section aria-label="Navigation instruments" :class="{ collapsed }">
    <button
      v-if="collapsed"
      class="expand"
      aria-label="Compass and wind"
      aria-controls="sailing-tools"
      @click="emit('expand')"
    ></button>
    <CompassRose
      detailed-wind
      :heading-rad="ship.headingRad"
      :wind-from-rad="ship.windFromRad"
      :wind-speed-ms="ship.windSpeedMs"
      :sailing-wind-ms="ship.sailingWindMs"
      :no-go-half-angle-rad="ship.noGoHalfAngleRad"
      :at-anchor="ship.anchored"
      :rowing="ship.rowingPhase"
      :waypoint-bearing-rad="waypoint"
    />
    <footer v-if="compact && !collapsed">
      <WeatherSource :online="online" :source="ship.source" :stale="ship.stale" />
      <button aria-haspopup="dialog" @click="openSettings">Settings</button>
    </footer>
    <PracticeLinks v-if="compact && !collapsed" />
    <slot v-if="compact && !collapsed"></slot>
    <dialog
      ref="settings"
      :class="{ wide: !compact }"
      aria-labelledby="settings-title"
      @keydown.stop
      @close="emit('settings', false)"
    >
      <header>
        <h2 id="settings-title">{{ compact ? 'Settings' : 'Menu' }}</h2>
        <button aria-label="Close" @click="closeSettings">×</button>
      </header>
      <div v-if="!compact" class="aboard">
        <slot name="details"></slot>
        <slot></slot>
        <HelmKeys />
        <PracticeLinks />
      </div>
      <form method="dialog">
        <h3 v-if="!compact">Settings</h3>
        <label for="quality">Graphics quality</label>
        <select id="quality" v-model="quality" aria-describedby="recommendation adapter">
          <option value="auto">Automatic</option>
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
        </select>
        <p id="recommendation">
          Recommended <strong>{{ recommendation }}</strong>
          <template v-if="quality === 'auto'">. Detail drops when that keeps sailing smooth.</template>
        </p>
        <details>
          <summary>Graphics adapter</summary>
          <small id="adapter">{{ renderer || 'Graphics adapter unavailable' }}</small>
        </details>
        <slot name="settings"></slot>
        <label class="sound"><input v-model="muted" type="checkbox" /> Mute sound</label>
        <label v-for="(label, key) in levels" :key="key" class="level">
          {{ label }}
          <input
            type="range"
            min="0"
            max="100"
            :aria-label="label"
            :aria-valuetext="sound[key] + '%'"
            :value="sound[key]"
            @input="level(key, $event)"
            @change="level(key, $event)"
          />
          <span>{{ sound[key] }}%</span>
        </label>
        <small v-if="soundStatus" role="status">
          <template v-if="soundStatus === 'saving'">Saving sound settings…</template>
          <template v-else-if="soundStatus === 'unavailable'">Sound settings apply to this tab only.</template>
          <template v-else-if="soundStatus === 'conflict' || soundStatus === 'unsaved'">
            {{
              soundStatus === 'conflict'
                ? 'Sound changed elsewhere. Review these levels before saving.'
                : 'Sound settings were not saved.'
            }}
            <button type="button" @click="emit('sound', {})">Retry save</button>
          </template>
          <template v-else>Sound settings apply to all your captains.</template>
        </small>
        <WeatherSource v-if="!compact" :online="online" :source="ship.source" :stale="ship.stale" />
        <button v-if="compact">Done</button>
      </form>
    </dialog>
  </section>
</template>

<style scoped>
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 0.75rem;
}
header button {
  font-size: 1.35em;
  padding: 0;
  width: 36px;
}
header h2,
h3 {
  margin: 0;
}
h3 {
  font:
    600 1.15em Georgia,
    serif;
  color: #ffdf9e;
}
section {
  --compass-size: 6.25em;
  width: 18em;
}
footer,
.sound {
  display: flex;
  align-items: center;
  gap: 0.55em;
}
footer {
  justify-content: space-between;
  margin-top: 0.25em;
  border-top: 1px solid #d5b27552;
  padding-top: 0.48em;
}
small,
a {
  color: #efdbb7;
}
button,
:deep(select) {
  font: inherit;
  color: #ffe4ae;
  border-radius: 4px;
  background: #1a3745;
  border: 1px solid #ac925e;
  padding: 0.45em 0.75em;
  cursor: pointer;
  min-height: 36px;
}
button:hover,
button:active {
  background: #ffdc95;
  color: #102633;
}
:focus-visible {
  outline: 2px solid #96edff;
  outline-offset: 3px;
}
dialog {
  width: min(24.8rem, var(--safe-width) - 2.2rem);
  max-height: calc(var(--safe-height) - 5rem);
  padding: 1.4rem;
  font:
    1rem/1.45 system-ui,
    sans-serif;
  color: #fff4d6;
  background: #102633;
  border: 1px solid #d5b275;
  border-radius: 8px;
  box-shadow:
    inset 0 0 0 4px #0f202c,
    0 8px 36px #07162588;
}
dialog::backdrop {
  background: #081822aa;
}
/* On a wide screen the captain and the keys stand on the left, the settings on the right. */
.wide {
  width: min(46rem, var(--safe-width) - 5rem);
}
.wide[open] {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  align-items: start;
  column-gap: 2rem;
}
.wide header {
  grid-column: 1 / -1;
}
.wide form {
  margin-top: 0;
  padding: 0 0 0 2rem;
  border-top: 0;
  border-left: 1px solid #d5b27552;
}
.aboard {
  display: grid;
  gap: 1rem;
}
form {
  border-top: 1px solid #d5b27552;
  padding-top: 0.75em;
  margin-top: 0.75em;
  display: grid;
  gap: 0.5em;
}
h2 {
  margin: 0 0 0.4em;
  font:
    600 1.6em Georgia,
    serif;
  color: #ffdf9e;
}
p {
  margin: 0;
}
strong {
  text-transform: capitalize;
  color: #a9e7ef;
}
summary {
  cursor: pointer;
  color: #efdbb7;
  font-size: 0.88em;
}
#adapter {
  overflow-wrap: anywhere;
}
.sound {
  border-top: 1px solid #d5b27552;
  margin-top: 0.5em;
  padding-top: 0.8em;
  cursor: pointer;
}
input {
  accent-color: #ffdf9e;
  width: 1.15em;
  height: 1.15em;
}
.level {
  display: grid;
  grid-template-columns: 7.5em minmax(0, 1fr) 3em;
  gap: 0.4em;
  align-items: center;
  font-size: 0.9em;
}
.level input {
  width: 100%;
  margin: 0;
  height: 2em;
}
.level span {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
@media (max-width: 380px) {
  .level {
    grid-template-columns: 1fr auto;
    row-gap: 0;
  }
  .level input {
    grid-column: 1 / -1;
    grid-row: 2;
  }
}
@media (max-width: 870px), (max-height: 520px) {
  section {
    --compass-size: 6.7em;
    --compass-gap: 0.45em;
    width: 18em;
  }
}
.collapsed {
  --compass-size: 64px;
  width: var(--compass-size);
  border: none;
  border-radius: 50%;
  padding: 0;
  background: none;
  box-shadow: 0 2px 8px #06141c80;
}
.collapsed :deep(.readings) {
  display: none;
}
.expand {
  position: absolute;
  inset: 0;
  border: none;
  border-radius: 50%;
  background: transparent;
  touch-action: manipulation;
}
.expand:active {
  background: #ffe4ae33;
}
</style>
