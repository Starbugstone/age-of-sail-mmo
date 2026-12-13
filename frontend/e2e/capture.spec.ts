import { walkToService } from './support/port';
// Concept-art captures (`make captures`): renders the lab at the framing of each concept image,
// then builds side-by-side comparison sheets. Output (git-ignored), relative to frontend/:
//   lab-captures/<id>.png            lab capture, 1600×900
//   lab-captures/<id>.json           URL, pose, preset and commit for that capture
//   lab-captures/sheets/<id>.png     lab capture beside its concept image, labelled
//   lab-captures/sheets/overview.png every pair on one page
//   lab-captures/sheets/*.html       the sheet sources (open in a browser)
// Headless Chromium renders WebGL in software: slow, and never frame-time evidence.
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Page } from '@playwright/test';
import { type LabHook, approachPose, expect, lab, labState, openLab, test } from './support/lab';
import { SCENARIOS, type CaptureScenario } from './support/scenarios';
import { gridEdge } from '../packages/ocean/src/grid';

const OUT = path.resolve(process.env.LAB_CAPTURE_DIR ?? 'lab-captures');
const SHEETS = path.join(OUT, 'sheets');
const CONCEPTS = path.resolve('../docs/concept-art');
const SHA = process.env.LAB_GIT_SHA || 'unknown';

interface CaptureMeta {
  readonly id: string;
  readonly url: string;
  readonly capturedAtUtc: string;
  readonly sha: string;
  readonly quality: string;
  readonly pose: { x: number; z: number; headingDeg: number; speedKn: number };
  readonly simTimeSec: number;
  readonly hour: number;
  readonly seaState: string;
  readonly gpu: string;
}

test.describe.configure({ mode: 'default' });

for (const sc of SCENARIOS) {
  test(`capture ${sc.id}: ${sc.title}`, async ({ page }) => {
    await mkdir(OUT, { recursive: true });
    await openLab(page, sc.params);
    await placeShip(page, sc);
    await lab(page, 'nextFrames', 4);
    await page.screenshot({ path: path.join(OUT, `${sc.id}.png`) });

    const pose = await lab(page, 'pose');
    const s = await labState(page);
    const meta: CaptureMeta = {
      id: sc.id,
      url: page.url(),
      capturedAtUtc: new Date().toISOString(),
      sha: SHA,
      quality: s.quality,
      pose: { x: pose.x, z: pose.z, headingDeg: pose.headingDeg, speedKn: pose.speedKn },
      simTimeSec: pose.simTimeSec,
      hour: s.environment.timeOfDayHours,
      seaState: s.environment.seaState,
      gpu: (await lab(page, 'profile')).gpu.renderer,
    };
    await writeFile(path.join(OUT, `${sc.id}.json`), JSON.stringify(meta, null, 2));
    expect(pose.grounded, 'capture framing must not put the ship aground').toBe(false);
  });
}

