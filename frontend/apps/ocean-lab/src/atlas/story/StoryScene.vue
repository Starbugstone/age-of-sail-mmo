<script setup lang="ts">
/** One story opened: the engraving, what is said, the choices with their stakes, and what came of it (docs/stories.md). */
import { computed, nextTick, onMounted, ref, shallowRef } from 'vue';
import type { Vec2 } from '@aos/contracts';
import { serving, type Company } from '../company/companyRules';
import LogInk from '../captainLog/LogInk.vue';
import LogSketch from '../captainLog/LogSketch.vue';
import type { Manifest } from '../markets';
import { ports } from '../geography';
import { ornamentById, slots } from './dress';
import { sightAt, sightKind, sightName, sightOf, sightSketch } from './sights';
import StoryArt from './StoryArt.vue';
import { arcs, encounterById, type Choice } from './storyData';
import { affordable, allowed, ornamentsOf } from './storyRules';
import type { Stories, Told } from './useStories';
import { gained, hand, price, whither } from './words';

const props = defineProps<{ stories: Stories; company: Company; kind: 'meet' | 'sight'; id: string }>();
const emit = defineEmits<{ close: []; course: [to: Vec2]; ship: [] }>();
const dialog = ref<HTMLDialogElement>();
const leaf = ref<HTMLElement>();
const purse = shallowRef<Manifest>();
const told = shallowRef<Told>();
const seen = ref(false);
const given = ref<string>();
const pending = ref(false);
const failure = ref('');

const encounter = props.kind === 'meet' ? encounterById.get(props.id) : undefined;
const arc = arcs.find((a) => a.id === encounter?.arc);
const sight = props.kind === 'sight' ? sightOf(props.id) : undefined;
const end = computed(() => {
  const t = told.value;
  return t && encounter!.choices.find((c) => c.id === t.choice)!.ends[t.end];
});
const chosen = computed(() => encounter?.choices.find((c) => c.id === told.value?.choice));
const ornament = computed(() => ornamentById.get(given.value ?? ''));
const next = computed(() => {
  const id = end.value?.then?.id;
  return id ? props.stories.state.value?.threads.find((t) => t.id === id) : undefined;
});
const nextAt = computed<Vec2 | null>(() => {
  const thread = next.value;
  if (!thread) return null;
  if (thread.place) return sightAt(thread.place);
  return ports.find((p) => p.town.id === thread.port)?.town.approach ?? null;
});
const options = computed(() => {
  const state = props.stories.state.value;
  if (!encounter || !state) return [];
  return encounter.choices
    .filter((c) => allowed(c, state, serving(props.company)) || c.needs?.officer)
    .map((choice) => ({ choice, price: price(choice), hand: hand(choice, props.company), bar: bar(choice) }));
});
/** Why a choice cannot be taken now, in words. */
function bar(choice: Choice) {
  if (!allowed(choice, props.stories.state.value!, serving(props.company))) return hand(choice, props.company);
  if (purse.value && !affordable(choice, { silverMinor: purse.value.purse, hold: purse.value.hold }))
    return 'You do not have what this takes.';
  return '';
}
async function run(act: () => Promise<void>) {
  pending.value = true;
  failure.value = '';
  try {
    await act();
  } catch (e) {
    failure.value = e instanceof Error ? e.message : 'That did not reach the shore. Try again.';
  } finally {
    pending.value = false;
  }
}
const count = () => props.stories.means().then((m) => void (purse.value = m));
/** Runs what earns, and notes an ornament that was not there before. */
async function earn(act: () => Promise<void>) {
  const before = ornamentsOf(props.stories.state.value!);
  await act();
  given.value = [...ornamentsOf(props.stories.state.value!)].find((id) => !before.has(id));
}
const take = (choice: Choice) =>
  run(async () => {
    await earn(async () => void (told.value = await props.stories.choose(props.id, choice.id)));
    await nextTick();
    leaf.value?.scrollTo({ top: 0 });
    leaf.value?.querySelector<HTMLElement>('h3')?.focus();
    void count().catch(() => undefined);
  });
const look = () =>
  run(() =>
    earn(async () => {
      await props.stories.look(props.id);
      seen.value = true;
    }),
  );
function sail(to: Vec2) {
  emit('course', to);
  dialog.value?.close();
}
function fit() {
  dialog.value?.close();
  emit('ship');
}
onMounted(() => {
  dialog.value?.showModal();
  if (sight) void look();
  else void count().catch(() => undefined);
});
</script>

<template>
  <dialog
    ref="dialog"
    class="scene"
    :class="{ sighted: !!sight }"
    aria-labelledby="story-title"
    data-testid="story"
    @close="emit('close')"
    @keydown.stop
  >
    <LogInk />
    <button type="button" class="shut" @click="dialog?.close()">{{ told || sight ? 'Close' : 'Not now' }}</button>
    <figure>
      <StoryArt v-if="encounter" :name="encounter.art" />
      <LogSketch v-else :name="sightSketch(id)" />
    </figure>
    <div ref="leaf" class="leaf m-paper">
      <template v-if="encounter">
        <p class="kicker">
          <template v-if="arc">{{ arc.title }} · {{ encounter.end ? 'the end' : 'part ' + encounter.step }}</template>
          <template v-else>{{ encounter.who }}</template>
        </p>
        <h2 id="story-title">{{ encounter.title }}</h2>
        <template v-if="!told">
          <p v-for="(words, i) in encounter.text" :key="i" class="words">{{ words }}</p>
          <ul class="choices" aria-label="What do you do?">
            <li v-for="{ choice, price: costs, hand: who, bar: why } in options" :key="choice.id">
              <button
                type="button"
                class="choice"
                :data-choice="choice.id"
                :disabled="pending || !!why"
                @click="take(choice)"
              >
                <strong>{{ choice.label }}</strong>
                <span>{{ choice.stake }}</span>
                <span v-if="costs.length || who || why" class="costs">
                  <b v-for="cost in costs" :key="cost">{{ cost }}</b>
                  <em v-if="why">{{ why }}</em>
                  <em v-else-if="who" class="crew">{{ who }}</em>
                </span>
              </button>
            </li>
          </ul>
        </template>
        <template v-else-if="end">
          <h3 tabindex="-1">{{ chosen?.label }}</h3>
          <p class="words">{{ end.text }}</p>
          <p v-if="gained(told).length" class="costs tally">
            <b v-for="change in gained(told)" :key="change">{{ change }}</b>
          </p>
          <div v-if="next" class="promise">
            <p class="kicker">To be continued</p>
            <p>{{ whither(next, stories.now()) }}</p>
            <button v-if="nextAt" type="button" @click="sail(nextAt)">Set course</button>
          </div>
        </template>
      </template>
      <template v-else-if="sight">
        <p class="kicker">{{ sightKind[sight.kind] }}</p>
        <h2 id="story-title">{{ sightName(id) }}</h2>
        <p v-if="seen" class="words">{{ sight.text }}</p>
        <p v-else-if="pending" role="status" class="words">The boat goes in for a look…</p>
      </template>
      <div v-if="ornament" class="gift">
        <p class="kicker">For your ship · {{ slots.find((s) => s.id === ornament!.slot)?.name }}</p>
        <strong>{{ ornament.title }}</strong>
        <p>{{ ornament.how }}</p>
        <button type="button" class="gold" @click="fit">See it on the ship</button>
      </div>
      <p v-if="failure" role="alert" class="failure">
        {{ failure }} <button v-if="sight && !seen" type="button" @click="look">Look again</button>
      </p>
    </div>
  </dialog>
</template>

<style scoped src="./storyScene.css"></style>
