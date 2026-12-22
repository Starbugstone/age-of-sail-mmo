<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue';
import { msToKnots } from '@aos/contracts';
import { armamentKg, brigBattery, fittingProblem, gunCrew, gunPairs, pairs } from './armament';
import { currentDraft, passageTarget, polarFactor } from '@aos/sailing-model';
import type { HullCondition } from '@aos/net-sync';
import { newCommandId, OrderRefused, requestTrade } from './marketRequest';
import HullRepairs from './HullRepairs.vue';
import { repairLimit, repairOrder, verifyRepair, type RepairOrder } from './repairs';
import {
  fittedBrig,
  fittingNames,
  fittings,
  prices,
  readShipyard,
  refitOrder,
  soloShipyard,
  type Refit,
  type RefitOrder,
  type Shipyard,
} from './shipyard';
import type { SoloStore } from './soloStore';

const props = defineProps<{
  port: string;
  name: string;
  online: boolean;
  sharedGuest: boolean;
  tour: boolean;
  epoch: number | undefined;
  store: SoloStore;
}>();
const emit = defineEmits<{ refit: [Refit[]]; cargo: [number]; survey: [HullCondition] }>();
const ordering = defineModel<boolean>('ordering', { required: true });
const board = shallowRef<Shipyard>();
const retry = shallowRef<RefitOrder | RepairOrder>();
const busy = ref(false),
  error = ref(''),
  receipt = ref('');
const hull = computed(() => fittedBrig(board.value?.refits ?? []));
const stock = fittedBrig([]),
  equipped = fittedBrig(fittings);
const mounted = computed(() => pairs.filter((p) => board.value?.refits.includes(p.id)));
const gunKg = computed(() => armamentKg(board.value?.refits));
const loadKg = computed(() => gunKg.value + (board.value?.cargoKg ?? 0));
const nextStation = computed(() => gunPairs(board.value?.refits ?? []) + 1);
const battery = computed(() =>
  pairs
    .filter((p) => p.station === nextStation.value && p.station <= brigBattery.slotsPerSide)
    .map((p) => ({ ...p, problem: board.value ? fittingProblem(board.value.refits, board.value.cargoKg, p.id) : '' })),
);
function speed(kg: number) {
  const ship = hull.value;
  const target = passageTarget(
    {
      hull: ship,
      wind: { fromRad: Math.PI / 2, speedMs: 10 },
      seaState: 'breeze',
      loadFraction: kg / ship.cargoCapacityKg,
    },
    'full',
    polarFactor(ship, Math.PI / 2),
  );
  return msToKnots(target).toFixed(2) + ' kn';
}
const silver = (n: number) => (n / 100).toFixed(2) + ' silver';
const rowing = (ship: typeof stock) => msToKnots(ship.rowingSpeedMs).toFixed(2) + ' kn';
const acceleration = (ship: typeof stock) => ship.accelTimeSec.toFixed(2) + ' s';
const benefits = {
  sweeps: {
    effect: Math.round(100 * (equipped.rowingSpeedMs / stock.rowingSpeedMs - 1)) + '% faster under oars',
    rating: rowing,
  },
  canvas: {
    effect: Math.round(100 * (1 - equipped.accelTimeSec / stock.accelTimeSec)) + '% less time to accelerate',
    rating: acceleration,
  },
};
const inspection = computed(() =>
  props.tour ? 'Dock here to order a refit.' : props.sharedGuest ? 'Sign in to fit equipment on the shared sea.' : '',
);

