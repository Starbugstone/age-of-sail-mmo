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
  <p class="door-notice guest-banner" role="status" data-testid="guest-warning">
    <span
      ><strong>Guest voyage</strong> — nothing is saved when you leave. Register to keep your captain and cargo.</span
    >
    <span class="guest-links">
      <a :href="doorUrl('register')">Register<span class="ends"> (ends this voyage)</span></a>
      <a :href="doorUrl('sign-in')">Sign in<span class="ends"> (ends this voyage)</span></a>
    </span>
  </p>
</template>

<style scoped>
.guest-banner {
  display: grid;
  gap: 0.2rem;
  font-size: 0.875rem;
  line-height: 1.3;
  border-left-color: var(--door-gold);
}
.guest-links {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem 0.9rem;
}
.guest-links a {
  display: inline-block;
  padding: 0.3rem 0;
}
.ends {
  color: #d9ccb4;
}
</style>