for (const viewport of [
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
  { width: 390, height: 844 },
]) {
  const size = `${viewport.width}x${viewport.height}`;
  test(`capture navigation HUD at ${size}`, async ({ page }) => {
    await mkdir(OUT, { recursive: true });
    const scenario = SCENARIOS.find((s) => s.id === 'medium-zoom')!;
    await watchChartNames(page);
    await page.setViewportSize(viewport);
    await openLab(page, viewport.width < 720 ? { ...scenario.params, orbit: 5 } : scenario.params);
    await placeShip(page, scenario);
    await lab(page, 'nextFrames', 4);
    await expect(page.getByTestId('hud-waypoint')).toBeVisible();
    await expect(page.getByTestId('hud-tack')).toContainText(/(?:Port|Starboard) tack/);
    await expect(page.getByTestId('world-waypoint')).toBeVisible();
    const outsideViewport = await page
      .locator('.tracker, .hud-actions, .navigation, .helm, .minimap')
      .evaluateAll((panels) =>
        panels.some((p) => {
          const r = p.getBoundingClientRect();
          return r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight;
        }),
      );
    expect(outsideViewport).toBe(false);
    if (viewport.width >= 1280) {
      const wallet = page.getByTestId('hud-wallet');
      const inventory = page.getByRole('button', { name: /^Inventory I Hold/ });
      await expect(wallet).toBeInViewport({ ratio: 1 });
      await expect(inventory).toBeInViewport({ ratio: 1 });
      const purse = await wallet.boundingBox();
      const button = await inventory.boundingBox();
      expect(purse!.y + purse!.height).toBeLessThanOrEqual(button!.y);
      // The shortcut and hold reading share one line inside the button.
      const key = await inventory.locator('kbd').boundingBox();
      const hold = await inventory.getByTestId('hud-hold').boundingBox();
      expect(key!.y + key!.height / 2).toBeCloseTo(hold!.y + hold!.height / 2, 0);
    }
    await page.screenshot({ path: path.join(OUT, `navigation-${size}.png`) });
    await page.getByRole('button', { name: /^Chart(?: M)?$/ }).click({ timeout: 15_000 });
    const dialog = page.getByRole('dialog', { name: 'Nautical chart' });
    await expect(dialog).toBeVisible();
    const region = await lab(page, 'region');
    const port = region.places.find(({ id }) => id === 'velastra')!;
    const span = Math.max(region.bounds.maxX - region.bounds.minX, region.bounds.maxZ - region.bounds.minZ) * 1.05;
    const canvas = await dialog.locator('canvas').boundingBox();
    const nameOnChart = (p: (typeof region.places)[number]) =>
      p.kind === 'port' && p.owner && canvas!.width >= 480 ? `${p.name} · ${p.owner}` : p.name;
    const names = region.places.map(nameOnChart);
    const centreZ = (region.bounds.maxZ + region.bounds.minZ) / 2;
    const expectVelastraOnshore = (painted: PaintedName[], spanM: number) => {
      if (port.kind !== 'port') throw new Error('Missing Velastra settlement');
      const label = painted.find(({ text }) => text === nameOnChart(port))!;
      const townY = canvas!.height / 2 - ((port.settlement.z - centreZ) * canvas!.width) / spanM;
      expect(label.bottom).toBeCloseTo(townY - 4 - 6);
    };
    const fit = await checkChartNames(page, names);
    expectVelastraOnshore(fit, span);
    await page.screenshot({ path: path.join(OUT, `chart-${size}.png`) });
    await dialog.getByRole('button', { name: 'Zoom chart in' }).click();
    const zoomed = await checkChartNames(page, names);
    expect(zoomed).not.toEqual(fit);
    expectVelastraOnshore(zoomed, span * 0.8);
    await page.screenshot({ path: path.join(OUT, `chart-zoomed-${size}.png`) });
    await dialog.getByRole('button', { name: 'Fit region' }).click();
    expect(await checkChartNames(page, names)).toEqual(fit);
  });
}

for (const viewport of [
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
]) {
  const size = `${viewport.width}x${viewport.height}`;
  test(`capture market order at ${size}`, async ({ page }) => {
    await mkdir(OUT, { recursive: true });
    await page.setViewportSize(viewport);
    await openLab(page, { x: 125, z: 43, heading: 90, paused: 1, hour: 11 });
    await page.getByRole('button', { name: 'Dock at Velastra' }).click();
    await walkToService(page, 'market');
    const market = page.getByRole('dialog', { name: 'Market at Velastra' });
    const oil = market.getByTestId('market-olive-oil');
    await oil.getByRole('spinbutton').fill('120');
    await oil.getByRole('button', { name: 'Buy 120 olive oil for 216.00 silver' }).click();
    const receipt = market.getByTestId('market-receipt');
    await expect(receipt).toContainText('Bought 120 jars of olive oil');
    await expect(receipt).toBeInViewport({ ratio: 1 });
    await oil.getByRole('spinbutton').fill('30');
    await expect(oil).toContainText('Hold after 9 of 120 t');
    await market.getByRole('button', { name: 'Close Esc' }).focus();
    await page.screenshot({ path: path.join(OUT, `market-${size}.png`) });
  });
}

