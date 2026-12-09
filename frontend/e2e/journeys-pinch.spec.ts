import type { CDPSession, Locator, Page } from '@playwright/test';
import { expect, lab, labState, openLab, test } from './support/lab';

type Point = { x: number; y: number };
type WorldPoint = { x: number; z: number };

const params = { paused: 1, quality: 'low', wildlife: 'off', reducedMotion: 1 };
const captureDir = 'lab-captures/pinch';
const chart = (page: Page) => page.getByTestId('chart').locator('canvas');

async function pinch(
  client: CDPSession,
  from: Point,
  to: Point,
  startDistance: number,
  endDistance: number,
  onStart?: () => Promise<void>,
): Promise<void> {
  const fingers = (midpoint: Point, distance: number) => [
    { x: midpoint.x - distance / 2, y: midpoint.y, id: 1 },
    { x: midpoint.x + distance / 2, y: midpoint.y, id: 2 },
  ];
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(from, startDistance) });
  await onStart?.();
  for (const t of [0.5, 1]) {
    const midpoint = { x: from.x + t * (to.x - from.x), y: from.y + t * (to.y - from.y) };
    const distance = startDistance + t * (endDistance - startDistance);
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(midpoint, distance) });
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

async function still(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: `${captureDir}/${name}.png`, timeout: 90_000 });
}

async function waypointAt(page: Page, canvas: Locator, position: Point, touch: boolean): Promise<WorldPoint> {
  await lab(page, 'setWaypoint', null);
  if (touch) await canvas.tap({ position });
  else await canvas.click({ position });
  const waypoint = (await labState(page)).ship.waypoint;
  expect(waypoint, `waypoint at canvas position ${position.x}, ${position.y}`).not.toBeNull();
  return waypoint!;
}

async function expectNoPick(page: Page): Promise<void> {
  const state = await labState(page);
  expect(state.ship.waypoint).toBeNull();
  expect(state.ship.route).toBeNull();
  expect(state.ui.waypointNotice).toBe('');
}

function expectMapTransform(
  before: readonly [WorldPoint, WorldPoint],
  after: readonly [WorldPoint, WorldPoint],
  factor: number,
  sampleOffset: number,
): void {
  const initialWidth = before[1].x - before[0].x;
  const tolerance = (2 * initialWidth) / sampleOffset;
  expect(Math.hypot(after[0].x - before[0].x, after[0].z - before[0].z)).toBeLessThan(tolerance);
  expect(Math.abs(after[1].x - after[0].x - initialWidth * factor)).toBeLessThan(tolerance);
}

test.describe('phone pinch', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('sea: pinch out and in zooms without orbiting, page zoom or navigation picks', async ({ page }) => {
    await openLab(page, { ...params, zoom: 0.45 });
    const client = await page.context().newCDPSession(page);
    const midpoint = { x: 195, y: 440 };
    const before = await lab(page, 'camera');
    const pageScale = await page.evaluate(() => visualViewport?.scale);
    await still(page, 'sea-before');

    await pinch(client, midpoint, midpoint, 80, 160, async () => {
      expect((await lab(page, 'camera')).zoom).toBe(before.zoom);
    });
    await lab(page, 'nextFrames', 1);
    const zoomed = await lab(page, 'camera');
    expect(zoomed.radiusM).toBeCloseTo(before.radiusM / 2, 1);
    expect(zoomed.orbitDeg).toBe(before.orbitDeg);
    expect(await page.evaluate(() => visualViewport?.scale)).toBe(pageScale);
    await expectNoPick(page);
    await still(page, 'sea-after');

    await pinch(client, midpoint, midpoint, 160, 80);
    await lab(page, 'nextFrames', 1);
    expect((await lab(page, 'camera')).radiusM).toBeCloseTo(before.radiusM, 1);
    await expectNoPick(page);

    const waypoint = await waypointAt(page, page.locator('#renderCanvas'), { x: 284, y: 365 }, true);
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...midpoint, id: 1 }] });
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: midpoint.x + 40, y: midpoint.y, id: 1 }],
    });
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect((await lab(page, 'camera')).orbitDeg).not.toBe(before.orbitDeg);
    expect((await labState(page)).ship.waypoint).toEqual(waypoint);
  });

  for (const map of ['chart', 'minimap'] as const) {
    test(`${map}: pinch scales and pans around the moving midpoint without a navigation pick`, async ({ page }) => {
      const fullChart = map === 'chart';
      await openLab(page, { ...params, chart: fullChart });
      const canvas = fullChart ? chart(page) : page.getByTestId('minimap').locator('canvas');
      const box = (await canvas.boundingBox())!;
      const from = { x: Math.round(box.width * 0.38), y: Math.round(box.height * (fullChart ? 0.73 : 0.66)) };
      const to = { x: from.x + 10, y: from.y - 6 };
      const offset = Math.round(box.width * 0.16);
      const sample = async (position: Point) =>
        [
          await waypointAt(page, canvas, position, true),
          await waypointAt(page, canvas, { x: position.x + offset, y: position.y }, true),
        ] as const;
      const before = await sample(from);
      await lab(page, 'setWaypoint', null);
      if (fullChart) await page.getByRole('button', { name: 'Add stop' }).tap();
      if (fullChart) await still(page, 'chart-before');
      const client = await page.context().newCDPSession(page);
      const currentBox = (await canvas.boundingBox())!;
      const absolute = (point: Point) => ({ x: currentBox.x + point.x, y: currentBox.y + point.y });
      const distance = fullChart ? 68 : 30;
      await pinch(client, absolute(from), absolute(to), distance, distance * 1.6);
      await expectNoPick(page);
      if (fullChart) {
        await still(page, 'chart-after');
        await page.getByRole('button', { name: 'Add stop' }).tap();
      }

      expectMapTransform(before, await sample(to), 1 / 1.6, offset);
    });
  }
});

test('chart: desktop ctrl+wheel zooms about the cursor', async ({ page }) => {
  await openLab(page, { ...params, chart: 1 });
  const canvas = chart(page);
  const box = (await canvas.boundingBox())!;
  const anchor = { x: Math.round(box.width * 0.38), y: Math.round(box.height * 0.73) };
  const offset = Math.round(box.width * 0.16);
  const sample = async () =>
    [
      await waypointAt(page, canvas, anchor, false),
      await waypointAt(page, canvas, { x: anchor.x + offset, y: anchor.y }, false),
    ] as const;
  const before = await sample();
  await page.mouse.move(box.x + anchor.x, box.y + anchor.y);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -50);
  await page.keyboard.up('Control');
  await lab(page, 'nextFrames', 1);
  expectMapTransform(before, await sample(), Math.exp(-0.5), offset);
});
