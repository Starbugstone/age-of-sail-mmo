<script setup lang="ts">
import './door.css';
import FrontDoor from './FrontDoor.vue';
import SessionExpired from './SessionExpired.vue';
import type { Session } from './session';

// The guest warning and the captain menu live in the game's HUD (atlas/MediterraneanGame.vue).
defineProps<{ session: Session }>();
</script>

<template>
  <FrontDoor v-if="session.state.phase === 'signed-out'" :session="session" />
  <template v-else-if="session.state.phase === 'signed-in' || session.state.phase === 'guest'">
    <SessionExpired v-if="session.state.expired" :session="session" />
  </template>
  <main v-else class="door door-sea" aria-labelledby="harbour-title">
    <section class="door-card door-fade">
      <h1 id="harbour-title" class="door-title">Maestrale</h1>
      <template v-if="session.state.phase === 'closed'">
        <h2>Harbour closed</h2>
        <p role="status">
          The game server is not answering. Trying again in {{ session.state.retryInSec }} s. Your account is safe.
        </p>
        <div class="door-actions">
          <button type="button" class="primary" @click="session.retry()">Try again now</button>
        </div>
      </template>
      <p v-else role="status">Reaching the harbour…</p>
    </section>
  </main>
</template>
