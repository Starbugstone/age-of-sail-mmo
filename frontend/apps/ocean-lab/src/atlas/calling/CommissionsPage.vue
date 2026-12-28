<script setup lang="ts">
/**
 * Commissions, a page of the captain's log (docs/commissions.md): the errand in hand, the papers on
 * this port's board, and what the captain has become in each calling.
 */
import { computed, nextTick, onMounted, ref, useId, useTemplateRef, watch } from 'vue';
import type { Vec2 } from '@aos/contracts';
import PathPennant from '../captainLog/PathPennant.vue';
import { dateline } from '../captainLog/logPages';
import { paths } from '../captainLog/logRules';
import type { Town } from '../chart';
import { traitById } from '../company/traits';
import { towns } from '../directory';
import { distance } from '../geography';
import { portRange } from '../portSearch';
import type { Bearings } from '../captainLog/logGuide';
import BroughtList from '../quest/BroughtList.vue';
import ReachSign from '../quest/ReachSign.vue';
import { reachOfTask } from '../quest/reach';
import { eachWords } from '../quest/reachWords';
import { KEPT as mostKept, type Kept } from '../quest/rewards';
import PatronFace from './PatronFace.vue';
import { legCount, legText, nextLeg, say, townName, workTitle } from './callingGuide';
import {
  boardRank,
  callings as all,
  legsOf,
  levelOf,
  mayCarry,
  mostCarried,
  payFor,
  portOf,
  spanOf,
  turning,
  unchosen,
  workById,
  type Offer,
} from './callingRules';
import { bring, callingName, growthOf, idle, outcome, passage } from './callingTerms';
import type { CallingOrder } from './soloOrders';
import { patronById, taleOf } from './tales';
import type { Callings } from './useCallings';

const props = defineProps<{
  callings: Callings;
  ship: Bearings;
  /** The town she lies in. Papers are taken and traits changed there. */
  port?: Town;
  /** The market of this voyage is its own: no tolls and no repairs. */
  solo: boolean;
  sharedGuest: boolean;
  /** What finished commissions and hunts brought, the newest first. */
  kept: readonly Kept[];
}>();
const emit = defineEmits<{ course: [Vec2] }>();
const { record, task, stranger, board, loaded, failure, sending } = props.callings;

const hand = computed(() => task.value.now);
const busy = computed(() => !!(hand.value ?? stranger.value));
const tale = computed(() => hand.value && taleOf(hand.value.work));
const legs = computed(() =>
  hand.value
    ? legsOf(hand.value).map((leg, i) => ({
        text: legText(hand.value!, leg),
        count: i === hand.value!.leg ? legCount(hand.value!, leg) : '',
        done: i < hand.value!.leg,
        now: i === hand.value!.leg,
      }))
    : [],
);
const step = computed(() => hand.value && nextLeg(hand.value, props.ship));
/** Where there are fish or crews, or what waits at the end. The other legs say it all in their line. */
const hint = computed(() => {
  const now = hand.value;
  return now && (turning(now) || ['catch', 'hail'].includes(legsOf(now)[now.leg]!)) ? step.value!.text : '';
});
const deciding = computed(() => !!hand.value && turning(hand.value) && hand.value.end === null);
/** The last port, once the end is chosen. */
const last = computed(() => {
  const now = hand.value;
  if (!now || now.end === null) return;
  const port = portOf(now, now.end);
  return { here: props.port?.id === port, name: townName(port) };
});
const ends = computed(() =>
  hand.value
    ? ([0, 1] as const).map((end) => ({
        end,
        ...tale.value!.ends[end]!,
        ...outcome(hand.value!, end, record.value),
      }))
    : [],
);
/** Said, so that nobody takes the two for equal. Which one pays more is not. */
const uneven = computed(
  () => !!hand.value && new Set(ends.value.map((e) => payFor(hand.value!, e.end, record.value))).size > 1,
);