test('capture fishing HUD before and after the nets are ready', async ({ page }) => {
  await mkdir(OUT, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 720 });
  await openLab(page, {
    fishing: 'fixture',
    x: 1500,
    z: -2500,
    heading: 240,
    t: 3540,
    hour: 10,
    season: 'summer',
    sea: 'breeze',
    paused: 1,
    sails: 'furled',
  });
  await page.getByRole('button', { name: 'Cast nets' }).click();
  const haul = page.getByTestId('hud-haul');
  await lab(page, 'step', 30);
  await expect(haul).toBeDisabled();
  await expect(haul).toHaveText(/Haul in 0:3[01]/);
  await page.screenshot({ path: path.join(OUT, 'fishing-countdown.png') });
  await lab(page, 'step', 31);
  await expect(haul).toBeEnabled();
  await expect(page.getByTestId('hud-trade')).toContainText('Ready to haul');
  await page.screenshot({ path: path.join(OUT, 'fishing-ready.png') });
  await lab(page, 'step', 60);
  await expect(haul).toBeEnabled();
  await expect(page.getByTestId('hud-trade')).toContainText('Nets full');
});

test('capture far-zoom wind lines and legible trails across presets and in a close storm', async ({ page }) => {
  await mkdir(OUT, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 720 });
  type WindCoverage = { changed: number; area: number };
  type WindCanvas = HTMLCanvasElement & { measureWind?: boolean; windCoverage?: WindCoverage };
  await page.addInitScript(() => {
    const proto = WebGL2RenderingContext.prototype;
    const draw = proto.drawElements;
    proto.drawElements = function (...args) {
      draw.apply(this, args);
      const canvas = this.canvas;
      if (!(canvas instanceof HTMLCanvasElement) || canvas.dataset.waterPainted) return;
      const program: unknown = this.getParameter(this.CURRENT_PROGRAM);
      if (program instanceof WebGLProgram && this.getUniformLocation(program, 'patchOffset')) {
        const location = this.getUniformLocation(program, 'gridEdge');
        if (!location) return;
        const edge = this.getUniform(program, location) as number;
        if (canvas.dataset.targetEdge && Math.abs(edge - Number(canvas.dataset.targetEdge)) > 0.001) return;
        canvas.dataset.waterPainted = 'true';
      }
    };
    const instanced = proto.drawElementsInstanced;
    proto.drawElementsInstanced = function (...args) {
      const canvas = this.canvas as WindCanvas;
      if (!(canvas instanceof HTMLCanvasElement) || (!canvas.measureWind && canvas.dataset.windPainted))
        return instanced.apply(this, args);
      const program: unknown = this.getParameter(this.CURRENT_PROGRAM);
      if (!(program instanceof WebGLProgram) || !this.getUniformLocation(program, 'trailStatic')) {
        instanced.apply(this, args);
        return;
      }
      canvas.dataset.windPainted = 'true';
      if (!canvas.measureWind) return instanced.apply(this, args);
      canvas.measureWind = false;
      const width = this.drawingBufferWidth;
      const height = this.drawingBufferHeight;
      const a = new Uint8Array(width * height * 4);
      const b = new Uint8Array(a.length);
      // Compare just the trail draw, in one frame. Rain can move even while the voyage is paused.
      this.readPixels(0, 0, width, height, this.RGBA, this.UNSIGNED_BYTE, a);
      instanced.apply(this, args);
      this.readPixels(0, 0, width, height, this.RGBA, this.UNSIGNED_BYTE, b);
      let changed = 0;
      for (let i = 0; i < a.length; i += 4) {
        const contrast = Math.max(
          Math.abs(a[i]! - b[i]!),
          Math.abs(a[i + 1]! - b[i + 1]!),
          Math.abs(a[i + 2]! - b[i + 2]!),
        );
        if (contrast >= 6) changed++;
      }
      canvas.windCoverage = { changed, area: changed / (width * height) };
    };
  });
  await openLab(page, {
    paused: 1,
    t: 100,
    zoom: 0.75,
    hour: 13,
    windFrom: 300,
    windKn: 30,
    heading: 30,
    sails: 'full',
    quality: 'high',
    reducedMotion: 0,
    hud: 1,
  });
  await page.getByRole('button', { name: /Help/ }).click();
  await page.getByRole('button', { name: /Wind lines/ }).click();
  await lab(page, 'showHud', false);
  expect((await labState(page)).windAssist).toBe('animated');
  await lab(page, 'setGustOverride', 1);
  // Shader compilation can outlast lab readiness. Compare trails over the rendered water.
  await expect(page.locator('#renderCanvas')).toHaveAttribute('data-water-painted', 'true', { timeout: 120_000 });
  await expect(page.locator('#renderCanvas')).toHaveAttribute('data-wind-painted', 'true', { timeout: 120_000 });
  const views = [
    { name: 'far', zoom: 0.75, windFromDeg: 300, windKn: 30, sea: 'breeze', quality: 'high' },
    { name: 'medium', zoom: 0.43, windFromDeg: 115, windKn: 13, sea: 'breeze', quality: 'medium' },
    { name: 'close', zoom: 0, windFromDeg: 115, windKn: 13, sea: 'breeze', quality: 'low' },
    { name: 'storm-close', zoom: 0.06, windFromDeg: 315, windKn: 40, sea: 'storm', quality: 'low' },
    { name: 'storm-far', zoom: 1, windFromDeg: 315, windKn: 40, sea: 'storm', quality: 'low' },
    { name: 'far-downwind', zoom: 0.75, windFromDeg: 315, windKn: 13, sea: 'breeze', quality: 'low' },
    { name: 'reduced-close', zoom: 0.05, windFromDeg: 315, windKn: 13, sea: 'breeze', quality: 'medium' },
    { name: 'storm-resume', zoom: 0.35, windFromDeg: 315, windKn: 40, sea: 'storm', quality: 'high' },
  ] as const;
  for (const view of views) {
    await lab(page, 'setQuality', view.quality);
    await lab(page, 'setEnvironment', { windFromDeg: view.windFromDeg, windKn: view.windKn, sea: view.sea });
    if (view.name === 'far-downwind') {
      await lab(page, 'setPose', { x: -500, z: -1800, headingDeg: 135 });
      await lab(page, 'step', 0.4);
    }
    if (view.name === 'reduced-close') {
      await lab(page, 'setReducedMotion', true);
      await lab(page, 'setOrbit', 90);
    }
    if (view.name === 'storm-resume') {
      await lab(page, 'setReducedMotion', false);
      await lab(page, 'setOrbit', 15);
    }
    // Leave the assist enabled between views so zoom and a static orbit must replenish the field.
    await lab(page, 'setZoom', view.zoom);
    const canvas = page.locator('#renderCanvas');
    await canvas.evaluate((element, edge) => {
      element.setAttribute('data-target-edge', String(edge));
      element.removeAttribute('data-water-painted');
    }, gridEdge(view.quality));
    await expect(canvas).toHaveAttribute('data-water-painted', 'true', { timeout: 120_000 });
    let saved = false;
    const measured = [];
    const minPixels = view.name === 'storm-far' ? 0 : view.sea === 'storm' ? 6 : 20;
    for (let sample = 0; sample < 3; sample++) {
      if (sample) await lab(page, 'step', view.name === 'storm-resume' ? 0.37 : 0.15);
      const { coverage, frame } = await canvas.evaluate(async (element: WindCanvas, takeShot) => {
        Reflect.deleteProperty(element, 'windCoverage');
        element.measureWind = true;
        const { control } = (window as unknown as { __aosLab: LabHook }).__aosLab;
        await control.nextFrames(1);
        return {
          coverage: element.windCoverage,
          frame: takeShot ? element.toDataURL('image/png').split(',')[1] : undefined,
        };
      }, !saved);
      expect(coverage, `${view.name} draws the wind assist`).toBeDefined();
      if (!coverage) break;
      expect(coverage.area, `${view.name} trails cover less than half a percent of the view`).toBeLessThan(0.005);
      measured.push(coverage.changed);
      if (frame && coverage.changed >= minPixels) {
        await writeFile(path.join(OUT, `wind-lines-${view.name}.png`), Buffer.from(frame, 'base64'));
        saved = true;
      }
    }
    // Thin distant geometry can straddle pixel centres. Check impact over several frames.
    expect(
      measured.filter((pixels) => pixels >= minPixels).length,
      `${view.name} changed pixels: ${measured.join(', ')}`,
    ).toBeGreaterThanOrEqual(2);
  }
});

