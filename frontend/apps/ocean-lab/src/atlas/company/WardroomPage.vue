<script setup lang="ts">
/**
 * The wardroom, a page of the captain's log (docs/ships-company.md): who has a berth, what each does
 * for the ship now and asks for it, who waits in this port, and where the others were heard of.
 */
import { computed, nextTick, onMounted, ref, useTemplateRef } from 'vue';
import type { Vec2 } from '@aos/contracts';
import type { Town } from '../chart';
import { renown, type LogState } from '../captainLog/logRules';
import { towns } from '../directory';
import { portRange } from '../portSearch';
import { silver } from '../tradeDesk';
import OfficerCard from './OfficerCard.vue';
import OfficerFace from './OfficerFace.vue';
import { ashore, closedBerths, due, growth, idle, learns, nearestTavern, type Watch } from './duty';
import {
  berths,
  hireProblem,
  level,
  mayChoose,
  officerById,
  signFee,
  terms,
  wages,
  type Company,
  type OfficerId,
} from './companyRules';
import type { CompanyOrder } from './soloCompany';

const props = defineProps<{
  company: Company;
  log: LogState;
  ship: Watch;
  /** The town she lies in. Orders about officers are given there. */
  port?: Town;
  sharedGuest: boolean;
  /** Whose terms the captain asked to hear. */
  meeting?: OfficerId;
  sending: boolean;
  failure?: string;
}>();
const emit = defineEmits<{ order: [CompanyOrder]; course: [Vec2] }>();

const points = computed(() => renown(props.log));
const crew = computed(() =>
  props.company.crew.map((id) => ({
    id,
    officer: officerById.get(id)!,
    idle: idle(props.company, id, props.ship, props.sharedGuest),
    growth: growth(props.company, id),
    choosing: mayChoose(props.company, id),
  })),
);
const free = computed(() => Math.max(0, berths(points.value) - crew.value.length));
const closed = computed(() => closedBerths(points.value));
const others = computed(() => ashore(props.company, props.log, props.port?.id));
/** One who served before also signs on again at any great port. */
const waiting = computed(() => {
  const back =
    props.port?.rank === terms.greatPortRank
      ? others.value.known.filter((o) => props.company.xp[o.id] !== undefined)
      : [];
  return [...others.value.here, ...back];
});
const known = computed(() =>
  others.value.known
    .filter((o) => !waiting.value.includes(o))
    .map((o) => ({ ...o, at: nearestTavern(o, props.ship.pos) })),
);
const refusal = (id: OfficerId) =>
  props.port ? hireProblem(props.company, id, props.port.id, props.port.rank, points.value) : '';
const lastPort = computed(() => towns.find((t) => t.id === props.company.port)?.name);
const open = ref<OfficerId | undefined>(crew.value.find((c) => c.choosing)?.id);
const leaving = ref<OfficerId>();
const cards = useTemplateRef<HTMLElement[]>('cards');
// The book opens its dialog after this page is mounted.
onMounted(async () => {
  await nextTick();
  cards.value?.find((card) => card.dataset.officer === props.meeting)?.scrollIntoView({ block: 'center' });
});

function order(action: CompanyOrder['action'], officer: OfficerId | '', total = 0, fork: 0 | 1 = 0) {
  leaving.value = undefined;
  emit('order', { action, officer, fork, total });
}
</script>