const patronOf = (offer: Offer) => patronById.get(workById.get(offer.work)!.patron)!;
/** How a patron greets a captain they know. */
function greeting(offer: Offer) {
  const patron = patronOf(offer);
  const regard = record.value.regard[patron.id] ?? 0;
  return regard > 0 ? patron.friend : regard < 0 ? patron.crossed : '';
}
const papers = computed(() =>
  props.port && board.value?.port === props.port.id
    ? board.value.offers
        .filter((offer) => offer.key !== hand.value?.key)
        .map((offer) => ({
          offer,
          tale: taleOf(offer.work),
          patron: patronOf(offer),
          greeting: greeting(offer),
          way: passage(offer.km),
          taken: !!record.value.taken[offer.key],
        }))
    : [],
);
const novice = computed(() => !Object.keys(record.value.xp).length);
/** New papers go up a little at a time: when the ones here come down. */
const fresh = computed(() => {
  const until = papers.value[0]?.offer.until;
  if (!until) return '';
  const minutes = Math.max(1, Math.round((until - props.ship.utcMs) / 60_000));
  return minutes < 90 ? minutes + ' min' : Math.round(minutes / 60) + ' h';
});
const nearest = computed(() => {
  if (props.port && props.port.rank <= boardRank) return;
  return towns
    .filter((t) => t.rank <= boardRank)
    .map((t) => ({ name: t.name, at: t.approach, range: distance(t.pos, props.ship.pos) }))
    .sort((a, b) => a.range - b.range)[0];
});

const choosing = computed(() => unchosen(record.value).length > 0);
/** Callings with a trait to choose first, then the ones the captain knows best. */
const growth = computed(() => {
  const open = new Set(unchosen(record.value).map((u) => u.calling));
  return all
    .map((c) => ({
      ...c,
      ...growthOf(record.value, c.id),
      name: callingName(c.id),
      motto: paths.find((p) => p.id === c.id)!.motto,
      choosing: open.has(c.id),
      pairs: c.traits.map((pair, i) => ({
        open: levelOf(record.value, c.id) > i,
        at: c.titles[i]!,
        traits: pair.map((id) => {
          const trait = traitById.get(id)!;
          return { ...trait, idle: idle(trait, props), held: record.value.traits.includes(id) };
        }),
      })),
    }))
    .sort((a, b) => Number(b.choosing) - Number(a.choosing) || b.xp - a.xp);
});
/** The traits carried after a tap on this one: put aside, or taken in the place of the other of its pair. */
function after(id: string, pair: readonly { id: string }[]) {
  const held = record.value.traits;
  return held.includes(id) ? held.filter((t) => t !== id) : [...held.filter((t) => !pair.some((p) => p.id === t)), id];
}

/** The paper that may be given up. Another tab may move it on, or put the next one in its place, before the captain answers. */
const leaving = ref<string>();
watch([() => hand.value?.key, () => task.value.rev], () => (leaving.value = undefined));
const alert = useTemplateRef<HTMLElement>('alert');
const top = useTemplateRef<HTMLElement>('top');
const grown = useTemplateRef<HTMLElement>('grown');
const uid = useId();
/** The button that gave the order is gone after it: the keyboard goes on from the paper in hand, or from the callings. */
async function order(request: CallingOrder) {
  leaving.value = undefined;
  if (!(await props.callings.order(request))) {
    await nextTick();
    alert.value?.scrollIntoView({ block: 'nearest' });
    return;
  }
  if (request.action === 'carry') return;
  await nextTick();
  const next = top.value ?? grown.value;
  next?.focus({ preventScroll: true });
  if (top.value || choosing.value) next?.scrollIntoView({ block: 'start' });
}
watch(
  () => props.port?.id,
  (id) => id && props.callings.fetchCallings(),
);
onMounted(async () => {
  await props.callings.look();
  await nextTick();
  if (!busy.value && choosing.value) grown.value?.scrollIntoView({ block: 'start' });
});
</script>

