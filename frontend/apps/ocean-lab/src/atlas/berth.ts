import { HarbourRefusal } from './harbour';
import { helm } from './marketRequest';

const RETRY_MS = [1000, 2000, 4000, 8000, 15_000];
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
 * then. `lies` says whether she still lies there under that lease. False when the mooring has ended.
 */
export async function renewBerth(dock: () => Promise<unknown>, lies: () => boolean, pause = wait) {
  const renewal = (async () => {
    for (const ms of [...RETRY_MS, 0]) {
      try {
        await dock();
        return true;
      } catch (e) {
        if (!lies()) return true;
        if (!ms || !passing(e)) return false;
        await pause(ms);
        if (!lies()) return true;
      }
    }
    return false;
  })();
  helm.moored = renewal;
  try {
    return await renewal;
  } finally {
    if (helm.moored === renewal) helm.moored = undefined;
  }
}
