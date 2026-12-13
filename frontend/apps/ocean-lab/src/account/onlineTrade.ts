import type { GameApi, ServerCaptain, ServerFeatures } from '@aos/game-api';
import { fleet, loadLabSettlementControl, loadLabTradeData } from '@aos/trade-lab';
import { readLook, type CaptainLook } from '../port/appearance';
import type { TradeAuthorityFactory } from '../trade';
import type { CaptainCache } from './captainCache';
import { ServerTradeAuthority, type SyncStatus } from './serverAuthority';

export interface OnlineTradeInit {
  readonly api: GameApi;
  readonly captain: ServerCaptain;
  readonly features: ServerFeatures;
  readonly synced: boolean;
  readonly rulesChanged: boolean;
  readonly cache: CaptainCache;
  readonly onStatus: (status: SyncStatus) => void;
  readonly onDiverged: () => void;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * 32 hex digits for `commandId` (`^[A-Za-z0-9_-]{16,64}$`). getRandomValues, unlike randomUUID, also
 * works outside secure contexts (a LAN dev server over plain http).
 */
export function newCommandId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The authority factory `startLab` plays against online. The probe reads the lab's own sailing state,
 * as the lab authority's does; nothing it reads is sent to the server as truth.
 */
export function onlineTradeFactory(init: OnlineTradeInit): {
  readonly factory: TradeAuthorityFactory<CaptainLook>;
  readonly authority: () => ServerTradeAuthority<CaptainLook> | null;
} {
  let created: ServerTradeAuthority<CaptainLook> | null = null;
  const factory: TradeAuthorityFactory<CaptainLook> = (options) => {
    const data = loadLabTradeData();
    const trade: ServerTradeAuthority<CaptainLook> = new ServerTradeAuthority<CaptainLook>({
      api: init.api,
      data,
      control: loadLabSettlementControl(data),
      probe: {
        reading() {
          const m = options.motion();
          return { pos: m.pos, headingRad: m.headingRad, speedMs: m.speedMs, anchored: m.anchor?.phase === 'holding' };
        },
        simTimeSec: options.timeSec,
        capacityKg: () => fleet[trade.state().captain.hull].cargoCapacityKg,
        checkpoint: options.checkpoint,
        merchants: options.merchants,
        calendar: options.calendar,
        feedingBout: (g) => options.feedingBout(g.centre, g.radiusM, g.cueSpeciesIds, options.timeSec()),
      },
      captain: init.captain,
      features: init.features,
      synced: init.synced,
      rulesChanged: init.rulesChanged,
      cache: init.cache,
      voyage: init.cache.readVoyage(),
      lookOf: (captain) => readLook(captain.look),
      lookJson: (look) => ({ ...look }),
      newCommandId,
      sleep,
      nowMs: () => performance.now(),
      onStatus: init.onStatus,
      onDiverged: init.onDiverged,
    });
    created = trade;
    if (!init.synced) void trade.revalidate();
    return trade;
  };
  return { factory, authority: () => created };
}
