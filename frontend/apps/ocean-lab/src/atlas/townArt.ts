import type { QualityPreset } from '@aos/contracts';
import { Masonry, tau } from '../port/masonry';
import type { Frontage } from '../port/district';
import { quayKit } from '../port/artQuay';
import type { Plan } from './town';
import { manners } from './regions';
import { randomFor } from './townForm';
import { tideCourse, weed } from './tideLine';
import { bare, coat, roofCoat, stoneCoat } from './facadePaint';
import { flag, iron, timber } from './townArchitecture';
import { streetBuildings } from './townFacades';
import { hinterland, skyline } from './townSkyline';
import { canalWorks } from './townCanal';
import { harbourWalls, slipway } from './townHarbour';
import { harbourLife, type QuayStage } from './quayLife';
import { portMoment } from './portMoments';
import { bustle, crisisQuay } from './crisis/crisisQuay';
import { Cast, cat, Glows, gull } from './townLife';

function paving(m: Masonry, plan: Plan) {
  const { streets, palette: p } = plan;
  const random = randomFor(streets.seed ^ 0x726f7365);
  const old = manners[plan.style].slabbedQuay;
  // Dark lime mortar in the joints, under the dressed surface.
  const { canal } = streets;
  const left = canal ? canal.x - canal.width / 2 : 33;
  const right = canal ? canal.x + canal.width / 2 : 33;
  const bed = (a: number, b: number) =>
    m.face(p.slate, [a, -0.015, -5], [b, -0.015, -5], [b, -0.015, 27.5], [a, -0.015, 27.5], 0.81);
  bed(-33, left);
  if (canal) bed(right, 33);
  for (let row = 0; row < 65; row++) {
    const z = -4.75 + row * 0.5;
    let x = -33 - (row % 2) * 0.43;
    while (x < 33) {
      const w = 0.67 + random() * 0.49;
      const center = x + w / 2;
      const kerb = z < -4.4 || row === 5 || row === 6;
      let distance = 3;
      for (const h of plan.houses)
        distance = Math.min(distance, Math.max(Math.abs(center - h.x) - h.width * 0.5, h.z - z, z - h.z - h.depth));
      for (const o of streets.obstacles) distance = Math.min(distance, Math.hypot(center - o.x, z - o.z) - o.r * 0.77);
      const shade = (0.89 + 0.19 * random()) * (0.62 + 0.38 * Math.min(1, Math.max(0, distance) / 2));
      const rib = old
        ? Math.abs(((center + 64 + z) % 8) - 4) < 0.46 || Math.abs(((center + 64 - z) % 8) - 4) < 0.46
        : row % 11 === 8;
      const paint = kerb ? p.slate : rib ? p.stone : p.paving;
      const a = x >= left ? Math.max(right, x + 0.008) : x + 0.008,
        b = x >= left ? x + w - 0.009 : Math.min(left, x + w - 0.009);
      const lo = z - 0.242,
        hi = z + 0.242;
      if (distance > -0.6 && b > a) m.face(paint, [a, 0, lo], [b, 0, lo], [b, 0, hi], [a, 0, hi], shade);
      x += w;
    }
  }
  const { x, z } = streets.fountain;
  const point = (i: number, r: number): [number, number, number] => [
    x + Math.cos((i * tau) / 32) * r,
    0.008,
    z + Math.sin((i * tau) / 32) * r,
  ];
  for (let i = 0; i < 32; i++) {
    m.face(i % 2 ? p.slate : p.stone, point(i, 1.35), point(i + 1, 1.35), point(i + 1, 2.4), point(i, 2.4));
    m.face(p.slate, point(i, 2.49), point(i + 1, 2.49), point(i + 1, 2.62), point(i, 2.62));
  }
}

/** From the sea the whole quay is two painted sheets of flagstones. */
function pavement(m: Masonry, { halfWidth, palette: p, streets: { canal } }: Plan) {
  m.coat = coat.flags;
  const gap = canal ? [canal.x - canal.width / 2, canal.x + canal.width / 2] : [0, 0];
  for (const [a, b] of [
    [-halfWidth, gap[0]!],
    [gap[1]!, halfWidth],
  ] as const)
    m.face(p.paving, [a, 0.02, -5], [b, 0.02, -5], [b, 0.02, 27.5], [a, 0.02, 27.5], 0.92);
  m.coat = bare;
}

