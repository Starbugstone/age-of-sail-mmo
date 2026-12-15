<script setup lang="ts">
defineProps<{
  stacks: readonly {
    key: string;
    item: { id: string; name: string; stackLimit: number };
    count: number;
    index: number;
  }[];
  size: number;
  selected: string;
}>();
const emit = defineEmits<{ select: [key: string] }>();
</script>
<template>
  <div class="slots">
    <button
      v-for="s in stacks"
      :key="s.key"
      class="slot"
      type="button"
      :aria-label="`${s.item.name}, ${s.count} of ${s.item.stackLimit}, stack ${s.index + 1}`"
      :title="`${s.item.name} · ${s.count} / ${s.item.stackLimit}`"
      :aria-pressed="s.key === selected"
      @click="emit('select', s.key)"
    >
      <svg aria-hidden="true" viewBox="0 0 64 64"><use :href="'./assets/cargo.svg#' + s.item.id" /></svg>
      <b>{{ s.count }}</b>
    </button>
    <span v-for="n in size - stacks.length" :key="n" aria-hidden="true" class="slot empty"></span>
  </div>
</template>
<style scoped>
.slots {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 0.35em;
  margin: 0.6em 0;
}
.slot {
  box-sizing: border-box;
  position: relative;
  display: grid;
  place-items: center;
  min-width: 0;
  width: 100%;
  aspect-ratio: 1;
  background: radial-gradient(ellipse at 48% 35%, #526055, #243b43 80%);
  padding: 0;
  border: 1px solid #9a8b66;
  border-radius: 0.32em;
  font: inherit;
  touch-action: manipulation;
  cursor: pointer;
  box-shadow:
    inset 0 2px 6px #0005,
    0 1px 0 #ffffff17;
}
.empty {
  cursor: default;
  background: #10222b;
  border-color: #516068;
}
.slot[aria-pressed='true'] {
  border-color: #ffdc81;
  box-shadow: inset 0 0 0 2px #e2b261;
  background: #4b4534;
}
.slot svg {
  position: absolute;
  inset: 2% 8% 12% 4%;
  width: 88%;
  height: 86%;
  filter: drop-shadow(0 2px 2px #081217aa);
}
.slot b {
  position: absolute;
  right: 4%;
  bottom: 3%;
  padding: 0 0.25em;
  background: #0a1921df;
  border-radius: 0.2em;
  color: #fff4cd;
  font: 700 1em/1.15 system-ui;
}
@media (max-width: 345px) {
  .slots {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }
}

.slot:focus-visible {
  outline: 2px solid #abeff6;
  outline-offset: 2px;
}
.slot:not(.empty):hover {
  border-color: #ffe4a3;
  box-shadow: inset 0 0 0 2px #d5b275;
}
</style>
