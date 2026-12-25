<script setup lang="ts">
/** The goal in hand and its next step: under the small chart, or one line over the sea on a phone and on the quay. */
import { computed, inject, shallowRef, watch } from 'vue';
import type { Vec2 } from '@aos/contracts';
import { UiIcon } from '@aos/ui';
import { cargoPlanKey } from '../cargoPlan';
import { portRange } from '../portSearch';
import { nextStep, progress, type Bearings, type Step } from './logGuide';
import { paths, type Goal, type LogState } from './logRules';

const props = defineProps<{
  goal: Goal;
  log: LogState;
  ship: Bearings;
  /** Where her course ends now. */
  bound?: string;
  compact?: boolean;
  ashore?: boolean;
}>();
const emit = defineEmits<{ open: []; course: [to: Vec2] }>();
const plan = inject(cargoPlanKey, null)?.plan;
const step = shallowRef<Step>(nextStep(props.goal, props.log, props.ship, plan?.value));
let writtenAt = props.ship.utcMs;
const write = () => {
  writtenAt = props.ship.utcMs;
  step.value = nextStep(props.goal, props.log, props.ship, plan?.value);
};
watch(() => [props.goal, props.log, plan?.value, props.ship.laden], write);
// Bearings arrive five times a second. The words change far less often.
watch(
  () => props.ship,
  (ship) => {
    if (ship.utcMs - writtenAt >= 1000) write();
  },
);
const done = computed(() => progress(props.log, props.goal).now);
const path = computed(() => paths.find((p) => p.id === props.goal.path)!.name);
const count = (value: number) => (props.goal.measure.endsWith('Minor') ? Math.floor(value / 100) : value);
const place = computed(() => (props.ashore ? undefined : step.value.place));
const offer = computed(() => (place.value?.name === props.bound ? undefined : place.value));
/** One tap does the next useful thing: a course when there is somewhere new to go, else the log. */
function act() {
  if (offer.value) emit('course', offer.value.at);
  else emit('open');
}
</script>

<template>
  <section
    v-if="compact || ashore"
    class="pill"
    :class="{ ashore }"
    aria-label="Current goal"
    data-testid="quest-tracker"
  >
    <button type="button" class="book" aria-label="Captain’s log" aria-haspopup="dialog" @click="emit('open')">
      <UiIcon name="log" />
    </button>
    <button
      type="button"
      class="next"
      :aria-label="goal.title + '. ' + step.text + (offer ? ' Set course.' : '')"
      @click="act"
    >
      <strong>{{ goal.title }}</strong>
      <span class="say">{{ step.text }}</span>
      <span v-if="place" class="away"><UiIcon v-if="offer" name="chart" />{{ portRange(place.range) }}</span>
    </button>
  </section>
  <section v-else class="card" aria-label="Current goal" data-testid="quest-tracker">
    <button type="button" class="title" aria-haspopup="dialog" aria-keyshortcuts="L" @click="emit('open')">
      <small
        >{{ path }}<template v-if="goal.target > 1"> · {{ count(done) }} of {{ count(goal.target) }}</template></small
      >
      <kbd class="m-key" aria-hidden="true">L</kbd>
      <strong>{{ goal.title }}</strong>
    </button>
    <span v-if="goal.target > 1" class="bar" aria-hidden="true"
      ><span :style="{ width: (done / goal.target) * 100 + '%' }"></span
    ></span>
    <p>{{ step.text }}</p>
    <button v-if="offer" type="button" class="sail" @click="act">Set course · {{ portRange(offer.range) }}</button>
  </section>
</template>

<style scoped>
section {
  --brass: var(--m-brass, #cda45e);
  --bright: var(--m-title, #f5d797);
  box-sizing: border-box;
  background: var(--m-panel, #102633e8);
  box-shadow: var(--m-frame, 0 0 0 1px #d5b275b3, 0 2px 12px #0f172540);
  color: var(--m-text, #f8ecd3);
  /* Not tabular: that widens the commas of the serif face. */
  font-variant-numeric: lining-nums;
  pointer-events: auto;
}
button {
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
  touch-action: manipulation;
}
strong {
  color: var(--bright);
  font-family: var(--m-serif, Georgia, serif);
  font-weight: 600;
  line-height: 1.2;
}
button:focus-visible {
  outline: 2px solid var(--m-focus, #9beaf5);
  outline-offset: -2px;
}
.card {
  display: grid;
  gap: 5px;
  padding: 9px 12px 11px;
  border-radius: 8px;
}
.title {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0 6px;
  padding: 0;
  text-align: left;
}
.title strong {
  grid-column: 1 / -1;
  font-size: 17px;
}
.title small {
  align-self: center;
  color: var(--m-dim, #d3bf9b);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.04em;
}
kbd {
  padding: 0 0.4em;
  border: 1px solid #cda45e99;
  border-radius: 3px;
  color: var(--bright);
  font: 700 11px/1.5 var(--m-sans, system-ui, sans-serif);
}
p {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.35;
}
.bar {
  height: 5px;
  overflow: hidden;
  border-radius: 3px;
  background: #0a0604;
}
.bar span {
  display: block;
  height: 100%;
  background: linear-gradient(180deg, #ffe9b4, #d49d48);
}
.sail {
  min-height: 34px;
  border: 1px solid #7d5c2c;
  border-radius: 5px;
  background: var(--m-raised, #1a3745);
  color: var(--bright);
  font-weight: 700;
}
@media (hover: hover) {
  .sail:hover {
    border-color: #ffe9b4;
  }
}

.pill {
  display: flex;
  max-width: 100%;
  border-radius: 23px;
  font-size: 13px;
}
.book {
  --icon: 23px;
  flex: none;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border-right: 1px solid #cda45e59;
  color: var(--bright);
}
.next {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0 9px;
  min-width: 0;
  min-height: 44px;
  align-content: center;
  padding: 4px 16px 4px 10px;
  text-align: left;
}
.next > :is(strong, .say) {
  grid-column: 1;
}
.next strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.say {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-height: 1.2;
}
.away {
  --icon: 20px;
  grid-area: 1 / 2 / 3 / 3;
  display: grid;
  align-content: center;
  justify-items: center;
  color: var(--bright);
  font-size: 12px;
  font-weight: 700;
  line-height: 1.2;
  white-space: nowrap;
}
.ashore {
  max-width: min(27rem, 100%);
}
</style>
