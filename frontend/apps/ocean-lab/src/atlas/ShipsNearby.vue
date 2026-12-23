<script setup lang="ts">
import { bulletin, foodNewsKey, merchantReport, foodLabel } from './foodNews';
import { computed, nextTick, ref, shallowRef, watch, onMounted, inject } from 'vue';
import type { Reading } from './sailing';
import type { SoloStore } from './soloStore';
import { allowsChallenge, challengeTarget, guestMerchantNews, npcReply } from './encounters';
import type { Faction } from './fleet';
import terms from '@shared/data/economy/factions.json';
import { allegiance, hailRange, hostile, paidRemaining, playerFaction } from './factions';
import { useFactionSignals, signed, silver, type useFactionStanding } from './useFactionSignals';
import MarketNotes from './MarketNotes.vue';
import { hail } from './harbour';
import TownPin from './TownPin.vue';
import { carriesNews, priceCard, townNamed, type PriceCard } from './hailNews';
import { since, type MarketBook } from './marketBook';
import { readKnowledge, type BookOwner } from './marketKnowledge';
import { learnPrices } from './soloBook';
import { gunPairs } from './armament';
import duel from '@shared/data/pve/duel.json';

const props = defineProps<{
  ship: Reading;
  initial: number | null;
  safe: number[];
  online: boolean;
  guest: boolean;
  store: SoloStore;
  owner: BookOwner;
  reputation: ReturnType<typeof useFactionStanding>;
  canInvite?: boolean;
  inviting?: boolean;
  inviteTarget?: number;
  duelFailure?: string;
}>();
const emit = defineEmits<{
  /** The ship whose card is open, for the camera. */
  look: [number | null];
  news: [string];
  hailed: [ship: number];
  close: [];
  show: [port: string];
  follow: [number];
  stop: [];
  invite: [number];
  pursuit: [number, { duel?: unknown; appliedAtMs: number }];
}>();
const dialog = ref<HTMLDialogElement>();
const selected = ref<number | null>(props.initial);
watch(selected, (id) => emit('look', id));
const target = computed(() => props.ship.contacts.find((c) => c.id === selected.value));
const { standing, review, offers, selectedOffer, notice, sending, retry, wait, failure, send, load } =
  useFactionSignals(props, target, (epoch, receipt) => emit('pursuit', epoch, receipt));
const flag = computed(() =>
  standing.value && !sending.value && !retry.value ? playerFaction(standing.value.reputation) : undefined,
);
/** Crews who share news and passages: a neutral fleet has no rivals among the merchants. */
const friendly = (crew?: Faction) => !!crew && !!flag.value && !hostile(crew, flag.value);
const ally = computed(() => friendly(target.value?.passage?.faction));
const exposed = computed(() => allowsChallenge(props.ship.pos));
const invitation = computed(() => {
  const c = target.value,
    ship = props.ship;
  if (!c || c.kind !== 'Captain' || c.away || c.offlineVoyage || !props.online || props.guest || !props.canInvite)
    return;
  if (!exposed.value || !allowsChallenge(c)) return 'Both ships must be in open water, clear of ports and the coast.';
  if (c.range > duel.inviteRangeM) return 'Come within ' + duel.inviteRangeM + ' m to offer a duel.';
  if (ship.anchored || ship.weighing) return 'Weigh anchor to offer a duel.';
  if (ship.netsOut) return 'Bring the fishing gear aboard first.';
  if (ship.target || ship.following !== null) return 'Cancel your plotted course and take the helm first.';
  if (!gunPairs(ship.refits ?? [])) return 'Fit guns at a shipyard and bring powder and shot.';
  return '';
});
const challenges = computed(() => {
  const result = new Map<number, string>();
  for (const ship of props.ship.contacts) {
    const rival = challengeTarget(
      ship,
      props.ship.contacts,
      !exposed.value || props.safe.includes(ship.id) ? undefined : flag.value,
    );
    if (rival) result.set(ship.id, rival === 'you' ? rival : rival.name);
  }
  return result;
});
const filters = ['All', 'Merchants', 'Pirates'] as const;
const filter = ref<Faction | 'All'>('All');
const list = (flag: typeof filter.value) =>
  flag === 'All' ? props.ship.contacts : props.ship.contacts.filter((c) => c.passage?.faction === flag);
