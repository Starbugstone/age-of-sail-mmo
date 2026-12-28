<script setup lang="ts">
import type { Giver } from './quest/questMark';
import type { Call } from './story/useStories';
import { byUrgency, placeMeetings, type Meeting } from '../port/meetings';
import MarketNotes from './MarketNotes.vue';
import { portRange } from './portSearch';
import HarbourLine from './HarbourLine.vue';
import TownPin from './TownPin.vue';
import PlacesNamed from './PlacesNamed.vue';
import { portsNamed } from './placesNamed';
import PortBulletin from './PortBulletin.vue';
import { localBulletin, type PortBulletin as PortNews } from './portNews';
import { phrase } from './dialogue';
import bank from '@shared/data/economy/bank.json';
import { bulletin, foodNewsKey, shoreReports, type FoodReport } from './foodNews';
import { computed, inject, ref, watchPostEffect, watch, onMounted } from 'vue';
import type { HullCondition, RosterEntry } from '@aos/net-sync';
import type { EnvironmentState, QualityPreset, Vec2 } from '@aos/contracts';
import brig from '@shared/data/ships/hero-merchant.json';
import WalkablePort from '../port/WalkablePort.vue';
import CaptainEditor from '../port/CaptainEditor.vue';
import type { CaptainLook } from '../port/appearance';
import type { CaptainPreview } from '../port/portCamera';
import { berth, nearbyStop, type PortService } from '../port/paths';
import PortMarket from './PortMarket.vue';
import PortShipyard from './PortShipyard.vue';
import type { Refit } from './shipyard';
import { tavernTalk } from './portTalk';
import { tradeClues } from './tradeIndex';
import type { SoloStore } from './soloStore';
import type { Reading } from './sailing';
import type { Town } from './chart';
import { townPlan } from './town';
import { trade } from './markets';
import { displayed } from '../port/townsfolk';
import { coordinates, sunlight } from './sun';
import { appearance } from './harbour';
import { maxHull } from './repairs';
import type { Stage } from './crisis/crisisRules';

const props = defineProps<{
  stories: readonly Giver[];
  work?: Giver;
  seaNews: string[];
  bookChange?: string;
  town: Town;
  visitors: RosterEntry[];
  ship: Reading;
  online: boolean;
  sharedGuest: boolean;
  store: SoloStore;
  look: CaptainLook;
  muted: boolean;
  quality: QualityPreset;
  utcNow: () => number;
  tour: boolean;
  previewWeather?: EnvironmentState;
  /** Straight to the market from the helm of a docked ship; closing it returns aboard. */
  market?: boolean;
  /** The word on the Bank button. */
  bankLabel?: string;
  /** A book is open over the town. */
  blocked?: boolean;
  /** The stage of this town's crisis on arrival. The quay is drawn for it. */
  trouble?: Stage;
}>();
const emit = defineEmits<{
  meet: [Call];
  work: [];
  board: [];
  shown: [];
  bank: [];
  /** A stall or the ship was clicked in the picture of the town. */
  choose: [];
  /** Leave for the helm with the chart open on this port. */
  chart: [Town];
  cargo: [number];
  refit: [Refit[]];
  survey: [HullCondition];
  dress: [CaptainLook];
  mute: [];
  move: [Vec2, number];
}>();
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const position = ref<Vec2 | null>(null);
const draft = ref<CaptainLook | null>(null),
  preview = ref<CaptainPreview | null>(null),
  saving = ref(false),
  refusal = ref('');
const hasBank = computed(() => props.online && !props.sharedGuest && !props.tour && props.town.rank === bank.portRank);
const notesOpen = ref(false);
const notes = ref<InstanceType<typeof MarketNotes>>();
const rumours = ref<string[]>([]);
const panel = ref<PortService | undefined>(props.market ? 'market' : undefined),
  ordering = ref(false),
  dialog = ref<HTMLDialogElement>();
