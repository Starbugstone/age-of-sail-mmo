import { onScopeDispose, watch, type Ref } from 'vue';
import { onLostAnswer } from '../apiRequest';
import type { Reading } from './sailing';

const RETRY_MS = 20_000;
/** An order whose answer was lost is over on the server by then, whatever became of it. */
export const SETTLED_MS = 5_000;

/**
 * When a part of the page asks the server for what it shows without being told to: until it has it, and
 * once more after an answer that was lost or a reconnect, because the change it told of never got here.
 * While the shared sea is away it asks nothing. Every read goes through the function this answers with,
 * also one that the captain asked for.
 */
export function useRereads(o: {
  online: boolean;
  /** Whether the shared sea answers. */
  live: Readonly<Ref<boolean>>;
  ship: Readonly<Ref<Reading | undefined>>;
  /** Whether the page has it, as far as it knows. */
  known: () => boolean;
  ask: () => unknown;
}) {
  let asking = false;
  let failed = false;
  let readAt = 0;
  /** Since when something may have changed that this page never heard of. */
  let doubt = 0;
  let epoch: number | undefined;
  if (o.online) {
    watch(o.ship, (ship) => {
      if (!o.live.value || !ship?.ready || asking) return;
      if (epoch && ship.epoch && ship.epoch !== epoch) doubt = Date.now();
      epoch = ship.epoch ?? epoch;
      const known = o.known();
      if (known && !doubt) return;
      const retry = readAt + RETRY_MS;
      // A doubt never holds up what is missing: a new captain's log is only made by its first read.
      const due = known ? Math.max(doubt + SETTLED_MS, failed ? retry : 0) : retry;
      if (Date.now() > due) o.ask();
    });
    onScopeDispose(onLostAnswer(() => (doubt = Date.now())));
  }
  /** `read` answers whether it was had. */
  return async (read: () => Promise<boolean>) => {
    const at = (readAt = Date.now());
    asking = true;
    failed = !(await read());
    asking = false;
    if (!failed && at - doubt >= SETTLED_MS) doubt = 0;
    return !failed;
  };
}
