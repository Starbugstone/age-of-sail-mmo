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
import { approachPose, expect, lab, labState, openLab, test } from './support/lab';
import { SCENARIOS, type CaptureScenario } from './support/scenarios';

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
    await page.setViewportSize(viewport);
    await openLab(page, viewport.width < 720 ? { ...scenario.params, orbit: 5 } : scenario.params);
    await placeShip(page, scenario);
    await lab(page, 'nextFrames', 4);
    await expect(page.getByTestId('hud-waypoint')).toBeVisible();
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
    await page.screenshot({ path: path.join(OUT, `navigation-${size}.png`) });
    if (viewport.width < 720) {
      await page.getByRole('button', { name: 'Chart', exact: true }).click();
      await expect(page.getByRole('dialog', { name: 'Nautical chart' })).toBeVisible();
      await page.screenshot({ path: path.join(OUT, `chart-${size}.png`) });
    }
  });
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
