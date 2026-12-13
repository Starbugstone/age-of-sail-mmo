import { devices, type Page } from '@playwright/test';
import { expect, lab, labState, openLab, test, type LabHook } from './support/lab';

test.use({
  userAgent: devices['Pixel 7'].userAgent,
  viewport: { width: 379, height: 745 },
  hasTouch: true,
  isMobile: true,
});

const systemBar = 52;

async function checkHelm(page: Page, left: number, right: number) {
  const helm = page.getByRole('region', { name: 'Helm and sails' }).getByRole('button');
  await expect(helm).toHaveCount(7);
  const blocked = await helm.evaluateAll(
    (buttons, bounds) =>
      buttons
        .filter((button) => {
          const r = button.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return (
            button.matches(':disabled') ||
            !button.contains(hit) ||
            r.left < bounds.left ||
            r.right > innerWidth - bounds.right ||
            r.bottom > innerHeight - bounds.systemBar - 4
          );
        })
        .map((button) => button.getAttribute('aria-label')),
    { left, right, systemBar },
  );
  expect(blocked, 'helm targets obscured or inside the system controls').toEqual([]);
  return helm;
}

async function checkSailingView(page: Page, left = 0, right = 0) {
  const helm = await checkHelm(page, left, right);

  // Sample a 10×10 grid above the system bar, plus the default camera's horizon.
  const view = await page.locator('#renderCanvas').evaluate((sea, bar) => {
    const clear = (x: number, y: number) => document.elementFromPoint(x, y) === sea;
    let hits = 0;
    for (let row = 0.5; row < 10; row++) {
      for (let col = 0.5; col < 10; col++) {
        if (clear((col * innerWidth) / 10, (row * (innerHeight - bar)) / 10)) hits++;
      }
    }
    return { hits, horizon: [0.3, 0.5, 0.7].every((x) => clear(x * innerWidth, 0.28 * innerHeight)) };
  }, systemBar);
  expect(view.horizon, 'clear view across the horizon').toBe(true);
  expect(view.hits, 'percentage of the usable screen accepting sea gestures').toBeGreaterThan(50);
  await expect(page.getByRole('region', { name: 'Navigation' })).toBeVisible();
  await expect(page.getByTestId('minimap').locator('canvas')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Mark pirate patrol/ })).toBeHidden();
  return helm;
}

