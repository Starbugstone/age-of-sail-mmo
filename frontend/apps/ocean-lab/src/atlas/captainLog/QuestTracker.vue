<script setup lang="ts">
/** The goal in hand and its next step: under the small chart, or one line over the sea on a phone and on the quay. */
import { computed, shallowRef, watch } from 'vue';
import type { Vec2 } from '@aos/contracts';
import { portRange } from '../portSearch';
import { nextStep, progress, type Bearings, type Step } from './logGuide';
import { paths, type Goal, type LogState } from './logRules';

const props = defineProps<{ goal: Goal; log: LogState; ship: Bearings; compact?: boolean; ashore?: boolean }>();
const emit = defineEmits<{ open: []; course: [to: Vec2] }>();
const step = shallowRef<Step>(nextStep(props.goal, props.log, props.ship));
let writtenAt = props.ship.utcMs;
const write = () => {
  writtenAt = props.ship.utcMs;
  step.value = nextStep(props.goal, props.log, props.ship);
};
watch(() => [props.goal, props.log], write);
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
/** One tap does the next useful thing: a course when there is somewhere to go, else the log. */
function act() {
  if (step.value.place && !props.ashore) emit('course', step.value.place.at);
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
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M5 4.500C5 3.500 6 3 7 3h12v15H7c-1.200 0-2 .7-2 1.700S5.800 21.500 7 21.500h12V18M5 4.500v15M9 7.500h6M9 11h6"
        />
      </svg>
    </button>
    <button
      type="button"
      class="next"
      :aria-label="goal.title + '. ' + step.text + (step.place && !ashore ? ' Set course.' : '')"
      @click="act"
    >
      <strong>{{ goal.title }}</strong>
      <span
        ><template v-if="step.place && !ashore">{{ step.place.name }} · {{ portRange(step.place.range) }}</template
        ><template v-else>{{ step.text }}</template></span
      >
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
    <button v-if="step.place" type="button" class="sail" @click="act">
      Set course · {{ portRange(step.place.range) }}
    </button>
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
  flex: none;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border-right: 1px solid #cda45e59;
}
.book svg {
  width: 23px;
  fill: none;
  stroke: var(--bright);
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.next {
  display: grid;
  min-width: 0;
  min-height: 44px;
  align-content: center;
  padding: 2px 16px 2px 10px;
  text-align: left;
}
.next :is(strong, span) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ashore {
  max-width: min(27rem, 100%);
}
.ashore .next span {
  white-space: normal;
}
</style>
