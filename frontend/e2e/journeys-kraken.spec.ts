import type { Page } from '@playwright/test';
import type { CaptureControl } from '../apps/ocean-lab/src/atlas/capture';
import type { SailingInspection } from '../apps/ocean-lab/src/atlas/sailing';
import { SAILING_SOUNDS } from '../packages/audio/src/sounds';
import { test, expect } from './support/lab';

test.beforeEach(async ({ page }) => {
  test.skip(process.env.E2E_SERVE_BUILD === '1', 'Uses the dev-only capture clock');
  test.setTimeout(180000);
  await page.routeWebSocket(/\?token=/, () => undefined);
  await page.setViewportSize({ width: 1120, height: 630 });
});

async function pose(page: Page, seconds = 0) {
  return page.evaluate(async (delta) => {
    const { __maestrale: game } = window as unknown as {
      __maestrale: { capture: CaptureControl; inspect(): SailingInspection };
    };
    if (delta) await game.capture.step(delta);
    await game.capture.settled(120000);
    return game.inspect().kraken!;
  }, seconds);
}

// The right side of the chase frame contains open sea and sky. Count
// warm skin tones there so a submerged or culled armature cannot pass.
async function surface(page: Page, name: string) {
  const shot = await page.screenshot({ path: 'lab-captures/kraken/helm-' + name + '.png' });
  return page.evaluate(async (bytes) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + bytes;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 180;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0, 320, 180);
    const rgba = ctx.getImageData(194, 36, 126, 108).data;
    let count = 0;
    for (let i = 0; i < rgba.length; i += 4) {
      const r = rgba[i]!,
        g = rgba[i + 1]!,
        b = rgba[i + 2]!;
      if (r > 75 && r > g * 1.14 && r > b * 1.2) count++;
    }
    return count;
  }, shot.toString('base64'));
}

const view =
  '/?shot=1&kraken=1&hud=0&zoom=0.11&orbit=7&sea=breeze&pos=-186847,802618&heading=0&utc=2026-06-15T12:52:00Z';

test('the Kraken breaks the surface, casts a raised arm into the sea and dives', async ({ page }) => {
  await page.goto(view + '&quality=medium&t=15');
  await page.waitForFunction(() => '__maestrale' in window);
  const warning = await pose(page);
  expect(warning).toMatchObject({ phase: 'windup', visible: true });
  expect(warning.strikerM).toBeGreaterThan(20);
  const raised = await surface(page, 'windup');
  expect(raised).toBeGreaterThan(300);
  const impact = await pose(page, 2.8);
  expect(impact).toMatchObject({ phase: 'grab', visible: true });
  expect(impact.strikerM).toBeLessThan(0);
  expect(impact.foamSites).toBeGreaterThan(8);
  expect(await surface(page, 'impact')).toBeGreaterThan(180);
  const submerged = await pose(page, 10);
  expect(submerged).toMatchObject({ phase: 'dive', visible: false, foamSites: 0 });
  expect(submerged.mantleM).toBeLessThan(-3);
  expect(await surface(page, 'submerged')).toBeLessThan(raised * 0.08);
});

test('reduced motion keeps the Kraken watching at the time of the strike', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(view + '&quality=low&t=17.8');
  await page.waitForFunction(() => '__maestrale' in window);
  expect(await pose(page)).toMatchObject({ phase: 'idle', visible: true });
  expect(await surface(page, 'gentle')).toBeGreaterThan(180);
});

test('the speaker follows playback and late Kraken recordings join the current call once', async ({ page }) => {
  // Follow actual response bytes through decoding to a playing source.
  // A successful prefetch alone does not mean the creature made a sound.
  type AudioProbe = { decoded: string[]; played: string[] };
  await page.addInitScript(() => {
    const probe: AudioProbe = { decoded: [], played: [] };
    Object.assign(window, { voiceProbe: probe });
    const files = new WeakMap<ArrayBuffer | AudioBuffer, string>();
    let releaseRattle: (() => void) | undefined;
    const bytes = Response.prototype.arrayBuffer;
    Response.prototype.arrayBuffer = async function () {
      const data = await bytes.call(this);
      if (this.url.includes('/audio/kraken-')) files.set(data, this.url.split('/').pop()!);
      return data;
    };
    const decode = BaseAudioContext.prototype.decodeAudioData;
    BaseAudioContext.prototype.decodeAudioData = async function (data, ...callbacks) {
      const name = files.get(data);
      const clip = await decode.call(this, data, ...callbacks);
      if (name) {
        Object.assign(window, { voiceContext: this });
        files.set(clip, name);
        probe.decoded.push(name);
        // Simulate the opening gesture racing a slow decode. Let one
        // recording reach the mixer just after its sibling starts.
        if (name === 'kraken-rattle.mp3') await new Promise<void>((ready) => (releaseRattle = ready));
      }
      return clip;
    };
    const play = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      play.apply(this, args);
      const name = this.buffer && files.get(this.buffer);
      if (name && this.context.state === 'running') probe.played.push(name);
      if (name === 'kraken-throat.mp3') releaseRattle?.();
    };
  });
  const read = () => page.evaluate(() => (window as unknown as { voiceProbe: AudioProbe }).voiceProbe);
  await page.goto('/?practice=sighting&quality=low&shot=1');
  await page.waitForFunction(() => '__maestrale' in window);
  await pose(page);
  const sound = (name: string) => page.getByRole('button', { name, exact: true });
  const hint = page.getByText('Tap the sea for sound');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await expect(hint).toBeVisible();
  await sound('Enable sound').click();
  await expect(sound('Mute sound')).toBeVisible();
  const expected = SAILING_SOUNDS.filter((s) => s.kind.startsWith('kraken-'))
    .map((s) => s.file)
    .sort();
  await expect.poll(async () => (await read()).decoded.sort()).toEqual(expected);
  await page.evaluate(() => (window as unknown as { voiceContext: AudioContext }).voiceContext.suspend());
  await expect(sound('Enable sound')).toBeVisible();
  await expect(hint).toBeVisible();
  await sound('Enable sound').press('Enter');
  await expect(sound('Mute sound')).toBeVisible();
  await expect(hint).toBeHidden();
  await pose(page, 3.65);
  expect((await read()).played.sort()).toEqual(['kraken-curl.mp3', 'kraken-surge.mp3']);
  await pose(page, 0.15);
  await expect
    .poll(async () => (await read()).played.slice(2).sort())
    .toEqual(['kraken-bark.mp3', 'kraken-rattle.mp3', 'kraken-throat.mp3']);
  await sound('Mute sound').click();
  await pose(page, 11.2);
  await pose(page, 0.2);
  expect((await read()).played).not.toContain('kraken-cry.mp3');
  await sound('Enable sound').click();
  await pose(page, 27.8);
  await pose(page, 0.2);
  expect((await read()).played.filter((file) => file === 'kraken-cry.mp3')).toHaveLength(1);
  await pose(page, 2.2);
  const before = (await read()).played.length;
  await pose(page, 0.1);
  expect((await read()).played.slice(before).sort()).toEqual([
    'kraken-breaker.mp3',
    'kraken-spray.mp3',
    'kraken-thump.mp3',
  ]);
  await pose(page, 1.1);
  await pose(page, 0.1);
  expect((await read()).played.slice(before + 3)).toEqual(['kraken-curl.mp3']);
});
