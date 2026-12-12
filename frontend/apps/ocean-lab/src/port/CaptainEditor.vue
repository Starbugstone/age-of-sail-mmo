<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { wardrobe, type CaptainLook } from './appearance';
const look = defineModel<CaptainLook>({ required: true });
defineEmits<{ save: []; cancel: [] }>();
const labels = { skin: 'Skin tone', hair: 'Hair', coat: 'Coat', sash: 'Sash' };
const form = ref<HTMLFormElement | null>(null);
onMounted(() => form.value?.querySelector('button')?.focus());
const features = { hat: 'Tricorne', beard: 'Beard', queue: 'Ponytail' };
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
    <small>Drag the captain to turn the preview.</small>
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
    <footer>
      <button type="button" @click="$emit('cancel')">Cancel</button><button type="submit">Save appearance</button>
    </footer>
  </form>
</template>

<style scoped>
.outfit {
  pointer-events: auto;
  position: fixed;
  right: 1em;
  top: 50%;
  transform: translateY(-50%);
  width: 280px;
  padding: 1em;
  max-height: 88dvh;
  overflow: auto;
  background: #112634f5;
  color: var(--hud-ink);
  border: 1px solid var(--hud-border);
  border-radius: 0.5em;
  box-shadow: 0 0.4em 2em #08142277;
}
h2 {
  font:
    600 1.4em Georgia,
    serif;
  color: var(--hud-gold);
  margin: 0;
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
.outfit fieldset button {
  padding: 3px;
  height: 40px;
}
.outfit fieldset button[aria-pressed='true'] {
  border: 2px solid #ffdf97;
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
  flex-wrap: wrap;
}
.features {
  font-size: 0.92em;
}
label {
  display: flex;
  align-items: center;
  min-height: 32px;
}
footer {
  padding-top: 0.6em;
  background: #112634;
}
footer button {
  min-height: 42px;
}
.outfit button[type='submit'] {
  background: #ffda98;
  color: #112634;
  font-weight: 600;
}
@media (max-width: 680px) {
  .outfit {
    top: auto;
    bottom: 0;
    max-height: 41dvh;
    transform: none;
    width: auto;
    left: 0;
    right: 0;
  }
  fieldset {
    position: relative;
    padding-left: 31%;
    min-width: 0;
    margin: 0.35em 0;
  }
  legend {
    position: absolute;
    left: 0;
    top: 50%;
    transform: translateY(-50%);
    font-size: 0.94em;
  }
  legend span {
    display: none;
  }
  legend b {
    display: block;
    color: var(--hud-gold);
  }
  .outfit fieldset button {
    min-width: 0;
    padding: 2px;
  }
  footer {
    padding-top: 0.3em;
  }
}
</style>
