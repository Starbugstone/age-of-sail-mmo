// One-off live check: open the lab with a query string, wait for __aosLab.ready, run an async
// function body in the page with `s` = window.__aosLab and `c` = s.control, print its JSON result.
// Exits 1 on an exception, a console error or a page error. Run through lab-eval.sh (Docker).
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import process from 'node:process';

const require = createRequire('/app/frontend/package.json');
const { chromium } = require('playwright');

const [query = '', body = 'return s.control.pose();'] = process.argv.slice(2);
const [width, height] = (process.env.VIEWPORT || '1600x900').split('x').map(Number);
const url = new URL(process.env.LAB_URL || 'http://ocean-lab:5174');
url.search = query;

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const errors = [];
let status = 0;
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: Number(process.env.DPR || 1) });
  if (process.env.REDUCED_MOTION === '1') await page.emulateMedia({ reducedMotion: 'reduce' });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push('console.error: ' + m.text());
    else if (m.type() === 'warning') console.error('console.warn: ' + m.text());
  });
  await page.goto(url.href);
  await page.waitForFunction(() => window.__aosLab?.ready || window.__aosLab?.error, null, { timeout: 120_000 });
  const result = await page.evaluate(async (src) => {
    const s = window.__aosLab;
    if (s.error) throw new Error('lab error: ' + s.error);
    const c = s.control;
    // eslint-disable-next-line no-new-func
    const fn = new Function('s', 'c', `return (async () => { ${src} })();`);
    return fn(s, c);
  }, body);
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
    for (let i = 1; i <= frames; i++) {
      await page.evaluate(async () => {
        const c = window.__aosLab.control;
        c.step(1 / 30);
        await c.nextFrames(1);
      });
      await page.screenshot({ path: `${dir}/${String(i).padStart(4, '0')}.png`, timeout: 180_000 });
    }
    console.error(`${frames} frames in frontend/${dir}/`);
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