const contacts = computed(() => list(filter.value));
const report = ref(''),
  busy = ref(false);
/** The captain's market book, to tell which merchants know something newer. */
const book = shallowRef<MarketBook>();
const card = shallowRef<PriceCard | null>(null);
const price = (minor: number) => (minor / 100).toFixed(2);
async function readBook() {
  try {
    book.value = (await readKnowledge(props.owner, props.ship.utcMs)).book;
  } catch {
    // Without the book no ship is marked. A hail still brings its news.
  }
  return book.value;
}
const places = computed(() => {
  const trip = target.value?.passage;
  if (!trip || !ally.value) return null;
  const named = (name: string) => townNamed(name, target.value!)?.id;
  return { from: trip.port ?? named(trip.from), to: named(trip.destination) };
});
const tooFar = computed(() => !target.value || target.value.range > hailRange);
const unavailable = computed(
  () => tooFar.value || wait.value > 0 || sending.value || !!retry.value || (props.online && !props.ship.epoch),
);
watch([selected, flag, () => target.value?.id], () => {
  report.value = '';
  card.value = null;
});
const heading = ref<HTMLElement>();
watch(selected, async (id) => {
  // The chosen row leaves the narrow layout. Keep the keyboard in the window.
  if (id === null) return;
  await nextTick();
  if (!dialog.value?.contains(document.activeElement) || document.activeElement === dialog.value)
    heading.value?.focus({ preventScroll: true });
});
onMounted(() => {
  dialog.value?.showModal();
  void readBook();
});
const hull = (id: string) =>
  id === 'lateen-coaster' ? 'Lateen coaster' : id === 'three-mast-trader' ? 'Three-masted trader' : 'Brig';
