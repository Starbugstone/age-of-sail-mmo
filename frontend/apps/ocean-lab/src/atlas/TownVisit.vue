<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount, watch } from 'vue';
import type { EnvironmentState, SeaStateId } from '@aos/contracts';
import type { Town } from './chart';
import { landmarks } from './town';
import { preview } from './townScene';
const props = defineProps<{
  town: Town;
  canLand: boolean;
  suspended?: boolean;
  utcNow?: () => number;
  weather?: {
    wind: { fromRad: number | null; speedMs: number };
    seaState: string;
    cloudCover?: number | null;
    precipitationMm?: number | null;
  };
}>();
const canvas = ref<HTMLCanvasElement>();
const emit = defineEmits<{ ashore: [EnvironmentState] }>();
const ready = ref(false),
  error = ref('');
const monument = landmarks[props.town.id];
const env = computed<EnvironmentState>(() => ({
  wind: { fromRad: props.weather?.wind.fromRad ?? 5.5, speedMs: props.weather?.wind.speedMs ?? 6 },
  seaState: (props.weather?.seaState ?? 'breeze') as SeaStateId,
  timeOfDayHours: ((props.utcNow?.() ?? Date.now()) / 3600000) % 24,
  ...(typeof props.weather?.cloudCover === 'number'
    ? { sky: { cloud: props.weather.cloudCover, rainMm: props.weather.precipitationMm ?? 0 } }
    : {}),
}));
let world: ReturnType<typeof preview> | undefined;
function start(e: PointerEvent) {
  canvas.value?.setPointerCapture(e.pointerId);
}
function drag(e: PointerEvent) {
  if (canvas.value?.hasPointerCapture(e.pointerId)) world?.drag(e.movementX, e.movementY);
}
onMounted(() => {
  try {
    world = preview(
      canvas.value!,
      props.town,
      env.value,
      (ok) => {
        ready.value = true;
        if (!ok) error.value = 'Landmark unavailable';
      },
      props.utcNow,
    );
    if (props.suspended) world.suspend(true);
    else canvas.value?.focus();
  } catch {
    error.value = '3D preview unavailable. This view needs WebGL 2.';
  }
});
watch(
  () => props.suspended,
  (value) => world?.suspend(!!value),
);
watch(env, (value) => world?.weather(value));
onBeforeUnmount(() => world?.dispose());
</script>
<template>
  <section class="visit" aria-label="Town preview">
    <canvas
      ref="canvas"
      tabindex="0"
      :aria-label="town.name + ' from sea'"
      @pointerdown="start"
      @pointermove="drag"
    ></canvas>
    <div class="caption">
      <strong v-if="monument">{{ monument.name }}</strong>
      <span role="status">{{ error || (!ready ? 'Loading…' : 'Sea approach · Drag to turn') }}</span>
      <button v-if="canLand" @click="emit('ashore', env)">Go ashore</button>
    </div>
  </section>
</template>
<style scoped>
.visit {
  grid-column: 1/-1;
  grid-row: 2/-2;
  position: relative;
  min-height: 0;
}
canvas {
  display: block;
  width: 100%;
  height: 100%;
  touch-action: none;
}
.caption {
  position: absolute;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5em;
  left: 0.55em;
  right: 0.55em;
}
.caption {
  top: 0.55em;
  background: var(--m-panel);
  padding: 0.4em 0.65em;
  color: var(--m-title);
}
.caption button {
  margin-left: auto;
}
button {
  min-height: 44px;
  background: var(--m-raised);
  color: var(--m-title);
  border: 1px solid var(--m-brass);
  border-radius: 0.28em;
  font: inherit;
  cursor: pointer;
}
@media (max-width: 600px) {
  .caption {
    font-size: 0.84em;
  }
}
</style>
