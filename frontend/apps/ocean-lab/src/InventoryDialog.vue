<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { inventoryStacks, storeSpace, type TradeLabSnapshot } from '@aos/trade-lab';
import type { LabHandle } from './lab';
import { holdMassLabel } from './tradePresentation';
import { CONFIRMING, useCommand } from './command';

const props = defineProps<{ atStore?: boolean; snapshot: TradeLabSnapshot; lab: () => LabHandle | null }>();
const open = defineModel<boolean>({ required: true });
const dialog = ref<HTMLDialogElement | null>(null);
const data = props.lab()!.tradeData;
const message = ref('');
const { pending, run } = useCommand();
const selected = ref('');
const quantity = ref<number | string>(1);
const hold = computed(() => Object.fromEntries(props.snapshot.hold.items.map((i) => [i.commodityId, i.units])));
const sides = computed(() => {
  const { entrepot, docked, hold: load } = props.snapshot;
  const ship = inventoryStacks(data, hold.value);
  const store = inventoryStacks(data, entrepot);
  return [
    {
      id: 'hold',
      title: 'Ship’s hold',
      detail: holdMassLabel(load.usedKg, load.capacityKg),
      stacks: ship,
      slots: Math.max(18, Math.ceil(ship.length / 6) * 6),
    },
    ...(props.atStore && docked
      ? [
          {
            id: 'entrepot',
            title: 'Entrepôt',
            detail: store.length + ' of ' + data.entrepotSlots + ' slots',
            stacks: store,
            slots: data.entrepotSlots,
          },
        ]
      : []),
  ].map((side) => ({
    ...side,
    stacks: side.stacks.map((stack) => ({
      ...stack,
      key: [side.id, stack.item.id, stack.index].join('/'),
      deposit: side.id === 'hold',
    })),
  }));
});
const stack = computed(() => sides.value.flatMap((side) => side.stacks).find((s) => s.key === selected.value));
const limit = computed(() => {
  const s = stack.value;
  if (!s || !props.atStore || !props.snapshot.docked) return 0;
  const { usedKg, capacityKg } = props.snapshot.hold;
  const room = s.deposit
    ? storeSpace(data, props.snapshot.entrepot, s.item)
    : Math.floor((capacityKg - usedKg) / s.item.unitMassKg);
  return Math.min(s.count, room);
});
const valid = computed(
  () =>
    typeof quantity.value === 'number' &&
    Number.isSafeInteger(quantity.value) &&
    quantity.value > 0 &&
    quantity.value <= limit.value,
);
function select(key: string) {
  selected.value = key;
  quantity.value = limit.value;
  message.value = '';
}
function transfer() {
  const s = stack.value;
  if (!valid.value || !s || typeof quantity.value !== 'number') return;
  const request = {
    direction: s.deposit ? 'deposit' : 'withdraw',
    commodityId: s.item.id,
    quantity: quantity.value,
  } as const;
  run(
    () => props.lab()?.transfer(request),
    (result) => {
      message.value = result.ok ? result.message : result.reason;
      if (result.ok) {
        selected.value = '';
        dialog.value?.querySelector<HTMLButtonElement>('button[autofocus]')?.focus();
      }
    },
  );
}
onMounted(() => dialog.value?.showModal());
watch(
  () => props.snapshot.patrol.battle,
  (battle) => {
    if (battle) dialog.value?.close();
  },
);
</script>

<template>
  <dialog ref="dialog" class="inventory" aria-labelledby="inventory-title" @close="open = false">
    <header>
      <div>
        <h2 id="inventory-title">Inventory</h2>
        <span>{{
          atStore && snapshot.docked
            ? snapshot.docked.name + ' · Personal storage at every port'
            : 'Ship’s hold · Visit the entrepôt ashore to transfer cargo'
        }}</span>
      </div>
      <button type="button" autofocus @click="dialog?.close()">Close <kbd>Esc</kbd></button>
    </header>
    <div class="inventories">
      <section v-for="side in sides" :key="side.id" :aria-label="side.title">
        <h3>
          {{ side.title }} <small>{{ side.detail }}</small>
        </h3>
        <div class="slots">
          <button
            v-for="s in side.stacks"
            :key="s.key"
            class="slot"
            type="button"
            :aria-label="`${s.item.name}, ${s.count} of ${s.item.stackLimit}, stack ${s.index + 1}`"
            :title="`${s.item.name} · ${s.count} / ${s.item.stackLimit}`"
            :aria-pressed="s.key === selected"
            @click="select(s.key)"
          >
            <svg aria-hidden="true" viewBox="0 0 64 64"><use :href="'./assets/cargo.svg#' + s.item.id" /></svg>
            <b>{{ s.count }}</b>
          </button>
          <span v-for="n in side.slots - side.stacks.length" :key="n" aria-hidden="true" class="slot empty"></span>
        </div>
        <p v-if="!side.stacks.length">{{ side.id === 'hold' ? 'Your hold is empty.' : 'No items in storage.' }}</p>
      </section>
    </div>
    <footer>
      <template v-if="stack">
        <div>
          <strong>{{ stack.item.name }}</strong> · {{ stack.count }} / {{ stack.item.stackLimit }} per stack
          <div>
            {{ stack.item.unitMassKg }} kg per {{ stack.item.unit }} · {{ stack.count * stack.item.unitMassKg }} kg in
            stack
          </div>
        </div>
        <form v-if="atStore && snapshot.docked && limit" @submit.prevent="transfer">
          <input
            v-model.number="quantity"
            type="number"
            step="1"
            min="1"
            :max="limit"
            inputmode="numeric"
            aria-label="Transfer quantity"
          />
          <button type="button" @click="quantity = limit">Max {{ limit }}</button>
          <button type="submit" class="move" :disabled="!valid || pending">
            {{ stack.deposit ? 'Deposit' : 'Withdraw' }}
          </button>
        </form>
        <span v-else-if="atStore && snapshot.docked">No room in the {{ stack.deposit ? 'entrepôt' : 'hold' }}.</span>
      </template>
      <span v-else-if="!message">{{
        sides.some((side) => side.stacks.length)
          ? 'Select a stack to inspect it.'
          : 'Buy goods at a market or haul a catch to fill your hold.'
      }}</span>
      <span role="status">{{ pending ? CONFIRMING : message }}</span>
      <span v-if="!snapshot.persisted">Local save unavailable. Changes may be lost.</span>
    </footer>
  </dialog>
