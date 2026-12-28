<script setup lang="ts">
/**
 * The captain's log (docs/captains-log.md): goals by path, what was seen and where, and the honours
 * held. A book for reading at leisure. The tracker under the small chart carries the next step.
 */
import { computed, inject, onMounted, ref, watch } from 'vue';
import goalStories from 'virtual:goal-stories';
import type { Vec2 } from '@aos/contracts';
import type { Town } from '../chart';
import CommissionsPage from '../calling/CommissionsPage.vue';
import type { Callings } from '../calling/useCallings';
import WardroomPage from '../company/WardroomPage.vue';
import { terms, type OfficerId } from '../company/companyRules';
import type { useCompany } from '../company/useCompany';
import { portRange } from '../portSearch';
import { regionOf } from '../regionalEvents';
import { cargoPlanKey } from '../cargoPlan';
import LogInk from './LogInk.vue';
import LogSketch from './LogSketch.vue';
import PathPennant from './PathPennant.vue';
import { nextStep, progress, type Bearings } from './logGuide';
import { creaturePages, dateline, regionPages, tallies, type LogPage } from './logPages';
import {
  has,
  honourOf,
  pathGoals,
  paths,
  rankOf,
  ranks,
  renown,
  type Goal,
  type LogEntry,
  type LogState,
  type PathId,
} from './logRules';
import { entryLine } from './moments';
import ReachSign from '../quest/ReachSign.vue';
import { reachOfGoal } from '../quest/reach';
import { goalWords } from '../quest/reachWords';
import type { Kept } from '../quest/rewards';
import StoryPages from '../story/StoryPages.vue';
import ShipPage from '../story/ShipPage.vue';
import type { Stories } from '../story/useStories';
import type { Reading } from '../sailing';
import type { CompanyOrder } from '../company/soloCompany';

const props = defineProps<{
  log: LogState;
  ship: Bearings & Reading;
  goal?: Goal;
  online: boolean;
  /** Whose log it is, when the captain has a name. */
  name?: string;
  loaded: boolean;
  failure?: string;
  stories: Stories;
  wardroom: ReturnType<typeof useCompany>;
  callings: Callings;
  /** The town she lies in. */
  port?: Town;
  sharedGuest: boolean;
  /** What finished commissions and hunts brought. */
  kept: readonly Kept[];
  page?: LogPage;
  /** Whose terms to show in the wardroom. */
  meeting?: OfficerId;
}>();
const emit = defineEmits<{ close: []; choose: [goal: string]; course: [to: Vec2]; retry: []; order: [CompanyOrder] }>();

const dialog = ref<HTMLDialogElement>();
const tabs: readonly LogPage[] = ['Goals', 'Commissions', 'Stories', 'Discoveries', 'Honours', 'Wardroom', 'Ship'];
const tab = ref<LogPage>(props.page ?? 'Goals');
const { company, loaded: crewLoaded, failure: crewFailure, sending } = props.wardroom;
const tale = props.stories.state;
const path = ref<PathId>(props.goal?.path ?? 'chapter');
const open = ref(props.goal?.id ?? '');
const shown = computed(() => paths.find((p) => p.id === path.value)!);
const points = computed(() => renown(props.log));
const rank = computed(() => rankOf(points.value));
const rise = computed(() => {
  const { next, renown: from } = rank.value;
  return next ? (points.value - from) / (next.renown - from) : 1;
});
const goalRows = computed(() =>
  pathGoals(path.value, props.online).map((goal) => ({ goal, ...progress(props.log, goal) })),
);
const chips = computed(() =>
  paths.map((p) => {
    const all = pathGoals(p.id, props.online);
    return { ...p, done: all.filter((g) => has(props.log, 'goal', g.id)).length, of: all.length };
  }),
);
const cargoPlan = inject(cargoPlanKey, null);
const step = computed(() => {
  const goal = goalRows.value.find((r) => r.goal.id === open.value && !r.reached)?.goal;
  return goal && nextStep(goal, props.log, props.ship, cargoPlan?.plan.value);
});
const latest = computed(() =>
  [...props.log.entries.values()]
    .map((entry) => ({ entry, line: entryLine(entry) }))
    .filter((e): e is { entry: LogEntry; line: string } => !!e.line)
    .slice(-6)
    .reverse(),
);
const here = regionOf(props.ship.nearby.town.id);
const unrolled = ref(new Set(here ? [here] : []));
const regions = computed(() => {
  const all = regionPages(props.log);
  return [...all.filter((r) => r.id === here), ...all.filter((r) => r.id !== here)];
});
const honours = computed(() => paths.map((p) => ({ path: p, ...honourOf(props.log, p) })));
const amount = (goal: Goal, value: number) =>
  goal.measure.endsWith('Minor') ? Math.floor(value / 100).toLocaleString('en-GB') : value.toLocaleString('en-GB');

