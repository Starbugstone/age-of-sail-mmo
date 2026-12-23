<script setup lang="ts">
/** The ways off the helm on a wide screen: the menu, the hold, the ships in sight, the market book and the log. */
defineProps<{ docked: boolean; contacts: number; pirates: number; moves: number; shipsLabel: string }>();
defineEmits<{ menu: []; cargo: []; ships: []; book: []; log: [] }>();
</script>

<template>
  <nav class="sea-bar plaque" aria-label="Ship controls">
    <button type="button" aria-label="Sailing menu" aria-haspopup="dialog" @click="$emit('menu')">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18" /></svg>
      Menu
    </button>
    <button type="button" aria-label="Cargo" aria-keyshortcuts="I" aria-haspopup="dialog" @click="$emit('cargo')">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="m2 7 10-5 10 5v10l-10 5-10-5ZM2 7l10 5 10-5M12 12v10M7 4.5l10 5v4" />
      </svg>
      Cargo <kbd aria-hidden="true">I</kbd>
    </button>
    <button
      v-if="!docked"
      type="button"
      :aria-label="shipsLabel"
      aria-keyshortcuts="N"
      aria-haspopup="dialog"
      @click="$emit('ships')"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2v15M12 3 4 14h8m3-9 5 9h-5ZM2 17h20l-4 5H6Z" /></svg>
      Ships {{ contacts }}<span v-if="pirates" class="pirates">Pirates {{ pirates }}</span>
      <kbd aria-hidden="true">N</kbd>
    </button>
    <button
      type="button"
      :aria-label="'Market book' + (moves ? ' · ' + moves + ' new market moves' : '')"
      aria-keyshortcuts="B"
      aria-haspopup="dialog"
      data-testid="open-book"
      @click="$emit('book')"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 5C9 3 6 3 2 4v15c4-1 7-1 10 1 3-2 6-2 10-1V4c-4-1-7-1-10 1Zm0 0v15M5 8h4M5 12h4M15 8h4M15 12h4" />
      </svg>
      Market book<span v-if="moves" class="new">{{ moves }} new</span> <kbd aria-hidden="true">B</kbd>
    </button>
    <button type="button" aria-label="Captain’s log" aria-keyshortcuts="L" aria-haspopup="dialog" @click="$emit('log')">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M5 4.500C5 3.500 6 3 7 3h12v15H7c-1.200 0-2 .7-2 1.700S5.800 21.500 7 21.500h12V18M5 4.500v15M9 7.500h6M9 11h6"
        />
      </svg>
      Log <kbd aria-hidden="true">L</kbd>
    </button>
  </nav>
</template>

<style scoped>
.sea-bar {
  top: 1em;
  left: 1em;
  display: flex;
  gap: 0.15em;
  padding: 0.3em;
  font-size: 13px;
}
button {
  display: inline-flex;
  align-items: center;
  gap: 0.45em;
  min-height: 34px;
  padding: 0.2em 0.6em;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: #ffe4ae;
  font: inherit;
  white-space: nowrap;
  cursor: pointer;
}
button:is(:hover, :focus-visible, :active) {
  color: #102633;
  background: #ffdc95;
}
svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}
kbd {
  min-width: 1.1em;
  padding: 0 0.3em;
  border: 1px solid currentColor;
  border-radius: 3px;
  font:
    600 0.86em/1.35 system-ui,
    sans-serif;
  text-align: center;
  opacity: 0.62;
}
.pirates {
  color: #ffb59e;
}
.new {
  padding: 0 0.45em;
  border-radius: 1em;
  color: #102633;
  background: #ffdc95;
  font-weight: 650;
}
button:is(:hover, :focus-visible, :active) .pirates {
  color: #7d2410;
}
@media (max-width: 1000px) {
  kbd {
    display: none;
  }
}
</style>