test('Android keeps the helm above system controls and the sea open for touch after rotation', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'low', wildlife: 'off', sails: 'reefed' });
  // Some Android browsers report zero safe-area inset even with a navigation bar over the page.
  await page.addStyleTag({
    content: `body::after { content: ''; position: fixed; inset: auto 0 0; height: ${systemBar}px; z-index: 9999; }`,
  });
  const helm = await checkSailingView(page);
  const { zoom } = await lab(page, 'camera');
  expect(zoom).toBeGreaterThan(0.22);
  await page.getByRole('button', { name: 'Raise sails' }).tap();
  expect((await labState(page)).ship.sails).toBe('full');
  await page.getByRole('button', { name: 'Lower sails' }).tap();
  expect((await labState(page)).ship.sails).toBe('reefed');

  await page.getByRole('button', { name: /^Chart/ }).tap();
  const chart = page.getByRole('dialog', { name: 'Nautical chart' });
  await chart.getByRole('button', { name: /^Close/ }).tap();
  await expect(chart).toBeHidden();

  // A larger browser-reported inset takes precedence until the system bar retracts.
  const helmGap = () =>
    helm.evaluateAll((buttons) => innerHeight - Math.max(...buttons.map((b) => b.getBoundingClientRect().bottom)));
  const originalGap = await helmGap();
  const insets = { top: 30, left: 0, right: 0, bottom: 86 };
  expect(originalGap).toBeLessThan(insets.bottom);
  const client = await page.context().newCDPSession(page);
  await client.send('Emulation.setSafeAreaInsetsOverride', { insets });
  await expect.poll(helmGap).toBeGreaterThanOrEqual(insets.bottom);
  await checkHelm(page, 0, 0);
  expect((await lab(page, 'camera')).zoom).toBe(zoom);
  await client.send('Emulation.setSafeAreaInsetsOverride', { insets: {} });
  await expect.poll(helmGap).toBe(originalGap);
  expect((await lab(page, 'camera')).zoom).toBe(zoom);
  await client.detach();

  // The Android bar can still overlay the page after the HUD switches to its wide layout.
  await page.setViewportSize({ width: 1180, height: 720 });
  await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeHidden();
  await checkHelm(page, 0, 0);
  await page.setViewportSize({ width: 379, height: 745 });
  const details = page.getByRole('button', { name: 'Sailing details' });
  await details.tap();
  await expect(details).toHaveAttribute('aria-expanded', 'true');
  await page.setViewportSize({ width: 780, height: 360 });
  await page.addStyleTag({ content: ':root { --safe-left: 32px; --safe-right: 20px; --safe-top: 12px; }' });
  await expect(details).toHaveAttribute('aria-expanded', 'false');
  expect((await lab(page, 'camera')).zoom).toBe(zoom);
  await lab(page, 'nextFrames', 1);
  await checkSailingView(page, 32, 20);
  const map = page.getByTestId('minimap').locator('canvas');
  const { width, height } = (await map.boundingBox())!;
  await map.tap({ position: { x: width * 0.38, y: height * 0.66 } });
  expect((await labState(page)).ship.waypoint).not.toBeNull();

  await page.getByRole('button', { name: /^Menu/ }).tap();
  await expect(page.getByRole('button', { name: /^Contracts/ })).toHaveCount(0);
  for (const name of [/^Inventory/, /^Mark pirate patrol/]) {
    await page.getByRole('button', { name }).tap({ trial: true });
  }
  await page.getByRole('button', { name: /^Help/ }).tap();
  await expect(page.getByRole('dialog', { name: 'Sailing help and settings' })).toBeVisible();
});

test('Android accepts an opposite helm correction when focus moves between steering buttons', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'low', wildlife: 'off', sails: 'furled' });
  const port = page.getByRole('button', { name: 'Steer port' });
  const starboard = page.getByRole('button', { name: 'Steer starboard' });
  for (const [first, second, sign] of [
    [port, starboard, 1],
    [starboard, port, -1],
  ] as const) {
    const pose = await lab(page, 'setPose', { x: 550, z: -1470, headingDeg: 45, speedKn: 4 });
    // Sample on click, after the focus handoff but before the tap timer can expire on a busy runner.
    await second.evaluate((button) => {
      const { control } = (window as unknown as { __aosLab: LabHook }).__aosLab;
      button.addEventListener('click', () => control.step(0.5), { once: true });
    });
    await first.tap();
    await expect(first).toBeFocused();
    await second.tap();
    const turned = await lab(page, 'pose');
    expect(sign * (turned.headingDeg - pose.headingDeg)).toBeGreaterThan(0.2);
  }
});

