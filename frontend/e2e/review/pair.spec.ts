// Visual review, step 2 (`review.sh`, Playwright project `review-pair`): pairs two rendered labels.
// A pair whose shot definition or read-back framing differs is refused, never shown.
// Output (git-ignored), relative to frontend/lab-captures/review/pairs/<before>__<after>/:
//   index.html                  flips BEFORE and AFTER in place (Space, B, A, D for difference)
//   report.md, report.json      pixels changed, mean difference and cost counters per shot
//   sheets/<id>-<preset>.png    BEFORE | AFTER with labels, then each crop pair at 1:1 (.html beside it)
// Needs no running lab. Environment: REVIEW_BEFORE and REVIEW_AFTER (labels), and render.spec.ts's filters.
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';
import { isSkipped, refusal, type Capture, type Sidecar } from './pairs';
import { decodePng, difference } from './png';
import { SHEET_MARGIN, indexHtml, reportMarkdown, sheetHtml, type PairSummary, type Row, type Side } from './sheets';
import { loadShots, selectShots, type Preset, type Shot } from './shots';

const ROOT = path.resolve(process.env.LAB_CAPTURE_DIR ?? 'lab-captures', 'review');
const BEFORE = process.env.REVIEW_BEFORE ?? '';
const AFTER = process.env.REVIEW_AFTER ?? '';
const OUT = path.join(ROOT, 'pairs', `${BEFORE}__${AFTER}`);
const CONCEPTS = path.resolve('../docs/concept-art');
const list = loadShots();
const { shots, presets } = selectShots(list, {
  ids: process.env.REVIEW_SHOTS,
  subject: process.env.REVIEW_SUBJECT,
  scene: process.env.REVIEW_SCENE,
  presets: process.env.REVIEW_PRESETS,
});

test.describe.configure({ mode: 'default' });
test.beforeAll(() => {
  if (!BEFORE || !AFTER || BEFORE === AFTER)
    throw new Error('REVIEW_BEFORE and REVIEW_AFTER must name two different labels under lab-captures/review/');
});

const sidecar = (label: string, preset: Preset, id: string) =>
  readFile(path.join(ROOT, label, preset, `${id}.json`), 'utf8').then(
    (text) => JSON.parse(text) as Sidecar,
    () => null,
  );
const rowFile = (id: string, preset: Preset) => path.join(OUT, 'data', `${id}-${preset}.json`);
// Forward slashes: these paths go into HTML.
const image = (label: string, preset: Preset, id: string) => `../../${label}/${preset}/${id}.png`;

function framingLine(capture: Capture): string {
  const f = capture.framing as Record<string, never>;
  const n = (value: unknown, digits = 1) => (typeof value === 'number' ? value.toFixed(digits) : '?');
  if (capture.definition.scene === 'game') {
    const g = f as unknown as {
      pos: { x: number; z: number };
      headingDeg: number;
      speedKn: number;
      timeSec: number;
      utcMs: number;
      env: { seaState: string; windKn: number; windFromDeg: number };
      camera: { zoom: number; orbitDeg: number };
    };
    return (
      `ship ${n(g.pos.x)}, ${n(g.pos.z)} · heading ${n(g.headingDeg)}° · ${n(g.speedKn)} kn · ` +
      `${new Date(g.utcMs).toISOString().slice(0, 19)}Z · t ${n(g.timeSec)} s · ${g.env.seaState}, ` +
      `${n(g.env.windKn)} kn from ${n(((g.env.windFromDeg % 360) + 360) % 360, 0)}° · zoom ${n(g.camera.zoom, 2)}, orbit ${n(g.camera.orbitDeg, 0)}°`
    );
  }
  const l = f as unknown as {
    pose: { x: number; z: number; headingDeg: number; speedKn: number; simTimeSec: number };
    environment: { seaState: string; timeOfDayHours: number };
    camera: { zoom: number; orbitRad: number };
  };
  return (
    `ship ${n(l.pose.x)}, ${n(l.pose.z)} · heading ${n(l.pose.headingDeg)}° · ${n(l.pose.speedKn)} kn · ` +
    `hour ${n(l.environment.timeOfDayHours)} · t ${n(l.pose.simTimeSec)} s · ${l.environment.seaState} · ` +
    `zoom ${n(l.camera.zoom, 2)}, orbit ${n((l.camera.orbitRad * 180) / Math.PI, 0)}°`
  );
}

