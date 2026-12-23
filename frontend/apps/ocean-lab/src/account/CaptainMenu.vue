<script setup lang="ts">
import type { OnlineAccount } from '../gameBoot';

defineProps<{ account: OnlineAccount; leaveSea?: () => Promise<(() => void) | undefined> }>();
</script>

<template>
  <section v-if="account.session.state.user" class="captain" aria-label="Captain account">
    <p>
      Captain
      <strong data-testid="captain-name">{{
        account.identity.kind === 'captain' ? account.identity.displayName : account.session.state.user.displayName
      }}</strong>
    </p>
    <!-- New tabs keep this voyage open; the account pages are server-rendered. This tab keeps its
         captain whatever is chosen there; another captain sails in another tab (docs/captains.md#tabs). -->
    <a href="/account/captains" target="_blank" rel="noopener"
      >Captains<span class="sr-only"> (opens a new tab)</span></a
    >
    <a href="/account" target="_blank" rel="noopener">Account<span class="sr-only"> (opens a new tab)</span></a>
    <a v-if="account.session.state.user.admin" href="/admin" target="_blank" rel="noopener"
      >Admin<span class="sr-only"> (opens a new tab)</span></a
    >
    <button type="button" :disabled="account.session.state.busy" @click="account.session.signOut(leaveSea)">
      Sign out
    </button>
    <p v-if="account.session.state.feedback" class="warning" role="alert">
      {{ account.session.state.feedback.message }}
    </p>
  </section>
</template>

<style scoped>
.captain {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.3em 0.8em;
}
.captain p {
  margin: 0;
}
.captain p:first-child {
  flex: 1 1 auto;
}
.captain strong {
  color: var(--m-title);
  font: 600 1.1em var(--m-serif);
}
.captain a {
  display: inline-flex;
  align-items: center;
  min-height: 32px;
  color: var(--m-title);
}
.captain button {
  min-height: 34px;
  padding: 0.25em 0.6em;
  color: var(--m-title);
  background: var(--m-raised);
  font: inherit;
  border: 1px solid var(--m-brass);
  border-radius: 4px;
  cursor: pointer;
}
.captain button:hover {
  color: var(--m-ink);
  background: var(--m-gold);
}
.captain .warning {
  flex-basis: 100%;
  color: var(--m-bad);
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
</style>
