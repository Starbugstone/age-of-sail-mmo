<script setup lang="ts">
/** The Stories page of the log: what is promised, the long tales, the coasts and what has been told (docs/stories.md). */
import { computed } from 'vue';
import type { Vec2 } from '@aos/contracts';
import LogSketch from '../captainLog/LogSketch.vue';
import { portName } from '../captainLog/moments';
import { dateline } from '../captainLog/logPages';
import { ports } from '../geography';
import { portRange } from '../portSearch';
import { regionName, regionOf } from '../regionalEvents';
import type { Reading } from '../sailing';
import ReachSign from '../quest/ReachSign.vue';
import { reachOfStory, eachWords } from '../quest/reachWords';
import { ornamentById } from './dress';
import { sightAt, sightName, sightOf, sightSketch } from './sights';
import StoryArt from './StoryArt.vue';
import { arcs, coastSets, encounterById, type Arc } from './storyData';
import { coastSights, endOf, type Moves, type StoryState, type Thread } from './storyRules';
import { deeds, promised } from './outlook';
import StoryDeeds from './StoryDeeds.vue';
import { count, whither } from './words';

const props = defineProps<{ state: StoryState; others: Moves; ship: Pick<Reading, 'pos' | 'utcMs' | 'nearby'> }>();
const emit = defineEmits<{ course: [to: Vec2] }>();
const harbours = new Map(ports.map((p) => [p.town.id, p.town.approach]));
const off = (to: Vec2) => Math.hypot(to.x - props.ship.pos.x, to.z - props.ship.pos.z);

const at = (t: Thread) => (t.place ? sightAt(t.place) : t.port ? harbours.get(t.port) : undefined);
const promises = computed(() =>
  props.state.threads
    .filter((t) => t.until === null || t.until > props.ship.utcMs || encounterById.has(t.missed ?? ''))
    .map((thread) => ({
      thread,
      page: encounterById.get(thread.id),
      task: promised(props.state, thread.id)?.task ?? '',
      at: at(thread),
    })),
);
function tale(arc: Arc) {
  const steps = props.state.done.filter(([id]) => encounterById.get(id)?.arc === arc.id);
  const last = steps.at(-1);
  const end = last && last[0] in arc.endings ? last : undefined;
  return { arc, step: steps.length, last, end, begins: harbours.get(arc.port) };
}
const tales = computed(() => arcs.map(tale));
const here = regionOf(props.ship.nearby.town.id);
const coasts = computed(() =>
  Object.entries(coastSets)
    .map(([id, set]) => {
      const sights = coastSights[id]!;
      const seen = sights.filter((s) => s in props.state.finds);
      const next = sights
        .filter((s) => !(s in props.state.finds))
        .map((s) => ({ name: sightName(s), at: sightAt(s) ?? harbours.get(s)! }))
        .sort((a, b) => off(a.at) - off(b.at))[0];
      return { id, set, seen, of: sights.length, next, gift: ornamentById.get(set.ornament)! };
    })
    .sort((a, b) => Number(b.id === here) - Number(a.id === here) || b.seen.length / b.of - a.seen.length / a.of),
);
const told = computed(() => deeds(props.state, props.others));
</script>

<template>
  <div class="stories">
    <template v-if="promises.length">
      <h4>What is waiting for you</h4>
      <ul class="promises">
        <li v-for="p in promises" :key="p.thread.id">
          <span
            ><strong>{{ p.task }}</strong> <small>{{ whither(p.thread, ship.utcMs) }}</small>
            <ReachSign v-if="p.page" :reach="reachOfStory(p.page)"
          /></span>
          <button
            v-if="p.at && off(p.at) > 500"
            type="button"
            :aria-label="'Set course: ' + p.task"
            @click="emit('course', p.at)"
          >
            Set course · {{ portRange(off(p.at)) }}
          </button>
        </li>
      </ul>
    </template>
    <template v-if="told.length">
      <h4>What you decided</h4>
      <StoryDeeds :deeds="told.slice(0, 3)" />
      <details v-if="told.length > 3" class="older">
        <summary>
          <strong>{{ count(told.length - 3, 'older decision') }}</strong>
        </summary>
        <StoryDeeds :deeds="told.slice(3)" />
      </details>
    </template>
    <h4>The long tales</h4>
    <p class="line">Three stories of five parts each. {{ eachWords }}</p>
    <ul class="tales">
      <li v-for="t in tales" :key="t.arc.id" :data-arc="t.arc.id">
        <StoryArt :name="encounterById.get(t.last?.[0] ?? t.arc.start)!.art" />
        <strong>{{ t.arc.title }}</strong>
        <ReachSign :reach="reachOfStory(encounterById.get(t.arc.start)!)" />
        <template v-if="t.end"
          ><small>Told to its end · {{ dateline({ at: t.end[3], near: t.end[4] }) }}</small>
          <p class="line">{{ endOf(t.end)?.end.brief }}</p></template
        >
        <template v-else>
          <small>{{
            t.step ? t.step + ' of ' + t.arc.steps + ' parts told' : 'Begins at ' + portName(t.arc.port)
          }}</small>
          <p v-if="!t.step" class="line">{{ t.arc.rumour }}</p>
          <p v-else class="line">{{ endOf(t.last!)?.end.brief }}</p>
          <button v-if="!t.step && t.begins" type="button" @click="emit('course', t.begins)">
            Set course · {{ portRange(off(t.begins)) }}
          </button>
        </template>
      </li>
    </ul>
    <h4>Coasts worth knowing</h4>
    <p class="line">
      Heave to off a named place, or lie at a great port, and look around. Whoever knows a whole coast brings something
      home from it.
    </p>
    <details v-for="c in coasts" :key="c.id" :open="c.id === here" :data-coast="c.id">
      <summary>
        <strong>{{ regionName(c.id) }}</strong>
        <small
          ><b>{{ c.seen.length }}</b> of {{ c.of }}
          {{ c.seen.length === c.of ? '· Yours: ' + c.gift.title : '' }}</small
        >
      </summary>
      <p v-if="c.seen.length === c.of" class="line whole">{{ c.set.title }}. {{ c.set.words }}</p>
      <div v-else-if="c.next" class="next">
        <span>Next: {{ c.next.name }}</span>
        <button type="button" @click="emit('course', c.next.at)">Set course · {{ portRange(off(c.next.at)) }}</button>
      </div>
      <ul class="finds">
        <li v-for="id in c.seen" :key="id">
          <LogSketch :name="sightSketch(id)" />
          <span
            ><strong>{{ sightName(id) }}</strong> {{ sightOf(id).text }}</span
          >
        </li>
      </ul>
    </details>
  </div>
</template>

<style scoped src="./storyPages.css"></style>
