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
let active: { button: EventTarget | null; pointerId?: number; startedAt: number } | null = null;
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
  active = {
    button: event.currentTarget,
    pointerId: event instanceof PointerEvent ? event.pointerId : undefined,
    startedAt: performance.now(),
  };
  emit('steer', rudder);
}

// On touch, the previous button can blur *after* the new button has sent its tap.
// Only cancel a held input owned by this button. Window blur still stops every command.
function cancelHeld(event: FocusEvent | PointerEvent): void {
  if (!active || active.button !== event.currentTarget) return;
  if (event instanceof PointerEvent && event.pointerId !== active.pointerId) return;
  stop();
}

function release(event: PointerEvent | KeyboardEvent): void {
  if (event instanceof KeyboardEvent && event.key !== ' ' && event.key !== 'Enter') return;
  if (!active || active.button !== event.currentTarget) return;
  if (active.pointerId !== (event instanceof PointerEvent ? event.pointerId : undefined)) return;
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
      :aria-keyshortcuts="direction.rudder === -1 ? 'A ArrowLeft' : 'D ArrowRight'"
      @pointerdown="start($event, direction.rudder)"
      @pointerup="release"
      @pointercancel="cancelHeld"
      @lostpointercapture="cancelHeld"
      @keydown="start($event, direction.rudder)"
      @keyup="release"
      @blur="cancelHeld"
      @click="syntheticClick($event, direction.rudder)"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <g :transform="direction.rudder === 1 ? 'translate(24 0) scale(-1 1)' : undefined">
          <path d="M20 20C20 11 15 7 5 7M9 2 3 7l6 5" stroke-width="2.3" />
          <path d="M15 20q0-7-6-8" />
        </g>
      </svg>
      <span>
        <span :class="{ 'wide-label': direction.rudder === 1 }">{{ direction.label }}</span>
        <span v-if="direction.rudder === 1" class="short-label">Stbd</span> <kbd>{{ direction.key }}</kbd>
      </span>
    </button>
    <button
      type="button"
      aria-label="Lower sails"
      aria-keyshortcuts="S ArrowDown"
      :disabled="!ready || docked || !!anchor || sails === 'furled'"
      @click="emit('sails', adjacentSailPlan(props.sails, -1))"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M8 3v4m0 11v3M2 7h12M4 7q-3 5-1 11 5-2 10 0-3-6-1-11" />
        <path d="M19 5v14m-3-4 3 4 3-4" stroke-width="2.1" />
      </svg>
      <span>Lower <kbd>S</kbd></span>
    </button>
    <button
      type="button"
      aria-label="Reef sails"
      :disabled="!ready || docked || !!anchor"
      :aria-pressed="sails === 'reefed'"
      @click="emit('sails', 'reefed')"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 2v3m0 11v6M3 5h18M6 5q-2 4-1 9m13-9q-2 4 1 9M4 14q8-2 16 0l1 3q-9-2-18 0Z" />
        <path d="m8 12-1 7m9-7 1 7" />
      </svg>
      <span>Reef</span>
    </button>
    <button
      type="button"
      aria-label="Raise sails"
      aria-keyshortcuts="W ArrowUp"
      :disabled="!ready || docked || !!anchor || sails === 'full'"
      @click="emit('sails', adjacentSailPlan(props.sails, 1))"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M8 2v2m0 15v3M2 4h12M4 4q-3 8-1 16 5-2 10 0-3-8-1-16" />
        <path d="M19 19V5m-3 4 3-4 3 4" stroke-width="2.1" />
      </svg>
      <span>Raise <kbd>W</kbd></span>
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
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 3l12 12m6-12L9 15M14 16l2-2 3 1 3 4-3 3-4-3ZM10 16l-2-2-3 1-3 4 3 3 4-3Z" />
      </svg>
      <span class="oar-label">{{ rowLabel }} <kbd>O</kbd></span>
      <span class="oar-toggle">Row</span>
    </button>
    <button
      type="button"
      aria-label="Anchor"
      aria-keyshortcuts="X"
      :aria-pressed="!!anchor"
      :disabled="!ready || docked || anchor === 'weighing'"
      @click="emit('anchor', !anchor)"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="4.5" r="2.5" />
        <path d="M12 7v15M6 10h12M3 15c2 5 6 4 9 7 3-3 7-2 9-7M3 18l-.5-4 4 1m11 0 4-1-.5 4" />
      </svg>
      <span>Anchor <kbd>X</kbd></span>
    </button>
  </section>
</template>

<style scoped>
.helm-controls {
  display: grid;
  grid-template-columns: repeat(7, auto);
  gap: 0.2em;
  padding: 0.32em;
}
section.helm-controls button {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.15em;
  min-width: 4.3em;
  min-height: max(44px, 3.35em);
  padding: 0.2em 0.58em;
  line-height: 1.15;
  touch-action: none;
  user-select: none;
  background: linear-gradient(#2c4756, #182f3d);
  border-color: #9d8259;
  box-shadow:
    inset 0 1px #ffefce30,
    0 1px 1px #050f17;
}
.helm-controls svg {
  width: 1.4em;
  height: 1.4em;
  fill: none;
  stroke: var(--hud-gold, #ffda98);
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.helm-controls kbd {
  position: absolute;
  top: 0.27em;
  right: 0.3em;
  padding: 0 0.16em;
  border: 1px solid #e8c78861;
  border-radius: 0.25em;
  background: #0c202a;
}
section.helm-controls button:disabled {
  color: #b7c2c3;
  background: #192b35;
  border-color: #56636a;
  box-shadow: none;
}
.helm-controls button:disabled svg {
  stroke: currentColor;
}
.helm-controls button:disabled kbd {
  color: inherit;
  border-color: #56636a;
}
section.helm-controls button:enabled:hover {
  background: linear-gradient(#3c6070, #244457);
  border-color: var(--hud-gold, #ffda98);
}
section.helm-controls button[aria-pressed='true'],
section.helm-controls button:enabled:active {
  background: #0f2531;
  border-color: var(--hud-gold, #ffda98);
  box-shadow:
    inset 0 2px 4px #0009,
    inset 0 -3px var(--hud-gold, #ffda98);
}
/* Separate the rudder, sail plan and deck commands. */
.helm-controls button:nth-child(3),
.helm-controls button:nth-child(6) {
  margin-inline-start: 0.4em;
}
.short-label,
.oar-toggle {
  display: none;
}
@media (max-width: 720px), (max-width: 1000px) and (max-height: 500px) {
  section.helm-controls {
    box-sizing: border-box;
    justify-self: center;
    width: min(100%, 640px);
    /* Keep Lower and Anchor inside their targets as the HUD scale grows. */
    grid-template-columns: 1fr 1fr 1.08fr 1fr 1fr 1fr 1.2fr;
    gap: clamp(2px, 0.65cqi, 5px);
    padding: 3px;
    font-size: min(1em, 4cqi, 16px);
  }
  section.helm-controls button[type='button'] {
    min-width: 0;
    min-height: clamp(48px, 3.35em, 52px);
    margin-inline-start: 0;
    padding: 2px 0;
    gap: 2px;
  }
  .helm-controls svg {
    width: 20px;
    height: 20px;
  }
  .helm-controls button:nth-child(-n + 2) svg {
    width: 24px;
    height: 24px;
  }
  .helm-controls kbd,
  .oar-label {
    display: none;
  }
  .oar-toggle {
    display: inline;
  }
}
@container helm-space (width < 300px) {
  section.helm-controls {
    grid-template-columns: repeat(10, minmax(0, 1fr));
    font-size: min(1em, 5cqi);
  }
  .helm-controls button {
    grid-column: span 2;
  }
  .helm-controls button:nth-last-child(-n + 2) {
    grid-column: span 5;
    flex-direction: row;
    gap: 0.45em;
    min-height: 44px;
  }
}
@container helm-space (max-width: 40em) {
  .wide-label {
    display: none;
  }
  .short-label {
    display: inline;
  }
}
</style>
