<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import {
  contracts,
  contractKinds,
  contractPay,
  formatMoney,
  patrol,
  type ContractKind,
  type TradeLabSnapshot,
} from '@aos/trade-lab';
import type { LabHandle } from './lab';
import type { LabState } from './state';
import { notices, contractDestinations, contractObjective } from './contractView';
import ContractPrint from './ContractPrint.vue';
import { nauticalDistance } from './navigationPresentation';
import { routeDistance } from './route';

const props = defineProps<{ state: LabState; trade: TradeLabSnapshot; lab: () => LabHandle | null }>();
const emit = defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement | null>(null);
const log = computed(() => props.trade.contracts);
const selected = ref<ContractKind>(log.value.active?.kind ?? 'rescue');
const job = computed(() => log.value.active);
const here = computed(() => job.value?.kind === selected.value);
const premium = (kind: ContractKind) => (job.value?.kind === kind ? !!job.value.premium : log.value.featured === kind);
const fee = (kind: ContractKind) => money(contractPay(kind, false, premium(kind)));
const plan = computed(() => contracts[selected.value]);
const notice = computed(() => notices[selected.value]);
const issuer = computed(() =>
  log.value.canBrowse
    ? props.trade.docked?.settlementId === 'velastra'
      ? 'The Copper Gull'
      : 'The Salt Bell'
    : 'Captain’s log',
);
const route = computed(() => {
  const lab = props.lab();
  return lab ? contractDestinations(selected.value, props.trade, lab.tradeData, props.state.ship.pos) : [];
});
const money = (n: number) => formatMoney(n, props.lab()!.tradeData.currency);
const blocked = computed(() => {
  if (props.trade.fishing.cast) return 'Haul the nets before changing contracts.';
  if (job.value && !here.value) {
    const action = log.value.canAbandon ? 'Finish or release' : 'Finish';
    return action + ' “' + contracts[job.value.kind].title + '” before taking another contract.';
  }
  return '';
});
const huntWarning = computed(() => {
  if (selected.value !== 'warrant' || (here.value && log.value.ready)) return '';
  if (props.trade.patrol.hull < patrol.minimumHull)
    return 'Repair your hull to ' + patrol.minimumHull + ' or more before pursuing the Kestrel.';
  if (props.trade.patrol.cooldownSec) return 'The raider returns in ' + props.trade.patrol.cooldownSec + ' seconds.';
  return '';
});
const ask = ref(false),
  refusal = ref('');
