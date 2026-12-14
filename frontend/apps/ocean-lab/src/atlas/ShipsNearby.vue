<script setup lang="ts">
import { computed, ref, watch, onMounted } from 'vue';
import type { Reading } from './sailing';
import { commodities } from './markets';
import { nearestPort } from './geography';
import { hail } from './harbour';
const props = defineProps<{ ship: Reading; initial: number | null }>();
const emit = defineEmits<{ close: []; follow: [number]; stop: [] }>();
const dialog = ref<HTMLDialogElement>();
const selected = ref<number | null>(props.initial);
const target = computed(() => props.ship.contacts.find((c) => c.id === selected.value));
const report = ref(''),
  busy = ref(false);
watch(selected, () => {
  report.value = '';
});
onMounted(() => dialog.value?.showModal());
const hull = (id: string) =>
  id === 'lateen-coaster' ? 'Lateen coaster' : id === 'three-mast-trader' ? 'Three-masted trader' : 'Merchant brig';
async function greet() {
  const c = target.value;
  if (!c || busy.value) return;
  if (c.kind === 'NPC') {
    report.value =
      '“Fair winds! We’re working the waters off ' + nearestPort(c).town.name + '. Keep an eye on the shoals.”';
    return;
  }
  if (!props.ship.epoch) return;
  busy.value = true;
  try {
    await hail(c.id, props.ship.epoch);
    if (target.value?.id === c.id) report.value = 'Greeting signalled to ' + c.name + '.';
  } catch (e) {
    if (target.value?.id === c.id) report.value = e instanceof Error ? e.message : 'No reply.';
  } finally {
    busy.value = false;
  }
}
function tip() {
  const c = target.value;
  if (!c) return;
  const trip = c.passage;
  if (!trip) return;
  const cargo = commodities.find((g) => g.id === trip.goods)?.name.toLowerCase();
  report.value = '“We’re carrying ' + cargo + ' to ' + trip.destination + '. Check the current prices before you buy.”';
}
</script>
<template>
  <dialog ref="dialog" aria-label="Nearby ships" @close="emit('close')" @keydown.stop>
    <header>
      <h2>Nearby ships</h2>
      <button autofocus @click="dialog?.close()">Close</button>
    </header>
    <p v-if="!ship.contacts.length">No other ships in sight.</p>
    <p v-else>Right-click or tap a ship at sea, or choose one below.</p>
    <nav aria-label="Ships in sight">
      <button v-for="c in ship.contacts" :key="c.id" :aria-pressed="selected === c.id" @click="selected = c.id">
        <strong>{{ c.name }}</strong> · {{ c.kind }}{{ c.away ? ' · Away' : '' }}{{ c.hailing ? ' · Hailing you' : '' }}
        <span>{{ Math.round(c.range) }} m</span>
      </button>
    </nav>
    <template v-if="target">
      <h3>{{ target.name }} · {{ hull(target.hullId) }}</h3>
      <p v-if="target.passage">
        Home port · {{ target.passage.home }} · {{ target.speed ? 'Bound for' : 'Unloading at' }}
        {{ target.passage.destination }}
      </p>
      <p>{{ target.speed.toFixed(1) }} kn · {{ Math.round(target.range) }} m away</p>
      <div class="actions">
        <button
          v-if="ship.following === target.id"
          @click="
            emit('stop');
            dialog?.close();
          "
        >
          Stop following
        </button>
        <button
          v-else
          @click="
            emit('follow', target.id);
            dialog?.close();
          "
        >
          Follow
        </button>
        <button :disabled="target.range > 1500 || target.away || busy" @click="greet">
          {{ target.hailing ? 'Return hail' : 'Hail' }}
        </button>
        <button v-if="target.kind === 'NPC'" :disabled="target.range > 1500" @click="tip">Ask about trade</button>
      </div>
      <p role="status">
        {{
          report ||
          (target.away
            ? 'The captain is away.'
            : target.range > 1500
              ? 'Come within 1,500 m to hail.'
              : 'Following ends when you take the helm or leave.')
        }}
      </p>
    </template>
    <p v-else-if="selected !== null" role="status">Ship out of sight.</p>
  </dialog>
</template>
<style scoped>
dialog {
  pointer-events: auto;
  color: #f6ead0;
  background: #142b38;
  border: 1px solid #ba995f;
  border-radius: 0.55em;
  padding: 1em;
  width: min(26em, 88vw);
  max-height: 85dvh;
  box-sizing: border-box;
  font: inherit;
}
dialog::backdrop {
  background: #04131f77;
}
header,
.actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.45em;
  flex-wrap: wrap;
}
h2,
h3 {
  font: 600 1.4em Georgia;
  color: #ffdd97;
  margin: 0.3em 0;
}
h3 {
  font-size: 1.15em;
  margin-top: 1em;
}
nav {
  display: grid;
  max-height: 33dvh;
  overflow: auto;
  gap: 0.35em;
}
button {
  color: inherit;
  background: #20485a;
  border: 1px solid #b99661;
  border-radius: 0.3em;
  min-height: 44px;
  font: inherit;
  cursor: pointer;
  padding: 0.5em;
}
nav button {
  text-align: left;
}
span {
  float: right;
}
button:hover,
button[aria-pressed='true'] {
  color: #102633;
  background: #ffdd97;
}
button:disabled {
  opacity: 0.55;
}
</style>
