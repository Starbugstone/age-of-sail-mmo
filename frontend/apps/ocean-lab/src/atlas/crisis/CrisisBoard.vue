<script setup lang="ts">
/** A town's crisis in full: what it needs, how far all captains are, and what follows for whom. */
import { computed } from 'vue';
import CrisisSign from './CrisisSign.vue';
import type { CrisisPage } from './crisisRules';
import { crisisBefore, crisisText, timeLeft, yourPart } from './crisisStory';
import { stageName } from './crisisWords';
import ReachSign from '../quest/ReachSign.vue';
import { reachOfCrisis } from '../quest/reach';
import { townWords } from '../quest/reachWords';

const props = defineProps<{ page: CrisisPage; town: string; solo: boolean; nowMs: number; pennant: boolean }>();
const text = computed(() => crisisText(props.page, props.town, props.solo));
const before = computed(() => crisisBefore(props.page));
const mine = computed(() => yourPart(props.page, props.pennant, props.nowMs));
const left = computed(() => timeLeft(props.page.untilMs - props.nowMs));
const clock = computed(() => {
  if (props.page.stage === 'peak' && props.page.met) return 'Relief starts in ' + left.value;
  return (
    { warning: 'Starts in ', peak: 'Time left: ', better: 'Lower prices end in ', worse: 'Higher prices end in ' }[
      props.page.stage
    ] + left.value
  );
});
const share = computed(() => Math.min(100, Math.floor((100 * props.page.got) / props.page.goal)));
const from = computed(() => {
  if (props.solo) return 'Solo world: only your own sales count here.';
  const { fleets } = props.page;
  const helped = ['No fleet has', '1 fleet has'][fleets] ?? fleets + ' fleets have';
  return 'All captains share this count. ' + helped + ' helped so far.';
});
</script>

<template>
  <section class="crisis-board" :data-stage="page.stage" :aria-label="stageName(page) + ' in ' + town">
    <header>
      <CrisisSign :stage="page.stage" />
      <div>
        <p class="lead">{{ text.lead }}</p>
        <p class="clock">{{ clock }}</p>
      </div>
    </header>
    <div class="reaches">
      <ReachSign :reach="reachOfCrisis(page.kind)" />
      <p class="from">{{ townWords(town, solo) }}</p>
    </div>
    <p v-if="page.stage === 'warning' || page.stage === 'peak'" class="before" data-testid="crisis-story">
      {{ before[0] }} <b>{{ before[1] }}</b>
    </p>
    <div v-if="page.stage === 'peak'" class="progress" data-testid="crisis-progress">
      <p>
        <strong>{{ page.got }} of {{ page.goal }} units</strong>
        <span v-if="page.got < page.goal"> · {{ page.goal - page.got }} still needed</span>
      </p>
      <div
        class="bar"
        role="progressbar"
        :aria-valuenow="Math.min(page.got, page.goal)"
        aria-valuemin="0"
        :aria-valuemax="page.goal"
        :aria-label="'Food brought to ' + town"
      >
        <i :style="{ width: share + '%' }"></i>
      </div>
      <p class="from">
        {{ from }}
      </p>
    </div>
    <dl>
      <template v-if="mine">
        <dt>Your part</dt>
        <dd data-testid="crisis-yours">{{ mine }}</dd>
      </template>
      <template v-for="[heading, words] in text.rows" :key="heading">
        <dt>{{ heading }}</dt>
        <dd>{{ words }}</dd>
      </template>
    </dl>
    <p v-if="solo && page.stage !== 'peak'" class="from">{{ from }}</p>
  </section>
</template>

<style scoped>
.crisis-board {
  color: var(--m-text);
  font: 16px/1.4 var(--m-sans);
}
header {
  display: flex;
  align-items: center;
  gap: 0.7em;
  margin-bottom: 0.7em;
}
header .crisis-sign {
  flex: none;
  width: 44px;
  height: 44px;
}
p {
  margin: 0;
}
.clock {
  font-weight: 700;
}
.lead {
  color: var(--m-title);
  font: 600 1.15em/1.3 var(--m-serif);
}
.reaches {
  display: grid;
  gap: 0.2em;
  margin-bottom: 0.7em;
}
.before {
  margin-bottom: 0.8em;
}
.before b {
  color: var(--m-title);
}
.progress {
  margin: 0.6em 0 0.9em;
}
.bar {
  box-sizing: border-box;
  height: 14px;
  margin: 0.35em 0;
  border: 1px solid var(--m-brass);
  border-radius: 7px;
  background: var(--m-deep);
  overflow: hidden;
}
.bar i {
  display: block;
  height: 100%;
  background: #2f8a4c;
}
.from {
  color: var(--m-dim);
}
dl {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 0.45em 1em;
  margin: 0;
}
dt {
  max-width: 11em;
  color: var(--m-title);
  font-weight: 700;
}
dd {
  margin: 0;
}
dl + .from {
  margin-top: 0.7em;
}
@media (max-width: 520px) {
  dl {
    display: block;
  }
  dt {
    max-width: none;
  }
  dd {
    margin-bottom: 0.5em;
  }
}
</style>
