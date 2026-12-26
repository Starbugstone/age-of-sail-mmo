<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { availableKg } from './armament';
import {
  cargoGoods,
  costShare,
  boardLine,
  goodsById,
  limitTotal,
  lotLimits,
  mass,
  nthUnit,
  paidEach,
  profitableUnits,
  quote,
  type Board,
} from './markets';
import { HarbourBusy, newCommandId, OrderRefused, SignInNeeded } from './marketRequest';
import { usePriceOffer } from './priceOffer';
import { storeState, type Outpost } from './outposts';
import { outpostBookKey, requestOutpost, soloOutpost, type ProvisionOrder } from './outpostStores';
import { pointOfInterestLabels } from './pointsOfInterest';
import QuantityPicker from './QuantityPicker.vue';
import type { SoloStore } from './soloStore';
import { bulkSummary, fillStamp, presets, priceMoveText, signed, silver, tonnes, typedUnits } from './tradeDesk';
import { playTradeCue, primeTradeSound, tradeSoundKey } from './tradeSound';

/**
 * The boat at an outpost's landing (docs/economy.md#outpost-provisions): the people there buy a few
 * provisions and sell nothing, so this is a trade desk with one side. It keeps the market's order
 * path: a quoted total becomes the least the sale may earn, every order has a fresh command id, a
 * lost confirmation retries the same one, and a solo sale takes the solo lock.
 */
const props = defineProps<{
  outpost: Outpost;
  online: boolean;
  store: SoloStore;
  epoch: number;
  utcNow: () => number;
}>();
const emit = defineEmits<{ close: []; cargo: [number] }>();
const book = inject(outpostBookKey)!;
const sound = inject(tradeSoundKey, undefined);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const dialog = ref<HTMLDialogElement>();
const board = shallowRef<Board>();
const busy = ref(false),
  selling = ref(false),
  message = ref(''),
  failed = ref(false);

const unitsOf = (id: string, n: number) => {
  const good = goodsById.get(id)!;
  return n.toLocaleString('en') + ' ' + (n === 1 ? good.unit : good.unitPlural);
};
const rows = computed(() => {
  const b = board.value;
  return Object.keys(b?.lines ?? {}).map((id) => {
    const line = boardLine(b!, id)!;
    const good = goodsById.get(id)!;
    const stock = b!.stock[id] ?? 0,
      capacity = 2 * line.target,
      room = Math.max(0, capacity - stock),
      held = b!.hold[id] ?? 0;
    const word = room
      ? { short: 'Short', room: 'Has room', stocked: 'Nearly full' }[storeState(stock, capacity)]
      : 'Full';
    return {
      id,
      good,
      line,
      stock,
      capacity,
      room,
      held,
      word,
      wants: room ? 'wants ' + unitsOf(id, room) : 'buys no more now',
      price: room ? quote(line, stock, 'sell', 1) : null,
      aboard: held ? unitsOf(id, held) + ' aboard' : 'None aboard',
    };
  });
});
type Row = (typeof rows.value)[number];
const sellable = (r: Row) => r.held > 0 && r.room > 0;
/** Stacks aboard that this place never buys, so a captain with the wrong cargo is not left guessing. */
const unwanted = computed(() => {
  const b = board.value;
  if (!b || rows.value.some((r) => r.held)) return '';
  return cargoGoods.some((c) => (b.hold[c.id] ?? 0) > 0)
    ? 'Nothing in your hold is on this list.'
    : 'Your hold is empty. Buy provisions at a port and come back.';
});

