<script setup lang="ts">
/** The Ship page of the log: what stories and coasts have left aboard, and what she shows of it. */
import { computed, ref } from 'vue';
import { ornaments, slots, type Dress, type Slot } from './dress';
import OrnamentPicture from './OrnamentPicture.vue';
import { coastSets } from './storyData';
import { ornamentsOf, type StoryState } from './storyRules';
import type { Stories } from './useStories';

const props = defineProps<{ state: StoryState; stories: Stories; online: boolean }>();
const pending = ref(false);
const failure = ref('');
const owned = computed(() => ornamentsOf(props.state));
const prizes = new Map(Object.values(coastSets).map((c) => [c.ornament, c.title]));
const racks = computed(() =>
  slots.map((slot) => {
    const all = ornaments.filter((o) => o.slot === slot.id);
    return {
      ...slot,
      mine: all.filter((o) => owned.value.has(o.id)),
      rest: all.filter((o) => !owned.value.has(o.id)),
    };
  }),
);
const worn = props.stories.worn;
async function hang(slot: Slot, id?: string) {
  pending.value = true;
  failure.value = '';
  const next: Dress = { ...worn.value };
  if (id) next[slot] = id;
  else delete next[slot];
  try {
    await props.stories.wear(next);
  } catch (e) {
    failure.value = e instanceof Error ? e.message : 'The yard did not hear. Try again.';
  } finally {
    pending.value = false;
  }
}
</script>

<template>
  <div class="ship">
    <p class="line">
      Nothing here was ever for sale. She wears what you choose
      {{ online ? 'and every captain in sight can see it.' : 'for as long as this voyage is kept.' }}
    </p>
    <p v-if="failure" role="alert" class="failure">{{ failure }}</p>
    <section v-for="rack in racks" :key="rack.id" :aria-label="rack.name" :data-slot="rack.id">
      <h4>
        {{ rack.name }} <small>{{ rack.mine.length }} of {{ rack.mine.length + rack.rest.length }}</small>
      </h4>
      <ul>
        <li>
          <button type="button" class="plain" :aria-pressed="!worn[rack.id]" :disabled="pending" @click="hang(rack.id)">
            <strong>As the yard left her</strong>
          </button>
        </li>
        <li v-for="o in rack.mine" :key="o.id">
          <button
            type="button"
            :aria-pressed="worn[rack.id] === o.id"
            :data-ornament="o.id"
            :disabled="pending"
            @click="hang(rack.id, o.id)"
          >
            <OrnamentPicture :ornament="o" />
            <strong>{{ o.title }}</strong>
            <small>{{ o.how }}</small>
          </button>
        </li>
        <li v-for="o in rack.rest" :key="o.id" class="unseen">
          <OrnamentPicture :ornament="o" />
          <strong>{{ o.title }}</strong>
          <small>{{
            prizes.has(o.id) ? 'For the whole coast: ' + prizes.get(o.id) : 'Somebody out there has it.'
          }}</small>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.line {
  margin: 0;
  color: var(--soft);
  font: italic 1em/1.45 var(--serif);
}
h4 {
  margin: 1.3em 0 0.6em;
  color: #5f2413;
  font: 600 1.15em var(--serif);
}
small {
  color: var(--soft);
  font: 0.86em/1.3 var(--m-sans, system-ui, sans-serif);
}
strong {
  color: #5f2413;
  font: 600 1.02em/1.2 var(--serif);
}
.failure {
  margin: 0.6em 0 0;
  color: var(--wax);
  font-weight: 700;
}
ul {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(8.4rem, 1fr));
  gap: 0.8em;
  margin: 0;
  padding: 0;
  list-style: none;
}
button,
.unseen {
  display: grid;
  align-content: start;
  gap: 0.25em;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  padding: 6px 6px 9px;
  border: 0;
  border-radius: 0;
  background: #fbf2dc;
  box-shadow: 0 1px 4px #4a2f1266;
  color: inherit;
  text-align: left;
}
button {
  cursor: pointer;
  touch-action: manipulation;
}
button[aria-pressed='true'] {
  background: linear-gradient(180deg, #ffe9b4, #f0d08e);
  box-shadow:
    0 0 0 2px var(--wax),
    0 2px 6px #4a2f1280;
}
button[aria-pressed='true']::after {
  content: 'On the ship';
  color: var(--wax);
  font: 700 0.86em var(--m-sans, system-ui, sans-serif);
}
.plain {
  align-content: center;
  min-height: 5.5rem;
  text-align: center;
}
.unseen {
  opacity: 0.55;
  filter: grayscale(0.7);
}
button:focus-visible {
  outline: 2px solid #14565c;
  outline-offset: 3px;
}
</style>
