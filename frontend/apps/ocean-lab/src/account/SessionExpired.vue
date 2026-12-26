<script setup lang="ts">
import { onMounted, ref } from 'vue';
import DoorField from './DoorField.vue';
import type { Session } from './session';

const props = defineProps<{ session: Session }>();
const s = props.session.state;
const email = ref(s.user?.email ?? s.email);
const password = ref('');
const dialog = ref<HTMLDialogElement | null>(null);

onMounted(() => dialog.value?.showModal());

const signIn = () => props.session.signIn({ email: email.value, password: password.value });
</script>

<template>
  <!-- Escape must not dismiss it: the game cannot reach the server until the captain signs in again.
       The town and the helm listen for keys on the window, and would take the letters of the password. -->
  <dialog ref="dialog" class="door door-card expired" aria-labelledby="expired-title" @cancel.prevent @keydown.stop>
    <h2 id="expired-title">Your session has ended</h2>
    <p>Sign in again to keep sailing. Your ship stays where it is.</p>
    <div v-if="s.feedback" class="door-alert" role="alert">{{ s.feedback.message }}</div>
    <form novalidate @submit.prevent="signIn">
      <DoorField v-model="email" label="Email" type="email" autocomplete="username" :error="s.feedback?.fields.email" />
      <DoorField
        v-model="password"
        label="Password"
        type="password"
        autocomplete="current-password"
        :error="s.feedback?.fields.password"
      />
      <button type="submit" class="primary" :disabled="s.busy">{{ s.busy ? 'Signing in…' : 'Sign in' }}</button>
    </form>
    <div class="door-actions">
      <button type="button" class="text-button" :disabled="s.busy" @click="session.signOut()">
        Sign in as another captain
      </button>
    </div>
  </dialog>
</template>

<style scoped>
.expired {
  margin: auto;
  max-height: calc(var(--safe-height) - 1em);
  overflow-y: auto;
}
.expired h2 {
  margin-top: 0;
}
</style>
