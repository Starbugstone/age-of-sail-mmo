<template>
  <nav class="drills" aria-label="Practice at sea">
    <a href="?practice=guns" target="_blank" rel="noopener">Gunnery practice <span aria-hidden="true">↗</span></a>
    <a href="?practice=kraken" target="_blank" rel="noopener">Fight the Kraken <span aria-hidden="true">↗</span></a>
    <small>Opens in a new tab with a separate ship and supplies.</small>
  </nav>
</template>

<style scoped>
.drills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  border-top: 1px solid var(--m-line);
  padding-top: 0.75em;
  margin-top: 0.75em;
}
.drills a {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  flex: 1 1 9em;
  gap: 0.4em;
  color: var(--m-title);
  background: var(--m-raised);
  border: 1px solid var(--m-brass);
  border-radius: 6px;
  font-weight: 700;
  font-size: 0.94rem;
  text-decoration: none;
}
.drills a:hover {
  color: var(--m-ink);
  background: var(--m-gold);
}
.drills small {
  width: 100%;
}
</style>
