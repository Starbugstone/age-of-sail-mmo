<script setup lang="ts">
/** One story opened: the engraving, what is said, the choices with their stakes, and what came of it (docs/stories.md). */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import type { Vec2 } from '@aos/contracts';
import { serving, type Company } from '../company/companyRules';
import LogInk from '../captainLog/LogInk.vue';
import LogSketch from '../captainLog/LogSketch.vue';
import BroughtList from '../quest/BroughtList.vue';
import ReachSign from '../quest/ReachSign.vue';
import { reachOfStory, selfWords } from '../quest/reachWords';
import type { Manifest } from '../markets';
import { ports } from '../geography';
import { ornamentById, slots } from './dress';
import OrnamentPicture from './OrnamentPicture.vue';
import { alike as same, brought, decided, follows, gift, lateness, outlook, storyKey, undecided } from './outlook';
import { sightAt, sightKind, sightName, sightOf, sightSketch } from './sights';
import StoryArt from './StoryArt.vue';
import { arcs, encounterById, type Choice } from './storyData';
import { allowed, endOf, met, type StoryState } from './storyRules';
import type { Stories, Told } from './useStories';
import { count as counted, hand, shortOf } from './words';

const props = defineProps<{ stories: Stories; company: Company; kind: 'meet' | 'sight'; id: string; at: Vec2 }>();
const emit = defineEmits<{ close: []; course: [to: Vec2]; ship: []; shown: [reward: string] }>();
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
    ...outlook(choice, state, props.stories.others.value, props.at),
    hand: hand(choice, props.company),
    bar: bar(choice),
  }));
});
/** Said once above the choices when they come to the same, so that nobody looks for a difference. */
const alike = computed(() => {
  const state = props.stories.state.value;
  return !!encounter && !!state && same(encounter.choices, state, props.stories.others.value);
});
/** What the captain did in the earlier parts of a long tale, and what came of it. */
const past = computed(() =>
  (props.stories.state.value?.done ?? []).flatMap((row) => {
    const past = arc && row[0] !== props.id ? encounterById.get(row[0]) : undefined;
    const known = past?.arc === arc?.id ? endOf(row) : undefined;
    return past && known ? [{ id: row[0], part: past.step, title: past.title, brief: known.end.brief }] : [];
  }),
);
/** On a phone the rest of the account waits for a tap. */
const opened = ref(false);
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
  return t && chosen.value && end.value
    ? brought(t, chosen.value, end.value, port ?? '', ornament.value?.id).filter(
        (g) => !ornament.value || g.kind !== 'ornament',
      )
    : [];
});
const gains = computed(() => result.value.filter((g) => !g.loss));
const losses = computed(() => result.value.filter((g) => g.loss));
const quietH = computed(() => chosen.value?.pays?.hours ?? 0);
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
let stopWaiting = () => {};
/** A tab in the background has shown nothing yet. */
function onceInSight(act: () => void) {
  const look = () => {
    if (document.hidden) return;
    stopWaiting();
    act();
  };
  stopWaiting = () => document.removeEventListener('visibilitychange', look);
  document.addEventListener('visibilitychange', look);
  look();
}
onBeforeUnmount(() => stopWaiting());
const count = () => props.stories.means().then((m) => void (purse.value = m));
const take = (choice: Choice) =>
  run(async () => {
    before.value = props.stories.state.value;
    const answer = await props.stories.choose(props.id, choice.id);
    const written = () => props.stories.state.value?.done.find((d) => d[0] === props.id);
    // This page had an old state of the stories, which says too little of what the choice brought.
    if (!written()) await props.stories.renew();
    // Closed while the answer was on its way: it is told as other news is.
    if (!dialog.value?.open) return void props.stories.announce(answer).catch(() => undefined);
    const row = written();
    if (!row) throw Error('Your choice is made. What came of it is told once the shore can be reached.');
    told.value = answer;
    onceInSight(() => {
      emit('shown', storyKey(row));
      props.stories.acknowledge(props.id);
    });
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
        failure.value = 'The latest news did not reach the ship. Your standing may not move as this page says.';
    });
    void count().catch(() => undefined);
  }
});
</script>