<template>
  <p v-if="failure" ref="alert" role="alert" class="note bad">
    {{ failure }} <button v-if="!loaded" type="button" @click="callings.fetchCallings">Try again</button>
  </p>
  <p v-if="!loaded" class="note" role="status">Asking on the quay…</p>
  <template v-else>
    <section
      v-if="hand && tale && step"
      ref="top"
      class="sheet hand"
      tabindex="-1"
      aria-label="Commission in hand"
      data-testid="commission"
      :data-work="hand.work"
    >
      <div class="head">
        <PatronFace :id="patronOf(hand).id" class="face" />
        <div>
          <p class="kicker">In hand · {{ spanOf(hand.span).name }}</p>
          <h3>{{ workTitle(hand) }}</h3>
          <small>{{ patronOf(hand).name }} · {{ patronOf(hand).post }}</small>
          <ReachSign :reach="reachOfTask(hand)" />
        </div>
      </div>
      <template v-if="!deciding">
        <p class="tale">{{ say(tale.brief, hand) }} {{ say(tale.before, hand) }}</p>
        <p class="stakes"><b>What is at stake</b> {{ say(tale.matters, hand) }}</p>
      </template>
      <ol class="legs">
        <li v-for="(leg, i) in legs" :key="i" :class="{ done: leg.done }" :aria-current="leg.now ? 'step' : undefined">
          <span class="tick" aria-hidden="true"
            ><svg v-if="leg.done" viewBox="0 0 24 24"><path d="m6 12.500 4 4L18.500 8" /></svg
          ></span>
          <span
            >{{ leg.text }}<b v-if="leg.count"> · {{ leg.count }}</b
            ><span v-if="leg.done" class="said"> Done</span></span
          >
        </li>
        <li :aria-current="deciding || last ? 'step' : undefined">
          <span class="tick" aria-hidden="true"></span>
          <span>{{ last ? 'Hand it over in ' + last.name : 'Choose how it ends. They pay when it is done.' }}</span>
        </li>
      </ol>

      <div v-if="deciding" class="turn" role="group" :aria-labelledby="uid + 'turn'">
        <p :id="uid + 'turn'" class="tale">{{ say(tale.turn, hand) }}</p>
        <small
          >Both ways pay{{ uneven ? ', though not the same' : '' }}. There is no hurry, and no way back once you have
          chosen.</small
        >
        <div class="ends">
          <article v-for="e in ends" :key="e.end">
            <h4>{{ say(e.name, hand) }}</h4>
            <p>{{ say(e.stake, hand) }}</p>
            <p class="where"><b>Hand it over</b> {{ e.where }}</p>
            <ul v-if="e.costs.length">
              <li v-for="cost in e.costs" :key="cost" class="ill">{{ cost }}</li>
            </ul>
            <button
              type="button"
              class="gold"
              :disabled="sending"
              :data-end="e.end"
              @click="order({ action: 'choose', offer: hand.key, end: e.end })"
            >
              {{ say(e.name, hand) }}
            </button>
          </article>
        </div>
      </div>
      <p v-else-if="last?.here" class="step">They are waiting for you here.</p>
      <p v-else-if="hint" class="step">{{ hint }}</p>

      <div class="acts">
        <button
          v-if="last?.here"
          type="button"
          class="gold"
          data-testid="hand-over"
          :disabled="sending"
          @click="order({ action: 'finish', offer: hand.key, end: hand.end! })"
        >
          Hand it over
        </button>
        <button v-else-if="step.place" type="button" class="gold" @click="emit('course', step.place.at)">
          Set course · {{ step.place.name }}, {{ portRange(step.place.range) }}
        </button>
        <button v-if="!callings.tracked.value" type="button" @click="callings.track(true)">Show on the tracker</button>
        <template v-if="leaving === hand.key">
          <span>It costs no silver. What is done so far is lost.</span>
          <button type="button" :disabled="sending" @click="order({ action: 'drop', offer: hand.key })">
            Yes, give it up
          </button>
          <button type="button" @click="leaving = undefined">Keep it</button>
        </template>
        <button v-else type="button" class="quiet" @click="leaving = hand.key">Give it up</button>
      </div>
    </section>

    <section v-if="stranger" class="sheet hand" aria-label="Commission in hand" data-testid="stranger">
      <h3>A paper this page cannot read</h3>
      <p>The game has changed since you took it. Reload the page to go on with it, or give it up.</p>
      <div class="acts">
        <button type="button" :disabled="sending" @click="order({ action: 'drop', offer: stranger.key })">
          Give it up
        </button>
      </div>
    </section>

    <template v-if="papers.length">
      <h4 :class="{ first: !hand }">On the board in {{ port!.name }}</h4>
      <p v-if="novice && !hand" class="lead">
        Somebody always needs something done. A paper leads you there and pays at the end. It takes no room in the hold,
        so carry a cargo too. There is no deadline.
      </p>
      <ul class="board" data-testid="board">
        <li
          v-for="p in papers"
          :key="p.offer.key"
          class="sheet paper"
          :class="{ gone: p.taken }"
          :data-span="p.offer.span"
          :data-work="p.offer.work"
        >
          <span class="pin" aria-hidden="true"></span>
          <p class="kicker">
            {{ spanOf(p.offer.span).name }} <span>{{ p.way }}</span>
          </p>
          <div class="head">
            <PatronFace :id="p.patron.id" class="face" />
            <div>
              <h5>{{ workTitle(p.offer) }}</h5>
              <small>{{ p.patron.name }} · {{ p.patron.post }}</small>
            </div>
          </div>
          <ReachSign :reach="reachOfTask(p.offer)" />
          <p v-if="p.greeting" class="tale">“{{ p.greeting }}”</p>
          <p class="asks">{{ say(p.tale.ask, p.offer) }}</p>
          <p>{{ say(p.tale.brief, p.offer) }}</p>
          <p class="stakes"><b>What is at stake</b> {{ say(p.tale.matters, p.offer) }}</p>
          <details>
            <summary>What happened before</summary>
            <p class="tale">{{ say(p.tale.before, p.offer) }}</p>
          </details>
          <p v-if="p.offer.good" class="bring">{{ bring(p.offer) }}</p>
          <p v-if="p.taken" class="mark">Done. Well sailed.</p>
          <button
            v-else
            type="button"
            :class="{ gold: !busy }"
            :disabled="busy || sending"
            :aria-label="'Take this: ' + workTitle(p.offer)"
            :data-take="p.offer.span"
            @click="order({ action: 'take', offer: p.offer.key })"
          >
            {{ busy ? 'One at a time' : 'Take this' }}
          </button>
        </li>
      </ul>
      <p class="aside">{{ eachWords }} Your pay comes when it is done.</p>
      <p v-if="fresh" class="aside">New papers go up in {{ fresh }}. The one in your hand stays yours.</p>
    </template>
    <p v-else-if="port && port.rank <= boardRank && !failure" class="note" role="status">
      {{ board?.port === port.id ? 'Nothing on the board here today.' : 'Reading the board…' }}
    </p>
    <div v-else-if="nearest" class="away">
      <p class="motto">
        {{
          port
            ? port.name + ' is too small for a board. Bigger ports have one on the quay.'
            : 'Papers hang on a board in every bigger port. Dock there and read them.'
        }}
      </p>
      <button type="button" :class="{ gold: !hand }" @click="emit('course', nearest.at)">
        Set course · {{ nearest.name }}, {{ portRange(nearest.range) }}
      </button>
    </div>

    <template v-if="kept.length">
      <h4>What your missions brought</h4>
      <details
        v-for="([atMs, m], i) in kept"
        :key="m.reward!.key"
        class="paid"
        :open="i === 0"
        data-testid="paid-errand"
      >
        <summary>
          <strong>{{ m.detail }}</strong> <small>{{ dateline({ at: atMs, near: null }) }}</small>
        </summary>
        <p class="tale">{{ m.title }}</p>
        <BroughtList :gains="m.reward!.gains" />
      </details>
      <p class="aside">This browser keeps the last {{ mostKept }}.</p>
    </template>

    <h4 ref="grown" tabindex="-1">What you have become</h4>
    <p class="aside">
      Commissions teach a calling. A calling teaches traits, and a captain carries {{ mostCarried }} at most:
      <b>{{ record.traits.length }} of {{ mostCarried }} carried.</b>
      <template v-if="record.traits.length || choosing">
        Take up a new one on any quay. To put one aside, do it before you trade there.</template
      >
    </p>
    <ul class="callings">
      <li v-for="c in growth" :key="c.id" :class="{ choosing: c.choosing }" :data-calling="c.id">
        <PathPennant :path="c.id" :level="c.level" :of="c.titles.length" class="flagged" />
        <div class="who">
          <strong>{{ c.title ?? c.name }}</strong>
          <small v-if="c.next">{{ c.xp }} of {{ c.next }} experience to {{ c.nextTitle }}</small>
          <small v-else>{{ c.xp }} experience. Nobody has gone further.</small>
          <span class="bar thin" aria-hidden="true"><span :style="{ width: c.share * 100 + '%' }"></span></span>
        </div>
        <div class="pairs">
          <div v-for="(pair, i) in c.pairs" :key="i" class="pair" role="group" :aria-label="'Traits of a ' + pair.at">
            <template v-if="pair.open">
              <button
                v-for="t in pair.traits"
                :key="t.id"
                type="button"
                class="trait"
                :aria-pressed="t.held"
                :data-trait="t.id"
                :disabled="!port || sending || !mayCarry(record, after(t.id, pair.traits))"
                @click="order({ action: 'carry', traits: after(t.id, pair.traits) })"
              >
                <b>{{ t.name }}</b> <span>{{ t.text }}</span> <small v-if="t.idle">{{ t.idle }}</small>
                <small v-if="t.held" class="held">Carried</small>
              </button>
            </template>
            <p v-else class="shut">
              <b>As {{ pair.at }}:</b> {{ pair.traits[0]!.name }} or {{ pair.traits[1]!.name }}
            </p>
          </div>
        </div>
      </li>
    </ul>
  </template>
