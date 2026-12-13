/**
 * Shared helpers for the ocean-lab Playwright recipes (.claude/skills/ocean-lab-verify).
 * They drive the lab through `window.__aosLab.control` (apps/ocean-lab/src/control.ts) and read
 * `window.__aosLab` state. Real keyboard and mouse input is used wherever the input path itself
 * is what a recipe proves.
 */
import { test as base, expect, type Page } from '@playwright/test';
import type { LabControl } from '../../apps/ocean-lab/src/control';
import type { LabState } from '../../apps/ocean-lab/src/state';

export type LabHook = LabState & { control: LabControl };
type Methods = {
  [K in keyof LabControl]: LabControl[K] extends (...args: never[]) => unknown ? K : never;
}[keyof LabControl];
type Fn<K extends Methods> = LabControl[K] extends (...args: infer A) => infer R ? { args: A; result: R } : never;

/** Every test fails if the page logs a console error or throws. */
export const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
      });
      await use(errors);
      expect(errors, 'console errors during the test').toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

export type LabParams = Record<string, string | number | boolean>;

/** Opens the lab with URL parameters, waits for `__aosLab.ready` and two rendered frames. */
export async function openLab(page: Page, params: LabParams = {}): Promise<void> {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) search.set(k, typeof v === 'boolean' ? (v ? '1' : '0') : String(v));
  const query = search.toString();
  const built = process.env.E2E_SERVE_BUILD === '1' && !process.env.LAB_URL;
  // Vite development requests can load the fixture directly inside the test browser.
  if (!built)
    // Vite appends a timestamp after a hot update. Keep loading the fixture in that case too.
    await page.route(
      (url) => url.pathname === '/src/main.ts',
      (route) => route.fulfill({ contentType: 'text/javascript', body: "import '/src/laboratory.ts'" }),
    );
  await page.goto((built ? 'http://127.0.0.1:4174/' : '/') + (query ? `?${query}` : ''));

  await page.waitForFunction(
    () => {
      const lab = (window as unknown as { __aosLab?: LabHook }).__aosLab;
      if (lab?.error) throw new Error(`lab failed to start: ${lab.error}`);
      return lab?.ready === true;
    },
    null,
    { timeout: 150_000 },
  );
  await lab(page, 'nextFrames', 2);
}

/** Calls one `window.__aosLab.control` method in the page and returns its (awaited) result. */
export async function lab<K extends Methods>(
  page: Page,
  method: K,
  ...args: Fn<K>['args']
): Promise<Awaited<Fn<K>['result']>> {
  return page.evaluate(
    async ([m, a]) => {
      const control = (window as unknown as { __aosLab: LabHook }).__aosLab.control as unknown as Record<
        string,
        (...x: unknown[]) => unknown
      >;
      return (await control[m]!(...a)) as never;
    },
    [method, args as unknown[]] as const,
  );
}

/** A plain-data snapshot of `window.__aosLab` (state without the control functions). */
export async function labState(page: Page): Promise<Omit<LabState, 'chart'>> {
  return page.evaluate(() => {
    const { chart: _chart, control: _control, ...rest } = (window as unknown as { __aosLab: LabHook }).__aosLab;
    return JSON.parse(JSON.stringify(rest)) as Omit<LabState, 'chart'>;
  });
}

/** Mean luminance (0–255) of a PNG, computed in the page on a 160×90 downscale. */
export async function meanLuminance(page: Page, png: Buffer): Promise<number> {
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 90;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!;
    return sum / (d.length / 4);
  }, png.toString('base64'));
}

/** Mean absolute per-channel difference (0–255) between two PNGs of the same size, on a 160×90 downscale. */
export async function imageDifference(page: Page, a: Buffer, b: Buffer): Promise<number> {
  return page.evaluate(
    async ([a64, b64]) => {
      const pixels = async (s: string): Promise<Uint8ClampedArray> => {
        const img = new Image();
        img.src = `data:image/png;base64,${s}`;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = 160;
        c.height = 90;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(img, 0, 0, c.width, c.height);
        return ctx.getImageData(0, 0, c.width, c.height).data;
      };
      const [pa, pb] = [await pixels(a64), await pixels(b64)];
      let sum = 0;
      for (let i = 0; i < pa.length; i++) if (i % 4 !== 3) sum += Math.abs(pa[i]! - pb[i]!);
      return sum / ((pa.length / 4) * 3);
    },
    [a.toString('base64'), b.toString('base64')] as const,
  );
}

