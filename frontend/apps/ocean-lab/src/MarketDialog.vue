<script setup lang="ts">
import { computed, reactive, ref, watchPostEffect } from 'vue';
import { formatMoney, quoteTrade, type TradeLabSnapshot, type TradeSide } from '@aos/trade-lab';
import type { LabHandle } from './lab';
import { comparePortPrices, holdMassLabel, maxTradeQuantities } from './tradePresentation';
import { CONFIRMING, useCommand } from './command';

const props = defineProps<{ snapshot: TradeLabSnapshot | null; lab: () => LabHandle | null }>();
const open = defineModel<boolean>({ required: true });
const dialog = ref<HTMLDialogElement | null>(null);
const receipt = ref('');
const { pending, run } = useCommand();
const quantities = reactive<Partial<Record<string, number | string>>>({});
const quantity = (id: string): number | string => quantities[id] ?? 1;
const t = computed(() => props.snapshot);
function money(minor: number): string {
  const currency = props.lab()?.tradeData.currency;
  return currency ? formatMoney(minor, currency) : String(minor);
}

const sides: readonly TradeSide[] = ['buy', 'sell'];
const sideLabel = { buy: 'Buy', sell: 'Sell' } as const;

const rows = computed(() => {
  const snapshot = t.value;
  if (!open.value || !snapshot?.docked) return [];
  const book = props.lab()?.tradeData;
  if (!book) return [];
  const { settlementId } = snapshot.docked;
  const { usedKg, capacityKg } = snapshot.hold;

  return snapshot.market.map((row) => {
    const qty = quantity(row.commodityId);
    const max = maxTradeQuantities(row, snapshot.wallet.minor);
    const comparison = comparePortPrices(book, settlementId, row);
    const orders = sides.map((side) => {
      const quote =
        typeof qty === 'number' &&
        quoteTrade(book, settlementId, { side, commodityId: row.commodityId, quantity: qty });
      const total = quote && quote.ok ? money(quote.totalMinor) : '—';
      const enabled = typeof qty === 'number' && !!quote && quote.ok && qty <= max[side];
      const after = enabled ? holdMassLabel(usedKg + (side === 'buy' ? 1 : -1) * qty * row.unitMassKg, capacityKg) : '';
      return { side, label: sideLabel[side], total, enabled, after };
    });
    const limit = Math.max(max.buy, max.sell);
    const margin = comparison.margin;
    return {
      ...row,
      qty,
      max,
      comparison,
      orders,
      limit,
      marginText: margin
        ? `${margin.minor > 0 ? '+' : margin.minor < 0 ? '−' : ''}${money(Math.abs(margin.minor))}`
        : '',
    };
  });
});

watchPostEffect(() => {
  const el = dialog.value;
  const active = open.value && !!t.value?.docked;
  if (active && el && !el.open) {
    receipt.value = '';
    el.showModal();
  }
  if (!active && el?.open) el.close();
});

function close(): void {
  open.value = false;
}

function readQuantity(id: string, event: Event): void {
  const input = event.target;
  if (input instanceof HTMLInputElement) quantities[id] = Number.isNaN(input.valueAsNumber) ? '' : input.valueAsNumber;
}

function stepQuantity(id: string, delta: number, limit: number): void {
  const current = quantity(id);
  const step = typeof current === 'number' ? Math.trunc(current) + delta : 1;
  quantities[id] = Math.min(limit, Math.max(1, step));
}

function trade(side: TradeSide, id: string): void {
  const qty = quantity(id);
  if (typeof qty !== 'number') return;
  run(
    () => props.lab()?.trade({ side, commodityId: id, quantity: qty }),
    (result) => {
      receipt.value = result.ok ? result.message : result.reason;
    },
  );
}
</script>

