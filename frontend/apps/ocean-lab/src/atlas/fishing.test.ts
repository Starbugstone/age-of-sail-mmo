import { expect, it } from 'vitest';
import { groundPatches } from '@aos/wildlife-view';
import {
  FISHING_RADIUS_M,
  catchSize,
  distanceToGround,
  feedingBout,
  fishingGrounds,
  fnv1a32,
  groundAt,
  isLampOpen,
  nearbyFishGrounds,
  offshoreGrounds,
  onShallowBank,
  seaBasinAt,
  tavernSeaTip,
} from './fishing';

it('maps nearby daily Mediterranean fishing banks into local pelagic tuna and school grounds', () => {
  const day0 = 20800 * 86400000;
  const veniceBank = fishingGrounds(day0).find((b) => !b.offshore && b.port === 'gn-3164603')!;
  const origin = { x: veniceBank.x - 120, z: veniceBank.z + 85 };

  const local = nearbyFishGrounds(origin, day0);
  const venice = local.find((g) => g.id === 'gn-3164603:20800');
  expect(venice).toEqual({
    id: 'gn-3164603:20800',
    speciesId: 'bluefin-tuna',
    form: 'pelagic',
    centre: { x: 120, z: -85 },
    radiusM: FISHING_RADIUS_M,
  });
  expect(local.length).toBeGreaterThan(0);

  for (const patch of groundPatches(venice!)) {
    const dist = Math.hypot(patch.x - venice!.centre.x, patch.z - venice!.centre.z);
    expect(dist + patch.reach).toBeLessThan(FISHING_RADIUS_M);
  }
});

it('rotates coastal and offshore fishing ground ids and positions at UTC midnight', () => {
  const day0 = 20800 * 86400000;
  const day1 = 20801 * 86400000;
  const origin = fishingGrounds(day0).find((b) => !b.offshore && b.port === 'gn-3164603')!;
  const a = nearbyFishGrounds(origin, day0).find((g) => g.id.startsWith('gn-3164603:'))!;
  const b = nearbyFishGrounds(origin, day1).find((g) => g.id.startsWith('gn-3164603:'))!;
  expect(a.id).toBe('gn-3164603:20800');
  expect(b.id).toBe('gn-3164603:20801');
  expect(b.centre).not.toEqual(a.centre);

  const shoal0 = offshoreGrounds(day0).find((g) => g.kind === 'shoal')!;
  const shoal1 = offshoreGrounds(day1).find((g) => g.id === shoal0.id)!;
  expect({ x: shoal1.x, z: shoal1.z }).not.toEqual({ x: shoal0.x, z: shoal0.z });
});

it('provides large offshore shoals, anchorable shallow banks, trolling lanes and night lamps', () => {
  const noonUtc = Date.UTC(2026, 6, 15, 11, 0, 0);
  const nightUtc = Date.UTC(2026, 6, 15, 22, 0, 0);
  const offshore = offshoreGrounds(noonUtc);
  const shoals = offshore.filter((g) => g.kind === 'shoal');
  const banks = offshore.filter((g) => g.kind === 'bank');
  const lanes = offshore.filter((g) => g.kind === 'trolling-lane');
  const lamps = offshore.filter((g) => g.kind === 'lamp');

  expect(shoals.length).toBeGreaterThanOrEqual(20);
  expect(banks.length).toBeGreaterThanOrEqual(15);
  expect(lanes.length).toBeGreaterThanOrEqual(12);
  expect(lamps.length).toBeGreaterThanOrEqual(10);

  for (const s of shoals) {
    expect(s.radiusM).toBeGreaterThanOrEqual(1000);
    expect(s.method).toBe('hove-to');
  }
  for (const b of banks) {
    expect(b.radiusM).toBeGreaterThanOrEqual(500);
    expect(b.depthM).toBeLessThanOrEqual(40);
    expect(onShallowBank(b, noonUtc)).toBe(true);
  }
  const lane = lanes[0]!;
  expect(lane.from).toBeDefined();
  expect(lane.to).toBeDefined();
  const mid = { x: (lane.from!.x + lane.to!.x) / 2, z: (lane.from!.z + lane.to!.z) / 2 };
  expect(distanceToGround(lane, mid)).toBeLessThan(1);
  expect(groundAt(mid, noonUtc)?.id).toBe(lane.id);

  // Night lamp ground rests at midday and opens at night
  const lamp = lamps[0]!;
  expect(isLampOpen(lamp, noonUtc)).toBe(false);
  expect(isLampOpen(lamp, nightUtc)).toBe(true);

  // Catch math scales by ground and ×1.5 feeding bout
  const shoal = shoals[0]!;
  expect(catchSize(60, shoal, false)).toBe(3);
  expect(catchSize(120, shoal, false)).toBe(6);
  expect(catchSize(120, shoal, true)).toBe(9);
  expect(fnv1a32('aos/med-bout/v1/shoal-adriatic-mid/1996848')).toBe(0xd61f03b3);
  expect(typeof feedingBout(shoal, noonUtc)).toBe('boolean');
  expect(feedingBout(shoal, nightUtc)).toBe(false);

  // Sea basin names and tavern rumours work across the Mediterranean
  expect(seaBasinAt(shoals[0]!)).toBe('Adriatic Sea');
  expect(tavernSeaTip({ x: -232997, z: 827240 }, noonUtc)).toContain('nm');
});
