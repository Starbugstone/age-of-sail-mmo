<script setup lang="ts">
import MarketNotes from './MarketNotes.vue';
import HarbourLine from './HarbourLine.vue';
import PortBulletin from './PortBulletin.vue';
import { localBulletin, type PortBulletin as PortNews } from './portNews';
import FleetBank from './FleetBank.vue';
import bank from '@shared/data/economy/bank.json';
import { bulletin, foodNewsKey, shoreReports, type FoodReport } from './foodNews';
import { computed, inject, ref, watchPostEffect, watch, onMounted } from 'vue';
import type { RosterEntry } from '@aos/net-sync';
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
import { commodities, profile } from './markets';
import { tavernSeaTip } from './fishing';
import { tradeClues } from './tradeIndex';
import type { SoloStore } from './soloStore';
import type { Reading } from './sailing';
import type { Town } from './chart';
import { townPlan } from './town';
import { sunlight } from './sun';
import { appearance } from './harbour';

const props = defineProps<{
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
}>();
const emit = defineEmits<{
  board: [];
  cargo: [number];
  refit: [Refit[]];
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
const counter = ref<InstanceType<typeof FleetBank>>();
const banking = ref(false);
const notes = ref<InstanceType<typeof MarketNotes>>();
const rumours = ref<string[]>([]);
const panel = ref<PortService>(),
  ordering = ref(false),
  dialog = ref<HTMLDialogElement>();
const journal = inject(foodNewsKey, null);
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
  const heard = banking.value || panel.value === 'tavern' ? news : news.filter((r) => r.source === 'harbour');
  journal?.update(heard, now, props.town.id);
}
onMounted(() => {
  if (!props.online && !props.tour) refreshLocal();
});
watch(panel, (open) => {
  if (open !== 'tavern' || props.tour) return;
  if (props.online) {
    receive(reports.value);
    void notes.value?.refresh();
  } else refreshLocal();
});
const plan = townPlan(props.town);
const market = profile(props.town);
const supply = commodities.find((c) => c.id === market.supply)!;
const demand = commodities.find((c) => c.id === market.demand)!;
const seaRumour = computed(() => tavernSeaTip(props.town.approach, props.utcNow()));
const named = (id: string) => commodities.find((c) => c.id === id)!.name;
// Tavern talk: where this town's goods sell dear and where its wants come cheap.
const gossip = props.online || props.sharedGuest ? [] : tradeClues(props.town).slice(0, 4);
const sun = () =>
  sunlight(
    props.utcNow(),
    props.town.pos,
    Math.atan2(props.town.landing.x - props.town.approach.x, props.town.landing.z - props.town.approach.z),
  );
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
      :name="town.name"
      :visitors="visitors"
      :owner="town.country"
      :muted="muted"
      :position="position"
      :blocked="!!panel || !!draft || banking"
      :reduced-motion="reduced"
      :preview="draft && preview"
      :look="draft ?? look"
      :hull-id="brig.id"
      :damage-fraction="0"
      :quality="quality"
      :environment="env"
      :harbour="{ sun, plan, utcNow, tour }"
      @mute="emit('mute')"
      @return-aboard="emit('board')"
      @move="move"
      @service="service"
      @customise="draft = { ...look }"
      @cancel-edit="closeEditor"
    >
      <template #bank
        ><button v-if="online && !sharedGuest && !tour" @click="notes?.open()">News &amp; notes</button>
        <button v-if="hasBank" type="button" aria-haspopup="dialog" @click="counter?.open()">Bank</button></template
      >
    </WalkablePort>
    <aside
      v-if="!online && (reports.length || log?.arrivals.length || log?.relief.length) && !panel && !draft"
      class="food-notice"
      aria-label="Docking news"
    >
      <span v-if="reports[0]?.source === 'harbour'" data-testid="harbour-report">{{ bulletin(reports[0]) }}</span>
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
      @open="banking = $event"
    />
    <FleetBank v-if="hasBank" ref="counter" external-button :epoch="ship.epoch" @open="banking = $event" />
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
      :class="{ book: cargoPanel, yard: panel === 'shipyard' }"
      :aria-label="panel"
      @cancel="ordering && $event.preventDefault()"
      @close="((panel = undefined), (ordering = false))"
    >
      <button autofocus class="close" :disabled="ordering" @click="dialog?.close()">Back to town</button>
      <PortMarket
        v-if="cargoPanel"
        :shared-guest="sharedGuest"
        :storage="panel === 'inventory'"
        :town="town"
        :online="online"
        :ship="tour ? undefined : ship"
        :store="store"
        @cargo="emit('cargo', $event)"
        @trading="ordering = $event"
      >
        <!-- On a phone the way back sits in the market's own header, not on a row above it. -->
        <template #back>
          <button
            type="button"
            class="close back"
            aria-label="Back to town"
            :disabled="ordering"
            @click="dialog?.close()"
          >
            <span aria-hidden="true">‹</span>
          </button>
        </template>
      </PortMarket>
      <template v-else-if="panel === 'tavern'">
        <h2>{{ town.name }} · Tavern</h2>
        <div v-if="reports.length" class="food-talk" data-testid="tavern-food">
          <strong>Food shortages · marked on your chart</strong>
          <p v-for="(r, index) in reports" :key="r.port">{{ bulletin(r, index) }}</p>
          <small>Another ship may have reached them already.</small>
        </div>
        <PortBulletin
          v-if="log && !tour"
          :news="log"
          :storm-source="!online && ship.seaState === 'storm' && !ship.stale ? ship.source : undefined"
          :guest="sharedGuest"
        />
        <p>
          “You’ll find {{ supply.name.toLowerCase() }} on the outward ships. Ask what the merchants are paying for
          {{ demand.name.toLowerCase() }} before you unload.”
        </p>
        <p v-if="market.makes.length">
          The {{ market.makes.map((id) => named(id).toLowerCase()).join(' and ') }} made here sells for far more where
          it is wanted.
        </p>
        <ul v-if="online && !tour">
          <li v-for="line in rumours" :key="line">{{ line }}</li>
        </ul>
        <ul v-else-if="gossip.length" class="gossip" data-testid="tavern-gossip">
          <li v-for="g in gossip" :key="g.kind + g.port + g.commodity">
            {{
              g.kind === 'sell'
                ? '“' + g.name + ' pays well for ' + named(g.commodity).toLowerCase() + '.”'
                : '“' + named(g.commodity) + ' comes cheap from ' + g.name + '.”'
            }}
            <small>{{ g.km.toLocaleString('en') }} km</small>
          </li>
        </ul>
        <p>
          The market’s trade desk names the ports that pay most for each cargo. The entrepôt can keep cargo for
          collection at another port.
        </p>
        <p data-testid="tavern-sea-rumour">{{ seaRumour }}</p>
        <p v-if="plan.landmark">Look for {{ plan.landmark?.name }} above the harbour.</p>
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
      />
    </dialog>
  </div>