<template>
  <dialog
    ref="dialog"
    class="market"
    data-testid="market"
    aria-labelledby="market-title"
    @cancel="open = false"
    @close="close"
  >
    <template v-if="t?.docked">
      <header class="market-head">
        <h2 id="market-title">Market at {{ t.docked.name }}</h2>
        <button type="button" autofocus @click="open = false">Close <kbd>Esc</kbd></button>
        <div class="summary">
          <span
            >Purse <strong>{{ t.wallet.text }}</strong></span
          >
          <span
            >Hold <strong>{{ holdMassLabel(t.hold.usedKg, t.hold.capacityKg) }}</strong></span
          >
          <span class="subtle">Fixed prices per unit</span>
        </div>
      </header>

      <div class="goods">
        <article
          v-for="row in rows"
          :key="row.commodityId"
          class="good"
          :data-testid="`market-${row.commodityId}`"
          :aria-labelledby="`market-name-${row.commodityId}`"
        >
          <div class="commodity">
            <h3 :id="`market-name-${row.commodityId}`">{{ row.name }}</h3>
            <span class="subtle">{{ row.unit }} · {{ row.unitMassKg }} kg</span>
            <span class="in-hold">{{ row.held }} in hold</span>
          </div>
          <div class="prices">
            <strong class="price-rating">{{ row.comparison.label }}</strong>
            <span>Buy {{ money(row.buyMinor) }} · Sell {{ money(row.sellMinor) }}</span>
            <span v-if="row.comparison.margin" class="subtle">
              {{ row.comparison.margin.port }} resale · {{ row.marginText }}
            </span>
          </div>
          <div class="order-size">
            <div class="stepper">
              <button
                type="button"
                :aria-label="`Decrease quantity of ${row.name.toLowerCase()}`"
                :disabled="!row.limit || row.qty === 1"
                @click="stepQuantity(row.commodityId, -1, row.limit)"
              >
                −
              </button>
              <input
                :value="row.qty"
                type="number"
                min="1"
                :max="row.limit || 1"
                step="1"
                inputmode="numeric"
                :aria-label="`Quantity of ${row.name.toLowerCase()} in ${row.unitPlural}`"
                @input="readQuantity(row.commodityId, $event)"
                @keydown.up.prevent="row.limit && stepQuantity(row.commodityId, 1, row.limit)"
                @keydown.down.prevent="row.limit && stepQuantity(row.commodityId, -1, row.limit)"
              />
              <button
                type="button"
                :aria-label="`Increase quantity of ${row.name.toLowerCase()}`"
                :disabled="!row.limit || (typeof row.qty === 'number' && row.qty >= row.limit)"
                @click="stepQuantity(row.commodityId, 1, row.limit)"
              >
                +
              </button>
            </div>
            <div class="max-actions">
              <button
                v-for="side in sides"
                :key="side"
                type="button"
                :disabled="row.max[side] === 0"
                @click="quantities[row.commodityId] = row.max[side]"
              >
                Max {{ side }}
              </button>
            </div>
          </div>

          <div class="orders">
            <div v-for="order in row.orders" :key="order.side" class="order">
              <button
                type="button"
                :disabled="!order.enabled || pending"
                :aria-label="`${order.label} ${row.qty} ${row.name.toLowerCase()} for ${order.total}`"
                :aria-describedby="`market-after-${order.side}-${row.commodityId}`"
                @click="trade(order.side, row.commodityId)"
              >
                <span>{{ order.label }}</span>
                <strong>{{ order.total }}</strong>
              </button>
              <span :id="`market-after-${order.side}-${row.commodityId}`" class="subtle">
                {{ order.after ? `Hold after ${order.after}` : `Limit ${row.max[order.side]}` }}
              </span>
            </div>
          </div>
        </article>
      </div>

      <footer class="receipt">
        <strong>Receipt</strong>
        <p role="status" data-testid="market-receipt">{{ pending ? CONFIRMING : receipt }}</p>
      </footer>
    </template>
  </dialog>
</template>

