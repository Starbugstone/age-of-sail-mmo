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
import { changes, decided, gift, lateness, outlook, undecided } from './outlook';
import { sightAt, sightKind, sightName, sightOf, sightSketch } from './sights';
import StoryArt from './StoryArt.vue';
import { arcs, encounterById, type Choice } from './storyData';
import { allowed, met, type StoryState } from './storyRules';
import type { Stories, Told } from './useStories';
import { count as counted, hand, shortOf, whither } from './words';

const props = defineProps<{ stories: Stories; company: Company; kind: 'meet' | 'sight'; id: string }>();
const emit = defineEmits<{ close: []; course: [to: Vec2]; ship: [] }>();
const dialog = ref<HTMLDialogElement>();
const purse = shallowRef<Manifest>();
const told = shallowRef<Told>();
const seen = ref(false);
/** The stories as they were before this page earned anything. */
const before = shallowRef<StoryState>();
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
/** Follows the stories: a change this page had missed can bring the ornament after the answer. */
const ornament = computed(() => {
  const state = props.stories.state.value;
  const earned = before.value && state && (told.value || seen.value) && gift(props.id, before.value, state);
  return ornamentById.get(earned || '');
});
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
  return encounter.choices.map((choice) => ({
    choice,
    ...outlook(choice, state, props.stories.others.value),
    hand: hand(choice, props.company),
    bar: bar(choice),
  }));
});
/** Said once above the choices when they come to the same, so that nobody looks for a difference. */
const alike = computed(
  () => new Set(options.value.map((o) => JSON.stringify([o.pays, o.gets, o.next, o.falls, o.quietH]))).size === 1,
);
/** Whether there is nothing left to decide here. */
const settled = computed(() => {
  const state = props.stories.state.value;
  return !encounter || !!told.value || (!!state && met(state, encounter.id));
});
const wait = computed(() => {
  const state = props.stories.state.value;
  return encounter && state && !settled.value ? undecided(encounter.id, state, props.stories.now()) : '';
});
const result = computed(() => {
  const t = told.value;
  const port = props.stories.state.value?.done.find((d) => d[0] === encounter?.id)?.[4];
  return t && chosen.value && end.value ? changes(t, chosen.value, end.value, port ?? '') : [];
});
/** Why a choice cannot be taken now, in words. */
function bar(choice: Choice) {
  const state = props.stories.state.value!;
  const asked = props.stories.unanswered(props.id);
  if (met(state, props.id) || (asked && !pending.value)) return decided(props.id, choice, state, asked);
  if (!allowed(choice, state, serving(props.company))) return choice.needs?.missing ?? hand(choice, props.company);
  return purse.value ? shortOf(choice, { silverMinor: purse.value.purse, hold: purse.value.hold }) : '';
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
const take = (choice: Choice) =>
  run(async () => {
    before.value = props.stories.state.value;
    told.value = await props.stories.choose(props.id, choice.id);
    await nextTick();
    dialog.value?.scrollTo({ top: 0 });
    dialog.value?.querySelector<HTMLElement>('h3')?.focus({ preventScroll: true });
    void count().catch(() => undefined);
  });
const look = () =>
  run(async () => {
    before.value = props.stories.state.value;
    await props.stories.look(props.id);
    seen.value = true;
  });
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
  else {
    // The preview counts the choices of the fleet's other captains, so nothing is chosen on an old one.
    void run(async () => {
      if (!(await props.stories.renew()))
        failure.value = 'The latest news did not reach the ship. Your standing may move by less than shown here.';
    });
    void count().catch(() => undefined);
  }
});
</script>