const journal = inject(foodNewsKey, null);
function localReport(port?: string, at?: number) {
  if (!port || at === undefined) return '';
  const now = props.ship.utcMs;
  const news = merchantReport(props.store, port, at, now);
  if (!news) return '';
  journal?.update([news], now);
  return ' ' + bulletin(news) + ' ' + foodLabel(news, now);
}
/** The crew's greeting, then what they say of their passage. A rival only refuses. */
function talk(c: NonNullable<typeof target.value>) {
  const hello = npcReply(c, flag.value, false, exposed.value);
  return ally.value ? [hello, npcReply(c, flag.value, true, exposed.value)].join(' ') : hello;
}
/** Solo: an allied merchant's last port goes into the book as it stood when she left. */
async function hearLocal(c: NonNullable<typeof target.value>) {
  const { port, departedAt } = c.passage ?? {};
  if (!port || departedAt === undefined || !guestMerchantNews(c, flag.value)) return;
  const learned = learnPrices(props.store, port, 'hail', departedAt, props.ship.utcMs, c.name);
  await showCard(port, departedAt, learned);
}
async function showCard(port: string, observedAt: number, learned: PriceCard['learned']) {
  const known = await readBook();
  if (known) card.value = priceCard(known, port, observedAt, learned);
  if (card.value && learned !== 'known')
    emit('news', card.value.name + ' prices from ' + (target.value?.name ?? 'sea'));
}
async function greet() {
  const c = target.value;
  if (!c || busy.value || tooFar.value) return;
  if (c.kind === 'NPC' && (!props.ship.epoch || (props.guest && !guestMerchantNews(c, flag.value)))) {
    report.value = talk(c);
    emit('hailed', c.id);
    if (!props.ship.epoch && ally.value && c.passage?.faction === 'Merchants') {
      report.value += localReport(c.passage.port, c.passage.departedAt);
      await hearLocal(c);
    }
    return;
  }
  if (!props.ship.epoch) return;
  busy.value = true;
  try {
    const response = await hail(c.id, props.ship.epoch);
    emit('hailed', c.id);
    if (target.value?.id !== c.id) return;
    if (c.kind !== 'NPC') {
      report.value = 'Greeting signalled to ' + c.name + '.';
      return;
    }
    const { departure, bookChange } = response;
    report.value = talk(c) + (props.guest ? localReport(departure?.port, departure?.observedAt) : '');
    const port = departure?.port ?? c.passage?.port,
      at = departure?.observedAt ?? c.passage?.departedAt;
    // The server answers with news only to a captain this merchant trusts.
    if (response.news && port && at !== undefined)
      await showCard(port, at, !bookChange ? 'known' : bookChange === 'New entry' ? 'new' : 'newer');
    if (response.news?.includes('Famished')) report.value += ' People there were famished when she left.';
  } catch (e) {
    if (target.value?.id === c.id) report.value = e instanceof Error ? e.message : 'No reply.';
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <dialog ref="dialog" aria-label="Nearby ships" @close="emit('close')" @keydown.stop>
    <header>
      <h2>Nearby ships</h2>
      <MarketNotes
        v-if="online && !guest"
        :epoch="ship.epoch"
        :initial-recipient="target?.kind === 'NPC' ? '' : target?.name"
        @news="emit('news', $event)"
      />
      <button autofocus @click="dialog?.close()">Close</button>
    </header>
    <section class="standing" aria-label="Fleet standing">
      <template v-if="standing">
        <strong>Fleet standing · {{ allegiance(standing.reputation) }}</strong>
        <span>{{ signed(standing.reputation) }} reputation</span>
        <small>{{ paidRemaining(standing, ship.utcMs) }} paid signals left today</small>
      </template>
      <template v-else-if="failure">{{ failure }} <button @click="load">Check standing</button></template>
      <span v-else>Checking fleet standing…</span>
    </section>
    <div v-if="notice || retry || sending" class="notice" role="alert">
      {{ sending ? 'Sending signal…' : notice }}
      <button v-if="retry" :disabled="sending" @click="send">Retry signal</button>
    </div>
    <div class="fleet" :class="{ chosen: !!target }">
      <section class="register">
        <div class="filters" role="group" aria-label="Filter by faction">
          <button
            v-for="f in filters"
            :key="f"
            :aria-pressed="filter === f"
            @click="
              filter = f;
              selected = null;
            "
          >
            {{ f }} · {{ list(f).length }}
          </button>
        </div>
        <nav aria-label="Ships in sight">
          <button
            v-for="c in contacts"
            :key="c.id"
            :data-faction="c.passage?.faction"
            :aria-pressed="selected === c.id"
            @click="selected = c.id"
          >
            <strong>{{ c.name }}</strong>
            <span class="range">{{ Math.round(c.range) }} m</span>
            <small
              >{{ c.kind
              }}<template v-if="c.patrol"> · {{ c.patrol === 'ally' ? 'Defending you' : 'In pursuit' }}</template
              ><template v-else-if="c.passage"> · {{ c.passage.faction }} · {{ c.passage.role }}</template
              ><template v-if="challenges.has(c.id)"> · Challenging {{ challenges.get(c.id) }}</template
              >{{ c.offlineVoyage ? ' · under way, offline' : c.away ? ' · Away' : ''
              }}{{ c.hailing ? ' · Hailing you' : '' }}</small
            >
            <small v-if="friendly('Merchants') && carriesNews(c, book)" class="fresh"
              >News for you · left {{ c.passage!.from }} {{ since(c.passage!.departedAt!, ship.utcMs) }}</small
            >
          </button>
        </nav>
        <p v-if="!contacts.length">
          {{ filter === 'All' ? 'No other ships' : 'No ' + filter.toLowerCase() }} in sight.
        </p>
      </section>
      <section v-if="target" class="orders">
        <button class="back" @click="selected = null">‹ Ships in sight</button>
        <h3 ref="heading" tabindex="-1">{{ target.name }}</h3>
        <p>
          <strong v-if="target.passage">{{ target.passage.faction }} · {{ target.passage.role }} · </strong
          >{{ hull(target.hullId) }}
        </p>
        <p v-if="challenges.has(target.id)">Armed · Challenging {{ challenges.get(target.id) }}</p>
        <p v-if="target.passage && flag && !ally">Hostile · Refuses trade information</p>
        <p v-if="target.passage && ally">
          {{ target.passage.faction === 'Pirates' ? 'Patrol' : 'Passage' }} · {{ target.passage.from
          }}<TownPin v-if="places?.from" :id="places.from" /> → {{ target.passage.destination
          }}<TownPin v-if="places?.to" :id="places.to" />
        </p>
        <p>{{ target.speed.toFixed(1) }} kn · {{ Math.round(target.range) }} m away</p>
        <p v-if="target.patrol" role="status">
          {{ target.patrol === 'ally' ? 'This escort is defending you.' : 'This ship is in pursuit.' }} No signals
          during battle.
        </p>
        <div v-else class="actions">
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
          <button
            class="hail-order"
            :disabled="tooFar || target.away || busy || (target.kind === 'NPC' && !flag)"
            @click="greet"
          >
            {{
              target.hailing
                ? 'Return hail'
                : ally && target.passage?.faction === 'Merchants'
                  ? 'Hail for news'
                  : 'Hail'
            }}
          </button>
        </div>
        <p v-if="!target.patrol" role="status">
          {{
            target.away
              ? 'The captain is away.'
              : tooFar
                ? 'Come within 1,500 m to hail.'
                : report || 'Following ends when you take the helm or leave.'
          }}
        </p>
        <section v-if="card" class="price-card" aria-label="Prices heard" data-testid="hail-card">
          <header>
            <strong>Prices at {{ card.name }}</strong
            ><TownPin :id="card.port" />
            <small>{{ since(card.observedAt, ship.utcMs) }}</small>
          </header>
          <p>
            {{
              card.learned === 'known'
                ? 'Your market book already holds these prices, or newer ones.'
                : card.learned === 'new'
                  ? 'Added to your market book.'
                  : 'Your market book is up to date with this news.'
            }}
          </p>
          <table>
            <thead>
              <tr>
                <th scope="col">Good</th>
                <th scope="col">Buy</th>
                <th scope="col">Sell</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="g in card.goods" :key="g.id">
                <th scope="row">{{ g.name }}</th>
                <td>{{ g.buy === null ? 'residents' : price(g.buy) }}</td>
                <td>{{ price(g.sell) }}</td>
              </tr>
            </tbody>
          </table>
          <button type="button" @click="emit('show', card.port)">All prices on the chart</button>
        </section>
        <section v-if="invitation !== undefined" class="signals" aria-label="Practice duel">
          <h3>Practice duel</h3>
          <p v-if="invitation">{{ invitation }}</p>
          <template v-else>
            <p>
              Both captains must agree. Each {{ duel.roundsPerPair }} rounds use one powder keg and one shot crate.
              Unused open rounds expire. No prizes or lasting damage.
            </p>
            <button
              type="button"
              class="offer-duel"
              data-testid="duel-invite"
              :disabled="inviting || !ship.epoch"
              @click="emit('invite', target.id)"
            >
              {{ inviting ? 'Sending…' : 'Offer duel' }}
            </button>
            <p v-if="duelFailure && target.id === inviteTarget" role="alert">{{ duelFailure }}</p>
          </template>
        </section>
        <section
          v-if="target.kind === 'NPC' && standing && !target.patrol"
          class="signals"
          aria-label="Faction signals"
        >
          <h3>Faction signals</h3>
          <p v-if="wait">This ship will answer again in {{ wait }} s.</p>
          <template v-if="selectedOffer">
            <p>
              <strong>{{ selectedOffer.label }}</strong> · Earn {{ silver(selectedOffer.silverMinor) }}
            </p>
            <p>
              New fleet standing · {{ allegiance(selectedOffer.reputation) }} · {{ signed(selectedOffer.reputation) }}
            </p>
            <p v-if="selectedOffer.action === 'menace' && online && !guest && exposed">
              A convoy escort may give chase. Fight or sail clear. Hull damage lasts until repaired.
            </p>
            <div class="actions">
              <button :disabled="unavailable" @click="send">Confirm signal</button>
              <button @click="review = undefined">Cancel</button>
            </div>
          </template>
          <template v-else>
            <button
              v-for="offer in offers"
              :key="offer.action"
              :disabled="unavailable || (!offer.change && !offer.silverMinor)"
              @click="
                review = offer.action;
                notice = '';
              "
            >
              <strong>{{ offer.label }}</strong>
              <small>{{ signed(offer.change) }} reputation · {{ silver(offer.silverMinor) }}</small>
            </button>
          </template>
          <small v-if="!paidRemaining(standing, ship.utcMs)">Only reputation changes until midnight UTC.</small>
        </section>
      </section>
      <section v-else class="orders">
        <h3>Faction signals</h3>
        <p v-if="selected !== null" role="status">Ship out of sight.</p>
        <p>Choose an NPC here, or tap or right-click its ship at sea. Signal within 1,500 m.</p>
        <p>
          Your whole fleet shares one standing. It starts neutral at 0. Report pirates or signal safe passage to lean
          towards the Merchants. Demand tribute or sell a convoy route to lean towards the Pirates.
        </p>
        <p>
          At +{{ terms.member }} your fleet joins the Merchants, at −{{ terms.member }} the Pirates. At ±{{
            terms.trust
          }}
          they trust you and pay 5 silver for some signals.
        </p>
        <p>Six paid signals a day. Wait 30 seconds between signals and three minutes per ship.</p>
      </section>
    </div>
    <small v-if="guest">Guest reputation and silver last until you leave or reload.</small>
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
  width: min(52em, 95vw);
  max-height: 90dvh;
  box-sizing: border-box;
  font: inherit;
  overflow-wrap: anywhere;
}
dialog::backdrop {
  background: #04131f77;
}
header,
.actions,
.standing,
.filters {
  display: flex;
  align-items: center;
  gap: 0.45em;
  flex-wrap: wrap;
}
header,
.standing {
  justify-content: space-between;
}
.standing,
.notice {
  background: #0b212d;
  padding: 0.6em 0.8em;
  margin: 0.55em 0;
  border-left: 3px solid #ddb675;
}
.notice {
  color: #ffdd97;
}
.fleet {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 1.1em;
  margin-block: 0.8em;
}
h2,
h3 {
  font: 600 1.4em Georgia;
  color: #ffdd97;
  margin: 0.3em 0;
}
h3 {
  font-size: 1.16em;
}
p {
  line-height: 1.4;
  margin: 0.55em 0;
}
nav {
  display: grid;
  max-height: min(48dvh, 29em);
  overflow: auto;
  gap: 0.35em;
  margin-top: 0.6em;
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
.filters button {
  flex: auto;
  font-size: 0.92em;
}
nav button {
  display: grid;
  align-items: center;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0.15em 0.4em;
  text-align: left;
}
nav button small {
  grid-column: 1 / -1;
}
nav [data-faction='Pirates'] {
  border-left: 4px solid #f5987e;
  background: #562f31;
}
nav [data-faction='Merchants'] {
  border-left: 4px solid #89cdbf;
}
.hail-order:enabled {
  color: #102633;
  background: #ffdc95;
  font-weight: 650;
}
.fresh {
  color: #9fe5c3;
}
[aria-pressed='true'] .fresh {
  color: #14503a;
}
h3:focus {
  outline: none;
}
.price-card {
  margin: 0.7em 0;
  padding: 0.65em 0.8em 0.8em;
  border: 1px solid #ddb675;
  border-radius: 0.45em;
  background: #0b212d;
}
.price-card header {
  justify-content: flex-start;
}
.price-card header strong {
  font: 600 1.12em Georgia;
  color: #ffdd97;
}
.price-card header small {
  margin-left: auto;
}
.price-card p {
  margin: 0.25em 0 0.5em;
  color: #9fe5c3;
}
.price-card table {
  width: 100%;
  margin-bottom: 0.7em;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}
.price-card :is(th, td) {
  padding: 0.22em 0.3em;
  border-top: 1px solid #ba995f44;
  font-weight: 400;
  text-align: right;
}
.price-card th:first-child {
  text-align: left;
}
.range {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.signals {
  border-top: 1px solid #b9966177;
  padding-top: 0.45em;
}
.signals > button.offer-duel {
  background: #f7d696;
  color: #102633;
  font-weight: 650;
  align-items: center;
}
.signals > button {
  display: flex;
  flex-direction: column;
  text-align: left;
  width: 100%;
  margin: 0.45em 0;
  gap: 0.2em;
}
button:hover:enabled {
  border-color: #ffdd97;
  box-shadow: inset 0 0 0 1px #ffdd97;
}
button[aria-pressed='true'] {
  color: #102633;
  background: #ffdd97;
}
button:disabled {
  opacity: 0.65;
  cursor: default;
}
.back {
  display: none;
}
@media (max-width: 700px) {
  .fleet {
    display: block;
  }
  .back {
    display: block;
    margin-bottom: 0.7em;
  }
  .chosen .register {
    display: none;
  }
  nav {
    max-height: 38dvh;
  }
}
</style>
