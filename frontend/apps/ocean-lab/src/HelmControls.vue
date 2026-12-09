<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue';
import type { SailPlan, ShipAnchor, ShipRowing } from '@aos/contracts';
import { adjacentSailPlan } from './input';

const props = defineProps<{
  rowing: ShipRowing['phase'];
  docked: boolean;
  sails: SailPlan;
  anchor: ShipAnchor['phase'] | null;
  ready: boolean;
}>();
const emit = defineEmits<{
  row: [on: boolean];
  anchor: [down: boolean];
  sails: [plan: SailPlan];
  steer: [rudder: -1 | 0 | 1];
}>();

const sweepsOut = computed(() => props.rowing === 'running-out' || props.rowing === 'rowing');
const rowLabel = computed(
  () => ({ stowed: 'Row', 'running-out': 'Running out…', rowing: 'Ship oars', shipping: 'Shipping…' })[props.rowing],
);

const directions = [
  { rudder: -1, label: 'Port', key: 'A' },
  { rudder: 1, label: 'Starboard', key: 'D' },
] as const;
let active: { button: EventTarget | null; startedAt: number } | null = null;
let pulse: number | undefined;

function stop(): void {
  active = null;
  window.clearTimeout(pulse);
  emit('steer', 0);
}

function start(event: PointerEvent | KeyboardEvent, rudder: -1 | 1): void {
  if (event instanceof PointerEvent) {
    if (event.button !== 0 || !event.isPrimary || !(event.currentTarget instanceof HTMLButtonElement)) return;
    event.currentTarget.setPointerCapture(event.pointerId);
  } else {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    if (event.repeat) return;
  }
  window.clearTimeout(pulse);
  active = { button: event.currentTarget, startedAt: performance.now() };
  emit('steer', rudder);
}

function release(event: PointerEvent | KeyboardEvent): void {
  if (event instanceof KeyboardEvent && event.key !== ' ' && event.key !== 'Enter') return;
  if (active?.button !== event.currentTarget || !active) return;
  // A tap still gives the fixed-step simulation time to see the helm command.
  const remaining = 200 - (performance.now() - active.startedAt);
  active = null;
  if (remaining > 0) pulse = window.setTimeout(stop, remaining);
  else stop();
}

function syntheticClick(event: MouseEvent, rudder: -1 | 1): void {
  if (event.detail !== 0) return;
  window.clearTimeout(pulse);
  emit('steer', rudder);
  pulse = window.setTimeout(stop, 200);
}

onMounted(() => window.addEventListener('blur', stop));
onBeforeUnmount(() => {
  window.removeEventListener('blur', stop);
  stop();
});
</script>

<template>
  <section class="helm-controls" aria-label="Helm and sails">
    <button
      v-for="direction in directions"
      :key="direction.rudder"
      type="button"
      :disabled="!ready"
      :aria-label="`Steer ${direction.label.toLowerCase()}`"
      @pointerdown="start($event, direction.rudder)"
      @pointerup="release"
      @pointercancel="stop"
      @lostpointercapture="active && stop()"
      @keydown="start($event, direction.rudder)"
      @keyup="release"
      @blur="stop"
      @click="syntheticClick($event, direction.rudder)"
    >
      <span :class="{ 'wide-label': direction.rudder === 1 }">{{ direction.label }}</span>
      <span v-if="direction.rudder === 1" class="short-label">Stbd</span> <kbd>{{ direction.key }}</kbd>
    </button>
    <button
      type="button"
      aria-label="Lower sails"
      :disabled="!ready || docked || !!anchor || sails === 'furled'"
      @click="emit('sails', adjacentSailPlan(props.sails, -1))"
    >
      Lower <kbd>S</kbd>
    </button>
    <button
      type="button"
      aria-label="Reef sails"
      :disabled="!ready || docked || !!anchor"
      :aria-pressed="sails === 'reefed'"
      @click="emit('sails', 'reefed')"
    >
      Reef
    </button>
    <button
      type="button"
      aria-label="Raise sails"
      :disabled="!ready || docked || !!anchor || sails === 'full'"
      @click="emit('sails', adjacentSailPlan(props.sails, 1))"
    >
      Raise <kbd>W</kbd>
    </button>
    <button
      type="button"
      aria-label="Row"
      :aria-description="rowLabel"
      aria-keyshortcuts="O"
      :aria-pressed="sweepsOut"
      :disabled="!ready || !!anchor || docked"
      @click="emit('row', !sweepsOut)"
    >
      {{ rowLabel }} <kbd>O</kbd>
    </button>
    <button
      type="button"
      aria-label="Anchor"
      aria-keyshortcuts="X"
      :aria-pressed="!!anchor"
      :disabled="!ready || docked || anchor === 'weighing'"
      @click="emit('anchor', !anchor)"
    >
      Anchor <kbd>X</kbd>
    </button>
  </section>
</template>

<style scoped>
.helm-controls {
  display: grid;
  grid-template-columns: repeat(7, auto);
  gap: 0.3em;
  padding: 0.32em;
}
.helm-controls button {
  min-height: max(42px, 2.8em);
  touch-action: none;
  padding-inline: 0.63em;
}
.short-label {
  display: none;
}
@media (max-width: 720px) {
  .helm-controls {
    grid-template-columns: repeat(7, minmax(0, 1fr));
  }
  .helm-controls kbd {
    display: none;
  }
}
@container helm-space (max-width: 26em) {
  .helm-controls {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
@container helm-space (max-width: 30em) {
  .wide-label {
    display: none;
  }
  .short-label {
    display: inline;
  }
}
</style>