const isMarked = computed(
  () =>
    (!!props.state.ship.waypoint && props.state.ship.route?.pauseReason !== 'Arrived') ||
    !!props.state.ship.followingMerchant,
);
const canMark = computed(
  () =>
    !!route.value[0] &&
    !props.state.ship.anchor &&
    !isMarked.value &&
    !huntWarning.value &&
    !(props.trade.docked && props.trade.docked.settlementId === route.value[0].port) &&
    routeDistance(props.state.ship.pos, route.value[0].pos) > 45 &&
    !props.trade.fishing.cast,
);
function select(k: ContractKind) {
  selected.value = k;
  ask.value = false;
  refusal.value = '';
}
function issue(action: 'accept' | 'abandon' | 'deliver', sail = false) {
  const lab = props.lab();
  if (!lab) return;
  const id = log.value.nextId;
  const next = route.value[0];
  const result = lab.contract(action === 'accept' ? { action, id, kind: selected.value } : { action, id });
  if (!result.ok) {
    refusal.value = result.reason;
    return;
  }
  if (sail && next) lab.plotContract(next);
  dialog.value?.close();
}
onMounted(() => dialog.value?.showModal());
</script>
<template>
  <dialog
    ref="dialog"
    class="book"
    :class="{ signed: !log.canBrowse }"
    aria-labelledby="book-title"
    @close="emit('close')"
  >
    <header>
      <div>
        <small>{{ issuer }}</small>
        <h2 id="book-title">Ship’s contracts</h2>
      </div>
      <button type="button" class="close" autofocus aria-label="Close contracts" @click="dialog?.close()">×</button>
    </header>
    <div class="pages">
      <nav v-if="log.canBrowse" aria-label="Available contracts">
        <button
          v-for="(k, i) in contractKinds"
          :key="k"
          type="button"
          class="tab"
          :aria-pressed="selected === k"
          @click="select(k)"
        >
          <span class="numeral" aria-hidden="true">{{ ['I', 'II', 'III'][i] }}</span>
          <span class="choice"
            ><b>{{ notices[k].role }}<span v-if="premium(k)" class="star" aria-label="Premium"> ✦</span></b
            ><span>{{ job?.kind === k ? 'Active' : fee(k) }}</span></span
          >
          <span v-if="log.completed[k]" class="seal" :aria-label="log.completed[k] + ' completed'">✓</span>
        </button>
        <div class="record">
          <small>Voyages completed</small>
          <span v-for="k in contractKinds" :key="k"
            >{{ notices[k].role }} <b>{{ log.completed[k] }}</b></span
          >
          <p v-if="log.last">
            Last paid · {{ money(contractPay(log.last.kind, log.last.bonus, log.last.premium)) }}<br />{{
              contracts[log.last.kind].title
            }}
          </p>
        </div>
      </nav>
      <article v-if="log.canBrowse || here">
        <ContractPrint :kind="selected" />
        <div class="paper">
          <h3>{{ plan.title }}</h3>
          <div class="source">{{ notice.source }}</div>
          <p class="story">{{ notice.story }}</p>
          <p>{{ notice.task }}</p>
          <p v-if="here && job" class="objective">{{ contractObjective(job, trade) }}</p>
          <div v-else-if="route[0]" class="distance">
            {{ route[0].name }} <span>·</span> {{ nauticalDistance(routeDistance(state.ship.pos, route[0].pos))
            }}<template v-if="selected === 'catch'">
              · {{ route.length > 1 ? 'Either ground' : 'Fish running here' }}</template
            >
          </div>
          <div v-else-if="selected === 'catch'" class="distance">The banks are resting for now.</div>
          <div class="pay">
            <div class="fee">
              <b>{{ fee(selected) }}</b><span>+{{ plan.reputation }} merchant reputation</span>
            </div>
            <div v-if="premium(selected)" class="premium">
              ✦ Includes the {{ money(contracts.premiumMinor) }} daily premium
            </div>
            <div>
              <b>+{{ money(plan.bonusMinor) }}</b> · {{ notice.bonus }}
            </div>
          </div>
          <p v-if="log.canAccept" class="limit">You can take one contract at a time.</p>
          <p v-if="blocked || refusal || huntWarning" class="refusal" role="status">
            {{ refusal || blocked || huntWarning }}
          </p>
          <div class="actions">
            <template v-if="log.canAccept">
              <button type="button" :class="{ primary: !canMark }" :disabled="!!blocked" @click="issue('accept')">
                Accept contract
              </button>
              <button v-if="canMark" type="button" class="primary" :disabled="!!blocked" @click="issue('accept', true)">
                Accept &amp; plot course
              </button>
            </template>
            <button v-else-if="job && !here" type="button" @click="select(job.kind)">View active contract</button>
            <template v-else-if="ask">
              <span>Leave without pay?{{ log.canBrowse ? '' : ' Visit a tavern to take another job.' }}</span>
              <button type="button" @click="ask = false">Keep job</button>
              <button type="button" @click="issue('abandon')">Confirm release</button>
            </template>
            <template v-else>
              <button v-if="log.canAbandon" type="button" :disabled="!!trade.fishing.cast" @click="ask = true">
                Release contract
              </button>
              <button v-if="log.atDestination" type="button" class="primary" @click="issue('deliver')">
                Deliver now
              </button>
              <button v-else type="button" class="primary" @click="dialog?.close()">
                {{ state.ui.ashore ? 'Back to the square' : 'Return to helm' }}
              </button>
            </template>
          </div>
        </div>
      </article>
    </div>
    <footer>
      <span>{{ log.completed.rescue + log.completed.catch + log.completed.warrant }} completed</span
      ><span v-if="log.last"
        >Last payment · {{ money(contractPay(log.last.kind, log.last.bonus, log.last.premium)) }}</span
      >
    </footer>
  </dialog>
