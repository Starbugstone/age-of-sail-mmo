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
import { noteBuyerSalePorts, noteMaxPriceMinor } from '@shared/data/economy/market-book.json';
import { towns } from './directory';
import { sourceText, type MarketBook } from './marketBook';
import { keptOrder } from './keptOrder';
import { read, newCommandId, type NoteOrder } from './marketRequest';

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
const { pending, give } = keptOrder<NoteOrder>();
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
      const result = await give(order, (note) => read<{ entries?: number }>('market-notes', note));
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
  <dialog ref="dialog" class="m-window" aria-label="Market notes" @keydown.stop @close="emit('open', false)">
    <header>
      <h2>{{ town?.name ?? 'At sea' }} · News</h2>
      <button @click="dialog?.close()">Close notes</button>
    </header>
    <div class="m-paper m-sheet">
      <p v-if="learned">{{ learned }}</p>
      <details v-if="seaNews?.length" open>
        <summary>News brought ashore</summary>
        <div v-for="(line, index) in seaNews" :key="index">{{ line }}</div>
      </details>
      <p v-for="(report, index) in reports" :key="report.port">{{ bulletin(report, index, town?.id) }}</p>
      <PortBulletin v-if="log" :news="log" />
      <p v-for="line in rumours" :key="line">{{ line }}</p>
      <PlacesNamed
        tone="paper"
        :ids="[...reports.map((r) => r.port), ...portsNamed([...rumours, ...(seaNews ?? [])])]"
      />
      <h3>Market notes</h3>
      <p>
        Meet at the same quay or within hail range. Only newer entries pass. Merchant and Pirate fleets cannot exchange
        notes with each other. To pay for notes, a fleet must first have sold at a profit in
        {{ noteBuyerSalePorts }} different ports. Goods a captain has already bought in a port do not count there. Gifts
        are open to everyone.
      </p>
      <button :disabled="busy" @click="refresh(pending)">{{ pending ? 'Retry command' : 'Refresh offers' }}</button>
      <p role="status">{{ notice }}</p>
      <article v-for="offer in offers" :key="offer.offerId">
        <strong>{{ offer.name }}</strong>
        <div v-for="(at, id) in offer.ports" :key="id">
          {{ townName(String(id)) }}<TownPin :id="String(id)" tone="paper" /> · {{ stamp(at) }}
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
            <option v-for="t in towns.filter((t) => book?.entries[t.id])" :key="t.id" :value="t.id">
              {{ t.name }}
            </option>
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
        <button class="m-primary" :disabled="busy || !epoch || !!pending">Send offer</button>
      </form>
    </div>
  </dialog>
</template>
<style scoped>
aside {
  position: absolute;
  top: 7.4rem;
  left: 1rem;
  pointer-events: none;
  padding: 0.7rem 1rem;
  border-radius: 8px;
  color: var(--m-text);
  background: var(--m-panel);
  box-shadow: var(--m-frame);
  max-width: min(26rem, 75vw);
}
/* On a phone the button beside the town's name opens the same news. */
@media (max-width: 680px), (max-height: 500px) {
  aside {
    display: none;
  }
}
aside strong {
  color: var(--m-title);
}
h3 {
  margin-top: 1em;
}
p {
  margin: 0.45em 0;
}
form,
article {
  display: grid;
  gap: 0.55rem;
  margin-top: 1rem;
  border-top: 1px solid var(--m-line);
  padding-top: 0.7rem;
}
label {
  display: grid;
  gap: 0.2em;
  font-weight: 700;
}
</style>