async function load(order?: RefitOrder | RepairOrder) {
  if (busy.value || inspection.value) return;
  busy.value = true;
  ordering.value = !!order;
  error.value = receipt.value = '';
  try {
    let state: Shipyard;
    if (props.online) {
      const answer = await requestTrade(props.port, order);
      state = readShipyard(answer.board, true);
      if (order?.side === 'repair') verifyRepair(props.port, order, answer.receipt, state.condition);
    } else {
      if (order?.side === 'repair') throw Error('Repairs require a signed-in captain.');
      const solo = () => soloShipyard(props.store, props.port, order);
      state = navigator.locks ? await navigator.locks.request('maestrale.solo.trade', solo) : solo();
    }
    if (order?.side === 'refit' && !state.refits.includes(order.commodity)) throw Error('Refit not confirmed.');
    board.value = state;
    retry.value = undefined;
    emit('refit', state.refits);
    emit('cargo', state.cargoKg);
    if (state.condition) emit('survey', state.condition);
    if (order?.side === 'repair')
      receipt.value = 'Hull repaired · +' + order.units + ' for ' + silver(order.total) + '.';
    else if (order) receipt.value = fittingNames[order.commodity] + ' fitted for ' + silver(order.total) + '.';
  } catch (e) {
    // A lost response can follow a committed purchase. Preserve the exact command until confirmed.
    retry.value = order && props.online && !(e instanceof OrderRefused) ? order : undefined;
    error.value = retry.value
      ? 'No confirmation. Retry this order to check it without paying twice.'
      : e instanceof Error
        ? e.message
        : 'Could not reach the shipyard.';
  } finally {
    busy.value = ordering.value = false;
  }
}
function repair(points: number) {
  const ship = board.value?.condition;
  if (
    !props.online ||
    busy.value ||
    error.value ||
    !ship ||
    !board.value ||
    points < 1 ||
    points > repairLimit(ship, board.value.purse)
  )
    return;
  if (props.epoch === undefined) {
    error.value = 'Reconnect to the sea before ordering.';
    return;
  }
  void load(repairOrder(newCommandId(), props.epoch, ship, points));
}
function fit(item: Refit) {
  if (
    busy.value ||
    error.value ||
    !board.value ||
    board.value.refits.includes(item) ||
    fittingProblem(board.value.refits, board.value.cargoKg, item) ||
    board.value.purse < prices[item]
  )
    return;
  if (props.online && props.epoch === undefined) {
    error.value = 'Reconnect to the sea before ordering.';
    return;
  }
  void load(refitOrder(newCommandId(), props.epoch ?? 0, item));
}
onMounted(() => load());
</script>
<template>
  <section class="shipyard">
    <h2>Shipyard · {{ name }}</h2>
    <div class="summary">
      <svg viewBox="0 0 168 106" aria-hidden="true" fill="none" stroke="currentColor" stroke-linejoin="round">
        <path d="M14 78Q76 86 144 77l-15 17H30Z" fill="#604735" />
        <path d="M19 84Q66 90 138 83M53 80V6m50 74V18M18 78 53 6l50 12 41 59 20-9M9 96h137M37 101h75" />
        <path d="M53 28 17 71h30M108 32l43 38-42 1Z" />
        <g :fill="board?.refits.includes('canvas') ? '#ffe4ae' : '#43717b'">
          <path
            d="M38 17h30l6 19H31q10-10 7-19ZM29 41h48l4 30H23q9-15 6-30ZM90 28h26l5 15H85q7-7 5-15ZM84 48h38l5 23H78q8-11 6-23Z"
          />
        </g>
        <circle
          v-for="pair in mounted"
          :key="pair.id"
          :cx="53 + 21 * (pair.station - 1)"
          cy="85"
          r="3"
          fill="#141414"
        />
        <path
          v-if="board?.refits.includes('sweeps')"
          d="M50 85 34 100m31-15-16 15m31-15-16 15m31-15-16 15m31-15-16 15"
          stroke-width="2.5"
        />
      </svg>
      <div>
        <h3>{{ hull.name }}</h3>
        <p>
          Length {{ hull.lengthM }} m · Beam {{ hull.beamM }} m · Top speed
          {{ msToKnots(hull.maxSpeedMs).toFixed(1) }} kn
        </p>
        <p>
          Hold <template v-if="board">{{ board.cargoKg.toLocaleString('en') }} / </template
          >{{ (hull.cargoCapacityKg - gunKg).toLocaleString('en') }} kg
        </p>
        <p>
          Draft
          <template v-if="board">{{ currentDraft(hull, loadKg / hull.cargoCapacityKg).toFixed(2) }} m now · </template
          >{{ hull.draftLoadedM }} m laden
        </p>
      </div>
    </div>
    <div class="account">
      <span role="status">{{
        inspection || (busy ? (ordering ? 'Confirming order…' : 'Checking the ship’s papers…') : receipt)
      }}</span>
    </div>
    <div v-if="error" role="alert">
      {{ error }}
      <button :disabled="busy" @click="load(retry)">{{ retry ? 'Retry order' : 'Refresh shipyard' }}</button>
    </div>
    <HullRepairs
      v-if="board?.condition"
      :key="board.condition.revision + '-' + board.purse"
      :ship="board.condition"
      :purse="board.purse"
      :disabled="busy || !!error"
      @repair="repair"
    />
    <div class="offers">
      <article v-for="id in fittings" :key="id" :class="{ fitted: board?.refits.includes(id) }">
        <h3>{{ fittingNames[id] }}</h3>
        <p>{{ benefits[id].effect }}</p>
        <strong class="rating">
          <template v-if="!board?.refits.includes(id)">{{ benefits[id].rating(stock) }} → </template
          >{{ benefits[id].rating(equipped) }}
        </strong>
        <strong v-if="board?.refits.includes(id)" class="installed">✓ Fitted</strong>
        <template v-else-if="board && !inspection">
          <button :disabled="busy || !!error || board.purse < prices[id]" @click="fit(id)">
            Fit {{ fittingNames[id].toLowerCase() }} · <span>{{ silver(prices[id]) }}</span>
          </button>
          <small v-if="board.purse < prices[id]">{{ silver(prices[id] - board.purse) }} short</small>
          <small v-else>{{ silver(board.purse - prices[id]) }} left after fitting</small>
        </template>
        <span v-else>{{ silver(prices[id]) }}</span>
      </article>
    </div>
    <div class="battery">
      <h3>Gun deck</h3>
      <p v-if="board" data-testid="gun-stations">
        {{ mounted.length }} / {{ brigBattery.slotsPerSide }} pairs · {{ gunCrew(board.refits) }} /
        {{ brigBattery.gunCrew }} gunners · {{ gunKg.toLocaleString('en') }} kg fitted
      </p>
      <p v-if="mounted.length">{{ mounted.map((p) => p.gun.name).join(' · ') }}</p>
      <small
        >Each permanent fitting adds one cannon per side. Weight reduces hold space and speed.
        {{ online ? 'Fire during an engagement at sea.' : 'Firing is unavailable.' }}</small
      >
    </div>
    <div v-if="battery.length" class="offers">
      <article v-for="pair in battery" :key="pair.id">
        <h3>{{ pair.gun.name }} pair</h3>
        <p>{{ pair.crew }} gunners · {{ pair.massKg.toLocaleString('en') }} kg</p>
        <p>{{ pair.gun.rangeM }} m range · {{ pair.gun.reloadSec }} s reload</p>
        <strong v-if="!pair.problem" class="rating">{{ speed(loadKg) }} → {{ speed(loadKg + pair.massKg) }}</strong>
        <template v-if="board && !inspection">
          <button :disabled="busy || !!error || board.purse < pair.price || !!pair.problem" @click="fit(pair.id)">
            Fit {{ pair.gun.name }} pair · <span>{{ silver(pair.price) }}</span>
          </button>
          <small v-if="pair.problem">{{ pair.problem }}</small>
          <small v-else-if="board.purse < pair.price">{{ silver(pair.price - board.purse) }} short</small>
          <small v-else>{{ silver(board.purse - pair.price) }} left after fitting</small>
        </template>
        <span v-else>{{ silver(pair.price) }}</span>
      </article>
    </div>
    <p v-else class="installed">All gun stations fitted.</p>
    <small
      >Gun speeds assume current cargo and a 10 m/s beam wind under full sail. Oar and canvas ratings assume an empty
      brig.</small
    >
  </section>
