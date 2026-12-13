import { expect, lab, labState, openLab, test } from './support/lab';
import { boardShip } from './support/port';

test('Velastra moors the preview hull without changing the captain’s fleet', async ({ page }) => {
  const hull = 'lateen-coaster';
  const options = { quality: 'low', paused: 1 };
  await openLab(page, { ...options, hull, load: 0.25 });
  await lab(page, 'setPose', { x: 125, z: 43, headingDeg: 90 });
  await lab(page, 'dock');
  expect((await lab(page, 'trade', { side: 'buy', commodityId: 'olive-oil', quantity: 100 })).ok).toBe(true);
  expect(await lab(page, 'hold')).toMatchObject({ capacityKg: 120_000, usedKg: 6000 });
  expect((await labState(page)).loadFraction).toBe(0.25);
  await lab(page, 'setLoad', null);
  expect((await labState(page)).loadFraction).toBeCloseTo(6000 / 17_000, 9);

  // The sailing scene has already loaded the player and traffic models.
  const [ship] = await Promise.all([
    page.waitForResponse(/\/assets\/ships\/[^/]+\.glb(?:\?|$)/),
    page.getByRole('button', { name: 'Go ashore' }).click(),
  ]);
  expect(ship.ok()).toBe(true);
  expect(new URL(ship.url()).pathname).toBe(new URL(`assets/ships/${hull}.glb`, page.url()).pathname);
  expect((await labState(page)).trade?.captain).toMatchObject({ hull: 'hero-merchant', owned: ['hero-merchant'] });

  await page.getByRole('button', { name: 'Customise' }).click();
  await page.getByRole('button', { name: 'Coat · Juniper' }).click();
  await page.getByRole('button', { name: 'Save appearance' }).click();
  await boardShip(page);
  await lab(page, 'setRoute', [{ x: 2028, z: -1395 }]);
  expect((await lab(page, 'undock')).ok).toBe(true);
  const saved = await page.evaluate(
    () => (JSON.parse(localStorage.getItem('aos.tradeLab.v1')!) as { voyage: unknown }).voyage,
  );
  expect(saved).toMatchObject({ look: { coat: 'Juniper' } });
  for (const key of ['hull', 'motion', 'route', 'waypoint']) expect(saved).not.toHaveProperty(key);

  for (const visualHullId of [hull, 'hero-merchant']) {
    await openLab(page, visualHullId === hull ? { ...options, hull } : options);
    expect(await labState(page)).toMatchObject({
      look: { coat: 'Juniper' },
      ship: { visualHullId, route: null, waypoint: null },
      saveNotice: '',
    });
  }
  await lab(page, 'resetSave');
  expect((await labState(page)).look.coat).toBe('Admiralty');
});
