<script setup lang="ts">
import type { OnlineAccount } from '../gameBoot';
import { SYNC_LABELS } from './serverAuthority';

const props = defineProps<{ account: OnlineAccount }>();
const session = props.account.session;
</script>

<template>
  <section v-if="session.state.user" class="captain" aria-label="Captain account">
    <p>
      Captain <strong data-testid="captain-name">{{ session.state.user.displayName }}</strong>
      <span class="sync" role="status" data-testid="captain-sync">{{ SYNC_LABELS[account.sync.status] }}</span>
    </p>
    <!-- New tabs keep this voyage open; the account pages are server-rendered. -->
    <a href="/account" target="_blank" rel="noopener">Account<span class="sr-only"> (opens a new tab)</span></a>
    <a v-if="session.state.user.admin" href="/admin" target="_blank" rel="noopener"
      >Admin<span class="sr-only"> (opens a new tab)</span></a
    >
    <button type="button" :disabled="session.state.busy" @click="session.signOut()">Sign out</button>
    <p v-if="session.state.feedback" class="warning" role="alert">{{ session.state.feedback.message }}</p>
  </section>
</template>

<style scoped>
.captain {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4em 0.8em;
  margin: 0.6em 0;
  padding: 0.5em 0.7em;
  border-left: 3px solid #b99661;
  background: #10202a;
}
.captain p {
  margin: 0;
}
.captain p:first-child {
  flex: 1 1 auto;
}
.captain strong {
  color: #ffda98;
  font:
    600 1.1em Georgia,
    serif;
}
.captain a {
  color: #ffda98;
  min-height: 32px;
  display: inline-flex;
  align-items: center;
}
.captain .sync {
  display: block;
  font-size: 0.85em;
  color: #d9ccb4;
}
.captain .warning {
  flex-basis: 100%;
  color: #ffb3a1;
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
