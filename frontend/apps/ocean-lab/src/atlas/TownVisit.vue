<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount, watch } from 'vue';
import type { EnvironmentState, SeaStateId } from '@aos/contracts';
import type { Town } from './chart';
import { landmarks } from './town';
import { preview } from './townScene';
const props = defineProps<{
  town: Town;
  suspended?: boolean;
  utcNow?: () => number;
  weather?: { wind: { fromRad: number | null; speedMs: number }; seaState: string };
}>();
const canvas = ref<HTMLCanvasElement>();
const walking = ref(false),
  ready = ref(false),
  error = ref('');
const monument = landmarks[props.town.id];
const env = computed<EnvironmentState>(() => ({
  wind: { fromRad: props.weather?.wind.fromRad ?? 5.5, speedMs: props.weather?.wind.speedMs ?? 6 },
  seaState: (props.weather?.seaState ?? 'breeze') as SeaStateId,
  timeOfDayHours: ((props.utcNow?.() ?? Date.now()) / 3600000) % 24,
}));
let world: ReturnType<typeof preview> | undefined;
function toggle() {
  walking.value = !walking.value;
  world?.walk(walking.value);
  canvas.value?.focus();
}
function start(e: PointerEvent) {
  canvas.value?.setPointerCapture(e.pointerId);
}
function drag(e: PointerEvent) {
  if (canvas.value?.hasPointerCapture(e.pointerId)) world?.drag(e.movementX, e.movementY);
}
function key(e: KeyboardEvent) {
  if (!['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'ArrowRight'].includes(e.code)) return;
  e.preventDefault();
  if (e.type === 'keydown') world?.keys.add(e.code);
  else world?.keys.delete(e.code);
}
function hold(e: PointerEvent, code: string) {
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  world?.keys.add(code);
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
  <section class="visit" aria-label="Town preview" @keydown="key" @keyup="key">
    <canvas
      ref="canvas"
      tabindex="0"
      :aria-label="town.name + (walking ? ' on foot' : ' from sea')"
      @blur="world?.keys.clear()"
      @pointerdown="start"
      @pointermove="drag"
    ></canvas>
    <div class="caption">
      <strong v-if="monument">{{ monument.name }}</strong>
      <span role="status">{{
        error ||
        (!ready
          ? 'Loading…'
          : walking
            ? 'Walk with WASD or arrows · Drag to look around'
            : 'Sea approach · Drag to turn')
      }}</span>
      <button @click="toggle">{{ walking ? 'View from sea' : 'Go ashore' }}</button>
    </div>
    <div v-if="walking" class="pad">
      <button
        v-for="(label, code) in {
          ArrowLeft: 'Turn left',
          ArrowUp: 'Forward',
          ArrowDown: 'Back',
          ArrowRight: 'Turn right',
        }"
        :key="code"
        @pointerdown="hold($event, code)"
        @lostpointercapture="world?.keys.delete(code)"
      >
        {{ label }}
      </button>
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
.caption,
.pad {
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
  background: #142937df;
  padding: 0.4em 0.65em;
  color: #ffe4ad;
}
.caption button {
  margin-left: auto;
}
.pad {
  bottom: 0.6em;
  justify-content: center;
  user-select: none;
  touch-action: none;
}
button {
  min-height: 44px;
  background: #1a303d;
  color: #ffe4ae;
  border: 1px solid #ac925e;
  border-radius: 0.28em;
  font: inherit;
  cursor: pointer;
}
@media (max-width: 600px) {
  .caption,
  .pad {
    font-size: 0.84em;
  }
}
</style>
