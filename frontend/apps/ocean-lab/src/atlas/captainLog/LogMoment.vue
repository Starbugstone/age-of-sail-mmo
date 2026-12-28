<script setup lang="ts">
/**
 * News, one slip of paper at a time over whatever is open: a goal, a title, a discovery, or everything that a
 * finished mission brought. The last kind stays until the captain has put it away.
 */
import { defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import BroughtList from '../quest/BroughtList.vue';
import LogInk from './LogInk.vue';
import LogSketch from './LogSketch.vue';
import { twice } from '../later';
import type { Moment } from './moments';

const OfficerFace = defineAsyncComponent(() => twice(() => import('../company/OfficerFace.vue')));
const PatronFace = defineAsyncComponent(() => twice(() => import('../calling/PatronFace.vue')));
const kickers: Partial<Record<Moment['kind'], string>> = {
  goal: 'Goal reached',
  title: 'You are now',
  leg: 'Commission',
  paid: 'Mission accomplished',
  thanks: 'Mission accomplished',
};
const props = defineProps<{ moment: Moment }>();
const emit = defineEmits<{ shown: []; told: [] }>();
const SHOWN_MS = {
  goal: 9000,
  title: 6500,
  found: 4200,
  officer: 7500,
  wages: 4200,
  leg: 8000,
  paid: Infinity,
  thanks: Infinity,
};
/** On the screen for this long, it has been seen. A page closed before that shows it again. */
const SEEN_MS = 1200;
const slip = ref<HTMLElement>();
const uid = useId();
const home = ref<HTMLElement>();
const host = ref<HTMLElement>();
let timers: ReturnType<typeof setTimeout>[] = [];
const stay = () => props.moment.kind === 'paid' || props.moment.kind === 'thanks';

/** Where a slip at the top ends, so notices of the game stand under it (standingRoom.css). */
const root = document.documentElement.style;
function makeRoom(el?: HTMLElement) {
  if (el && el.offsetTop < innerHeight / 2) root.setProperty('--slip-end', el.offsetTop + el.offsetHeight + 'px');
  else root.removeProperty('--slip-end');
}

/** The time counts only while somebody can see it. */
function count() {
  timers.forEach(clearTimeout);
  timers = [];
  if (document.hidden) return;
  const shown = SHOWN_MS[props.moment.kind];
  timers.push(setTimeout(() => emit('shown'), SEEN_MS));
  if (shown < Infinity) timers.push(setTimeout(() => emit('told'), shown));
}
/**
 * Above everything, and within reach: under a modal window nothing else takes a tap or the keyboard, so the
 * slip moves into the window that is open.
 */
async function lay() {
  host.value = [...document.querySelectorAll<HTMLElement>('dialog:modal')].at(-1) ?? home.value;
  await nextTick();
  if (!slip.value?.isConnected) return;
  if (slip.value.matches(':popover-open')) slip.value.hidePopover();
  slip.value.showPopover();
  makeRoom(slip.value);
}
async function show() {
  count();
  await lay();
}
/** A window opened or closed under it. */
const windows = new MutationObserver((changes) => {
  const moved = (nodes: NodeList) => [...nodes].some((n) => n instanceof HTMLDialogElement);
  if (changes.some((c) => c.type === 'attributes' || moved(c.addedNodes) || moved(c.removedNodes))) void lay();
});
/** Escape puts it away too, unless a window above the sea wants the key. */
function escape(e: KeyboardEvent) {
  if (e.key !== 'Escape' || !stay() || document.querySelector('dialog:modal')) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  emit('told');
}
onMounted(() => {
  void show();
  document.addEventListener('visibilitychange', count);
  window.addEventListener('keydown', escape, true);
  const root = home.value?.parentElement;
  if (root) windows.observe(root, { subtree: true, childList: true, attributeFilter: ['open'] });
});
watch(() => props.moment, show);
onBeforeUnmount(() => {
  timers.forEach(clearTimeout);
  windows.disconnect();
  document.removeEventListener('visibilitychange', count);
  window.removeEventListener('keydown', escape, true);
  makeRoom();
});
</script>

<template>
  <div ref="home" class="slip-home">
    <Teleport :to="host" :disabled="!host || host === home">
      <div
        ref="slip"
        popover="manual"
        class="slip"
        :class="[moment.kind, { big: stay() }]"
        role="status"
        data-testid="log-moment"
      >
        <LogInk />
        <section v-if="stay()" :key="moment.reward?.key" class="paper sheet" :aria-labelledby="uid">
          <header>
            <span v-if="moment.patron" class="face"><PatronFace :id="moment.patron" /></span>
            <span v-else class="seal" aria-hidden="true"
              ><svg viewBox="0 0 24 24"><path d="m6 12.500 4 4L18.500 8" /></svg
            ></span>
            <span class="words">
              <small>{{ kickers[moment.kind] }}</small>
              <strong :id="uid">{{ moment.detail }}</strong>
            </span>
          </header>
          <p class="done">{{ moment.title }}</p>
          <h4>What it brought you</h4>
          <BroughtList v-if="moment.reward?.gains.length" :gains="moment.reward.gains" />
          <p v-else>Nothing that you can hold.</p>
          <p v-if="moment.reward?.next" class="next"><b>What comes next</b> {{ moment.reward.next }}</p>
          <button type="button" class="away" @click="emit('told')">Well done</button>
        </section>
        <button
          v-else
          :key="moment.kind + moment.title"
          type="button"
          aria-label="Dismiss"
          class="paper"
          @click="emit('told')"
        >
          <span v-if="moment.face" class="face"><OfficerFace :id="moment.face" /></span>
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
            <small>{{ moment.step ?? kickers[moment.kind] ?? moment.detail }}</small>
            <strong>{{ moment.title }}</strong>
            <span v-if="moment.kind === 'title' || moment.kind === 'leg'">{{ moment.detail }}</span>
            <BroughtList v-if="moment.reward" :gains="moment.reward.gains" class="earned" />
            <span v-if="moment.reward?.next">{{ moment.reward.next }}</span>
          </span>
          <b v-if="moment.renown">+{{ moment.renown }} <small>renown</small></b>
        </button>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.slip-home {
  display: contents;
}
.slip {
  --slip-top: calc(var(--safe-top, 0px) + 12px);
  inset: var(--slip-top) 0 auto;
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
.title strong {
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
.officer strong {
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
.title .seal {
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
.title .seal svg {
  fill: #5f2413;
  stroke: #5f2413;
}
.earned {
  margin: 5px 0 3px;
  font: 14px/1.3 var(--m-sans, system-ui, sans-serif);
}
/* Everything that a finished mission brought: a sheet of its own, not a line in passing. */
.sheet {
  display: grid;
  gap: 0.6rem;
  box-sizing: border-box;
  width: min(27rem, 100vw - 24px);
  max-height: calc(100dvh - var(--slip-top) - 24px);
  padding: 1rem 1.15rem 1.1rem;
  overflow: auto;
  overscroll-behavior: contain;
  border-top: 5px double #a87632;
  font-size: 15px;
  cursor: auto;
  /* The helm around it lets taps through to the sea. */
  pointer-events: auto;
}
.sheet header {
  display: flex;
  align-items: center;
  gap: 0.9rem;
}
.sheet .words small {
  color: #1d5a32;
  font-size: 13px;
  font-weight: 700;
}
.sheet p,
.sheet h4 {
  margin: 0;
}
.done {
  font: italic 16.5px/1.4 var(--m-serif, Georgia, serif);
}
.sheet h4,
.next b {
  color: #5f2413;
  font: 600 16.5px/1.2 var(--m-serif, Georgia, serif);
}
.sheet h4 {
  padding-top: 0.6rem;
  border-top: 1px solid #7a532059;
}
.next b {
  display: block;
}
.away {
  min-height: 44px;
  border: 1px solid #a87632;
  border-radius: 6px;
  background: linear-gradient(180deg, #ffe9b4, #eec475 48%, #d49d48);
  color: #2a1c10;
  font: 700 16px var(--m-sans, system-ui, sans-serif);
  cursor: pointer;
  touch-action: manipulation;
}
.away:focus-visible {
  outline: 2px solid #14565c;
  outline-offset: 2px;
}
/* On a phone, below the goal it may have just changed. */
@media (max-width: 720px) and (min-height: 521px) {
  .slip {
    --slip-top: calc(var(--safe-top, 0px) + 106px);
  }
}
/* Below the toolbar where there is one, so news never covers a button. */
@media (min-width: 721px) and (min-height: 521px) {
  .slip {
    --slip-top: calc(var(--safe-top, 0px) + 74px);
  }
}
/* A narrower window: under the captain's plate, and on a short one under the goal beside the chart. */
@media (min-width: 721px) and (max-width: 1180px) and (min-height: 521px) {
  .slip {
    --slip-top: calc(var(--safe-top, 0px) + 126px);
  }
}
@media (min-width: 721px) and (max-width: 1180px) and (min-height: 521px) and (max-height: 660px) {
  .slip {
    --slip-top: calc(var(--safe-top, 0px) + 214px);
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
