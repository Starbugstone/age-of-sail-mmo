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
  <dialog ref="dialog" aria-labelledby="hold-heading" @close="emit('close')" @keydown.stop>
    <header>
      <h2 id="hold-heading">Inventory</h2>
      <span v-if="cargo">{{ (cargo.purse / 100).toFixed(2) }} silver</span>
      <button autofocus @click="dialog?.close()">Close <kbd>Esc</kbd></button>
    </header>
    <div v-if="condition" class="condition">
      <strong>Hull {{ condition.hull }} / {{ maxHull }}</strong>
      <span v-if="condition.hull < maxHull">
        Repair ashore at a shipyard ·
        {{ (((maxHull - condition.hull) * condition.pricePerPointMinor) / 100).toFixed(2) }} silver for all damage
      </span>
    </div>
    <CargoInventory v-if="cargo" :cargo="online ? { ...cargo, refits: [...(refits ?? [])] } : cargo" />
    <p v-else role="status">{{ error || 'Reading cargo…' }}</p>
    <footer>
      <span>Visit the entrepôt ashore to transfer cargo.</span>
      <button :disabled="busy" @click="load">{{ error ? 'Retry' : 'Refresh' }}</button>
    </footer>
  </dialog>
</template>
<style scoped>
dialog {
  pointer-events: auto;
  width: min(31rem, var(--safe-width, 100dvw) - 1rem);
  max-width: none;
  max-height: calc(var(--safe-height, 100dvh) - 1rem);
  padding: 0;
  border: 1px solid var(--brass, #dab075);
  border-radius: 0.55rem;
  background: var(--deep, #132b3b);
  color: var(--foam, #f3e9d6);
  box-shadow: 0 12px 60px #031019ab;
  font: 0.94rem/1.4 system-ui;
  box-sizing: border-box;
}
dialog[open] {
  display: block;
  overflow: auto;
  overscroll-behavior: contain;
}
dialog::backdrop {
  background: #05121ca0;
}
.condition {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25em 0.8em;
  padding: 0.55em 1em;
  background: #1b3d48;
}
.condition strong {
  color: #ffda98;
}
header,
footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.7em;
  overflow-wrap: anywhere;
  padding: 0.75em 1em;
  background: var(--night, #0f2230);
}
header {
  position: sticky;
  top: 0;
  z-index: 1;
  border-bottom: 1px solid var(--brass-dim, #b99661);
}
footer {
  font-size: 0.93em;
  color: var(--mist, #a9b9c0);
}
h2 {
  margin: 0;
  font: 600 1.55em var(--serif, 'Iowan Old Style', 'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, serif);
  color: var(--brass, #dab075);
}
p {
  padding: 1em;
}
button {
  background: var(--deep, #132b3b);
  border: 1px solid var(--brass-dim, #b99661);
  color: var(--foam, #f3e9d6);
  border-radius: 0.35em;
  font: inherit;
  padding: 0.25em 0.65em;
  flex: none;
  cursor: pointer;
  min-height: 44px;
  touch-action: manipulation;
}
button:hover {
  background: #345f6a;
}
button:focus-visible {
  outline: 2px solid var(--brass, #dab075);
  outline-offset: 2px;
}
@media (max-width: 460px), (max-height: 520px) {
  kbd {
    display: none;
  }
  header,
  footer {
    padding: 0.45em 0.7em;
  }
  h2 {
    font-size: 1.25em;
  }
}
</style>
