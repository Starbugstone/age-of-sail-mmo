<script setup lang="ts">
import QuestSign from '../atlas/quest/QuestSign.vue';
import { questWord, type Giver } from '../atlas/quest/questMark';
import { nearMeeting, sameDestination, type Destination, type Meeting } from './meetings';
import { quaySigns } from './quaySigns';
import PortDestinationIcon from './PortDestinationIcon.vue';
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { Engine } from '@babylonjs/core/Engines/engine';
import { angleDelta, type EnvironmentState, type QualityPreset, type Vec2 } from '@aos/contracts';
import type { CaptainLook } from './appearance';
import type { RosterEntry } from '@aos/net-sync';
import { createVisitors } from './visitors';
import { createCaptain } from './captain';
import { buildVelastra, type HarbourSetting } from './velastra';
import { waterfrontOffThread } from './waterfront';
import { slices } from './slices';
import { closeVisit, openVisit, prepareShaders } from './visitScene';
import { projectSigns } from './signs';
import { createPeople } from './people';
import { faithOf } from '../atlas/regions';
import { berth, stops as destinations, nearbyStop, type PortService } from './paths';
import { Walk, walkKeys } from './walk';
import { PortCamera, type CaptainPreview } from './portCamera';

const props = defineProps<{
  harbour?: HarbourSetting;
  visitors?: RosterEntry[];
  meetings?: readonly Meeting[];
  name: string;
  owner: string;
  torre?: boolean;
  muted: boolean;
  position: Vec2 | null;
  blocked: boolean;
  reducedMotion: boolean;
  preview: CaptainPreview | null;
  look: CaptainLook;
  hullId: string;
  damageFraction: number;
  quality: QualityPreset;
  environment: EnvironmentState;
}>();
const emit = defineEmits<{
  meet: [Giver];
  mute: [];
  returnAboard: [];
  move: [position: Vec2, heading: number];
  service: [service: PortService];
  /** A place was clicked in the picture. She walks there, or its window opens. */
  choose: [];
  customise: [];
  cancelEdit: [];
  /** The first picture of the town is drawn. */
  standing: [];
}>();
const editing = computed(() => !!props.preview);
const captainReady = ref(false);
const standing = ref(false);
const patienceMs = 700;
const canvas = ref<HTMLCanvasElement | null>(null);
const labels = ref<HTMLDivElement | null>(null);
const signs = ref<HTMLDivElement | null>(null);
const failed = ref(false);
const skyWarning = ref(false);
const message = ref('');
const streets = props.harbour?.plan.streets;
const neighbourhood = props.harbour?.plan;
const stops =
  streets?.stops ??
  destinations.map((stop) => (props.torre && stop.id === 'chapel' ? { ...stop, label: 'Watchtower' } : stop));
const district = ref('');
const walk = new Walk(props.position, streets);
const meetingLayer = ref<HTMLDivElement>();
let waiting: ReturnType<typeof quaySigns> | undefined;
let meetings: readonly Meeting[] = props.meetings ?? [];
function closest() {
  return (meetings.length && nearMeeting(walk.p, meetings)) || nearbyStop(walk.p, streets);
}
const near = shallowRef<Destination | undefined>(closest());
const target = shallowRef<Destination>();
const keys = new AbortController();
let camera: PortCamera | undefined;
let captain: Awaited<ReturnType<typeof createCaptain>> | undefined;
let dispose: (() => void) | undefined;
let town: Awaited<ReturnType<typeof buildVelastra>> | undefined;
let lastSaved = walk.p;
let lastSaveAt = 0;
let tracking = false;
let previewHeading = Math.PI;
let drag: { id: number; x: number; y: number; moved: boolean } | undefined;

function save() {
  if (lastSaved === walk.p) return;
  lastSaved = walk.p;
  emit('move', { x: walk.p.x, z: walk.p.z }, walk.heading);
  lastSaveAt = performance.now();
}

