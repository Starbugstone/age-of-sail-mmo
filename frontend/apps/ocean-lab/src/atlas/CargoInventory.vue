<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import CargoSlots from '../CargoSlots.vue';
import { inventoryPage, slotsPerPage, transferLimit, type Location } from './inventory';
import { availableKg, armamentKg } from './armament';
import { costRecorded, mass, paidEach, type Manifest } from './markets';

const props = defineProps<{
  cargo: Manifest;
  storage?: boolean;
  canTransfer?: boolean;
  pending?: boolean;
}>();
const emit = defineEmits<{ transfer: [commodity: string, side: 'store' | 'withdraw', units: number] }>();
const selected = ref('');
const pages = ref({ hold: 0, entrepot: 0 });
const quantity = ref<number | string>(1);
const cargoCapacityKg = computed(() => availableKg(props.cargo));
const weight = computed(() => mass(props.cargo.hold));
const format = (n: number) => n.toLocaleString('en');
const panels = computed(() => {
  const locations: Location[] = props.storage ? ['hold', 'entrepot'] : ['hold'];
  return locations.map((where) => {
    const cargo = props.cargo[where] ?? {};
    const page = inventoryPage(cargo, pages.value[where]);
    const stacks = page.stacks.map((stack) => {
      const total = cargo[stack.item.id]!;
      const cost = props.cargo.cost?.[where]?.[stack.item.id];
      const paid = paidEach(cost, total) ?? 0;
      const recorded = costRecorded(cost);
      return { ...stack, key: [where, stack.item.id, stack.index].join('/'), total, paid, recorded, where };
    });
    return { ...page, stacks, where, label: where === 'hold' ? 'Ship’s hold' : 'Entrepôt' };
  });
});
const pick = computed(() => panels.value.flatMap((p) => p.stacks).find((s) => s.key === selected.value));
const limit = computed(() => (pick.value ? transferLimit(props.cargo, pick.value.where, pick.value.item) : 0));
const valid = computed(
  () =>
    typeof quantity.value === 'number' &&
    Number.isSafeInteger(quantity.value) &&
    quantity.value > 0 &&
    quantity.value <= limit.value &&
    props.canTransfer &&
    !props.pending,
);
function select(key: string) {
  selected.value = key;
  quantity.value = Math.min(pick.value!.count, limit.value);
}
function turn(where: Location, page: number) {
  pages.value[where] = page;
  selected.value = '';
}
function step(delta: number) {
  quantity.value = Math.max(1, Math.min(limit.value, Math.trunc(Number(quantity.value) || 0) + delta));
}
function move() {
  const stack = pick.value;
  if (!stack || !valid.value || typeof quantity.value !== 'number') return;
  emit('transfer', stack.item.id, stack.where === 'hold' ? 'store' : 'withdraw', quantity.value);
}
watch(
  () => props.cargo,
  () => {
    for (const p of panels.value) pages.value[p.where] = p.page;
    if (!selected.value) return;
    const [where, id] = selected.value.split('/');
    const source = panels.value.find((p) => p.where === where);
    const next =
      pick.value ??
      source?.stacks.filter((s) => s.item.id === id).at(-1) ??
      source?.stacks[0] ??
      panels.value.flatMap((p) => p.stacks)[0];
    if (next) select(next.key);
    else selected.value = '';
  },
);
</script>

<template>
  <div class="cargo" :class="{ storage }">
    <div class="panels">
      <section v-for="panel in panels" :key="panel.where" :aria-label="panel.label">
        <h3>
          {{ panel.label }} <small>{{ format(panel.total) }} {{ panel.total === 1 ? 'stack' : 'stacks' }}</small>
        </h3>
        <div v-if="panel.where === 'hold'" class="load">
          <span>{{ format(weight) }} / {{ format(cargoCapacityKg) }} kg</span>
          <span>{{ format(cargoCapacityKg - weight) }} kg free</span>
          <span v-if="armamentKg(cargo.refits)">Guns use {{ format(armamentKg(cargo.refits)) }} kg</span>
          <meter :max="cargoCapacityKg" :value="weight" aria-label="Hold weight in kilograms"></meter>
        </div>
        <p v-else class="shared">Your private store, available at every port.</p>
        <CargoSlots :size="slotsPerPage" :stacks="panel.stacks" :selected="selected" @select="select" />
        <p v-if="!panel.total">{{ panel.where === 'hold' ? 'Your hold is empty.' : 'No cargo in storage.' }}</p>
        <div v-if="panel.pages > 1" class="paging">
          <button :disabled="!panel.page" @click="turn(panel.where, panel.page - 1)">‹ Previous</button>
          <span>{{ format(panel.page + 1) }} / {{ format(panel.pages) }}</span>
          <button :disabled="panel.page + 1 === panel.pages" @click="turn(panel.where, panel.page + 1)">Next ›</button>
        </div>
      </section>
    </div>
    <div class="inspect">
      <div v-if="pick" class="detail" aria-live="polite">
        <div>
          <strong>{{ pick.item.name }}</strong> · {{ pick.count }}
          {{ pick.count === 1 ? pick.item.unit : pick.item.unitPlural }} ·
          {{ format(pick.count * pick.item.unitMassKg) }} kg
        </div>
        <div>
          {{ pick.item.unitMassKg }} kg per {{ pick.item.unit }} · {{ format(pick.total) }}
          {{ pick.where === 'hold' ? 'aboard' : 'in storage' }}
        </div>
        <div>
          {{
            'Paid ' +
            (pick.paid / 100).toFixed(2) +
            ' silver per ' +
            pick.item.unit +
            (pick.recorded ? ' on average' : ' · no purchase recorded')
          }}
        </div>
      </div>
      <p v-else>
        {{
          panels.some((p) => p.total)
            ? 'Select a stack to inspect it.'
            : 'Buy goods at a market or haul a catch to fill your hold.'
        }}
      </p>
      <template v-if="pick && storage && canTransfer">
        <form v-if="limit" @submit.prevent="move">
          <div class="quantity">
            <button
              type="button"
              aria-label="Decrease transfer quantity"
              :disabled="pending || Number(quantity) <= 1"
              @click="step(-1)"
            >
              −
            </button>
            <input
              v-model.number="quantity"
              :disabled="pending"
              type="number"
              step="1"
              min="1"
              :max="limit"
              inputmode="numeric"
              aria-label="Transfer quantity"
            />
            <button
              type="button"
              aria-label="Increase transfer quantity"
              :disabled="pending || Number(quantity) >= limit"
              @click="step(1)"
            >
              +
            </button>
          </div>
          <button type="button" :disabled="pending" @click="quantity = limit">Max {{ format(limit) }}</button>
          <button type="submit" class="move" :disabled="!valid">
            {{ pick.where === 'hold' ? 'Deposit' : 'Withdraw' }}
          </button>
        </form>
        <p v-else>No room in the hold.</p>
      </template>
    </div>
  </div>
