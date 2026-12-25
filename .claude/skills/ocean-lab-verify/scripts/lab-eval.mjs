// One-off live check: open the lab with a query string, wait for __aosLab.ready, run an async
// function body in the page with `s` = window.__aosLab and `c` = s.control, print its JSON result.
// TABS=n opens n tabs of one browser and runs the body in each; RELOAD=1 then reloads every tab
// and runs it again. Exits 1 on an exception, a console error or a page error. Run through
// lab-eval.sh (Docker).
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import process from 'node:process';
import { useLaboratory } from './fixture.mjs';

const require = createRequire('/app/frontend/package.json');
const { chromium } = require('playwright');

const game = process.env.GAME === '1';
const [query = '', body = game ? 'return s.inspect();' : 'return c.pose();'] = process.argv.slice(2);
const [width, height] = (process.env.VIEWPORT || '1600x900').split('x').map(Number);
const url = new URL(process.env.LAB_URL || 'http://ocean-lab:5174');
url.search = query;

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const errors = [];
let status = 0;
const tabs = Number(process.env.TABS || 1);
const ready = (page) =>
  page.waitForFunction(
    (game) => {
      if (!game) return window.__aosLab?.ready || window.__aosLab?.error;
      // The hook is there before the first draw, so the loading screen must have gone too.
      if (!window.__maestrale || document.querySelector('.loading, .practice .curtain')) return false;
      // Two views have no speed on the page: the practice range, and a capture shot with hud=0.
      if (document.querySelector('.practice')) return true;
      const hud = new URLSearchParams(location.search).get('hud');
      if (window.__maestrale.capture && ['0', 'false'].includes(hud)) return true;
      return document.querySelector('[data-testid="hud-speed"]') !== null;
    },
    game,
    { timeout: tabs > 1 ? 600_000 : 120_000 },
  );
const evaluate = (page) =>
  page.evaluate(async ({ src, game }) => {
    const s = game ? window.__maestrale : window.__aosLab;
    if (s.error) throw new Error('lab error: ' + s.error);
    const c = s.control;
    // eslint-disable-next-line no-new-func
    const fn = new Function('s', 'c', `return (async () => { ${src} })();`);
    return fn(s, c);
  }, { src: body, game });
try {
  if (!(Number.isInteger(tabs) && tabs >= 1 && tabs <= 4)) throw new Error('TABS must be 1..4');
  if (game && process.env.FRAMES) throw new Error('FRAMES needs the laboratory fixture');
  if (!game && url.searchParams.get('mp') === '1') throw new Error('Shared sea needs GAME=1');
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: Number(process.env.DPR || 1),
    reducedMotion: process.env.REDUCED_MOTION === '1' ? 'reduce' : 'no-preference',
  });
  // Navigation under load average 50 outlasted Playwright's 30 s default, and two SwiftShader tabs
  // in one browser are far slower than one: a trivial two-tab run with reloads took 4 min 23 s
  // where one tab took 18 s (2026-12-08).
  if (!game) await useLaboratory(context);
  context.setDefaultNavigationTimeout(tabs > 1 ? 600_000 : 180_000);
  const pages = [];
  for (let i = 0; i < tabs; i++) {
    const page = await context.newPage();
    const tag = tabs > 1 ? `tab${i + 1} ` : '';
    page.on('pageerror', (e) => errors.push(tag + 'pageerror: ' + e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(tag + 'console.error: ' + m.text());
      else if (m.type() === 'warning') console.error(tag + 'console.warn: ' + m.text());
    });
    pages.push(page);
  }
  // Every tab is open and ready before the body runs in any of them.
  await Promise.all(pages.map((p) => p.goto(url.href)));
  await Promise.all(pages.map(ready));
  const page = pages[0];
  let result;
  if (tabs === 1 && process.env.RELOAD !== '1') result = await evaluate(page);
  else {
    result = {};
    for (const [i, p] of pages.entries()) result[`tab${i + 1}`] = await evaluate(p);
    if (process.env.RELOAD === '1') {
      for (const [i, p] of pages.entries()) {
        await p.reload({ waitUntil: 'domcontentloaded' });
        await ready(p);
        result[`tab${i + 1}Reloaded`] = await evaluate(p);
      }
    }
  }
  console.log(JSON.stringify(result, null, 2));
  if (process.env.FRAMES) {
    // Deterministic frames: the clock must be paused; each frame is one fixed step plus one render.
    const frames = Number(process.env.FRAMES);
    const dir = `lab-captures/media/${process.env.SHOT || 'frames'}`;
    if (!(frames >= 1 && frames <= 1800)) throw new Error('FRAMES must be 1..1800');
    if (!(await page.evaluate(() => window.__aosLab.control.isPaused()))) {
      throw new Error('FRAMES needs a paused clock: add paused=1 to the query');
    }
    await mkdir(dir, { recursive: true });
    // RESUME=1 keeps the frames a cut-off run already wrote: every frame is still stepped and
    // rendered, so the state at each missing frame is the same as in an uninterrupted run.
    const resume = process.env.RESUME === '1';
    let kept = 0;
    for (let i = 1; i <= frames; i++) {
      await page.evaluate(async () => {
        const c = window.__aosLab.control;
        c.step(1 / 30);
        await c.nextFrames(1);
      });
      const path = `${dir}/${String(i).padStart(4, '0')}.png`;
      if (resume && existsSync(path)) kept++;
      else await page.screenshot({ path, timeout: 180_000 });
    }
    console.error(`${frames} frames in frontend/${dir}/${resume ? ` (${kept} kept from the earlier run)` : ''}`);
  } else if (process.env.SHOT) {
    await mkdir('lab-captures/eval', { recursive: true });
    // At load average 30+ a Medium/High SwiftShader frame can keep Playwright's 30 s default busy.
    await page.screenshot({ path: `lab-captures/eval/${process.env.SHOT}.png`, timeout: 180_000 });
    console.error(`screenshot frontend/lab-captures/eval/${process.env.SHOT}.png`);
  }
} catch (e) {
  console.error('FAIL ' + (e instanceof Error ? e.message : String(e)));
  status = 1;
} finally {
  await browser.close();
}
if (errors.length) {
  console.error(errors.join('\n'));
  status = 1;
}
process.exit(status);
