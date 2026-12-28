import { expect, test } from './support/lab';

test.skip(process.env.E2E_SERVE_BUILD === '1', 'Injects a failure into a deferred development module');
test.use({ viewport: { width: 920, height: 560 } });

for (const module of ['celestial', 'starCatalogue']) {
  test(`a failed ${module} download leaves the helm and harbour usable`, async ({ page }) => {
    await page.route(new RegExp(`/packages/ocean/src/${module}\\.ts(?:\\?.*)?$`), (route) =>
      route.fulfill({ contentType: 'text/javascript', body: 'throw new Error("Deliberate sky chunk failure");' }),
    );
    await page.goto('/?quality=low');
    await expect(page.getByRole('region', { name: 'Helm', exact: true })).toContainText(
      'The night sky could not load. You can keep sailing; reload to retry.',
      { timeout: 90000 },
    );
    await expect(page.getByRole('button', { name: 'Sailing menu' })).toBeVisible();
    await page.keyboard.press('w');
    await expect(page.getByTestId('sail-setting')).toHaveText('reefed');
    await page.keyboard.press('s');
    await expect(page.getByTestId('sail-setting')).toHaveText('furled');
    await page.getByRole('button', { name: 'Dock at Venice' }).click();
    await expect(page.getByLabel('Venice on foot')).toBeVisible({ timeout: 90000 });
    await expect(
      page.getByText('The night sky could not load. You can keep visiting; reload to retry.', { exact: false }),
    ).toBeVisible({ timeout: 90000 });
    await expect(page.getByText('Couldn’t load the harbour.', { exact: false })).toHaveCount(0);
    const port = page.getByTestId('walkable-port');
    await port.getByRole('button', { name: 'Dismiss', exact: true }).click();
    await expect(port).not.toContainText('The night sky could not load.');
    await expect(page.getByRole('button', { name: 'Board ship', exact: true })).toBeVisible();
  });
}
