<script setup lang="ts">
import { aged } from './marketBook';
import { portRange } from './portSearch';
import { computed, inject, nextTick, ref, watch } from 'vue';
import PinIcon from './PinIcon.vue';
import { defaultGlyph, pinBookKey } from './chartPins';
import {
  chipParts,
  roleKind,
  signed,
  silver,
  type BuyRow,
  type HeldRow,
  type LeadSort,
  type LedgerPick,
} from './tradeDesk';
import type { LeadStatus } from './tradeLeads';

/**
 * The left page of the trade desk: what you carry and what to buy here, each with the buyer that
 * pays most for it. ↑/↓ move the selection between rows; a tap, Enter or Space activates a row
 * (the market selects it and, in one pane, opens the order sheet).
 */
const props = defineProps<{
  /** How old the shown prices are; empty at the quay, where they are live. */
  observation: string;
  /** The port's name when the captain knows nothing of its market. */
  unknown?: string;
  held: HeldRow[];
  buy: BuyRow[];
  selected: LedgerPick | null;
  sort: LeadSort;
  status: LeadStatus;
  stamp: (LedgerPick & { text: string; key: number }) | null;
  reduced: boolean;
  /** The order sheet is open over the ledger: nothing here takes focus or taps. */
  locked?: boolean;
}>();
const emit = defineEmits<{
  select: [pick: LedgerPick];
  activate: [pick: LedgerPick, via: 'pointer' | 'key'];
  sort: [LeadSort];
}>();
const root = ref<HTMLElement>();
const isSelected = (id: string, group: LedgerPick['group']) =>
  props.selected?.id === id && props.selected.group === group;
const first = () => props.held[0] ?? props.buy[0];
/** Roving focus: the selected row, or the first row, is the one Tab reaches. */
const tab = (id: string, group: LedgerPick['group']) =>
  (props.selected ? isSelected(id, group) : first()?.id === id && (props.held.length ? 'held' : 'buy') === group)
    ? 0
    : -1;
const stamped = (id: string, group: LedgerPick['group']) =>
  props.stamp?.id === id && props.stamp.group === group ? props.stamp : null;
