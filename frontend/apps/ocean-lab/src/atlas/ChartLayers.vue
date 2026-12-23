<script setup lang="ts">
import type { ChartLayers as Layers } from './chart';

/** What the chart draws beyond the coast and the towns. One panel holds every choice. */
defineProps<{ hasGrounds: boolean; food: number; sites: number }>();
const layers = defineModel<Layers>({ required: true });
const emit = defineEmits<{ close: []; fishing: []; offshore: [] }>();
const set = (key: keyof Layers, event: Event) =>
  (layers.value = { ...layers.value, [key]: (event.target as HTMLInputElement).checked });
</script>
<template>
  <section class="layers" aria-label="Chart layers">
    <header>
      <strong>Show on the chart</strong>
      <button type="button" aria-label="Close layers" @click="emit('close')">×</button>
    </header>
    <label><input type="checkbox" :checked="layers.pins" @change="set('pins', $event)" /> Your pins</label>
    <label
      ><input type="checkbox" :checked="layers.prices" @change="set('prices', $event)" /> Known markets
      <span class="key"
        ><i style="background: #006247"></i>fresh<i style="background: #155187"></i>recent<i
          style="background: #914910"
        ></i
        >old<i style="background: #792d48"></i>stale</span
      ></label
    >
    <label
      ><input type="checkbox" :checked="layers.food" @change="set('food', $event)" /> Food shortages
      <small>{{ food }} reported</small></label
    >
    <label v-if="hasGrounds"
      ><input type="checkbox" :checked="layers.fishing" @change="set('fishing', $event)" /> Fishing grounds</label
    >
    <div v-if="hasGrounds" class="grounds-key">
      <span v-if="layers.fishing" class="fish-legend" aria-label="Fishing ground legend">
        <i class="reef">Reef · anchor</i><i class="shoal">Shoal · heave to</i><i class="bank">Bank · anchor</i
        ><i class="lane">Trolling · 2+ kn</i><i class="lamp">Lamp · night</i>
      </span>
      <button type="button" @click="emit('fishing')">Nearest ground</button>
      <button type="button" @click="emit('offshore')">Nearest offshore</button>
    </div>
    <label
      ><input type="checkbox" :checked="layers.sights" @change="set('sights', $event)" /> Lights and landmarks
      <small>zoom in</small></label
    >
    <label><input type="checkbox" :checked="layers.ships" @change="set('ships', $event)" /> Ships in sight</label>
    <label><input type="checkbox" :checked="layers.goal" @change="set('goal', $event)" /> Your goal</label>
    <label><input type="checkbox" :checked="layers.villages" @change="set('villages', $event)" /> Villages only</label>
    <label
      ><input type="checkbox" :checked="layers.sites" @change="set('sites', $event)" /> Shore sites
      <small>{{ sites }} empty landings, zoom in</small></label
    >
  </section>
</template>
<style scoped>
.layers {
  position: absolute;
  right: 0.6em;
  bottom: 4em;
  z-index: 3;
  display: grid;
  gap: 0.15em;
  box-sizing: border-box;
  width: min(21em, 100% - 1.2em);
  max-height: calc(100% - 5em);
  overflow: auto;
  padding: 0.6em 0.8em 0.8em;
  border-radius: 8px;
  background: var(--m-panel);
  box-shadow: var(--m-frame);
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
strong {
  font: 600 1.1em var(--m-serif);
  color: var(--m-title);
}
label {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.2em 0.5em;
  min-height: 34px;
  cursor: pointer;
}
input {
  width: 1.15em;
  height: 1.15em;
  margin: 0;
  accent-color: #eec475;
}
small,
.key {
  font-size: 0.84em;
  color: var(--m-dim);
}
.key {
  display: inline-flex;
  align-items: center;
  gap: 0.3em;
}
.key i {
  width: 0.75em;
  height: 0.75em;
  margin-left: 0.3em;
  border: 1px solid #fff4ce;
  border-radius: 50%;
}
.grounds-key {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35em;
  margin: 0 0 0.3em 1.65em;
}
.fish-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3em;
}
.fish-legend i {
  padding: 1px 8px;
  border: 1px solid #fff4ceaa;
  border-radius: 10px;
  color: #fff4ce;
  font: 600 0.8em system-ui;
}
.reef {
  background: #075858;
}
.shoal {
  background: #0c6270;
}
.bank {
  background: #7c5218;
}
.lane {
  background: #14694d;
}
.lamp {
  background: #39347d;
}
button {
  min-height: 34px;
  padding: 0.2em 0.6em;
  border: 1px solid var(--m-brass);
  border-radius: 6px;
  background: var(--m-raised);
  color: var(--m-title);
  font: inherit;
  cursor: pointer;
}
button:is(:hover, :focus-visible) {
  background: var(--m-gold);
  color: var(--m-ink);
}
header button {
  width: 34px;
  padding: 0;
  font-size: 1.2em;
}
@media (pointer: coarse) {
  label,
  button {
    min-height: 44px;
  }
}
</style>
