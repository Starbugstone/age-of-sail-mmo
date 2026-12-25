<script setup lang="ts">
/** The captain, the ship and how both are doing. Plain values only, so it redraws when one changes. */
import { computed } from 'vue';
import { UiIcon } from '@aos/ui';
import type { SailPlan } from '@aos/contracts';
import CaptainPortrait from './CaptainPortrait.vue';
import { cargoCapacityKg } from './markets';
import { maxHull } from './repairs';
import type { CaptainLook } from '../port/appearance';

const props = defineProps<{
  look: CaptainLook;
  name: string;
  /** What a calling has made of them. */
  title?: string;
  sea: string;
  hull: number;
  load: number;
  crew: string;
  sails: SailPlan;
}>();
const sound = computed(() => props.hull / maxHull);
const tonnes = computed(() => ((props.load * cargoCapacityKg) / 1000).toFixed(props.load ? 1 : 0));
const canvas = { furled: 0, reefed: 1, full: 2 };
</script>

<template>
  <section class="captain-plate" aria-label="Captain and ship">
    <div class="medallion"><CaptainPortrait :look="look" /></div>
    <div class="board">
      <strong>{{ name }}</strong>
      <small>{{ title ?? 'Merchant brig' }} · {{ sea }}</small>
      <div class="gauge hull" :class="{ hurt: sound < 0.6, bad: sound < 0.3 }">
        <UiIcon name="hull" /><span>Hull</span>
        <i><b :style="{ transform: `scaleX(${sound})` }"></b></i>
        <em>{{ hull }}</em>
      </div>
      <div class="gauge hold">
        <UiIcon name="cargo" /><span>Hold</span>
        <i><b :style="{ transform: `scaleX(${Math.min(1, load)})` }"></b></i>
        <em>{{ tonnes }} t</em>
      </div>
      <div class="watch">
        <span><UiIcon name="crew" />{{ crew }}</span>
        <span
          ><UiIcon name="sail" /><i v-for="n in 2" :key="n" class="reef" :class="{ set: canvas[sails] >= n }"></i>
          <span class="word">{{
            sails === 'full' ? 'Full sail' : sails === 'reefed' ? 'Reefed' : 'Furled'
          }}</span></span
        >
      </div>
    </div>
  </section>
</template>

<style scoped>
.captain-plate {
  display: flex;
  align-items: center;
  font: 13px/1.25 var(--m-sans);
  color: var(--m-text);
}
.medallion {
  position: relative;
  z-index: 1;
  flex: none;
  box-sizing: border-box;
  width: 98px;
  height: 98px;
  margin-right: -22px;
  padding: 6px;
  border-radius: 50%;
  background: var(--m-bezel);
  box-shadow:
    0 0 0 1px #0b0603,
    inset 0 0 0 1px #fff0c480,
    0 4px 14px #0009;
}
.medallion::after {
  content: '';
  position: absolute;
  inset: 5px;
  border-radius: 50%;
  box-shadow:
    inset 0 0 0 2px #1a0f07,
    inset 0 3px 9px #000a;
}
.board {
  box-sizing: border-box;
  width: 236px;
  padding: 7px 12px 8px 32px;
  border-radius: 0 8px 8px 0;
  background: var(--m-panel);
  box-shadow: var(--m-frame);
}
strong {
  display: block;
  overflow: hidden;
  color: var(--m-title);
  font: 600 16px/1.25 var(--m-serif);
  white-space: nowrap;
  text-overflow: ellipsis;
}
small {
  display: block;
  margin-bottom: 4px;
  color: var(--m-dim);
  font-size: 12px;
}
.gauge {
  --icon: 13px;
  display: grid;
  grid-template-columns: 13px 2.4em 1fr 3.2em;
  align-items: center;
  gap: 5px;
  height: 17px;
  color: var(--m-title);
}
.gauge span {
  color: var(--m-text);
}
.gauge > i {
  height: 9px;
  overflow: hidden;
  border: 1px solid #7d5c2c;
  border-radius: 5px;
  background: #0a0604;
}
.gauge b {
  display: block;
  height: 100%;
  border-radius: 4px;
  background: linear-gradient(#bfe6a0, #6da55b 45%, #467a43);
  transform-origin: 0 50%;
  transition: transform 0.18s ease-out;
}
.gauge.hold b {
  background: linear-gradient(#ffe2a0, #d79e46 45%, #a5702c);
}
.gauge.hurt b {
  background: linear-gradient(#ffd18a, #dd8f3a 45%, #a65f22);
}
.gauge.bad b {
  background: linear-gradient(#ffa28c, #c8432f 45%, #8a2419);
}
.gauge em {
  font-style: normal;
  font-weight: 700;
  text-align: right;
}
.watch {
  --icon: 13px;
  display: flex;
  justify-content: space-between;
  margin-top: 3px;
  color: var(--m-dim);
  font-size: 12px;
}
.watch > span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.watch .ui-icon {
  color: var(--m-title);
}
.reef {
  width: 9px;
  height: 9px;
  border: 1px solid var(--m-brass);
  border-radius: 2px 7px 2px 2px;
}
.reef.set {
  background: #f8ecd3;
}
@media (prefers-reduced-motion: reduce) {
  .gauge b {
    transition: none;
  }
}
</style>