function cancel() {
  walk.cancel();
  target.value = undefined;
  drag = undefined;
  tracking = false;
  save();
}

function interact(stop: Destination) {
  cancel();
  if (stop.id === 'meeting') {
    const current = meetings.find((m) => sameDestination(m, stop));
    if (current && nearMeeting(walk.p, [current])) emit('meet', current.giver);
    return;
  }
  if (stop.id !== 'chapel') emit('service', stop.id);
}

/** A second tap on the way, or the button beside Stop, is there at once. */
function arrive() {
  const stop = walk.arrive();
  if (stop) interact(stop);
}

function visit(stop: Destination) {
  if (props.blocked || editing.value) return;
  message.value = '';
  if (sameDestination(near.value, stop) && stop.id !== 'chapel') return interact(stop);
  if (sameDestination(target.value, stop)) return arrive();
  walk.walkTo(stop, stop);
  target.value = walk.destination;
  tracking = true;
  canvas.value?.focus();
}

function keydown(event: KeyboardEvent) {
  if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
  if (editing.value) {
    if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
      event.preventDefault();
      previewHeading += (event.code === 'ArrowRight' ? 1 : -1) * (Math.PI / 18);
    } else if (event.code === 'Escape') {
      event.preventDefault();
      emit('cancelEdit');
    }
    return;
  }
  if (props.blocked) return;
  if (walkKeys.has(event.code)) {
    event.preventDefault();
    walk.keys.add(event.code);
    message.value = '';
  } else if (event.code === 'Escape') {
    event.preventDefault();
    cancel();
  } else if (event.code === 'KeyE' && near.value && !event.repeat) {
    event.preventDefault();
    interact(near.value);
  }
}

function begin(event: PointerEvent) {
  if (!event.isPrimary || (props.blocked && !editing.value)) return;
  canvas.value?.setPointerCapture(event.pointerId);
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
}
function orbit(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.id) return;
  const dx = event.clientX - drag.x,
    dy = event.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < 5) return;
  drag = { id: drag.id, x: event.clientX, y: event.clientY, moved: true };
  tracking = false;
  if (editing.value) previewHeading += dx * 0.012;
  else camera?.orbit(dx, dy);
}
function pick(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.id) return;
  const click = !drag.moved && event.button === 0;
  drag = undefined;
  if (!click || props.blocked || editing.value) return;
  const meeting = waiting?.pick(event.offsetX, event.offsetY);
  if (meeting) return visit(meeting);
  const point = camera?.pick(event.offsetX, event.offsetY);
  const stop = point && nearbyStop(point, streets);
  if (stop) {
    emit('choose');
    return visit(stop);
  }
  if (point) walk.walkTo(point);
  else cancel();
  target.value = undefined;
  tracking = true;
  message.value = walk.route.length ? '' : 'Choose a spot on the quay or a destination below.';
}
function openEditor() {
  cancel();
  previewHeading = Math.PI;
  emit('customise');
}

function districtName(p: Vec2) {
  if (streets) {
    const { canal } = streets;
    if (canal && Math.abs(p.x - canal.x) <= canal.width / 2) return neighbourhood?.bridge ?? 'Canal bridge';
    const nearest = stops.find((s) => Math.hypot(s.x - p.x, s.z - p.z) < 5);
    if (nearest?.id === 'market') return neighbourhood?.market?.place ?? 'Market square';
    if (nearest?.id === 'shipyard') return 'Shipyard';
    if (nearest?.id === 'chapel') return nearest.label;
    return p.z > 6 ? (neighbourhood?.street ?? 'Old town') : (neighbourhood?.quay ?? 'Old harbour');
  }
  return p.z > 14 ? 'Market square' : p.z > 6 ? 'Old town' : p.x > 16 ? 'Shipyard' : 'Old harbour';
}