interface PaintedName {
  text: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
  baseline: number;
}

type ChartCanvasWithNames = HTMLCanvasElement & { paintedNames?: PaintedName[] };

async function watchChartNames(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const proto = CanvasRenderingContext2D.prototype;
    const { fillRect, strokeText } = proto;
    proto.fillRect = function (this: CanvasRenderingContext2D, ...args) {
      if (this.canvas.matches('[data-testid="chart"] canvas')) {
        (this.canvas as ChartCanvasWithNames).paintedNames = [];
      }
      fillRect.apply(this, args);
    };
    proto.strokeText = function (this: CanvasRenderingContext2D, ...args) {
      const painted = (this.canvas as ChartCanvasWithNames).paintedNames;
      if (painted) {
        const [text, x, y] = args;
        const ink = this.measureText(text);
        const halo = this.lineWidth / 2;
        painted.push({
          text,
          left: x - ink.actualBoundingBoxLeft - halo,
          right: x + ink.actualBoundingBoxRight + halo,
          top: y - ink.actualBoundingBoxAscent - halo,
          bottom: y + ink.actualBoundingBoxDescent + halo,
          baseline: y,
        });
      }
      strokeText.apply(this, args);
    };
  });
}

async function checkChartNames(page: Page, names: string[]): Promise<PaintedName[]> {
  await lab(page, 'nextFrames', 2);
  const painted = await page
    .getByTestId('chart')
    .locator('canvas')
    .evaluate((canvas: ChartCanvasWithNames) => {
      return canvas.paintedNames ?? [];
    });
  expect(painted.map(({ text }) => text)).toEqual(names);
  for (const [i, a] of painted.entries()) {
    for (const b of painted.slice(i + 1)) {
      const gap = Math.max(b.left - a.right, a.left - b.right, b.top - a.bottom, a.top - b.bottom);
      expect(gap, `${a.text} and ${b.text} on the chart`).toBeGreaterThan(5.99);
    }
  }
  return painted;
}

