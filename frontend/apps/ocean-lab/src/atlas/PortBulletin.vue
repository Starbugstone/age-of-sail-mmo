<script setup lang="ts">
import { useReportTime } from './reportTime';
import { cargoName, portName, type PortBulletin } from './portNews';
import { traffic } from '@shared/data/economy/rumours.json';
import WeatherSource from './WeatherSource.vue';
const props = defineProps<{ news: PortBulletin; stormSource?: string; guest?: boolean }>();
const { age, expected } = useReportTime(() => props.news.issuedAt);
</script>
<template>
  <section class="bulletin" aria-label="Harbour master's log" data-testid="harbour-log">
    <header>
      <strong>Harbour master · Inbound cargo</strong>
      <small>Issued {{ age(news.issuedAt) }}</small>
    </header>
    <p v-for="warning in news.storms" :key="warning.port" class="warning" data-testid="trade-storm">
      <strong>Storm off {{ portName(warning.port) }}</strong> · {{ age(warning.observedAt) }}<br />
      Traders heave to in the storm. Fishing boats stay in port. Check the weather before sailing.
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
    <p v-else>No inbound cargo confirmed for the next {{ traffic.hours }} hours.</p>
    <small v-if="news.arrivals.length">Estimates can change. Check the quay again before trading.</small>
    <p v-if="news.overdue" class="warning" data-testid="overdue-merchant">
      <strong>Overdue · {{ news.overdue.ship }}</strong
      ><br />
      “We expected the {{ cargoName(news.overdue.good).toLowerCase() }} {{ age(news.overdue.ordinaryDueAt) }} in
      ordinary sailing weather. {{ news.overdue.held ? 'They’re hove to.' : 'They’re still on the way.' }}”
    </p>
    <p v-for="r in news.relief" :key="r.port" data-testid="relief-news">
      <strong>Relief reached {{ portName(r.port) }}</strong>
      <small>{{ age(r.observedAt) }}</small>
      A delivery of {{ cargoName(r.good).toLowerCase() }} lifted the shortage. Check for newer reports before loading.
    </p>
  </section>
</template>
<style scoped>
.bulletin {
  border-block: 1px solid #b9966188;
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
  color: #ffda98;
}
small {
  display: block;
  color: #dfcfaf;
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
  border-inline-start: 3px solid #eca577;
}
a {
  color: inherit;
}
</style>