const picked = ref('');
const selected = computed(
  () => rows.value.find((r) => r.id === picked.value) ?? rows.value.find(sellable) ?? rows.value[0],
);
const text = ref<string | number | null>(null);
const offer = usePriceOffer({ good: () => selected.value?.id, open: () => true, message });
const moved = offer.shown;
function pick(id: string) {
  if (selected.value?.id === id) return;
  picked.value = id;
  edited(null);
}
function edited(to: string | number | null) {
  text.value = to;
  offer.edited();
  offer.end();
}
const cost = computed(() => (selected.value && board.value?.cost?.hold[selected.value.id]) ?? null);
const max = computed(() => {
  const r = selected.value;
  return r && board.value ? lotLimits(board.value, r.line, r.good).sell : 0;
});
/** The last unit that still sells above the average paid. */
const best = computed(() => {
  const r = selected.value;
  if (!r || cost.value === null || !r.held) return null;
  const average = cost.value / r.held;
  return profitableUnits(max.value, (n) => ({ cost: average, gain: nthUnit(r.line, r.stock, 'sell', n) }));
});
const suggested = computed(() => Math.max(1, best.value || max.value));
const qty = computed(() => typedUnits(text.value, suggested.value));
const valid = computed(() => qty.value >= 1 && qty.value <= max.value);
const picks = computed(() =>
  presets('sell', max.value, best.value).map((p) => ({ ...p, label: p.label.replace('All ', 'Max ') })),
);
function set(n: number) {
  edited(Math.max(1, Math.min(Math.max(1, max.value), n)));
}
const bill = computed(() => {
  const r = selected.value,
    b = board.value;
  if (!r || !b || !valid.value) return null;
  const total = quote(r.line, r.stock, 'sell', qty.value);
  if (total === null) return null;
  const paid = costShare(cost.value, r.held, qty.value);
  return {
    total,
    summary: bulkSummary(qty.value, total, r.price ?? 0),
    paid,
    profit: paid === null ? null : total - paid,
    purse: b.purse + total,
  };
});

const retry = shallowRef<ProvisionOrder>();
/** The total on the button when it was pressed, to say how far the price moved. */
let quoted = 0;
const stamp = shallowRef<{ id: string; text: string; key: number } | null>(null);
/** A second press of a double click must not sell again. */
const resting = ref(false);
const timers: number[] = [];

