<script setup lang="ts">
import { DOOR_PARAM, type DoorView } from './session';

// Plain links: following one unloads the page, which ends the guest voyage (nothing is kept to carry over).
const doorUrl = (view: DoorView): string => {
  const url = new URL(window.location.href);
  url.searchParams.set(DOOR_PARAM, view);
  return url.pathname + url.search;
};
</script>

<template>
  <p class="guest-warning" role="status" data-testid="guest-warning">
    <span
      ><strong>Guest voyage</strong> — nothing is saved when you leave. Register to keep your captain and cargo.</span
    >
    <span class="links">
      <a :href="doorUrl('register')">Register<span class="ends"> (ends this voyage)</span></a>
      <a :href="doorUrl('sign-in')">Sign in<span class="ends"> (ends this voyage)</span></a>
    </span>
  </p>
</template>

<style scoped>
.guest-warning {
  display: grid;
  gap: 0.2em;
  margin: 0;
  padding-left: 0.6em;
  border-left: 3px solid var(--m-title);
  line-height: 1.3;
}
.guest-warning strong {
  color: var(--m-title);
}
.links {
  display: flex;
  flex-wrap: wrap;
  gap: 0.1em 0.9em;
}
.links a {
  display: inline-block;
  padding: 0.25em 0;
  color: var(--m-title);
}
.ends {
  color: var(--m-dim);
}
</style>