function frame(elapsed: number) {
  if (!camera) return;
  const dt = Math.min(0.1, elapsed);
  const motionTime = walk.route.length ? elapsed : dt;
  let arrived: Destination | undefined;
  if (!props.blocked && !editing.value) {
    const turn = Number(walk.keys.has('KeyR')) - Number(walk.keys.has('KeyQ'));
    if (turn) {
      tracking = false;
      camera.yaw += turn * dt * 1.95;
    }
    if (walk.keys.size || walk.route.length) camera.hurry();
    const moving = walk.speed > 0;
    arrived = walk.step(motionTime, camera.yaw);
    near.value = closest();
    district.value = districtName(walk.p);
    target.value = walk.destination;
    if (tracking && walk.route.length && !props.reducedMotion) {
      const heading = camera.trackingHeading(walk.p, walk.heading, walk.destination);
      camera.yaw += angleDelta(camera.yaw, heading) * (1 - Math.exp(-dt * 3.6));
    } else tracking = false;
    if ((moving && !walk.speed) || arrived || performance.now() - lastSaveAt >= 1000) save();
  }
  const position = editing.value ? berth : walk.p;
  const distance = camera.follow(position, props.preview, dt, props.reducedMotion);
  if (captain) {
    captain.root.position.set(position.x, 0, position.z);
    captain.root.rotation.y = editing.value ? previewHeading : walk.heading;
    captain.root.setEnabled(distance === undefined || distance > 0.6);
    captain.update(motionTime, walk.speed, props.reducedMotion, walk.turning);
  }
  if (arrived) interact(arrived);
}

watch(
  () => props.meetings,
  (next) => {
    meetings = next ?? [];
    // Another tab can turn a decision into a payment while the captain is still walking.
    const destination = walk.destination;
    if (
      destination?.id === 'meeting' &&
      !meetings.some((m) => sameDestination(m, destination) && m.giver.title === destination.giver.title)
    )
      cancel();
    near.value = closest();
    waiting?.show(meetings);
  },
  { flush: 'post' },
);
watch([() => props.blocked, editing], () => {
  cancel();
  if (!props.blocked && !editing.value) canvas.value?.focus();
});
watch(
  () => props.look,
  (look) => captain?.dress(look),
  { deep: true },
);

watch(editing, (active) => captain?.illuminate(active, town?.lampLevel ?? 0));

