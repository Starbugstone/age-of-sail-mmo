<script setup lang="ts">
import { computed, ref } from 'vue';
import type { HullCondition } from '@aos/net-sync';
import { maxHull, repairLimit } from './repairs';

const props = defineProps<{ ship: HullCondition; purse: number; disabled: boolean }>();
const emit = defineEmits<{ repair: [points: number] }>();
const missing = computed(() => maxHull - props.ship.hull);
const limit = computed(() => repairLimit(props.ship, props.purse));
const points = ref(limit.value);
const total = computed(() => points.value * props.ship.pricePerPointMinor);
const review = ref(false);
const silver = (minor: number) => (minor / 100).toFixed(2) + ' silver';
function order(event: MouseEvent) {
  if (event.detail > 1 || props.disabled || !points.value || points.value > limit.value) return;
  if (review.value) emit('repair', points.value);
  review.value = !review.value;
}
</script>
<template>
  <section class="repairs" :class="{ sound: !missing }" aria-label="Hull repairs" data-testid="hull-repairs">
    <div class="survey">
      <svg
        viewBox="0 0 52 38"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        stroke-width="1.7"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M4 5q22 5 44 0L42 20Q38 27 26 33Q14 27 10 20Z" fill="#79533a" />
        <path d="M11 7q4 15 15 20Q37 22 41 7M18 8Q20 18 26 22Q32 18 34 8M26 3v32" />
        <path d="M2 32q5-3 10 0t10 0m8 0q5-3 10 0t10 0" stroke="#90d5d3" />
      </svg>
      <h3>{{ missing ? 'Hull repairs' : 'Hull sound' }}</h3>
      <strong data-testid="shipyard-hull">{{ ship.hull }} / {{ maxHull }}</strong>
    </div>
    <template v-if="missing">
      <div class="gauge" aria-hidden="true">
        <i :style="{ width: (100 * ship.hull) / maxHull + '%' }"></i>
        <i :style="{ width: (100 * points) / maxHull + '%' }"></i>
      </div>
      <div class="rate">
        <span>{{ missing }} {{ missing === 1 ? 'point' : 'points' }} lost</span>
        <span>{{ silver(ship.pricePerPointMinor) }} per point</span>
      </div>
      <template v-if="limit">
        <div v-if="!review && limit > 1" class="adjust">
          <button :disabled="disabled || points <= 1" aria-label="Repair one point less" @click="points--">−</button>
          <input
            v-model.number="points"
            type="range"
            min="1"
            :max="limit"
            step="1"
            :disabled="disabled"
            aria-label="Hull points to repair"
            :aria-valuetext="points + ' of ' + missing + ' points'"
          />
          <button :disabled="disabled || points >= limit" aria-label="Repair one point more" @click="points++">
            +
          </button>
        </div>
        <div class="quote" aria-live="polite">
          <strong
            >+{{ points }} {{ points === 1 ? 'point' : 'points' }} · Hull {{ ship.hull }} →
            {{ ship.hull + points }}</strong
          >
          <span>{{ silver(purse - total) }} left</span>
        </div>
        <div class="actions">
          <button v-if="review" :disabled="disabled" @click="review = false">Cancel</button>
          <button
            class="accept"
            :disabled="disabled"
            @keydown.enter="$event.repeat && $event.preventDefault()"
            @click="order"
          >
            {{ review ? 'Pay ' + silver(total) : 'Review repair · ' + silver(total) }}
          </button>
        </div>
      </template>
      <p v-if="limit < missing">
        {{
          limit
            ? 'Your purse covers ' + limit + ' of ' + missing + ' points.'
            : 'You need ' + silver(ship.pricePerPointMinor - purse) + ' more for one point.'
        }}
        You can still sail and trade.
      </p>
    </template>
  </section>
</template>
<style scoped>
.repairs {
  margin-bottom: 1em;
  padding: 0.8em 1em;
  color: var(--m-good);
  background: #0a060473;
  border: 1px solid var(--m-brass);
  border-radius: 0.5em;
}
.sound {
  padding-block: 0.4em;
  border-color: #7d5c2c;
}
.survey,
.rate,
.quote,
.actions,
.adjust {
  display: flex;
  gap: 0.3em 0.65em;
  align-items: center;
  justify-content: space-between;
}
.survey {
  color: var(--m-title);
}
svg {
  width: 2.5em;
}
h3 {
  flex: 1;
  font: 600 1.15em var(--m-serif);
  margin: 0;
}
.survey strong {
  font-size: 1.15em;
  white-space: nowrap;
}
.sound strong {
  color: var(--m-good);
}
.gauge {
  margin-top: 0.55em;
  display: flex;
  background: var(--m-deep);
  border-radius: 2px;
  overflow: hidden;
  height: 0.64em;
}
i {
  background: linear-gradient(#a5dcae, #4f9a62);
}
i + i {
  background: repeating-linear-gradient(115deg, #f6cb86 0 4px, #ac814a 4px 6px);
}
.rate,
.quote {
  flex-wrap: wrap;
  margin-top: 0.4em;
}
.rate,
p,
.quote span {
  font-size: 0.9em;
  color: var(--m-dim);
}
p {
  margin: 0.55em 0 0;
}
.quote strong {
  color: var(--m-title);
}
.adjust,
.actions {
  margin-top: 0.65em;
}
input {
  accent-color: var(--m-title);
  flex: 1;
  min-width: 0;
  height: 44px;
  margin: 0;
  cursor: pointer;
}
button {
  font: inherit;
  color: var(--m-title);
  font-weight: 600;
  border: 1px solid var(--m-brass);
  background: var(--m-raised);
  border-radius: 6px;
  min-width: 44px;
  min-height: 44px;
  padding: 0.3em 0.65em;
  cursor: pointer;
}
.adjust button {
  font-size: 1.35em;
  padding: 0;
}
.accept {
  flex: 1;
  background: var(--m-gold);
  color: var(--m-ink);
}
button:enabled:hover {
  background: var(--m-raised);
}
.accept:enabled:hover {
  background: var(--m-gold);
}
button:disabled {
  opacity: 0.6;
  cursor: default;
}
@media (max-width: 34em) {
  .repairs {
    padding: 0.6em;
  }
  .survey strong {
    font-size: 1em;
  }
  svg {
    width: 2em;
  }
}
</style>
