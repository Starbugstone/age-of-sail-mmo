import type { Page } from '@playwright/test';
import { test, expect } from './support/lab';

// The Mediterranean game has no lab control hooks. On the Vite dev server the test imports the
// game's own CameraRig module (the exact URL the page loaded) and wraps `update` to read the
// camera yaw and the heading the rig was given. It reads only; the captain's inputs are real keys,
// wheel notches and a minimap click.
test.use({ viewport: { width: 980, height: 600 } });

interface Reading {
  alpha: number;
  heading: number;
  zoom: number;
  frames: number;
  follows: boolean;
}

async function hookRig(page: Page) {
  await page.evaluate(async () => {
    const url = performance
      .getEntriesByType('resource')
      .map((e) => e.name)
      .find((name) => /\/src\/cameraRig\.ts(\?|$)/.test(name));
    if (!url) throw new Error('cameraRig.ts was not loaded from the dev server');
    const module = (await import(/* @vite-ignore */ url)) as {
      CameraRig: { prototype: { update: (...args: unknown[]) => void } };
    };
    const proto = module.CameraRig.prototype;
    const update = proto.update;
    const w = window as unknown as { __camera?: { rig: unknown; heading: number; frames: number } };
    proto.update = function (this: unknown, ...args: unknown[]) {
      update.apply(this, args);
      w.__camera = { rig: this, heading: args[3] as number, frames: (w.__camera?.frames ?? 0) + 1 };
    };
  });
  await page.waitForFunction(
    () => ((window as unknown as { __camera?: { frames: number } }).__camera?.frames ?? 0) > 2,
  );
}

function read(page: Page): Promise<Reading> {
  return page.evaluate(() => {
    const c = (
      window as unknown as {
        __camera: {
          rig: { camera: { alpha: number }; zoom: number; followHeading: boolean };
          heading: number;
          frames: number;
        };
      }
    ).__camera;
    return {
      follows: c.rig.followHeading,
      alpha: c.rig.camera.alpha,
      heading: c.heading,
      zoom: c.rig.zoom,
      frames: c.frames,
    };
  });
}

const turn = (a: number, b: number) => (Math.atan2(Math.sin(b - a), Math.cos(b - a)) * 180) / Math.PI;
const behind = (heading: number) => Math.atan2(-Math.cos(heading), -Math.sin(heading));

/** Wait until the ship's heading has swung at least `deg` from `from`. */
async function headingSwing(page: Page, from: number, deg: number) {
  await expect
    .poll(async () => Math.abs(turn(from, (await read(page)).heading)), { timeout: 360_000, intervals: [1000] })
    .toBeGreaterThanOrEqual(deg);
}

/** Let at least `n` more frames render. */
async function frames(page: Page, n: number) {
  const start = (await read(page)).frames;
  await expect.poll(async () => (await read(page)).frames - start, { timeout: 60_000 }).toBeGreaterThanOrEqual(n);
}

