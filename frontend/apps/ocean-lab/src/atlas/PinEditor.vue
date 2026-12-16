<script setup lang="ts">
import { ref, watch } from 'vue';
import PinIcon from './PinIcon.vue';
import { glyphs, noteLength, tidyNote, type ChartPin } from './chartPins';
import { goodsById } from './markets';
import { products } from './portSearch';

/** The selected pin's mark, good and note (docs/chart-pins.md). Each choice is saved as it is made. */
const props = defineProps<{ pin: ChartPin }>();
const emit = defineEmits<{ change: [ChartPin]; remove: [] }>();
const note = ref(props.pin.note);
watch(
  () => [props.pin.id, props.pin.note],
  () => {
    note.value = props.pin.note;
  },
);
function saveNote() {
  const tidy = tidyNote(note.value);
  note.value = tidy;
  if (tidy !== props.pin.note) emit('change', { ...props.pin, note: tidy });
}
</script>
<template>
  <div class="editor" data-testid="pin-editor">
    <div class="marks" role="group" aria-label="Pin mark">
      <button
        v-for="glyph in glyphs"
        :key="glyph.id"
        type="button"
        :aria-pressed="!pin.good && pin.icon === glyph.id"
        @click="emit('change', { ...pin, icon: glyph.id, good: null })"
      >
        <span class="icon"><PinIcon :icon="glyph.id" /></span>{{ glyph.label }}
      </button>
    </div>
    <label
      >Note
      <input
        v-model="note"
        type="text"
        :maxlength="noteLength"
        placeholder="A few words for yourself"
        enterkeyhint="done"
        @change="saveNote"
        @keydown.enter="saveNote"
    /></label>
    <details>
      <summary>{{ pin.good ? 'Good · ' + (goodsById.get(pin.good)?.name ?? pin.good) : 'Goods' }}</summary>
      <div class="marks goods" role="group" aria-label="Pin a good's icon">
        <button
          v-for="good in products"
          :key="good.id"
          type="button"
          :aria-pressed="pin.good === good.id"
          @click="emit('change', { ...pin, good: good.id })"
        >
          <span class="icon"><PinIcon :icon="pin.icon" :good="good.id" /></span>{{ good.name }}
        </button>
      </div>
    </details>
    <button type="button" class="remove" @click="emit('remove')">Remove pin</button>
  </div>
</template>
<style scoped>
.editor {
  display: flex;
  flex-direction: column;
  gap: 0.5em;
  min-width: 0;
  width: 100%;
}
.marks {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.25em;
}
.goods {
  margin-top: 0.4em;
}
button {
  min-height: 2.55em;
  background: #233843;
  color: #ffe4ae;
  border: 1px solid #ac925e;
  border-radius: 0.28em;
  font: inherit;
  cursor: pointer;
}
.marks button {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.15em;
  min-width: 0;
  padding: 0.3em 0.1em;
  font-size: 0.72em;
  line-height: 1.15;
  overflow-wrap: anywhere;
}
.icon {
  width: 1.9em;
  height: 1.9em;
}
button:hover,
button[aria-pressed='true'] {
  background: #ffda98;
  color: #112630;
}
button:focus-visible,
summary:focus-visible {
  outline: 3px solid #f4c783;
  outline-offset: 1px;
}
summary {
  cursor: pointer;
  color: #ffda98;
  line-height: 2;
}
label {
  display: grid;
  gap: 0.25em;
  font-size: 0.87em;
}
input {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  padding: 0.55em;
  font: inherit;
}
</style>
