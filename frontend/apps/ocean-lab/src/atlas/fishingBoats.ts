import { fishingActorBase } from '../multiplayer/rosterView';
import type { Vec2 } from '@aos/contracts';
import routes from '@shared/data/world/mediterranean/fishing-boats.json';
import { tickSeconds } from '@shared/data/economy/coastal-markets.json';
import { fishing } from '@shared/data/economy/lab-trade.json';
import type { RemoteSample } from '../multiplayer/remoteFleet';
import { catchSize, departureMark, feedingBout, isLampOpen } from './fishing';
import { distance, ports } from './geography';

type Boat = { ground: string; period: number; phase: number; legSec: number; paths: number[][][] };
const boats: Record<string, Boat> = routes;
export const fishingHome = (port: string) => !!boats[port];
const tickMs = tickSeconds * 1000;
const soak = fishing.maxCastSec * 1000;

export function fishingTrip(port: string, tick: number, legMs?: number) {
  const boat = boats[port];
  if (!boat || (tick - boat.phase) % boat.period !== 0) return;
  const departure = tick * tickMs - 2 * boat.legSec * 1000 - soak;
  const leg = legMs ?? boat.legSec * 1000;
  const cast = departure + leg;
  const landing = cast + soak + leg;
  if (departure < 0) return;
  const index = Math.floor(departure / 86400000) % boat.paths.length;
  const mark = departureMark(boat.ground, index);
  if (!mark || !isLampOpen(mark, cast)) return;
  return {
    departure,
    leg,
    cast,
    landing,
    mark,
    path: boat.paths[index]!,
    units: catchSize(fishing.maxCastSec, mark, feedingBout(mark, cast)),
  };
}

type Trip = NonNullable<ReturnType<typeof fishingTrip>>;
const homes = ports.flatMap(({ town }, i) =>
  boats[town.id] ? [{ port: town.id, name: town.name, actorId: -fishingActorBase - i, boat: boats[town.id]! }] : [],
);
export function nearbyFishingTrips(pos: Vec2, now: number, plans?: { port: string; tick: number; legMs: number }[]) {
  const active = [];
  for (const { port, name, actorId, boat } of homes) {
    const issued = plans?.find((p) => p.port === port);
    if (plans && !issued) continue;
    const tick = issued?.tick ?? boat.phase + Math.ceil((now / tickMs - boat.phase) / boat.period) * boat.period;
    const trip = fishingTrip(port, tick, issued?.legMs);
    if (!trip || now < trip.departure || now >= trip.landing) continue;
    const path = trip.path.map(([x, z]) => ({ x: x!, z: z! }));
    const length = path.reduce((sum, p, i) => (i ? sum + distance(path[i - 1]!, p) : 0), 0);
    const plan = { trip, path, length, name, actorId };
    if (distance(fishingSample(plan, now), pos) < 6500) active.push(plan);
  }
  return active;
}
export function fishingSample(
  plan: { trip: Trip; path: Vec2[]; length: number; name: string; actorId: number },
  now: number,
): RemoteSample {
  const { trip, path, length, name, actorId } = plan;
  const back = now >= trip.cast + soak;
  const moving = now < trip.cast || back;
  let left = length * Math.max(0, Math.min(1, (back ? trip.landing - now : now - trip.departure) / trip.leg));
  let i = 1;
  while (i < path.length - 1 && left > distance(path[i - 1]!, path[i]!)) {
    left -= distance(path[i - 1]!, path[i]!);
    i++;
  }
  const a = path[i - 1]!,
    b = path[i]!,
    t = left / distance(a, b);
  return {
    actorId,
    kind: 'npc',
    hullId: 'lateen-coaster',
    name: 'NPC · ' + name + ' nets',
    away: false,
    x: a.x + (b.x - a.x) * t,
    z: a.z + (b.z - a.z) * t,
    h: Math.atan2(b.x - a.x, b.z - a.z) + (back ? Math.PI : 0),
    v: moving ? (1000 * length) / trip.leg : 0,
    moving,
    opacity: 1,
  };
}
