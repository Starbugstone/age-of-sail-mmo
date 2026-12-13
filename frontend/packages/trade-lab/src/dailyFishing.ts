import { bedAt, scheduleHash, type Vec2, type WorldQuery } from '@aos/contracts';
import areas from '@shared/data/economy/fishing-areas.json';
import anchor from '@shared/data/sailing/anchor.json';
import region from '@shared/data/world/lab-region/manifest.json';
import type { FishingGround, TradeLabData } from './data';
import { loadLabTradeData } from './labData';
import { patrol } from './patrol';
import { isRegionalDay, type RegionalDay } from './regionalDay';

const templates = loadLabTradeData();
const spacing = region.chunkSize / region.cellsPerChunk;

/** Older offline voyages use the original fixed mark. A saved cast from another
 * day must lie in one of the surveyed envelopes for this particular ground. */
export function possibleCastCentre(ground: FishingGround, value: unknown): value is Vec2 {
  if (!value || typeof value !== 'object' || !('x' in value) || !('z' in value)) return false;
  const { x, z } = value;
  if (typeof x !== 'number' || typeof z !== 'number' || !Number.isInteger(x) || !Number.isInteger(z)) return false;
  if (x === ground.centre.x && z === ground.centre.z) return true;
  const area = areas.areas.find((a) => a.groundId === ground.id);
  return (
    !!area &&
    area.banks.some((bank) => bank.some((p) => Math.abs(x - p.x) <= area.offsetM && Math.abs(z - p.z) <= area.offsetM))
  );
}

function clearWater(world: WorldQuery, ground: FishingGround, centre: Vec2, minDepthM: number): boolean {
  const { x, z } = centre;
  const { minX, maxX, minZ, maxZ } = world.bounds;
  // Include a laden hull pointing outwards with its centre right on the circle.
  const radius = ground.radiusM + areas.hullClearanceM;
  if (x - radius < minX || x + radius > maxX || z - radius < minZ || z + radius > maxZ) return false;
  const overlaps = (p: Vec2, r: number) => Math.hypot(p.x - x, p.z - z) <= radius + r;
  if (overlaps(patrol.centre, patrol.radiusM) || templates.settlements.some((s) => overlaps(s.harbour, s.dockRadiusM)))
    return false;
  if ((world.distanceToLanding?.(x, z) ?? Infinity) <= radius) return false;
  if (!(bedAt(world, x, z) <= -minDepthM) || (ground.kind === 'reef' && -world.elevationAt(x, z) > anchor.maxDepthM))
    return false;

  // All terrain triangles touching the disc have their vertices within one extra cell diagonal.
  // A triangle's shallowest point is at a vertex. The lab runs this once per ground per day.
  const extent = radius + Math.SQRT2 * spacing;
  const west = region.bounds.minX + Math.ceil((x - extent - region.bounds.minX) / spacing) * spacing;
  const south = region.bounds.minZ + Math.ceil((z - extent - region.bounds.minZ) / spacing) * spacing;
  for (let pz = south; pz <= z + extent; pz += spacing) {
    for (let px = west; px <= x + extent; px += spacing) {
      if ((px - x) ** 2 + (pz - z) ** 2 > extent ** 2) continue;
      if (!(bedAt(world, px, pz) <= -minDepthM)) return false;
    }
  }
  return true;
}

/** Alternate disjoint banks so even two unrelated server seeds cannot repeat yesterday's spot. */
export function dailyFishingGrounds(world: WorldQuery, day: RegionalDay): readonly FishingGround[] {
  if (!isRegionalDay(day)) throw new RangeError('Invalid fishing day or seed');
  return areas.areas.map(({ groundId, banks, offsetM, minDepthM }) => {
    const ground = templates.ground(groundId);
    if (!ground) throw new RangeError(`Unknown fishing ground ${groundId}`);
    const bank = banks[day.utcDay % 2]!;
    const key = `${areas.regionId}/fishing/${areas.version}/${day.utcDay}/${day.seed}/${groundId}`;
    const origin = bank[scheduleHash(key + '/bank') % bank.length]!;
    const offset = (axis: string) => (scheduleHash(key + '/' + axis) % (2 * offsetM + 1)) - offsetM;
    const centre = { x: origin.x + offset('x'), z: origin.z + offset('z') };
    // Every offset is certified against the region tiles. Never reroll a server draw locally.
    if (!clearWater(world, ground, centre, minDepthM)) throw new RangeError(`Unsafe fishing ground ${groundId}`);
    return { ...ground, centre };
  });
}

/** Replace the chart list and the lookup used by casts together, leaving replay data intact. */
export function withFishingGrounds(data: TradeLabData, grounds: readonly FishingGround[]): TradeLabData {
  return { ...data, grounds, ground: (id) => grounds.find((g) => g.id === id) };
}