// A return to the same quay can fall in the same watch. Start each shore visit on its arrival minute.
const conversation = ref({ at: 0, visit: Math.floor(props.utcNow() / 60000) });
const journal = inject(foodNewsKey, null);
/** A phone folds the docking news behind its button, so the town stays in view. */
const unfolded = ref<boolean>();
const reports = ref<FoodReport[]>([]);
const log = ref<PortNews | null>(null);
function receiveLog(news: PortNews | null) {
  log.value = news;
  if (news) journal?.recover(news.relief, news.issuedAt);
}
function refreshLocal() {
  const now = props.utcNow();
  receiveLog(localBulletin(props.town, props.store, now));
  receive(shoreReports(props.town, props.store, now), now);
}
function receive(news: FoodReport[], now = props.utcNow()) {
  if (props.tour) return;
  reports.value = news;
  const heard = notesOpen.value || panel.value === 'tavern' ? news : news.filter((r) => r.source === 'harbour');
  journal?.update(heard, now, props.town.id);
}
onMounted(() => {
  if (!props.online && !props.tour) refreshLocal();
});
watch(panel, (open) => {
  if (open !== 'tavern') return;
  conversation.value = { at: props.utcNow(), visit: conversation.value.visit + 1 };
  if (props.tour) return;
  if (props.online) {
    receive(reports.value);
    void notes.value?.refresh();
  } else refreshLocal();
});
const { makes, staples } = trade(props.town.id);
const base = townPlan(props.town);
const plan = {
  ...base,
  // The counters show what this port sells, its own speciality first. Two are enough for one stall.
  ...(props.trouble && !props.tour && { trouble: props.trouble }),
  wares: [...new Set([base.market?.good, ...makes, ...staples])].filter(displayed).slice(0, 2),
};
const meetings = computed<Meeting[]>((previous) => {
  if (props.tour || props.market) return [];
  const givers = byUrgency(props.stories, props.work);
  // A new clock reading need not rebuild the buttons or project the signs again.
  if (
    previous?.length === givers.length &&
    givers.every((g, i) => {
      const old = previous[i]!.giver;
      return old.key === g.key && old.mark === g.mark && old.who === g.who && old.title === g.title;
    })
  )
    return previous;
  return placeMeetings(base.streets, givers, previous ?? []);
});
function meet(giver: Giver) {
  if (giver.from === 'work') emit('work');
  else emit('meet', { kind: 'meet', id: giver.id, title: giver.title, line: giver.who, mark: giver.mark });
}
const clues = props.online || props.sharedGuest ? [] : tradeClues(props.town).slice(0, 4);
const talk = computed(() => tavernTalk(props.town, clues, conversation.value.at, conversation.value.visit));
const localNorth = Math.atan2(
  props.town.landing.x - props.town.approach.x,
  props.town.landing.z - props.town.approach.z,
);
const place = () => ({
  eastM: props.town.pos.x,
  northM: props.town.pos.z,
  utcMs: props.utcNow(),
  ...coordinates(props.town.pos),
  localNorth,
});
const sun = () => sunlight(props.utcNow(), props.town.pos, localNorth);
const env = computed(() => {
  const timeOfDayHours = sun().hour;
  if (props.tour && props.previewWeather) return { ...props.previewWeather, timeOfDayHours };
  const { windFromRad, windSpeedMs, seaState, sky } = props.ship;
  return {
    wind: { fromRad: windFromRad, speedMs: windSpeedMs },
    seaState,
    timeOfDayHours,
    ...(sky ? { sky } : {}),
  };
});
const docking = computed(
  () =>
    !props.online &&
    !!(props.bookChange || reports.value.length || log.value?.arrivals.length || log.value?.relief.length),
);
const cargoPanel = computed(() => panel.value === 'market' || panel.value === 'inventory');
function move(p: Vec2, heading: number) {
  position.value = p;
  emit('move', p, heading);
}
function service(id: PortService) {
  if (panel.value || draft.value || nearbyStop(position.value ?? berth, plan.streets)?.id !== id) return;
  if (id === 'board') emit('board');
  else panel.value = id;
}
const back = props.market ? 'Back aboard' : 'Back to town';
function left() {
  panel.value = undefined;
  ordering.value = false;
  if (props.market) emit('board');
}
watchPostEffect(() => {
  if (panel.value && !dialog.value?.open) dialog.value?.showModal();
});
function closeEditor() {
  if (!saving.value) {
    draft.value = null;
    preview.value = null;
    refusal.value = '';
  }
}
async function save() {
  if (!draft.value || saving.value) return;
  saving.value = true;
  try {
    emit('dress', await appearance(props.online, props.store, draft.value));
    draft.value = null;
    preview.value = null;
  } catch (e) {
    refusal.value = e instanceof Error ? e.message : 'Save failed. Try again.';
  } finally {
    saving.value = false;
  }
}
</script>
<template>
  <div class="shore">
    <WalkablePort
      v-if="!market"
      :name="town.name"
      :meetings="meetings"
      :visitors="visitors"
      :owner="town.country"
      :muted="muted"
      :position="position"
      :blocked="!!panel || !!draft || notesOpen || !!blocked"
      :reduced-motion="reduced"
      :preview="draft && preview"
      :look="draft ?? look"
      :hull-id="brig.id"
      :damage-fraction="!tour && ship.condition ? 1 - ship.condition.hull / maxHull : 0"
      :quality="quality"
      :environment="env"
      :harbour="{ sun, plan, utcNow, tour, place }"
      @meet="meet"
      @mute="emit('mute')"
      @standing="emit('shown')"
      @return-aboard="emit('board')"
      @move="move"
      @service="service"
      @choose="emit('choose')"
      @customise="draft = { ...look }"
      @cancel-edit="closeEditor"
    >
      <template #pin><TownPin :id="town.id" /></template>
      <template v-if="!tour" #goal><slot name="goal" /></template>
      <template #bank
        ><button
          v-if="docking"
          type="button"
          class="fold"
          :class="{ fresh: unfolded === undefined }"
          :aria-expanded="!!unfolded"
          @click="unfolded = !unfolded"
        >
          News</button
        ><button v-if="online && !sharedGuest && !tour" @click="notes?.open()">News &amp; notes</button>
        <button v-if="hasBank" type="button" aria-haspopup="dialog" @click="emit('bank')">
          {{ bankLabel }}
        </button></template
      >
    </WalkablePort>
    <aside
      v-if="docking && !panel && !draft"
      class="food-notice"
      :class="{ folded: !unfolded }"
      role="status"
      aria-label="Docking news"
    >
      <strong v-if="bookChange" class="learned">{{ bookChange }}</strong>
      <span v-if="reports[0]?.source === 'harbour'" data-testid="harbour-report"
        >{{ bulletin(reports[0], 0, town.id) }}<TownPin v-if="reports[0].port !== town.id" :id="reports[0].port"
      /></span>
      <span v-else-if="reports.length">Food shortages reported · Ask at the tavern</span>
      <HarbourLine v-if="log" :news="log" />
    </aside>
    <MarketNotes
      v-if="online && !sharedGuest && !tour"
      ref="notes"
      :town="town"
      :epoch="ship.epoch"
      :book-change="bookChange"
      :sea-news="seaNews"
      @rumours="rumours = $event"
      @bulletin="receiveLog"
      @reports="receive"
      @open="notesOpen = $event"
    />
    <CaptainEditor
      v-if="draft"
      v-model="draft"
      :pending="saving"
      :refusal="refusal"
      @preview="preview = $event"
      @save="save"
      @cancel="closeEditor"
    />
    <dialog
      v-if="panel"
      ref="dialog"
      class="m-window"
      :class="{ book: cargoPanel, yard: panel === 'shipyard', tavern: panel === 'tavern' }"
      :aria-label="panel === 'inventory' ? 'Entrepôt' : panel"
      @cancel="ordering && $event.preventDefault()"
      @close="left"
    >
      <button autofocus class="close" :disabled="ordering" @click="dialog?.close()">{{ back }}</button>
      <PortMarket
        v-if="cargoPanel"
        :shared-guest="sharedGuest"
        :storage="panel === 'inventory'"
        :town="town"
        :online="online"
        :ship="tour ? undefined : ship"
        :passage="tour ? undefined : ship"
        :store="store"
        :show-on-chart="tour ? undefined : (place) => emit('chart', place)"
        @cargo="emit('cargo', $event)"
        @trading="ordering = $event"
      >
        <!-- On a phone the way back sits in the market's own header, not on a row above it. -->
        <template #back>
          <button type="button" class="close back" :aria-label="back" :disabled="ordering" @click="dialog?.close()">
            <span aria-hidden="true">‹</span>
          </button>
        </template>
      </PortMarket>
      <template v-else-if="panel === 'tavern'">
        <h2>{{ town.name }} · Tavern</h2>
        <div class="m-paper m-sheet">
          <slot v-if="!tour" name="table" />
          <div v-if="reports.length" class="food-talk" data-testid="tavern-food">
            <strong>Food shortages · marked on your chart</strong>
            <p v-for="(r, index) in reports" :key="r.port">{{ bulletin(r, index, town.id) }}</p>
            <PlacesNamed tone="paper" :ids="reports.map((r) => r.port)" />
            <small>Another ship may have reached them already.</small>
          </div>
          <PortBulletin
            v-if="log && !tour"
            :news="log"
            :storm-source="!online && ship.seaState === 'storm' && !ship.stale ? ship.source : undefined"
            :guest="sharedGuest"
          />
          <p>{{ talk.advice }}</p>
          <p v-if="plan.market" data-testid="market-keeper">
            <strong>{{ plan.market.name }} · {{ plan.market.place }}</strong
            ><br />
            “{{ phrase(conversation.visit, plan.market.greetings) }}”
          </p>
          <p v-if="talk.speciality">“{{ talk.speciality }}”</p>
          <ul v-if="online && !tour">
            <li v-for="line in rumours" :key="line">{{ line }}</li>
          </ul>
          <ul v-else-if="talk.gossip.length" class="gossip" data-testid="tavern-gossip">
            <li v-for="g in talk.gossip" :key="g.kind + g.port + g.commodity">
              {{ g.text }}
              <small>{{ portRange(g.km * 1000) }}</small>
            </li>
          </ul>
          <PlacesNamed tone="paper" :ids="online && !tour ? portsNamed(rumours) : talk.gossip.map((g) => g.port)" />
          <p>
            The market’s trade desk names the ports that pay most for each cargo. The entrepôt can keep cargo for
            collection at another port.
          </p>
          <p data-testid="tavern-sea-rumour">{{ talk.sea }}</p>
          <p v-if="plan.landmark">Look for {{ plan.landmark?.name }} above the harbour.</p>
        </div>
      </template>
      <PortShipyard
        v-else-if="panel === 'shipyard'"
        v-model:ordering="ordering"
        :port="town.id"
        :name="town.name"
        :online="online"
        :tour="tour"
        :shared-guest="sharedGuest"
        :epoch="ship.epoch"
        :store="store"
        @cargo="emit('cargo', $event)"
        @refit="emit('refit', $event)"
        @survey="emit('survey', $event)"
      />
    </dialog>
  </div>
