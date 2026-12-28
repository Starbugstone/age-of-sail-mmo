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
const windowsGraphics = /Windows/.test(navigator.userAgent);
const browserName = /Edg\//.test(navigator.userAgent)
  ? 'Microsoft Edge'
  : /Chrome\//.test(navigator.userAgent)
    ? 'Google Chrome'
    : 'your browser';
const nvidiaActive = computed(() => /NVIDIA|GeForce|Quadro/i.test(props.renderer));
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
      class="m-window"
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
          <p v-if="nvidiaActive" role="status">NVIDIA graphics is active.</p>
          <details class="gpu-help">
            <summary>Use NVIDIA or another dedicated GPU</summary>
            <p>
              The game already requests high-performance graphics. Your browser and operating system choose the adapter.
            </p>
            <template v-if="windowsGraphics">
              <a href="ms-settings:display-advancedgraphics">Open Windows graphics settings</a>
              <ol>
                <li>Select {{ browserName }}. If it is missing, add the browser as a desktop app.</li>
                <li>Choose <strong>Options → High performance</strong> and select your NVIDIA GPU, then save.</li>
                <li>Fully close and restart {{ browserName }}, reopen the game and check the adapter above.</li>
              </ol>
              <small>If the link does not open, go to Windows Settings → System → Display → Graphics.</small>
            </template>
            <p v-else>
              Choose high-performance graphics for your browser in your computer's graphics settings, then restart the
              browser and check the adapter above.
            </p>
            <p>This setting is managed by your computer; the game cannot switch GPUs by name.</p>
          </details>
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
section {
  --compass-size: 104px;
  --compass-gap: 0.85em;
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
  border-top: 1px solid var(--m-line);
  padding-top: 0.48em;
}
small,
a {
  color: var(--m-dim);
}
button,
:deep(select) {
  font: inherit;
  font-weight: 700;
  color: var(--m-title);
  border-radius: 6px;
  background: var(--m-raised);
  border: 1px solid var(--m-brass);
  padding: 0.45em 0.75em;
  cursor: pointer;
  min-height: 40px;
}
:deep(option) {
  background: #1c120b;
}
:focus-visible {
  outline: 2px solid var(--m-focus);
  outline-offset: 3px;
}
dialog {
  width: min(26rem, var(--safe-width) - 1.5rem);
}
header button {
  width: 40px;
  padding: 0;
  font-size: 1.35em;
}
/* On a wide screen the captain and the keys stand on the left, the settings on the right. */
.wide {
  width: min(50rem, var(--safe-width) - 5rem);
}
.wide[open] {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  align-items: start;
}
.wide header {
  grid-column: 1 / -1;
}
.wide form {
  margin-block: 1.2rem;
  border-left: 1px solid var(--m-line);
}
.aboard {
  display: grid;
  gap: 1rem;
  padding: 1.2rem 1.6rem;
}
form {
  display: grid;
  gap: 0.6em;
  padding: 0 1.6rem;
  margin-block: 1rem;
}
label {
  font-weight: 700;
}
p {
  margin: 0;
}
strong {
  text-transform: capitalize;
  color: var(--m-sea);
}
summary {
  cursor: pointer;
  color: var(--m-dim);
}
#adapter {
  overflow-wrap: anywhere;
}
.sound {
  border-top: 1px solid var(--m-line);
  margin-top: 0.5em;
  padding-top: 0.8em;
  cursor: pointer;
}
input {
  accent-color: var(--m-title);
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
.collapsed {
  --compass-size: 64px;
  width: var(--compass-size);
  border: none;
  border-radius: 50%;
  padding: 0;
  background: none;
  box-shadow: 0 2px 8px #0008;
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
  background: var(--m-tint);
}
</style>
