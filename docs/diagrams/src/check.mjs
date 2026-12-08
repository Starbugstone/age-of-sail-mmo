// Renders every docs/diagrams/*.svg to PNG at 1× and reports layout defects. Run from the repository root:
//   node docs/diagrams/src/check.mjs [outDir] [name ...]
// outDir defaults to frontend/lab-captures/diagrams (git-ignored). Exits 1 when it finds something.
//
// It needs Playwright and a Chromium. By default it loads playwright-core from frontend/node_modules.
// In a worktree without node_modules, point PLAYWRIGHT_FROM at a frontend directory that has them.
// Set CHROMIUM to a browser binary when Playwright's own download is missing.
//
// Reported per figure:
//   background  pixels that are not opaque, so the figure would depend on the viewer's light or dark page
//   clipped     text that leaves the inner neatline
//   overlap     two labels whose ink boxes intersect
//   overflow    a label that crosses the edge of the box that contains its centre
//   crossed     a stroked line, path or outline that runs through a label
// A label on an opaque plate drawn after the stroke is not reported as crossed.
// The ink boxes are estimates, so look at the PNGs as well.
import { createRequire } from 'node:module';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const svgDir = resolve(here, '..');
const frontend = resolve(process.env.PLAYWRIGHT_FROM ?? resolve(here, '../../../frontend'));
const { chromium } = createRequire(resolve(frontend, 'package.json'))('playwright-core');

const [outArg, ...names] = process.argv.slice(2);
const outDir = resolve(outArg ?? resolve(here, '../../../frontend/lab-captures/diagrams'));
mkdirSync(outDir, { recursive: true });
const files = readdirSync(svgDir)
  .filter((f) => f.endsWith('.svg') && (names.length === 0 || names.includes(basename(f, '.svg'))))
  .sort();

