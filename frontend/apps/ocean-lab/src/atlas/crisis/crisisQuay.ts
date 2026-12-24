import type { Vec2 } from '@aos/contracts';
import { roll } from '../settlement';
import { coat } from '../facadePaint';
import { slab } from '../shoreArt';
import { timber } from '../townArchitecture';
import type { QuayStage } from '../quayLife';
import type { Stage } from './crisisRules';

/**
 * How a town in trouble looks from the sea and on foot (docs/town-crises.md#at-sea-and-ashore). It is
 * drawn into the batches every quay has, so a stage costs no draw call of its own. The outlines are
 * made to be told apart from a kilometre off: two tall masts with a great plain yellow
 * flag, a row of barred ones under columns of smoke, garlands and streamers across the front, or long
 * white-edged black cloth hung straight down.
 */
const { cos, max, min, PI, sin } = Math;
const yellow = 0xf2c230;
const mourning = 0x2b2430;

/** How full the quay is of people, boats and ships beside an ordinary day. */
export const bustle: Record<Stage, number> = { warning: 0.8, peak: 0.16, better: 1.25, worse: 0.42 };

export function crisisQuay(
  s: QuayStage,
  berth: Vec2 & { headingRad: number; halfWidth: number; seed: number },
  stage: Stage,
  canal?: { x: number; width: number },
  ashore = false,
) {
  const { m, cast, glows } = s;
  const c = cos(berth.headingRad),
    n = sin(berth.headingRad);
  const world = (x: number, z: number): Vec2 => ({ x: berth.x + c * x + n * z, z: berth.z - n * x + c * z });
  const r = (k: number, salt: number) => roll(berth.seed ^ 0x7e7e, k, salt);
  const quay = 1.65,
    front = -4.6,
    half = berth.halfWidth - 5;
  const dry = (x: number) => !canal || Math.abs(x - canal.x) > canal.width / 2 + 1.5;

  function mast(x: number, z: number, high: number, wide = 0.34) {
    const q = world(x, z);
    slab(m, timber, q.x, q.z, wide, wide, quay, quay + high);
    slab(m, 0xc9a35c, q.x, q.z, wide + 0.24, wide + 0.24, quay + high, quay + high + 0.35);
    return q;
  }
  /** Cloth beside its mast, along the quay so that it faces the sea. It sways a little. */
  function flag(at: Vec2, top: number, long: number, drop: number, color: number, k: number, over?: 'cross' | 'edge') {
    cast.add(0, 'moored', [at.x, quay + top, at.z], r(k, 1), [berth.headingRad, 0.05, 0, 0], (f) => {
      const cloth = (tint: number, a: number, b: number, hi: number, lo: number, z: number) =>
        f.face(tint, [a, -lo, z], [b, -lo - 0.3, z + 0.5], [b, -hi - 0.3, z + 0.5], [a, -hi, z]);
      cloth(color, 0.2, long, 0, drop, 0);
      for (const z of [-0.06, 0.06]) {
        if (over === 'cross') cloth(0x21130b, 0.2, long, drop * 0.4, drop * 0.6, z);
        if (over === 'edge') cloth(mourning, 1.3, long - 1.1, 0, drop - 1.1, z);
      }
    });
  }
  /** Small pennants on a rope between two masts. */
  function garland(a: number, b: number, high: number, tints: readonly number[], lit: boolean) {
    const count = Math.round((b - a) / 2.7);
    for (let i = 1; i < count; i++) {
      const t = i / count,
        sag = 2.2 * sin(PI * t);
      const p = world(a + (b - a) * t - 1.05, front),
        q = world(a + (b - a) * t + 1.05, front),
        low = world(a + (b - a) * t, front);
      const y = quay + high - sag;
      m.face(tints[i % tints.length]!, [p.x, y, p.z], [q.x, y, q.z], [low.x, y - 3.1, low.z], [low.x, y - 3.1, low.z]);
      if (lit && i % 3 === 0) glows.add('lamp', [low.x, y - 0.2, low.z], 0.24, 0.95, r(i, 2));
    }
  }

  /** Over the heads of whoever comes up from the gangway, so that nobody walks into it. */
  if (ashore) {
    const z = 4.9,
      high = 5.35,
      reach = 9.5;
    const p = (x: number) => ({ ...world(x, z), y: quay + high - 0.5 * (1 - (x / reach) ** 2) });
    const hang = (color: number, x: number, wide: number, drop: number, cross = false) => {
      const cloth = (tint: number, a: number, b: number, hi: number, lo: number, near: number) => {
        const [l, q] = [world(a, z + near), world(b, z + near)],
          y = p(x).y;
        m.bays(
          tint,
          [l.x, y - lo, l.z],
          [q.x, y - lo, q.z],
          [q.x, y - hi, q.z],
          [l.x, y - hi, l.z],
          [a / 4, -lo / 4, b / 4, -hi / 4],
          coat.cloth,
        );
      };
      cloth(color, x - wide / 2, x + wide / 2, 0, drop, 0);
      if (cross) {
        for (const near of [-0.03, 0.03]) {
          cloth(0x21130b, x - wide / 2, x + wide / 2, drop * 0.4, drop * 0.6, near);
          cloth(0x21130b, x - wide * 0.1, x + wide * 0.1, 0, drop, near);
        }
      }
    };
    for (let i = 0; i < 10; i++) {
      const a = p(-reach + i * 1.9),
        b = p(-reach + (i + 1) * 1.9);
      m.face(timber, [a.x, a.y, a.z], [b.x, b.y, b.z], [b.x, b.y + 0.06, b.z], [a.x, a.y + 0.06, a.z]);
    }
    if (stage === 'warning') hang(yellow, 0, 4.4, 1.5);
    if (stage === 'peak') for (const x of [-7, -3.5, 0, 3.5, 7]) hang(yellow, x, 2.2, 1.6, true);
    if (stage === 'better')
      for (let i = 0; i < 17; i++)
        hang([s.palette.banner, 0xf4e7c4, yellow, 0x2f8a4c][i % 4]!, -8.8 + i * 1.1, 0.8, i % 2 ? 0.75 : 1.1);
    if (stage === 'worse') for (const x of [-6.6, -2.2, 2.2, 6.6]) hang(mourning, x, 1.1, 2.3);
  }
  if (stage === 'warning') {
    for (const x of [-19, 19]) if (dry(x)) flag(mast(x, front, 25, 0.55), 24.6, 13, 8, 0xffcf1a, x);
    return;
  }
  if (stage === 'peak') {
    const step = max(15, half / 5);
    for (let x = -half, k = 0; x <= half; x += step, k++) {
      if (!dry(x) || Math.abs(x) < 6) continue;
      flag(mast(x, front, 17), 16.7, 8.2, 5.6, yellow, k, 'cross');
    }
    // Pitch and juniper burn against the bad air, a little behind the front so that the houses stand clear.
    const fires = [-0.82, -0.42, 0.36, 0.8].map((t) => t * min(half, 95));
    fires.forEach((x, k) => {
      if (!dry(x)) return;
      const q = world(x, 1.6);
      for (let i = 0; i < 3; i++) m.box(0x3a281b, q.x + 0.5 * (i - 1), quay + 0.4, q.z, 0.35, 0.9, 1.9 - 0.4 * i);
      glows.add('lamp', [q.x, quay + 1.2, q.z], 0.6, 1, r(k, 3));
      glows.add('pool', [q.x, quay + 0.12, q.z], 11, 0.7, r(k, 3));
      const puffs = ashore ? 6 : 13;
      for (let i = 0; i < puffs; i++)
        glows.add('smoke', [q.x, quay + 1.4, q.z], 15 + 4 * r(k, 4), 0.92, (i + r(k, 5)) / puffs, [1, 0, 0, 0]);
    });
    return;
  }
  if (stage === 'better') {
    const reach = min(half, 84),
      tints = [s.palette.banner, 0xf4e7c4, yellow, 0x2f8a4c];
    for (const side of [-1, 1]) {
      const posts: number[] = [];
      for (let x = 7; x <= reach; x += 19) if (dry(side * x)) posts.push(side * x);
      posts.forEach((x, k) => {
        flag(mast(x, front, 19), 18.7, 10.5, 3.4, tints[2 - 2 * (k % 2)]!, k + 9 * side);
        if (k) garland(min(x, posts[k - 1]!), max(x, posts[k - 1]!), 15.4, tints, true);
      });
    }
    return;
  }
  // Long black cloth hung straight down. The white edges keep it clear of dark houses.
  const step = max(17, half / 4.5);
  for (let x = -half + 6, k = 0; x <= half; x += step, k++) {
    if (!dry(x) || Math.abs(x) < 6) continue;
    flag(mast(x, front, 18), 17.4, 7, 12.5, 0xe9e4d8, k, 'edge');
  }
}