async function visit(order?: ProvisionOrder) {
  if (props.online) return requestOutpost(props.outpost.id, order);
  const run = () => soloOutpost(props.store, props.outpost, order, props.utcNow());
  const next = navigator.locks ? await navigator.locks.request('maestrale.solo.trade', run) : run();
  return { board: next, receipt: next.receipt };
}
function show(next: Board) {
  board.value = next;
  book.record(props.outpost.id, next);
  emit('cargo', mass(next.hold));
}
async function load(order?: ProvisionOrder, automatic = false) {
  if (busy.value) return;
  busy.value = true;
  selling.value = !!order;
  if (!automatic) message.value = '';
  const before = board.value;
  retry.value = props.online ? order : undefined;
  try {
    const { board: next, receipt } = await visit(order);
    retry.value = undefined;
    failed.value = false;
    show(next);
    if (order) sold(order, before, receipt?.total);
  } catch (e) {
    if (e instanceof OrderRefused) retry.value = undefined;
    message.value = retry.value
      ? e instanceof HarbourBusy
        ? 'The harbour is busy. Wait a moment, then retry the same sale.'
        : e instanceof SignInNeeded
          ? e.message
          : 'Confirmation lost. Retry the same sale to check it.'
      : e instanceof Error
        ? e.message
        : 'Could not reach the landing. Try again.';
    failed.value = !order;
    if (order && !retry.value) await requote(order, e);
  } finally {
    busy.value = false;
    selling.value = false;
  }
}
/** A refused sale reads the stores again, so every total shows what the place pays now. */
async function requote(order: ProvisionOrder, reason: unknown) {
  try {
    show((await visit()).board);
  } catch {
    return; // The refusal stays on screen; the minute refresh reads the stores again.
  }
  if (!(reason instanceof OrderRefused) || reason.refusal.code !== 'price_changed') return;
  const line = board.value?.lines?.[order.commodity];
  const to = line && quote(line, board.value!.stock[order.commodity] ?? 0, 'sell', order.units);
  if (to && to !== quoted) offer.make({ ...order, side: 'sell' }, quoted, to);
}
function sold(order: ProvisionOrder, before: Board | undefined, total = 0) {
  const { commodity: id, units } = order;
  const paid = before ? costShare(before.cost?.hold[id] ?? null, before.hold[id] ?? 0, units) : null;
  message.value =
    'Sold ' +
    unitsOf(id, units) +
    ' of ' +
    goodsById.get(id)!.name.toLowerCase() +
    ' for ' +
    silver(total) +
    ' silver' +
    (paid === null
      ? '.'
      : ', ' + (total >= paid ? 'a profit of ' : 'a loss of ') + silver(Math.abs(total - paid)) + '.');
  stamp.value = reduced
    ? null
    : { id, text: fillStamp('sell', units, paid === null ? null : total - paid, total), key: Date.now() };
  resting.value = true;
  timers.push(
    window.setTimeout(() => (stamp.value = null), 1800),
    window.setTimeout(() => (resting.value = false), 700),
  );
  edited(null);
  // On to the next stack the place still wants; else stay and show the store that was filled.
  const now = rows.value.find((r) => r.id === id);
  picked.value = now && sellable(now) ? id : (rows.value.find(sellable)?.id ?? id);
  playTradeCue('coin', sound?.());
}
function sell(total: number, units: number) {
  const r = selected.value;
  if (!r || busy.value || retry.value || resting.value) return;
  quoted = total;
  offer.end();
  offer.ordered();
  primeTradeSound(sound?.());
  void load({
    commandId: newCommandId(),
    commodity: r.id,
    units,
    epoch: props.epoch,
    minTotal: limitTotal(total, 'sell'),
  });
}
const list = ref<HTMLElement>();
function key(e: KeyboardEvent) {
  const at = rows.value.findIndex((r) => r.id === selected.value?.id);
  const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.value.length - 1 }[e.key];
  if (to === undefined) return;
  e.preventDefault();
  const row = rows.value[Math.max(0, Math.min(rows.value.length - 1, to))]!;
  pick(row.id);
  void nextTick(() => list.value?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus());
}
let refresh = 0;
onMounted(() => {
  dialog.value?.showModal();
  void load();
  // Other captains fill the stores and the people empty them.
  refresh = window.setInterval(() => {
    if (!document.hidden && !retry.value && !moved.value) void load(undefined, true);
  }, 60000);
});
onBeforeUnmount(() => {
  window.clearInterval(refresh);
  timers.forEach((t) => window.clearTimeout(t));
});
const status = computed(
  () =>
    message.value ||
    (!board.value
      ? 'The boat is pulling in…'
      : unwanted.value || (rows.value.some(sellable) ? 'Choose what the boat takes ashore.' : 'The stores are full.')),
);
</script>
<template>
  <dialog
    ref="dialog"
    class="outpost-visit"
    :aria-label="outpost.name"
    @cancel="selling && $event.preventDefault()"
    @close="emit('close')"
    @keydown.stop
  >
    <section class="trade-desk provisions" data-testid="outpost-visit">
      <header class="top">
        <div class="port">
          <h2>{{ outpost.name }}</h2>
          <p>{{ pointOfInterestLabels[outpost.kind] }} · The ship lies off, the boat goes in</p>
        </div>
        <div v-if="board" class="money">
          <div class="stat">
            <span>Hold</span><strong>{{ tonnes(availableKg(board) - mass(board.hold)) }} t free</strong>
          </div>
        </div>
        <button type="button" class="aboard" autofocus :disabled="selling" @click="dialog?.close()">Back aboard</button>
      </header>
      <p class="terms">
        <b>{{ outpost.crew }} buys provisions.</b> Nothing is for sale here.
      </p>
      <div class="desk">
        <div class="ledger">
          <div ref="list" role="listbox" aria-label="Provisions wanted" @keydown="key">
            <div
              v-for="r in rows"
              :key="r.id"
              role="option"
              class="row"
              :aria-selected="r === selected"
              :tabindex="r === selected ? 0 : -1"
              :data-testid="'provision-' + r.id"
              @click="pick(r.id)"
            >
              <svg class="icon" viewBox="0 0 64 64" aria-hidden="true">
                <use :href="'./assets/cargo.svg#' + r.id" />
              </svg>
              <span class="name"
                ><b>{{ r.good.name }}</b
                ><small :class="{ has: r.held }">{{ r.aboard }}</small></span
              >
              <span class="price"
                ><template v-if="r.price !== null"
                  ><b>{{ silver(r.price) }}</b
                  ><small>each</small></template
                ><small v-else>–</small></span
              >
              <span class="need">
                <span
                  ><b :class="{ short: r.word === 'Short' }">{{ r.word }}</b> · {{ r.wants }}</span
                >
                <meter
                  class="gauge"
                  min="0"
                  :max="r.capacity"
                  :value="r.stock"
                  :aria-label="r.good.name + ' in store: ' + r.stock + ' of ' + r.capacity"
                ></meter>
              </span>
              <span v-if="stamp?.id === r.id" :key="stamp.key" class="stamp" aria-hidden="true">{{ stamp.text }}</span>
            </div>
          </div>
        </div>
        <aside class="ticket" aria-label="Sale">
          <div v-if="selected" class="bill">
            <div class="bill-head">
              <svg viewBox="0 0 64 64" aria-hidden="true"><use :href="'./assets/cargo.svg#' + selected.id" /></svg>
              <div>
                <h3>{{ selected.good.name }}</h3>
                <p>
                  {{ selected.aboard
                  }}<template v-if="selected.held">
                    ·
                    {{
                      cost === null ? 'cost unknown' : 'paid ' + silver(paidEach(cost, selected.held)!) + ' each'
                    }}</template
                  >
                </p>
              </div>
            </div>
            <p v-if="!selected.room" class="empty">
              {{ outpost.crew }} has all the {{ selected.good.name.toLowerCase() }} it can store. The stores go down
              every day.
            </p>
            <p v-else-if="!selected.held" class="empty">
              You carry none. {{ outpost.crew }} pays {{ silver(selected.price!) }} silver each and
              {{ selected.wants }}.
            </p>
            <template v-else>
              <div v-if="moved" class="moved" role="alert">
                <p>Selling {{ unitsOf(selected.id, moved.units) }}. {{ priceMoveText(moved.from, moved.to) }}</p>
                <div>
                  <button type="button" class="accept" :disabled="busy" @click="sell(moved.to, moved.units)">
                    Accept {{ silver(moved.to) }}
                  </button>
                  <button type="button" @click="offer.end()">Change amount</button>
                </div>
              </div>
              <QuantityPicker
                :good="selected.good"
                :text="text"
                :suggested="suggested"
                :qty="qty"
                :max="max"
                :picks="picks"
                :best="best"
                @set="set"
                @typed="edited"
                @settle="text === '' && edited(null)"
              />
              <dl v-if="bill" class="sum">
                <dt>Average each</dt>
                <dd>
                  {{ silver(bill.summary.average) }} <span class="soft">({{ bill.summary.note }})</span>
                </dd>
                <dt>You paid for these</dt>
                <dd>{{ bill.paid === null ? 'Cost unknown' : silver(bill.paid) }}</dd>
                <dt v-if="bill.profit !== null">{{ bill.profit < 0 ? 'Loss' : 'Profit' }}</dt>
                <dd v-if="bill.profit !== null" :class="bill.profit < 0 ? 'under' : 'over'">
                  {{ signed(bill.profit) }}
                </dd>
                <div class="rule"></div>
                <dt class="big">You receive</dt>
                <dd class="big" data-testid="outpost-total">{{ silver(bill.total) }}</dd>
                <dt>Purse after</dt>
                <dd>{{ silver(bill.purse) }}</dd>
              </dl>
              <div class="bill-foot">
                <p v-if="!valid" class="warn">Enter 1 to {{ max.toLocaleString('en') }}.</p>
                <button
                  type="button"
                  class="cta"
                  :aria-label="'Sell ' + selected.good.name"
                  :disabled="busy || !!retry || resting || !!moved || !bill"
                  @click="bill && sell(bill.total, qty)"
                >
                  {{
                    selling
                      ? 'Confirming…'
                      : 'Sell ' +
                        (bill ? unitsOf(selected.id, qty) + ' · ' + silver(bill.total) : selected.good.unitPlural)
                  }}
                </button>
              </div>
            </template>
          </div>
        </aside>
      </div>
      <footer class="receipt">
        <strong>Receipt</strong>
        <p role="status" data-testid="outpost-receipt">{{ status }}</p>
        <button v-if="retry" type="button" class="retry" :disabled="busy" @click="load(retry)">Retry sale</button>
        <button v-else-if="failed" type="button" class="retry" :disabled="busy" @click="load()">Try again</button>
      </footer>
    </section>
  </dialog>