/** Runs in the page: measures every label against the canvas, the other labels, boxes and strokes. */
function inspect() {
  const svg = document.documentElement;
  const W = svg.viewBox.baseVal.width;
  const H = svg.viewBox.baseVal.height;
  const boxOf = (el) => {
    const b = el.getBBox();
    const m = el.getCTM();
    const corners = [
      [b.x, b.y],
      [b.x + b.width, b.y],
      [b.x, b.y + b.height],
      [b.x + b.width, b.y + b.height],
    ].map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);
    const xs = corners.map((c) => c[0]);
    const ys = corners.map((c) => c[1]);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys), rotated: Math.abs(m.b) > 1e-6 };
  };
  const follows = (a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  const fmt = (b) => `${b.x0.toFixed(0)},${b.y0.toFixed(0)}–${b.x1.toFixed(0)},${b.y1.toFixed(0)}`;
  const solids = [...svg.querySelectorAll('rect,circle')].map((el) => ({ el, box: boxOf(el), style: getComputedStyle(el) }));

  const labels = [...svg.querySelectorAll('text')]
    .filter((t) => t.textContent.trim())
    .map((t) => {
      const box = boxOf(t);
      // The em box is taller than the glyphs. Trim it to roughly ascender to descender.
      const ink = { ...box };
      if (!box.rotated) {
        ink.y0 = box.y0 + (box.y1 - box.y0) * 0.18;
        ink.y1 = box.y1 - (box.y1 - box.y0) * 0.08;
      }
      const plates = solids.filter(({ el, box: b, style }) => {
        if (style.fill === 'none' || style.fill.startsWith('url') || Number(style.opacity) < 0.9 || Number(style.fillOpacity) < 0.9) return false;
        if (!follows(el, t) || (b.x1 - b.x0 > 400 && b.y1 - b.y0 > 200)) return false;
        return b.x0 <= ink.x0 + 1 && b.x1 >= ink.x1 - 1 && b.y0 <= ink.y0 + 1 && b.y1 >= ink.y1 - 1;
      });
      return { name: t.textContent.trim().replace(/\s+/g, ' ').slice(0, 60), box, ink, plates };
    });

  const found = [];
  const NEATLINE = 17;
  for (const l of labels) {
    if (l.box.x0 < NEATLINE || l.box.y0 < NEATLINE - 4 || l.box.x1 > W - NEATLINE || l.box.y1 > H - NEATLINE + 4)
      found.push(`clipped: "${l.name}" at ${fmt(l.box)} on a ${W}×${H} canvas`);
  }
  for (let i = 0; i < labels.length; i++)
    for (let j = i + 1; j < labels.length; j++) {
      const a = labels[i].ink;
      const b = labels[j].ink;
      const dx = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      const dy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      if (dx > 0.5 && dy > 0.5) found.push(`overlap: "${labels[i].name}" and "${labels[j].name}" by ${dx.toFixed(1)}×${dy.toFixed(1)} px`);
    }
  const boxes = solids.filter(({ el, box: b }) => el.tagName === 'rect' && b.x1 - b.x0 > 30 && b.y1 - b.y0 > 12 && (b.x1 - b.x0 < W - 40 || b.y1 - b.y0 < H - 40));
  for (const l of labels) {
    const cx = (l.ink.x0 + l.ink.x1) / 2;
    const cy = (l.ink.y0 + l.ink.y1) / 2;
    const area = ({ box: b }) => (b.x1 - b.x0) * (b.y1 - b.y0);
    const home = boxes.filter(({ box: b }) => cx > b.x0 && cx < b.x1 && cy > b.y0 && cy < b.y1).sort((p, q) => area(p) - area(q))[0];
    if (!home) continue;
    const b = home.box;
    const dx = Math.max(b.x0 + 3 - l.ink.x0, l.ink.x1 - (b.x1 - 3));
    const dy = Math.max(b.y0 + 1 - l.ink.y0, l.ink.y1 - (b.y1 - 1));
    if (dx > 0 || dy > 0) found.push(`overflow: "${l.name}" leaves its box ${fmt(b)} by x ${Math.max(dx, 0).toFixed(1)}, y ${Math.max(dy, 0).toFixed(1)} px`);
  }
  for (const el of svg.querySelectorAll('path,line,polyline,polygon,circle,ellipse')) {
    const style = getComputedStyle(el);
    if (style.stroke === 'none' || parseFloat(style.strokeWidth) <= 0 || el.closest('defs')) continue;
    const m = el.getCTM();
    const hits = new Map();
    for (let d = 0, length = el.getTotalLength(); d <= length; d += 1) {
      const q = el.getPointAtLength(d);
      const x = m.a * q.x + m.c * q.y + m.e;
      const y = m.b * q.x + m.d * q.y + m.f;
      for (const l of labels) if (x > l.ink.x0 + 1 && x < l.ink.x1 - 1 && y > l.ink.y0 + 1.5 && y < l.ink.y1 - 1.5) hits.set(l, (hits.get(l) ?? 0) + 1);
    }
    for (const [l, px] of hits) {
      if (l.plates.some((plate) => follows(el, plate.el))) continue;
      const what = (el.getAttribute('d') ?? [...el.attributes].map((a) => `${a.name}=${a.value}`).join(' ')).slice(0, 50);
      found.push(`crossed: "${l.name}" by <${el.tagName} ${what}> for ${px} px`);
    }
  }
  return found;
}

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
let total = 0;
for (const file of files) {
  const path = resolve(svgDir, file);
  const head = readFileSync(path, 'utf8').slice(0, 400);
  const width = Number(/\swidth="([\d.]+)"/.exec(head)[1]);
  const height = Number(/\sheight="([\d.]+)"/.exec(head)[1]);
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(path).href);
  await page.screenshot({ path: resolve(outDir, `${basename(file, '.svg')}.png`) });
  const bare = (await page.screenshot({ omitBackground: true })).toString('base64');
  const transparent = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let count = 0;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] < 255) count++;
    return count;
  }, bare);
  const found = await page.evaluate(inspect);
  if (transparent > 0) found.unshift(`background: ${transparent} pixels are not opaque`);
  await page.close();
  total += found.length;
  console.log(`${file} ${width}×${height}: ${found.length === 0 ? 'clean' : `${found.length} to look at`}`);
  for (const line of found) console.log(`  ${line}`);
}
await browser.close();
console.log(`PNG renders in ${outDir}`);
process.exitCode = total > 0 ? 1 : 0;
