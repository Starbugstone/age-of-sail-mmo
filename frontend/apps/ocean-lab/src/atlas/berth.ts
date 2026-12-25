import { HarbourRefusal } from './harbour';
import { helm } from './marketRequest';
import { SIGNED_IN_AGAIN } from '../sessionEvents';

const LIMIT_MS = 30_000;
const LONGEST_TRY_MS = 10_000;
const LONGEST_PAUSE_MS = 8000;
let newest: Promise<boolean> | undefined;
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
/** The harbour did not decide: no answer, too busy, or the lease and the session are being renewed. */
const passing = (e: unknown) =>
  !(e instanceof HarbourRefusal) ||
  e.status >= 500 ||
  [401, 408, 429].includes(e.status) ||
  e.code === 'lease_expired' ||
  e.code === 'not_joined';

/**
 * The ship came back under a new lease and still lies at her berth, but the server has forgotten that she
 * is docked. Orders from the quay wait for this (`helm.moored`), because the server would refuse them until
 * then. `lies` says whether she still lies there under that lease. True once she is docked again. A renewal
 * that a newer lease has overtaken ends as the newest one does, for the orders that wait for it. A guest
 * cannot sign in again, so a 401 ends it.
 */
export async function renewBerth(dock: (timeoutMs: number) => Promise<unknown>, lies: () => boolean, guest = false) {
  const over = new AbortController();
  const tries = async () => {
    let end = Date.now() + LIMIT_MS;
    for (let pause = 1000; ; pause = Math.min(pause * 2, LONGEST_PAUSE_MS)) {
      const signedIn = new Promise<void>((done) =>
        window.addEventListener(SIGNED_IN_AGAIN, () => done(), { once: true, signal: over.signal }),
      );
      try {
        await dock(Math.max(1, Math.min(LONGEST_TRY_MS, end - Date.now())));
        return lies();
      } catch (e) {
        // Nobody can answer for her until the captain has signed in again.
        if (e instanceof HarbourRefusal && e.status === 401) {
          if (guest || !lies()) return false;
          await signedIn;
          end = Date.now() + LIMIT_MS;
        }
        if (!lies() || !passing(e) || Date.now() + pause >= end) return false;
      }
      await wait(pause);
      if (!lies()) return false;
    }
  };
  if (!helm.moored) helm.waited = false;
  const renewal: Promise<boolean> = tries().then((kept) => (newest === renewal ? kept : newest!));
  helm.moored = newest = renewal;
  try {
    return await renewal;
  } finally {
    over.abort();
    if (helm.moored === renewal) helm.moored = undefined;
  }
}