onMounted(async () => {
  const surface = canvas.value!;
  const { signal } = keys;
  surface.focus();
  window.addEventListener('keydown', keydown, { signal });
  window.addEventListener('keyup', (event) => walk.keys.delete(event.code), { signal });
  window.addEventListener('blur', cancel, { signal });
  window.addEventListener('pagehide', save, { signal });
  const pause = slices(signal);
  try {
    const drawn = waterfrontOffThread(!!props.torre, props.quality, props.harbour?.plan);
    // The town's panels show before its scene takes the graphics card.
    await pause(true);
    const engine = new Engine(surface, true, { stencil: true, powerPreference: 'high-performance' }, false);
    dispose = () => engine.dispose();
    if (engine.webGLVersion < 2) throw new Error('Velastra requires WebGL 2.');
    if (props.quality === 'low') engine.setHardwareScalingLevel(1.5);
    const scene = openVisit(engine);
    dispose = () => closeVisit(scene);
    camera = new PortCamera(scene, surface);
    const buildings = await drawn;
    await pause(true);
    const { shadows } = (town = await buildVelastra(
      scene,
      () => props.environment,
      props.hullId,
      () => props.damageFraction,
      props.reducedMotion,
      props.quality,
      buildings,
      props.harbour,
      pause,
      (error) => {
        console.warn('Sky unavailable', error);
        skyWarning.value = true;
      },
    ));
    // Fetch the captain while the first set of townspeople is being built.
    const arrived = createCaptain(scene)
      .then((model) => {
        if (signal.aborted) return;
        captain = model;
        captainReady.value = true;
        for (const mesh of model.root.getChildMeshes()) {
          mesh.receiveShadows = true;
          shadows.addShadowCaster(mesh, false);
        }
        model.dress(props.look);
        model.illuminate(editing.value, town?.lampLevel ?? 0);
      })
      .catch((error: unknown) => {
        if (signal.aborted) return;
        console.warn('Captain unavailable', error);
        failed.value = true;
      });
    await pause(true);
    const crowd = await createPeople(
      scene,
      shadows,
      props.harbour?.plan.rank,
      props.harbour?.utcNow,
      streets?.id,
      streets,
      props.harbour?.plan.wares?.[0] ?? neighbourhood?.market?.good,
      pause,
      town.light,
      neighbourhood && faithOf(neighbourhood.culture),
    );
    const visitors = createVisitors(scene, shadows, labels.value!, props.quality, streets);
    const project = projectSigns(scene, surface, signs.value!, stops);
    waiting = quaySigns(scene, surface, meetingLayer.value!, crowd.waiting);
    waiting.show(meetings);
    const resize = new ResizeObserver(() => engine.resize());
    resize.observe(surface);
    dispose = () => {
      resize.disconnect();
      engine.stopRenderLoop();
      town?.dispose();
      closeVisit(scene);
    };
    await prepareShaders(scene, pause);
    // The captain stands on the quay in its first picture, unless the model is slow to come.
    await Promise.race([arrived, new Promise((resolve) => setTimeout(resolve, patienceMs))]);
    if (signal.aborted) return;
    // Leave headroom for the log slip on small screens.
    if (meetings.length && (surface.clientHeight < 800 || surface.clientWidth < 680)) camera.pitch = 0.015;
    if (!props.reducedMotion && !props.position) camera.land(-Math.sign(props.harbour?.plan.jetty ?? 1));
    engine.runRenderLoop(() => {
      if (signal.aborted || (props.blocked && !editing.value)) return;
      const dt = Math.max(0, Math.min(0.35, engine.getDeltaTime() / 1000));
      frame(dt);
      crowd(editing.value ? berth : walk.p, walk.route.at(-1), Math.min(dt, 0.1), props.reducedMotion);
      visitors.update(props.visitors, walk.p, dt, props.reducedMotion, editing.value);
      scene.render();
      if (!standing.value) {
        standing.value = true;
        emit('standing');
      }
      visitors.project();
      if (!editing.value && !props.blocked) {
        project();
        if (meetings.length) waiting?.project();
      }
    });
  } catch (error: unknown) {
    if (signal.aborted) return;
    console.warn('Velastra unavailable', error);
    failed.value = true;
  }
});
onBeforeUnmount(() => {
  keys.abort();
  waiting?.show([]);
  dispose?.();
});
</script>

