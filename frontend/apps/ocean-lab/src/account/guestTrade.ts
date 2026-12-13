/**
 * Guest play on the online build (docs/decisions.md, guest play): the demo rules run in this page
 * only. Nothing goes to localStorage or to the server, and nothing is ever imported into an account.
 */
import { LabTradeAuthority, isHull, type KeyValueStorage, type LabResult, type YardItem } from '@aos/trade-lab';
import type { CaptainLook } from '../port/appearance';
import { createLabTrade, type TradeAuthorityFactory } from '../trade';

export const GUEST_HULL_REFUSAL =
  'A guest voyage keeps its first ship: changing ships reloads the harbour and would end the voyage. Register to build a fleet.';

/** Storage that lives as long as the page: a reload or leaving loses it. */
export function memoryStorage(): KeyValueStorage {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

/** The lab authority, except a new hull: the lab reloads the page to rebuild the ship, which ends a guest voyage. */
export class GuestTradeAuthority extends LabTradeAuthority {
  override outfit(item: YardItem): LabResult<YardItem> {
    if (isHull(item)) return { ok: false, reason: GUEST_HULL_REFUSAL };
    return super.outfit(item);
  }
}

export const guestTradeFactory: TradeAuthorityFactory<CaptainLook> = (options) =>
  createLabTrade(
    options,
    undefined,
    memoryStorage(),
    (data, probe, storage) => new GuestTradeAuthority(data, probe, storage),
  );