</template>

<style scoped>
.cargo {
  container: cargo / inline-size;
  flex: none;
  min-width: 0;
  overflow-wrap: anywhere;
  font:
    0.94rem/1.45 system-ui,
    sans-serif;
  color: var(--foam, #f3e9d6);
  font-variant-numeric: tabular-nums;
}
.panels {
  display: grid;
  align-items: start;
  gap: 1.35em;
  padding: 1em;
  grid-template-columns: minmax(0, 1fr);
}
.storage .panels {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 20em), 1fr));
}
/* Leave the page controls visible above a selected stack on short desktop screens. */
@media (min-width: 721px) and (min-height: 521px) and (max-height: 700px) {
  .storage .panels {
    grid-template-columns: repeat(2, minmax(0, clamp(19rem, 200dvh - 54rem, 29rem)));
    justify-content: center;
    padding-block: 0.6em;
  }
}
h3,
.load,
.paging,
.inspect,
form {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.45em;
}
h3,
p {
  margin: 0;
}
h3,
strong {
  font: 600 1.3em/1.35 var(--serif, 'Iowan Old Style', 'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, serif);
  color: var(--brass, #dab075);
}
small {
  font: 400 0.9rem/1.4 system-ui;
  color: var(--mist, #a9b9c0);
}
.load,
.shared {
  margin: 0.4em 0;
  font-size: 0.9em;
  min-height: 2.45em;
  gap: 0.1em;
}
meter {
  width: 100%;
  height: 0.86em;
}
meter::-webkit-meter-bar {
  background: var(--night, #0f2230);
  border: 0;
}
meter::-webkit-meter-optimum-value {
  background: var(--tide, #79c6c6);
}
.inspect {
  background: var(--night, #0f2230);
  border-top: 1px solid var(--brass-dim, #b99661);
  padding: 0.8em 1em;
  min-height: 4.7em;
  box-sizing: border-box;
}
button,
input {
  min-height: 44px;
  font: inherit;
  color: var(--foam, #f3e9d6);
  border: 1px solid var(--brass-dim, #b99661);
  border-radius: 0.32em;
  padding: 0.35em 0.6em;
  background: var(--deep, #132b3b);
  box-sizing: border-box;
}
button {
  cursor: pointer;
  touch-action: manipulation;
}
button:disabled {
  opacity: 0.58;
  cursor: default;
}
button:hover:enabled {
  background: #345f6a;
}
.quantity input {
  width: 4.5em;
  min-width: 0;
  font-size: max(16px, 1em);
  background: var(--night, #0f2230);
  text-align: center;
}
:focus-visible {
  outline: 2px solid var(--brass, #dab075);
  outline-offset: 2px;
}
.move:enabled {
  color: var(--night, #0f2230);
  background: var(--brass, #dab075);
  font-weight: 700;
}
.move:enabled:hover {
  background: #ffe4ae;
}

.quantity {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) 44px;
  gap: 0.2em;
}
.cargo :deep(.slot:focus-visible) {
  outline: 2px solid var(--brass, #dab075);
  outline-offset: 2px;
}
.cargo :deep(.slot[aria-pressed='true']) {
  border-color: var(--brass, #dab075);
  box-shadow: inset 0 0 0 2px var(--brass, #dab075);
}
@container cargo (max-width: 42em) {
  .storage .panels {
    grid-template-columns: minmax(0, 1fr);
  }
  .panels,
  .inspect {
    font-size: 0.94em;
    padding: 0.55em;
    gap: 0.55em;
  }
  .panels :deep(.slots) {
    grid-template-columns: repeat(auto-fill, minmax(44px, 1fr));
  }
  .storage :deep(.empty) {
    display: none;
  }
  .shared {
    min-height: 0;
  }
  button,
  input {
    padding: 0.25em 0.4em;
  }
}
@container cargo (max-width: 36em) {
  .storage .inspect:has(form) {
    display: contents;
  }
  .detail {
    padding: 0.5em;
    font-size: 0.93em;
  }
  form {
    position: sticky;
    bottom: 0;
    z-index: 1;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(5em, auto);
    gap: 0.35em;
    padding: 0.45em;
    background: var(--night, #0f2230);
    border-top: 1px solid var(--brass-dim, #b99661);
  }
  .quantity input {
    width: 100%;
  }
  .move {
    grid-column: 1 / -1;
  }
  .panels :deep(button) {
    scroll-margin-bottom: 8em;
  }
}
@container market (max-height: 26em) {
  .storage :deep(.empty) {
    display: none;
  }
  .storage form {
    position: static;
  }
}
</style>
