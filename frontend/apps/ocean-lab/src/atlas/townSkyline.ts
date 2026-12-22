import { tau, type Masonry } from '../port/masonry';
import { arch, bankRungs, belfry, cupola, cypress, flag, iron, panel, tiledRoof, wallRungs } from './townArchitecture';
import type { Plan } from './town';
import { randomFor } from './townForm';
import { bankTone, litRuns, litWindows, occlusion, roofTone, sightline, washTone } from './townStyles';
import { harbourGate, hillside, ramparts } from './townHarbour';
import { waterfrontFront } from './townFronts';

function bastion(m: Masonry, plan: Plan, x: number, z: number, r: number, h: number) {
  const { stone, slate, banner, copper } = plan.palette;
  // The battered drum: shaded at the waterline and under the corbelled gallery.
  const lip = h * 0.68,
    batter = (height: number) => r * (1.17 - (0.27 * (height + 3)) / (lip + 3));
  m.turn(
    stone,
    x,
    z,
    [
      [-3, r * 1.17],
      [occlusion.footHeight, batter(occlusion.footHeight)],
      [lip - occlusion.eaveDepth, batter(lip - occlusion.eaveDepth)],
      [lip, r * 0.9],
      [h * 0.72, r],
      [h, r],
      [h, 0],
    ],
    20,
    0.87,
    [occlusion.foot, 1, 1, occlusion.eave, 1, 1, 1],
  );
  for (const height of [0.27, h * 0.7, h - 0.1])
    m.turn(
      slate,
      x,
      z,
      [
        [height, r * 1.04],
        [height + 0.29, r * 1.04],
        [height + 0.29, r * 0.91],
      ],
      20,
    );
  for (let i = 0; i < 16; i++)
    m.place(x, z, (i * tau) / 16, () => {
      m.box(stone, 0, h + 0.52, -r * 0.93, r * 0.22, 1.05, r * 0.17);
      if (!(i % 2)) panel(m, iron, 0, h * 0.42, -r * 1.005, 0.38, 1.7);
    });
  const a = r * 0.49;
  m.turn(
    stone,
    x,
    z,
    [
      [h, a],
      [h + 3, a],
      [h + 3, a * 1.07],
      [h + 3.3, a * 1.07],
      [h + 3.3, 0],
    ],
    12,
  );
  for (let i = 0; i < 8; i++) m.place(x, z, (i * tau) / 8, () => panel(m, iron, 0, h + 0.9, -a - 0.05, 0.82, 1.7));
  m.turn(
    copper,
    x,
    z,
    [
      [h + 3.3, a * 1.08],
      [h + 4.4, a * 0.88],
      [h + 5.4, a * 0.34],
      [h + 5.6, 0],
    ],
    12,
  );
  flag(m, x, h + 5.6, z, 1.58, banner);
}

function customsHouse(
  m: Masonry,
  glass: Masonry,
  plan: Plan,
  x: number,
  z: number,
  width: number,
  level: number,
  random: () => number,
) {
  const p = plan.palette;
  const floors = plan.rank === 1 ? 3 : 2;
  const h = floors * 3.35 + 0.8;
  const w = Math.min(width, 38);
  const bays = Math.floor(w / 3.36);
  const depth = 10.4;
  const tiled = p.flatRoof <= 0.38;
  m.walls(p.stone, x, z + depth / 2, w, depth, wallRungs(level, level + h, tiled));
  m.box(p.slate, x, level + 0.37, z + depth / 2, w + 0.28, 0.74, depth + 0.21);
  m.box(p.stone, x, level + 4.3, z + depth / 2, w + 0.48, 0.23, depth + 0.49);
  // Lit by the room. Each window used to take its own draw from the town's sequence: the
  // draw is kept, so everything built after this front stays as it was.
  const rooms = Array.from({ length: floors }, (_, n) => litRuns(plan.streets.seed, x, z, n, bays));
  for (let i = 0; i < bays; i++) {
    const u = x + w * ((i + 0.5) / bays - 0.5);
    arch(m, u, level, -0.23 + z, (w / bays) * 0.38, 2.52, p.stone, 5);
    for (let n = 1; n < floors; n++) {
      const y = level + 1.62 + n * 3.35;
      panel(m, p.shutter, u, y, z - 0.08, 1.86, 1.96);
      panel(m, iron, u, y, z - 0.15, 1.24, 2.07);
      random();
      if (rooms[n]![i]) panel(glass, 0xffdb94, u, y + 0.12, z - 0.22, 1.07, 1.52);
      m.box(p.stone, u, y, z - 0.21, 1.6, 0.21, 0.48);
    }
    if (i % 3 === 0) {
      panel(m, p.banner, u + 1.33, level + 3.23, z - 0.41, 0.94, 3.98);
      panel(m, 0xf5c772, u + 1.33, level + 3.44, z - 0.46, 0.97, 0.22);
    }
  }
  if (!tiled) m.box(p.stone, x, h + level, z + depth / 2, w + 0.72, 0.58, depth + 0.86);
  else m.place(x, z, 0, () => tiledRoof(m, w, depth, h + level, roofTone(p, plan.streets.seed, x, z), false));
  if (plan.rank === 1 && x * plan.jetty > 0)
    cupola(m, p, x, level + h + (p.flatRoof > 0.38 ? 0.2 : 1.39), z + depth / 2, 4.52, true);
  else if (plan.rank <= 2) flag(m, x, level + h + (p.flatRoof > 0.38 ? 0.2 : 2.61), z + depth / 2, 1.34, p.banner);
}

