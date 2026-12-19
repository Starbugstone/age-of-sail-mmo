import type { CaptureControl } from '../apps/ocean-lab/src/atlas/capture';
import type { SailingInspection } from '../apps/ocean-lab/src/atlas/sailing';
import { test, expect } from './support/lab';

// Real July encounters along the Venice–Ancona passage. Place the brig alongside
// the scheduled track, with the animal clear of the sails in the chase view.
for (const [id, pos, heading, utc, time] of [
  ['striped-dolphin', '-222901,820434', 0, '08:54:30', 14],
  ['blue-shark', '-198000,767092', 90, '12:34:00', 21],
  ['sperm-whale', '-217992,810499', 0, '09:33:00', 19],
] as const) {
  test('the helm sighting has a rendered animal · ' + id, async ({ page }) => {
    test.skip(process.env.E2E_SERVE_BUILD === '1', 'Uses the dev-only capture clock');
    test.setTimeout(150000);
    await page.routeWebSocket(/\?token=/, () => undefined);
    await page.setViewportSize({ width: 1100, height: 680 });
    await page.goto(
      '/?quality=medium&shot=1&zoom=0&orbit=0&sea=breeze&pos=' +
        pos +
        '&heading=' +
        heading +
        '&utc=2026-07-01T' +
        utc +
        'Z&t=' +
        time,
    );
    await page.waitForFunction(() => '__maestrale' in window);
    const result = await page.evaluate(async () => {
      const { __maestrale: game } = window as unknown as {
        __maestrale: { capture: CaptureControl; inspect(): SailingInspection };
      };
      await game.capture.settled(120000);
      const { wildlife, sightings } = game.inspect();
      return {
        active: wildlife.activeMeshes,
        errors: wildlife.assetErrors,
        finClearanceM: wildlife.finClearanceM,
        ids: sightings.map((s) => s.speciesId),
      };
    });
    expect(result.ids).toContain(id);
    expect(result.errors).toEqual([]);
    expect(result.active[id]?.close).toBeGreaterThan(0);
    if (id === 'blue-shark') expect(result.finClearanceM).toBeGreaterThan(0.18);
    await page.screenshot({ path: 'lab-captures/med-wildlife/' + id + '.png' });
  });
}
