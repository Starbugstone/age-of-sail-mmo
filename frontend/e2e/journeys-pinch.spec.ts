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

async function expectCourseHeld(page: Page, headingDeg: number): Promise<void> {
  await expectNoPick(page);
  // The sea is paused. Give any stray helm input time to turn the ship.
  expect((await lab(page, 'step', 1)).headingDeg).toBeCloseTo(headingDeg, 4);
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

  test('chart: tapping the fish symbols or anchorage plots the surveyed position', async ({ page }) => {
    await openLab(page, { ...params, chart: 1 });
    const canvas = chart(page);
    const { bounds, places } = await lab(page, 'region');
    const { width, height } = (await canvas.boundingBox())!;
    const scale = width / (1.05 * Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ));
    const centreX = (bounds.minX + bounds.maxX) / 2;
    const centreZ = (bounds.minZ + bounds.maxZ) / 2;
    const targets = places.filter((p) => p.kind === 'fishing-ground' || p.id === 'velastra');
    expect(targets).toHaveLength(3);
    for (const p of targets) {
      // Small fishing rings have an engraved fish to the right, or to the left at the sheet's edge. Aim inside its body.
      const centre = width / 2 + (p.pos.x - centreX) * scale;
      let offset = 5;
      if (p.kind === 'fishing-ground') {
        const beside = p.radiusM * scale + 13;
        offset = beside >= 26 ? 0 : centre + beside + 11.5 > width ? -beside : beside;
      }
      const x = centre + offset;
      const y = height / 2 - (p.pos.z - centreZ) * scale;
      expect(await waypointAt(page, canvas, { x, y }, true)).toEqual(p.pos);
    }
  });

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

  test('sea: High pinch reaches 5× deck zoom and reverses, Low stops at chase', async ({ page }) => {
    await openLab(page, { ...params, quality: 'high', zoom: 0 });
    const client = await page.context().newCDPSession(page);
    const midpoint = { x: 195, y: 440 };
    const chase = await lab(page, 'camera');
    const { headingDeg } = await lab(page, 'pose');
    const pageScale = await page.evaluate(() => visualViewport?.scale);
    const checkPinch = async (from: number, to: number, magnification: number) => {
      await pinch(client, midpoint, midpoint, from, to);
      await lab(page, 'nextFrames', 1);
      const camera = await lab(page, 'camera');
      expect(camera.deckMagnification).toBeCloseTo(magnification);
      expect(camera.radiusM).toBeCloseTo(chase.radiusM);
      expect(camera.orbitDeg).toBe(chase.orbitDeg);
      expect(await page.evaluate(() => visualViewport?.scale)).toBe(pageScale);
      await expectCourseHeld(page, headingDeg);
    };

    await checkPinch(40, 200, 5);
    await checkPinch(200, 40, 1);
    await lab(page, 'setQuality', 'low');
    await checkPinch(40, 200, 1);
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

test('sea: Medium wheel reaches 5× deck zoom at chase radius and reverses to normal sailing', async ({ page }) => {
  await openLab(page, { ...params, quality: 'medium', zoom: 0 });
  const chase = await lab(page, 'camera');
  const { headingDeg } = await lab(page, 'pose');
  expect(chase.deckMagnification).toBeCloseTo(1);
  await page.locator('#renderCanvas').hover();
  await page.mouse.wheel(0, -1500);
  await expect.poll(async () => (await lab(page, 'camera')).deckMagnification, { timeout: 30_000 }).toBeCloseTo(5);
  const deck = await lab(page, 'camera');
  expect(deck.radiusM).toBeCloseTo(chase.radiusM);
  expect(deck.orbitDeg).toBe(chase.orbitDeg);
  await expectCourseHeld(page, headingDeg);

  await page.mouse.wheel(0, 900);
  await expect
    .poll(async () => (await lab(page, 'camera')).radiusM, { timeout: 30_000 })
    .toBeGreaterThan(chase.radiusM);
  expect((await lab(page, 'camera')).deckMagnification).toBeCloseTo(1);
  await expectCourseHeld(page, headingDeg);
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
