// Tileable cliff face: beds of uneven thickness broken into blocks by upright joints.
// Red is the tone of the stone, green the light that reaches a joint or an undercut, blue and
// alpha the signed relief along and up the face. Run from the repository root:
//   node tools/world/paint_cliff.mjs
import { writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";

const n = 512;
let seed = 90417;
const random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const between = (a, b) => a + random() * (b - a);
const smooth = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const wrap = (v, m = n) => ((v % m) + m) % m;

function noise(across, up) {
  const lattice = Float32Array.from({ length: across * up }, () =>
    between(-1, 1),
  );
  return (x, y) => {
    const u = wrap((x * across) / n, across),
      v = wrap((y * up) / n, up);
    const i = Math.floor(u),
      j = Math.floor(v);
    const s = smooth(0, 1, u - i),
      t = smooth(0, 1, v - j);
    const at = (a, b) => lattice[(b % up) * across + (a % across)];
    return (
      (at(i, j) * (1 - s) + at(i + 1, j) * s) * (1 - t) +
      (at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s) * t
    );
  };
}

const wide = noise(4, 5),
  bend = noise(9, 3),
  mid = noise(17, 21),
  small = noise(47, 53),
  fine = noise(128, 128),
  grit = noise(256, 256),
  drip = noise(90, 6);

// Beds from the foot of the sheet to its head. Thick ones stand proud, thin ones weather back.
const beds = [];
for (let y = 0; y < n;) {
  const thick = random() < 0.42 ? between(9, 17) : between(24, 62);
  const top = n - (y + thick) < 12 ? n : y + thick;
  const joints = [];
  for (
    let x = between(0, 20);
    x < n - 8;
    x += between(0.7, 2.4) * Math.max(16, (top - y) * 0.95)
  )
    joints.push(x);
  beds.push({
    from: y,
    to: top,
    proud: top - y > 20 ? between(0.45, 1) : between(0, 0.3),
    tone: between(-0.11, 0.11),
    blocks: joints.map((x, i) => ({
      from: x,
      to: joints[i + 1] ?? joints[0] + n,
      proud: between(-0.32, 0.32),
      lean: between(-0.36, 0.36),
      nod: between(-0.3, 0.16),
      tone: between(-0.1, 0.1),
      slant: between(-0.34, 0.34),
    })),
  });
  y = top;
}

// Broken faces that ignore the bedding: each cell is a plane chipped at its own angle.
const chipped = (count, tilt, lift) =>
  Array.from({ length: count }, () => [
    random() * n,
    random() * n,
    between(-lift, lift),
    between(-tilt, tilt),
    between(-tilt, tilt),
  ]);
const slabs = chipped(52, 0.15, 5),
  chips = chipped(420, 0.34, 1.5);
function fracture(cells, x, y, squash) {
  let a = Infinity,
    b = Infinity,
    face = 0;
  for (const [cx, cy, lift, tx, ty] of cells) {
    const dx = wrap(x - cx + n / 2) - n / 2,
      dy = wrap(y - cy + n / 2) - n / 2;
    const d = Math.hypot(dx, squash * dy);
    if (d < a) {
      b = a;
      a = d;
      face = lift + tx * dx + ty * dy;
    } else if (d < b) b = d;
  }
  return { gap: b - a, face };
}

const height = new Float32Array(n * n),
  tone = new Float32Array(n * n),
  joint = new Float32Array(n * n);
for (let y = 0; y < n; y++)
  for (let x = 0; x < n; x++) {
    const v = wrap(y + 13 * bend(x, y) + 6 * mid(x, y) + 2.2 * small(x, y));
    const bed = beds.find((b) => v < b.to) ?? beds.at(-1);
    const span = bed.to - bed.from,
      up = (v - bed.from) / span;
    const u = x + 7 * mid(x + 91, y + 37) + 2.6 * small(x + 13, y + 71);
    const block =
      bed.blocks.find((b) => {
        const s = wrap(u + b.slant * (v - bed.from) - b.from);
        return s < b.to - b.from;
      }) ?? bed.blocks[0];
    const width = block.to - block.from,
      along = wrap(u + block.slant * (v - bed.from) - block.from) / width;
    const side = Math.min(along, 1 - along) * width,
      lid = Math.min(up, 1 - up) * span;
    const slab = fracture(
      slabs,
      x + 9 * mid(x, y) + 4 * small(x, y),
      y + 9 * mid(x + 31, y + 17),
      0.55,
    );
    const chip = fracture(
      chips,
      x + 5 * small(x + 7, y),
      y + 5 * small(x + 53, y + 29),
      0.8,
    );
    // Stretches of the face are massive: the beds and joints run out in them.
    const layered = smooth(
      -0.62,
      0.12,
      wide(x, y) + 0.45 * mid(x + 140, y + 60),
    );
    const wear = 0.5 + 0.5 * wide(x + 77, y + 200);
    const open = 2 + 2.4 * wear + 1.5 * small(x, y);
    const parting = smooth(0, open * 1.1, lid),
      upright = smooth(0, open, side);
    const jointed =
      1 -
      layered * (1 - Math.min(0.35 + 0.65 * upright, 0.15 + 0.85 * parting));
    const cut =
      1 - (0.2 + 0.5 * wear) * (1 - smooth(0, 3 + 1.4 * mid(x, y), slab.gap));
    joint[y * n + x] = jointed * cut;
    // The head of a bed overhangs the weathered parting below the next one.
    height[y * n + x] =
      layered *
        (13 * bed.proud +
          11 * block.proud +
          12 * block.lean * (along - 0.5) +
          9 * block.nod * (up - 0.5)) +
      slab.face +
      (0.5 + 0.5 * wear) * chip.face +
      7 * (jointed - 1) +
      5 * (cut - 1) +
      5 * wide(x, y) +
      4.6 * mid(x, y) +
      2.1 * small(x, y) +
      0.8 * fine(x, y) +
      0.36 * grit(x, y);
    const stain =
      smooth(0.05, 0.75, drip(x, y) + 0.35 * wide(x, y)) * smooth(0.1, 0.8, up);
    tone[y * n + x] =
      0.62 +
      (0.35 + 0.65 * layered) * (bed.tone + block.tone) +
      0.007 * slab.face +
      0.012 * chip.face +
      0.1 * wide(x + 200, y) +
      0.07 * mid(x, y + 90) +
      0.05 * small(x, y) +
      0.045 * fine(x, y) +
      0.03 * grit(x, y) -
      0.13 * stain;
  }

function blur(source, r) {
  let from = source;
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
    [1, 0],
    [0, 1],
  ]) {
    const to = new Float32Array(n * n);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        let sum = 0;
        for (let k = -r; k <= r; k++)
          sum += from[wrap(y + k * dy) * n + wrap(x + k * dx)];
        to[y * n + x] = sum / (2 * r + 1);
      }
    from = to;
  }
  return from;
}
const near = blur(height, 3),
  broad = blur(height, 11);

