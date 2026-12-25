/**
 * Passes the helm to the server. Also while reconnecting: the order then waits in SyncClient, so a
 * captain who stows the oars during an outage does not row on under the old order afterwards.
 */
import type { HelmOrder, SyncClient } from '@aos/net-sync';
import { reconcilesOwner } from './connection';
import { helmOrder, shouldSendOrder, type HelmReading } from './intent';

export interface HelmHost {
  helm(): HelmReading;
  /** A stopped voyage still owns the remaining marks until the captain takes over. */
  holdingCourse?(): boolean;
}

export function helmRelay(
  client: Pick<SyncClient, 'state' | 'epoch' | 'voyageActive' | 'steer'>,
  host: HelmHost,
): { steer(): void; reset(): void; readonly last: HelmOrder | null } {
  let last: HelmOrder | null = null;
  return {
    steer() {
      // Before the first join there is no ship to steer. A helm order would cancel the voyage: manual
      // control goes through cancelVoyage first.
      if (!reconcilesOwner(client.state) || client.epoch === null) return;
      if (client.voyageActive || host.holdingCourse?.()) {
        // The voyage replaced the last order, so the same one given after it is news to the server.
        last = null;
        return;
      }
      const order = helmOrder(host.helm());
      if (!shouldSendOrder(last, order)) return;
      last = order;
      client.steer(order);
    },
    /** A new epoch starts a new intent sequence: the helm's order is given again. */
    reset() {
      last = null;
    },
    get last() {
      return last;
    },
  };
}
