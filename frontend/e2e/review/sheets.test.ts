import { describe, expect, it } from 'vitest';
import { differenceLine, indexHtml, reportMarkdown, sheetHtml, type PairSummary, type Row } from './sheets';

const summary: PairSummary = {
  before: '2821a58',
  after: 'e4f5a6b',
  beforeCommit: '2821a58',
  afterCommit: 'e4f5a6b',
  viewport: { width: 1600, height: 900 },
  builtAtUtc: '2026-12-15T22:00:00.000Z',
};
const paired: Row = {
  id: 'ship-beam',
  preset: 'high',
  scene: 'lab',
  title: 'Sunlit broadside <mid-morning>',
  subjects: ['ship'],
  result: 'paired',
  reasons: [],
  before: {
    label: '2821a58',
    commit: '2821a58',
    counters: { drawCalls: 40, meshes: 159 },
    image: '../../2821a58/high/ship-beam.png',
  },
  after: {
    label: 'e4f5a6b',
    commit: 'e4f5a6b',
    counters: { drawCalls: 43, meshes: 159 },
    image: '../../e4f5a6b/high/ship-beam.png',
  },
  difference: {
    changedPct: 12.345,
    noticeablePct: 0.004,
    meanDiff: 0.8123,
    maxDiff: 77,
    box: { x: 400, y: 200, w: 700, h: 500 },
  },
  crops: [{ name: 'waterline', x: 440, y: 440, w: 720, h: 400 }],
  framing: 'ship -145.7, -1523.0 · heading 250.0°',
  sheet: 'sheets/ship-beam-high.png',
};
const refused: Row = {
  ...paired,
  id: 'venice',
  scene: 'game',
  result: 'refused',
  reasons: ['the page read back a different framing (framing.camera.fovRad: 0.8 → 0.7)'],
  difference: null,
  sheet: null,
};
const hookless: Row = {
  ...paired,
  id: 'quarter',
  scene: 'game',
  result: 'no-before',
  reasons: ['Commit 2821a58 predates the game capture hook: the Mediterranean game cannot be framed there.'],
  before: null,
  difference: null,
};

describe('the pair report', () => {
  it('lists every pair with its difference and its counters', () => {
    const report = reportMarkdown(summary, [paired, refused, hookless]);
    expect(report).toContain('# Visual review: 2821a58 → e4f5a6b');
    expect(report).toContain('| ship-beam | lab | paired | 12.35 | <0.01 | 0.812 | 77 | 40 → 43 |  | 159 |');
    expect(report).toContain('| venice | game | REFUSED |');
    expect(report).toContain('| quarter | game | no BEFORE |');
  });

  it('says first why a pair was not made', () => {
    const report = reportMarkdown(summary, [paired, refused, hookless]);
    const notPaired = report.indexOf('## Not paired');
    expect(notPaired).toBeGreaterThan(0);
    expect(notPaired).toBeLessThan(report.indexOf('## high'));
    expect(report).toContain('- **venice · high** — REFUSED: the page read back a different framing');
    expect(report).toContain('- **quarter · high** — no BEFORE: Commit 2821a58 predates the game capture hook');
    expect(reportMarkdown(summary, [paired])).not.toContain('## Not paired');
  });

  it('never calls software timings evidence', () => {
    expect(reportMarkdown(summary, [paired])).toContain('timings are not');
  });

  it('describes identical pictures in words', () => {
    expect(differenceLine({ changedPct: 0, noticeablePct: 0, meanDiff: 0, maxDiff: 0, box: null })).toBe(
      'identical pixels',
    );
    expect(differenceLine(paired.difference!)).toContain('12.35 % of pixels changed');
  });
});

describe('the sheet of one shot', () => {
  const html = sheetHtml(paired, summary.viewport, '../', '../../../../../../docs/concept-art/x.webp');

  it('labels both sides in words with their commits', () => {
    expect(html).toMatch(/<span class="tag">BEFORE<\/span> <code>2821a58<\/code>/);
    expect(html).toMatch(/<span class="tag">AFTER<\/span> <code>e4f5a6b<\/code>/);
    expect(html).toContain('ship-beam <span class="dim">· high preset · island fixture</span>');
  });

  it('shows the whole view at half size and each crop at 1:1 from the same rectangle', () => {
    expect(html).toContain('src="../../../2821a58/high/ship-beam.png" width="800" height="450"');
    expect(html.match(/width="1600" height="900" style="margin:-440px 0 0 -440px"/g)).toHaveLength(2);
    expect(html).toContain('1:1 · 720×400 at 440,440');
  });

  it('escapes text and keeps the concept apart from the captures', () => {
    expect(html).toContain('Sunlit broadside &lt;mid-morning&gt;');
    expect(html).toContain('Concept reference');
    expect(html).toContain('not a capture');
  });

  it('shows AFTER alone, with the reason, when the base has no capture hook', () => {
    const alone = sheetHtml(hookless, summary.viewport, '../');
    expect(alone).toContain('predates the game capture hook');
    expect(alone.match(/<img /g)).toHaveLength(2); // whole view and one crop, AFTER only
    expect(alone).not.toContain('Concept reference');
  });
});

describe('the flip page', () => {
  it('carries every row and cannot be broken by its text', () => {
    const html = indexHtml(summary, [{ ...paired, title: '</script><b>' }, refused]);
    expect(html).not.toContain('</script><b>');
    expect(html).toContain('\\u003c/script>\\u003cb>');
    expect(html).toContain('"id":"venice"');
    expect(html).toContain('<kbd>Space</kbd> flip');
  });
});
