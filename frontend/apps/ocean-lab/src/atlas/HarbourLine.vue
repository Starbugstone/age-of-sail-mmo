<script setup lang="ts">
import { useReportTime } from './reportTime';
import { portName, type PortBulletin } from './portNews';
import TownPin from './TownPin.vue';
import { harbourTalk } from './harbourTalk';
const props = defineProps<{ news: PortBulletin }>();
const { age, expected } = useReportTime(() => props.news.issuedAt);
</script>
<template>
  <div v-if="news.storms[0]">Storm warning · See the harbour log at the tavern</div>
  <div v-else-if="news.arrivals[0]" data-testid="harbour-delivery">
    Harbour master · {{ harbourTalk(news).inbound(news.arrivals[0].good) }} · {{ expected(news.arrivals[0].dueAt) }}
  </div>
  <div v-else-if="news.relief[0]">
    Relief reached {{ portName(news.relief[0].port) }}<TownPin :id="news.relief[0].port" /> ·
    {{ age(news.relief[0].observedAt) }}
  </div>
</template>
