import type { CaptureControl } from '../apps/ocean-lab/src/atlas/capture';
import type { SailingInspection } from '../apps/ocean-lab/src/atlas/sailing';
import { test, expect } from './support/lab';

test('a trailing net sails past the feeding tuna on the Venice–Istria run', async ({ page }) => {
  test.skip(process.env.E2E_SERVE_BUILD === '1', 'Uses the dev-only capture clock');
  test.setTimeout(240000);
  await page.routeWebSocket(/\?token=/, () => undefined);
  await page.setViewportSize({ width: 960, height: 600 });
  await page.goto(
    '/?quality=medium&shot=1&pos=-186847,802618&heading=115&sea=breeze&speedKn=7&sails=full&windFrom=225&windKn=16&utc=2026-06-15T11:01:00Z',
  );
  await page.waitForFunction(() => '__maestrale' in window);
  const sample = (seconds: number) =>
    page.evaluate(async (seconds) => {
      const { __maestrale: game } = window as unknown as {
        __maestrale: { capture: CaptureControl; inspect(): SailingInspection };
      };
      if (seconds) await game.capture.step(seconds);
      await game.capture.settled(120000);
      const { pos, wildlife, net, activeGround } = game.inspect();
      return { pos, boils: wildlife.boils, net, activeGround };
    }, seconds);
  await sample(0);
  await page.getByTestId('fish-action').click();
  const before = await sample(5);
  await page.screenshot({ path: 'lab-captures/atlas/towed-before.png' });
  const after = await sample(12);
  await page.screenshot({ path: 'lab-captures/atlas/towed-after.png' });
  for (const frame of [before, after]) {
    expect(frame.activeGround).toMatchObject({ id: 'lane-venice-istria', bout: true });
    expect(frame.net).toMatchObject({ towed: true, spread: 1, fishCount: 0 });
    expect(frame.boils).toHaveLength(1);
  }
  const travel = (a: SailingInspection['pos'], b: SailingInspection['pos']) => Math.hypot(a.x - b.x, a.z - b.z);
  const sailed = travel(before.pos, after.pos);
  expect(sailed).toBeGreaterThan(50);
  expect(travel(before.net.floats[0]!, after.net.floats[0]!)).toBeCloseTo(sailed, 0);
  // Over this short leg there is no origin shift. Feeding patches drift less than
  // 0.32 m/s, even as the brig accelerates and the line streams behind it.
  expect(travel(before.boils[0]!, after.boils[0]!)).toBeLessThan(4);
});
