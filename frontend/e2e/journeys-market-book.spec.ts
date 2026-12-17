import { test, expect } from '@playwright/test';

test('journeys-market-book records two ports on a passage from Antalya to Konyaaltı', async ({ page }) => {
  test.setTimeout(1200000);
  await page.setViewportSize({ width: 1024, height: 640 });
  const tag = 'book' + process.env.FLEET_RUN;
  const login = await page.request.post('/api/v1/auth/login', {
    data: { email: 'gsea-' + tag + '@example.com', password: 'harbour-' + tag + '-pass' },
  });
  expect(login.ok()).toBe(true);
  async function toggle(value: 'on' | 'off') {
    await page.goto('/admin/settings');
    await page.locator('input[name=market_fog][value=' + value + ']').check();
    await page.getByRole('button', { name: 'Save market fog' }).click();
    await expect(page.locator('input[name=market_fog][value=' + value + ']')).toBeChecked();
  }
  await page.goto('/admin/settings');
  const restore = await page.locator('input[name=market_fog][value=off]').isChecked();
  try {
    await toggle('on');
    await page.goto('/account/captains');
    await page.getByLabel("Captain's name").fill(tag);
    await page.getByLabel('Home port').selectOption({ label: 'Antalya' });
    await page.getByRole('button', { name: 'Commission captain' }).click();
    const href = await page.getByRole('link', { name: 'Sail as ' + tag }).getAttribute('href');
    await page.goto(href + '&quality=low');
    async function dock(port: string) {
      await page.getByRole('button', { name: 'Dock at ' + port }).click({ timeout: 180000 });
      await page.getByTestId('port-board').click({ timeout: 90000 });
      await expect(page.getByRole('button', { name: 'Undock' })).toBeVisible({ timeout: 90000 });
      await page.keyboard.press('m');
      await expect(page.getByLabel('Market book · age at chart opening')).toBeVisible({ timeout: 30000 });
    }
    async function entry(port: string, label: RegExp) {
      await page.getByRole('searchbox', { name: 'Find a town' }).fill(port);
      const town = page
        .getByRole('navigation', { name: 'Town directory' })
        .getByRole('button')
        .filter({ hasText: port })
        .first();
      await expect(town.getByTestId('market-age')).toHaveText(label);
    }
    await dock('Antalya');
    await entry('Antalya', /fresh .*docked/);
    await entry('Konyaaltı', /Unknown/);
    // Stay at the helm. Patrols can refuse unattended passage from Antalya.
    await page.goto('/account/captains');
    type Pose = { x: number; z: number; v: number };
    const join = await page.request.post('/api/v1/movement/join', {
      data: { sceneId: 'sea:mediterranean', hullId: 'hero-merchant' },
    });
    const { epoch, plan } = (await join.json()) as { epoch: number; plan: { start: Pose } };
    let pose = plan.start;
    const stopAt = { x: 1371861, z: -127173 };
    // Pass south of the regular merchant lane to avoid queuing behind freighters.
    const offshore = { x: 1374600, z: -126100 };
    let seq = 0;
    await expect
      .poll(
        async () => {
          const target = pose.x > offshore.x + 120 ? offshore : stopAt;
          const dx = target.x - pose.x,
            dz = target.z - pose.z;
          const headingDeg = (360 + (Math.atan2(dx, dz) * 180) / Math.PI) % 360;
          const distance = Math.hypot(stopAt.x - pose.x, stopAt.z - pose.z);
          const moving = ++seq > 7 && distance > 110;
          const response = await page.request.post('/api/v1/movement/intent', {
            data: {
              epoch,
              seq,
              headingDeg,
              sails: moving && distance > 480 ? 'full' : 'furled',
              rowing: moving,
              stopAt,
            },
          });
          expect(response.ok()).toBe(true);
          pose = ((await response.json()) as { plan: { start: Pose } }).plan.start;
          return !moving && pose.v < 0.45 && Math.hypot(stopAt.x - pose.x, stopAt.z - pose.z) < 115;
        },
        { intervals: [5000], timeout: 800000 },
      )
      .toBe(true);
    await page.goto(href + '&quality=low');
    await dock('Konyaaltı');
    await entry('Konyaaltı', /fresh .*docked/);
    await entry('Antalya', /fresh .*docked/);
  } finally {
    if (restore) await toggle('off');
  }
});