<template>
  <dialog
    ref="dialog"
    class="scene m-paper"
    :class="{ sighted: !!sight }"
    aria-labelledby="story-title"
    data-testid="story"
    @close="emit('close')"
    @keydown.stop
  >
    <LogInk />
    <button type="button" class="shut" @click="dialog?.close()">{{ settled ? 'Close' : 'Decide later' }}</button>
    <figure>
      <StoryArt v-if="encounter" :name="encounter.art" />
      <LogSketch v-else :name="sightSketch(id)" />
    </figure>
    <template v-if="encounter">
      <header>
        <p class="kicker">Personal story</p>
        <h2 id="story-title">{{ encounter.title }}</h2>
        <p class="who">{{ encounter.who }}</p>
        <p v-if="arc" class="who">{{ arc.title }}, part {{ encounter.step }} of {{ arc.steps }}</p>
      </header>
      <div class="leaf">
        <template v-if="!told">
          <p class="ask">{{ encounter.ask }}</p>
          <p>{{ encounter.brief }}</p>
          <p v-if="alike && options.length > 1" class="alike">Both choices bring the same. Choose what suits you.</p>
          <ul class="choices" aria-label="What do you do?">
            <li
              v-for="{ choice, pays, gets, next: later, falls, quietH, hand: who, bar: why } in options"
              :key="choice.id"
            >
              <button
                type="button"
                class="choice"
                :data-choice="choice.id"
                :disabled="pending || !!why"
                @click="take(choice)"
              >
                <strong>{{ choice.label }}</strong>
                <span>{{ choice.stake }}</span>
                <span class="terms">
                  <span
                    ><i>You pay</i> <b v-for="cost in pays" :key="cost">{{ cost }}</b><template v-if="!pays.length"
                      >nothing</template
                    ></span
                  >
                  <span v-if="gets.length || (!later.length && !falls.length)"
                    ><i>It brings</i> <b v-for="gain in gets" :key="gain">{{ gain }}</b><template v-if="!gets.length"
                      >nothing</template
                    ></span
                  >
                  <span v-for="step in later" :key="step"><i>Later</i> {{ step }}</span>
                  <span v-for="(fall, i) in falls" :key="i"
                    ><i>{{ fall.chance }}% chance</i> <b v-for="gain in fall.gets" :key="gain">{{ gain }}</b><template
                      v-if="fall.next.length"
                      >{{ fall.gets.length ? '. ' : '' }}Later: {{ fall.next[0] }}</template
                    ><template v-else-if="!fall.gets.length">{{
                      gets.length ? 'nothing more' : 'nothing'
                    }}</template></span
                  >
                  <span v-if="quietH"><i>Then</i> the next story waits {{ counted(quietH, 'real hour') }}</span>
                </span>
                <em v-if="why" class="bar">{{ why }}</em>
                <em v-else-if="who" class="crew">{{ who }}</em>
              </button>
            </li>
          </ul>
        </template>
        <template v-else-if="end">
          <h3 tabindex="-1">{{ chosen?.label }}</h3>
          <p class="ask">{{ end.brief }}</p>
          <h4>What changed</h4>
          <ul class="changes" data-testid="story-changes">
            <li v-for="change in result" :key="change.what">
              <b>{{ change.what }}</b> <span>{{ change.where }}</span>
            </li>
            <li v-if="!result.length && !ornament"><b>Nothing</b> <span>You lost nothing and gained nothing.</span></li>
          </ul>
          <div v-if="ornament" class="gift">
            <p><b>For your ship</b> {{ ornament.title }} · {{ slots.find((s) => s.id === ornament!.slot)?.name }}</p>
            <button type="button" class="gold" @click="fit">See it on the ship</button>
          </div>
          <h4>What comes next</h4>
          <div v-if="next" class="promise">
            <p>{{ end.then!.task }} {{ whither(next, stories.now()) }}.</p>
            <p v-if="end.then!.late">{{ lateness(end.then!) }}</p>
            <button v-if="nextAt" type="button" class="gold" @click="sail(nextAt)">Set course</button>
          </div>
          <p v-else>This story is over.</p>
        </template>
        <details v-if="told ? end : encounter.text.length" :key="told ? 'end' : 'start'" class="full">
          <summary>Read the full account</summary>
          <p v-for="(words, i) in told ? [end!.text] : encounter.text" :key="i" class="words">{{ words }}</p>
        </details>
        <p v-if="failure" role="alert" class="failure">{{ failure }}</p>
      </div>
      <aside>
        <p><b>Whom it touches</b> Only you. No town and no other player is affected.</p>
        <p v-if="wait"><b>If you decide later</b> {{ wait }}</p>
        <p v-else-if="told">
          <b>Where to find it</b> The Stories page of your log keeps what you chose and what it brought.
        </p>
      </aside>
    </template>
    <template v-else-if="sight">
      <header>
        <p class="kicker">{{ sightKind[sight.kind] }}</p>
        <h2 id="story-title">{{ sightName(id) }}</h2>
      </header>
      <div class="leaf">
        <p v-if="seen" class="words">{{ sight.text }}</p>
        <p v-else-if="pending" role="status">The boat goes in for a look…</p>
        <div v-if="ornament" class="gift">
          <p><b>For your ship</b> {{ ornament.title }} · {{ slots.find((s) => s.id === ornament!.slot)?.name }}</p>
          <button type="button" class="gold" @click="fit">See it on the ship</button>
        </div>
        <p v-if="failure" role="alert" class="failure">
          {{ failure }} <button v-if="!seen" type="button" @click="look">Look again</button>
        </p>
      </div>
    </template>
  </dialog>
</template>

<style scoped src="./storyScene.css"></style>