function key(e: KeyboardEvent) {
  const rows = [...(root.value?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
  const at = rows.indexOf(e.currentTarget as HTMLElement);
  const to =
    e.key === 'ArrowDown'
      ? at + 1
      : e.key === 'ArrowUp'
        ? at - 1
        : e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? rows.length - 1
            : null;
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    const at = e.currentTarget as HTMLElement;
    emit('activate', { id: at.dataset.good!, group: at.dataset.group as LedgerPick['group'] }, 'key');
    return;
  }
  if (to === null) return;
  e.preventDefault();
  const row = rows[Math.max(0, Math.min(rows.length - 1, to))];
  if (!row) return;
  emit('select', { id: row.dataset.good!, group: row.dataset.group as LedgerPick['group'] });
  row.focus();
}
watch(
  () => props.selected,
  (pick) => {
    if (!pick) return;
    void nextTick(() =>
      root.value
        ?.querySelector<HTMLElement>(`[data-good="${pick.id}"][data-group="${pick.group}"]`)
        ?.scrollIntoView({ block: 'nearest' }),
    );
  },
);
/** Focus returns to the selected row when the order sheet closes. */
function focusSelected() {
  root.value?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')?.focus({ preventScroll: true });
}
defineExpose({ focusSelected });
const icon = (id: string) => './assets/cargo.svg#' + id;
// A lead town the captain has pinned for that good carries a small tack (docs/chart-pins.md).
const book = inject(pinBookKey, null);
const pins = computed(() => new Set(book?.pins.value.map((p) => p.port + ' ' + p.good)));
const pinned = (port: string | undefined, good: string) => !!port && pins.value.has(port + ' ' + good);
</script>
<template>
  <div ref="root" class="ledger" :inert="locked">
    <template v-if="held.length">
      <div class="ledger-head">
        <h3 id="ledger-cargo">Your cargo</h3>
        <small>sell here or carry on</small>
      </div>
      <div role="listbox" aria-labelledby="ledger-cargo">
        <div
          v-for="r in held"
          :key="'held-' + r.id"
          role="option"
          class="row"
          :class="{ filled: reduced && stamped(r.id, 'held') }"
          :aria-selected="isSelected(r.id, 'held')"
          :tabindex="tab(r.id, 'held')"
          :data-good="r.id"
          data-group="held"
          :data-testid="'cargo-' + r.id"
          @click="emit('activate', { id: r.id, group: 'held' }, 'pointer')"
          @keydown="key"
        >
          <svg class="icon" viewBox="0 0 64 64" aria-hidden="true"><use :href="icon(r.id)" /></svg>
          <span class="name"
            ><b>{{ r.name }}</b
            ><small
              >{{ r.amount }} · <span data-testid="paid-hold">{{ r.paid }}</span></small
            ></span
          >
          <span class="price">
            <template v-if="r.sell !== null"
              ><b>{{ silver(r.sell) }}</b
              ><small>{{ observation || 'sell here' }}</small></template
            >
            <small v-else>not traded here</small>
          </span>
          <span class="lead">
            <b v-if="!r.here" class="muted">No buyer in this port</b>
            <b v-else-if="r.here.profit !== null" :class="r.here.profit >= 0 ? 'gain' : 'loss'"
              >{{ signed(r.here.profit) }} here</b
            >
            <b v-else>{{ silver(r.here.proceeds) }} here</b>
            <span v-if="r.best"
              >{{ r.better ? 'better: ' : 'or '
              }}<span v-if="pinned(r.best.port, r.id)" class="pinned" data-testid="lead-pinned"
                ><PinIcon :icon="defaultGlyph" /></span
              >{{ r.bestName }}<span v-if="pinned(r.best.port, r.id)" class="sr"> (pinned on your chart)</span>
              {{ r.best.profit !== null ? signed(r.best.profit) : 'pays ' + silver(r.best.proceeds)
              }}<template v-if="r.bestTime"> · {{ r.bestTime }}</template
              ><span :class="{ far: r.bestTime }"> · {{ portRange(r.best.km * 1000) }}</span
              >{{ aged(r.best) }}</span
            >
            <span v-else-if="status === 'loading'">Reading the survey…</span>
          </span>
          <span v-if="!reduced && stamped(r.id, 'held')" :key="stamp!.key" class="stamp" aria-hidden="true">{{
            stamp!.text
          }}</span>
        </div>
      </div>
    </template>
    <div class="ledger-head">
      <h3 id="ledger-buy">Buy here</h3>
      <small>where each sells best, with your purse</small>
      <span class="sort" role="group" aria-label="Rank goods by">
        <button type="button" :aria-pressed="sort === 'trip'" @click="emit('sort', 'trip')">Best trip</button>
        <button type="button" :aria-pressed="sort === 'hop'" @click="emit('sort', 'hop')">Short hops</button>
      </span>
    </div>
    <p v-if="status === 'unavailable'" class="ledger-note" role="note">
      Trade leads are unavailable just now. Prices and trading still work.
    </p>
    <div role="listbox" aria-labelledby="ledger-buy">
      <div
        v-for="r in buy"
        :key="'buy-' + r.id"
        role="option"
        class="row"
        :class="{ filled: reduced && stamped(r.id, 'buy') }"
        :aria-selected="isSelected(r.id, 'buy')"
        :tabindex="tab(r.id, 'buy')"
        :data-good="r.id"
        data-group="buy"
        :data-testid="'market-' + r.id"
        @click="emit('activate', { id: r.id, group: 'buy' }, 'pointer')"
        @keydown="key"
      >
        <svg class="icon" viewBox="0 0 64 64" aria-hidden="true"><use :href="icon(r.id)" /></svg>
        <span class="name">
          <b
            >{{ r.name }} <span v-if="r.role" class="tag" :class="roleKind(r.role)">{{ r.role }}</span></b
          >
          <small
            ><span v-if="r.event" class="event" data-testid="market-event">{{ r.event }}</span> {{ r.stock }}</small
          >
        </span>
        <span class="price">
          <b>{{ silver(r.buy) }}</b><small v-if="observation">{{ observation }}</small>
          <small v-if="r.versus" class="versus" :class="r.versus.band" data-testid="versus-average"
            >{{ chipParts(r.versus.chip)[0] }}<span class="word">{{ chipParts(r.versus.chip)[1] }}</span
            ><span class="sr"> against the average price you know, {{ silver(r.versus.average) }}</span></small
          >
        </span>
        <span class="lead">
          <template v-if="r.lead">
            <b :class="(r.lead.profit ?? 0) >= 0 ? 'gain' : 'loss'">{{ signed(r.lead.profit ?? r.lead.proceeds) }}</b>
            <span
              >{{ r.lead.units.toLocaleString('en') }} →
              <span v-if="pinned(r.lead.port, r.id)" class="pinned" data-testid="lead-pinned"
                ><PinIcon :icon="defaultGlyph" /></span
              >{{ r.leadName }}<span v-if="pinned(r.lead.port, r.id)" class="sr"> (pinned on your chart)</span
              ><template v-if="r.leadTime"> · {{ r.leadTime }}</template
              ><span :class="{ far: r.leadTime }"> · {{ portRange(r.lead.km * 1000) }}</span
              >{{ aged(r.lead) }}</span
            >
          </template>
          <span v-else-if="status === 'loading'" class="none">Reading the survey…</span>
          <span v-else-if="status === 'unavailable'" class="none">No leads</span>
          <span v-else class="none">{{ r.note }}</span>
        </span>
        <span v-if="!reduced && stamped(r.id, 'buy')" :key="stamp!.key" class="stamp" aria-hidden="true">{{
          stamp!.text
        }}</span>
      </div>
    </div>
    <p v-if="!buy.length" class="ledger-note">
      <template v-if="unknown"
        >You have no prices for {{ unknown }} yet. Dock there, or hail a merchant that has just left it.</template
      ><template v-else>Nothing is traded at this quay.</template>
    </p>
  </div>
</template>