export function lighter(m: Masonry, cloth: number, sail: boolean) {
  const point = (i: number, side: number, y: number, scale: number): [number, number, number] => {
    const t = i / 7 - 1;
    return [t * 4.86, y + 0.58 * t * t, side * (0.08 + 1.23 * (1 - t * t)) * scale];
  };
  for (let i = 0; i < 14; i++) {
    for (const dir of [-1, 1]) {
      const band = (y: number, h: number, scale: number, other: number, color: number) =>
        m.face(
          color,
          point(i, dir, y, scale),
          point(i + 1, dir, y, scale),
          point(i + 1, dir, h, other),
          point(i, dir, h, other),
        );
      band(-2.51, -0.89, 0.54, 1, timber);
      band(-0.88, -0.64, 1, 1.03, cloth);
      band(-0.64, -0.55, 1.03, 1.05, 0xf2cc81);
    }
    m.face(
      0x704526,
      point(i, -1, -0.87, 1),
      point(i + 1, -1, -0.87, 1),
      point(i + 1, 1, -0.87, 1),
      point(i, 1, -0.87, 1),
    );
  }
  for (const x of [-2, -1, 0, 1, 2]) m.box(timber, x, -0.63, 0, 0.38, 0.12, 2 * (1 - x * x * 0.022));
  if (!sail) return;
  m.box(timber, 0.31, 2.96, 0, 0.15, 7.56, 0.15);
  for (let i = 0; i < 7; i++) {
    const edge = (t: number, up: boolean): [number, number, number] => [
      -3.14 + 6.05 * t,
      up ? 0.65 + 6.03 * t : 0.65 - 0.9 * t,
      -0.69 * Math.sin(Math.PI * t),
    ];
    m.face(
      0xefd4a5,
      edge(i / 7, false),
      edge((i + 1) / 7, false),
      edge((i + 1) / 7, true),
      edge(i / 7, true),
      0.8 + i * 0.027,
    );
  }
  m.face(timber, [-3.14, 0.65, 0], [2.94, 6.69, 0], [2.88, 6.77, 0], [-3.2, 0.73, 0]);
  flag(m, 0.31, 6.56, 0, 0.46, cloth);
}

/** Cargo hoists by the warehouses, shelter over the market goods and a
 * signal mast at the fort. All fit on the same nine-metre landing. */
