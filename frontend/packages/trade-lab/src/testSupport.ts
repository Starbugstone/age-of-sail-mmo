/** Test fixtures shared by this package's Vitest files. Not exported from the package. */
import { knotsToMs, type Vec2 } from '@aos/contracts';
import type { KeyValueStorage, LabShipProbe } from './authority';
import type { FishingCalendar, ShipReading } from './rules';
import { loadLabTradeData } from './labData';

export const data = loadLabTradeData();
/** The brig's hold (shared/data/ships/hero-merchant.json). */
export const BRIG_KG = 120000;
export const velastra = data.settlement('velastra')!;
export const torre = data.settlement('torre-grigia')!;
export const shoal = data.ground('banco-dei-tonni')!;
export const reef = data.ground('secca-dei-franti')!;
export const summerDay: FishingCalendar = { season: 'summer', dayPhase: 'day' };

export function moored(pos: Vec2, speedKn = 0, anchored = false): ShipReading {
  return { pos: { ...pos }, speedMs: knotsToMs(speedKn), anchored };
}

/** Deterministic generator for property tests (no Math.random in this repo's tests). */
export function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export class MemoryStorage implements KeyValueStorage {
  readonly items = new Map<string, string>();
  writes = 0;
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.writes++;
    this.items.set(key, value);
  }
  removeItem(key: string): void {
    this.items.delete(key);
  }
}

/** A movable ship and clock standing in for the lab's sailing simulation. */
export class FakeShip implements LabShipProbe {
  atTavern?: () => boolean;
  ship: ShipReading = moored(velastra.harbour);
  time = 0;
  bout = false;
  calendarNow: FishingCalendar = summerDay;
  capacity = BRIG_KG;
  reading(): ShipReading {
    return this.ship;
  }
  simTimeSec(): number {
    return this.time;
  }
  capacityKg(): number {
    return this.capacity;
  }
  calendar(): FishingCalendar {
    return this.calendarNow;
  }
  feedingBout(): boolean {
    return this.bout;
  }
}
