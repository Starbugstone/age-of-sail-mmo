import { expect, it } from 'vitest';
import { groundPatches } from '@aos/wildlife-view';
import { FISHING_RADIUS_M, fishingGrounds, nearbyFishGrounds } from './fishing';

it('maps nearby daily Mediterranean fishing banks into local 100 m pelagic tuna grounds', () => {
  const day0 = 20800 * 86400000;
  const veniceBank = fishingGrounds(day0).find((b) => b.port === 'gn-3164603')!;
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
  expect(local.length).toBeLessThan(15);

  for (const patch of groundPatches(venice!)) {
    const dist = Math.hypot(patch.x - venice!.centre.x, patch.z - venice!.centre.z);
    expect(dist + patch.reach).toBeLessThan(FISHING_RADIUS_M);
  }
});

it('rotates fishing ground ids and positions at UTC midnight', () => {
  const day0 = 20800 * 86400000;
  const day1 = 20801 * 86400000;
  const origin = fishingGrounds(day0).find((b) => b.port === 'gn-3164603')!;
  const a = nearbyFishGrounds(origin, day0).find((g) => g.id.startsWith('gn-3164603:'))!;
  const b = nearbyFishGrounds(origin, day1).find((g) => g.id.startsWith('gn-3164603:'))!;
  expect(a.id).toBe('gn-3164603:20800');
  expect(b.id).toBe('gn-3164603:20801');
  expect(b.centre).not.toEqual(a.centre);
});
