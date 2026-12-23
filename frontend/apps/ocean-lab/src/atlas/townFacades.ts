import {
  steps,
  batter,
  bayLight,
  traditions,
  roof,
  storeys,
  columns,
  lights,
  hasBay,
  opening,
  oriel,
} from './houseKit';
import { houseKit } from '../port/artHouses';
import type { Masonry } from '../port/masonry';
import type { quayKit } from '../port/artQuay';
import { arch, belfry, cupola, flag, iron, panel, timber, wallRungs } from './townArchitecture';
import type { House, Plan } from './town';
import { randomFor } from './townForm';
import { bare, coat } from './facadePaint';
import type { MarketGood } from '../port/district';
import { wares } from './townWares';
import { asleep, litRuns, litWindows, roofTone, washTone } from './townStyles';

type Quay = ReturnType<typeof quayKit>;

function shadeCloth(m: Masonry, span: number, cloth: number) {
  const count = 2 * Math.floor(span * 0.78) + 1;
  for (let i = 0; i < count; i++) {
    const color = i % 2 ? 0xf6e2b9 : cloth;
    const a = span * (i / count - 0.5),
      b = a + span / count;
    const fold = (x: number, t: number): [number, number, number] => [
      x,
      3.54 - 0.89 * t - 0.13 * Math.sin(t * Math.PI) - 0.1 * Math.cos((Math.PI * x) / span),
      -0.02 - t * 1.95,
    ];
    for (let k = 0; k < 3; k++) {
      const t = k / 3,
        u = (k + 1) / 3;
      m.face(color, fold(a, u), fold(b, u), fold(b, t), fold(a, t), 0.88 + k * 0.08);
    }
    const tip = (x: number, d: number): [number, number, number] => [x, fold(x, 1)[1] - d, -1.98];
    const center = (a + b) / 2;
    m.face(color, tip(a, 0.19), tip(center, 0.28), tip(center, 0), tip(a, 0));
    m.face(color, tip(center, 0.28), tip(b, 0.19), tip(b, 0), tip(center, 0));
  }
  for (const s of [-1, 1]) {
    const x = s * span * 0.48;
    m.box(timber, x, 1.52, -0.65, 0.12, 3.04, 0.12);
    m.face(timber, [x, 1.87, -0.65], [x, 2.52, -1.87], [x, 2.59, -1.84], [x, 2.02, -0.65]);
  }
}

function counter(m: Masonry, quay: Quay, h: House, random: () => number, stock: MarketGood[]) {
  const { use, width: w } = h;
  for (const dir of [-1, 1]) {
    const x = dir * (w / 2 - 1.11);
    if (use === 'shipyard') {
      m.box(timber, x, 1.91, -0.52, 0.25, 3.82, 0.24);
      m.box(timber, x, 3.68, -1.55, 0.21, 0.23, 3.4);
      m.face(timber, [x, 1.9, -0.5], [x, 3.59, -2.36], [x, 3.59, -2.08], [x, 2.25, -0.5]);
      m.turn(
        iron,
        x,
        -2.9,
        [
          [2.6, 0.05],
          [3.57, 0.05],
        ],
        6,
      );
      m.turn(
        timber,
        x,
        -2.9,
        [
          [2.44, 0.1],
          [2.65, 0.17],
          [2.78, 0.04],
        ],
        8,
      );
      for (let j = 0; j < 4; j++)
        m.box(timber, x - dir * 0.52, j * 0.17 + 0.09, -0.33, 1.02, 0.16, 0.54, 0.8 + random() * 0.43);
      continue;
    }
    if (use === 'market' || use === 'tavern') {
      m.box(timber, x, 0.39, -0.48, 1.48, 0.78, 0.71);
      m.box(0xc39561, x, 0.8, -0.48, 1.57, 0.16, 0.75);
      for (let j = 0; j < 3; j++) m.box(0xc28b51, x, 0.15 + j * 0.24, -0.85, 1.46, 0.18, 0.07);
      for (const side of [-1, 1]) m.box(timber, x + side * 0.65, 0.44, -0.88, 0.08, 0.81, 0.09);
      const good = stock[dir === 1 ? 0 : stock.length - 1];
      if (use === 'market' && good) {
        wares(m, good, x);
      } else if (use === 'market') {
        for (let i = 0; i < 19; i++)
          m.turn(
            dir === 1 ? 0x8caa52 : 0xf59a23,
            x + 1.23 * (random() - 0.5),
            -0.19 - random() * 0.56,
            [
              [0.86, 0.08],
              [0.98, 0.133],
              [1.055, 0.092],
              [1.1, 0],
            ],
            6,
            0.85 + random() * 0.34,
          );
      } else {
        for (let i = 0; i < 5; i++) {
          const u = x - 0.54 + i * 0.25;
          m.turn(
            i % 2 ? 0x46562f : 0x9b4835,
            u,
            -0.46,
            [
              [0.87, 0.09],
              [1.17, 0.1],
              [1.26, 0.045],
              [1.38, 0.039],
              [1.38, 0],
            ],
            7,
          );
          m.turn(
            0xb69b60,
            u,
            -0.46,
            [
              [1.31, 0.046],
              [1.36, 0.046],
            ],
            7,
          );
        }
      }
    } else if (use === 'inventory') {
      quay.barrel(x - 0.39, 0, -0.48);
      quay.barrel(x + 0.39, 0, -0.48);
      quay.barrel(x, 0.94, -0.48);
    } else {
      m.turn(
        0xb66343,
        x,
        -0.47,
        [
          [0, 0.2],
          [0.42, 0.35],
          [0.66, 0.26],
          [0.7, 0.32],
          [0.78, 0.29],
          [0.78, 0],
        ],
        10,
      );
      quay.leaves(x, 0.92, -0.47, 0.29, 0.45, 0x597430, 60);
      quay.leaves(x, 1.26, -0.47, 0.28, 0.28, 0xcc4044, 45);
    }
  }
}

