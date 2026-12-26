<script setup lang="ts">
/** The ship the captain has an eye on: who she is, how far, which way, and the orders for her. */
import { computed } from 'vue';
import { UiIcon } from '@aos/ui';
import FactionPennant from './FactionPennant.vue';
import type { Reading } from './sailing';

const props = defineProps<{ contact: Reading['contacts'][number]; following: boolean }>();
defineEmits<{ open: []; follow: []; stop: []; clear: [] }>();
const trade = computed(() =>
  props.contact.passage
    ? props.contact.passage.faction + ' · ' + props.contact.passage.role
    : (props.contact.title ?? 'Captain') + (props.contact.away ? ' · Away' : ''),
);
</script>

<template>
  <section class="target-frame" :data-side="contact.passage?.faction" aria-label="Chosen ship">
    <FactionPennant :side="contact.passage?.faction ?? 'Neutral'" />
    <div class="who">
      <strong>{{ contact.name }}</strong>
      <small>{{ trade }}</small>
    </div>
    <dl>
      <div>
        <dt>Range</dt>
        <dd>{{ Math.round(contact.range) }} m</dd>
      </div>
      <div>
        <dt>Speed</dt>
        <dd>{{ contact.speed.toFixed(1) }} kn</dd>
      </div>
    </dl>
    <button type="button" @click="$emit('open')"><UiIcon name="hail" />Signals</button>
    <button v-if="following" type="button" @click="$emit('stop')">Break off</button>
    <button v-else type="button" @click="$emit('follow')"><UiIcon name="target" />Shadow</button>
    <button type="button" class="clear" aria-label="Let this ship go" @click="$emit('clear')">
      <UiIcon name="close" />
    </button>
  </section>
</template>

<style scoped>
.target-frame {
  --icon: 16px;
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px 8px 12px;
  border-radius: 8px;
  background: var(--m-panel);
  box-shadow: var(--m-frame);
  font: 13px/1.25 var(--m-sans);
  color: var(--m-text);
}
.target-frame[data-side='Pirates'] {
  background:
    linear-gradient(90deg, #7a2a20b3, transparent 60%),
    var(--m-wood-tile) #1e140e;
}
.target-frame[data-side='Merchants'] {
  background:
    linear-gradient(90deg, #1f5c54b3, transparent 60%),
    var(--m-wood-tile) #1e140e;
}
.who {
  display: grid;
  max-width: 13em;
}
strong {
  overflow: hidden;
  color: var(--m-title);
  font: 600 15px/1.25 var(--m-serif);
  white-space: nowrap;
  text-overflow: ellipsis;
}
small,
dt {
  color: var(--m-dim);
  font-size: 12px;
}
dl {
  display: flex;
  gap: 12px;
  margin: 0 4px;
  padding-left: 10px;
  border-left: 1px solid var(--m-line);
}
dd {
  min-width: 3.6em;
  margin: 0;
  font-weight: 700;
}
button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 34px;
  padding: 0 10px;
  border: 1px solid #7d5c2c;
  border-radius: 5px;
  background: var(--m-raised);
  color: var(--m-title);
  font: 700 13px var(--m-sans);
  cursor: pointer;
}
button:hover {
  background: var(--m-gold);
  color: var(--m-ink);
}
button:focus-visible {
  outline: 2px solid var(--m-focus);
  outline-offset: 2px;
}
.clear {
  --icon: 13px;
  padding: 0 9px;
}
@media (max-width: 960px) {
  .target-frame {
    display: grid;
    grid-template-columns: auto 1fr auto auto;
    max-width: 23em;
  }
  .who {
    grid-column: 2 / 4;
  }
  .clear {
    grid-area: 1 / 4;
    justify-self: end;
  }
  dl {
    grid-column: 1 / 3;
    border: 0;
    padding: 0;
  }
}
</style>