function terraceHouse(
  m: Masonry,
  glass: Masonry,
  plan: Plan,
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  random: () => number,
) {
  const p = plan.palette;
  const floors = 2 + Math.floor(random() * (plan.rank < 3 ? 3 : 2));
  const top = y + 3.02 * floors + random();
  const wall = p.plaster[Math.floor(random() * p.plaster.length)]!;
  const tone = (0.83 + random() * 0.22) * washTone(plan.streets.seed, x, z);
  const yaw = (random() - 0.5) * 0.18;
  m.place(x, z, yaw, () => {
    const flat = random() < p.flatRoof;
    m.walls(wall, 0, d / 2, w, d, wallRungs(y, top, !flat), tone);
    m.box(p.slate, 0, y + 0.43, d / 2, w + 0.14, 0.86, d + 0.12);
    m.box(p.stone, 0, top - 0.27, d / 2, w + 0.26, 0.26, d + 0.37);
    if (flat) {
      m.box(p.stone, 0, top, d / 2, w + 0.42, 0.4, d + 0.43);
      m.box(wall, w * 0.21, top + 0.96, d * 0.58, w * 0.42, 1.93, d * 0.43, tone);
      m.box(p.stone, w * 0.21, top + 1.97, d * 0.58, w * 0.44, 0.18, d * 0.47);
    } else {
      tiledRoof(m, w, d, top, roofTone(p, plan.streets.seed, x, z), false);
      if (random() < 0.5) m.box(wall, w * 0.27, top + 1.11, d * 0.68, 0.83, 4.02, 0.96, tone);
    }
    for (let side = 0; side < 4; side++) {
      const span = side % 2 ? d : w;
      m.place(
        side === 1 ? -w / 2 : side === 3 ? w / 2 : 0,
        side === 2 ? d : side ? d / 2 : 0,
        (side * Math.PI) / 2,
        () => {
          for (let i = 0; i < floors; i++) {
            const elevation = y + 0.85 + i * 3.02;
            for (const j of [-1, 0, 1]) {
              const u = j * span * 0.31;
              panel(m, j % 2 ? p.shutter : iron, u, elevation, -0.12, span * 0.143, 1.62, 0.74);
              if (side === 0 && i !== 0) panel(m, p.stone, u, elevation - 0.2, -0.18, span * 0.188, 0.24);
            }
          }
        },
      );
    }
  });
  // One draw a floor used to light a single window on each. Keep the draws: every house
  // after this one then keeps its height, colour and roof.
  for (let i = 0; i < floors; i++) random();
  glass.place(x, z, yaw, () => {
    for (const [floor, column] of litWindows(plan.streets.seed, x, z, floors, 3, floors))
      panel(glass, 0xffc478, (column - 1) * w * 0.31, y + 0.99 + floor * 3.02, -0.22, 0.91, 1.23);
  });
}

/** Where one side of a terrace row opens into sightline lanes. A row of `lots`, each `span`
 * metres wide, begins `start` metres from the stair. `after` is the lot whose outer edge
 * becomes the middle of a lane, `at` that edge's distance from the stair and `tree` how far
 * back in the lane a cypress would stand, from 0 to 1. `below` holds the `at` of the lanes
 * in the row beneath: this row keeps clear of them when it can. */