</template>

<style scoped src="../captainLog/book.css"></style>
<style scoped>
h4 {
  scroll-margin: 0.6em;
}
h4.first {
  margin-top: 0.2em;
}
h5 {
  margin: 0;
  color: #5f2413;
  font: 600 1.18em/1.2 var(--serif);
}
ul,
ol {
  margin: 0;
  padding: 0;
  list-style: none;
}
.bad {
  color: var(--wax);
  font-weight: 700;
}
.kicker {
  color: var(--soft);
  font-size: 0.8em;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.tale,
.lead {
  font: italic 1.06em/1.45 var(--serif);
}
.lead {
  max-width: 40em;
  margin-bottom: 0.9em;
}
.aside {
  margin: 0.7em 0;
  color: var(--soft);
  font-size: 0.92em;
}
.sheet {
  position: relative;
  display: grid;
  align-content: start;
  gap: 0.6em;
  padding: 0.9em 1em 1em;
  background: #fbf2dc;
  box-shadow: 0 1px 5px #4a2f1277;
}
.head {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 0.8em;
}
.hand .head .reach {
  display: flex;
  margin-top: 0.2em;
}
.face {
  width: 3.7rem;
}
.hand {
  margin-bottom: 0.4em;
  padding: 1.1em 1.3em 1.2em;
  border-left: 4px solid var(--wax);
  scroll-margin: 1em;
}
.hand .face {
  width: 5rem;
}
.hand h3 {
  font-size: 1.55em;
  line-height: 1.15;
}
.legs {
  display: grid;
  gap: 0.35em;
}
.legs li {
  display: grid;
  grid-template-columns: 24px minmax(0, 1fr);
  align-items: center;
  gap: 0.6em;
  color: var(--soft);
}
.legs li[aria-current] {
  color: var(--ink);
  font-weight: 700;
}
.tick {
  display: grid;
  place-items: center;
  box-sizing: border-box;
  width: 22px;
  height: 22px;
  border: 1.5px dashed #7a532099;
  border-radius: 50%;
}
[aria-current] .tick {
  border: 2px solid var(--wax);
}
.done .tick {
  border: 0;
  background: radial-gradient(circle at 36% 30%, #6fa36f, #2f6440 58%, #1d4a2c);
}
.tick svg {
  width: 17px;
  fill: none;
  stroke: #f4f2dc;
  stroke-width: 2.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.said {
  color: #1d5a32;
  font-weight: 700;
}
.step {
  padding-left: 0.7em;
  border-left: 3px solid var(--wax);
}
.turn {
  display: grid;
  gap: 0.8em;
  padding-top: 0.8em;
  border-top: 1px solid var(--rule);
}
.ends {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(15rem, 100%), 1fr));
  gap: 0.9em;
}
.ends article {
  display: flex;
  flex-direction: column;
  gap: 0.5em;
  padding: 0.8em 0.9em 0.9em;
  border: 1px solid #7a532080;
  background: #fffaeb;
}
.ends h4 {
  margin: 0;
}
.ends button {
  min-height: 44px;
  margin-top: auto;
}
.stakes b,
.where b {
  display: block;
  color: var(--soft);
  font-size: 0.8em;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.asks {
  font-weight: 700;
}
.paid {
  margin: 0.4em 0;
  padding: 0.6em 0.9em;
  background: #fbf2dc;
}
.paid summary,
.sheet summary {
  min-height: 32px;
  align-content: center;
  cursor: pointer;
}
.ill::before {
  content: '–';
  color: var(--wax);
  font-weight: 700;
}
.ends li {
  display: grid;
  grid-template-columns: 1.1em minmax(0, 1fr);
}
.acts,
.away {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.6em;
}
.away {
  display: grid;
  justify-items: start;
}
.quiet {
  margin-left: auto;
  border-color: transparent;
  background: none;
  color: var(--soft);
}
.acts > button,
.away button,
.trait {
  min-height: 44px;
}
button:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.board {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(13.5rem, 100%), 1fr));
  gap: 1.1em 0.9em;
}
.paper {
  display: flex;
  flex-direction: column;
  padding: 1.1em 0.9em 1em;
}
.paper .kicker {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 0.5em;
  letter-spacing: 0.03em;
}
.paper .kicker span {
  letter-spacing: 0;
  text-transform: none;
}
.paper button {
  min-height: 44px;
}
.pin {
  position: absolute;
  top: -5px;
  left: 50%;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #f6d58c, #b07c2c 55%, #6b481c);
  box-shadow: 0 3px 4px #0006;
}
.bring {
  color: #5f2413;
  font-weight: 700;
}
.gone {
  background: #fbf2dc80;
}
.gone > :not(.mark, .pin) {
  opacity: 0.6;
}
.mark {
  color: #1d5a32;
  font-weight: 700;
}