<template>
  <p v-if="failure" role="alert" class="note bad">{{ failure }}</p>
  <section v-if="crew.length || company.owed" class="pay" aria-label="Officers’ pay">
    <div>
      <span>Wages</span>
      <b>{{ silver(wages(company, 185200, true)) }}</b> <small>silver per 100 nmi</small>
    </div>
    <div>
      <span>{{ company.unpaid ? 'Owed' : 'Due at the next port' }}</span>
      <b>{{ silver(due(company, port?.pos ?? ship.pos)) }}</b>
      <small>{{ company.owed && !company.unpaid ? silver(company.owed) + ' of it in shares' : 'silver' }}</small>
    </div>
    <div v-if="company.paid && lastPort">
      <span>Last paid</span> <b>{{ silver(company.paid) }}</b> <small>in {{ lastPort }}</small>
    </div>
    <button
      v-if="company.unpaid"
      type="button"
      class="gold"
      :disabled="!port || sending"
      @click="order('pay', '', company.owed)"
    >
      {{ port ? 'Pay ' + silver(company.owed) + ' silver' : 'Pay in port' }}
    </button>
  </section>
  <p v-if="crew.some((c) => c.id === 'cook') && crew.length > 1" class="aside">
    With food in the hold at payday. Without it the cook saves nothing.
  </p>

  <h4 class="first">Aboard</h4>
  <p v-if="!crew.length" class="motto">
    {{
      free
        ? 'An empty chair and a clean glass. Officers wait in port taverns, and each asks something in return.'
        : 'Your first berth opens with your next rank. Until then you are the pilot, the cook and the cat.'
    }}
  </p>
  <ul class="officers">
    <li v-for="c in crew" :key="c.id">
      <OfficerCard :id="c.id" :company="company" aboard :idle="c.idle">
        <button
          type="button"
          class="more"
          :class="{ gold: c.choosing }"
          :aria-expanded="open === c.id"
          @click="open = open === c.id ? undefined : c.id"
        >
          {{ c.choosing ? 'Choose a speciality' : open === c.id ? 'Less' : 'More' }}
        </button>
        <div v-if="open === c.id" class="details">
          <p class="tale">{{ c.officer.story }}</p>
          <p class="tastes">Loves {{ c.officer.loves }}. Will not stand {{ c.officer.hates }}.</p>
          <div v-if="c.choosing" class="forks" role="group" :aria-label="'A speciality for ' + c.officer.name">
            <button
              v-for="(f, i) in c.officer.forks"
              :key="f.id"
              type="button"
              :disabled="!port || sending"
              @click="order('fork', c.id, 0, i as 0 | 1)"
            >
              <b>{{ f.name }}</b> <span>{{ f.text }}</span>
            </button>
            <small>{{ port ? 'One or the other, for good.' : 'Choose in port. One or the other, for good.' }}</small>
          </div>
          <template v-else-if="c.growth.next">
            <span class="bar thin" aria-hidden="true"
              ><span :style="{ width: c.growth.share * 100 + '%' }"></span
            ></span>
            <small>
              {{ c.growth.xp }} of {{ c.growth.next }} {{ learns[c.officer.grows] }} ·
              {{
                level(company, c.id) === 1
                  ? `then the wage falls by ${100 - terms.settledWagePercent}%`
                  : 'then a speciality'
              }}
            </small>
          </template>
          <div class="leave">
            <template v-if="leaving === c.id">
              <span>Signing on again costs {{ silver(signFee(company, c.id)) }} silver. What was learnt is kept.</span>
              <button type="button" :disabled="sending" @click="order('release', c.id)">Yes, put ashore</button>
              <button type="button" @click="leaving = undefined">Keep aboard</button>
            </template>
            <button v-else type="button" :disabled="!port" @click="leaving = c.id">
              {{ port ? 'Put ashore' : 'Put ashore · in port only' }}
            </button>
          </div>
        </div>
      </OfficerCard>
    </li>
    <li v-for="i in free" :key="'free' + i" class="berth">
      <span class="chair" aria-hidden="true"></span>
      <div><strong>A free berth</strong> <span>Someone in a tavern is waiting to be asked.</span></div>
    </li>
    <li v-if="closed[0]" class="berth closed">
      <span class="chair" aria-hidden="true"></span>
      <div>
        <strong>Opens at {{ closed[0].rank }}</strong> <span>{{ closed[0].more }} renown to go</span>
      </div>
    </li>
  </ul>
  <p v-if="closed.length > 1" class="aside">
    Later berths open at
    {{
      closed
        .slice(1)
        .map((b) => b.rank)
        .join(' and ')
    }}.
  </p>

  <template v-if="waiting.length">
    <h4>Waiting in {{ port!.name }}</h4>
    <ul class="officers">
      <li v-for="o in waiting" :key="o.id" ref="cards" :data-officer="o.id">
        <OfficerCard :id="o.id" :company="company">
          <p class="tale">{{ o.story }}</p>
          <div class="sign">
            <button
              type="button"
              :class="{ gold: !refusal(o.id) }"
              :disabled="!!refusal(o.id) || sending"
              :data-hire="o.id"
              @click="order('hire', o.id, signFee(company, o.id))"
            >
              Sign on · {{ silver(signFee(company, o.id)) }} silver
            </button>
            <small v-if="refusal(o.id)">{{ refusal(o.id) }}</small>
          </div>
        </OfficerCard>
      </li>
    </ul>
  </template>

  <template v-if="known.length">
    <h4>Met before</h4>
    <ul class="officers">
      <li v-for="o in known" :key="o.id">
        <OfficerCard :id="o.id" :company="company">
          <div class="sign">
            <button type="button" @click="emit('course', o.at.at)">
              Set course · {{ o.at.name }}, {{ portRange(o.at.range) }}
            </button>
          </div>
        </OfficerCard>
      </li>
    </ul>
  </template>

  <template v-if="others.rumours.length || others.unheard">
    <h4>Heard on the quays</h4>
    <ul class="rumours">
      <li v-for="r in others.rumours" :key="r.id">
        <OfficerFace :id="r.id" unknown /> <span>{{ r.text }}</span>
      </li>
    </ul>
    <p v-if="others.unheard" class="aside">
      {{ others.unheard }} more to hear of. Call at new ports, hail ships and look around.
    </p>
  </template>