<template>
  <section class="quay" data-testid="walkable-port" :aria-label="name + ' on foot'">
    <canvas
      ref="canvas"
      :class="{ standing }"
      :data-captain-ready="captainReady"
      tabindex="0"
      :aria-label="
        editing
          ? 'Captain preview. Drag or use left and right arrows to turn.'
          : name + ' harbour. Click or tap to walk. Drag to look around.'
      "
      @pointerdown="begin"
      @pointermove="orbit"
      @pointerup="pick"
      @pointercancel="drag = undefined"
      @wheel.prevent="!editing && camera?.adjust(Math.sign($event.deltaY) * 0.45)"
      @contextmenu.prevent
    />
    <div v-show="!editing && !blocked" ref="labels" class="visitors" aria-label="Other players in town"></div>
    <div v-show="!editing && !blocked" ref="signs" class="signs" aria-hidden="true">
      <button
        v-for="stop in stops"
        :key="stop.id"
        type="button"
        tabindex="-1"
        hidden
        :data-label="stop.label"
        @click="visit(stop)"
      ></button>
    </div>
    <div v-show="!editing && !blocked" ref="meetingLayer" class="meetings">
      <button
        v-for="m in props.meetings"
        :key="m.giver.key"
        type="button"
        hidden
        tabindex="-1"
        data-testid="quay-giver"
        :data-key="m.giver.key"
        :aria-label="questWord[m.giver.mark] + ' · ' + m.label + ' · ' + m.giver.title"
        @click="visit(m)"
      >
        <QuestSign :mark="m.giver.mark" />
        <span class="who">{{ m.label }}</span>
      </button>
    </div>
    <template v-if="!editing && !blocked">
      <header>
        <div class="location">
          <h1>{{ name }}<slot name="pin" /></h1>
          <span>{{ district }}</span>
          <small v-if="harbour">{{ owner }} · {{ harbour.tour ? 'Preview' : 'Docked' }}</small
          ><small v-else>Held by {{ owner }}</small>
        </div>
        <div class="options">
          <slot name="bank" />
          <button type="button" aria-label="Zoom out" @click="camera?.adjust(0.55)">−</button>
          <button type="button" aria-label="Zoom in" @click="camera?.adjust(-0.55)">+</button>
          <button type="button" :aria-pressed="!muted" aria-label="Town sound" @click="emit('mute')">
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M3 9h4l5-4v14l-5-4H3Z" />
              <path v-if="muted" d="m16 9 6 6m0-6-6 6" />
              <path v-else d="M16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14" />
            </svg>
            <span class="desktop">{{ muted ? 'Sound off' : 'Sound on' }}</span>
          </button>
          <button type="button" @click="openEditor">Customise</button>
        </div>
      </header>
      <footer>
        <slot name="goal" />
        <p v-if="skyWarning" role="status">
          The night sky could not load. You can keep visiting; reload to retry.
          <button type="button" @click="skyWarning = false">Dismiss</button>
        </p>
        <p v-if="failed" role="alert">
          Couldn’t load the harbour. <button type="button" @click="emit('returnAboard')">Return aboard</button>
        </p>
        <p v-else role="status" :class="{ idle: !message && !target }">
          <template v-if="message">{{ message }}</template>
          <template v-else-if="target"
            >Walking to {{ target.id === 'board' ? 'your ship' : target.label }} ·
            <button type="button" @click="arrive">Go straight there</button>
            <button type="button" @click="cancel">Stop</button></template
          >
          <template v-else-if="near && near.id !== 'chapel'">
            <kbd class="desktop">E</kbd>
            <span class="desktop">{{ near.label }}</span>
            <span class="desktop"> · </span>
            <span v-if="near.id === 'market' && neighbourhood?.market">{{ neighbourhood.market.name }} · </span>
          </template>
          <template v-if="!message && !target">
            <span class="desktop">WASD to walk · Shift to run · </span>Drag to look · Tap to walk
          </template>
        </p>
        <nav aria-label="Walk to a destination">
          <div v-if="props.meetings?.length" class="errands">
            <button
              v-for="m in props.meetings"
              :key="m.giver.key"
              type="button"
              :aria-current="sameDestination(near, m) ? 'location' : undefined"
              :aria-label="questWord[m.giver.mark] + ' · Walk to ' + m.label + ' · ' + m.giver.title"
              @click="visit(m)"
            >
              <QuestSign :mark="m.giver.mark" />
              <span>{{ m.label }}</span>
            </button>
          </div>
          <button
            v-for="stop in stops"
            :key="stop.id"
            type="button"
            :data-testid="'port-' + stop.id"
            :class="{ aboard: stop.id === 'board' }"
            :aria-current="near?.id === stop.id ? 'location' : undefined"
            @click="visit(stop)"
          >
            <PortDestinationIcon :id="stop.id" />
            {{ stop.label }}
          </button>
        </nav>
      </footer>
    </template>
  </section>
</template>

<style scoped>
.visitors {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
}
.visitors :deep(span) {
  position: absolute;
  inset: 0 auto auto 0;
  padding: 0.22em 0.6em;
  color: var(--m-sea);
  background: #160d08d9;
  border: 1px solid #7d5c2c;
  border-radius: 0.35em;
  font-size: 0.9rem;
  font-weight: 700;
  white-space: nowrap;
}

