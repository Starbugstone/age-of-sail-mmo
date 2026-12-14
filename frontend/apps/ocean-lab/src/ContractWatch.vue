<script setup lang="ts">
import { computed } from 'vue';
import { contracts, patrol, type Assignment, type TradeLabSnapshot } from '@aos/trade-lab';
import { contractDestinations, contractObjective, type Destination } from './contractView';
import type { LabHandle } from './lab';
import type { LabState } from './state';
import { routeDistance } from './route';
import { OFFLINE_ONLY } from './command';

const props = defineProps<{
  state: LabState;
  trade: TradeLabSnapshot;
  job: Assignment;
  lab: () => LabHandle | null;
  brief?: boolean;
}>();
const emit = defineEmits<{ plotted: [] }>();
const s = props.state;
const log = computed(() => props.trade.contracts);
const transfer = computed(() => props.job.kind === 'rescue' && props.job.lineAt !== null);
const rescue = computed(() => props.job.kind === 'rescue' && props.job.aboardAt === null);
const course = computed(() => s.ship.route?.stops.at(-1) ?? s.ship.waypoint);
const enRoute = computed(() => !!course.value && s.ship.route?.pauseReason !== 'Arrived');
const options = computed(() => {
  const lab = props.lab(),
    t = props.trade;
  if (!lab || s.ship.anchor || transfer.value || t.fishing.cast || log.value.atDestination) return [];
  // When this harbour can settle the job, leave alternate courses in Menu beside the full log.
  if (props.brief && log.value.ready && t.dock && (!log.value.target || log.value.target === t.dock.settlementId))
    return [];
  // The main hunt button already plots the pirate intercept.
  if (
    !log.value.ready &&
    (props.job.kind === 'warrant' ||
      (props.job.kind === 'catch' && t.fishing.ground && t.fishing.openGrounds.includes(t.fishing.ground.id)) ||
      (rescue.value && log.value.distanceM <= contracts.rescue.rangeM))
  )
    return [];
  const targets = contractDestinations(props.job.kind, t, lab.tradeData, s.ship.pos);
  return targets.filter(
    (target) =>
      (!course.value || routeDistance(course.value, target.pos) > 1) && routeDistance(s.ship.pos, target.pos) > 35,
  );
});
function plot(target: Destination) {
  const lab = props.lab();
  if (lab) lab.plotContract(target);
  emit('plotted');
}
const progress = computed(() => Math.min(1, log.value.transferSec / contracts.rescue.transferSec));
</script>
<template>
  <div
    v-if="!brief || !enRoute || transfer || log.atDestination || s.ui.trackBoat || (rescue && log.distanceM <= 500)"
    class="job"
    role="group"
    aria-label="Active contract"
  >
    <p class="objective" role="status">{{ contractObjective(job, trade) }}</p>
    <div v-if="transfer" class="progress">
      <progress :value="progress" max="1" aria-label="Rescue progress"></progress>
      <b>{{ Math.ceil(contracts.rescue.transferSec * (1 - progress)) }} s</b>
    </div>
    <div
      v-else-if="job.kind === 'catch' && !log.ready && job.caught < contracts.catch.units"
      class="baskets"
      aria-hidden="true"
    >
      <i v-for="i in contracts.catch.units" :key="i" :class="{ full: i <= job.caught }"></i>
    </div>
    <p
      v-if="
        !brief &&
        job.kind === 'warrant' &&
        !log.ready &&
        trade.patrol.hull >= patrol.minimumHull &&
        !trade.patrol.cooldownSec &&
        !course
      "
    >
      Choose Mark pirate patrol.
    </p>
    <p v-if="s.ship.anchor && !transfer && (!rescue || log.distanceM > contracts.rescue.rangeM)">
      Weigh anchor to plot a course.
    </p>
    <p v-else-if="trade.docked && course && !s.ship.route?.paused">Undock to follow your course.</p>
    <p v-if="!trade.features.contracts">{{ OFFLINE_ONLY }}</p>
    <div v-else class="choices">
      <button
        v-if="log.atDestination"
        type="button"
        class="take"
        @click="lab()?.contract({ action: 'deliver', id: log.nextId })"
      >
        Deliver now
      </button>
      <button
        v-if="rescue && !transfer && log.distanceM <= 60"
        type="button"
        class="take"
        :disabled="!!log.lineRefusal"
        @click="lab()?.contract({ action: 'line', id: log.nextId })"
      >
        Throw line
      </button>
      <button
        v-if="s.ui.trackBoat || (rescue && log.distanceM <= 500)"
        type="button"
        :aria-pressed="s.ui.trackBoat"
        @click="s.ui.trackBoat = !s.ui.trackBoat"
      >
        {{ s.ui.trackBoat ? 'Release view' : 'Watch boat' }}
      </button>
      <button v-for="target in brief && enRoute ? [] : options" :key="target.name" type="button" @click="plot(target)">
        {{ course && !s.ship.route?.paused ? 'Replot to' : 'Mark' }} {{ target.name }}
      </button>
    </div>
  </div>
</template>
<style scoped>
.job {
  font-size: 0.97em;
  margin: 0.4em 0;
  line-height: 1.35;
}
.job p {
  margin: 0 0 0.36em;
}
.objective {
  color: #ffdc9d;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.choices {
  display: flex;
  flex-wrap: wrap;
  gap: 0.32em;
}
.job .choices button {
  min-height: 38px;
}
.job button.take:enabled {
  color: #172e37;
  background: #ffda98;
  font-weight: 650;
}
.progress {
  display: flex;
  align-items: center;
  gap: 0.65em;
  color: #9be0cd;
  margin: 0.2em 0 0.5em;
}
.progress progress {
  flex: 1;
  min-width: 0;
  height: 0.8em;
  accent-color: #70d5b9;
}
.baskets {
  display: flex;
  gap: 3px;
  margin: 0.45em 0 0.6em;
}
.baskets i {
  height: 4px;
  flex: 1;
  background: #5c6e71;
  border-radius: 1px;
}
.baskets .full {
  background: #78debd;
}
</style>