export interface Approach {
  /** Start point in deep water. */
  readonly start: { x: number; z: number };
  /** Heading from the start towards the place, degrees. */
  readonly headingDeg: number;
  /** First point on that line where the ship would ground. */
  readonly landfall: { x: number; z: number };
  readonly landfallDistanceM: number;
}

/**
 * Finds a deep-water start `distanceM` from a chart place (e.g. 'wild-shore') whose straight line
 * towards the place reaches shoal water near it. Works for any world that keeps the place id.
 */
export async function approachPose(page: Page, placeId: string, distanceM: number): Promise<Approach> {
  return page.evaluate(
    ([id, dist]) => {
      const control = (window as unknown as { __aosLab: LabHook }).__aosLab.control;
      const region = control.region();
      const place = region.places.find((p) => p.id === id);
      if (!place)
        throw new Error(`chart place "${id}" not found; places: ${region.places.map((p) => p.id).join(', ')}`);
      const b = region.bounds;
      const inside = (x: number, z: number): boolean => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ;
      let best: { score: number; result: Approach } | null = null;
      for (let deg = 0; deg < 360; deg += 5) {
        const r = (deg * Math.PI) / 180;
        const sx = place.pos.x + Math.sin(r) * dist;
        const sz = place.pos.z + Math.cos(r) * dist;
        if (!inside(sx, sz) || control.elevationAt(sx, sz) > -(region.draftM + 6)) continue;
        // Walk from the start towards the place until the ship would ground.
        let hit: { x: number; z: number; d: number } | null = null;
        for (let d = 10; d <= dist; d += 10) {
          const x = sx - Math.sin(r) * d;
          const z = sz - Math.cos(r) * d;
          if (control.elevationAt(x, z) > -region.draftM) {
            hit = { x, z, d };
            break;
          }
        }
        if (!hit || hit.d < dist * 0.3) continue; // reaches no shore, or an obstacle right in front
        const score = dist - hit.d; // landfall closest to the place wins
        const headingDeg = (deg + 180) % 360;
        if (!best || score < best.score) {
          best = {
            score,
            result: { start: { x: sx, z: sz }, headingDeg, landfall: { x: hit.x, z: hit.z }, landfallDistanceM: hit.d },
          };
        }
      }
      if (!best) throw new Error(`no deep-water approach to "${id}" found at ${dist} m`);
      return best.result;
    },
    [placeId, distanceM] as const,
  );
}

/** Colour distance search for a chart marker (default: the player colour #173E59) around a canvas point. */
export async function canvasHasColourNear(
  page: Page,
  selector: string,
  cssX: number,
  cssY: number,
  rgb: readonly [number, number, number] = [0x17, 0x3e, 0x59],
  radiusCss = 6,
): Promise<boolean> {
  return page.evaluate(
    ([sel, x, y, colour, radius]) => {
      const el = document.querySelector(sel);
      if (!(el instanceof HTMLCanvasElement)) throw new Error(`${sel} is not a canvas`);
      const scale = el.width / el.clientWidth;
      const r = Math.ceil(radius * scale);
      const cx = Math.round(x * scale);
      const cy = Math.round(y * scale);
      const d = el.getContext('2d')!.getImageData(cx - r, cy - r, 2 * r + 1, 2 * r + 1).data;
      for (let i = 0; i < d.length; i += 4) {
        const dist = Math.abs(d[i]! - colour[0]) + Math.abs(d[i + 1]! - colour[1]) + Math.abs(d[i + 2]! - colour[2]);
        if (dist < 40) return true;
      }
      return false;
    },
    [selector, cssX, cssY, rgb, radiusCss] as const,
  );
}
