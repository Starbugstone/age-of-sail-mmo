<script setup lang="ts">
/** What a mission brought, one line for each thing: a drawn sign, the amount and where to find it. */
import { computed } from 'vue';
import type { Gain } from './rewards';

const props = defineProps<{ gains: readonly Gain[] }>();
const signs: Record<Gain['kind'], string> = {
  silver: 'M9 5a5 5 0 1 0 .01 0ZM15.500 10.200a5 5 0 1 1-4.600 8.200',
  goods: 'M4 8.500 12 5l8 3.500v8L12 20l-8-3.500ZM4 8.500l8 3.500 8-3.500M12 12v8',
  renown: 'm12 4 2.400 5.200 5.600.6-4.200 3.800 1.200 5.600-5-2.900-5 2.900 1.200-5.600L4 9.800l5.600-.6Z',
  standing: 'M6 21V3.500M6 4.500c5-2.500 7 2 13 0v8c-6 2-8-2.500-13 0',
  skill: 'M4 18.500h16M6 18.500V13h3v5.500M10.500 18.500V9.500h3v9M15 18.500V5.500h3v13',
  title: 'M4 9.500h16v5H4ZM4 9.500 2 7v10l2-2.500M20 9.500 22 7v10l-2-2.500',
  friend:
    'M8 5a3 3 0 1 0 .01 0M16 5a3 3 0 1 0 .01 0M2.500 19c0-4 2-6 5.500-6s5.500 2 5.500 6M13.500 13.700c4.500-2 8 .3 8 5.300',
  ornament: 'M12 3.500 14 9h5.500l-4.500 3.500 1.700 5.700L12 14.800l-4.700 3.400L9 12.500 4.500 9H10Z',
  regard: 'M4 5h16v10.500h-9L6.500 20v-4.500H4Z',
};
/** What it brought goes before what it cost. */
const rows = computed(() => [...props.gains.filter((g) => !g.loss), ...props.gains.filter((g) => g.loss)]);
</script>

<template>
  <ul class="brought">
    <li v-for="g in rows" :key="g.what" :class="{ loss: g.loss }" :data-gain="g.kind">
      <span class="sign" aria-hidden="true"
        ><svg viewBox="0 0 24 24"><path :d="signs[g.kind]" /></svg
      ></span>
      <span
        ><b>{{ g.what }}</b> <small>{{ g.where }}</small></span
      >
    </li>
  </ul>
</template>

<style scoped>
.brought {
  display: grid;
  gap: 0.45em;
  margin: 0;
  padding: 0;
  list-style: none;
}
li {
  display: flex;
  align-items: center;
  gap: 0.7em;
  min-width: 0;
}
.sign {
  flex: none;
  display: grid;
  place-items: center;
  width: 2.3em;
  height: 2.3em;
  border: 1px solid #97692b;
  border-radius: 50%;
  background: radial-gradient(circle at 36% 30%, #fff0c4, #e2b45f 62%, #b98436);
  color: #4a2a10;
}
.loss .sign {
  border-color: #7a5320;
  background: #e2d0a6;
  color: #7a1f10;
}
svg {
  width: 1.5em;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
b {
  display: block;
  color: #1d5a32;
  font: 600 1.2em/1.2 var(--m-serif, Georgia, serif);
}
.loss b {
  color: #7a1f10;
}
small {
  display: block;
  color: #5b452c;
  font-size: 0.93em;
  line-height: 1.3;
}
</style>