function pier(m: Masonry, x: number, random: () => number, plan: Plan) {
  const front: Frontage | undefined = plan.fronts?.[x < 0 ? 0 : 1];
  const p = plan.palette;
  m.place(x, 0, 0, () => {
    m.box(timber, 0, -0.51, -9.6, 7.2, 0.51, 9.3);
    for (let i = 0; i < 23; i++) m.box(0xae744a, 0, -0.15, -5.24 - 0.4 * i, 7.4, 0.22, 0.39, 0.82 + random() * 0.33);
    for (const s of [-1, 1]) {
      for (let j = 0; j < 4; j++)
        m.turn(
          timber,
          3.54 * s,
          -5 - j * 3.1,
          [
            [-2.8, 0.22],
            [0.68, 0.22],
            [0.68, 0],
          ],
          8,
        );
      for (let j = 0; j < 3; j++) {
        const z = -6.1 - j * 1.52;
        m.box(0xa37042, s * 2.35, 0.66, z, 1.61, 1.35, 1.4, 0.8 + random() * 0.4);
        for (const band of [-0.54, 0.54]) m.box(iron, s * 2.35 + band, 0.65, z, 0.11, 1.38, 1.43);
      }
    }
    if (front === 'souk' || front === 'garden' || front === 'han') {
      const cloth = front === 'garden' ? p.shutter : p.banner;
      for (const s of [-1, 1]) {
        for (const z of [-5.7, -12.1]) m.box(timber, s * 3.18, 1.88, z, 0.14, 3.8, 0.14);
        m.box(timber, s * 3.19, 3.65, -8.9, 0.26, 0.23, 7.36);
        const hem = (j: number, t: number): [number, number, number] => [
          s * t * 3.56,
          5.63 - 2.14 * t - 0.38 * Math.sin(t * Math.PI),
          -12.72 + j * 0.69,
        ];
        for (let i = 0; i < 11; i++)
          for (let j = 0; j < 4; j++)
            m.face(
              i % 2 ? 0xf9dfaa : cloth,
              hem(i, j / 4),
              hem(i + 1, j / 4),
              hem(i + 1, (j + 1) / 4),
              hem(i, (j + 1) / 4),
            );
      }
      for (const z of [-5.71, -12.12]) m.box(timber, 0, 2.8, z, 0.15, 5.61, 0.15);
      m.box(timber, 0, 5.59, -8.91, 0.23, 0.22, 7.83);
      return;
    }
    if (front === 'rampart' || front === 'mills' || front === 'stoa') {
      m.turn(
        p.stone,
        0,
        -10.9,
        [
          [0, 1.08],
          [0.41, 1.06],
          [0.55, 0.65],
          [1.55, 0.49],
          [1.72, 0.82],
          [1.86, 0.82],
          [1.86, 0],
        ],
        10,
      );
      m.box(timber, 0, 4.7, -10.9, 0.21, 6.03, 0.21);
      m.box(timber, 0, 6.56, -10.9, 4.6, 0.18, 0.18);
      for (const s of [-1, 1]) {
        m.face(iron, [s * 2.2, 6.6, -10.91], [0, 7.75, -10.91], [0, 7.69, -10.91], [s * 2.2, 6.54, -10.91]);
        m.face(
          s > 0 ? p.shutter : p.banner,
          [s * 2.06, 6.46, -10.95],
          [s * 0.52, 6.46, -10.95],
          [s * 0.57, 4.91, -11.19],
          [s * 2.1, 4.6, -11.25],
        );
      }
      flag(m, 0, 7.37, -10.9, 0.79, p.banner);
      return;
    }
    if (front === 'palazzo') {
      for (const s of [-1, 1])
        for (const z of [-6.6, -12.8]) {
          for (let j = 0; j < 8; j++) {
            const y = 0.74 * j - 0.08;
            m.turn(
              j % 2 ? p.banner : 0xffe6ad,
              3.28 * s,
              z,
              [
                [y, 0.24],
                [y + 0.74, 0.24],
              ],
              8,
            );
          }
          m.turn(
            0xecaf53,
            3.28 * s,
            z,
            [
              [5.83, 0.24],
              [6.06, 0.32],
              [6.41, 0.03],
            ],
            8,
          );
        }
      return;
    }
    m.turn(timber, 0, -10, [
      [0, 0.72],
      [0.96, 0.72],
      [1.08, 0.36],
      [9.6, 0.27],
      [9.6, 0],
    ]);
    m.box(timber, 0, 7.5, -12, 0.48, 0.46, 9);
    for (const sign of [-1, 1]) {
      m.face(
        0x98633b,
        [sign * 0.16, 3, -10],
        [sign * 0.16, 3.8, -10],
        [sign * 0.16, 7.55, -15],
        [sign * 0.16, 7.55, -16],
      );
      m.face(
        0x563821,
        [sign * 0.14, 9.58, -10],
        [sign * 0.14, 9.41, -10],
        [sign * 0.14, 7.35, -16],
        [sign * 0.14, 7.5, -16],
      );
    }
    m.box(iron, 0, 5.6, -15.86, 0.068, 3.7, 0.068);
    m.box(0xb88144, 0, 3, -15.86, 1.55, 1.55, 1.55);
    for (const dir of [-1, 1]) m.box(iron, dir * 0.49, 3, -15.86, 0.09, 1.59, 1.59);
  });
}

function workingQuay(m: Masonry, plan: Plan, detail: boolean) {
  const { palette: p, halfWidth, rank, jetty } = plan;
  const random = randomFor(plan.streets.seed ^ 0x70696572);
  const canal = plan.streets.canal;
  for (let x = 1 - halfWidth; x < halfWidth; x += 2) {
    if (canal && Math.abs(x - canal.x) < canal.width / 2) continue;
    // The sailing quay is raised 1.65 m above sea level. The second
    // course starts 43 cm above the water and carries the salt crust.
    m.box(p.paving, x, -0.3, -5.07, 1.99, 0.594, 0.41, 0.8 + random() * 0.3);
    tideCourse(m, p.paving, x, -0.92, -5.07, 1.99, 0.594, 0.41, 0.8 + random() * 0.3);
    m.box(weed, x, -1.54, -5.07, 1.99, 0.594, 0.41, 0.8 + random() * 0.3);
    if (Math.abs(x) > 32) m.box(p.stone, x, -0.04, -5.04, 1.99, 0.16, 0.63);
  }
  if (plan.harbour === 'beach') slipway(m, plan);
  else pier(m, jetty, random, plan);
  if (rank < 3) pier(m, -jetty * 1.58, random, plan);
  const sign = Math.sign(jetty);
  // On foot the harbour has its own boats: see `ashore`.
  for (let i = detail ? 6 : 0; i < 6 - rank; i++) {
    const x = i === 0 ? -sign * 25 : i === 1 ? sign * 41 : i === 2 ? -sign * 62 : i === 3 ? sign * 66 : -sign * 80;
    if (Math.abs(x) > halfWidth - 4) continue;
    m.place(x, -8.56 - random() * 1.14, random() * 0.56 - 0.28, () =>
      lighter(m, i % 2 ? p.shutter : p.banner, i % 3 !== 1),
    );
  }
  if (detail) paving(m, plan);
  else pavement(m, plan);
}