export function rowLanes(random: () => number, lots: number, span: number, start: number, below: readonly number[]) {
  const open: { after: number; width: number; at: number; tree: number }[] = [];
  const count = lots < sightline.lots ? 0 : Math.floor((lots + 1) / sightline.every);
  for (let lane = 0; lane < count; lane++) {
    // Each lane has its own stretch of the row, and no house gives way on both sides.
    const from = Math.floor((lane * (lots - 1)) / count),
      to = Math.floor(((lane + 1) * (lots - 1)) / count);
    const stretch = Array.from({ length: to - from }, (_, i) => from + i).filter((i) =>
      open.every((other) => i - other.after > 1),
    );
    const clear = stretch.filter((i) =>
      below.every((at) => Math.abs(start + span * (i + 1) - at) >= sightline.stagger),
    );
    const pick = random(),
      width = sightline.min + random() * (sightline.max - sightline.min),
      tree = random();
    const choice = clear.length ? clear : stretch;
    if (!choice.length) continue;
    const after = choice[Math.floor(pick * choice.length)]!;
    open.push({ after, width, at: start + span * (after + 1), tree });
  }
  return open;
}

function edgeWall(m: Masonry, plan: Plan, length: number, detail: boolean) {
  if (length < 0.24) return;
  const p = plan.palette;
  const height = 4.2;
  m.box(p.stone, 0, height / 2, 0.35, length, height, 0.65, 0.84);
  m.box(p.slate, 0, 0.33, 0.31, length, 0.67, 0.76);
  m.box(p.stone, 0, height, 0.25, length + 0.12, 0.34, 0.92);
  const n = Math.floor(length / 3.75);
  for (let i = 0; i < n; i++) {
    const x = length * ((i + 0.5) / n - 0.5);
    arch(m, x, 0, -0.11, 1.13, 2.17, p.stone, detail ? 9 : 3);
    panel(m, 0x63442b, x, 0, -0.13, 2.18, 2.09);
    if (!detail) continue;
    for (let j = -4; j <= 4; j++) panel(m, 0x7d5633, x + j * 0.24, 0, -0.15, 0.21, 2.11, 0.79 + 0.19 * Math.sin(i + j));
    for (const y of [0.35, 1.72]) panel(m, iron, x, y, -0.18, 2.07, 0.11);
  }
}

