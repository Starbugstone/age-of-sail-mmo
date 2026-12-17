// The pages and the report of a BEFORE/AFTER pair: one sheet per shot and preset, an index that
// flips between the two captures in place, and a Markdown report. Pure string builders.
import type { Difference } from './png';
import type { Counters } from './pairs';
import type { Crop, Preset } from './shots';

export type Result =
  | 'paired'
  /** The two captures do not show the same view. No sheet: comparing them would mislead. */
  | 'refused'
  /** The base commit predates the game capture hook. The sheet shows AFTER alone. */
  | 'no-before'
  | 'missing';

export interface Side {
  readonly label: string;
  readonly commit: string;
  readonly counters: Counters;
  /** Path of the PNG relative to the pair folder. */
  readonly image: string;
}

export interface Row {
  readonly id: string;
  readonly preset: Preset;
  readonly scene: 'lab' | 'game';
  readonly title: string;
  readonly subjects: readonly string[];
  readonly result: Result;
  /** Why it is not a pair, as sentences. */
  readonly reasons: readonly string[];
  readonly before: Side | null;
  readonly after: Side | null;
  readonly difference: Difference | null;
  readonly crops: readonly Crop[];
  /** One line on where the ship, clock and camera were. */
  readonly framing: string;
  /** Path of the sheet PNG relative to the pair folder, when one was made. */
  readonly sheet: string | null;
}

const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const pct = (value: number) => (value === 0 ? '0' : value < 0.01 ? '<0.01' : value.toFixed(2));

/** "0 % of pixels changed" or the figures that matter when some did. */
export function differenceLine(d: Difference): string {
  if (!d.box) return 'identical pixels';
  return (
    `${pct(d.changedPct)} % of pixels changed · ${pct(d.noticeablePct)} % by more than 8/255 · ` +
    `mean ${d.meanDiff.toFixed(3)} · max ${d.maxDiff} · inside ${d.box.w}×${d.box.h} at ${d.box.x},${d.box.y}`
  );
}

/** Page padding and the gap between two half-size views: BEFORE and AFTER stay side by side. */
export const SHEET_MARGIN = 60;

const PAGE_STYLE = `
  :root { color-scheme: dark; }
  body { margin: 0; background: #14181d; color: #e8e4d8; font: 15px/1.45 system-ui, sans-serif; }
  code, .mono { font-family: ui-monospace, Menlo, Consolas, monospace; }
  .before { --tone: #e9b872; }
  .after { --tone: #7fd0c8; }
  .tag { display: inline-block; padding: 2px 9px; border: 1px solid var(--tone); color: var(--tone);
         font-weight: 700; letter-spacing: 0.06em; }`;

/**
 * One shot at one preset: whole view left and right at half size, then each crop pair at 1:1.
 * `up` is the path from the sheet's folder to the pair folder.
 */
