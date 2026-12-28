import type { SailingInspection } from '../apps/ocean-lab/src/atlas/sailing';
import type { CaptureControl } from '../apps/ocean-lab/src/atlas/capture';
import type { Scene } from '@babylonjs/core/scene';
import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import catalogue from '../../shared/data/astronomy/stars.json' with { type: 'json' };
import { expect, test } from './support/lab';

test.skip(process.env.E2E_SERVE_BUILD === '1', 'Uses the dev-only capture clock and source instrumentation');
test.use({ viewport: { width: 640, height: 360 } });

test('geographic High night sky follows UTC through a season and lunar phase change', async ({ page }) => {
  await page.route(/\/packages\/ocean\/src\/sky\.ts(?:\?.*)?$/, async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    const needle = /const optics = new MarineOptics\([^;]+;/;
    expect(body).toMatch(needle);
    await route.fulfill({ response, body: body.replace(needle, '$& window.__celestialScene = scene;') });
  });
  const skyAt = async (utc: string) => {
    await page.clock.setFixedTime(new Date(utc));
    const query = new URLSearchParams({
      quality: 'high',
      shot: '1',
      pos: '-232997,827240',
      heading: '28',
      utc,
      paused: '1',
      zoom: '0.5',
      sea: 'breeze',
      hud: '0',
    });
    await page.goto('/?' + query.toString());
    await page.waitForFunction(
      () => (window as unknown as { __maestrale?: { capture?: CaptureControl } }).__maestrale?.capture,
      null,
      { timeout: 120000 },
    );
    // Paused captures draw only when stepped: settle before inspecting the first astronomical frame.
    await expect
      .poll(
        async () =>
          page.evaluate(async () => {
            const game = (
              window as unknown as { __maestrale: { capture: CaptureControl; inspect(): SailingInspection } }
            ).__maestrale;
            await game.capture.settled(120000);
            const sky = game.inspect().celestial;
            return sky.catalogueStars > 5000 ? sky.state?.observer.utcMs : 0;
          }),
        { timeout: 120000 },
      )
      .toBe(Date.parse(utc));
    return page.evaluate(
      () => (window as unknown as { __maestrale: { inspect(): SailingInspection } }).__maestrale.inspect().celestial,
    );
  };

  const winter = await skyAt('2026-12-28T01:00:00Z');
  expect(winter.catalogueStars).toBeGreaterThan(5000);
  expect(winter.state!.planets).toHaveLength(5);
  for (const body of [winter.state!.moon, ...winter.state!.planets]) {
    expect(Math.hypot(body.x, body.y, body.z)).toBeCloseTo(1, 6);
    expect(Number.isFinite(body.magnitude)).toBe(true);
  }
  expect(winter.state!.moonRadius).toBeGreaterThan(0.0039);
  expect(winter.state!.moonRadius).toBeLessThan(0.0051);
  const rotation = winter.state!.rotation;
  const northPoleAltitude = (Math.asin(rotation[7]!) * 180) / Math.PI;
  expect(northPoleAltitude).toBeCloseTo(winter.state!.observer.lat, 0);

  await page.screenshot({ path: 'lab-captures/celestial-performance/winter-high.png' });
  const summer = await skyAt('2026-08-12T22:00:00Z');
  expect(summer.state!.moonFraction).toBeLessThan(0.02);
  expect(winter.state!.moonFraction).toBeGreaterThan(0.5);
  expect(summer.state!.rotation).not.toEqual(winter.state!.rotation);
  expect(summer.state!.moon).not.toEqual(winter.state!.moon);
  await page.screenshot({ path: 'lab-captures/celestial-performance/summer-high.png' });
  const cassiopeia = catalogue.stars.filter((star) => [746, 3179, 4427, 6686, 8886].includes(star[0]!));
  expect(cassiopeia).toHaveLength(5);
  const litPixels = await page.evaluate((namedStars) => {
    const scene = (window as unknown as { __celestialScene: Scene }).__celestialScene;
    const camera = scene.activeCamera as ArcRotateCamera;
    const target = camera.target.clone();
    target.y = 180;
    camera.setTarget(target);
    camera.radius = 150;
    const state = (window as unknown as { __maestrale: { inspect(): SailingInspection } }).__maestrale.inspect()
      .celestial.state!;
    const rotation = state.rotation;
    const directions = namedStars.map((star) => {
      const v = [Math.cos(star[2]!) * Math.cos(star[1]!), Math.cos(star[2]!) * Math.sin(star[1]!), Math.sin(star[2]!)];
      return [
        rotation[0]! * v[0]! + rotation[3]! * v[1]! + rotation[6]! * v[2]!,
        rotation[1]! * v[0]! + rotation[4]! * v[1]! + rotation[7]! * v[2]!,
        rotation[2]! * v[0]! + rotation[5]! * v[1]! + rotation[8]! * v[2]!,
      ];
    });
    const centre = [0, 0, 0];
    for (const d of directions) for (let i = 0; i < 3; i++) centre[i]! += d[i]!;
    const length = Math.hypot(...centre);
    camera.beta = Math.acos(-centre[1]! / length);
    camera.alpha = Math.atan2(-centre[2]!, -centre[0]!);
    const held = performance.now();
    performance.now = () => held;
    scene.animationsEnabled = false;
    // Isolate point visibility from weather: the normal winter/summer views above keep the real cloud deck.
    const stars = scene.getMaterialByName('stars') as ShaderMaterial;
    stars.setInternalTexture('skyFrom', scene.getEngine().emptyTexture);
    stars.setInternalTexture('skyTo', scene.getEngine().emptyTexture);
    const points = [scene.getMeshByName('stars')!];
    const gl = (scene.getEngine().getRenderingCanvas() as HTMLCanvasElement).getContext('webgl2')!;
    const pixels = () => {
      scene.render();
      gl.finish();
      const out = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
      gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, out);
      return out;
    };
    points.forEach((mesh) => mesh.setEnabled(false));
    pixels();
    const dark = pixels();
    points.forEach((mesh) => mesh.setEnabled(true));
    const lit = pixels();
    let changed = 0;
    for (let i = 0; i < lit.length; i += 4) {
      if (Math.max(lit[i]! - dark[i]!, lit[i + 1]! - dark[i + 1]!, lit[i + 2]! - dark[i + 2]!) >= 8) changed++;
    }
    const matrix = scene.getTransformMatrix().m;
    const eye = camera.globalPosition;
    const contrasts = directions.map((d, index) => {
      const x = eye.x + d[0]! * 1000,
        y = eye.y + d[1]! * 1000,
        z = eye.z + d[2]! * 1000;
      const w = matrix[3]! * x + matrix[7]! * y + matrix[11]! * z + matrix[15]!;
      const sx = Math.round(
        (((matrix[0]! * x + matrix[4]! * y + matrix[8]! * z + matrix[12]!) / w + 1) * gl.drawingBufferWidth) / 2,
      );
      const sy = Math.round(
        (((matrix[1]! * x + matrix[5]! * y + matrix[9]! * z + matrix[13]!) / w + 1) * gl.drawingBufferHeight) / 2,
      );
      let contrast = 0;
      for (let py = Math.max(0, sy - 5); py <= Math.min(gl.drawingBufferHeight - 1, sy + 5); py++) {
        for (let px = Math.max(0, sx - 5); px <= Math.min(gl.drawingBufferWidth - 1, sx + 5); px++) {
          const i = 4 * (py * gl.drawingBufferWidth + px);
          contrast = Math.max(contrast, lit[i]! - dark[i]!, lit[i + 1]! - dark[i + 1]!, lit[i + 2]! - dark[i + 2]!);
        }
      }
      return { hip: namedStars[index]![0]!, magnitude: namedStars[index]![3]!, contrast };
    });
    return { changed, contrasts };
  }, cassiopeia);
  expect(litPixels.changed).toBeGreaterThan(20);
  for (const star of litPixels.contrasts)
    expect(star.contrast, `Cassiopeia HIP ${star.hip}`).toBeGreaterThanOrEqual(star.magnitude < 3 ? 60 : 30);
  await page.screenshot({ path: 'lab-captures/celestial-performance/clear-sky-test.png' });
  const day = await skyAt('2026-08-12T11:00:00Z');
  expect(day.state).not.toBeNull();
  expect(
    await page.evaluate(() => {
      const scene = (window as unknown as { __celestialScene: Scene }).__celestialScene;
      return scene.getMeshByName('stars')!.isEnabled();
    }),
  ).toBe(false);
  await page.keyboard.press('m');
  const credits = page.getByRole('link', { name: 'Sky credits' });
  await expect(credits).toBeVisible();
  const notice = await page.request.get((await credits.getAttribute('href'))!);
  expect(notice.ok()).toBe(true);
  expect(await notice.text()).toContain('CC BY-SA 4.0');
  const catalogueLink = page.getByRole('link', { name: 'Star catalogue' });
  const data = await page.request.get((await catalogueLink.getAttribute('href'))!);
  expect(data.ok()).toBe(true);
  const payload = (await data.json()) as { stars: unknown[] };
  expect(payload.stars).toHaveLength(day.catalogueStars);
  await page.keyboard.press('m');
  await page.keyboard.press('h');
  await page.getByRole('button', { name: 'Dock at Venice' }).click();
  await expect(page.getByLabel('Venice on foot')).toBeVisible({ timeout: 90000 });
  await page.screenshot({ path: 'lab-captures/celestial-performance/port-day.png' });
});
