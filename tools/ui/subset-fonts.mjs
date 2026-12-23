// Cuts a font to the letters the game writes and makes its lining, tabular figures the default, so a
// price reads the same wherever a rule sets the face. Sources: docs/provenance/interface.md.
// In a scratch folder: npm i subset-font fontkit && node <repo>/tools/ui/subset-fonts.mjs <in.ttf> <out.woff2>
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const need = createRequire(process.cwd() + '/');
const load = (name) => import(need.resolve(name));
const { default: subsetFont } = await load('subset-font');
const fontkit = await load('fontkit');
const [, , source, out] = process.argv;

const range = (from, to) => Array.from({ length: to - from }, (_, i) => String.fromCodePoint(from + i)).join('');
const letters = range(0x20, 0x7f) + range(0xa0, 0x180) + 'ȘșȚțḨḩḯ–—‘’‚“”„•…′″‹›−×÷→←↑↓≈≤≥';

/** The same font with each digit's code pointing at its lining, tabular glyph. */
function liningDigits(data) {
  const font = fontkit.create(data);
  const cut = new Map([...letters].map((c) => [c.codePointAt(0), font.glyphForCodePoint(c.codePointAt(0)).id]));
  for (let d = 0x30; d < 0x3a; d++)
    cut.set(d, font.layout(String.fromCodePoint(d), { lnum: true, tnum: true }).glyphs[0].id);
  const codes = [...cut].filter(([, glyph]) => glyph).sort(([a], [b]) => a - b);

  // One segment a letter, plus the closing 0xffff: cmap format 4.
  const segments = codes.length + 1;
  const table = Buffer.alloc(12 + 16 + segments * 8);
  const u16 = (at, value) => table.writeUInt16BE(value & 0xffff, at);
  u16(2, 1);
  u16(4, 3);
  u16(6, 1);
  table.writeUInt32BE(12, 8);
  const power = Math.floor(Math.log2(segments));
  [4, 16 + segments * 8, 0, segments * 2, 2 ** (power + 1), power, segments * 2 - 2 ** (power + 1)].forEach((v, i) =>
    u16(12 + i * 2, v),
  );
  const ends = 26,
    starts = ends + segments * 2 + 2,
    deltas = starts + segments * 2;
  [...codes, [0xffff, 0]].forEach(([code, glyph], i) => {
    u16(ends + i * 2, code);
    u16(starts + i * 2, code);
    u16(deltas + i * 2, code === 0xffff ? 1 : glyph - code);
  });

  const count = data.readUInt16BE(4);
  const tables = Array.from({ length: count }, (_, i) => {
    const at = 12 + i * 16;
    const tag = data.toString('latin1', at, at + 4);
    const start = data.readUInt32BE(at + 8);
    return { tag, body: tag === 'cmap' ? table : data.subarray(start, start + data.readUInt32BE(at + 12)) };
  });
  const head = Buffer.alloc(12 + count * 16);
  data.copy(head, 0, 0, 12);
  let offset = head.length;
  const parts = [head];
  tables.forEach(({ tag, body }, i) => {
    const at = 12 + i * 16;
    head.write(tag, at, 'latin1');
    head.writeUInt32BE(offset, at + 8);
    head.writeUInt32BE(body.length, at + 12);
    const padded = Buffer.concat([body, Buffer.alloc(-body.length & 3)]);
    parts.push(padded);
    offset += padded.length;
  });
  return Buffer.concat(parts);
}

const cut = await subsetFont(liningDigits(readFileSync(source)), letters, { targetFormat: 'woff2' });
writeFileSync(out, cut);
console.log(out, cut.length);
