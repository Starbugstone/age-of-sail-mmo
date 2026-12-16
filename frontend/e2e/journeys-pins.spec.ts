import { expect, test } from './support/lab';

// Chart pins (docs/chart-pins.md): a solo voyage keeps them in the browser beside its purse.
test('pin a town, open water and a good from the market, and find them again after a reload', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-03-21T09:05:00Z') });
  await page.setViewportSize({ width: 1120, height: 720 });
  await page.goto('/?quality=low');
  await expect(page.getByRole('button', { name: 'Dock at Venice' })).toBeVisible({ timeout: 90000 });
  await page.keyboard.press('m');
  const atlas = page.getByRole('region', { name: 'Mediterranean atlas' });
  const details = atlas.locator('.details');
  const pins = atlas.getByTestId('chart-pins');
  const editor = atlas.getByTestId('pin-editor');
  const lists = atlas.getByRole('group', { name: 'Directory' });
  await expect(lists.getByRole('button', { name: 'Pins (0)' })).toBeVisible();

  // A town: pinned from its details, then given a mark, a note and a good's icon.
  await atlas.getByRole('navigation', { name: 'Town directory' }).locator('button[data-metres]').first().click();
  await expect(details.locator('strong')).toHaveText('Venice · IT');
  await details.getByRole('button', { name: 'Pin town' }).click();
  await expect(pins.getByRole('button', { name: 'Pin at Venice', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await editor.getByRole('button', { name: 'Alert' }).click();
  await expect(pins.getByRole('button', { name: 'Alert at Venice', exact: true })).toBeVisible();
  await editor.getByLabel('Note').fill('  Glass is  cheap here ');
  await editor.getByLabel('Note').press('Enter');
  await expect(pins.getByRole('button', { name: 'Alert at Venice · Glass is cheap here' })).toBeVisible();
  await expect(editor.getByLabel('Note')).toHaveValue('Glass is cheap here');
  await editor.getByText('Goods').click();
  await editor.getByRole('button', { name: 'Cork' }).click();
  const venicePin = pins.getByRole('button', { name: 'Cork at Venice · Glass is cheap here' });
  await expect(venicePin).toBeVisible();
  await expect(details.getByRole('group', { name: 'Pins here' }).getByRole('button')).toHaveCount(1);
  await page.screenshot({ path: 'lab-captures/pins/town-pin.png' });

  // Open water: Place pin takes the next tap instead of plotting a waypoint, once.
  const canvas = atlas.locator('canvas');
  const box = (await canvas.boundingBox())!;
  const place = atlas.getByRole('button', { name: 'Place pin' });
  await place.click();
  await expect(atlas.getByRole('status').filter({ hasText: 'Tap the chart to place a pin' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(place).toHaveAttribute('aria-pressed', 'false');
  await expect(atlas, 'Escape ends placing and leaves the chart open').toBeVisible();
  await atlas.getByRole('button', { name: 'Find ship' }).click();
  await place.click();
  await canvas.click({ position: { x: box.width / 2 + 90, y: box.height / 2 + 60 } });
  await expect(place).toHaveAttribute('aria-pressed', 'false');
  await expect(details.locator('strong')).toHaveText('Pin · Pin');
  await expect(details.getByRole('button', { name: 'Sail to pin' })).toBeVisible();
  const target = await page.evaluate(() => {
    const w = window as unknown as { __maestrale?: { inspect(): { target: unknown } } };
    return w.__maestrale?.inspect().target ?? null;
  });
  expect(target, 'placing a pin plots no waypoint').toBeNull();
  await editor.getByRole('button', { name: 'Hazard' }).click();
  await editor.getByLabel('Note').fill('Shoals');
  await editor.getByLabel('Note').press('Tab');
  const waterPin = pins.getByRole('button', { name: 'Hazard · Shoals' });
  await expect(waterPin).toHaveAttribute('aria-pressed', 'true');
  // The pin's foot stays on the tapped water.
  const foot = (await waterPin.boundingBox())!;
  expect(Math.abs(foot.x + foot.width / 2 - (box.x + box.width / 2 + 90))).toBeLessThan(2);
  expect(Math.abs(foot.y + foot.height - (box.y + box.height / 2 + 60))).toBeLessThan(2);
  await page.screenshot({ path: 'lab-captures/pins/water-pin.png' });

  // The wheel still zooms the chart with the pointer over a pin.
  const scale = atlas.locator('.scale');
  const width = await scale.getAttribute('style');
  await waterPin.hover();
  await page.mouse.wheel(0, 300);
  await expect(scale).not.toHaveAttribute('style', width!);

  // The keyboard pins the chart centre; removing a pin offers to put it back.
  await canvas.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(details.locator('strong')).toHaveText('Chart centre');
  await page.keyboard.press('p');
  await expect(lists.getByRole('button', { name: 'Pins (3)' })).toBeVisible();
  await editor.getByRole('button', { name: 'Remove pin' }).click();
  await expect(lists.getByRole('button', { name: 'Pins (2)' })).toBeVisible();
  await details.getByRole('button', { name: 'Undo' }).click();
  await expect(lists.getByRole('button', { name: 'Pins (3)' })).toBeVisible();
  await editor.getByRole('button', { name: 'Remove pin' }).click();

  // The market's product finder pins a good on a listed town with one press.
  await lists.getByRole('button', { name: 'Towns' }).click();
  await atlas.getByRole('navigation', { name: 'Town directory' }).locator('button[data-metres]').first().click();
  await atlas.getByRole('button', { name: 'Market', exact: true }).click();
  const market = atlas.getByRole('region', { name: 'Local market' });
  await market.getByRole('tab', { name: 'All goods' }).click();
  const finder = market.getByRole('region', { name: 'Find a product' });
  await finder.getByRole('searchbox', { name: 'Search products' }).fill('glass');
  await finder.getByRole('searchbox', { name: 'Search products' }).press('Enter');
  const rows = finder.getByRole('listitem');
  await expect(rows.first()).toContainText('Campalto');
  const pinGlass = rows.first().getByRole('button', { name: 'Pin Venetian glass at Campalto' });
  await expect(pinGlass).toHaveAttribute('aria-pressed', 'false');
  await pinGlass.click();
  const pinned = rows.first().getByRole('button', { name: 'Unpin Venetian glass at Campalto' });
  await expect(pinned).toHaveAttribute('aria-pressed', 'true');
  await expect(pinned).toHaveText('Pinned');
  await expect(market.locator('.receipt [role="status"]')).toHaveText('Pinned Venetian glass at Campalto.');
  await pinned.click();
  await expect(market.locator('.receipt [role="status"]')).toHaveText('Unpinned Venetian glass at Campalto.');
  await pinGlass.click();
  await rows
    .nth(1)
    .getByRole('button', { name: /^Pin Venetian glass at / })
    .click();
  await page.screenshot({ path: 'lab-captures/pins/finder.png' });
  await finder.getByRole('button', { name: 'Show Campalto on chart' }).click();
  await expect(details.locator('strong')).toHaveText('Campalto · IT');
  await expect(pins.getByRole('button', { name: 'Venetian glass at Campalto', exact: true })).toBeVisible();
  await expect(details.getByRole('group', { name: 'Pins here' }).getByRole('button')).toHaveText(['Venetian glass']);

  // The Pins list: nearest first, each a way back to its place.
  await lists.getByRole('button', { name: 'Pins (4)' }).click();
  const list = atlas.getByRole('navigation', { name: 'Pins' }).getByRole('button');
  await expect(list).toHaveCount(4);
  await expect(atlas.locator('.directory')).toContainText('4 of 100 pins');
  await list.filter({ hasText: 'Hazard' }).click();
  await expect(details.locator('strong')).toHaveText('Pin · Hazard');
  await page.screenshot({ path: 'lab-captures/pins/list.png' });
  await atlas.getByLabel('Show pins on the chart').uncheck();
  await expect(pins).toHaveCount(0);
  await atlas.getByLabel('Show pins on the chart').check();

  // Far out, pins too near to tell apart share one numbered mark that zooms in.
  await atlas.getByRole('button', { name: 'Fit', exact: true }).click();
  const cluster = pins.getByRole('button', { name: 'Zoom to 4 pins' });
  await expect(cluster, 'the cluster holding the selected pin is ringed').toHaveClass(/selected/);
  await page.screenshot({ path: 'lab-captures/pins/whole-sea.png' });
  await cluster.click();
  await expect(cluster).toHaveCount(0);
  await page.screenshot({ path: 'lab-captures/pins/regional.png' });

  // A reload keeps the chart.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Dock at Venice' })).toBeVisible({ timeout: 90000 });
  await page.keyboard.press('m');
  await expect(lists.getByRole('button', { name: 'Pins (4)' })).toBeVisible();
  await expect(venicePin).toBeVisible();

  // A phone: the pin controls stay within the chart and the page.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(place).toBeInViewport({ ratio: 1 });
  await venicePin.click();
  await expect(editor).toBeVisible();
  await page.screenshot({ path: 'lab-captures/pins/phone.png' });
  expect(await atlas.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await atlas.getByRole('button', { name: 'Market', exact: true }).click();
  await market.getByRole('tab', { name: 'All goods' }).click();
  await finder.getByRole('button', { name: 'Venetian glass' }).click();
  await expect(pinned).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: 'lab-captures/pins/finder-phone.png' });
  expect(await market.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
});
