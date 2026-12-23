<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import FactionPennant from './FactionPennant.vue';
import {
  changeSentence,
  exactSilver,
  plateSilver,
  scalePercent,
  scoreChange,
  signedScore,
  silverChange,
  steps,
} from './fleetStanding';
import { standingStep } from './factions';

/**
 * The fleet's faction standing and the captain's purse, always in sight
 * (docs/navigation-and-hud.md#fleet-standing-and-purse). A modal window covers and disables
 * everything behind it, so the plate moves into the window on top and stays at the same place. It
 * keeps its dark wood there: the three pennants are drawn for it and would fade on paper.
 */
const props = defineProps<{
  score?: number;
  scoreFailed?: boolean;
  purse?: number;
  purseFailed?: boolean;
  bank?: number;
  guest?: boolean;
}>();
const emit = defineEmits<{ check: [] }>();

const step = computed(() => (props.score === undefined ? undefined : standingStep(props.score)));
const summary = computed(
  () =>
    'Fleet standing: ' +
    (step.value ? step.value.label + ', ' + signedScore(props.score!) : 'not known yet') +
    '. Purse: ' +
    (props.purse === undefined ? 'not known yet' : exactSilver(props.purse) + ' silver'),
);

// The window on top of the others, in the order they opened.
const windows: HTMLDialogElement[] = [];
const host = shallowRef<HTMLDialogElement>();
const plate = ref<HTMLElement>();
const toggle = ref<HTMLButtonElement>();
const open = ref(false);
function findHost(records: MutationRecord[]) {
  for (const { type, target } of records)
    if (type === 'attributes' && target instanceof HTMLDialogElement && target.open && !windows.includes(target))
      windows.push(target);
  while (windows.length && !(windows.at(-1)!.isConnected && windows.at(-1)!.open)) windows.pop();
  host.value = windows.at(-1);
}
const watcher = new MutationObserver((records) => {
  // The HUD rewrites its text several times a second. Only a window opening, closing or leaving matters.
  if (records.some((r) => r.type === 'attributes') || (host.value && !host.value.isConnected)) findHost(records);
});
watch(host, () => (open.value = false));

function show(on: boolean) {
  if (on === open.value) return;
  open.value = on;
  if (!on) void nextTick(() => toggle.value?.focus({ preventScroll: true }));
}
function away(e: Event) {
  if (open.value && e.target instanceof Node && !plate.value?.contains(e.target)) open.value = false;
}
/** Escape closes this panel first, then whatever it stands on. */
function escape(e: KeyboardEvent) {
  if (!open.value || e.code !== 'Escape') return;
  e.preventDefault();
  e.stopImmediatePropagation();
  show(false);
}

// A change shows beside its value for a few seconds and is said once.
const SHOWN_MS = 4500;
const scoreDelta = ref(0),
  purseDelta = ref(0),
  spoken = ref('');
let fade: ReturnType<typeof setTimeout> | undefined, speak: ReturnType<typeof setTimeout> | undefined;
let unsaid = { score: 0, purse: 0 };
watch([() => props.score, () => props.purse], ([score, purse], [oldScore, oldPurse]) => {
  const moved = {
    score: score !== undefined && oldScore !== undefined ? score - oldScore : 0,
    purse: purse !== undefined && oldPurse !== undefined ? purse - oldPurse : 0,
  };
  if (!moved.score && !moved.purse) return;
  scoreDelta.value += moved.score;
  purseDelta.value += moved.purse;
  unsaid = { score: unsaid.score + moved.score, purse: unsaid.purse + moved.purse };
  clearTimeout(fade);
  fade = setTimeout(() => (scoreDelta.value = purseDelta.value = 0), SHOWN_MS);
  clearTimeout(speak);
  speak = setTimeout(() => {
    spoken.value = changeSentence({ now: props.score, delta: unsaid.score }, { now: props.purse, delta: unsaid.purse });
    unsaid = { score: 0, purse: 0 };
  }, 700);
});

onMounted(() => {
  watcher.observe(document.getElementById('hud') ?? document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['open'],
  });
  window.addEventListener('keydown', escape, true);
  window.addEventListener('pointerdown', away, true);
});
onBeforeUnmount(() => {
  watcher.disconnect();
  clearTimeout(fade);
  clearTimeout(speak);
  window.removeEventListener('keydown', escape, true);
  window.removeEventListener('pointerdown', away, true);
});
</script>

