<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Vec2 } from '@aos/contracts';
import TownPin from './TownPin.vue';
import { arrivalTimes, duration, type Passage } from './arrival';
import { portAt, remainingM, sightBound } from './bound';
import { isChosen } from './course';
import { portRange } from './portSearch';
import type { ShipMark } from './chart';

/**
 * The plotted course on the chart: where it ends, how long it takes, and the stops the captain
 * chose. The pilot's own marks round the coast stay folded away until asked for.
 */
const props = defineProps<{
  ship: ShipMark;
  passage?: Passage;
  /** The server's time to the destination while a voyage sails there. */
  voyageSeconds?: number | null;
  offlineStatus?: string;
}>();
const emit = defineEmits<{
  show: [];
  find: [Vec2];
  edit: [index: number, original: Vec2, to: Vec2 | null];
  centre: [index: number, original: Vec2];
}>();
const marks = ref(false);
const legs = computed(() => props.ship.legs ?? []);
const times = computed(() => {
  const local = props.passage ? arrivalTimes(props.passage, legs.value).map(duration) : [];
  if (typeof props.voyageSeconds === 'number' && local.length) local[local.length - 1] = duration(props.voyageSeconds);
  return local;
});
const stops = computed(() => {
  let number = 0;
  return legs.value.map((at, index) => {
    const chosen = isChosen(legs.value, index, props.ship.picks);
    if (chosen) number++;
    const sight = chosen ? sightBound(at) : undefined;
    const town = chosen && !sight ? portAt(at) : null;
    const name = sight?.name ?? town?.name ?? (chosen ? 'Open water' : 'Pilot’s mark');
    return { at, index, chosen, number, town, name };
  });
});
const routing = computed(() => stops.value.filter((s) => !s.chosen).length);
const shown = computed(() => (marks.value ? stops.value : stops.value.filter((s) => s.chosen)));
const end = computed(() => stops.value.at(-1));
const way = computed(() => portRange(remainingM(props.ship.pos, legs.value)));
</script>
<template>
  <section class="course-card" aria-label="Your course">
    <div class="head">
      <div>
        <strong>Course to {{ end?.name === 'Open water' ? 'open water' : end?.name }}</strong>
        <small data-testid="active-eta"
          >{{ way }}<template v-if="times.length"> · {{ times.at(-1) }} remaining</template></small
        >
        <small v-if="offlineStatus" data-testid="offline-status">{{ offlineStatus }}</small>
      </div>
      <button type="button" @click="emit('show')">Show course</button>
    </div>
    <ol v-if="shown.length > 1" class="itinerary">
      <li v-for="s in shown" :key="s.index" :class="{ mark: !s.chosen }">
        <span class="stop"
          ><button
            type="button"
            class="name"
            :aria-label="'Find ' + s.name + ' on the chart'"
            @click="emit('find', s.at)"
          >
            <template v-if="s.chosen">{{ s.number }} · </template>{{ s.name }}</button
          ><TownPin v-if="s.town" :id="s.town.id" /><small v-if="times[s.index]">{{ times[s.index] }}</small></span
        >
        <span v-if="s.index < legs.length - 1" class="orders">
          <button
            type="button"
            :aria-label="'Move ' + s.name + ' to the chart centre'"
            @click="emit('centre', s.index, s.at)"
          >
            To centre
          </button>
          <button type="button" :aria-label="'Remove ' + s.name" @click="emit('edit', s.index, s.at, null)">
            Remove
          </button>
        </span>
      </li>
    </ol>
    <button v-if="routing" type="button" class="quiet" :aria-expanded="marks" @click="marks = !marks">
      {{ marks ? 'Hide' : 'Show' }} the pilot’s {{ routing }} {{ routing === 1 ? 'mark' : 'marks' }}
    </button>
    <small v-if="marks">Drag a mark on the chart to change the way round.</small>
  </section>
</template>
<style scoped>
.course-card {
  display: grid;
  flex: none;
  gap: 0.45em;
  padding: 0.6em 0.7em;
  border: 1px solid var(--m-brass);
  border-left: 3px solid var(--m-bad);
  background: var(--m-panel);
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.6em;
}
.head > div {
  display: grid;
  min-width: 0;
}
strong {
  font: 600 1.12em var(--m-serif);
  color: var(--m-title);
}
small {
  font-size: 0.86em;
}
.itinerary {
  display: grid;
  gap: 0.3em;
  margin: 0;
  padding: 0;
  list-style: none;
}
li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.3em;
  padding-top: 0.3em;
  border-top: 1px solid var(--m-line);
}
.stop {
  display: inline-flex;
  align-items: center;
  gap: 0.4em;
}
.stop :deep(.tip) {
  right: auto;
  left: calc(100% + 7px);
  width: 12em;
}
.orders {
  display: inline-flex;
  gap: 0.3em;
}
.mark {
  font-size: 0.9em;
  opacity: 0.85;
}
button {
  flex: none;
  min-height: 34px;
  padding: 0.25em 0.6em;
  border: 1px solid var(--m-brass);
  border-radius: 0.28em;
  background: var(--m-raised);
  color: var(--m-title);
  font: inherit;
  cursor: pointer;
}
button:is(:hover, :focus-visible) {
  background: var(--m-gold);
  color: var(--m-ink);
}
button.name {
  padding-inline: 0.2em;
  border-color: transparent;
  background: none;
}
button.name:is(:hover, :focus-visible) {
  color: var(--m-title);
  text-decoration: underline;
}
button.quiet {
  justify-self: start;
  min-height: 30px;
  font-size: 0.88em;
}
</style>
