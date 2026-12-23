<script setup lang="ts">
/** Every key the game answers to, on one card in the menu. */
const keys: [string, string][] = [
  ['A D', 'Steer port, starboard'],
  ['W S', 'More sail, less sail'],
  ['O', 'Oars'],
  ['X', 'Anchor'],
  ['C', 'Look ahead again'],
  ['M', 'Chart'],
  ['I', 'Cargo'],
  ['N', 'Nearby ships'],
  ['B', 'Market book'],
  ['L', 'Captain’s log'],
  ['H', 'Hide the controls for a clear view'],
  ['Esc', 'Close, or cancel the course'],
];
</script>

<template>
  <section class="keys" aria-label="Keys">
    <h3>Keys</h3>
    <dl>
      <div v-for="[key, does] in keys" :key="key">
        <dt>
          <kbd v-for="k in key.split(' ')" :key="k">{{ k }}</kbd>
        </dt>
        <dd>{{ does }}</dd>
      </div>
    </dl>
  </section>
</template>

<style scoped>
.keys {
  width: auto;
}
h3 {
  margin: 0 0 0.4em;
  font:
    600 1.15em Georgia,
    serif;
  color: #ffdf9e;
}
dl {
  display: grid;
  gap: 0.3em;
  margin: 0;
  font-size: 0.92em;
}
dl > div {
  display: grid;
  grid-template-columns: 4.8em 1fr;
  align-items: baseline;
}
dt {
  display: flex;
  gap: 0.25em;
}
dd {
  margin: 0;
}
kbd {
  min-width: 1.2em;
  padding: 0.05em 0.35em;
  border: 1px solid #ac925e;
  border-radius: 4px;
  background: #1a3745;
  color: #ffe4ae;
  font:
    600 0.92em/1.4 system-ui,
    sans-serif;
  text-align: center;
}
</style>