test('comparison sheets', async ({ page }) => {
  await mkdir(SHEETS, { recursive: true });
  const rows: Array<{ sc: CaptureScenario; meta: CaptureMeta | null }> = [];
  for (const sc of SCENARIOS) {
    const metaPath = path.join(OUT, `${sc.id}.json`);
    const meta = (await exists(metaPath)) ? (JSON.parse(await readFile(metaPath, 'utf8')) as CaptureMeta) : null;
    rows.push({ sc, meta });
  }
  await page.setViewportSize({ width: 1640, height: 600 });
  for (const row of rows) {
    const file = path.join(SHEETS, `${row.sc.id}.html`);
    await writeFile(file, sheetHtml([row], 780, false));
    await page.goto(pathToFileURL(file).href);
    await page.evaluate(() => Promise.all(Array.from(document.images, (i) => i.decode().catch(() => undefined))));
    await page.screenshot({ path: path.join(SHEETS, `${row.sc.id}.png`), fullPage: true });
  }
  const overview = path.join(SHEETS, 'overview.html');
  await writeFile(overview, sheetHtml(rows, 390, true));
  await page.goto(pathToFileURL(overview).href);
  await page.evaluate(() => Promise.all(Array.from(document.images, (i) => i.decode().catch(() => undefined))));
  await page.screenshot({ path: path.join(SHEETS, 'overview.png'), fullPage: true });
  console.log(`[captures] sheets in ${SHEETS}`);
  expect(
    rows.filter((r) => !r.meta).map((r) => r.sc.id),
    'scenarios without a capture',
  ).toEqual([]);
});