.callings li {
  display: grid;
  grid-template-columns: 7rem minmax(8rem, 11rem) minmax(0, 1fr);
  align-items: start;
  gap: 0.4em 1em;
  padding: 0.8em 0.5em;
  border-top: 1px solid var(--rule);
}
.callings li.choosing {
  background: #ffe9b466;
  box-shadow: inset 3px 0 #a87632;
}
.who {
  display: grid;
}
.who .bar {
  margin: 0.4em 0 0;
}
.pairs {
  display: grid;
  gap: 0.5em;
}
.pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.5em;
}
.shut {
  grid-column: 1 / -1;
  color: var(--soft);
}
.trait {
  display: grid;
  align-content: start;
  gap: 0.1em;
  padding: 0.5em 0.7em;
  font-weight: 400;
  text-align: left;
}
.trait[aria-pressed='true'] {
  border-color: #1d5a32;
  background: linear-gradient(180deg, #f1f3d8, #d5dfb0);
  box-shadow: inset 0 0 0 1px #1d5a32;
}
.trait[aria-pressed='true']:disabled {
  opacity: 1;
}
.held {
  color: #1d5a32;
  font-weight: 700;
}
@media (max-width: 760px) {
  .hand {
    padding: 0.9em 0.9em 1em;
  }
  .hand .face {
    width: 4.2rem;
  }
  .hand h3 {
    font-size: 1.35em;
  }
  .acts > .gold {
    flex: 1 1 100%;
  }
}
/* The page beside the rank is narrow on a phone held sideways too. */
@container (max-width: 640px) {
  .callings li {
    grid-template-columns: 5.6rem minmax(0, 1fr);
  }
  .pairs {
    grid-column: 1 / -1;
  }
}
</style>