const byte = (v) => Math.max(1, Math.min(254, Math.round(255 * v)));
// PNG rows run downwards. Positive V climbs the face, so the last row is its foot.
const rows = Buffer.alloc(n * (1 + 4 * n));
for (let row = 0; row < n; row++) {
  const y = n - 1 - row;
  for (let x = 0; x < n; x++) {
    const i = y * n + x,
      o = row * (1 + 4 * n) + 1 + 4 * x;
    const across = height[y * n + wrap(x + 1)] - height[y * n + wrap(x - 1)];
    const climb = height[wrap(y + 1) * n + x] - height[wrap(y - 1) * n + x];
    const hollow =
      Math.max(0, near[i] - height[i]) * 0.075 +
      Math.max(0, broad[i] - height[i]) * 0.036;
    const light = Math.max(0.05, 1 - hollow - 0.42 * (1 - joint[i]));
    rows[o] = byte(tone[i] + 0.007 * (height[i] - broad[i]));
    rows[o + 1] = byte(light);
    rows[o + 2] = byte(0.5 + 0.075 * across);
    rows[o + 3] = byte(0.5 + 0.075 * climb);
  }
}
// The Paeth filter halves the size of noisy pigment.
function paeth(data) {
  const line = 1 + 4 * n,
    out = Buffer.alloc(data.length);
  for (let r = 0; r < n; r++) {
    out[r * line] = 4;
    for (let k = 1; k < line; k++) {
      const a = k > 4 ? data[r * line + k - 4] : 0,
        b = r ? data[(r - 1) * line + k] : 0,
        c = k > 4 && r ? data[(r - 1) * line + k - 4] : 0;
      const p = a + b - c,
        pa = Math.abs(p - a),
        pb = Math.abs(p - b),
        pc = Math.abs(p - c);
      out[r * line + k] =
        data[r * line + k] - (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
    }
  }
  return out;
}
const chunk = (type, body) => {
  const data = Buffer.concat([Buffer.from(type), body]),
    out = Buffer.alloc(body.length + 12);
  out.writeUInt32BE(body.length);
  data.copy(out, 4);
  out.writeUInt32BE(crc32(data), body.length + 8);
  return out;
};
const head = Buffer.alloc(13);
head.writeUInt32BE(n, 0);
head.writeUInt32BE(n, 4);
head.set([8, 6, 0, 0, 0], 8);
writeFileSync(
  new URL(
    "../../frontend/apps/ocean-lab/public/assets/world/cliff.png",
    import.meta.url,
  ),
  Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(paeth(rows), { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]),
);
