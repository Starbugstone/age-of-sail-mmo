// Readiness doctor (`make lab-wait`): the 3D scene is ready, nothing logs an error, and the lab this
// runner reached was started from the same checkout (LAB_CHECKOUT), so parallel worktrees cannot
// test each other's code by accident.
import { expect, lab, labState, openLab, test } from './support/lab';

test('lab is ready and serves this checkout', async ({ page, baseURL }) => {
  const started = Date.now();
  await openLab(page);
  const readyAfterSec = (Date.now() - started) / 1000;

  const profile = await lab(page, 'profile');
  const s = await labState(page);
  const region = await lab(page, 'region');
  const summary = {
    url: baseURL,
    readyAfterSec: Math.round(readyAfterSec * 10) / 10,
    servedCheckout: profile.build.checkout || '(not recorded)',
    servedStartedAtSha: profile.build.startedAtSha || '(not recorded)',
    gpu: profile.gpu.renderer,
    quality: s.quality,
    ship: { x: Math.round(s.ship.pos.x), z: Math.round(s.ship.pos.z) },
    chartPlaces: region.places.map((p) => p.id),
    paramWarnings: s.paramWarnings,
  };
  console.log(`[lab-health] ${JSON.stringify(summary)}`);
  test.info().annotations.push({ type: 'lab-health', description: JSON.stringify(summary) });

  expect(s.error).toBeNull();
  await expect(page.locator('canvas#renderCanvas')).toBeVisible();
  const expected = process.env.LAB_CHECKOUT;
  if (expected && profile.build.checkout) {
    expect(profile.build.checkout, 'the lab this runner reached was started from another checkout').toBe(expected);
  }
});
