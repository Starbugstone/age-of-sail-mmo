<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import { starterLook, wardrobe, type CaptainLook } from '../port/appearance';
import type { CaptainBoot } from './captainBoot';

const props = defineProps<{ boot: CaptainBoot }>();
const s = props.boot.state;
const look = ref<CaptainLook>({ ...starterLook });
const alert = ref<HTMLElement | null>(null);
const slots = { skin: 'Skin tone', hair: 'Hair', coat: 'Coat', sash: 'Sash' } as const;
const toggles = { hat: 'Tricorne', beard: 'Beard', queue: 'Ponytail' } as const;

watch(
  () => s.feedback,
  (feedback) => {
    if (feedback) void nextTick(() => alert.value?.focus());
  },
);

const setSail = () => props.boot.commission({ ...look.value });
</script>

<template>
  <main class="door door-sea" aria-labelledby="commission-title">
    <section class="door-card door-fade commission">
      <h1 class="door-title">Maestrale</h1>
      <h2 id="commission-title">Commission your captain</h2>
      <p>
        Captain <strong data-testid="commission-name">{{ s.name }}</strong> sails under your account name. Choose how
        your captain looks; you can change it later at the tailor ashore.
      </p>
      <p class="door-notice">
        Progress from the offline demo stays in that browser and does not carry into the online game.
      </p>
      <div v-if="s.feedback" ref="alert" class="door-alert" role="alert" tabindex="-1">{{ s.feedback.message }}</div>
      <form novalidate @submit.prevent="setSail">
        <fieldset v-for="(label, slot) in slots" :key="slot" class="slot">
          <legend>
            {{ label }}: <b>{{ look[slot] }}</b>
          </legend>
          <label v-for="(tint, name) in wardrobe[slot]" :key="name" class="swatch">
            <input v-model="look[slot]" type="radio" :name="slot" :value="name" />
            <span class="chip" :style="{ background: tint }" aria-hidden="true"></span>
            {{ name }}
          </label>
        </fieldset>
        <fieldset class="slot">
          <legend>Details</legend>
          <label v-for="(label, key) in toggles" :key="key" class="swatch">
            <input v-model="look[key]" type="checkbox" />
            {{ label }}
          </label>
        </fieldset>
        <button type="submit" class="primary" :disabled="s.busy">{{ s.busy ? 'Commissioning…' : 'Set sail' }}</button>
      </form>
    </section>
  </main>
</template>

<style scoped>
.commission {
  width: min(100%, 34rem);
}
.slot {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem 0.5rem;
  margin: 0;
  padding: 0.4rem 0.6rem 0.6rem;
  border: 1px solid #dcb27755;
  border-radius: 0.35em;
}
.slot legend {
  padding: 0 0.3rem;
  font-weight: 600;
}
.door .swatch {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  min-height: 44px;
  padding: 0 0.55rem 0 0.35rem;
  font-weight: 400;
  border: 1px solid transparent;
  border-radius: 0.35em;
  cursor: pointer;
}
.door .swatch:has(input:checked) {
  border-color: var(--door-gold);
  background: #263d4c;
}
.swatch input {
  width: 1.1rem;
  height: 1.1rem;
  min-height: 0;
  margin: 0;
  accent-color: #e6bb72;
}
.chip {
  display: inline-block;
  width: 1.2rem;
  height: 1.2rem;
  border: 1px solid #f7ebd8aa;
  border-radius: 50%;
}
</style>
