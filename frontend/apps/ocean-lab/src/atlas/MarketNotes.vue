<script setup lang="ts">
import { useReportTime } from './reportTime';
import PlacesNamed from './PlacesNamed.vue';
import { portsNamed } from './placesNamed';
import TownPin from './TownPin.vue';
import HarbourLine from './HarbourLine.vue';
import PortBulletin from './PortBulletin.vue';
import type { PortBulletin as PortNews } from './portNews';
import { bulletin, type FoodReport } from './foodNews';
import { computed, onMounted, ref } from 'vue';
import { noteMaxPriceMinor } from '@shared/data/economy/market-book.json';
import { towns } from './directory';
import { sourceText, type MarketBook } from './marketBook';
import { read, newCommandId, OrderRefused, type NoteOrder } from './marketRequest';

type Offer = { offerId: string; seller: number; name: string; priceMinor: number; ports: Record<string, number> };
const props = defineProps<{
  epoch?: number;
  town?: { id: string; name: string };
  seaNews?: string[];
  bookChange?: string;
  initialRecipient?: string;
}>();
const emit = defineEmits<{
  news: [string];
  open: [boolean];
  rumours: [string[]];
  bulletin: [PortNews | null];
  reports: [FoodReport[], number?];
}>();
const dialog = ref<HTMLDialogElement>();
const recipient = ref('');
const port = ref(props.town?.id ?? '*');
const amount = ref(0);
const book = ref<MarketBook>();
const offers = ref<Offer[]>([]);
const rumours = ref<string[]>([]);
const reports = ref<FoodReport[]>([]);
const log = ref<PortNews | null>(null);
const busy = ref(false);
const notice = ref('');
const pending = ref<NoteOrder>();
const townName = (id: string) => towns.find((t) => t.id === id)?.name ?? id;
/** What docking here wrote in the market book. The full book opens from the helm. */
const learned = computed(() =>
  props.bookChange && props.town && props.bookChange !== 'Already current'
    ? props.town.name + ' prices recorded in your market book'
    : '',
);
const issued = ref<number>();
const { age: stamp } = useReportTime(() => issued.value);