function balcony(m: Masonry, quay: Quay, width: number, trim: number, detail: boolean) {
  const half = width / 2;
  m.box(trim, 0, 3.8, -0.55, width, 0.18, 1.2);
  m.box(iron, 0, 4.62, -1.08, width, 0.08, 0.085);
  if (!detail) return;
  for (const side of [-1, 1]) {
    m.box(iron, side * half, 4.62, -0.56, 0.08, 0.08, 1.1);
    m.box(trim, side * half, 4.2, -1.08, 0.18, 0.95, 0.16);
  }
  const count = Math.floor(width / 0.18);
  for (let i = 1; i < count; i++) m.box(iron, (i / count - 0.5) * width, 4.26, -1.08, 0.033, 0.8, 0.038);
  for (const s of [-1, 1]) {
    const u = s * half * 0.67;
    m.box(0xb65a35, u, 4.03, -1.18, 0.93, 0.28, 0.29);
    quay.leaves(u, 4.24, -1.2, 0.56, 0.24, 0x405e25, 112);
    quay.leaves(u, 4.39, -1.22, 0.42, 0.19, 0xc53349, 92);
  }
}

function colours(m: Masonry, x: number, y: number, cloth: number) {
  m.box(timber, x, y, -0.58, 0.095, 0.095, 1.31);
  m.box(timber, x, y, -1.16, 1.13, 0.08, 0.08);
  panel(m, cloth, x, y - 1.88, -1.15, 0.95, 1.88);
  for (const side of [-1, 1]) panel(m, 0xf8ce77, x + side * 0.38, y - 1.88, -1.178, 0.057, 1.87);
  m.face(0xf4bf56, [x, y - 1.45, -1.18], [x + 0.26, y - 0.87, -1.18], [x, y - 0.3, -1.18], [x - 0.26, y - 0.87, -1.18]);
}

