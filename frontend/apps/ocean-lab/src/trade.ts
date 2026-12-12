/**
 * Lab trading and fishing (docs/decisions.md 2026-12-09): wires the `@aos/trade-lab` authority to the
 * lab's own sailing state. Position, speed, anchor and time come from the simulation, never from the
 * HUD; the save lives in this browser's localStorage. The game app replaces all of this with the server.
 */
import type { ChartPlace, ShipMotionState, Vec2 } from '@aos/contracts';
import {
  LabTradeAuthority,
  castProgress,
  groundAt,
  loadLabTradeData,
  type FishingCalendar,
  type KeyValueStorage,
  type MerchantReading,
  type TradeLabData,
} from '@aos/trade-lab';

import type { NetReading } from '@aos/ships';

export function readNets(trade: LabTradeAuthority, position: Vec2): NetReading {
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
  capacityKg: number | (() => number);
  checkpoint?: () => unknown;
  merchants?: () => readonly MerchantReading[];
  calendar: () => FishingCalendar;
  feedingBout: (centre: Vec2, radiusM: number, speciesIds: readonly string[], utc: number) => boolean;
}

function browserStorage(): KeyValueStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function createLabTrade(options: LabTradeOptions, data: TradeLabData = loadLabTradeData()) {
  return new LabTradeAuthority(
    data,
    {
      boardingRoll: () => 1 + Math.floor((crypto.getRandomValues(new Uint32Array(1))[0]! * 100) / 4294967296),
      reading() {
        const m = options.motion();
        return { pos: m.pos, headingRad: m.headingRad, speedMs: m.speedMs, anchored: m.anchor?.phase === 'holding' };
      },
      simTimeSec: options.timeSec,
      capacityKg: () => (typeof options.capacityKg === 'number' ? options.capacityKg : options.capacityKg()),
      checkpoint: options.checkpoint,
      merchants: options.merchants,
      calendar: options.calendar,
      feedingBout: (g) => options.feedingBout(g.centre, g.radiusM, g.cueSpeciesIds, options.timeSec()),
    },
    browserStorage(),
  );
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