export function skyline(m: Masonry, glass: Masonry, plan: Plan, detail = true) {
  const { halfWidth, rank, streets, palette: p } = plan;
  const random = randomFor(streets.seed ^ 0x62726964);
  const hillSide = plan.jetty > 0 ? -1 : 1;
  const hall = hillSide * (halfWidth - 21);
  const hillRow = plan.terraces - 2;
  const hill = streets.name === 'hill';
  const gate = streets.name === 'gate';
  const { canal } = streets;
  if (canal) {
    // Keep a gap through to the basin water, including under both bridge decks.
    for (const dir of [-1, 1]) {
      const width = halfWidth - dir * canal.x - canal.width / 2;
      m.box(p.paving, dir * (halfWidth - width / 2), -1.62, 17, width, 3.18, 44);
    }
    m.box(p.paving, canal.x, -1.62, 33, canal.width, 3.18, 12);
  } else m.box(p.paving, 0, -1.62, 17, halfWidth * 2, 3.18, 44);
  for (const dir of [-1, 1]) {
    m.place(dir * 31.95, 11, (dir * Math.PI) / 2, () => edgeWall(m, plan, 31.6, detail));
    const support = dir * (halfWidth - 8);
    if (rank < 4) {
      const gap = Math.min(38, halfWidth - 50);
      const front = plan.fronts?.[dir < 0 ? 0 : 1];
      if (gate || front === 'rampart') {
        ramparts(m, plan, dir, gap);
        bastion(m, plan, dir * (34 + gap - 0.44), 2.06, 4.52, 10.76);
      } else if (front && front !== 'customs') waterfrontFront(m, glass, plan, front, dir * (34 + gap / 2), detail);
      else customsHouse(m, glass, plan, dir * (34 + gap / 2), 1.3 + random() * 3, gap, 0, random);
      if (rank === 1) {
        const x = dir * (halfWidth - 25);
        terraceHouse(m, glass, plan, x, 0, 1.31, 13, 9, random);
        if (front === 'garden' || front === 'mills' || front === 'souk' || front === 'stoa')
          cypress(m, x, 0, 13.96, 12 + random() * 5, 0.88);
        else belfry(m, p, x, 0, 13.96, 4.64, 19 + random() * 10, plan.style !== 'courtyard' && dir === hillSide);
      }
      if (dir === Math.sign(plan.jetty) || rank === 1) bastion(m, plan, support, 1.3, 6.12, 7.8 + random() * 2);
      else belfry(m, p, support, 0, 4.4, 4.84, 15, false);
    } else {
      terraceHouse(m, glass, plan, dir * 41, 0, 2.42, 10, 8, random);
    }
    for (let x = 39; x < halfWidth - 5; x += 12) {
      terraceHouse(m, glass, plan, dir * x, 0, 17 + random() * 3, 9 + random() * 1.7, 9, random);
      cypress(m, dir * (x + 5.31), 0, 15 + random() * 10, 7 + random() * 7, 0.84 + random() * 0.28);
    }
  }
  const laneRandom = randomFor(streets.seed ^ 0x6c616e65);
  let lanesBelow: Record<number, number[]> = { [-1]: [], 1: [] };
  let begin = -32;
  for (const h of plan.houses.filter((h) => h.z + h.depth > 26.9).sort((a, b) => a.x - b.x)) {
    const end = h.x - h.width / 2;
    if ((hill || gate) && begin < 0 && end > 0) {
      const gap = hill ? 3.6 : 8.2;
      m.place((begin - gap) / 2, 26.94, 0, () => edgeWall(m, plan, -gap - begin, detail));
      m.place((end + gap) / 2, 26.94, 0, () => edgeWall(m, plan, end - gap, detail));
      if (hill) hillside(m, plan, detail);
      else harbourGate(m, plan);
    } else m.place((begin + end) / 2, 26.94, 0, () => edgeWall(m, plan, end - begin, detail));
    begin = h.x + h.width / 2;
  }
  m.place((begin + 32) / 2, 26.94, 0, () => edgeWall(m, plan, 32 - begin, detail));
  for (let row = 0; row < plan.terraces; row++) {
    const front = 34 + row * 14;
    const height = plan.rise * (row + 1);
    const width = halfWidth - row * 3;
    // Keep the fixed landmark's base clear, then resume the climbing streets behind it.
    const center = plan.landmark && front < (hill ? 62 : 85) ? 34 : 5;
    const lanesAbove: Record<number, number[]> = { [-1]: [], 1: [] };
    for (const dir of [-1, 1]) {
      const shelf = width - center;
      const rungs = bankRungs(-3.2, plan.rise * row, height - 0.52);
      m.walls(bankTone(p), dir * (center + shelf / 2), front + 7, shelf, 14, rungs);
      m.box(p.paving, dir * (center + shelf / 2), height - 0.26, front + 7, shelf, 0.52, 14);
      const n = Math.max(1, Math.floor(shelf / 11));
      const span = shelf / n;
      const lanes = rowLanes(laneRandom, n, span, center, lanesBelow[dir]!);
      lanesAbove[dir] = lanes.map((lane) => lane.at);
      for (let i = 0; i < n; i++) {
        const x = dir * (center + span * (i + 0.5));
        if (rank < 4 && row === hillRow && Math.abs(x - hall - hillSide * 2.4) < span / 2 + 10.1) continue;
        const spacing = random() * 1.85 + 1.1;
        // A lane takes half its width from the house on either side of it. Both stay in
        // their lots and only draw back from the shared edge: no house is added or removed.
        const outer = lanes.find((lane) => lane.after === i),
          inner = lanes.find((lane) => lane.after === i - 1);
        const give = (lane?: { width: number }) => (lane ? (lane.width - spacing) / 2 : 0);
        terraceHouse(
          m,
          glass,
          plan,
          x + (dir * (give(inner) - give(outer))) / 2,
          height,
          front + 1 + random() * 1.12,
          span - spacing - give(inner) - give(outer),
          8.5 + random(),
          random,
        );
        // The cypress at the corner of the house steps back into the lane.
        if (random() > 0.44)
          cypress(
            m,
            x + dir * span * (outer ? 0.5 : 0.43),
            height,
            front + (outer ? 2.6 + 4.2 * outer.tree : 0.65),
            7 + random() * 8,
            0.82 + random() * 0.29,
          );
      }
    }
    lanesBelow = lanesAbove;
    if (center === 5)
      for (let j = 0; j < 14; j++) {
        const top = height - (plan.rise * (13 - j)) / 14;
        m.box(p.stone, 0, top / 2 - 1.6, front + j + 0.5, 10, top + 3.2, 1, 0.75 + 0.2 * random());
      }
  }
  if (plan.landmark) {
    const front = hill ? 49 : 34;
    const z = (front + 90) / 2;
    m.walls(bankTone(p), 0, z, 68, 90 - front, bankRungs(-3.2, 0, plan.seat.y - 0.68));
    m.box(p.stone, 0, plan.seat.y - 0.34, z, 68.2, 0.68, 90.2 - front);
    if (!hill)
      for (let i = -3; i <= 3; i++)
        if (i !== 0) cypress(m, i * 9.68, plan.seat.y, 36.4, 6.5 + random() * 7, 0.86 + random() * 0.25);
  }
  if (rank < 4) {
    const z = 41 + hillRow * 14;
    const y = plan.rise * (plan.terraces - 1);
    m.walls(p.stone, hall, z, 15, 12, wallRungs(y, y + 14, false), 0.88);
    for (const level of [5.3, 10.1, 13.91]) m.box(p.stone, hall, y + level, z, 15.58, 0.45, 12.62);
    for (let i = -2; i <= 2; i++) {
      arch(m, hall + i * 2.91, y + 0.3, z - 6.08, 1.04, 3.3, p.stone, 5);
      arch(m, hall + i * 2.91, y + 6.05, z - 6.08, 0.79, 2.5, p.stone, 5);
      panel(m, p.shutter, hall + i * 2.91, y + 10.92, z - 6.08, 1.11, 1.8);
    }
    if (plan.fronts && (plan.harbour === 'fortified' || plan.style === 'riviera')) {
      m.place(hall, z - 6, 0, () => tiledRoof(m, 15, 12, y + 14.2, p.tiles, false));
      flag(m, hall, y + 17.18, z, 1.42, p.banner);
    } else cupola(m, p, hall, y + 14, z, 6, true);
    belfry(m, p, hall + hillSide * 10.46, y, z - 1.2, 4.7, 17.1 + random() * 5, plan.style !== 'courtyard');
  }
}