<style scoped>
.market {
  pointer-events: auto;
  box-sizing: border-box;
  width: min(var(--safe-width) - 1em, 66em);
  max-width: none;
  max-height: calc(var(--safe-height) - 1em);
  overflow: auto;
  padding: 0;
  color: #f7ebd8;
  background: #1c2831;
  border: 1px solid #b99661;
  border-radius: 0.5em;
  box-shadow: 0 0.7em 2em #070e15b3;
  font:
    calc(14px * var(--lab-ui-scale, 1)) / 1.35 system-ui,
    sans-serif;
  font-variant-numeric: tabular-nums;
}
.market[open] {
  display: flex;
  flex-direction: column;
}
.market::backdrop {
  background: #050e16b8;
}
.market-head,
.receipt {
  flex-shrink: 0;
}
.market-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.55em 1em;
  padding: 0.75em 0.9em 0.6em;
  border-bottom: 1px solid #b99661;
}
h2,
h3 {
  margin: 0;
  color: #ffda98;
  font:
    600 1.42em/1.1 Georgia,
    serif;
}
h3 {
  font-size: 1.14em;
}
.summary {
  display: flex;
  flex: 1 0 100%;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.2em 1em;
}
.summary .subtle {
  margin-inline-start: auto;
}
.market button {
  min-height: 34px;
}
.market button:disabled {
  color: #b6c1c6;
  background: #17242c;
  border-color: #8398a4;
}
.goods {
  display: grid;
  gap: 1px;
  /* Allow the dialog to scroll if the heading and receipt would squeeze out the controls. */
  min-height: 6em;
  overflow-y: auto;
  background: #b9966166;
}
.good {
  display: grid;
  grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.5fr) minmax(calc(68px + 4em), 1.05fr) minmax(0, 2fr);
  align-items: start;
  gap: 0.65em;
  padding: 0.55em 0.9em;
  background: #1c2831;
  overflow-wrap: anywhere;
}
.good:nth-child(even) {
  background: #222f38;
}
.commodity,
.prices,
.order {
  display: grid;
  gap: 0.13em;
}
.in-hold,
.price-rating {
  color: #ffda98;
}
.prices {
  font-size: 0.92em;
}
.subtle {
  color: #ccd1d0;
  font-size: 0.88em;
}
.stepper,
.max-actions,
.orders {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.3em;
}
.stepper {
  grid-template-columns: auto minmax(0, 1fr) auto;
}
.stepper button {
  min-width: 34px;
  padding-inline: 0.25em;
}
.stepper input {
  appearance: textfield;
  box-sizing: border-box;
  min-width: 0;
  width: 100%;
  padding: 0.1em;
  color: #fff3d7;
  background: #10181e;
  border: 1px solid #b99661;
  border-radius: 0.3em;
  font: inherit;
  text-align: center;
}
.stepper input::-webkit-inner-spin-button,
.stepper input::-webkit-outer-spin-button {
  appearance: none;
}
.stepper input:focus-visible {
  outline: 2px solid #ffdf97;
  outline-offset: -2px;
}
.max-actions {
  margin-top: 0.25em;
}
.max-actions button {
  min-height: 28px;
  padding-inline: 0.15em;
  font-size: 0.86em;
}
.order button {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  column-gap: 0.4em;
  text-align: start;
}
.order strong {
  font-size: 0.95em;
}
.receipt {
  display: flex;
  align-items: baseline;
  gap: 0.7em;
  min-height: 1.45em;
  padding: 0.6em 0.9em;
  border-top: 1px solid #b99661;
  color: #ffda98;
}
.receipt p {
  margin: 0;
}
@media (max-width: 730px) {
  .good {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.45fr);
    gap: 0.55em;
    padding-block: 0.7em;
  }
  .summary .subtle {
    flex-basis: 100%;
    margin-inline-start: 0;
  }
  .order-size,
  .orders {
    grid-column: 1 / -1;
  }
  .order-size {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 88px + 4em), 1fr));
    gap: 0.55em;
  }
  .max-actions {
    margin-top: 0;
  }
  .order button,
  .market-head button,
  .stepper button,
  .max-actions button {
    min-height: 44px;
  }
  .stepper button {
    min-width: 44px;
  }
}
@media (orientation: landscape) and (max-height: 500px) {
  .market {
    container: market / size;
    width: min(var(--safe-width) - 8px, 66em);
    height: calc(var(--safe-height) - 8px);
    max-height: none;
    line-height: 1.2;
  }
  .market-head {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0 0.5em;
    padding: 4px 0.5em;
  }
  h2 {
    font-size: 1.1em;
  }
  .market-head button {
    grid-area: 1 / 2 / 3;
  }
  .summary {
    gap: 0.1em 0.5em;
    font-size: 0.9em;
  }
  .summary .subtle {
    flex-basis: auto;
  }
  .goods {
    min-height: 0;
  }
  .good {
    gap: 0.3em 0.5em;
    padding: 0.3em 0.5em;
  }
  .market button {
    min-height: 44px;
  }
  .stepper button {
    min-width: 44px;
  }
  .receipt {
    /* Reserve two lines so a sale doesn't push the next order out of reach. */
    min-height: 2lh;
    align-items: center;
    padding: 0.2em 0.5em;
    font-size: 0.9em;
  }
}
@container market (min-width: 540px) {
  .good {
    grid-template-columns: minmax(0, 1fr) minmax(calc(176px + 8.3em), 1.48fr);
  }
  .commodity {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.1em 0.4em;
  }
  .in-hold {
    flex-basis: 100%;
  }
  .prices {
    grid-row: 2;
    font-size: 0.9em;
  }
  .order-size,
  .orders {
    grid-column: 2;
  }
  .order-size {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.3em;
  }
  .max-actions {
    margin-top: 0;
  }
  .order button {
    padding-inline: 0.25em;
    font-size: 0.95em;
  }
}
/* When even the compact header and receipt can't fit, scroll the whole dialog once. */
@container market (height < 210px) or (width < 420px) {
  .goods {
    flex: none;
    overflow: visible;
  }
}
</style>