async function placeShip(page: Page, sc: CaptureScenario): Promise<void> {
  if (sc.approach) {
    const a = await approachPose(page, sc.approach.placeId, sc.approach.distanceM);
    await lab(page, 'setPose', {
      x: a.start.x,
      z: a.start.z,
      headingDeg: (((a.headingDeg + sc.approach.headingOffsetDeg) % 360) + 360) % 360,
    });
    if (sc.approach.markApproach) {
      // Mark the approach in navigable water before the first shoal.
      await lab(page, 'setWaypoint', {
        x: a.start.x + (a.landfall.x - a.start.x) * 0.78,
        z: a.start.z + (a.landfall.z - a.start.z) * 0.78,
      });
    }
  }
  if (sc.waypoint) {
    const p = await lab(page, 'pose');
    const r = (sc.waypoint.bearingDeg * Math.PI) / 180;
    await lab(page, 'setWaypoint', {
      x: p.x + Math.sin(r) * sc.waypoint.distanceM,
      z: p.z + Math.cos(r) * sc.waypoint.distanceM,
    });
  }
  if (sc.underWay) {
    const p = await lab(page, 'pose');
    await lab(page, 'setPose', { x: p.x, z: p.z, headingDeg: p.headingDeg, speedKn: sc.underWay.speedKn });
    await lab(page, 'step', sc.underWay.seconds);
  }
}

async function exists(p: string): Promise<boolean> {
  return access(p).then(
    () => true,
    () => false,
  );
}