test('Android menu dismissals preserve the plotted course and dialogs return focus to Menu', async ({ page }) => {
  await page.setViewportSize({ width: 780, height: 360 });
  await openLab(page, { paused: 1, quality: 'low', wildlife: 'off' });
  await lab(page, 'setRoute', [
    { x: 550, z: -1470 },
    { x: 1050, z: -1050 },
  ]);
  const course = await lab(page, 'route');
  expect(course?.stops).toHaveLength(2);
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  const piracy = page.getByRole('button', { name: 'Piracy · Neutral' });
  async function openMenu() {
    await menu.tap();
    await expect(piracy).toBeVisible();
  }
  async function checkDismissal() {
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await expect(menu).toBeFocused();
    expect(await lab(page, 'route')).toEqual(course);
  }

  await openMenu();
  await page.keyboard.press('Escape');
  await checkDismissal();

  // This point hits the sea when the menu is closed. Even an invalid pick would leave a notice.
  const water = { x: 150, y: 180 };
  await page.locator('#renderCanvas').tap({ position: water, trial: true });
  await openMenu();
  await page.touchscreen.tap(water.x, water.y);
  await checkDismissal();
  expect((await labState(page)).ui).toMatchObject({ waypointNotice: '', contact: null });

  await openMenu();
  await piracy.tap();
  const raids = page.getByRole('region', { name: 'Merchant raids' });
  await expect(raids).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(raids).toBeHidden();
  await checkDismissal();

  for (const [action, title] of [
    [/^Inventory/, 'Inventory'],
    [/^Help/, 'Sailing help and settings'],
  ] as const) {
    await openMenu();
    await page.getByRole('button', { name: action }).tap();
    const dialog = page.getByRole('dialog', { name: title });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await checkDismissal();
  }

  const details = page.getByRole('button', { name: 'Sailing details' });
  const instruments = [
    page.getByTestId('hud-weather'),
    page.getByRole('button', { name: 'Zoom minimap in' }),
    page.getByRole('button', { name: 'Zoom minimap out' }),
  ];
  for (const instrument of instruments) await expect(instrument).toBeHidden();
  await details.tap();
  await expect(details).toHaveAttribute('aria-expanded', 'true');
  for (const instrument of instruments) await expect(instrument).toBeVisible();
  const disc = page.getByTestId('minimap').locator('canvas');
  const map = (await disc.boundingBox())!;
  for (const control of instruments.slice(1)) {
    const b = (await control.boundingBox())!;
    expect(b.x + b.width <= map.x || b.y + b.height <= map.y, 'buttons clear the chart').toBe(true);
    await control.tap();
  }
  expect(await lab(page, 'route')).toEqual(course);
  await details.tap();
  await expect(details).toHaveAttribute('aria-expanded', 'false');
  for (const instrument of instruments) await expect(instrument).toBeHidden();
});

test('Android at 640×320 and 130% scale fits the helm labels and opens the whole chart in view', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 320 });
  await openLab(page, { paused: 1, quality: 'low', wildlife: 'off', sails: 'reefed' });
  await page.addStyleTag({ content: ':root { --safe-left: 32px; --safe-right: 20px; --safe-top: 12px; }' });
  await page.getByRole('button', { name: 'Menu', exact: true }).tap();
  await page.getByRole('button', { name: /^Help/ }).tap();
  const help = page.getByRole('dialog', { name: 'Sailing help and settings' });
  await help.getByLabel('Interface scale').selectOption('130');
  await expect(page.locator('html')).toHaveCSS('--lab-ui-scale', '1.3');
  await help.getByRole('button', { name: /^Close/ }).tap();
  await expect(help).toBeHidden();

  const helm = await checkHelm(page, 32, 20);
  const clipped = await helm.evaluateAll((buttons) =>
    buttons
      .filter(
        (button) =>
          button.getBoundingClientRect().top < 12 ||
          button.scrollWidth > button.clientWidth ||
          button.scrollHeight > button.clientHeight,
      )
      .map((button) => button.getAttribute('aria-label')),
  );
  expect(clipped, 'helm buttons above the safe area or with overflowing text').toEqual([]);

  await page.getByRole('button', { name: 'Menu', exact: true }).tap();
  await checkHelm(page, 32, 20);
  await page.getByRole('button', { name: 'Raise sails' }).tap();
  expect((await labState(page)).ship.sails).toBe('full');
  await expect(page.getByRole('button', { name: 'Menu', exact: true })).toHaveAttribute('aria-expanded', 'false');

  await page.getByRole('button', { name: /^Chart/ }).tap();
  const canvas = page.getByRole('dialog', { name: 'Nautical chart' }).locator('canvas');
  await expect(canvas).toBeVisible();
  await expect(canvas).toBeInViewport({ ratio: 1 });
});