</template>
<style scoped>
.shipyard {
  font-variant-numeric: tabular-nums;
}
h2,
h3 {
  color: var(--hud-gold);
  font:
    600 1.15em Georgia,
    serif;
  margin: 0;
}
h2 {
  font-size: 1.42em;
  margin: 0.1em 0 0.8em;
}
p {
  margin: 0;
}
.summary,
.account {
  display: flex;
  align-items: center;
  gap: 1em;
  clear: both;
}
svg {
  width: 26%;
  color: var(--hud-gold);
}
.account {
  border-block: 1px solid #b996617a;
  color: var(--hud-gold);
  padding: 0.55em 0;
  margin: 0.85em 0;
  gap: 0.2em 1em;
  flex-wrap: wrap;
}
.account:has(span:empty) {
  margin: 0 0 0.85em;
  padding: 0;
  border: 0;
}
[role='alert'] {
  color: #ffc5a4;
  margin-bottom: 0.6em;
}
.battery {
  display: grid;
  gap: 0.3em;
  margin: 1em 0 0.6em;
  border-top: 1px solid #b996617a;
  padding-top: 0.8em;
}
.offers {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(15em, 100%), 1fr));
  gap: 0.7em;
  margin-bottom: 0.65em;
}
article {
  display: flex;
  flex-direction: column;
  gap: 0.25em;
  background: #193845;
  border: 1px solid #58808a;
  border-radius: 0.4em;
  padding: 0.85em;
}
.rating {
  font-size: 1.15em;
}
.fitted {
  border-color: #9dc9ac;
}
.installed {
  color: #c3f0d0;
}
button {
  margin-top: auto;
  font: inherit;
  font-weight: 600;
  border-radius: 0.35em;
  border: 1px solid #f4cb86;
  background: #ffda98;
  color: #102633;
  min-height: 44px;
  cursor: pointer;
}
button:hover:enabled {
  background: #ffe9c2;
}
button span {
  white-space: nowrap;
}
button:disabled {
  cursor: default;
  background: #a7b9b8;
  border-color: #a7b9b8;
}
small {
  color: #ccdcdb;
}
@media (max-width: 34em) {
  svg {
    display: none;
  }
}
</style>