/** The isolated directory and walking scenes do not load a terrain tile.
 * Layer distant ridges behind the inland streets, leaving the basin open. */
export function hinterland(m: Masonry, plan: Plan) {
  const phase = plan.streets.seed % 61;
  const steep = plan.style === 'courtyard' ? 0.56 : Math.min(plan.rise / 2.45, 1.24);
  for (let ridge = 0; ridge < 3; ridge++) {
    const r = 171 + ridge * 72;
    const point = (i: number, base: boolean): [number, number, number] => {
      const a = (i - 64) * 0.025;
      const t = a + phase + 1.1 * ridge;
      const height =
        13 +
        ridge * 10 +
        Math.sin(t * 3.2) * 9 +
        Math.cos(t * 7.6) * 3.6 +
        Math.sin(t * 18) * 1.46 +
        0.85 * Math.sin(t * 49);
      return [r * Math.sin(a), base ? -4 : 3 + steep * height, 25 + r * Math.cos(a)];
    };
    const paint = ridge ? 0x7f9193 : plan.style === 'courtyard' ? 0xb19673 : 0x72815e;
    for (let i = 0; i < 128; i++)
      m.face(paint, point(i, true), point(i + 1, true), point(i + 1, false), point(i, false));
  }
  const random = randomFor(plan.streets.seed ^ 0x68696c6c);
  const n = plan.terraces * 4;
  for (let i = -n; i <= n; i++) {
    const x = i * 7.18;
    const z = 118 + random() * 11 - Math.max(0, Math.abs(x) - 95) * 0.45;
    const h = 4.5 + random() * 7 + plan.rise * 1.35;
    const p = plan.palette;
    m.box(p.plaster[Math.floor(random() * p.plaster.length)]!, x, h / 2 - 2, z, 7.23, h + 4, 7, 0.82);
    if (random() < p.flatRoof) m.box(p.stone, x, h, z, 7.65, 0.45, 7.7);
    else m.place(x, z - 3.5, 0, () => tiledRoof(m, 7.2, 7, h, roofTone(p, plan.streets.seed, x, z), false));
    for (const dir of [-1, 1]) panel(m, p.shutter, x + dir * 1.94, h - 2.5, z - 3.59, 1.26, 1.55);
  }
}
