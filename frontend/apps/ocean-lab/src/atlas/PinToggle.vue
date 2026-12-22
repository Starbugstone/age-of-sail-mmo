<script setup lang="ts">
import { computed, inject, ref } from 'vue';
import type { Vec2 } from '@aos/contracts';
import PinIcon from './PinIcon.vue';
import {
  defaultGlyph,
  pinBookKey,
  productPin,
  toggleProductPin,
  toggleTownPin,
  townPin,
  type PinNotice,
} from './chartPins';

/**
 * The small pin button beside every town's name (docs/chart-pins.md): one press pins the town, or
 * `good` at the town, on the captain's chart; a second press removes the pin. It shows nothing where
 * there is no chart to pin on. The press changes nothing else: not the selection or the focus.
 */
const props = defineProps<{
  good?: { readonly id: string; readonly name: string };
  town: { readonly id: string; readonly name: string; readonly pos: Vec2 };
  /** The surface it sits on: the cream order slip, or a dark page. */
  tone?: 'paper' | 'dark';
  /** A full-height button beside another button, instead of the small mark in a row. */
  large?: boolean;
}>();
const emit = defineEmits<{ notice: [PinNotice] }>();
const book = inject(pinBookKey, null);
const pin = computed(() => {
  if (!book) return undefined;
  return props.good
    ? productPin(book.pins.value, props.town.id, props.good.id)
    : townPin(book.pins.value, props.town.id);
});
const busy = ref(false),
  failed = ref(false),
  fresh = ref(false);
let timer = 0;
const where = computed(() => (props.good ? props.good.name + ' at ' : '') + props.town.name);
const tip = computed(() =>
  failed.value
    ? book?.error.value
    : pin.value
      ? pin.value.note
        ? `Pinned: “${pin.value.note}” · press to unpin`
        : 'Pinned on your chart · press to unpin'
      : 'Pin ' + where.value + ' on your chart',
);
async function press() {
  if (!book || busy.value) return;
  busy.value = true;
  const notice = props.good
    ? await toggleProductPin(book, props.town, props.good)
    : await toggleTownPin(book, props.town);
  busy.value = false;
  window.clearTimeout(timer);
  failed.value = !notice.pinned && !notice.removed;
  fresh.value = !!notice.pinned;
  timer = window.setTimeout(() => (failed.value = fresh.value = false), failed.value ? 4000 : 400);
  emit('notice', notice);
}
</script>
<template>
  <button
    v-if="book"
    type="button"
    class="pin-toggle"
    :class="{ large, failed, fresh }"
    :data-tone="tone ?? 'paper'"
    :aria-pressed="!!pin"
    :aria-label="(pin ? 'Unpin ' : 'Pin ') + where"
    :aria-busy="busy"
    :aria-disabled="busy"
    @click.stop="press"
  >
    <span class="tack"><PinIcon :icon="defaultGlyph" /></span>
    <span class="tip" aria-hidden="true">{{ tip }}</span>
  </button>
</template>
<style scoped>
.pin-toggle {
  --rest: #5d4d3b;
  --edge: #8a6a3d55;
  --hover-ink: #2b2219;
  --hover-face: #ffffff99;
  --hover-edge: #8a6a3d88;
  --on-face: #2b2219;
  --on-ink: #dab075;
  --on-hover: #3d3125;
  --hit: -2px;
  position: relative;
  flex: none;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  min-height: 0;
  padding: 0;
  border: 1px solid var(--edge);
  border-radius: 5px;
  background: none;
  color: var(--rest);
  cursor: pointer;
  --pin-face: transparent;
}
.pin-toggle[data-tone='dark'] {
  --rest: #c7d4d7;
  --edge: #dab07544;
  --hover-ink: #f3e9d6;
  --hover-face: #ffffff14;
  --hover-edge: #dab07566;
  --on-face: #dab075;
  --on-ink: #112630;
  --on-hover: #ffda98;
}
/* A larger target than the mark: 28 px with a mouse, 44 px under a finger. */
.pin-toggle::after {
  content: '';
  position: absolute;
  inset: var(--hit);
}
.pin-toggle .tack {
  width: 14px;
  height: 14px;
  opacity: 0.75;
}
.pin-toggle:is(:hover, :focus-visible) {
  border-color: var(--hover-edge);
  background: var(--hover-face);
  color: var(--hover-ink);
}
.pin-toggle:is(:hover, :focus-visible) .tack,
.pin-toggle[aria-pressed='true'] .tack {
  opacity: 1;
}
.pin-toggle[aria-pressed='true'] {
  border-color: var(--on-face);
  background: var(--on-face);
  color: var(--on-ink);
  --pin-face: var(--on-face);
}
.pin-toggle[aria-pressed='true']:is(:hover, :focus-visible) {
  border-color: var(--on-hover);
  background: var(--on-hover);
}
.pin-toggle[aria-busy='true'] {
  opacity: 0.55;
  cursor: progress;
}
.pin-toggle.failed {
  border: 1.5px solid #94452a;
}
.pin-toggle[data-tone='dark'].failed {
  border-color: #d99073;
}
.pin-toggle.large {
  width: 36px;
  height: auto;
  min-height: 36px;
  align-self: stretch;
  border-color: currentColor;
  border-radius: 6px;
  --hit: 0px;
}
.pin-toggle.large .tack {
  width: 17px;
  height: 17px;
  opacity: 1;
}
/* The tooltip opens to the left, inside the row, so a scrolling page never clips it. */
.tip {
  position: absolute;
  right: calc(100% + 7px);
  top: 50%;
  z-index: 5;
  width: max-content;
  max-width: 20em;
  padding: 0.3em 0.55em;
  border: 1px solid #b99661;
  border-radius: 5px;
  background: #0f2230;
  color: #f3e9d6;
  font:
    400 12px/1.3 system-ui,
    sans-serif;
  text-align: left;
  white-space: normal;
  pointer-events: none;
  transform: translateY(-50%);
  visibility: hidden;
}
.pin-toggle:is(:hover, :focus-visible, .failed) .tip {
  visibility: visible;
}
@media (hover: none) {
  /* A tap leaves no tooltip behind: the mark changes and the status line says what happened. */
  .pin-toggle:hover .tip {
    visibility: hidden;
  }
  .pin-toggle:focus-visible .tip {
    visibility: visible;
  }
}
@media (pointer: coarse) {
  .pin-toggle {
    --hit: -10px;
  }
  .pin-toggle.large {
    width: 44px;
    min-height: 44px;
    --hit: 0px;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .pin-toggle.fresh .tack {
    animation: pinned 180ms ease-out;
  }
}
@keyframes pinned {
  50% {
    transform: scale(1.18);
  }
}
</style>