async function pair(shot: Shot, preset: Preset): Promise<Row> {
  const [before, after] = await Promise.all([sidecar(BEFORE, preset, shot.id), sidecar(AFTER, preset, shot.id)]);
  const base = {
    id: shot.id,
    preset,
    scene: shot.scene,
    title: shot.title,
    subjects: shot.subjects,
    crops: shot.crops,
    sheet: `sheets/${shot.id}-${preset}.png`,
  };
  const side = (capture: Capture): Side => ({
    label: capture.label,
    commit: capture.commit,
    counters: capture.counters,
    image: image(capture.label, preset, shot.id),
  });
  const none = { before: null, after: null, difference: null, framing: '', sheet: null };
  if (!after || isSkipped(after))
    return {
      ...base,
      ...none,
      result: 'missing',
      reasons: [after ? `AFTER has no capture: ${after.reason}` : `No AFTER capture in ${AFTER}/${preset}.`],
    };
  if (!before)
    return {
      ...base,
      ...none,
      after: side(after),
      result: 'missing',
      reasons: [`No BEFORE capture in ${BEFORE}/${preset}.`],
    };
  if (isSkipped(before))
    return {
      ...base,
      before: null,
      after: side(after),
      difference: null,
      framing: framingLine(after),
      result: 'no-before',
      reasons: [before.reason],
    };
  const reasons = refusal(before, after);
  if (reasons.length) return { ...base, ...none, before: side(before), after: side(after), result: 'refused', reasons };
  const [a, b] = await Promise.all(
    [before, after].map(async (c) => decodePng(await readFile(path.join(ROOT, c.label, preset, `${shot.id}.png`)))),
  );
  return {
    ...base,
    before: side(before),
    after: side(after),
    difference: difference(a!, b!),
    framing: framingLine(after),
    result: 'paired',
    reasons: [],
  };
}

for (const shot of shots)
  for (const preset of presets)
    test(`pair ${shot.id} @ ${preset}`, async ({ page }) => {
      await mkdir(path.join(OUT, 'data'), { recursive: true });
      await mkdir(path.join(OUT, 'sheets'), { recursive: true });
      const stem = path.join(OUT, 'sheets', `${shot.id}-${preset}`);
      await Promise.all([rm(`${stem}.png`, { force: true }), rm(`${stem}.html`, { force: true })]);
      const row = await pair(shot, preset);
      await writeFile(rowFile(shot.id, preset), JSON.stringify(row, null, 2) + '\n');
      if (row.sheet) {
        const concept = shot.concept
          ? path.relative(path.dirname(stem), path.join(CONCEPTS, shot.concept)).split(path.sep).join('/')
          : undefined;
        await writeFile(`${stem}.html`, sheetHtml(row, list.viewport, '../', concept));
        await page.setViewportSize({ width: list.viewport.width + SHEET_MARGIN, height: 900 });
        await page.goto(pathToFileURL(`${stem}.html`).href);
        await page.evaluate(() => Promise.all(Array.from(document.images, (i) => i.decode().catch(() => undefined))));
        await page.screenshot({ path: `${stem}.png`, fullPage: true });
      }
      // The base commit of the first review has no hook; that is reported, not a failure.
      if (row.result === 'no-before') test.info().annotations.push({ type: 'no BEFORE', description: row.reasons[0] });
      else expect(row.reasons, `${shot.id} @ ${preset} is not a BEFORE/AFTER pair`).toEqual([]);
    });

test('index and report', async () => {
  // Every row this pair has, in the order of the shot list: a filtered rerun refreshes its own rows.
  const files = new Set(await readdir(path.join(OUT, 'data')).catch(() => [] as string[]));
  const rows: Row[] = [];
  for (const preset of list.presets.concat(presets.filter((p) => !list.presets.includes(p))))
    for (const shot of list.shots)
      if (files.has(`${shot.id}-${preset}.json`))
        rows.push(JSON.parse(await readFile(rowFile(shot.id, preset), 'utf8')) as Row);
  expect(rows.length, 'pairs to report').toBeGreaterThan(0);
  const commit = (key: 'before' | 'after') => rows.find((row) => row[key])?.[key]?.commit ?? 'unknown';
  const summary: PairSummary = {
    before: BEFORE,
    after: AFTER,
    beforeCommit: commit('before'),
    afterCommit: commit('after'),
    viewport: list.viewport,
    builtAtUtc: new Date().toISOString(),
  };
  await writeFile(path.join(OUT, 'index.html'), indexHtml(summary, rows));
  await writeFile(path.join(OUT, 'report.md'), reportMarkdown(summary, rows));
  await writeFile(path.join(OUT, 'report.json'), JSON.stringify({ summary, rows }, null, 2) + '\n');
  const count = (result: Row['result']) => rows.filter((row) => row.result === result).length;
  const changed = rows.filter((row) => row.difference?.box).length;
  console.log(
    `[review] ${rows.length} pairs: ${count('paired')} paired (${changed} with changed pixels), ` +
      `${count('refused')} refused, ${count('missing')} missing, ${count('no-before')} without BEFORE`,
  );
  console.log(`[review] open ${path.join(OUT, 'index.html')} · numbers in ${path.join(OUT, 'report.md')}`);
});
