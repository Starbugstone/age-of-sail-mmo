import { reactive, readonly } from 'vue';
import type { Account, CaptainLookJson, GameApi, ServerCaptain, ServerFeatures } from '@aos/game-api';
import { retryDelayMs } from './bootDecision';
import { captainCache, forgetCaptains, takeDemoNotice, type CacheStorage, type CaptainCache } from './captainCache';
import { describeFailure, type Feedback } from './messages';

/**
 * After sign-in, before the world loads (docs/ocean-lab.md#online-mode):
 * loading: asking the server for the captain. commission: the account has none yet; choose a look.
 * closed: the server did not answer (retrying with backoff). ready: the world may start.
 */
export type CaptainPhase = 'waiting' | 'loading' | 'commission' | 'closed' | 'ready';

export interface ReadyCaptain {
  readonly captain: ServerCaptain;
  readonly features: ServerFeatures;
  /** False when the captain came from this browser's cache and is still being revalidated. */
  readonly synced: boolean;
  readonly rulesChanged: boolean;
  readonly cache: CaptainCache;
}

export interface CaptainBootDeps {
  readonly api: GameApi;
  readonly storage: CacheStorage | null;
  /** This build's rules version; null skips the comparison (tests, dev without a define). */
  readonly rulesVersion: string | null;
  readonly schedule: (task: () => void, ms: number) => () => void;
  readonly onReady: (ready: ReadyCaptain) => void;
}

export interface CaptainBootState {
  phase: CaptainPhase;
  busy: boolean;
  feedback: Feedback | null;
  retryInSec: number;
  /** The account's display name: the captain sails under it. */
  name: string;
  /** Show once per browser: demo progress stays on this device and does not carry over. */
  demoNotice: boolean;
}

export type CaptainBoot = ReturnType<typeof createCaptainBoot>;

export function createCaptainBoot(deps: CaptainBootDeps) {
  const state = reactive<CaptainBootState>({
    phase: 'waiting',
    busy: false,
    feedback: null,
    retryInSec: 0,
    name: '',
    demoNotice: false,
  });
  let cache: CaptainCache | null = null;
  let features: ServerFeatures = {};
  let rulesChanged = false;
  let failures = 0;
  let cancelRetry: (() => void) | null = null;

  const ready = (captain: ServerCaptain, synced: boolean): void => {
    state.phase = 'ready';
    deps.onReady({ captain, features, synced, rulesChanged, cache: cache! });
  };

  async function load(): Promise<void> {
    if (state.busy || state.phase === 'ready' || !cache) return;
    cancelRetry?.();
    cancelRetry = null;
    state.phase = 'loading';
    state.busy = true;
    let result;
    try {
      result = await deps.api.captain();
    } finally {
      state.busy = false;
    }
    if (result.ok && !result.value.unchanged) {
      failures = 0;
      const answer = result.value;
      features = answer.features;
      rulesChanged = deps.rulesVersion !== null && answer.rulesVersion !== deps.rulesVersion;
      if (answer.captain) {
        cache.write({ captain: answer.captain, features });
        ready(answer.captain, true);
      } else {
        // The commission screen carries the demo notice itself.
        state.demoNotice = false;
        state.phase = 'commission';
      }
      return;
    }
    // 401: the session-expired dialog takes over; retry() runs again after the next sign-in.
    if (!result.ok && result.error.kind === 'http' && result.error.status === 401) return;
    failures += 1;
    const delay = retryDelayMs(failures);
    state.retryInSec = Math.round(delay / 1000);
    state.phase = 'closed';
    cancelRetry = deps.schedule(() => void load(), delay);
  }

  /** The account is known: paint from its cache at once, or ask the server first. */
  function enter(user: Account): void {
    if (state.phase !== 'waiting') return;
    forgetCaptains(deps.storage, user.id);
    cache = captainCache(deps.storage, user.id);
    state.name = user.displayName;
    state.demoNotice = takeDemoNotice(deps.storage);
    const cached = cache.read();
    if (cached) {
      features = cached.features;
      ready(cached.captain, false);
      return;
    }
    void load();
  }

  /** Commissions the captain. Safe to repeat: the server keeps one captain per account. */
  async function commission(look: CaptainLookJson): Promise<void> {
    if (state.busy || state.phase !== 'commission' || !cache) return;
    state.busy = true;
    state.feedback = null;
    let result;
    try {
      result = await deps.api.createCaptain(look);
    } finally {
      state.busy = false;
    }
    if (result.ok) {
      cache.write({ captain: result.value, features });
      ready(result.value, true);
      return;
    }
    if (result.error.kind === 'http' && result.error.code === 'rules_changed') rulesChanged = true;
    state.feedback = describeFailure(result.error);
  }

  return {
    state: readonly(state),
    enter,
    retry: load,
    commission,
    dismissNotice: () => {
      state.demoNotice = false;
    },
  };
}