/** Height of the quay above the sea in the life of a harbour. The walk stands at zero. */
export const quayM = 1.65;

/** The boats, birds, porters and lamps of the sea view, round a captain on foot. */
function ashore(m: Masonry, glass: Masonry, plan: Plan) {
  const { rank, streets, halfWidth, palette, style, culture: country, trouble } = plan;
  const cast = new Cast(),
    glows = new Glows();
  const berth = { x: 0, z: 0, headingRad: 0, halfWidth, seed: streets.seed, country };
  const stage: QuayStage = {
    m,
    tiers: [m, m, m],
    glass,
    cast,
    glows,
    palette,
    center: berth,
    surface: () => quayM,
    seabed: (_, z) => (z > -5 ? 1 : -6),
    lamp: () => {},
  };
  const lower = (batch: Masonry, draw: () => void) => batch.place(0, 0, 0, draw, -quayM);
  lower(m, () =>
    lower(glass, () => {
      const busy = trouble ? { bustle: bustle[trouble] } : {};
      harbourLife(stage, { rank, country, style, ...busy }, berth, streets.canal, 38);
      if (trouble) crisisQuay(stage, berth, trouble, streets.canal, true);
      else portMoment(stage, streets.id, berth);
    }),
  );
  const random = randomFor(streets.seed ^ 0x63617473);
  const open = (x: number) => !streets.canal || Math.abs(x - streets.canal.x) > streets.canal.width / 2 + 0.6;
  for (let i = 0; i < 9; i++) {
    const x = 2 * Math.round(random() * 14 - 7) + (i % 2 ? 1 : -1) * 16 * random();
    const post = 2 * Math.round(x / 2);
    // None beside the gangway, where one would fill the first view of the town.
    if (post % 4 && Math.abs(post) > 5 && open(post))
      cast.add(i < 3 ? 0 : 1, 'stand', [post, quayM + 0.54, -4.87], random(), [0, 0, 0, 0], (figure) => gull(figure));
  }
  // A cat keeps an eye on every counter that sells something.
  for (const { use, x, z, width } of plan.houses)
    if (use === 'market' || use === 'tavern' || random() < 0.4)
      cast.add(
        1,
        'stand',
        [x + (random() < 0.5 ? -1 : 1) * (width / 2 - 2.3), quayM, z - 1.25],
        random(),
        [0, 0, 0, 0],
        (figure) => cat(figure, random()),
      );
  return { life: cast.pack(), glows: glows.pack() };
}

export function townArt(plan: Plan, quality: QualityPreset | 'sea') {
  const detail = quality !== 'sea';
  const m = new Masonry(),
    glass = new Masonry();
  const density = quality === 'high' ? 1 : quality === 'medium' ? 0.64 : quality === 'low' ? 0.29 : 0.035;
  const quay = quayKit(m, randomFor(plan.streets.seed ^ 0x6f6c6976), density);
  skyline(m, glass, plan, detail);
  harbourWalls(m, plan);
  workingQuay(m, plan, detail);
  if (detail) {
    hinterland(m, plan);
    quay.landing(plan.streets.canal);
  }
  if (plan.streets.canal) canalWorks(m, plan.streets.canal, plan.palette, detail);
  quay.fountain(plan.streets.fountain.x, plan.streets.fountain.z);
  for (const tree of plan.streets.trees) quay.olive(tree.x, tree.z);
  const sites = streetBuildings(m, glass, quay, plan, detail);
  const life = detail ? ashore(m, glass, plan) : undefined;
  m.clad(0, manners[plan.style].lime ? () => bare : stoneCoat, roofCoat);
  return { buildings: m.data('render'), lamps: glass.data('render'), sites, ...life };
}