function show(next: PathId) {
  path.value = next;
  open.value = pathGoals(next, props.online).find((g) => !has(props.log, 'goal', g.id))?.id ?? '';
}
function unroll(id: string, e: Event) {
  const next = new Set(unrolled.value);
  if ((e.target as HTMLDetailsElement).open) next.add(id);
  else next.delete(id);
  unrolled.value = next;
}
function sail(to: Vec2) {
  emit('course', to);
  dialog.value?.close();
}
/** Left and right walk the tabs, as a tab list should. */
function walk(by: number) {
  tab.value = tabs[(tabs.indexOf(tab.value) + by + tabs.length) % tabs.length]!;
  dialog.value?.querySelector<HTMLElement>('#log-tab-' + tab.value)?.focus();
}
/** On a phone the row of tabs is wider than the page. */
const showTab = () =>
  dialog.value?.querySelector('#log-tab-' + tab.value)?.scrollIntoView({ block: 'nearest', inline: 'center' });
watch(tab, showTab, { flush: 'post' });
onMounted(() => {
  dialog.value?.showModal();
  showTab();
});
</script>

<template>
  <dialog
    ref="dialog"
    class="captain-log"
    aria-labelledby="log-title"
    data-testid="captain-log"
    @close="emit('close')"
    @keydown.stop
  >
    <LogInk />
    <header>
      <h2 id="log-title">{{ name ? 'The log of ' + name : 'Captain’s log' }}</h2>
      <button type="button" class="shut" @click="dialog?.close()">Close</button>
    </header>
    <div class="book m-paper">
      <section class="rank" aria-label="Rank">
        <p class="kicker">Rank</p>
        <h3>{{ rank.title }}</h3>
        <p class="line">{{ rank.line }}</p>
        <div
          class="bar"
          role="progressbar"
          aria-label="Renown"
          :aria-valuenow="points"
          aria-valuemin="0"
          :aria-valuemax="rank.next?.renown ?? points"
        >
          <span :style="{ width: rise * 100 + '%' }"></span>
        </div>
        <p class="renown">
          <b>{{ points }}</b> renown
          <span v-if="rank.next">· {{ rank.next.renown - points }} to {{ rank.next.title }}</span>
        </p>
        <div class="latest">
          <p class="kicker">Latest entries</p>
          <ol v-if="latest.length">
            <li v-for="{ entry, line } in latest" :key="entry.kind + entry.id">
              <span>{{ line }}</span> <small>{{ dateline(entry) }}</small>
            </li>
          </ol>
          <p v-else class="line">Nothing yet. The first page is the hardest.</p>
        </div>
        <LogSketch name="port" />
      </section>

      <div class="page">
        <div class="tabs" role="tablist" aria-label="Pages of the log">
          <button
            v-for="t in tabs"
            :id="'log-tab-' + t"
            :key="t"
            type="button"
            role="tab"
            :aria-selected="tab === t"
            :tabindex="tab === t ? 0 : -1"
            aria-controls="log-page"
            @click="tab = t"
            @keydown.right.prevent="walk(1)"
            @keydown.left.prevent="walk(-1)"
          >
            {{ t
            }}<span
              v-if="t === 'Commissions' && callings.note.value"
              class="flag"
              role="img"
              :aria-label="callings.note.value"
              >!</span
            >
          </button>
        </div>
        <div id="log-page" role="tabpanel" :aria-labelledby="'log-tab-' + tab" class="leaf">
          <p v-if="failure && !loaded" role="alert" class="note">
            {{ failure }} <button type="button" @click="emit('retry')">Try again</button>
          </p>
          <p v-else-if="!loaded && !['Wardroom', 'Commissions'].includes(tab)" class="note" role="status">
            Opening the log…
          </p>

          <template v-if="tab === 'Goals'">
            <div class="chips" role="group" aria-label="Paths">
              <button
                v-for="c in chips"
                :key="c.id"
                type="button"
                :aria-pressed="path === c.id"
                :data-path="c.id"
                @click="show(c.id)"
              >
                {{ c.name }} <small>{{ c.done }}/{{ c.of }}</small>
              </button>
            </div>
            <p class="motto">{{ shown.motto }}</p>
            <p class="reaches">{{ goalWords }}</p>
            <ul class="goals">
              <li
                v-for="{ goal: g, reached, now } in goalRows"
                :key="g.id"
                :class="{ reached, open: open === g.id }"
                :data-goal="g.id"
              >
                <button
                  type="button"
                  class="goal"
                  :aria-expanded="open === g.id"
                  @click="open = open === g.id ? '' : g.id"
                >
                  <span class="seal" aria-hidden="true"
                    ><svg v-if="reached" viewBox="0 0 24 24"><path d="m6 12.500 4 4L18.500 8" /></svg
                  ></span>
                  <span class="what"
                    ><strong>{{ g.title }}</strong> <span>{{ g.task }}</span></span
                  >
                  <span class="worth">
                    <template v-if="reached"
                      ><b>Done</b> <small>{{ dateline(log.entries.get('goal:' + g.id)!, false) }}</small>
                      <small class="earned">+{{ g.renown }} renown</small></template
                    >
                    <template v-else>
                      <b v-if="g.target > 1">{{ amount(g, now) }} / {{ amount(g, g.target) }}</b>
                      <ReachSign :reach="reachOfGoal(g, online)" short />
                    </template>
                  </span>
                </button>
                <span v-if="!reached && g.target > 1" class="bar thin" aria-hidden="true"
                  ><span :style="{ width: (now / g.target) * 100 + '%' }"></span
                ></span>
                <div v-if="open === g.id" class="story">
                  <p>{{ goalStories[g.id] }}</p>
                  <template v-if="!reached">
                    <p v-if="step" class="step">{{ step.text }}</p>
                    <div class="acts">
                      <button v-if="step?.place" type="button" class="gold" @click="sail(step.place.at)">
                        Set course · {{ portRange(step.place.range) }}
                      </button>
                      <span v-if="goal?.id === g.id && !callings.tracked.value" class="followed">On the tracker</span>
                      <button v-else type="button" @click="emit('choose', g.id)">Follow this goal</button>
                    </div>
                  </template>
                </div>
              </li>
            </ul>
          </template>

          <CommissionsPage
            v-else-if="tab === 'Commissions'"
            :callings="callings"
            :ship="ship"
            :port="port"
            :solo="!online"
            :shared-guest="sharedGuest"
            :kept="kept"
            @course="sail"
          />
          <template v-else-if="tab === 'Stories' || tab === 'Ship'">
            <p v-if="!tale" class="note" role="status">Finding the page…</p>
            <StoryPages
              v-else-if="tab === 'Stories'"
              :state="tale"
              :others="stories.others.value"
              :ship="ship"
              @course="sail"
            />
            <ShipPage v-else :state="tale" :stories="stories" :online="online" />
          </template>
          <template v-else-if="tab === 'Discoveries'">
            <dl class="tallies">
              <div v-for="t in tallies(log)" :key="t.name">
                <dt>{{ t.name }}</dt>
                <dd>
                  <b>{{ t.seen }}</b> of {{ t.of }}
                </dd>
              </div>
            </dl>
            <h4>Creatures of the sea</h4>
            <ul class="cards">
              <li v-for="s in creaturePages(log)" :key="s.key" :class="{ unseen: !s.entry }">
                <LogSketch :name="s.sketch" :faded="!s.entry" />
                <strong>{{ s.entry ? s.name : 'Not yet met' }}</strong>
                <small v-if="s.entry">{{ dateline(s.entry) }}</small>
              </li>
            </ul>
            <h4>Coasts</h4>
            <details
              v-for="r in regions"
              :key="r.id"
              :open="unrolled.has(r.id)"
              :data-region="r.id"
              @toggle="unroll(r.id, $event)"
            >
              <summary>
                <strong>{{ r.name }}</strong>
                <small
                  ><b>{{ r.seen }}</b
                  >/{{ r.sights.length }} sights · <b>{{ r.calls.length }}</b>/{{ r.ports }} ports</small
                >
              </summary>
              <template v-if="unrolled.has(r.id)">
                <p v-if="r.calls.length" class="calls">
                  <span class="kicker">Called at</span> {{ r.calls.map((c) => c.name).join(' · ') }}
                </p>
                <ul class="cards">
                  <li v-for="s in r.sights" :key="s.key" :class="{ unseen: !s.entry }">
                    <LogSketch :name="s.sketch" :faded="!s.entry" />
                    <strong>{{ s.name }}</strong>
                    <small>{{ s.entry ? dateline(s.entry) : 'Near ' + s.place }}</small>
                    <button
                      v-if="!s.entry && s.at"
                      type="button"
                      :aria-label="'Set course for ' + s.name"
                      @click="sail(s.at)"
                    >
                      Set course
                    </button>
                  </li>
                </ul>
              </template>
            </details>
          </template>

          <template v-else-if="tab === 'Wardroom'">
            <WardroomPage
              v-if="crewLoaded && loaded"
              :company="company"
              :log="log"
              :ship="ship"
              :port="port"
              :shared-guest="sharedGuest"
              :meeting="meeting"
              :sending="sending"
              :failure="crewFailure"
              @order="emit('order', $event)"
              @course="sail"
            />
            <p v-else-if="crewFailure" role="alert" class="note">
              {{ crewFailure }} <button type="button" @click="wardroom.fetchCompany">Try again</button>
            </p>
            <p v-else class="note" role="status">Opening the wardroom…</p>
          </template>

          <template v-else>
            <p class="motto">Some titles open a berth in the wardroom. No sea respects any of them.</p>
            <ul class="pennants">
              <li v-for="h in honours" :key="h.path.id">
                <PathPennant :path="h.path.id" :level="h.level" :of="h.path.honours.length" />
                <strong>{{ h.title ?? h.path.name }}</strong>
                <small v-if="h.next"
                  >{{ h.done }} of {{ h.next.goals }} {{ h.next.goals === 1 ? 'goal' : 'goals' }} to
                  {{ h.next.title }}</small
                >
                <small v-else>Every honour of this path is yours.</small>
              </li>
            </ul>
            <h4>From the deck to the flag</h4>
            <ol class="ladder">
              <li
                v-for="(r, i) in ranks"
                :key="r.title"
                :class="{ held: i <= rank.index }"
                :aria-current="i === rank.index || undefined"
              >
                <strong>{{ r.title }}</strong>
                <span>{{ r.line }}<b v-if="terms.berthRanks.includes(r.title)"> Opens a berth.</b></span>
                <small>{{ r.renown }}</small>
              </li>
            </ol>
          </template>
        </div>
      </div>
    </div>
  </dialog>
</template>

<style scoped src="./book.css"></style>
<style scoped src="./captainLog.css"></style>
