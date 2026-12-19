import { radiusKm, traffic } from '@shared/data/economy/rumours.json';
import shipping from '@shared/data/world/mediterranean/shipping.json';
import type { Town } from './chart';
import { towns } from './directory';
import { phaseMs, registerName, timetable } from './fleet';
import { commodities, profile, soloTradeKey } from './markets';
import type { SoloStore } from './soloStore';

export type ExpectedCargo = {
  ship: string;
  good: string;
  dueAt: number;
  ordinaryDueAt: number;
  held: boolean;
};
export type Relief = { port: string; observedAt: number; good: string };
export type PortBulletin = {
  port: string;
  issuedAt: number;
  arrivals: ExpectedCargo[];
  overdue: ExpectedCargo | null;
  storms: {
    port: string;
    observedAt: number;
    attribution: { text: string; licence: string; licenceUrl: string } | null;
  }[];
  relief: Relief[];
};
const byId = new Map(towns.map((t) => [t.id, t]));
export const portName = (port: string) => byId.get(port)?.name ?? port;
export const cargoName = (good: string) => commodities.find((c) => c.id === good)?.name ?? good;
// The guest's stalls use the same local schedule as solo play. Never infer a
// delayed cargo from the weather on the player's own ship.
export function localBulletin(home: Town, store: SoloStore, now: number): PortBulletin {
  const next = new Map<string, ExpectedCargo>();
  const listed = profile(home).goods;
  for (const route of (shipping.calls as Record<string, number[]>)[home.id] ?? []) {
    const lane = shipping.routes[route]!;
    const cycle = 2 * lane.trip;
    const stops = timetable(lane);
    for (const [i, destination] of stops.entries()) {
      if (destination.port !== home.id) continue;
      const origin = stops.at(i - 1)!;
      const ordinary = (destination.departMs || cycle) - destination.dwellMs;
      if (!listed.includes(origin.goods)) continue;
      for (let slot = 0; slot < lane.count; slot += 4) {
        const elapsed = (now + phaseMs(route, slot, lane)) % cycle;
        const dueAt = now + ordinary - elapsed;
        if (
          elapsed < origin.departMs ||
          dueAt <= now ||
          dueAt > now + traffic.hours * 3600000 ||
          (next.get(origin.goods)?.dueAt ?? Infinity) <= dueAt
        )
          continue;
        const ship = registerName(lane.register?.seed ?? route, slot, lane.register?.home ?? lane.from, 'Merchants');
        next.set(origin.goods, { ship, good: origin.goods, dueAt, ordinaryDueAt: dueAt, held: false });
      }
    }
  }
  const arrivals = [...next.values()].sort((a, b) => a.dueAt - b.dueAt).slice(0, traffic.deliveries);
  const relief: Relief[] = [];
  try {
    const save = JSON.parse(store.getItem(soloTradeKey) ?? '{}') as { relief?: Record<string, Omit<Relief, 'port'>> };
    for (const [port, entry] of Object.entries(save.relief ?? {})) {
      const t = byId.get(port);
      if (
        !t ||
        Math.hypot(t.pos.x - home.pos.x, t.pos.z - home.pos.z) > radiusKm * 1000 ||
        !Number.isSafeInteger(entry?.observedAt) ||
        entry.observedAt > now ||
        now - entry.observedAt >= traffic.reliefHours * 3600000
      )
        continue;
      relief.push({ port, good: entry.good, observedAt: entry.observedAt });
    }
  } catch {
    // Older or inaccessible saves still have the timetable.
  }
  relief.sort((a, b) => b.observedAt - a.observedAt);
  return {
    port: home.id,
    issuedAt: now,
    arrivals,
    overdue: null,
    storms: [],
    relief: relief.slice(0, traffic.recoveries),
  };
}
