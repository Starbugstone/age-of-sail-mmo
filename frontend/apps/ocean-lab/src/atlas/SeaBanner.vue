<script setup lang="ts">
/** News over the sea: one ribbon at a time, gone by itself, never in the way of a tap. */
import { onBeforeUnmount, ref, shallowRef } from 'vue';
import { UiIcon } from '@aos/ui';
import type { Announcement } from './announcements';
import CrisisSign from './crisis/CrisisSign.vue';

const SHOWN_MS = { port: 4600, discovery: 5200, silver: 4200, crisis: 8000 };
const marks = { port: 'anchor', discovery: 'laurel', silver: 'coins' } as const;
const now = shallowRef<Announcement>();
const turn = ref(0);
const waiting: Announcement[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;

function next() {
  now.value = waiting.shift();
  if (!now.value) {
    timer = undefined;
    return;
  }
  turn.value++;
  timer = setTimeout(next, SHOWN_MS[now.value.kind]);
}
function announce(news: Announcement) {
  // A town in trouble is told once for each stage, so it is never the one left out.
  if (waiting.length < 3 || news.kind === 'crisis') waiting.push(news);
  if (!timer) next();
}
defineExpose({ announce });
onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <div class="sea-banner" role="status" data-testid="sea-banner">
    <div v-if="now" :key="turn" class="ribbon" :class="now.kind" :style="{ '--shown': SHOWN_MS[now.kind] + 'ms' }">
      <CrisisSign v-if="now.stage" :stage="now.stage" class="trouble" />
      <UiIcon v-else-if="now.kind !== 'crisis'" :name="marks[now.kind]" />
      <p class="m-rule">
        <strong>{{ now.title }}</strong>
      </p>
      <span>{{ now.detail }}</span>
    </div>
  </div>
</template>

<style scoped>
.sea-banner {
  position: absolute;
  z-index: 13;
  top: max(clamp(92px, 17%, 170px), var(--slip-end, 0px) + 8px);
  left: 50%;
  width: min(34rem, 100% - 20px);
  transform: translateX(-50%);
  text-align: center;
  pointer-events: none;
}
/* A short, narrow window: under the goal, which stands beside the small chart there. */
@media (min-width: 721px) and (max-width: 1180px) and (max-height: 660px) {
  .sea-banner {
    top: max(180px, var(--slip-end, 0px) + 8px);
  }
}
/* In town the harbour master's notice stands above it. */
.sea-banner.ashore {
  top: max(40%, var(--slip-end, 0px) + 96px);
}
/* A phone held sideways has notices across its lower half: between the town's name and the buttons. */
@media (max-height: 480px) and (orientation: landscape) {
  .sea-banner.ashore {
    top: max(54px, var(--slip-end, 0px) + 8px);
    left: 38%;
    width: min(26rem, 48%);
  }
}
.ribbon {
  --icon: 26px;
  --m-brass: #f0cf8a;
  display: grid;
  justify-items: center;
  padding: 10px 12% 16px;
  background: linear-gradient(90deg, transparent, #120b07d9 22%, #120b07e6 50%, #120b07d9 78%, transparent);
  color: #f5d797;
  animation: ribbon var(--shown) ease-out both;
}
.ribbon .trouble {
  width: 46px;
  height: 46px;
}
.ribbon p {
  width: 100%;
  margin: 2px 0 0;
}
.ribbon strong {
  color: #ffeec4;
  font: 600 clamp(26px, 4.6vw, 42px) / 1.1 var(--m-serif);
  letter-spacing: 0.03em;
  text-shadow: 0 2px 8px #000;
}
.ribbon span {
  color: #f8ecd3;
  font: italic 400 clamp(15px, 2vw, 18px) / 1.3 var(--m-serif);
  letter-spacing: 0.04em;
}
.ribbon:not(.port) strong {
  font-size: clamp(19px, 3vw, 25px);
}
.ribbon.crisis strong {
  font-size: clamp(22px, 3.6vw, 32px);
}
.ribbon.crisis span {
  text-wrap: balance;
  font-style: normal;
}
@keyframes ribbon {
  0% {
    opacity: 0;
    transform: translateY(-8px);
  }
  4%,
  92% {
    opacity: 1;
    transform: none;
  }
  100% {
    opacity: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .ribbon {
    animation: none;
  }
}
</style>
