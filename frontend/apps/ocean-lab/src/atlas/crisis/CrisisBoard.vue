<script setup lang="ts">
/** A town's crisis in full: what it needs, how far all captains are, and what follows for whom. */
import { computed } from 'vue';
import CrisisSign from './CrisisSign.vue';
import type { CrisisPage } from './crisisRules';
import { crisisText, stageName, timeLeft, yourPart } from './crisisWords';

const props = defineProps<{ page: CrisisPage; town: string; solo: boolean; nowMs: number }>();
const text = computed(() => crisisText(props.page, props.town, props.solo));
const mine = computed(() => yourPart(props.page));
const left = computed(() => timeLeft(props.page.untilMs - props.nowMs));
const clock = computed(
  () =>
    ({ warning: 'Starts in ', peak: 'Time left: ', better: 'Lasts ', worse: 'Lasts ' })[props.page.stage] + left.value,
);
const share = computed(() => Math.min(100, Math.floor((100 * props.page.got) / props.page.goal)));
const fleets = computed(() => props.page.fleets + (props.page.fleets === 1 ? ' fleet' : ' fleets'));
</script>

<template>
  <section class="crisis-board" :data-stage="page.stage" :aria-label="stageName(page) + ' in ' + town">
    <header>
      <CrisisSign :stage="page.stage" />
      <div>
        <h3>{{ stageName(page) }} in {{ town }}</h3>
        <p class="clock">{{ clock }}</p>
      </div>
    </header>
    <p class="lead">{{ text.lead }}</p>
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
        {{ solo ? 'Solo world: only your own sales count here.' : 'Brought by ' + fleets + ' so far.' }}
      </p>
    </div>
    <dl>
      <template v-if="mine">
        <dt>{{ solo ? 'Your part' : 'Your fleet’s part' }}</dt>
        <dd data-testid="crisis-yours">{{ mine }}</dd>
      </template>
      <template v-for="[heading, words] in text.rows" :key="heading">
        <dt>{{ heading }}</dt>
        <dd>{{ words }}</dd>
      </template>
    </dl>
    <p v-if="solo && page.stage !== 'peak'" class="from">Solo world: only your own sales count here.</p>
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
}
header .crisis-sign {
  width: 44px;
  height: 44px;
}
h3 {
  margin: 0;
  color: var(--m-title);
  font: 600 1.35em/1.2 var(--m-serif);
}
p {
  margin: 0;
}
.clock {
  font-weight: 700;
}
.lead {
  margin: 0.7em 0;
  font-size: 1.06em;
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