async function refresh(order?: NoteOrder) {
  if (busy.value) return;
  busy.value = true;
  notice.value = '';
  try {
    if (order) {
      pending.value = order;
      const result = await read<{ entries?: number }>('market-notes', order);
      pending.value = undefined;
      notice.value = result.entries
        ? 'Updated entries · ' + result.entries
        : 'Offer sent. Ask the other captain to refresh.';
    }
    const news = await read<{
      offers: Offer[];
      rumours: string[];
      reports?: FoodReport[];
      serverTimeMs?: number;
      bulletin?: PortNews | null;
    }>('market-notes');
    issued.value = news.serverTimeMs;
    offers.value = news.offers;
    log.value = news.bulletin && news.bulletin.port === props.town?.id ? news.bulletin : null;
    emit('bulletin', log.value);
    rumours.value = news.rumours;
    reports.value = news.reports ?? [];
    emit('reports', reports.value, news.serverTimeMs);
    emit('rumours', news.rumours);
    if (dialog.value?.open) {
      const updated = await read<MarketBook>('market-book');
      if (order && 'seller' in order && book.value) {
        const gained: string[] = [];
        for (const [id, entry] of Object.entries(updated.entries)) {
          const prior = book.value.entries[id];
          if (entry.source === 'shared' && (!prior || prior.observedAt < entry.observedAt)) {
            gained.push(townName(id) + ' prices ' + sourceText(entry.source, entry.sourceRef));
          }
        }
        for (const line of gained) emit('news', line);
        if (gained.length) notice.value = 'In your market book now · ' + gained.join(' · ');
      }
      book.value = updated;
      issued.value = updated.serverTimeMs;
    }
  } catch (error) {
    if (error instanceof OrderRefused) pending.value = undefined;
    notice.value = error instanceof Error ? error.message : 'Try again.';
  } finally {
    busy.value = false;
  }
}
function open() {
  recipient.value = props.initialRecipient ?? '';
  dialog.value?.showModal();
  emit('open', true);
  if (!pending.value) void refresh();
}
defineExpose({ open, refresh });
onMounted(() => {
  if (props.town) void refresh();
});
</script>
<template>
  <button v-if="!town" @click="open">Market notes</button>
  <aside
    v-else-if="town && (learned || log?.arrivals.length || log?.storms.length || log?.relief.length) && !dialog?.open"
    aria-label="Docking news"
  >
    <strong v-if="learned">{{ learned }}</strong>
    <div v-if="seaNews?.length">{{ seaNews.length }} updates brought ashore</div>
    <div v-if="reports[0]?.source === 'harbour'" data-testid="harbour-report">
      {{ bulletin(reports[0], 0, town.id) }}
      <TownPin v-if="reports[0].port !== town.id" :id="reports[0].port" />
    </div>
    <div v-else-if="reports.length">Food shortages reported · Ask at the tavern</div>
    <div v-else-if="rumours.length && !log?.arrivals.length">{{ rumours[0] }}</div>
    <HarbourLine v-if="log" :news="log" />
  </aside>
  <dialog ref="dialog" aria-label="Market notes" @keydown.stop @close="emit('open', false)">
    <button class="close" @click="dialog?.close()">Close notes</button>
    <h2>{{ town?.name ?? 'At sea' }} · News</h2>
    <p v-if="learned">{{ learned }}</p>
    <details v-if="seaNews?.length" open>
      <summary>News brought ashore</summary>
      <div v-for="(line, index) in seaNews" :key="index">{{ line }}</div>
    </details>
    <p v-for="(report, index) in reports" :key="report.port">{{ bulletin(report, index, town?.id) }}</p>
    <PortBulletin v-if="log" :news="log" />
    <p v-for="line in rumours" :key="line">{{ line }}</p>
    <PlacesNamed :ids="[...reports.map((r) => r.port), ...portsNamed([...rumours, ...(seaNews ?? [])])]" />
    <h3>Market notes</h3>
    <p>
      Meet at the same quay or within hail range. Only newer entries pass. Merchant and Pirate fleets cannot exchange
      notes with each other.
    </p>
    <button :disabled="busy" @click="refresh(pending)">{{ pending ? 'Retry command' : 'Refresh offers' }}</button>
    <p role="status">{{ notice }}</p>
    <article v-for="offer in offers" :key="offer.offerId">
      <strong>{{ offer.name }}</strong>
      <div v-for="(at, id) in offer.ports" :key="id">
        {{ townName(String(id)) }}<TownPin :id="String(id)" /> · {{ stamp(at) }}
      </div>
      <button
        :disabled="!epoch || busy || !!pending"
        @click="epoch && refresh({ epoch, commandId: newCommandId(), seller: offer.seller, offerId: offer.offerId })"
      >
        {{ offer.priceMinor ? 'Pay ' + (offer.priceMinor / 100).toFixed(2) + ' silver' : 'Accept gift' }}
      </button>
    </article>
    <form
      @submit.prevent="
        epoch && refresh({ epoch, commandId: newCommandId(), recipient, port, priceMinor: Math.round(amount * 100) })
      "
    >
      <label>Recipient captain<input v-model.trim="recipient" required maxlength="24" /></label>
      <label
        >Entry<select v-model="port">
          <option value="*">Whole book</option>
          <option v-for="t in towns.filter((t) => book?.entries[t.id])" :key="t.id" :value="t.id">{{ t.name }}</option>
        </select></label
      >
      <label
        >Silver (0 for a gift)<input
          v-model.number="amount"
          required
          type="number"
          min="0"
          :max="noteMaxPriceMinor / 100"
          step="0.01"
      /></label>
      <small>Offers expire in five minutes. Sending replaces your fleet’s previous offer.</small>
      <button :disabled="busy || !epoch || !!pending">Send offer</button>
    </form>
  </dialog>
</template>
<style scoped>
aside {
  position: absolute;
  top: 5rem;
  left: 1rem;
  pointer-events: none;
  padding: 0.6rem;
  color: #ffedc7;
  background: #102633e8;
  border-left: 3px solid #b99661;
  max-width: min(26rem, 75vw);
}
dialog {
  pointer-events: auto;
  color: #fff4d6;
  background: #102633;
  border: 1px solid #b99661;
  border-radius: 0.5rem;
  width: min(32rem, 85vw);
  max-height: 80dvh;
  text-align: left;
  font:
    1rem/1.45 Georgia,
    serif;
  white-space: normal;
}
dialog::backdrop {
  background: #041923aa;
}
h2,
h3,
strong {
  color: #ffda98;
}
.close {
  float: right;
}
input,
select,
button {
  border: 1px solid #b99661;
  border-radius: 0.35rem;
  padding: 0.45rem;
  font: inherit;
}
input,
select {
  display: block;
  background: #fff4d6;
  color: #102633;
  width: 100%;
  box-sizing: border-box;
}
button {
  background: #143645;
  color: #fff4d6;
  cursor: pointer;
}
button:disabled {
  opacity: 0.55;
}
form,
article {
  display: grid;
  gap: 0.55rem;
  margin-top: 1rem;
  border-top: 1px solid #b99661;
  padding-top: 0.7rem;
}
</style>
