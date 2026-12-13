<script setup lang="ts">
import { computed, ref } from 'vue';
import type { QualityPreset } from '@aos/contracts';
import { CompassRose } from '@aos/ui';
import type { Reading } from './sailing';
import type { GraphicsChoice } from './graphics';

const props = defineProps<{
  ship: Reading;
  collapsed: boolean;
  online: boolean;
  renderer: string;
  recommendation: QualityPreset;
}>();
const quality = defineModel<GraphicsChoice>('quality', { required: true });
const muted = defineModel<boolean>('muted', { required: true });
const emit = defineEmits<{ expand: []; settings: [open: boolean] }>();
const settings = ref<HTMLDialogElement>();
const waypoint = computed(() => {
  const { pos, target } = props.ship;
  return target ? Math.atan2(target.x - pos.x, target.z - pos.z) : null;
});
function openSettings() {
  settings.value?.showModal();
  emit('settings', true);
}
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
      :no-go-half-angle-rad="ship.noGoHalfAngleRad"
      :at-anchor="ship.anchored"
      :rowing="ship.rowingPhase"
      :waypoint-bearing-rad="waypoint"
    />
    <footer v-show="!collapsed">
      <small v-if="online && (ship.source === 'met-norway' || ship.source === 'open-meteo')">
        {{ ship.source === 'met-norway' ? 'MET Norway' : 'Open-Meteo.com' }} ·
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a><br />
        {{ ship.stale ? 'Stale blend' : 'Interpolated wind' }}
      </small>
      <small v-else>{{
        online ? (ship.source === 'fallback' ? 'Fallback weather' : 'Regional weather') : 'Solo · simulated wind'
      }}</small>
      <button aria-haspopup="dialog" @click="openSettings">Settings</button>
    </footer>
    <div v-if="$slots.default" v-show="!collapsed"><slot></slot></div>
    <dialog ref="settings" aria-labelledby="settings-title" @keydown.stop @close="emit('settings', false)">
      <form method="dialog">
        <h2 id="settings-title">Settings</h2>
        <label for="quality">Graphics quality</label>
        <select id="quality" v-model="quality" aria-describedby="recommendation adapter">
          <option value="auto">Automatic</option>
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
        </select>
        <p id="recommendation">
          Recommended <strong>{{ recommendation }}</strong>
        </p>
        <small id="adapter">{{ renderer || 'Graphics adapter unavailable' }}</small>
        <slot name="settings"></slot>
        <label class="sound"><input v-model="muted" type="checkbox" /> Mute sound</label>
        <button>Done</button>
      </form>
    </dialog>
  </section>
</template>

<style scoped>
section {
  --compass-size: 7em;
  width: 18.5em;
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
select {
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
  width: min(22rem, var(--safe-width) - 5rem);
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
form {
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
#adapter {
  overflow-wrap: anywhere;
}
.sound {
  border-top: 1px solid #d5b27552;
  margin-top: 0.5em;
  padding: 0.8em 0;
  cursor: pointer;
}
input {
  accent-color: #ffdf9e;
  width: 1.15em;
  height: 1.15em;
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
