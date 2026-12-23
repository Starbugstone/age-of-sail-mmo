<script setup lang="ts">
defineProps<{
  stacks: readonly {
    key: string;
    item: {
      id: string;
      name: string;
      stackLimit: number;
      class?: 'staple' | 'speciality' | 'luxury';
      unitMassKg?: number;
    };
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
      :data-class="s.item.class"
      :title="
        [
          s.item.name,
          s.item.class,
          `${s.count} / ${s.item.stackLimit}`,
          s.item.unitMassKg && `${s.count * s.item.unitMassKg} kg`,
        ]
          .filter(Boolean)
          .join(' · ')
      "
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
  gap: 0.4em;
  margin: 0.6em 0;
}
.slot {
  --kind: #8d7445;
  box-sizing: border-box;
  position: relative;
  display: grid;
  place-items: center;
  min-width: 0;
  min-height: 0;
  width: 100%;
  aspect-ratio: 1;
  padding: 0;
  border: 1px solid var(--kind);
  border-radius: 6px;
  background:
    radial-gradient(circle at 50% 42%, color-mix(in srgb, var(--kind) 52%, #1a110a), transparent 72%), #150d08;
  box-shadow:
    inset 0 2px 7px #000a,
    0 1px #ffffff14;
  font: inherit;
  touch-action: manipulation;
  cursor: pointer;
}
.slot[data-class='speciality'] {
  --kind: #4f9ca3;
}
.slot[data-class='luxury'] {
  --kind: #c2573f;
}
/* The kind is also a mark in the corner: one pip for a speciality, two for a luxury. */
.slot:is([data-class='speciality'], [data-class='luxury'])::before {
  content: '◆';
  position: absolute;
  z-index: 1;
  top: 3px;
  left: 4px;
  color: #ffe6b0;
  font-size: 9px;
  line-height: 1;
  text-shadow: 0 0 3px #000;
}
.slot[data-class='luxury']::before {
  content: '◆◆';
}
.empty {
  cursor: default;
  border-color: #5a452a99;
  background: #150d0880;
  box-shadow: inset 0 2px 7px #0009;
}
.slot svg {
  position: absolute;
  inset: 4% 8% 14% 6%;
  width: 86%;
  height: 84%;
  filter: drop-shadow(0 3px 3px #000b);
}
.slot b {
  position: absolute;
  right: 3px;
  bottom: 2px;
  color: #fff6dc;
  font: 700 1em/1.15 var(--m-sans, system-ui);
  text-shadow:
    0 0 3px #000,
    0 1px 2px #000,
    0 0 5px #000;
}
.slot[aria-pressed='true'] {
  border-color: #ffe9b4;
  box-shadow:
    inset 0 0 0 2px #eec475,
    0 0 12px #eec47566;
}
.slot:focus-visible {
  outline: 2px solid var(--m-focus, #9beaf5);
  outline-offset: 2px;
}
@media (hover: hover) {
  .slot:not(.empty):hover {
    border-color: #ffe9b4;
  }
}
@media (max-width: 345px) {
  .slots {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }
}
</style>