export function streetBuildings(m: Masonry, glass: Masonry, quay: Quay, plan: Plan, detail: boolean) {
  const { palette: p } = plan;
  const lampSites: [number, number][] = [];
  for (const h of plan.houses) {
    const random = randomFor(h.seed);
    const { width: w, depth: d } = h;
    const t = traditions[plan.style],
      r = h.seed / 4294967296;
    const original = Math.floor(h.height / 3.1),
      floors = h.use === 'chapel' ? original : Math.max(2, storeys(t, original));
    const top = h.height + 3.1 * (floors - original);
    const projected = hasBay(t, r) && h.use !== 'chapel';
    const { door, windowAt } = houseKit(m, random, false);

    const bays = columns(t, Math.max(2, Math.floor(w / 2.65)));
    const radius = Math.min(w, d) * 0.4;
    const tiles = roofTone(p, plan.streets.seed, h.x, h.z);
    m.place(h.x, h.z, 0, () => {
      // Up close one house in five still shows the masonry that the others hide under plaster.
      if (detail && r > 0.2) m.coat = coat.plaster;
      m.walls(h.paint, 0, d / 2, w, d, wallRungs(0, top, !h.flat), washTone(plan.streets.seed, h.x, h.z));
      m.coat = bare;
      m.box(p.slate, 0, 0.38, d / 2, w + 0.13, 0.76, d + 0.13);
      m.box(p.stone, 0, 0.77, d / 2, w + 0.22, 0.11, d + 0.22, 0.77);
      m.box(p.stone, 0, top - 0.19, d / 2, w + 0.39, 0.26, d + 0.37);
      if (h.use !== 'chapel') {
        m.place(0, d / 2, 0, () => roof(m, t, p, h.paint, tiles, w, d, top, h.flat, r, 1, 0, detail));
        if (t.crown === 'wind') batter(m, h.paint, w, d, 0, top);
        if (h.flat) {
          for (const z of [0, d]) m.box(h.paint, 0, top + 0.51, z, w, 0.73, 0.23);
          for (const dir of [-1, 1]) m.box(h.paint, (dir * w) / 2, top + 0.51, d / 2, 0.22, 0.73, d);
        } else if (detail) {
          const e = t.bay === 'timber' ? 0.65 : 0.28;
          m.box(timber, 0, top - 0.12, d / 2, w + 2 * e, 0.21, d + 2 * e, 0.8);
        }
      }
      if (h.use === 'chapel') {
        const civic = plan.streets.civic;
        if (civic === 'dome') cupola(m, p, 0, top, d / 2, radius, true);
        else if (civic === 'loggia') {
          const span = Math.min(d, w) / 2;
          m.box(p.stone, 0, top + 1.14, d / 2, w * 0.85, 2.28, span);
          for (const s of [-1, 0, 1])
            arch(m, s * w * 0.26, top + 0.55, d / 2 - span / 2 - 0.03, w * 0.086, 0.65, p.stone, 7);
          flag(m, 0, top + 2.3, d / 2, 1.42, p.banner);
        } else
          belfry(m, p, 0, top, d / 2, Math.min(4.5, radius * 1.57), civic === 'tower' ? 7 : 9.2, civic === 'belfry');
      }
      if (h.gallery) {
        const count = w >= 11.6 ? 5 : 3;
        for (let k = 0; k < count; k++) {
          const x = w * ((k + 0.5) / count - 0.5);
          if (k !== (count - 1) / 2) arch(m, x, 0, -0.15, (w / count) * 0.35, 2.05, p.stone, detail ? 11 : 5);
        }
      } else {
        for (const s of [-1, 1]) {
          const x = s * (w / 2 - 0.34);
          if (detail) {
            for (let k = 0; k < 12; k++)
              m.box(p.stone, x, 0.26 + k * 0.54, -0.055, k % 2 ? 0.58 : 0.8, 0.49, 0.19, 0.86 + random() * 0.18);
          } else panel(m, p.stone, x, 0, -0.08, 0.55, top);
        }
      }
      if (detail) door(0, 0, h.use === 'inventory' ? 1.22 : 0.89);
      else arch(m, 0, 0, -0.14, 0.98, 1.95, p.stone, 5);
      if (h.awning) shadeCloth(m, Math.min(w - 0.61, 8.2), h.cloth);
      if (t.blue) {
        panel(m, p.shutter, 0, 0, -0.3, 1.71, 2.1);
        for (const side of [-1, 1]) {
          panel(m, iron, side * 0.02, 0, -0.31, 0.036, 2.1);
          for (let i = 0; i < 8; i++)
            for (const u of [0.14, 0.69]) panel(m, 0xdeaf5b, side * u, 0.14 + 0.26 * i, -0.33, 0.06, 0.062);
        }
      }
      if (projected) oriel(m, t, p, h.paint, w, 3.71, top, r, detail);
      for (let floor = 1; floor < floors; floor++) {
        if (projected && (floor === 1 || t.bay === 'timber' || t.bay === 'casbah')) continue;
        const y = 0.91 + floor * 3.1;
        if (detail && floor === 1 && t.windows === 'shutters') {
          for (let i = 0; i < bays; i++) windowAt(opening(t, w, bays, i), y + 0.78, 0, p.shutter);
        } else lights(m, t, p, w, bays, y, floor === floors - 1, detail);
      }
      if (!projected && (h.balcony || t.windows === 'wood' || t.windows === 'corbels')) {
        const trim = t.windows === 'wood' ? timber : p.stone;
        balcony(m, quay, w * 0.65, trim, detail);
        if (t.windows === 'corbels')
          for (const s of [-1, 0, 1]) {
            const u = s * w * 0.24;
            for (let j = 0; j < 3; j++)
              m.box(trim, u, 3.18 + j * 0.21, -0.18 - j * 0.15, 0.27 + 0.1 * j, 0.21, 0.4 + j * 0.31, 0.8 + j * 0.08);
          }
      } else if (t.stairs && !h.use && !h.awning) {
        steps(m, h.paint, p.shutter, w, 0);
      }
      if (detail && !projected && !h.use && r < 0.36) {
        panel(m, timber, 0, 5.92, -0.55, w * 0.81, 0.04);
        for (let i = -2; i <= 2; i++)
          panel(
            m,
            i % 2 ? h.cloth : 0xfff0d0,
            i * w * 0.139,
            4.96 + 0.12 * Math.cos(i * 4),
            -0.56,
            w * 0.12,
            0.97 - 0.12 * Math.cos(i * 4),
          );
      }
      if (h.use) colours(m, w / 2 - 0.73, 6.11, h.cloth);
      for (let side = 1; side < 4; side++) {
        const back = side === 2;
        const span = back ? w : d;
        const count = t.sparse ? 1 : Math.max(1, Math.floor(span / 3.1));
        m.place(back ? 0 : side === 1 ? -w / 2 : w / 2, back ? d : d / 2, (side * Math.PI) / 2, () => {
          for (let floor = 0; floor < floors; floor++) {
            for (let i = 0; i < count; i++) {
              const x = span * ((i + 0.5) / count - 0.5),
                y = 1.69 + floor * 3.1;
              if (!floor && back && i === Math.floor(count / 2)) {
                if (detail) door(x, 0, 0.7);
                else panel(m, timber, x, 0, -0.13, 1.44, 2.55);
                continue;
              }
              if (t.sparse) {
                if (floor) panel(m, t.blue ? p.shutter : iron, x, y - 0.41, -0.11, 0.61, 0.85);
                continue;
              }
              panel(m, 0x2a3535, x, y - 0.72, -0.11, 1.02, 1.44);
              if (!detail) continue;
              m.box(p.stone, x, y - 0.79, -0.09, 1.31, 0.18, 0.37);
              for (const s of [-1, 1]) {
                panel(m, p.shutter, x + s * 0.72, y - 0.72, -0.13, 0.4, 1.44);
                for (const v of [-0.46, 0.46]) panel(m, iron, x + s * 0.72, y + v, -0.14, 0.4, 0.056);
              }
              panel(m, timber, x, y - 0.72, -0.15, 0.07, 1.44);
              panel(m, timber, x, y + 0.19, -0.16, 1.02, 0.083);
            }
          }
        });
      }
      if (detail) {
        counter(m, quay, h, random, plan.wares ?? (plan.market ? [plan.market.good] : []));
        if (!h.gallery) {
          const side = h.seed % 2 ? 1 : -1;
          for (let i = 0; i < 28; i++) {
            const t = random();
            quay.leaves(
              side * (w * 0.48 - t * t * 1.2 + (random() - 0.5) * 0.55),
              2.1 + t * 3.91,
              -0.28,
              0.36,
              0.45,
              random() < 0.31 ? 0xb93057 : 0x51752d,
              28,
            );
          }
        }
      }
    });
    for (const dir of [-1, 1]) {
      const x = h.x + dir * Math.min(2.16, w * 0.28),
        z = h.z - 0.75;
      lampSites.push([x, z]);
      m.box(iron, x, 2.51, z + 0.35, 0.09, 0.08, 0.85);
      m.turn(
        iron,
        x,
        z,
        [
          [2.2, 0.19],
          [2.34, 0.051],
          [2.51, 0.037],
        ],
        6,
      );
      glass.turn(
        0xf7b74a,
        x,
        z,
        [
          [1.92, 0.12],
          [2.2, 0.17],
        ],
        6,
      );
      m.turn(
        0xb9a57c,
        x,
        z,
        [
          [1.92, 0.116],
          [2.2, 0.166],
        ],
        6,
      );
      for (let i = 0; i < 6; i++)
        m.place(x, z, (i * Math.PI) / 3, () => {
          m.face(iron, [0.111, 1.91, -0.021], [0.111, 1.91, 0.021], [0.182, 2.22, 0.021], [0.182, 2.22, -0.021]);
        });
      m.turn(
        iron,
        x,
        z,
        [
          [1.82, 0.042],
          [1.92, 0.15],
          [1.94, 0],
        ],
        6,
      );
    }
    // Every third bay used to stay dark. A lit house now shows a run of neighbouring
    // bays, never more of them than it showed before, and some houses stay dark.
    const lit = (floor: number, bay: number) => {
      const x = h.x + opening(t, w, bays, bay);
      for (const side of [-1, 1])
        panel(
          glass,
          0xffdb88,
          x + side * (t.sparse ? 0.13 : 0.19),
          (t.sparse ? 1.33 : 1.08) + 3.1 * floor,
          h.z - 0.251,
          t.sparse ? 0.21 : 0.28,
          floor > 1 && !t.sparse ? 1.1 : 0.69,
        );
    };
    for (const [, bay] of litWindows(plan.streets.seed, h.x, h.z, 1, bays, bays - Math.ceil(bays / 3))) {
      if (projected) glass.place(h.x, h.z, 0, () => bayLight(glass, t, w, 3.71, bay, 0xffdb88));
      else lit(1, bay);
    }
    if (projected || asleep(plan.streets.seed, h.x, h.z)) continue;
    for (let floor = 2; floor < floors; floor++)
      litRuns(plan.streets.seed, h.x, h.z, floor, bays).forEach((on, bay) => on && lit(floor, bay));
  }
  return lampSites;
}
