<script setup lang="ts">
import { computed } from 'vue';
import PinIcon from './PinIcon.vue';
import { pinText, pinTown, type ChartPin, type PinMark } from './chartPins';

/**
 * The captain's pins over the chart canvas (docs/chart-pins.md). A plain mark is a parchment
 * tack and a good a brass-rimmed medallion, each with its foot on the place. A town's pins sit
 * above-left of its dot on a leader line, so the dot and its name stay clear. Buttons, so the
 * keyboard and screen readers reach them; the text of each says what the picture shows.
 */
const props = defineProps<{
  marks: readonly PinMark[];
  /** Medallion size in CSS pixels at this chart scale. */
  size: number;
  /** Close enough to show each of a town's pins and every note. */
  close: boolean;
  selectedId?: string;
}>();
const emit = defineEmits<{ pick: [ChartPin]; town: [string]; zoom: [PinMark] }>();
/** At most this many of a town's pins are drawn one by one; the rest are behind "+N". */
const shown = computed(() => (props.close ? 4 : 2));
const towns = computed(() => props.marks.filter((m) => !m.cluster && m.port));
const tone = (pin: ChartPin) => (pin.good ? 'cargo' : pin.icon);
const townName = (mark: PinMark) => pinTown(mark.pins[0]!)?.name ?? 'this town';
</script>
<template>
  <div class="pins" :style="{ '--size': size + 'px' }" data-testid="chart-pins">
    <svg v-if="towns.length" class="leaders" aria-hidden="true">
      <line v-for="mark in towns" :key="mark.key" :x1="mark.x" :y1="mark.y" :x2="mark.x - 7" :y2="mark.y - 11" />
    </svg>
    <template v-for="mark in marks" :key="mark.key">
      <button
        v-if="mark.cluster"
        class="cluster"
        :class="{ selected: mark.selected }"
        :style="{ left: mark.x + 'px', top: mark.y + 'px' }"
        :aria-label="'Zoom to ' + mark.pins.length + ' pins'"
        :title="'Zoom to ' + mark.pins.length + ' pins'"
        @click="emit('zoom', mark)"
      >
        {{ mark.pins.length }}
      </button>
      <div v-else-if="mark.port" class="town" :style="{ left: mark.x - 5 + 'px', top: mark.y - 9 + 'px' }">
        <button
          v-if="!close && mark.pins.length > 1"
          class="medal group"
          :class="{ selected: mark.selected }"
          :aria-label="mark.pins.length + ' pins at ' + townName(mark) + ': ' + mark.pins.map(pinText).join('; ')"
          :title="mark.pins.map(pinText).join('\n')"
          @click="emit('town', mark.port)"
        >
          <span v-for="pin in mark.pins.slice(0, shown)" :key="pin.id" class="face" :data-tone="tone(pin)"
            ><PinIcon :icon="pin.icon" :good="pin.good"
          /></span>
          <span v-if="mark.pins.length > shown" class="more">+{{ mark.pins.length - shown }}</span>
        </button>
        <template v-else>
          <button
            v-for="pin in mark.pins.slice(0, shown)"
            :key="pin.id"
            class="medal"
            :class="{ selected: pin.id === selectedId }"
            :data-pin="pin.id"
            :aria-label="pinText(pin)"
            :aria-pressed="pin.id === selectedId"
            :title="pinText(pin)"
            @click="emit('pick', pin)"
          >
            <span class="face" :data-tone="tone(pin)"><PinIcon :icon="pin.icon" :good="pin.good" /></span>
            <span v-if="pin.note && (close || pin.id === selectedId)" class="note">{{ pin.note }}</span>
          </button>
          <button
            v-if="mark.pins.length > shown"
            class="medal more"
            :aria-label="'All ' + mark.pins.length + ' pins at ' + townName(mark)"
            @click="emit('town', mark.port)"
          >
            +{{ mark.pins.length - shown }}
          </button>
        </template>
      </div>
      <button
        v-else
        class="free"
        :class="{ selected: mark.pins[0]!.id === selectedId, good: !!mark.pins[0]!.good }"
        :style="{ left: mark.x + 'px', top: mark.y + 'px' }"
        :data-pin="mark.pins[0]!.id"
        :aria-label="pinText(mark.pins[0]!)"
        :aria-pressed="mark.pins[0]!.id === selectedId"
        :title="pinText(mark.pins[0]!)"
        @click="emit('pick', mark.pins[0]!)"
      >
        <span class="face" :data-tone="tone(mark.pins[0]!)"
          ><PinIcon :icon="mark.pins[0]!.icon" :good="mark.pins[0]!.good"
        /></span>
        <span v-if="mark.pins[0]!.note && (close || mark.pins[0]!.id === selectedId)" class="note">{{
          mark.pins[0]!.note
        }}</span>
      </button>
    </template>
  </div>