</template>
<style scoped>
.shore {
  position: absolute;
  inset: 0;
  pointer-events: auto;
  /* The last picture of the sea stays in view until the quay is drawn over it. */
  background: none;
}
.food-notice {
  position: absolute;
  top: 7.4rem;
  left: 1rem;
  pointer-events: none;
  max-width: min(24rem, 75vw);
  padding: 0.7rem 1rem;
  border-radius: 8px;
  background: var(--m-panel);
  box-shadow: var(--m-frame);
  color: var(--m-text);
}
/* The log's slip hangs in the middle and reaches the notice in a narrower window. */
@media (max-width: 1440px) {
  .food-notice {
    top: max(7.4rem, var(--slip-end, 0px) + 8px);
  }
}
@media (min-width: 681px) and (min-height: 501px) {
  .fold {
    display: none;
  }
}
@media (max-width: 680px), (max-height: 500px) {
  .folded {
    display: none;
  }
}
.fresh::after {
  content: '';
  display: inline-block;
  width: 9px;
  height: 9px;
  margin-left: 0.4em;
  border-radius: 50%;
  background: #d8553c;
}
.food-talk {
  margin-bottom: 0.8em;
  padding: 0.6rem 0.9rem;
  border-left: 4px solid var(--m-bad);
  background: #8c27161a;
}
.learned {
  display: block;
}
.learned,
.food-talk strong {
  color: var(--m-title);
}
.gossip {
  margin: 0.4em 0 0.8em;
  padding-inline-start: 1.2em;
}
dialog.tavern {
  width: min(40rem, var(--safe-width) - 1.5rem);
}
dialog.yard {
  width: min(54rem, var(--safe-width) - 1.5rem);
}
/* The way back shares the band with the window's title. */
dialog:is(.tavern, .yard) > .close {
  position: sticky;
  z-index: 3;
  top: 9px;
  float: right;
  margin: 9px 12px 0 0;
}
dialog:is(.tavern, .yard) :deep(h2) {
  position: sticky;
  z-index: 2;
  top: 0;
  margin: 0;
  padding: 0.62em 8em 0.62em 0.8em;
  border-bottom: 1px solid #7d5c2c;
  background: var(--m-panel);
  box-shadow: 0 3px 8px #0006;
  color: var(--m-title);
  font: 600 1.5em/1.2 var(--m-serif);
}
.tavern p {
  margin: 0.6em 0;
}
dialog.book[open] {
  display: flex;
  flex-direction: column;
  width: min(75rem, 96vw);
  height: min(56rem, 94dvh);
  overflow: hidden;
}
dialog.book > .close {
  position: absolute;
  z-index: 5;
  top: 14px;
  right: 14px;
}
dialog.book :deep(.trade-desk) {
  max-width: none;
  border: 0;
  background: none;
  box-shadow: none;
}
@media (min-width: 721px) and (min-height: 521px) {
  dialog.book :deep(.trade-desk > .top) {
    padding-right: 10.5rem;
  }
}
.back {
  display: none;
}
/* A phone: the market window is the whole safe area, and its header carries the way back. */
@media (max-width: 720px), (max-height: 520px) {
  dialog.book[open] {
    gap: 0;
    width: var(--safe-width);
    height: var(--safe-height);
    max-width: var(--safe-width);
    max-height: var(--safe-height);
    margin: 0;
    padding: 0;
    border-radius: 0;
  }
  dialog.book > .close {
    display: none;
  }
  dialog.book .back {
    display: inline-grid;
    flex: none;
    place-items: center;
    align-self: center;
    width: 44px;
    height: 44px;
    padding: 0;
    font-size: 1.5em;
    line-height: 1;
  }
  dialog.book :deep(.trade-desk) {
    max-width: none;
    border: 0;
    border-radius: 0;
    box-shadow: none;
  }
}
</style>
