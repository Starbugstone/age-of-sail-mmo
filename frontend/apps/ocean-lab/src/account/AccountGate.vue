<script setup lang="ts">
import './door.css';
import CommissionScreen from './CommissionScreen.vue';
import FrontDoor from './FrontDoor.vue';
import SessionExpired from './SessionExpired.vue';
import type { CaptainBoot } from './captainBoot';
import { SYNC_LABELS, type SyncStatus } from './serverAuthority';
import type { Session } from './session';

defineProps<{ session: Session; boot: CaptainBoot; sync: { readonly status: SyncStatus } }>();
const reload = () => window.location.reload();
</script>

<template>
  <FrontDoor v-if="session.state.phase === 'signed-out'" :session="session" />
  <main v-else-if="session.state.phase !== 'signed-in'" class="door door-sea" aria-labelledby="harbour-title">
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
  <template v-else>
    <CommissionScreen v-if="boot.state.phase === 'commission'" :boot="boot" />
    <main v-else-if="boot.state.phase !== 'ready'" class="door door-sea" aria-labelledby="captain-title">
      <section class="door-card door-fade">
        <h1 id="captain-title" class="door-title">Maestrale</h1>
        <template v-if="boot.state.phase === 'closed'">
          <h2>Harbour master unreachable</h2>
          <p role="status">
            Your captain could not be fetched. Trying again in {{ boot.state.retryInSec }} s. Nothing was changed.
          </p>
          <div class="door-actions">
            <button type="button" class="primary" @click="boot.retry()">Try again now</button>
          </div>
        </template>
        <p v-else role="status">Fetching your captain…</p>
      </section>
    </main>
    <div v-else class="door online-banners">
      <p v-if="sync.status === 'reload'" class="door-alert" role="alert" data-testid="sync-reload">
        {{ SYNC_LABELS.reload }}
        <button type="button" class="primary" @click="reload">Reload</button>
      </p>
      <p v-else-if="sync.status === 'unreachable'" class="door-alert" role="status" data-testid="sync-unreachable">
        {{ SYNC_LABELS.unreachable }}
      </p>
      <p v-if="boot.state.demoNotice" class="door-notice" role="status" data-testid="demo-notice">
        Progress from the offline demo stays in the browser where you played it. It does not carry into the online game.
        <button type="button" @click="boot.dismissNotice()">Got it</button>
      </p>
    </div>
    <SessionExpired v-if="session.state.expired" :session="session" />
  </template>
</template>

<style scoped>
.online-banners {
  position: fixed;
  top: calc(var(--safe-top) + 0.5rem);
  left: 50%;
  z-index: 30;
  display: grid;
  gap: 0.4rem;
  width: min(92vw, 34rem);
  transform: translateX(-50%);
  pointer-events: none;
}
.online-banners p {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem 0.8rem;
  margin: 0;
  background-color: #10202af0;
  pointer-events: auto;
}
.online-banners:empty {
  display: none;
}
</style>
