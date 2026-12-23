<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import type { SoloStore } from './soloStore';
import { soloInventory, type Manifest } from './markets';
import { OrderRefused, requestInventory } from './marketRequest';
import CargoInventory from './CargoInventory.vue';
import { isTradeShortcut } from '../input';
import type { HullCondition } from '@aos/net-sync';
import { maxHull } from './repairs';

const props = defineProps<{
  online: boolean;
  store: SoloStore;
  refits?: readonly string[];
  /** Hold the officers' gear takes. */
  berthKg: number;
  condition?: HullCondition;
}>();
const emit = defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement>();
const cargo = shallowRef<Manifest>();
const busy = ref(false);
const error = ref('');
async function load() {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    cargo.value = props.online ? await requestInventory() : soloInventory(props.store);
  } catch (reason) {
    error.value = reason instanceof OrderRefused ? reason.message : 'Could not read the hold. Try again.';
    cargo.value = undefined;
  } finally {
    busy.value = false;
  }
}
function shortcut(event: KeyboardEvent) {
  // Loading or paging can disable the focused button, moving focus to the document.
  if (!dialog.value?.open || !isTradeShortcut(event)) return;
  event.preventDefault();
  event.stopPropagation();
  dialog.value.close();
}
onMounted(() => {
  dialog.value?.showModal();
  window.addEventListener('keydown', shortcut, true);
  void load();
});
onBeforeUnmount(() => window.removeEventListener('keydown', shortcut, true));
</script>
<template>
  <dialog ref="dialog" class="m-window" aria-labelledby="hold-heading" @close="emit('close')" @keydown.stop>
    <header>
      <h2 id="hold-heading">Cargo</h2>
      <button autofocus @click="dialog?.close()">Close <kbd class="m-key">Esc</kbd></button>
    </header>
    <div v-if="condition" class="condition">
      <strong>Hull {{ condition.hull }} / {{ maxHull }}</strong>
      <span v-if="condition.hull < maxHull">
        Repair ashore at a shipyard ·
        {{ (((maxHull - condition.hull) * condition.pricePerPointMinor) / 100).toFixed(2) }} silver for all damage
      </span>
    </div>
    <CargoInventory v-if="cargo" :cargo="online ? { ...cargo, refits: [...(refits ?? [])], berthKg } : cargo" />
    <p v-else role="status">{{ error || 'Reading cargo…' }}</p>
    <footer>
      <span>Visit the entrepôt ashore to transfer cargo.</span>
      <button :disabled="busy" @click="load">{{ error ? 'Retry' : 'Refresh' }}</button>
    </footer>
  </dialog>
</template>
<style scoped>
.condition,
footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25em 0.8em;
  padding: 0.65em 1.15em;
}
.condition {
  border-bottom: 1px solid var(--m-line);
}
.condition strong {
  color: var(--m-title);
}
footer {
  justify-content: space-between;
  flex-wrap: nowrap;
  color: var(--m-dim);
}
footer button {
  flex: none;
}
p {
  padding: 1em;
}
@media (max-width: 460px), (max-height: 520px) {
  kbd {
    display: none;
  }
}
</style>