</template>
<style scoped>
.book {
  --paper: #f4e3bf;
  --ink: #172e37;
  --rule: #92734380;
  width: min(var(--safe-width) * 0.94, 51rem);
  padding: 0;
  box-sizing: border-box;
  max-width: none;
  max-height: calc(var(--safe-height) - 1.8rem);
  margin: auto;
  pointer-events: auto;
  color: #f8eaca;
  background: #142b36;
  border: 1px solid #d5b875;
  border-radius: 0.5em;
  box-shadow:
    0 12px 70px #0008,
    0 0 0 3px #0f2730;
  font:
    1.04em/1.43 system-ui,
    sans-serif;
  overscroll-behavior: contain;
}
.book::backdrop {
  background: #031019a6;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.89em 1.35em;
  border-bottom: 1px solid #bd975d;
  background: linear-gradient(110deg, #133545, #112731);
}
h2,
h3,
p {
  margin: 0;
}
h2,
h3 {
  font:
    600 1.78em/1.16 Georgia,
    serif;
}
h2 {
  font-weight: 500;
  letter-spacing: 0.007em;
}
small {
  display: block;
  color: #eac48b;
  font:
    600 0.71em/1.6 system-ui,
    sans-serif;
  letter-spacing: 0.16em;
  text-transform: uppercase;
}
.book .close {
  background: transparent;
  border-color: #a99166b3;
  border-radius: 50%;
  font:
    1.65em/1 Georgia,
    serif;
  width: 40px;
  height: 40px;
  padding: 0;
  color: #f2d293;
}
.pages {
  display: grid;
  grid-template-columns: 29% 1fr;
}
.book.signed {
  width: min(var(--safe-width) * 0.96, 36rem);
}
.signed .pages {
  display: block;
}
nav {
  display: flex;
  flex-direction: column;
  background: linear-gradient(90deg, transparent 90%, #06181e66);
}
.book .tab {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.8em;
  width: 100%;
  padding: 1.23em 1em;
  color: var(--hud-ink);
  text-align: left;
  background: transparent;
  border: 0;
  border-bottom: 1px solid #a68e5f66;
  border-radius: 0;
}
.book .tab[aria-pressed='true'] {
  color: var(--paper);
  background: linear-gradient(95deg, #275059, #1d414d);
  box-shadow: inset 4px 0 #e7b271;
}
.book .tab:hover {
  background: #29505d;
}
.numeral {
  font:
    italic 1.1em Georgia,
    serif;
  min-width: 1.5em;
  color: #d7b279;
  text-align: center;
}
.choice {
  display: grid;
  gap: 0.13em;
}
.choice b {
  font:
    600 1.23em/1.2 Georgia,
    serif;
}
.choice span {
  font-size: 0.87em;
  color: #e8c590;
}
.choice .star {
  color: #ffd277;
}
.premium {
  color: #79451a;
  font-weight: 650;
}
.seal {
  margin-left: auto;
  border: 1px solid #80bca2;
  border-radius: 50%;
  width: 1.4em;
  line-height: 1.4em;
  text-align: center;
  color: #b1e1be;
}
.record {
  display: grid;
  gap: 0.35em;
  color: #d2ddd9;
  padding: 2em 1.36em 1.3em;
  font-size: 0.91em;
}
.record small {
  font-size: 0.79em;
  margin-bottom: 0.3em;
}
.record span {
  display: flex;
  justify-content: space-between;
}
.record p {
  font-size: 0.96em;
  margin-top: 0.7em;
  border-top: 1px solid #a68e5f66;
  padding-top: 0.83em;
  color: #eac48b;
}
article {
  min-width: 0;
  background:
    linear-gradient(90deg, #7a4c2114, transparent 10%), radial-gradient(ellipse at 42% 42%, #fff5dc, transparent 80%),
    var(--paper);
  color: var(--ink);
}
.paper {
  padding: 1.14em 1.6em 1.3em;
}
.source,
.distance {
  color: #654a2d;
  font-size: 0.87em;
  font-weight: 600;
  margin-top: 0.32em;
}
.distance {
  margin: 0.65em 0;
  letter-spacing: 0.01em;
}
.story {
  font:
    italic 1.13em/1.36 Georgia,
    serif;
  color: #3e504d;
  margin: 0.8em 0;
}
.pay {
  border-block: 1px solid var(--rule);
  padding: 0.76em 0;
  margin: 0.92em 0;
  display: grid;
  gap: 0.31em;
  font-size: 0.92em;
}
.fee,
.actions,
footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.4em;
  flex-wrap: wrap;
}
.fee b {
  font:
    700 1.34em Georgia,
    serif;
  color: #7a381d;
}
.pay b {
  white-space: nowrap;
}
.actions {
  justify-content: flex-end;
  gap: 0.55em;
}
.book .actions button {
  min-height: 43px;
  background: transparent;
  color: var(--ink);
  border-color: #72542c99;
  padding: 0.55em 0.9em;
  font-size: 0.95em;
  font-weight: 650;
}
.book .actions .primary {
  background: #144954;
  color: #fff4d8;
  border-color: #113743;
}
.book .actions button:hover:not(:disabled) {
  background: #28636b;
  color: white;
}
.book .actions button:disabled {
  opacity: 0.64;
  color: var(--ink);
  background: #d6c6a9;
}
.book .actions button:focus-visible {
  outline-color: #884826;
}
.limit {
  color: #3e504d;
  font-size: 0.9em;
  margin-bottom: 0.7em;
}
.refusal,
.objective {
  color: #85321e;
  font-weight: 600;
  margin: 0.55em 0;
}
.objective {
  color: #165847;
}
footer {
  display: none;
}
@media (max-width: 680px) {
  .book {
    width: min(var(--safe-width) * 0.96, 34rem);
    font-size: max(13px, 1em);
  }
  .pages {
    display: block;
  }
  header {
    padding: 0.68em 1em;
  }
  h2,
  h3 {
    font-size: 1.56em;
  }
  nav {
    flex-direction: row;
  }
  .book .tab {
    display: block;
    text-align: center;
    padding: 0.81em 0 0.76em;
  }
  .book .tab[aria-pressed='true'] {
    box-shadow: inset 0 -3px #e7b271;
  }
  .choice b {
    font-size: 1.04em;
  }
  .choice span {
    font-size: 0.8em;
  }
  .numeral,
  .record {
    display: none;
  }
  .seal {
    position: absolute;
    top: 3px;
    right: 4px;
    font-size: 0.66em;
  }
  .paper {
    padding: 1em 1.15em;
  }
  .actions {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(10.2em, 1fr));
  }
  .book .actions button {
    padding-inline: 0.4em;
    font-size: 0.92em;
  }
  footer {
    display: flex;
    padding: 0.6em 1em;
    color: #f2d293;
    font-size: 0.83em;
  }
}
@media (max-height: 560px) {
  .print {
    display: none;
  }
  header {
    padding: 0.47em 1em;
  }
  .paper {
    padding: 1em 1.3em;
  }
  .story {
    margin: 0.46em 0;
  }
  h2,
  h3 {
    font-size: 1.4em;
  }
}
</style>
