<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Commodity } from './markets';

/**
 * How many units of one good: steps, a typed number, a slider and quick picks. The order slip
 * (OrderSlip.vue) and an outpost's visit (OutpostVisit.vue) share it; styles are in tradeDesk.css.
 */
const props = defineProps<{
  good: Commodity;
  /** The number typed, or null while the field follows the suggestion. */
  text: string | number | null;
  suggested: number;
  /** The quantity those two mean: NaN when the text is not a whole number. */
  qty: number;
  max: number;
  picks: readonly { label: string; units: number; best?: true }[];
  /** Marked on the slider when it is not already an end of it. */
  best?: number | null;
}>();
const emit = defineEmits<{ set: [units: number]; typed: [text: string]; settle: [] }>();
const valid = computed(() => props.qty >= 1 && props.qty <= props.max);
const tick = computed(() =>
  props.best && props.max > 1 && props.best < props.max ? (100 * (props.best - 1)) / (props.max - 1) : null,
);
const field = ref<HTMLInputElement>();
defineExpose({ focus: () => field.value?.focus() });
</script>
<template>
  <div class="qty">
    <div class="qty-top">
      <label :for="'qty-' + good.id">Quantity</label>
      <span class="stepper">
        <button
          type="button"
          :aria-label="'Fewer ' + good.unitPlural"
          :disabled="!(qty > 1)"
          @click="emit('set', qty - 1)"
        >
          −
        </button>
        <input
          :id="'qty-' + good.id"
          ref="field"
          :value="text ?? suggested"
          type="number"
          min="1"
          :max="Math.max(1, max)"
          inputmode="numeric"
          :aria-label="'Quantity of ' + good.name"
          @input="emit('typed', ($event.target as HTMLInputElement).value)"
          @blur="emit('settle')"
        />
        <button
          type="button"
          :aria-label="'More ' + good.unitPlural"
          :disabled="!(qty < max)"
          @click="emit('set', qty + 1)"
        >
          +
        </button>
      </span>
    </div>
    <div v-if="max > 1" class="slider">
      <span v-if="tick !== null" class="mark" :style="{ left: tick + '%' }" aria-hidden="true">Best {{ best }}</span>
      <input
        type="range"
        min="1"
        :max="max"
        :value="valid ? qty : suggested"
        :aria-label="'Quantity slider for ' + good.name"
        @input="emit('set', Number(($event.target as HTMLInputElement).value))"
      />
    </div>
    <div class="presets">
      <button
        v-for="p in picks"
        :key="p.label"
        type="button"
        :class="{ best: p.best }"
        :aria-pressed="valid && qty === p.units"
        @click="emit('set', p.units)"
      >
        {{ p.label }}
      </button>
    </div>
  </div>
</template>