</template>

<style scoped>
.inventory {
  pointer-events: auto;
  box-sizing: border-box;
  width: min(63em, var(--safe-width) - 1em);
  max-width: none;
  max-height: calc(var(--safe-height) - 1em);
  padding: 0;
  overflow: auto;
  background: #162933;
  color: #f6ead1;
  border: 1px solid #cfa86b;
  border-radius: 0.55em;
  box-shadow: 0 12px 60px #031019ab;
  font:
    calc(14px * var(--lab-ui-scale, 1))/1.4 system-ui,
    sans-serif;
  font-variant-numeric: tabular-nums;
}
.inventory:has(section:only-child) {
  width: min(33em, var(--safe-width) - 1em);
}
.inventory::backdrop {
  background: #05121caa;
}
header,
footer,
h3,
form {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.55em;
}
header,
footer {
  padding: 0.85em 1.15em;
  background: #10212a;
}
header {
  border-bottom: 1px solid #ad8c59;
}
header span,
p,
small {
  font: 400 0.93em/1.35 system-ui;
  color: #c0d0ce;
}
header button {
  flex: none;
}
h2,
h3,
p {
  margin: 0;
}
h2,
h3,
strong {
  color: #ffda98;
  font:
    600 1.65em/1.25 Georgia,
    serif;
}
h3,
strong {
  font-size: 1.28em;
}
small {
  font-size: 0.77em;
}
.inventories {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 21em), 1fr));
  gap: 1.35em;
  padding: 1.15em;
  overflow: auto;
  max-height: calc(var(--safe-height) * 0.55);
}
.slots {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 0.35em;
  margin: 0.6em 0;
}
.inventory .slot {
  box-sizing: border-box;
  position: relative;
  display: grid;
  place-items: center;
  min-width: 0;
  width: 100%;
  aspect-ratio: 1;
  background: radial-gradient(ellipse at 48% 35%, #526055, #243b43 80%);
  padding: 0;
  border: 1px solid #9a8b66;
  border-radius: 0.32em;
  box-shadow:
    inset 0 2px 6px #0005,
    0 1px 0 #ffffff17;
}
.inventory .empty {
  background: #10222b;
  border-color: #516068;
}
.inventory .slot[aria-pressed='true'] {
  border-color: #ffdc81;
  box-shadow: inset 0 0 0 2px #e2b261;
  background: #4b4534;
}
.slot svg {
  position: absolute;
  inset: 2% 8% 12% 4%;
  width: 88%;
  height: 86%;
  filter: drop-shadow(0 2px 2px #081217aa);
}
.slot b {
  position: absolute;
  right: 4%;
  bottom: 3%;
  padding: 0 0.25em;
  background: #0a1921df;
  border-radius: 0.2em;
  color: #fff4cd;
  font: 700 1em/1.15 system-ui;
}
footer {
  flex-wrap: wrap;
  border-top: 1px solid #938056;
  min-height: 3em;
}
footer [role='status']:empty {
  display: none;
}
.inventory button:not(.slot),
input {
  min-height: 40px;
}
input {
  box-sizing: border-box;
  min-width: 0;
  width: 4.3em;
  background: #09202a;
  color: #fff5da;
  border: 1px solid #bd9968;
  font: inherit;
  text-align: center;
  border-radius: 0.25em;
}
input:focus-visible {
  outline: 2px solid #ffdc81;
}
.inventory .move:not(:disabled) {
  background: #f5cf8c;
  color: #172734;
  font-weight: 700;
}
@media (max-width: 680px) {
  .inventories {
    grid-template-columns: 1fr;
    padding: 0.8em;
    gap: 0.7em;
  }
  footer,
  header {
    padding: 0.7em;
  }
  form {
    width: 100%;
    flex-wrap: wrap;
  }
  form button {
    flex: 1;
  }
  .inventory button:not(.slot),
  input {
    min-height: 44px;
  }
}
@media (max-width: 345px) {
  .slots {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }
}
</style>