test('the camera turns with the ship only under the manual helm at sailing zoom', async ({ page }) => {
  test.setTimeout(25 * 60_000);
  await page.goto('/?quality=low');
  await page.getByRole('button', { name: 'Dock at Venice' }).waitFor({ timeout: 120_000 });
  await hookRig(page);
  const yaw: Record<string, { headingDeg: number; cameraDeg: number }> = {};

  await test.step('a waypoint turn at sailing zoom keeps the camera yaw', async () => {
    const before = await read(page);
    expect(before.zoom).toBeLessThan(0.3);
    const mini = page.getByTestId('minimap').locator('canvas');
    const box = (await mini.boundingBox())!;
    // Open water between Venice and the Lido (journeys-navigation): bearing about 130°, a long turn from 315°.
    await mini.click({ position: { x: box.width * (0.5 + 942 / 3400), y: box.height / 2 + (box.width * 825) / 3400 } });
    await expect(page.getByTestId('course')).toBeVisible({ timeout: 60_000 });
    await headingSwing(page, before.heading, 20);
    const after = await read(page);
    expect(after.follows).toBe(false);
    yaw.waypoint = { headingDeg: turn(before.heading, after.heading), cameraDeg: turn(before.alpha, after.alpha) };
    expect.soft(Math.abs(yaw.waypoint.cameraDeg)).toBeLessThan(2);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.getByTestId('course')).toBeHidden({ timeout: 60_000 });
    await expect.poll(async () => (await read(page)).follows, { timeout: 60_000 }).toBe(true);
  });

  await test.step('back under the manual helm, the camera eases in behind the ship again', async () => {
    await expect
      .poll(
        async () => {
          const r = await read(page);
          return Math.abs(turn(behind(r.heading) + 0.14, r.alpha));
        },
        { timeout: 90_000, intervals: [500] },
      )
      .toBeLessThan(3);
  });

  await test.step('a close manual turn turns the camera with the ship', async () => {
    await page.keyboard.press('w');
    await page.keyboard.press('w');
    const before = await read(page);
    await page.keyboard.down('d');
    await headingSwing(page, before.heading, 30);
    await page.keyboard.up('d');
    // Let the existing 0.75 s follow settle on the new heading.
    await expect
      .poll(
        async () => {
          const r = await read(page);
          return Math.abs(turn(behind(r.heading) + 0.14, r.alpha));
        },
        { timeout: 90_000, intervals: [500] },
      )
      .toBeLessThan(3);
    const after = await read(page);
    yaw.closeManual = { headingDeg: turn(before.heading, after.heading), cameraDeg: turn(before.alpha, after.alpha) };
    expect.soft(Math.abs(yaw.closeManual.cameraDeg)).toBeGreaterThan(25);
    // ArcRotate alpha grows anticlockwise from above, while the heading grows clockwise.
    expect.soft(Math.abs(yaw.closeManual.cameraDeg + yaw.closeManual.headingDeg)).toBeLessThan(5);
  });

  await test.step('a zoomed-out manual turn keeps the camera yaw', async () => {
    const canvas = page.locator('#renderCanvas');
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.3);
    for (let i = 0; i < 5; i++) await page.mouse.wheel(0, 100);
    await expect.poll(async () => (await read(page)).zoom, { timeout: 60_000 }).toBeGreaterThan(0.55);
    await frames(page, 3);
    const before = await read(page);
    await page.keyboard.down('a');
    await headingSwing(page, before.heading, 30);
    await page.keyboard.up('a');
    await frames(page, 3);
    const after = await read(page);
    yaw.zoomedOutManual = {
      headingDeg: turn(before.heading, after.heading),
      cameraDeg: turn(before.alpha, after.alpha),
    };
    expect.soft(Math.abs(yaw.zoomedOutManual.cameraDeg)).toBeLessThan(2);
  });

  test.info().annotations.push({ type: 'camera yaw (degrees)', description: JSON.stringify(yaw) });
  console.log('camera yaw (degrees)', JSON.stringify(yaw));
});

test('the captain looks out through his own eyes and back', async ({ page }) => {
  test.setTimeout(8 * 60_000);
  interface Felt {
    viewRad: number;
    viewM: number;
    captainView: boolean;
    fromHelmM: number;
  }
  const felt = () =>
    page.evaluate(
      () => (window as unknown as { __maestrale: { inspect(): { felt: Felt } } }).__maestrale.inspect().felt,
    );
  const shows = (on: boolean) => expect.poll(async () => (await felt()).captainView, { timeout: 60_000 }).toBe(on);
  await page.goto('/?quality=low');
  await page.getByRole('button', { name: 'Dock at Venice' }).waitFor({ timeout: 120_000 });
  const eyes = page.getByRole('button', { name: 'Captain’s view' });
  const outside = await felt();
  expect(outside.viewM).toBeGreaterThan(30);

  await test.step('the button puts the camera at the wheel', async () => {
    await expect(eyes).toHaveAttribute('aria-pressed', 'false');
    await eyes.click();
    await shows(true);
    await expect(eyes).toHaveAttribute('aria-pressed', 'true');
    // His eyes stand 14 cm before the middle of his head, a little more when she heels.
    expect((await felt()).fromHelmM).toBeCloseTo(0.14, 1);
  });
  await test.step('a drag turns his head', async () => {
    const before = (await felt()).viewRad;
    await page.mouse.move(560, 200);
    await page.mouse.down();
    await page.mouse.move(360, 260, { steps: 6 });
    await page.mouse.up();
    await expect
      .poll(async () => Math.abs(turn(before, (await felt()).viewRad)), { timeout: 60_000 })
      .toBeGreaterThan(40);
    await expect(page.getByTestId('course')).toBeHidden();
  });
  await test.step('V returns to the view outside, as it was', async () => {
    await page.keyboard.press('v');
    await shows(false);
    const after = await felt();
    expect(after.viewM).toBeCloseTo(outside.viewM, 0);
    expect(Math.abs(turn(outside.viewRad, after.viewRad))).toBeLessThan(5);
  });
  await test.step('a phone has the button under the compass, clear of the other controls', async () => {
    for (const [width, height] of [
      [390, 844],
      [320, 568],
      [640, 320],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect(eyes).toBeInViewport({ ratio: 1 });
      // A trial click fails when anything lies over the button.
      await eyes.click({ trial: true });
    }
    await eyes.click();
    await shows(true);
  });
  await test.step('at a berth he has left the wheel', async () => {
    await page.getByRole('button', { name: 'Dock at Venice' }).click();
    await expect(eyes).toBeHidden({ timeout: 60_000 });
    await shows(false);
  });
});