export function sheetHtml(row: Row, viewport: { width: number; height: number }, up: string, concept?: string): string {
  const half = { w: viewport.width / 2, h: viewport.height / 2 };
  const sides = [
    { key: 'before', name: 'BEFORE', side: row.before },
    { key: 'after', name: 'AFTER', side: row.after },
  ] as const;
  const caption = (name: string, key: string, side: Side | null) =>
    `<div class="cap ${key}"><span class="tag">${name}</span> ` +
    (side
      ? `<code>${esc(side.commit)}</code> <span class="dim">${esc(side.label)}</span>`
      : '<span class="dim">none</span>') +
    `</div>`;
  const whole = sides
    .map(
      ({ key, name, side }) =>
        `<figure style="width:${half.w}px">${caption(name, key, side)}` +
        (side
          ? `<img src="${esc(up + side.image)}" width="${half.w}" height="${half.h}" alt="${name} ${esc(row.id)}">`
          : `<div class="none" style="height:${half.h}px">${esc(row.reasons.join(' '))}</div>`) +
        `</figure>`,
    )
    .join('');
  const crops = row.crops
    .map(
      (crop) =>
        `<h2>${esc(crop.name)} <span class="dim">1:1 · ${crop.w}×${crop.h} at ${crop.x},${crop.y}</span></h2><div class="pair">` +
        sides
          .map(({ key, name, side }) =>
            side
              ? `<figure style="width:${crop.w}px">${caption(name, key, side)}<div class="crop" style="width:${crop.w}px;height:${crop.h}px">` +
                `<img src="${esc(up + side.image)}" width="${viewport.width}" height="${viewport.height}" ` +
                `style="margin:-${crop.y}px 0 0 -${crop.x}px" alt="${name} ${esc(crop.name)}"></div></figure>`
              : '',
          )
          .join('') +
        `</div>`,
    )
    .join('');
  const reference = concept
    ? `<h2>Concept reference <span class="dim">${esc(concept.split('/').pop() ?? '')} · not a capture</span></h2>` +
      `<img src="${esc(concept)}" width="${half.w}" alt="Concept art for ${esc(row.id)}">`
    : '';
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>${esc(row.id)} · ${row.preset}</title><style>${PAGE_STYLE}
  body { width: ${viewport.width + SHEET_MARGIN}px; padding: 16px 20px 24px; box-sizing: border-box; }
  h1 { font-size: 22px; margin: 0 0 2px; } h2 { font-size: 15px; margin: 18px 0 6px; }
  .dim { color: #9aa3ad; font-weight: 400; } p { margin: 2px 0; }
  .pair { display: flex; gap: 20px; flex-wrap: wrap; } figure { margin: 0; }
  .cap { padding: 4px 0; } img { display: block; }
  .crop { overflow: hidden; outline: 1px solid #39424c; } .crop img { max-width: none; }
  .none { display: grid; place-items: center; padding: 0 40px; box-sizing: border-box; outline: 1px dashed #5a6570; color: #c9ced4; }
</style>
<h1>${esc(row.id)} <span class="dim">· ${row.preset} preset · ${esc(row.scene === 'game' ? 'Mediterranean game' : 'island fixture')}</span></h1>
<p>${esc(row.title)}</p>
<p class="dim mono">${esc(row.framing)}</p>
<p>${esc(row.difference ? differenceLine(row.difference) : row.reasons.join(' '))}</p>
<h2>Whole view <span class="dim">half size</span></h2>
<div class="pair">${whole}</div>
${crops}
${reference}
</html>`;
}

const counter = (before: number | undefined, after: number | undefined) =>
  before === undefined && after === undefined
    ? ''
    : before === after || before === undefined || after === undefined
      ? String(after ?? before)
      : `${before} → ${after}`;

const RESULT_TEXT: Record<Result, string> = {
  paired: 'paired',
  refused: 'REFUSED',
  'no-before': 'no BEFORE',
  missing: 'MISSING',
};

export interface PairSummary {
  readonly before: string;
  readonly after: string;
  readonly beforeCommit: string;
  readonly afterCommit: string;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly builtAtUtc: string;
}

export function reportMarkdown(summary: PairSummary, rows: readonly Row[]): string {
  const lines = [
    `# Visual review: ${summary.beforeCommit} → ${summary.afterCommit}`,
    '',
    `BEFORE \`${summary.before}\` (commit ${summary.beforeCommit}) against AFTER \`${summary.after}\` (commit ${summary.afterCommit}), ` +
      `${summary.viewport.width}×${summary.viewport.height}, built ${summary.builtAtUtc}.`,
    '',
    'Rendered by headless Chromium in software (SwiftShader): the pixels and the counters are evidence, timings are not.',
    'Counters read `before → after` when they changed. A pair is refused when the two pages did not show the same view.',
    '',
  ];
  const troubled = rows.filter((row) => row.result !== 'paired');
  if (troubled.length) {
    lines.push('## Not paired', '');
    for (const row of troubled)
      lines.push(`- **${row.id} · ${row.preset}** — ${RESULT_TEXT[row.result]}: ${row.reasons.join(' ')}`);
    lines.push('');
  }
  for (const preset of [...new Set(rows.map((row) => row.preset))]) {
    lines.push(
      `## ${preset}`,
      '',
      '| Shot | Scene | Result | Pixels changed % | Over 8/255 % | Mean diff | Max | Draw calls | Active meshes | Meshes | Materials | Textures |',
      '| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    );
    for (const row of rows.filter((r) => r.preset === preset)) {
      const d = row.difference;
      const b = row.before?.counters ?? {};
      const a = row.after?.counters ?? {};
      lines.push(
        `| ${[
          row.id,
          row.scene,
          RESULT_TEXT[row.result],
          d ? pct(d.changedPct) : '',
          d ? pct(d.noticeablePct) : '',
          d ? d.meanDiff.toFixed(3) : '',
          d ? String(d.maxDiff) : '',
          counter(b.drawCalls, a.drawCalls),
          counter(b.activeMeshes, a.activeMeshes),
          counter(b.meshes, a.meshes),
          counter(b.materials, a.materials),
          counter(b.textures, a.textures),
        ].join(' | ')} |`,
      );
    }
    lines.push('');
  }
  return lines.join('\n');
}

/** The local page that flips BEFORE and AFTER in place. Image paths are relative to the pair folder. */
export function indexHtml(summary: PairSummary, rows: readonly Row[]): string {
  const data = JSON.stringify({ summary, rows }).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="en"><meta charset="utf-8">
<title>Visual review ${esc(summary.beforeCommit)} → ${esc(summary.afterCommit)}</title>
<style>${PAGE_STYLE}
  body { display: grid; grid-template-columns: 300px 1fr; height: 100vh; overflow: hidden; }
  nav { overflow-y: auto; border-right: 1px solid #39424c; padding: 10px 0; }
  nav header { padding: 0 12px 8px; } nav h1 { font-size: 16px; margin: 0 0 4px; }
  nav button { display: flex; justify-content: space-between; gap: 8px; width: 100%; padding: 5px 12px; border: 0;
               background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  nav button:hover { background: #20262d; } nav button[aria-current="true"] { background: #2c3742; font-weight: 700; }
  nav button:focus-visible, .presets button:focus-visible { outline: 2px solid #e8e4d8; outline-offset: -2px; }
  nav .n { color: #9aa3ad; font-variant-numeric: tabular-nums; white-space: nowrap; }
  nav .warn { color: #f0a35e; font-weight: 700; }
  .presets { display: flex; gap: 6px; margin-top: 6px; }
  .presets button { width: auto; padding: 3px 10px; border: 1px solid #5a6570; }
  .presets button[aria-pressed="true"] { background: #e8e4d8; color: #14181d; }
  main { display: flex; flex-direction: column; min-width: 0; }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 16px; padding: 8px 14px; border-bottom: 1px solid #39424c; }
  .bar h2 { font-size: 17px; margin: 0; } .dim { color: #9aa3ad; }
  #side { font-size: 17px; min-width: 240px; }
  .stage { flex: 1; overflow: auto; background: #0c0f12; }
  .frame { position: relative; cursor: pointer; }
  .frame img { display: block; width: 100%; height: auto; }
  .frame img + img { position: absolute; inset: 0; }
  .stage.actual .frame { width: ${summary.viewport.width}px; }
  .stage.fit .frame { max-width: calc((100vh - 150px) * ${summary.viewport.width} / ${summary.viewport.height}); }
  .frame.b #after, .frame.a #before { visibility: hidden; }
  .frame.d #after { mix-blend-mode: difference; }
  .frame.only #before { display: none; } .frame.only #after { position: static; visibility: visible; }
  .help { padding: 6px 14px; border-top: 1px solid #39424c; color: #c9ced4; }
  kbd { padding: 0 5px; border: 1px solid #5a6570; border-radius: 3px; font: inherit; }
  #why { padding: 30px; max-width: 70ch; }
</style>
<nav aria-label="Shots">
  <header>
    <h1>Visual review</h1>
    <div class="dim"><span class="before" style="color:var(--tone)">BEFORE ${esc(summary.beforeCommit)}</span> →
      <span class="after" style="color:var(--tone)">AFTER ${esc(summary.afterCommit)}</span></div>
    <div class="presets" id="presets" role="group" aria-label="Graphics preset"></div>
  </header>
  <div id="list"></div>
</nav>
<main>
  <div class="bar">
    <h2 id="title"></h2><span id="side" aria-live="polite"></span><span id="stats" class="dim"></span>
    <a id="sheet" href="#">Sheet with 1:1 crops</a>
  </div>
  <div class="stage fit" id="stage">
    <div class="frame b" id="frame" title="Click to flip"><img id="before" alt=""><img id="after" alt=""></div>
    <p id="why" hidden></p>
  </div>
  <div class="help"><kbd>Space</kbd> flip · <kbd>B</kbd> before · <kbd>A</kbd> after · <kbd>D</kbd> difference ·
    <kbd>←</kbd> <kbd>→</kbd> shot · <kbd>P</kbd> preset · <kbd>Z</kbd> fit or 1:1 · report.md lists every number</div>
</main>
<script>
const { summary, rows } = ${data};
const presets = [...new Set(rows.map((r) => r.preset))];
let preset = presets[0], current = 0, side = 'b';
const $ = (id) => document.getElementById(id);
const shown = () => rows.filter((r) => r.preset === preset);
const pct = (v) => (v === 0 ? '0' : v < 0.01 ? '<0.01' : v.toFixed(2));
function note(r) {
  if (r.result !== 'paired') return { text: { refused: 'refused', 'no-before': 'no before', missing: 'missing' }[r.result], warn: r.result !== 'no-before' };
  return { text: r.difference.box ? pct(r.difference.changedPct) + ' %' : 'same', warn: false };
}
function draw() {
  const list = shown();
  current = Math.min(current, list.length - 1);
  $('presets').replaceChildren(...presets.map((p) => {
    const b = document.createElement('button');
    b.textContent = p; b.setAttribute('aria-pressed', String(p === preset));
    b.onclick = () => { preset = p; draw(); };
    return b;
  }));
  $('list').replaceChildren(...list.map((r, i) => {
    const b = document.createElement('button'), n = note(r), s = document.createElement('span');
    b.append(r.id); s.textContent = n.text; s.className = 'n' + (n.warn ? ' warn' : ''); b.append(s);
    b.setAttribute('aria-current', String(i === current));
    b.onclick = () => { current = i; draw(); };
    return b;
  }));
  const r = list[current];
  $('title').textContent = r.id + ' · ' + r.preset;
  $('stats').textContent = r.framing;
  const pair = r.result === 'paired', only = r.result === 'no-before';
  $('frame').hidden = !(pair || only);
  $('why').hidden = pair;
  $('why').textContent = pair ? '' : r.reasons.join(' ');
  if (r.before && pair) $('before').src = r.before.image;
  if (r.after && (pair || only)) $('after').src = r.after.image;
  $('sheet').hidden = !r.sheet; if (r.sheet) $('sheet').href = r.sheet;
  if (only) side = 'a';
  $('frame').className = 'frame ' + (only ? 'only' : side);
  const who = side === 'd' ? null : side === 'b' ? r.before : r.after;
  $('side').className = side === 'b' ? 'before' : side === 'a' ? 'after' : '';
  $('side').innerHTML = '';
  const tag = document.createElement('span');
  tag.className = 'tag'; tag.style.color = side === 'd' ? '#e8e4d8' : ''; tag.style.borderColor = side === 'd' ? '#e8e4d8' : '';
  tag.textContent = side === 'd' ? 'DIFFERENCE' : side === 'b' ? 'BEFORE' : 'AFTER';
  $('side').append(tag, who ? ' ' + who.commit : ' black = unchanged');
  document.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
}
const flip = () => { side = side === 'b' ? 'a' : 'b'; draw(); };
$('frame').onclick = flip;
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === ' ') flip();
  else if (k === 'b' || k === 'a' || k === 'd') { side = k; draw(); }
  else if (k === 'arrowright' || k === 'arrowdown' || k === 'j') { current = Math.min(current + 1, shown().length - 1); draw(); }
  else if (k === 'arrowleft' || k === 'arrowup' || k === 'k') { current = Math.max(current - 1, 0); draw(); }
  else if (k === 'p') { preset = presets[(presets.indexOf(preset) + 1) % presets.length]; draw(); }
  else if (k === 'z') { $('stage').classList.toggle('fit'); $('stage').classList.toggle('actual'); }
  else return;
  e.preventDefault();
});
draw();
</script>
</html>`;
}