<template>
  <dialog
    ref="dialog"
    class="scene m-paper"
    :class="{ sighted: !!sight, over: !!told }"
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
        <p class="kicker"><ReachSign :reach="reachOfStory(encounter)" /></p>
        <h2 id="story-title">{{ encounter.title }}</h2>
        <p class="who">{{ encounter.who }}</p>
        <p v-if="arc" class="who">{{ arc.title }}, part {{ encounter.step }} of {{ arc.steps }}</p>
      </header>
      <div class="leaf">
        <template v-if="!told">
          <p class="ask">{{ encounter.ask }}</p>
          <section v-if="past.length" class="past" aria-label="The story so far">
            <h4>The story so far</h4>
            <ol>
              <li v-for="p in past" :key="p.id">
                <b>{{ p.title }}.</b> {{ p.brief }}
              </li>
            </ol>
          </section>
          <div class="account" :class="{ opened }" data-testid="story-account">
            <p v-for="(words, i) in encounter.text" :key="i" class="words">{{ words }}</p>
            <button v-if="encounter.text.length > 1" type="button" class="more" @click="opened = true">
              Read the rest
            </button>
          </div>
          <p class="stakes"><b>What is at stake</b> {{ encounter.matters }}</p>
          <p v-if="alike && options.length > 1" class="alike">
            For you it comes to the same. Choose what suits the story.
          </p>
          <ul class="choices" aria-label="What do you do?">
            <li
              v-for="{ choice, pays, risks, likes, later, unsure, quietH: quiet, hand: who, bar: why } in options"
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
                    ><i>It costs</i> <b v-for="cost in pays" :key="cost">{{ cost }}</b><template v-if="!pays.length"
                      >nothing</template
                    ></span
                  >
                  <span v-if="unsure"
                    ><i>Outcome</i> uncertain<template v-if="risks.length"
                      >. If it goes badly: <b v-for="risk in risks" :key="risk">{{ risk }}</b></template
                    ></span
                  >
                  <span v-if="likes"><i>Standing</i> {{ likes }}</span>
                  <span v-for="step in later" :key="step"><i>Later</i> {{ step }}</span>
                  <span v-if="quiet"><i>Then</i> the next story waits {{ counted(quiet, 'real hour') }}</span>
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
          <div class="reward" data-testid="story-changes">
            <h4>What it brought you</h4>
            <BroughtList v-if="gains.length" :gains="gains" />
            <div v-if="ornament" class="gift">
              <OrnamentPicture :ornament="ornament" />
              <p>
                <b>{{ ornament.title }}</b> For your ship · {{ slots.find((s) => s.id === ornament!.slot)?.name }}
              </p>
              <button type="button" class="gold" @click="fit">See it on the ship</button>
            </div>
            <p v-if="!gains.length && !ornament">Nothing that you can hold.</p>
            <template v-if="losses.length">
              <h4>What it cost you</h4>
              <BroughtList :gains="losses" />
            </template>
          </div>
          <h4>What comes next</h4>
          <div class="promise">
            <p>{{ follows(id, end, stories.state.value, stories.now()) }}</p>
            <p v-if="next && end.then!.late">{{ lateness(end.then!) }}</p>
            <button v-if="next && nextAt" type="button" class="gold" @click="sail(nextAt)">Set course</button>
          </div>
          <p v-if="quietH" class="quiet">
            No other story comes for {{ counted(quietH, 'real hour') }}. You can sail and trade as usual.
          </p>
          <details :key="'end'" class="full">
            <summary>Read the full account</summary>
            <p class="words">{{ end.text }}</p>
          </details>
        </template>
        <p v-if="failure" role="alert" class="failure">{{ failure }}</p>
      </div>
      <aside>
        <p><b>How far it reaches</b> {{ selfWords }}</p>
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
        <div v-if="ornament" class="gift reward">
          <OrnamentPicture :ornament="ornament" />
          <p>
            <b>{{ ornament.title }}</b> For your ship · {{ slots.find((s) => s.id === ornament!.slot)?.name }}
          </p>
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