</template>
<style scoped>
.pins,
.leaders {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.leaders line {
  stroke: #15252f;
  stroke-width: 1.5;
}
button {
  position: absolute;
  box-sizing: border-box;
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  color: #15252f;
  font:
    bold 12px Georgia,
    serif;
  cursor: pointer;
  pointer-events: auto;
}
/* Fingers get a target of at least 36 px around the drawn pin. */
@media (pointer: coarse) {
  button::before {
    content: '';
    position: absolute;
    inset: calc((var(--size) - 36px) / 2);
  }
}
.face {
  --pin-face: #f7ebd0;
  box-sizing: border-box;
  display: block;
  width: var(--size);
  height: var(--size);
  padding: calc(var(--size) * 0.17);
  border: 2px solid #15252f;
  border-radius: 50%;
  background: var(--pin-face);
  color: #15252f;
  box-shadow:
    0 0 0 1px #fff4ce,
    0 2px 4px #10212b66;
}
.face[data-tone='alert'],
.face[data-tone='hazard'] {
  --pin-face: #9e2a1c;
  color: #fff4ce;
}
.face[data-tone='star'],
.face[data-tone='coin'] {
  --pin-face: #ecc777;
}
/* Goods keep their painted colours on dark slate, as in the market. */
.face[data-tone='cargo'] {
  padding: calc(var(--size) * 0.08);
  border-color: #c9a45c;
  border-radius: 6px;
  background: radial-gradient(#354b52, #15252f);
  box-shadow: 0 2px 4px #10212b66;
}
/* A pin on open chart: its foot is the place. */
.free {
  width: var(--size);
  height: calc(var(--size) * 1.21);
  transform: translate(-50%, -100%);
}
.free .face {
  border-radius: 50% 50% 50% 0;
  transform: rotate(-45deg);
}
.free .face > :deep(svg) {
  transform: rotate(45deg);
}
.free.good {
  height: calc(var(--size) + 6px);
}
.free.good .face {
  border-radius: 6px;
  transform: none;
}
.free.good .face > :deep(svg) {
  transform: none;
}
.free.good::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: 1px;
  width: 8px;
  height: 8px;
  background: #c9a45c;
  transform: translateX(-50%) rotate(45deg);
  z-index: -1;
}
/* A town's pins: a row whose bottom-right corner meets the leader line. */
.town {
  position: absolute;
  display: flex;
  gap: 2px;
  transform: translate(-100%, -100%);
  pointer-events: none;
}
.town button {
  position: relative;
}
.group {
  display: flex;
  align-items: center;
  gap: 1px;
  padding: 1px 3px;
  border: 1.5px solid #c9a45c;
  border-radius: calc(var(--size) / 2 + 3px);
  background: #15252f;
  color: #ffda98;
}
.group .face {
  width: calc(var(--size) - 4px);
  height: calc(var(--size) - 4px);
  border-width: 1px;
  box-shadow: none;
}
.more {
  padding: 0 3px;
}
button.more {
  align-self: center;
  min-width: var(--size);
  height: var(--size);
  border: 1.5px solid #c9a45c;
  border-radius: calc(var(--size) / 2);
  background: #15252f;
  color: #ffda98;
}
.cluster {
  width: 24px;
  height: 24px;
  border: 1.5px solid #c9a45c;
  border-radius: 50%;
  background: #15252f;
  color: #ffda98;
  transform: translate(-50%, -50%);
  box-shadow: 0 1px 3px #10212b88;
}
.note {
  position: absolute;
  right: calc(100% + 4px);
  top: 50%;
  max-width: 130px;
  padding: 2px 6px;
  overflow: hidden;
  border: 1px solid #ac925e;
  border-radius: 9px;
  background: #10212be6;
  color: #ffda98;
  font:
    11px/1.3 Georgia,
    serif;
  text-overflow: ellipsis;
  white-space: nowrap;
  transform: translateY(-50%);
  pointer-events: none;
}
.free .note {
  top: calc(var(--size) / 2);
}
button:hover,
button:focus-visible,
button.selected {
  z-index: 2;
}
button:hover .face,
.group:hover,
.cluster:hover,
button.more:hover {
  border-color: #ffda98;
}
button:focus-visible {
  outline: 3px solid #f4c783;
  outline-offset: 2px;
}
.free:focus-visible {
  outline-offset: 5px;
  border-radius: 50%;
}
button.selected .face,
.cluster.selected,
.group.selected {
  box-shadow:
    0 0 0 2px #15252f,
    0 0 0 4.5px #ffda98;
}
.group.selected .face {
  box-shadow: none;
}
@media (prefers-reduced-motion: no-preference) {
  .medal:hover .face,
  .cluster:hover {
    scale: 1.1;
  }
}
</style>
