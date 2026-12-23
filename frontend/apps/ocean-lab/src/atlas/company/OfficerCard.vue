<script setup lang="ts">
/** An officer at a glance: who, what they do for the ship, what they ask. */
import { computed } from 'vue';
import { silver } from '../tradeDesk';
import { level, officerById, wage, type Company, type OfficerId } from './companyRules';
import { grades } from './duty';
import OfficerFace from './OfficerFace.vue';

const props = defineProps<{ id: OfficerId; company: Company; aboard?: boolean; idle?: string }>();
const officer = computed(() => officerById.get(props.id)!);
const fork = computed(() => officer.value.forks[props.company.forks[props.id] ?? -1]);
const grade = computed(() => level(props.company, props.id));
const served = computed(() => props.company.xp[props.id] !== undefined);
</script>

<template>
  <article class="officer" :class="{ idle }" :data-officer="id">
    <OfficerFace :id="id" class="face" />
    <div class="who">
      <strong>{{ officer.name }}</strong>
      <span class="post">
        {{ officer.post }}<template v-if="served"> · {{ grades[grade - 1] }}</template
        ><template v-if="fork"> · {{ fork.name }}</template>
      </span>
      <span v-if="aboard" class="now" :class="{ idle }">{{ idle || 'At work' }}</span>
    </div>
    <dl>
      <div class="does">
        <dt>Does</dt>
        <dd>
          {{ officer.strength }}<template v-if="fork"> {{ fork.text }}</template>
        </dd>
      </div>
      <div class="asks">
        <dt>Asks</dt>
        <dd>
          {{ officer.price }} Wage <b>{{ silver(wage(company, id)) }}</b> silver per 100 nmi.
        </dd>
      </div>
    </dl>
    <slot></slot>
  </article>
</template>

<style scoped>
.officer {
  display: grid;
  grid-template: 'face who' auto 'terms terms' auto / 5rem minmax(0, 1fr);
  gap: 0.5em 0.9em;
  align-content: start;
  padding: 0.75em 0.85em 0.8em 0.7em;
  background: #fbf2dc;
  box-shadow: 0 1px 4px #4a2f1266;
}
.face {
  grid-area: face;
}
.officer.idle .face {
  opacity: 0.6;
}
.who {
  grid-area: who;
  align-self: center;
  display: grid;
}
strong {
  color: #5f2413;
  font: 600 1.25em/1.15 var(--serif);
}
.post {
  color: var(--soft);
  font-size: 0.92em;
}
.now {
  justify-self: start;
  margin-top: 0.25em;
  padding-left: 0.95em;
  background: radial-gradient(circle at 0.32em 0.72em, #1d5a32 0.27em, transparent 0.32em);
  color: #1d5a32;
  font-weight: 700;
}
.now.idle {
  background: none;
  box-shadow: inset 3px 0 var(--wax);
  color: var(--wax);
}
dl {
  grid-area: terms;
  display: grid;
  align-content: start;
  gap: 0.3em;
  margin: 0;
}
dl div {
  display: grid;
  grid-template-columns: 2.9em minmax(0, 1fr);
}
dt {
  color: var(--soft);
  font-size: 0.86em;
  line-height: 1.68;
}
dd {
  margin: 0;
}
.officer > :slotted(*) {
  grid-column: 1 / -1;
}
</style>
