import { expect, lab, labState, openLab, test, type LabHook } from './support/lab';

test('a deliberate merchant raid changes reputation, cargo and only the targeted ship’s wear', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLab(page, { paused: 1, quality: 'low' });
  await page.getByRole('button', { name: 'Piracy · Neutral' }).click();
  const panel = page.getByRole('region', { name: 'Merchant raids' });
  const selected = await panel.getByLabel('NPC merchant').inputValue();
  const target = (await labState(page)).trade!.piracy.targets.find((m) => m.id === selected)!;
  const raid = panel.getByRole('button', { name: 'Raid', exact: true });
  await expect(raid).toBeDisabled();
  await panel.getByRole('button', { name: 'Follow at full sail' }).click();
  expect((await labState(page)).ship.followingMerchant).toBe(selected);
  await panel.getByRole('button', { name: 'Stop following' }).click();
  expect((await labState(page)).ship.followingMerchant).toBeNull();
  await panel.getByRole('button', { name: 'Follow at full sail' }).click();
  await page.evaluate((id) => {
    const l = (window as unknown as { __aosLab: LabHook }).__aosLab;
    for (let i = 0; i < 60 && l.trade?.piracy.targets.find((m) => m.id === id)?.reason; i++) l.control.step(1);
  }, selected);
  await expect(raid).toBeEnabled();
  await raid.click();
  await expect(panel).toContainText('Attack ' + target.name + ' now?');
  await panel.getByRole('button', { name: 'Cancel' }).click();
  expect((await labState(page)).trade!.piracy.reputation).toBe(0);
  await raid.click();
  await panel.getByRole('button', { name: 'Confirm raid' }).click();
  await expect(panel).toContainText('Raided ' + target.name);
  await expect(panel).toContainText('Already raided');
  await lab(page, 'nextFrames', 2);
  const view = await lab(page, 'inspect');
  expect(view.economy.piracy).toMatchObject({ faction: 'Pirates', standing: 'Pirate', reputation: -25 });
  expect(view.economy.hold.usedKg).toBe(320);
  expect(view.ship.damageFraction).toBeCloseTo(0.1);
  expect(view.traffic.filter((m) => m.damageFraction > 0).map((m) => m.id)).toEqual([selected]);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => (window as unknown as { __aosLab?: LabHook }).__aosLab?.ready, null, {
    timeout: 120000,
  });
  await expect(page.getByRole('button', { name: 'Piracy · Pirate' })).toBeVisible();
  expect((await labState(page)).trade!.piracy.targets.find((m) => m.id === selected)!.cooldownSec).toBeGreaterThan(0);
});