const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function sheetHtml(
  rows: ReadonlyArray<{ sc: CaptureScenario; meta: CaptureMeta | null }>,
  imgW: number,
  grid: boolean,
): string {
  const rel = (abs: string): string => path.relative(SHEETS, abs).split(path.sep).join('/');
  const blocks = rows
    .map(({ sc, meta }) => {
      const lab = meta
        ? `<img src="${esc(rel(path.join(OUT, `${sc.id}.png`)))}" width="${imgW}">`
        : `<div class="missing" style="width:${imgW}px">no capture</div>`;
      const info = meta
        ? `${esc(meta.sha)} · ${esc(meta.quality)} · ${meta.hour.toFixed(2)} h · ${esc(meta.seaState)} · heading ${meta.pose.headingDeg.toFixed(0)}° · ${meta.pose.speedKn.toFixed(1)} kn`
        : 'missing';
      return `<section>
  <h2>${esc(sc.title)} <small>${esc(sc.id)}</small></h2>
  <div class="pair">
    <figure>${lab}<figcaption><b>LAB</b> ${info}</figcaption></figure>
    <figure><img src="${esc(rel(path.join(CONCEPTS, sc.concept)))}" width="${imgW}"><figcaption><b>CONCEPT</b> docs/concept-art/${esc(sc.concept)}</figcaption></figure>
  </div>
  ${grid ? '' : `<p class="compare"><b>Compare:</b> ${esc(sc.compare)}</p><p class="url">${esc(meta?.url ?? '')}</p>`}
</section>`;
    })
    .join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Ocean lab vs concept art</title>
<style>
  body { margin: 0; padding: 12px; background: #1b1f24; color: #f1ead9; font: 14px/1.35 system-ui, sans-serif; }
  main { display: ${grid ? 'grid' : 'block'}; grid-template-columns: repeat(2, max-content); gap: 10px 20px; }
  h1 { font-size: 16px; margin: 0 0 8px; }
  h2 { font-size: 15px; margin: 4px 0; color: #dab075; } h2 small { color: #9aa3ad; font-weight: normal; }
  .pair { display: flex; gap: 8px; }
  figure { margin: 0; } img { display: block; border: 1px solid #555; }
  figcaption { font-size: 12px; color: #c9c2b2; margin-top: 2px; } figcaption b { color: #fff; }
  .missing { aspect-ratio: 16 / 9; display: grid; place-items: center; background: #402020; }
  .compare { margin: 6px 0 0; max-width: 1560px; } .url { margin: 2px 0 0; font-size: 11px; color: #8a929b; word-break: break-all; }
</style></head>
<body><h1>Ocean lab (left) vs concept art (right) — ${esc(SHA)} — concept images are targets, not engine captures</h1>
<main>${blocks}</main></body></html>`;
}

test('ship physics comparison sheet', async ({ page }) => {
  await mkdir(SHEETS, { recursive: true });
  await page.setViewportSize({ width: 840, height: 472 });
  await openLab(page, { paused: 1, hud: 0, zoom: 0.22, orbit: 42, quality: 'medium', hour: 16, t: 40, sails: 'full' });
  const approach = await approachPose(page, 'wild-shore', 700);
  const heading = approach.headingDeg,
    r = (heading * Math.PI) / 180;
  const rows = [
    {
      label: 'Shore approach',
      near: true,
      pairs: [
        ['breeze', 0.5],
        ['storm', 0.5],
      ],
    },
    {
      label: 'Open water',
      near: false,
      pairs: [
        ['calm', 0.5],
        ['storm', 0.5],
      ],
    },
    {
      label: 'Cargo at the same wave phase',
      near: false,
      pairs: [
        ['breeze', 0],
        ['breeze', 1],
      ],
    },
    {
      label: 'Brig support layout',
      near: false,
      pairs: [
        ['storm', 0.5],
        ['storm', 0.5],
      ],
    },
  ] as const;
  const images: string[] = [];
  for (const row of rows)
    for (const [index, [sea, load]] of row.pairs.entries()) {
      // Restart at the same epoch for each panel; route and waves have deterministic seeds.
      await openLab(page, {
        paused: 1,
        hud: 0,
        zoom: 0.22,
        orbit: 42,
        quality: 'medium',
        hour: 16,
        t: 40,
        sails: 'full',
        sea,
        load,
      });
      const x = row.near ? approach.landfall.x - 65 * Math.sin(r) : approach.start.x;
      const z = row.near ? approach.landfall.z - 65 * Math.cos(r) : approach.start.z;
      const layout = row.label === 'Brig support layout' && index === 0 ? 'tripod' : 'waterplane';
      await lab(page, 'setBuoyancyLayout', layout);
      await lab(page, 'setPose', { x, z, headingDeg: heading, speedKn: 4 });
      await lab(page, 'step', 4);
      await lab(page, 'nextFrames', 2);
      const png = await page.locator('#renderCanvas').screenshot();
      images.push(
        `<figure><img src="data:image/png;base64,${png.toString('base64')}"><figcaption>${row.label} · ${sea} · ${load * 100}% cargo${row.label === 'Brig support layout' ? ' · ' + layout : ''}</figcaption></figure>`,
      );
    }
  await page.goto('about:blank');
  await page.setViewportSize({ width: 1280, height: 1150 });
  await page.setContent(
    `<style>*{box-sizing:border-box}body{margin:0;padding:16px;background:#13252b;color:white;font:18px system-ui;display:grid;grid-template-columns:1fr 1fr;gap:12px}figure{margin:0}img{width:100%;display:block}figcaption{padding:5px 0}</style>${images.join('')}`,
  );
  await page.evaluate(() => Promise.all(Array.from(document.images, (i) => i.decode())));
  await page.screenshot({ path: path.join(SHEETS, 'ship-physics.png'), fullPage: true });
});

test('loaded waterlines at close zoom', async ({ page }) => {
  await mkdir(SHEETS, { recursive: true });
  await page.setViewportSize({ width: 840, height: 472 });
  const images: string[] = [];
  const trials = [];
  for (const [hull, name, change] of [
    ['hero-merchant', 'Merchant brig', 1],
    ['lateen-coaster', 'Lateen coaster', 0.6],
    ['three-mast-trader', 'Three-masted trader', 0.7],
  ] as const) {
    let empty = 0;
    for (const load of [0, 1]) {
      await openLab(page, {
        hull,
        load,
        hud: 0,
        paused: 1,
        zoom: 0,
        orbit: 90,
        heading: 32,
        hour: 15,
        sea: 'calm',
        t: 55,
        sails: 'furled',
        windKn: 0,
      });
      await lab(page, 'step', 0);
      const { ship } = await labState(page),
        draft = (await lab(page, 'region')).draftM;
      if (!load) empty = ship.heaveM;
      else expect(empty - ship.heaveM).toBeCloseTo(change, 6);
      const png = await page.locator('#renderCanvas').screenshot();
      const trial = await page.evaluate(() => {
        const hook = (window as unknown as { __aosLab: LabHook }).__aosLab,
          api = hook.control;
        api.setEnvironment({ windFromDeg: 270, windKn: 12 / 0.5144444444444445 });
        api.setPose({ x: -3000, z: -3800, headingDeg: 0, speedKn: 0 });
        api.setHelm({ sails: 'full', rudder: 0 });
        // At 4.3× chart travel even the coaster stays within 3.4 km in 100 s.
        // Check convergence here before the northern shoals interrupt a longer run.
        const ten = api.step(10),
          ninety = api.step(80),
          steady = api.step(10);
        if (steady.grounded || hook.lastContact) throw new Error('Deep-water speed trial met an obstruction');
        if (Math.abs(steady.speedKn - ninety.speedKn) >= 0.0001)
          throw new Error(`Speed still changing at 90–100 s (${ninety.speedKn} → ${steady.speedKn} kn)`);
        api.setPose({ x: -3000, z: -3200, headingDeg: 0, speedKn: steady.speedKn });
        api.setHelm({ sails: 'full', rudder: 1 });
        let previous = api.pose(),
          quarter = 0,
          diameter = 0;
        const track = [{ x: 0, z: 0 }];
        for (let i = 1; i <= 200; i++) {
          const pose = api.step(1);
          if (pose.grounded || hook.lastContact) throw new Error('Deep-water turn met an obstruction');
          track.push({ x: pose.x + 3000, z: pose.z + 3200 });
          const fraction = (angle: number) => (angle - previous.headingDeg) / (pose.headingDeg - previous.headingDeg);
          if (!quarter && pose.headingDeg >= 90) quarter = i - 1 + fraction(90);
          if (pose.headingDeg >= 180) {
            diameter = previous.x + 3000 + fraction(180) * (pose.x - previous.x);
            break;
          }
          previous = pose;
        }
        return { speedAtTenKn: ten.speedKn, steadyKn: steady.speedKn, quarterSec: quarter, diameterM: diameter, track };
      });
      expect(trial.quarterSec).toBeGreaterThan(0);
      expect(trial.diameterM).toBeGreaterThan(0);
      trials.push({ hull, load, draft, heaveM: ship.heaveM, ...trial });
      images.push(
        `<figure><img src="data:image/png;base64,${png.toString('base64')}"><figcaption>${name} · ${load ? 'Full' : 'Empty'} · ${draft.toFixed(1)} m draft<br>10 s: ${trial.speedAtTenKn.toFixed(1)} kn · steady: ${trial.steadyKn.toFixed(1)} kn<br>90°: ${trial.quarterSec.toFixed(1)} s · tactical diameter: ${trial.diameterM.toFixed(0)} m</figcaption></figure>`,
      );
    }
  }
  for (let i = 0; i < trials.length; i += 2) {
    const empty = trials[i]!,
      full = trials[i + 1]!;
    expect(full.speedAtTenKn).toBeLessThan(empty.speedAtTenKn);
    expect(full.steadyKn / empty.steadyKn).toBeGreaterThan(0.85);
    expect(full.steadyKn / empty.steadyKn).toBeLessThan(0.92);
    expect(full.quarterSec).toBeGreaterThan(empty.quarterSec);
    expect(full.diameterM).toBeGreaterThan(empty.diameterM);
  }
  await writeFile(path.join(OUT, 'load-trials.json'), JSON.stringify(trials, null, 2));
  await page.goto('about:blank');
  await page.setViewportSize({ width: 1280, height: 1140 });
  await page.setContent(
    `<style>*{box-sizing:border-box}body{margin:0;padding:16px;background:#13252b;color:white;font:18px system-ui;display:grid;grid-template-columns:1fr 1fr;gap:12px}figure{margin:0}img{width:100%;display:block}figcaption{padding:5px 0}</style>${images.join('')}`,
  );
  await page.evaluate(() => Promise.all(Array.from(document.images, (i) => i.decode())));
  await page.screenshot({ path: path.join(SHEETS, 'loaded-waterlines.png'), fullPage: true });
});
