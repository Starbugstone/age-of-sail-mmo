/**
 * Lab trading and fishing (docs/decisions.md 2026-12-09): wires the `@aos/trade-lab` authority to the
 * lab's own sailing state. Position, speed, anchor and time come from the simulation, never from the
 * HUD; the save lives in this browser's localStorage. The game app replaces all of this with the server.
 */
import { scheduleHash, type ChartPlace, type ShipMotionState, type Vec2 } from '@aos/contracts';
import {
  LabTradeAuthority,
  castProgress,
  fleet,
  groundAt,
  loadLabTradeData,
  type FishingCalendar,
  type RegionalDay,
  type KeyValueStorage,
  type LabShipProbe,
  type MerchantReading,
  type TradeAuthority,
  type TradeLabData,
} from '@aos/trade-lab';

import type { NetReading } from '@aos/ships';

export const UTC_DAY_MS = 86_400_000;

/** Local stand-in for the server draw. Keep the v1 fishing key for old replay dates.
 * The day follows real UTC, independently of the 36-minute lighting cycle. */
export function labRegionalDay(regionId: string, nowMs: number): RegionalDay {
  const utcDay = Math.floor(nowMs / UTC_DAY_MS);
  return { utcDay, seed: scheduleHash(`lab/${regionId}/fishing/${utcDay}`) };
}

export function readNets(
  trade: Pick<TradeAuthority, 'state' | 'now' | 'data' | 'lastCastOutcome'>,
  position: Vec2,
): NetReading {
  const save = trade.state();
  const now = trade.now();
  if (save.cast) return { kind: 'out', ...save.cast, ...castProgress(trade.data, save.cast, now) };
  const last = trade.lastCastOutcome();
  const ground = groundAt(trade.data, position);
  const cooling = !!ground && (save.cooldowns[ground.id] ?? 0) > now;
  if (!last) return { kind: cooling ? 'cooldown' : 'idle' };
  return {
    kind: last.kind,
    id: last.cast.id,
    elapsedSec: now - last.atSec,
    soakSec: last.atSec - last.cast.startSec,
    units: last.units,
    bout: last.cast.bout,
    cooling,
  };
}

export interface LabTradeOptions {
  motion: () => ShipMotionState;
  timeSec: () => number;
  checkpoint?: () => unknown;
  merchants?: () => readonly MerchantReading[];
  calendar: () => FishingCalendar;
  feedingBout: (centre: Vec2, radiusM: number, speciesIds: readonly string[], utc: number) => boolean;
}

/** Creates the authority `startLab` plays against; the default is the in-browser lab authority. */
export type TradeAuthorityFactory<Look = unknown> = (options: LabTradeOptions) => TradeAuthority<Look>;

function browserStorage(): KeyValueStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Builds the lab authority; guest play passes its own storage and subclass (src/account/guestTrade.ts). */
export type LabAuthorityConstructor = (
  data: TradeLabData,
  probe: LabShipProbe,
  storage: KeyValueStorage | null,
) => LabTradeAuthority;

export function createLabTrade(
  options: LabTradeOptions,
  data: TradeLabData = loadLabTradeData(),
  storage: KeyValueStorage | null = browserStorage(),
  make: LabAuthorityConstructor = (d, probe, store) => new LabTradeAuthority(d, probe, store),
) {
  const trade: LabTradeAuthority = make(
    data,
    {
      boardingRoll: () => 1 + Math.floor((crypto.getRandomValues(new Uint32Array(1))[0]! * 100) / 4294967296),
      reading() {
        const m = options.motion();
        return { pos: m.pos, headingRad: m.headingRad, speedMs: m.speedMs, anchored: m.anchor?.phase === 'holding' };
      },
      simTimeSec: options.timeSec,
      // Match save validation even during a hull preview or while a shipyard switch reloads.
      capacityKg: () => fleet[trade.state().captain.hull].cargoCapacityKg,
      checkpoint: options.checkpoint,
      merchants: options.merchants,
      calendar: options.calendar,
      feedingBout: (g) => options.feedingBout(g.centre, g.radiusM, g.cueSpeciesIds, options.timeSec()),
    },
    storage,
  );
  return trade;
}

/**
 * Names and boundaries of the charted fishing grounds. The settlements are already `port` places with
 * harbour symbols, from the same settlements.json (@aos/world `portPlaces`).
 */
export function fishingChartPlaces(data: TradeLabData): ChartPlace[] {
  return data.grounds
    .filter((g) => g.charted)
    .map((g) => ({ id: g.id, name: g.name, kind: 'fishing-ground', pos: g.centre, radiusM: g.radiusM }));
}