</template>
<style src="./tradeDesk.css"></style>
<style>
.outpost-visit {
  box-sizing: border-box;
  width: min(58em, 96vw);
  height: min(41em, 94dvh);
  max-width: none;
  max-height: none;
  padding: 0;
  overflow: hidden;
  border: 0;
  border-radius: 10px;
  background: none;
  pointer-events: auto;
}
/* A trade desk with one side: the wanted goods, and the sale of the one chosen. */
.trade-desk.provisions .top {
  border-bottom: 0;
}
.trade-desk.provisions .aboard {
  min-height: 44px;
  padding: 0.35em 0.8em;
  border: 1px solid var(--brass-dim);
  border-radius: 6px;
  background: var(--m-raised);
  color: var(--foam);
}
.trade-desk.provisions .terms {
  margin: 0;
  padding: 0.55em 1.15em;
  border-block: 1px solid var(--m-line);
  background: var(--m-tint);
  flex-shrink: 0;
}
.trade-desk.provisions .terms b {
  color: var(--brass);
}
.trade-desk.provisions .desk {
  grid-template-columns: minmax(0, 1fr) 23em;
}
.trade-desk.provisions .row {
  grid-template-columns: 2.6em minmax(0, 1fr) auto;
  grid-template-areas: 'icon name price' 'icon need need';
  gap: 0.35em 0.85em;
  padding-block: 0.75em;
}
.trade-desk.provisions .row .icon {
  grid-area: icon;
  width: 2.6em;
  height: 2.6em;
}
.trade-desk.provisions .name {
  grid-area: name;
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 0.6em;
  height: auto;
}
.trade-desk.provisions .name small {
  flex: none;
}
.trade-desk.provisions .name small.has {
  color: var(--foam);
}
.trade-desk.provisions .price {
  grid-area: price;
  display: flex;
  align-items: baseline;
  gap: 0.35em;
}
.trade-desk.provisions .need {
  grid-area: need;
  display: grid;
  gap: 0.35em;
  color: var(--mist);
  font-size: 0.9em;
}
.trade-desk.provisions .need b {
  color: var(--foam);
}
.trade-desk.provisions .need b.short {
  color: var(--terra);
}
.trade-desk.provisions .sum .over {
  color: var(--tide-ink);
}
.trade-desk.provisions .sum .under {
  color: var(--terra-ink);
}
/* On a phone it is the game's own sheet (mobileProposal.css), at its full size. */
.compact .outpost-visit {
  width: calc(var(--safe-width) - 16px);
  height: calc(var(--safe-height) - 16px);
  max-height: none;
}
.sailing.compact .trade-desk.provisions {
  border: 0;
  border-radius: 0;
  box-shadow: none;
}
/* A phone on its side: one line of heading, and the sale's button always in view. */
@media (max-height: 520px) and (min-width: 540px) {
  .trade-desk.provisions .top {
    flex-wrap: nowrap;
    padding: 0.3em 0.8em;
  }
  .trade-desk.provisions .port p,
  .trade-desk.provisions .stat span,
  .trade-desk.provisions .slider {
    display: none;
  }
  .trade-desk.provisions .terms {
    padding: 0.25em 0.8em;
  }
  .trade-desk.provisions .row {
    padding-block: 0.4em;
  }
  .trade-desk.provisions .ticket {
    padding: 0.5em;
  }
  .trade-desk.provisions .bill {
    padding-block: 0.6em 0;
    overflow: visible;
  }
  .trade-desk.provisions .bill-foot {
    display: block;
    position: sticky;
    bottom: -0.5em;
    z-index: 2;
    margin-inline: -0.4em;
    padding: 0.4em 0.4em 0.6em;
    background: var(--m-paper-tile) #e9d9b5;
  }
  .trade-desk.provisions .bill-foot > .cta {
    position: relative;
    min-height: 44px;
    margin: 0;
    box-shadow: none;
  }
}
@container market (max-width: 36em) {
  /* One column to scroll, the sale under the list: four rows need no sheet over them. */
  .trade-desk.provisions .top {
    padding-block: 0.6em;
  }
  .trade-desk.provisions .money {
    order: 3;
  }
  .trade-desk.provisions .terms {
    padding: 0.4em 0.7em;
  }
  .trade-desk.provisions .desk {
    display: block;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .trade-desk.provisions .ledger {
    overflow: visible;
    padding-block: 0.2em;
  }
  .trade-desk.provisions .row {
    padding-block: 0.55em;
    gap: 0.2em 0.7em;
  }
  .trade-desk.provisions .ticket {
    position: static;
    max-height: none;
    overflow: visible;
    visibility: visible;
    transform: none;
  }
  .trade-desk.provisions .bill {
    overflow: visible;
    border-radius: 0;
  }
  .trade-desk.provisions .bill-head {
    border-radius: 0;
  }
}
</style>
