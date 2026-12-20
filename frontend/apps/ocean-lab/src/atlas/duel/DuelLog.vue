<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Duel, Volley } from '@aos/net-sync';
import { lastImpact, resolvedShots, shotReport } from './helm';

const props = defineProps<{ log: Volley[]; duel: Duel; scores: ReadonlyMap<number, boolean> }>();
defineEmits<{ rate: [seq: number, fair: boolean] }>();
const dialog = ref<HTMLDialogElement>();
const unfair = computed(() => [...props.scores.values()].filter((fair) => !fair).length);
const entries = computed(() => resolvedShots(props.log, lastImpact(props.duel)));
</script>
<template>
  <button v-if="entries.length" type="button" @click="dialog?.showModal()">Gunnery log</button>
  <dialog ref="dialog" aria-label="Gunnery log" @keydown.stop>
    <header>
      <h2>Gunnery log</h2>
      <button autofocus type="button" @click="dialog?.close()">Close</button>
    </header>
    <p v-if="duel.npc?.escort">{{ duel.npc.escort.name }} came to your aid.</p>
    <p v-if="!duel.npc">
      How did each broadside feel? Ratings stay in this tab until you dismiss the result or reload.
    </p>
    <strong v-if="!duel.npc" role="status"
      ><template v-if="scores.size">{{ unfair }} felt unfair · {{ scores.size }} rated · </template
      >{{ entries.length - scores.size }} unrated</strong
    >
    <ol>
      <li v-for="v in entries" :key="v.seq">
        <span :id="'duel-shot-' + v.seq"
          >{{ shotReport(v, duel.opponentId, duel.resolvedMs, duel.resolvedMs, duel.npc?.escort?.id) }}
          <small
            >+{{ Math.round((v.atMs - duel.startMs) / 1000) }} s · {{ v.side }} ·
            {{ Math.round(Math.hypot(v.from.x - v.target.x, v.from.z - v.target.z)) }} m</small
          >
        </span>
        <button
          v-if="!duel.npc"
          type="button"
          aria-label="Fair"
          :aria-describedby="'duel-shot-' + v.seq"
          :aria-pressed="scores.get(v.seq) === true"
          @click="$emit('rate', v.seq, true)"
        >
          Fair
        </button>
        <button
          v-if="!duel.npc"
          type="button"
          aria-label="Unfair"
          :aria-describedby="'duel-shot-' + v.seq"
          :aria-pressed="scores.get(v.seq) === false"
          @click="$emit('rate', v.seq, false)"
        >
          Unfair
        </button>
      </li>
    </ol>
  </dialog>
</template>
<style scoped>
dialog {
  width: min(390px, 100vw - 44px);
  max-height: 75dvh;
  background: #102837;
  color: #fff3da;
  border: 1px solid #dcb779;
  border-radius: 12px;
  font:
    14px/1.45 system-ui,
    sans-serif;
  text-align: left;
  pointer-events: auto;
}
dialog::backdrop {
  background: #051522a8;
}
header,
li {
  display: flex;
  align-items: center;
  gap: 6px;
}
header {
  justify-content: space-between;
}
h2 {
  font:
    600 22px Georgia,
    serif;
  color: #ffdd97;
  margin: 0;
}
ol {
  padding: 0;
  margin: 8px 0 0;
}
li {
  border-top: 1px solid #ffe4a544;
  padding: 8px 0;
}
li span {
  flex: 1;
}
small {
  display: block;
  color: #b1d4d8;
}
button {
  border: 1px solid #cfa364;
  border-radius: 6px;
  padding: 4px 10px;
  cursor: pointer;
  min-height: 44px;
  background: #22495a;
  color: #fff4db;
  font:
    600 14px system-ui,
    sans-serif;
  pointer-events: auto;
}
button[aria-pressed='true'] {
  background: #f8d491;
  color: #102837;
}
button[aria-pressed='true']::before {
  content: '✓ ';
}
</style>