test('Android shows the next fishing action above the helm even with the finished course marked', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 320 });
  await openLab(page, {
    paused: 1,
    quality: 'low',
    wildlife: 'off',
    sails: 'furled',
    events: 'fixture',
    fishing: 'fixture',
    sea: 'breeze',
    hour: 12,
    season: 'summer',
    windFrom: 244,
    windKn: 13,
  });
  await page.addStyleTag({
    content: ':root { --safe-left: 32px; --safe-right: 20px; --safe-top: 12px; --lab-ui-scale: 1.3 !important; }',
  });
  await lab(page, 'setPose', { x: 2123, z: -1395, headingDeg: 180, speedKn: 0 });
  await page.getByRole('button', { name: 'Dock at Torre Grigia' }).tap();
  await page.getByTestId('port-tavern').tap();
  await page.getByRole('button', { name: 'View contracts' }).tap({ timeout: 90000 });
  const book = page.getByRole('dialog', { name: 'Ship’s contracts' });
  await expect(book).toContainText('The Salt Bell');
  await book.getByRole('button', { name: /^Fishing/ }).tap();
  await book.getByRole('button', { name: /^Accept contract/ }).tap();
  await page.getByTestId('port-board').tap();
  await page.getByRole('button', { name: 'Undock', exact: true }).tap({ timeout: 90000 });
  await page.getByRole('button', { name: 'Menu' }).tap();
  await page.getByRole('button', { name: /^Contracts/ }).tap();
  await expect(book).toContainText('Supper at the Salt Bell');
  await expect(book.getByRole('navigation', { name: 'Available contracts' })).toHaveCount(0);
  await expect(book.getByRole('button', { name: /^Accept/ })).toHaveCount(0);
  await book.getByRole('button', { name: 'Return to helm' }).tap();
  const bank = { x: 1500, z: -2500 };
  await lab(page, 'setPose', { ...bank, headingDeg: 45, speedKn: 0 });
  await lab(page, 'setRoute', [bank]);
  await lab(page, 'step', 2);
  expect((await labState(page)).ship.route?.pauseReason).toBe('Arrived');

  // Check visibility before tapping. Playwright would otherwise scroll a clipped action into view.
  const cast = page.getByRole('button', { name: /^Cast nets/ });
  await expect(cast).toBeInViewport({ ratio: 1 });
  await cast.tap();
  await lab(page, 'step', 120);
  const haul = page.getByTestId('hud-haul');
  await expect(haul).toBeInViewport({ ratio: 1 });
  await haul.tap();
  const deliver = page.getByRole('button', { name: /^Mark Torre Grigia/ });
  await expect(deliver).toBeInViewport({ ratio: 1 });
  expect((await labState(page)).ship.waypoint).toEqual(bank);
  await deliver.tap();
  const { ship } = await labState(page);
  const harbour = (await lab(page, 'region')).places.find((p) => p.id === 'torre-grigia')!.pos;
  expect(ship.route?.stops.at(-1) ?? ship.waypoint).toEqual(harbour);

  // The promise stays open until the captain explicitly hands over the catch at the tavern.
  await lab(page, 'setPose', { x: 2123, z: -1395, headingDeg: 180, speedKn: 0 });
  const baskets = async () => (await lab(page, 'hold')).items.find((item) => item.commodityId === 'fresh-fish')!.units;
  const before = await baskets();
  await page.getByRole('button', { name: 'Dock at Torre Grigia' }).tap();
  const tavern = page.getByTestId('port-tavern');
  await expect(tavern).toHaveAccessibleDescription('Contract reward ready');
  const claim = page.getByRole('button', { name: /^Claim reward/ });
  await expect(claim).toHaveCount(0);
  await tavern.tap();
  await expect(claim).toBeVisible({ timeout: 90000 });
  await expect(claim).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('dialog', { name: 'The Salt Bell' })).toContainText('5 baskets');
  expect(await claim.evaluate((el) => el.getBoundingClientRect().bottom + 56 <= innerHeight)).toBe(true);
  expect(await baskets()).toBe(before);
  await claim.tap();
  await expect(page.getByText('Contract paid')).toBeVisible();
  await expect(tavern).not.toHaveAccessibleDescription('Contract reward ready');
  expect(await baskets()).toBe(before - 5);
  expect((await labState(page)).trade!.contracts).toMatchObject({ active: null, completed: { catch: 1 } });
});
