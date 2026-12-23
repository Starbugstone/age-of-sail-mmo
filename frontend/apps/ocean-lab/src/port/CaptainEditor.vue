<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { wardrobe, type CaptainLook } from './appearance';
import type { CaptainPreview } from './portCamera';
import { CONFIRMING } from '../command';
defineProps<{ pending?: boolean; refusal?: string }>();
const look = defineModel<CaptainLook>({ required: true });
const emit = defineEmits<{ save: []; cancel: []; preview: [view: CaptainPreview] }>();
const labels = { skin: 'Skin tone', hair: 'Hair', coat: 'Coat', sash: 'Sash' };
const form = ref<HTMLFormElement | null>(null);
const features = { hat: 'Tricorne', beard: 'Beard', queue: 'Ponytail' };
const figures = [
  { title: 'Male', female: false },
  { title: 'Female', female: true },
];
let otherBeard = false;
function chooseFigure(female: boolean) {
  if (look.value.female === female) return;
  const next = { ...look.value, female, beard: otherBeard };
  otherBeard = look.value.beard;
  look.value = next;
}
const portrait = ref(false);
let resize: ResizeObserver;
function framePreview() {
  const panel = form.value;
  const quay = panel?.offsetParent;
  if (!panel || !quay) return;
  // The panel and the camera share the same inset viewport.
  const below = panel.offsetLeft === 0;
  emit('preview', {
    portrait: portrait.value,
    right: below ? 0 : quay.clientWidth - panel.offsetLeft,
    bottom: below ? panel.offsetHeight : 0,
  });
}
function toggleView() {
  portrait.value = !portrait.value;
  framePreview();
}
onMounted(() => {
  form.value?.querySelector('button')?.focus();
  framePreview();
  resize = new ResizeObserver(framePreview);
  resize.observe(form.value!, { box: 'border-box' });
});
onBeforeUnmount(() => resize.disconnect());
</script>

<template>
  <form
    ref="form"
    class="outfit"
    aria-label="Customise your captain"
    @submit.prevent="$emit('save')"
    @keydown.esc.prevent="$emit('cancel')"
  >
    <h2>Customise your captain</h2>
    <div class="preview">
      <button type="button" @click="toggleView">
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M2 7V3h4m12 0h4v4M2 17v4h4m12 0h4v-4" />
          <g v-if="portrait">
            <circle cx="12" cy="5.5" r="2" />
            <path d="M7 14l2-5h6l2 5m-8 6 1-7h4l1 7" />
          </g>
          <g v-else>
            <circle cx="12" cy="9" r="3.5" />
            <path d="M5 18q1-4 7-4t7 4" />
          </g>
        </svg>
        {{ portrait ? 'Full figure' : 'Portrait' }}
      </button>
      <small>Drag or use ← → to turn.</small>
    </div>
    <div class="choices">
      <fieldset class="figure">
        <legend>Figure</legend>
        <button
          v-for="option in figures"
          :key="option.title"
          type="button"
          :aria-label="option.title"
          :aria-pressed="look.female === option.female"
          @click="chooseFigure(option.female)"
        >
          {{ look.female === option.female ? '✓ ' : '' }}{{ option.title }}
        </button>
      </fieldset>
      <fieldset v-for="(choices, key) in wardrobe" :key="key">
        <legend>
          {{ labels[key] }}<span> · </span><b>{{ look[key] }}</b>
        </legend>
        <button
          v-for="(tint, name) in choices"
          :key="name"
          type="button"
          :aria-label="labels[key] + ' · ' + name"
          :title="name"
          :aria-pressed="look[key] === name"
          @click="look = { ...look, [key]: name }"
        >
          <span :style="{ background: tint }">{{ look[key] === name ? '✓' : '' }}</span>
        </button>
      </fieldset>
      <div class="features">
        <label v-for="(title, key) in features" :key="key"
          ><input type="checkbox" :checked="look[key]" @change="look = { ...look, [key]: !look[key] }" />{{
            title
          }}</label
        >
      </div>
    </div>
    <p v-if="refusal" role="status">{{ refusal }}</p>
    <footer>
      <button type="button" @click="$emit('cancel')">Cancel</button
      ><button type="submit" :disabled="pending">{{ pending ? CONFIRMING : 'Save appearance' }}</button>
    </footer>
  </form>