<template>
  <Teleport :to="host ?? 'body'" :disabled="!host">
    <section ref="plate" class="fleet-standing m-wood" :class="{ covering: !!host }" aria-label="Faction and purse">
      <button
        ref="toggle"
        type="button"
        class="plate"
        data-testid="fleet-standing"
        :aria-label="summary"
        :aria-expanded="open"
        aria-controls="fleet-standing-panel"
        @click="show(!open)"
      >
        <span class="cell">
          <FactionPennant :side="step?.side" />
          <span class="two">
            <b data-testid="hud-faction">{{ step?.side ?? '—' }}</b>
            <small v-if="scoreDelta" class="moved" :class="scoreDelta > 0 ? 'up' : 'down'"
              >Fleet {{ scoreChange(scoreDelta) }}</small
            >
            <small v-else>Fleet {{ score === undefined ? '' : signedScore(score) }}</small>
          </span>
        </span>
        <span class="cell purse">
          <svg class="coins" viewBox="0 0 24 24" aria-hidden="true">
            <ellipse cx="9" cy="7" rx="6" ry="2.8" />
            <path d="M3 7v4c0 1.5 2.7 2.8 6 2.8M3 11v4c0 1.5 2.7 2.8 6 2.8" />
            <ellipse cx="15.5" cy="12.5" rx="5.5" ry="2.6" />
            <path d="M10 12.5v5c0 1.4 2.5 2.6 5.5 2.6s5.5-1.2 5.5-2.6v-5M10 15c0 1.4 2.5 2.6 5.5 2.6S21 16.4 21 15" />
          </svg>
          <span class="two">
            <b data-testid="hud-purse">{{ purse === undefined ? '—' : plateSilver(purse) }}</b>
            <small v-if="purseDelta" class="moved" :class="purseDelta > 0 ? 'up' : 'down'" data-testid="purse-change">{{
              silverChange(purseDelta)
            }}</small>
            <small v-else>silver</small>
          </span>
        </span>
      </button>
      <span class="spoken" aria-live="polite">{{ spoken }}</span>
      <div v-if="open" id="fleet-standing-panel" class="panel" role="region" aria-label="Standing and purse in detail">
        <header>
          <h2>Fleet standing</h2>
          <button type="button" class="shut" aria-label="Close standing and purse" @click="show(false)">×</button>
        </header>
        <template v-if="step">
          <p class="reading">
            <FactionPennant :side="step.side" />
            <strong>{{ step.label }}</strong>
            <span>{{ signedScore(score!) }}</span>
          </p>
          <div class="scale" aria-hidden="true">
            <b :style="{ left: scalePercent(-steps.member) + '%', right: 100 - scalePercent(steps.member) + '%' }"></b>
            <i :style="{ left: scalePercent(score!) + '%' }"></i>
          </div>
          <p class="ends">
            <span
              >Pirates<br /><small>from {{ signedScore(-steps.member) }}</small></span
            >
            <span>Neutral<br /><small>between</small></span>
            <span
              >Merchants<br /><small>from {{ signedScore(steps.member) }}</small></span
            >
          </p>
        </template>
        <p v-else>{{ scoreFailed ? 'Could not read the standing.' : 'Reading the standing…' }}</p>
        <p>One standing for your whole fleet: every captain shares it.</p>
        <ul>
          <li>Report a pirate, or warn a merchant: towards the merchants.</li>
          <li>Demand tribute, or sell a convoy route: towards the pirates.</li>
          <li>From {{ steps.trust }}, either side trusts the fleet and pays more for some signals.</li>
        </ul>
        <h3>Purse</h3>
        <p class="reading">
          <strong v-if="purse !== undefined">{{ exactSilver(purse) }} silver</strong>
          <span v-else>{{ purseFailed ? 'Could not read the purse.' : 'Counting the coins…' }}</span>
        </p>
        <p>
          Carried by this captain alone.
          <template v-if="bank !== undefined"
            >The fleet bank held {{ exactSilver(bank) }} silver when last seen.</template
          >
          <template v-if="guest">Guest standing and silver last until you leave.</template>
        </p>
        <button v-if="scoreFailed || purseFailed" type="button" class="again" @click="emit('check')">
          Check again
        </button>
      </div>
    </section>
  </Teleport>
</template>

<style scoped src="./fleetStanding.css"></style>