</template>

<style scoped src="../captainLog/book.css"></style>
<style scoped>
h4.first {
  margin-top: 0.8em;
}
.aside {
  color: var(--soft);
  font-size: 0.88em;
}
.motto {
  margin-bottom: 0.8em;
}
.bad {
  color: var(--wax);
  font-weight: 700;
}
.pay {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.6em 0.4em;
}
.pay div {
  flex: 1 1 5.5em;
  display: grid;
  align-self: stretch;
  align-content: start;
  padding: 0.1em 0.7em;
  border-left: 3px solid #7a532066;
}
.pay span {
  color: var(--soft);
  font-size: 0.9em;
}
.pay b {
  color: #5f2413;
  font: 600 1.5em/1.15 var(--serif);
}
.officers,
.rumours {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(19rem, 100%), 1fr));
  align-items: start;
  gap: 0.9em;
  margin: 0;
  padding: 0;
  list-style: none;
}
.officers > li {
  display: grid;
}
.berth {
  grid-template-columns: 3.6rem minmax(0, 1fr);
  align-items: center;
  align-content: center;
  gap: 0.9em;
  min-height: 5.6rem;
  padding: 0.6em 0.8em;
  border: 1.5px dashed #7a532099;
}
.berth div {
  display: grid;
}
.berth span {
  color: var(--soft);
}
.chair {
  height: 4.3rem;
  border: 1.5px dashed #7a5320;
  border-radius: 50%;
}
.closed {
  border-color: #7a532055;
}
.closed .chair {
  border-style: solid;
  border-color: #7a532055;
  background: repeating-linear-gradient(125deg, #7a532030 0 1px, transparent 1px 5px);
}
.more {
  justify-self: start;
}
.details {
  display: grid;
  gap: 0.6em;
  padding-top: 0.6em;
  border-top: 1px solid var(--rule);
}
.tale {
  font: italic 1.04em/1.45 var(--serif);
}
.bar.thin {
  margin: 0.2em 0 0;
}
.forks {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.5em;
}
.forks button {
  display: grid;
  align-content: start;
  gap: 0.15em;
  padding: 0.6em 0.7em;
  font-weight: 400;
  text-align: left;
}
.forks small {
  grid-column: 1 / -1;
}
.sign,
.leave {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4em 0.7em;
}
button:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.rumours li {
  display: grid;
  grid-template-columns: 3.2rem minmax(0, 1fr);
  align-items: center;
  gap: 0.8em;
  font: italic 1.04em/1.4 var(--serif);
}
.aside {
  margin-top: 0.8em;
}
@media (max-width: 760px) {
  .sign button,
  .leave button,
  .more {
    min-height: 44px;
  }
}
</style>