</template>

<style scoped>
.outfit {
  pointer-events: auto;
  position: absolute;
  right: 1em;
  top: 50%;
  transform: translateY(-50%);
  width: 280px;
  padding: 1em;
  max-height: min(88%, 100% - 2em - 1rem);
  display: flex;
  flex-direction: column;
  background: var(--m-panel);
  color: var(--m-text);
  border-radius: 10px;
  box-shadow:
    var(--m-frame),
    0 0.4em 2em #000a;
}
/* Keep the view switch and both actions reachable while scrolling the wardrobe. */
h2,
.preview,
footer {
  flex: none;
}
.choices {
  overflow-y: auto;
  overscroll-behavior: contain;
  /* Room for the keyboard focus outlines on the outer swatches. */
  margin-inline: -4px;
  padding-inline: 4px;
  scroll-padding-block: 4px;
}
h2 {
  font: 600 1.4em var(--m-serif);
  color: var(--m-title);
  margin: 0;
}
.preview,
.preview button {
  display: flex;
  align-items: center;
}
.preview {
  gap: 0.8em;
  margin-top: 0.45em;
}
.preview button {
  flex: none;
  justify-content: center;
  gap: 0.4em;
  min-width: 8.5em;
  min-height: 40px;
}
.preview svg {
  color: var(--m-title);
}
fieldset {
  border: none;
  margin: 0.7em 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 4px;
}
legend {
  margin-bottom: 4px;
}
.figure {
  grid-template-columns: repeat(2, 1fr);
}
.figure button[aria-pressed='true'] {
  color: var(--m-title);
  background: var(--m-raised);
}
.outfit fieldset button {
  padding: 3px;
  height: 40px;
}
.outfit fieldset button[aria-pressed='true'] {
  border: 2px solid var(--m-title);
}
legend b {
  font-weight: normal;
}
button span {
  display: grid;
  place-items: center;
  height: 100%;
  border-radius: 0.2em;
  color: white;
  text-shadow:
    0 1px 3px #000,
    0 0 2px #000;
  font-weight: bold;
}
.features,
footer {
  display: flex;
  justify-content: space-between;
  gap: 0.45em;
}
.features {
  flex-wrap: wrap;
  font-size: 0.92em;
}
label {
  display: flex;
  align-items: center;
  min-height: 32px;
}
footer {
  padding-top: 0.6em;
  background: var(--m-panel);
}
footer button {
  min-height: 42px;
}
.outfit button[type='submit'] {
  background: var(--m-gold);
  color: var(--m-ink);
  font-weight: 600;
}
@media (max-width: 680px), (max-height: 500px) {
  .outfit {
    box-sizing: border-box;
    right: 0;
    padding: 8px;
  }
  .preview {
    gap: 0.4em;
  }
  fieldset {
    position: relative;
    padding-left: max(27%, 5.5em);
    min-width: 0;
    margin: 4px 0;
  }
  legend {
    position: absolute;
    left: 0;
    top: 50%;
    transform: translateY(-50%);
    font-size: 0.94em;
    line-height: 1.25;
  }
  legend span {
    display: none;
  }
  legend b {
    display: block;
    color: var(--m-title);
  }
  .outfit fieldset button {
    min-width: 0;
    padding: 2px;
  }
  footer {
    padding-top: 4px;
  }
  footer button {
    flex: auto;
  }
}
@media (max-width: 680px) {
  .outfit {
    inset: auto 0 0;
    max-height: 52%;
    transform: none;
    width: auto;
  }
}
@media (max-height: 500px) and (orientation: landscape) {
  .outfit {
    inset: 50% 0 auto auto;
    transform: translateY(-50%);
    max-height: 100%;
    width: clamp(268px, 56%, 380px);
  }
  h2 {
    display: none;
  }
  .preview {
    margin-top: 0;
  }
}
</style>
