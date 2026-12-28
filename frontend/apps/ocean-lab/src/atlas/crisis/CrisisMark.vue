<script setup lang="ts">
/**
 * The town in trouble on the chart. It stands over every other mark and label. When the town is off
 * the sheet it waits at the edge and points there.
 */
import { computed } from 'vue';
import { clamp, ramp } from '@aos/contracts';
import MarkTie from '../MarkTie.vue';
import CrisisSign from './CrisisSign.vue';
import type { CrisisPage } from './crisisRules';
import { timeLeft } from './crisisStory';
import { stageName } from './crisisWords';

const props = defineProps<{
  page: CrisisPage;
  town: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** The chart's own controls along its lower edge. */
  foot: number;
  /** How far the scale reaches in the upper left corner. */
  scale: number;
  nowMs: number;
}>();
defineEmits<{ pick: [] }>();
/** Half the widest sign, "Hunger after fever" with its arrow. */
const HALF_PX = 92;
const place = computed(() => {
  const { x, y, w, h, foot, scale } = props;
  const lowest = Math.max(34, h - foot - 26);
  const away = x < 0 || y < 0 || x > w || y > h;
  const top = clamp(away ? y : y - 40, 34, lowest);
  const least = HALF_PX + scale * ramp(90, 60, top);
  const left = clamp(x, least, Math.max(least, w - HALF_PX));
  return { left, top, away, turn: (Math.atan2(y - top, x - left) * 180) / Math.PI };
});
const title = computed(
  () => stageName(props.page) + ' in ' + props.town + ', ' + timeLeft(props.page.untilMs - props.nowMs) + ' left',
);
</script>

<template>
  <MarkTie v-if="!place.away" class="tie" :x="x" :y="y" :left="place.left" :top="place.top" />
  <button
    type="button"
    class="crisis-mark"
    :class="{ away: place.away }"
    :style="{ left: place.left + 'px', top: place.top + 'px' }"
    :title="title"
    :aria-label="title + (place.away ? '. Off this part of the chart' : '')"
    data-testid="crisis-mark"
    @click="$emit('pick')"
  >
    <CrisisSign :stage="page.stage" />
    <span>{{ stageName(page) }}</span>
    <svg v-if="place.away" class="arrow" viewBox="0 0 12 12" aria-hidden="true" :style="{ rotate: place.turn + 'deg' }">
      <path d="M2 1.5 11 6 2 10.5Z" />
    </svg>
  </button>
</template>

<style scoped>
.tie {
  z-index: 2;
}
.chart button.crisis-mark {
  position: absolute;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  padding: 2px 11px 2px 5px;
  transform: translate(-50%, -50%);
  border: 1px solid #f2d49a;
  border-radius: 24px;
  background: #2a1a10;
  box-shadow: 0 2px 8px #0008;
  color: #ffedc6;
  font: 700 14px/1.1 var(--m-sans);
  white-space: nowrap;
}
.crisis-mark:is(:hover, :focus-visible) {
  background: #4a2c18;
}
.arrow {
  width: 12px;
  height: 12px;
  fill: #f2d49a;
}
</style>
