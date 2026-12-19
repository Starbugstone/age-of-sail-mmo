import { expect, test } from './support/lab';
import { boardShip, walkToService } from './support/port';
import atlas from '../../shared/data/world/mediterranean/atlas.json' with { type: 'json' };

test.skip(process.env.E2E_SERVE_BUILD === '1', 'Uses the dev-only approach clock');
test.use({ viewport: { width: 1220, height: 720 } });

for (const [name, quay, place, keeper] of [
  ['Venice', 'Riva degli Schiavoni', 'Glass arcade', 'Livia'],
  ['Genoa', 'Porto Antico', 'Vintners’ court', 'Battista'],
  ['Dubrovnik', 'Old Port', 'Salt exchange', 'Mara'],
  ['Haifa', 'Carmel Landing', 'Salt sellers’ shade', 'Yusuf'],
  ['Palermo', 'Granary Quay', 'Granary court', 'Rosalia'],
] as const) {
  test('walk from the quay to market and hear the local keeper in ' + name, async ({ page }) => {
    test.setTimeout(9 * 60_000);
    const town = atlas.towns.find((t) => t.name === name)!;
    const { x, z } = town.approach;
    const heading = (360 + (Math.atan2(town.landing.x - x, town.landing.z - z) * 180) / Math.PI) % 360;
    const utc = '2026-06-08T10:00:00Z';
    await page.routeWebSocket(/\?token=/, () => undefined);
    await page.clock.setFixedTime(new Date(utc));
    await page.goto('/?quality=low&shot=1&pos=' + x + ',' + z + '&heading=' + heading + '&utc=' + utc);
    await page.getByRole('button', { name: 'Dock at ' + name, exact: true }).click({ timeout: 90_000 });
    const walk = page.getByTestId('walkable-port');
    await expect(walk.locator('canvas[data-captain-ready="true"]')).toBeVisible({ timeout: 90_000 });
    await expect(walk).toContainText(quay);
    await page.screenshot({ path: 'lab-captures/districts/' + name + '-quay.png' });
    // In Venice the market stands across the canal from the berth.
    await walkToService(page, 'market');
    await expect(page.getByRole('region', { name: 'Local market' })).toBeVisible();
    const back = page.getByRole('button', { name: 'Back to town' });
    await back.click();
    await expect(walk).toContainText(place);
    await expect(walk.getByRole('status')).toContainText(keeper);
    await page.screenshot({ path: 'lab-captures/districts/' + name + '-market.png' });
    await page.getByTestId('port-tavern').click();
    const words = page.getByTestId('market-keeper');
    await expect(words).toContainText(keeper, { timeout: 90_000 });
    const greeting = await words.innerText();
    await back.click();
    await page.getByTestId('port-tavern').click();
    await expect(words).toContainText(keeper);
    await expect(words).not.toHaveText(greeting);
    await back.click();
    await boardShip(page);
  });
}
