/**
 * Lab trading and fishing (docs/decisions.md 2026-12-09): wires the `@aos/trade-lab` authority to the
 * lab's own sailing state. Position, speed, anchor and time come from the simulation, never from the
 * HUD; the save lives in this browser's localStorage. The game app replaces all of this with the server.
 */
import type { ChartPlace, ShipMotionState, Vec2 } from '@aos/contracts';
import {
  LabTradeAuthority,
  loadLabTradeData,
  type FishingCalendar,
  type KeyValueStorage,
  type TradeLabData,
} from '@aos/trade-lab';

export interface LabTradeOptions {
  motion: () => ShipMotionState;
  timeSec: () => number;
  capacityKg: number;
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
      reading() {
        const m = options.motion();
        return { pos: m.pos, speedMs: m.speedMs, anchored: m.anchor?.phase === 'holding' };
      },
      simTimeSec: options.timeSec,
      capacityKg: () => options.capacityKg,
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