.quay {
  position: absolute;
  inset: 0;
  color: var(--m-text);
  font: calc(15px * var(--lab-ui-scale, 1))/1.3 var(--m-sans);
  pointer-events: auto;
}
canvas {
  display: block;
  width: 100%;
  height: 100%;
  touch-action: none;
  outline: none;
  cursor: grab;
  opacity: 0;
}
canvas.standing {
  opacity: 1;
}
@media (prefers-reduced-motion: no-preference) {
  canvas {
    transition: opacity 0.6s ease-in-out;
  }
}
canvas:active {
  cursor: grabbing;
}
header,
footer {
  position: absolute;
  inset-inline: 0;
  display: flex;
  align-items: center;
  padding: 1rem;
  gap: 0.5rem;
  pointer-events: none;
}
header {
  top: 0;
  justify-content: space-between;
  align-items: flex-start;
}
footer {
  bottom: 0;
  flex-direction: column;
}
.location {
  padding: 0.6rem 1.4rem 0.7rem 1.1rem;
  border-radius: 8px;
  background: var(--m-panel);
  box-shadow: var(--m-frame);
}
.location span {
  color: var(--m-text);
}
.location small {
  display: block;
  color: var(--m-dim);
}
h1 {
  margin: 0;
  color: var(--m-title);
  font: 600 1.7em/1.15 var(--m-serif);
}
.options svg {
  vertical-align: middle;
}
.options button[aria-pressed] {
  display: inline-flex;
  align-items: center;
  gap: 0.35em;
}
.options,
nav,
p {
  background: var(--m-panel);
  box-shadow: var(--m-frame);
  border-radius: 8px;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px;
  pointer-events: auto;
}
p {
  margin: 0;
  padding: 0.45em 1.1em;
  line-height: 1.55;
  text-align: center;
  flex-wrap: wrap;
  justify-content: center;
}
.quay :slotted(button:not(.pin-toggle)),
.quay button:where(:not(.pin-toggle)) {
  min-height: 40px;
  min-width: 40px;
  font: inherit;
  font-weight: 700;
  padding: 0.42em 0.8em;
  cursor: pointer;
  border: 1px solid #7d5c2c;
  background: var(--m-raised);
  box-shadow: inset 0 1px #ffffff1f;
  color: var(--m-title);
  border-radius: 5px;
}
.quay p button {
  min-height: 32px;
}
.quay nav button {
  display: grid;
  justify-items: center;
  align-content: center;
  gap: 2px;
  min-width: 84px;
  height: 58px;
  padding: 2px 10px;
  background: radial-gradient(circle at 50% 28%, #35535d, #1a2d36 60%, #101d24);
  line-height: 1.1;
}
.quay nav :deep(.destination-icon) {
  display: block;
  width: 26px;
  height: 26px;
}
.quay button[aria-current] {
  border-color: #ffe9b4;
  box-shadow:
    inset 0 0 0 1px #eec475,
    0 0 12px #eec47540;
}
.quay button.aboard {
  border-color: #ffe9b4;
  background: var(--m-gold);
  color: var(--m-ink);
}
kbd {
  padding: 0 0.4em;
  border: 1px solid #cda45e99;
  border-bottom-width: 2px;
  border-radius: 3px;
  background: #120b07;
  color: var(--m-title);
  font: inherit;
  font-weight: 700;
}
.quay button:hover {
  filter: brightness(1.18);
}
.quay button:focus-visible {
  outline: 2px solid var(--m-focus);
  outline-offset: 1px;
}
.quay .signs button {
  position: absolute;
  top: 0;
  left: 0;
  border-radius: 4px;
  padding: 0.2em 0.6em;
  min-height: 28px;
  color: var(--m-title);
  background: #22150ce6;
  border: 1px solid var(--m-brass);
  font: 600 1em var(--m-serif);
  box-shadow: 0 2px 6px #0008;
}
.signs button::before {
  content: attr(data-label);
}
.signs button::after {
  content: '';
  position: absolute;
  left: calc(50% - 4px);
  bottom: -5px;
  width: 7px;
  height: 7px;
  border: solid var(--m-brass);
  border-width: 0 1px 1px 0;
  background: #22150ce6;
  transform: rotate(45deg);
}
@media (max-width: 680px) {
  header,
  footer {
    padding: 0.45rem;
  }
  /* The town's name has a row of its own, so a long one never breaks beside the buttons. */
  header {
    flex-direction: column;
    gap: 0.35rem;
  }
  .options {
    box-sizing: border-box;
    flex-wrap: wrap;
    justify-content: flex-end;
    align-self: flex-end;
    max-width: 100%;
    gap: 0.08em;
    font-size: 0.9em;
  }
  .location {
    padding: 0.35em 1em 0.4em 0.7em;
  }
  h1 {
    font-size: 1.25em;
  }
  .location span {
    font-size: 0.75em;
    letter-spacing: 0.05em;
  }
  .desktop {
    display: none;
  }
  .quay button:where(:not(.pin-toggle)) {
    min-height: 44px;
    padding: 0.3em 0.42em;
  }
  nav {
    box-sizing: border-box;
    display: grid;
    grid-template-columns: 0.9fr 1fr 1.2fr;
    width: min(100%, 25rem);
    font-size: 0.9em;
  }
  .quay nav button {
    min-width: 0;
    padding-inline: 0.15em;
    overflow-wrap: anywhere;
  }
}
@media (max-width: 680px) and (max-height: 600px), (max-width: 1000px) and (max-height: 500px) {
  .idle {
    display: none;
  }
}
@media (max-height: 500px) {
  header,
  footer {
    padding: 0.3rem;
  }
  .desktop {
    display: none;
  }
  .quay button:where(:not(.pin-toggle)) {
    min-height: 40px;
    padding-inline: 0.42em;
  }
  nav {
    box-sizing: border-box;
    max-width: 100%;
    flex-wrap: wrap;
    justify-content: center;
  }
  footer {
    gap: 0.15em;
  }
}

.quay .meetings button {
  position: absolute;
  inset: 0 auto auto 0;
  background: none;
  border: none;
  color: #fff3cc;
  box-shadow: none;
  padding: 0 0 3px;
  width: max-content;
  max-width: 134px;
  text-align: center;
}
.who {
  display: block;
  margin-top: 4px;
  padding: 3px 7px;
  font: 600 15px/1.1 var(--m-serif);
  border: 1px solid var(--m-brass);
  border-radius: 4px;
  background: #21180ff0;
  box-shadow: 0 2px 6px #0008;
}
.errands {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  max-width: min(52vw, 100vw - 630px);
  scroll-snap-type: x proximity;
}
.quay .errands button {
  flex: none;
  width: 140px;
  scroll-snap-align: start;
  font-size: 13px;
  padding: 2px 4px;
  gap: 3px;
}
.errands .quest-mark {
  font-size: 16px;
  animation: none;
}
.quay .errands button span:last-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
}
nav {
  box-sizing: border-box;
  max-width: 100%;
}
@media (min-width: 681px) and (max-width: 1020px), (min-width: 681px) and (max-height: 500px) {
  .quay nav {
    flex-wrap: nowrap;
  }
  .quay nav button {
    min-width: 0;
    padding-inline: 5px;
  }
  .errands {
    min-width: 102px;
    max-width: 18vw;
  }
  /* A slice of the next one shows that there is more to scroll to. */
  .quay .errands button:not(:only-child) {
    width: 86%;
  }
}

@media (max-height: 500px) {
  .who {
    font-size: 13px;
    max-width: 98px;
    padding: 2px 4px;
  }
  .meetings .quest-mark {
    font-size: 16px;
  }
}
</style>
