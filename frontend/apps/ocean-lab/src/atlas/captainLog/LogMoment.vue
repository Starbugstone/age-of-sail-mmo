<script setup lang="ts">
/** News from the log, one slip of paper at a time over whatever is open: a goal, a title or a discovery. */
import { defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import LogInk from './LogInk.vue';
import LogSketch from './LogSketch.vue';
import { twice } from '../later';
import type { Moment } from './moments';

const OfficerFace = defineAsyncComponent(() => twice(() => import('../company/OfficerFace.vue')));
const PatronFace = defineAsyncComponent(() => twice(() => import('../calling/PatronFace.vue')));
const kickers: Partial<Record<Moment['kind'], string>> = {
  goal: 'Goal reached',
  title: 'You are now',
  level: 'A new title',
  leg: 'Commission',
};
const props = defineProps<{ moment: Moment }>();
const emit = defineEmits<{ told: [] }>();
const SHOWN_MS = {
  goal: 5600,
  title: 6500,
  found: 4200,
  officer: 7500,
  wages: 4200,
  leg: 5200,
  paid: 8000,
  level: 7500,
};
const slip = ref<HTMLElement>();
let timer: ReturnType<typeof setTimeout> | undefined;

/** Where a slip at the top ends, so notices of the game stand under it (standingRoom.css). */
const root = document.documentElement.style;
function makeRoom(el?: HTMLElement) {
  if (el && el.offsetTop < innerHeight / 2) root.setProperty('--slip-end', el.offsetTop + el.offsetHeight + 'px');
  else root.removeProperty('--slip-end');
}

/** Shown again each time, so it stays above a market or book opened since. */
async function show() {
  clearTimeout(timer);
  timer = setTimeout(() => emit('told'), SHOWN_MS[props.moment.kind]);
  await nextTick();
  if (slip.value?.matches(':popover-open')) slip.value.hidePopover();
  slip.value?.showPopover();
  makeRoom(slip.value);
}
onMounted(show);
watch(() => props.moment, show);
onBeforeUnmount(() => {
  clearTimeout(timer);
  makeRoom();
});
</script>

<template>
  <div ref="slip" popover="manual" class="slip" :class="moment.kind" role="status" data-testid="log-moment">
    <LogInk />
    <button :key="moment.kind + moment.title" type="button" aria-label="Dismiss" class="paper" @click="emit('told')">
      <span v-if="moment.face" class="face"><OfficerFace :id="moment.face" /></span>
      <span v-else-if="moment.patron" class="face"><PatronFace :id="moment.patron" /></span>
      <LogSketch v-else-if="moment.sketch" :name="moment.sketch" class="picture" />
      <span v-else class="seal" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <path v-if="moment.kind === 'goal' || moment.kind === 'leg'" d="m6 12.500 4 4L18.500 8" />
          <path v-else-if="moment.kind === 'wages'" d="M12 5.500a6.500 6.500 0 1 0 .1 0M9.500 12h5M12 9.500v5" />
          <path
            v-else
            d="m12 4 2.400 5.200 5.600.6-4.200 3.800 1.200 5.600-5-2.900-5 2.900 1.200-5.600L4 9.800l5.600-.6Z"
          />
        </svg>
      </span>
      <span class="words">
        <small>{{ kickers[moment.kind] ?? moment.detail }}</small>
        <strong>{{ moment.title }}</strong>
        <span v-if="['title', 'level', 'leg'].includes(moment.kind)">{{ moment.detail }}</span>
      </span>
      <b v-if="moment.renown">+{{ moment.renown }} <small>renown</small></b>
    </button>
  </div>
</template>

<style scoped>
.slip {
  inset: calc(var(--safe-top, 0px) + 12px) 0 auto;
  width: fit-content;
  max-width: min(36rem, 100vw - 20px);
  margin: 0 auto;
  padding: 6px;
  overflow: visible;
  border: 0;
  background: none;
}
.paper {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 10px 20px 10px 14px;
  border: 0;
  border-radius: 3px;
  background:
    radial-gradient(120% 120% at 50% 50%, transparent 62%, #6e4a1c52),
    var(--m-paper-tile, none) #efe0bd;
  box-shadow:
    inset 0 0 0 1px #fff3cf99,
    0 0 0 1px #59401f,
    0 6px 24px #000a;
  color: #2a1c10;
  font: 14px/1.3 var(--m-sans, system-ui, sans-serif);
  text-align: left;
  cursor: pointer;
  animation: unroll 0.45s cubic-bezier(0.2, 0.9, 0.3, 1.1) both;
}
.words {
  display: grid;
}
strong {
  color: #5f2413;
  font: 600 22px/1.2 var(--m-serif, Georgia, serif);
}
:is(.title, .level) strong {
  font-size: 27px;
}
.found strong {
  font-size: 17px;
}
.words > span {
  font: italic 15px/1.35 var(--m-serif, Georgia, serif);
}
small {
  color: #5b452c;
  font-size: 12.5px;
}
b {
  flex: none;
  color: #1d5a32;
  font: 600 19px var(--m-serif, Georgia, serif);
}
b small {
  display: block;
}
:is(.officer, .paid) strong {
  font: italic 18px/1.35 var(--m-serif, Georgia, serif);
}
.face {
  flex: none;
  width: 74px;
}
.picture {
  flex: none;
  width: 72px;
  box-shadow: 0 0 0 1px #7a532080;
}
.seal {
  flex: none;
  display: grid;
  place-items: center;
  width: 50px;
  height: 50px;
  border-radius: 47% 53% 50% 50% / 52% 48% 53% 47%;
  background: radial-gradient(circle at 36% 30%, #c65540, #8c2716 58%, #651a0e);
  box-shadow:
    inset 0 0 0 5px #6d1c1059,
    0 2px 5px #0007;
  animation: stamp 0.35s 0.3s cubic-bezier(0.3, 1.6, 0.6, 1) both;
}
:is(.title, .level) .seal {
  background: radial-gradient(circle at 36% 30%, #ffe9b4, #d49d48 58%, #97692b);
  box-shadow:
    inset 0 0 0 5px #97692b59,
    0 2px 5px #0007;
}
.seal svg {
  width: 28px;
  fill: none;
  stroke: #f8d9c8;
  stroke-width: 2.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}
:is(.title, .level) .seal svg {
  fill: #5f2413;
  stroke: #5f2413;
}
/* On a phone, below the goal it may have just changed. */
@media (max-width: 720px) and (min-height: 521px) {
  .slip {
    top: calc(var(--safe-top, 0px) + 106px);
  }
}
/* Below the toolbar where there is one, so news never covers a button. */
@media (min-width: 721px) and (min-height: 521px) {
  .slip {
    top: calc(var(--safe-top, 0px) + 74px);
  }
}
/* A narrower window: under the captain's plate, and on a short one under the goal beside the chart. */
@media (min-width: 721px) and (max-width: 1180px) and (min-height: 521px) {
  .slip {
    top: calc(var(--safe-top, 0px) + 126px);
  }
}
@media (min-width: 721px) and (max-width: 1180px) and (min-height: 521px) and (max-height: 660px) {
  .slip {
    top: calc(var(--safe-top, 0px) + 214px);
  }
}
@keyframes unroll {
  from {
    opacity: 0;
    transform: translateY(-14px) scaleX(0.7);
  }
}
@keyframes stamp {
  from {
    opacity: 0;
    transform: scale(2) rotate(-24deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .paper,
  .seal {
    animation: none;
  }
}
</style>
