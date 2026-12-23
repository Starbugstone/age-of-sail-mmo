<script setup lang="ts">
import { computed } from 'vue';
import { useReportTime } from './reportTime';
import { cargoName, portName, type PortBulletin } from './portNews';
import { harbourTalk } from './harbourTalk';
import TownPin from './TownPin.vue';
import WeatherSource from './WeatherSource.vue';
const props = defineProps<{ news: PortBulletin; stormSource?: string; guest?: boolean }>();
const { age, expected } = useReportTime(() => props.news.issuedAt);
const talk = computed(() => harbourTalk(props.news));
</script>
<template>
  <section class="bulletin" aria-label="Harbour master's log" data-testid="harbour-log">
    <header>
      <strong>Harbour master · Inbound cargo</strong>
      <small>Issued {{ age(news.issuedAt) }}</small>
    </header>
    <p v-for="(warning, index) in news.storms" :key="warning.port" class="warning" data-testid="trade-storm">
      <strong>Storm off {{ portName(warning.port) }}</strong
      ><TownPin :id="warning.port" tone="paper" /> · {{ age(warning.observedAt) }}<br />
      {{ talk.storm(index) }}
      <small v-if="warning.attribution"
        >{{ warning.attribution.text }} · derived sea state ·
        <a :href="warning.attribution.licenceUrl" target="_blank" rel="noopener">{{ warning.attribution.licence }}</a>
      </small>
    </p>
    <p v-if="stormSource !== undefined" class="warning">
      <strong>Storm off {{ portName(news.port) }}</strong> · Check your passage time before taking on cargo.
      <WeatherSource :online="!!guest" :source="stormSource" :stale="false" />
    </p>
    <ul v-if="news.arrivals.length">
      <li v-for="cargo in news.arrivals" :key="cargo.good">
        <strong>{{ cargoName(cargo.good) }}</strong> · {{ cargo.ship }}
        <small>{{ expected(cargo.dueAt) }}</small>
      </li>
    </ul>
    <p v-else>{{ talk.quiet }}</p>
    <small v-if="news.arrivals.length">Estimates can change. Check the quay again before trading.</small>
    <p v-if="news.overdue" class="warning" data-testid="overdue-merchant">
      <strong>Overdue · {{ news.overdue.ship }}</strong
      ><br />
      {{ talk.overdue(news.overdue, age(news.overdue.ordinaryDueAt)) }}
    </p>
    <p v-for="(r, index) in news.relief" :key="r.port" data-testid="relief-news">
      <strong>Relief reached {{ portName(r.port) }}</strong
      ><TownPin :id="r.port" tone="paper" />
      <small>{{ age(r.observedAt) }}</small>
      {{ talk.relief(r.good, index) }}
    </p>
  </section>
</template>
<style scoped>
.bulletin {
  border-block: 1px solid var(--m-line);
  padding: 0.8rem 0;
  margin: 0.8rem 0;
  overflow-wrap: anywhere;
}
header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: baseline;
  gap: 0.3rem;
}
strong {
  color: var(--m-title);
}
small {
  display: block;
  color: var(--m-dim);
}
ul {
  list-style: none;
  padding: 0;
  margin: 0.6rem 0;
}
li,
p {
  margin: 0.45rem 0;
}
.warning {
  padding-inline-start: 0.7rem;
  border-inline-start: 3px solid var(--m-bad);
}
a {
  color: inherit;
}
</style>