</template>
<style scoped>
.food-notice,
.food-talk {
  color: #ffedc7;
  background: #102633f2;
  padding: 0.65rem 0.85rem;
  border-left: 3px solid #e6b968;
}
.food-notice {
  position: absolute;
  top: 5rem;
  left: 1rem;
  pointer-events: none;
  max-width: min(24rem, 75vw);
}
.food-talk strong {
  color: #ffda98;
}

.shore {
  position: absolute;
  inset: 0;
  pointer-events: auto;
  background: #102633;
  --hud-gold: #ffda98;
  --hud-ink: #fff4d6;
  --hud-border: #b99661;
}
dialog {
  background: #102633;
  color: #fff4d6;
  border: 1px solid #b99661;
  border-radius: 0.5em;
  max-width: min(28em, 90vw);
  box-sizing: border-box;
  line-height: 1.55;
}
.gossip {
  margin: 0.4em 0 0.8em;
  padding-inline-start: 1.2em;
}
.gossip small {
  opacity: 0.8;
}
dialog::backdrop {
  background: #03111ab8;
}
dialog.yard {
  width: min(45em, 95vw);
  max-width: 95vw;
  max-height: 94dvh;
  padding: clamp(0.75em, 3vw, 1.4em);
}
.yard .close {
  float: right;
}
dialog.book[open] {
  display: flex;
  flex-direction: column;
  gap: 0.45em;
  width: min(71em, 96vw);
  height: min(53em, 94dvh);
  max-width: 96vw;
  padding: 0.55em;
}
h2 {
  font: 600 1.4em Georgia;
  color: #ffda98;
}
.shore :deep(.outfit button),
.close {
  background: #244958;
  color: #fff4d6;
  border: 1px solid #b99661;
  border-radius: 0.35em;
  padding: 0.35em 0.55em;
  cursor: pointer;
  min-height: 36px;
}
.close {
  align-self: flex-end;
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
    border: 0;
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
