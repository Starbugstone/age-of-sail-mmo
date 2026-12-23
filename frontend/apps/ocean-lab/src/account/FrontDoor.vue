<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import DoorField from './DoorField.vue';
import type { DoorView, Session } from './session';

const props = defineProps<{ session: Session }>();
const s = props.session.state;
const logo = `${import.meta.env.BASE_URL}assets/brand/maestrale.webp`;

const email = ref(s.email);
const password = ref('');
const displayName = ref('');
const heading = ref<HTMLElement | null>(null);
const alert = ref<HTMLElement | null>(null);

const titles: Record<DoorView, string> = {
  'sign-in': 'Sign in',
  register: 'Create an account',
  forgot: 'Forgot your password?',
  resend: 'Resend the confirmation email',
  inbox: 'Check your inbox',
};

function go(view: DoorView): void {
  if (s.email) email.value = s.email;
  password.value = '';
  props.session.show(view);
}

watch(
  () => s.view,
  () => void nextTick(() => heading.value?.focus()),
);
watch(
  () => s.feedback,
  (feedback) => {
    if (feedback) void nextTick(() => alert.value?.focus());
  },
);

const field = (name: string): string | undefined => s.feedback?.fields[name];

const signIn = () => props.session.signIn({ email: email.value, password: password.value });
const register = () =>
  props.session.register({ email: email.value, displayName: displayName.value, password: password.value });
const forgot = () => props.session.requestPasswordReset(email.value);
const resend = () => props.session.resendVerification(email.value);
</script>

<template>
  <main class="door door-sea" aria-labelledby="door-title">
    <section class="door-card door-fade">
      <h1 id="door-title" class="door-title">
        <img :src="logo" class="door-logo" width="960" height="640" alt="Maestrale" />
      </h1>
      <p class="tagline">Mediterranean trade under sail. Sign in to take the helm of your own ship.</p>
      <h2 ref="heading" tabindex="-1">{{ titles[s.view] }}</h2>

      <div v-if="s.feedback" ref="alert" class="door-alert" role="alert" tabindex="-1">
        {{ s.feedback.message }}
        <button v-if="s.feedback.code === 'email_not_verified'" type="button" class="text-button" @click="go('resend')">
          Send the confirmation again
        </button>
      </div>
      <p v-if="s.notice" class="door-notice" role="status">{{ s.notice }}</p>

      <form v-if="s.view === 'sign-in'" novalidate @submit.prevent="signIn">
        <DoorField v-model="email" label="Email" type="email" autocomplete="username" :error="field('email')" />
        <DoorField
          v-model="password"
          label="Password"
          type="password"
          autocomplete="current-password"
          :error="field('password')"
        />
        <button type="submit" class="primary" :disabled="s.busy">{{ s.busy ? 'Signing in…' : 'Sign in' }}</button>
      </form>

      <form v-else-if="s.view === 'register'" novalidate @submit.prevent="register">
        <DoorField v-model="email" label="Email" type="email" autocomplete="email" :error="field('email')" />
        <DoorField
          v-model="displayName"
          label="Captain name"
          type="text"
          autocomplete="nickname"
          hint="3 to 24 letters, numbers, spaces, apostrophes or hyphens. Other captains see it."
          :minlength="3"
          :maxlength="24"
          :error="field('displayName')"
        />
        <DoorField
          v-model="password"
          label="Password"
          type="password"
          autocomplete="new-password"
          hint="At least 10 characters."
          :minlength="10"
          :error="field('password')"
        />
        <button type="submit" class="primary" :disabled="s.busy">
          {{ s.busy ? 'Creating…' : 'Create account' }}
        </button>
      </form>

      <form v-else-if="s.view === 'forgot'" novalidate @submit.prevent="forgot">
        <p>We will email you a link to choose a new password.</p>
        <DoorField v-model="email" label="Email" type="email" autocomplete="email" :error="field('email')" />
        <button type="submit" class="primary" :disabled="s.busy">Send the reset link</button>
      </form>

      <form v-else-if="s.view === 'resend'" novalidate @submit.prevent="resend">
        <p>Use the address you signed up with. The link in the email confirms your account.</p>
        <DoorField v-model="email" label="Email" type="email" autocomplete="email" :error="field('email')" />
        <button type="submit" class="primary" :disabled="s.busy">Send the confirmation</button>
      </form>

      <template v-else>
        <p>
          If <strong>{{ s.email }}</strong> can receive it, a confirmation email is on its way. Open the link in it,
          then come back and sign in.
        </p>
        <p class="hint">Already have an account with this address? The email tells you so instead.</p>
      </template>

      <section v-if="s.view === 'sign-in' || s.view === 'register'" class="door-guest" aria-label="Guest voyage">
        <template v-if="s.guestPlay">
          <button type="button" :disabled="s.busy" @click="session.sailAsGuest()">Sail as a guest</button>
          <p class="hint">Nothing is saved when you leave.</p>
        </template>
        <p v-else class="hint" data-testid="guest-closed">
          Guest voyages are closed for now. Register or sign in to sail.
        </p>
      </section>

      <nav class="door-actions" aria-label="Account options">
        <button v-if="s.view !== 'sign-in'" type="button" class="text-button" @click="go('sign-in')">
          Back to sign in
        </button>
        <button v-if="s.view === 'sign-in'" type="button" class="text-button" @click="go('register')">
          Create an account
        </button>
        <button v-if="s.view === 'sign-in'" type="button" class="text-button" @click="go('forgot')">
          Forgot password?
        </button>
        <button
          v-if="s.view === 'sign-in' || s.view === 'inbox'"
          type="button"
          class="text-button"
          @click="go('resend')"
        >
          Resend confirmation
        </button>
      </nav>
    </section>
  </main>
</template>

<style scoped>
.door-guest {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.2rem 0.8rem;
  margin-top: 0.9rem;
  padding-top: 0.7rem;
  border-top: 1px solid var(--m-line);
}
.door-guest p {
  margin: 0;
}
</style>
