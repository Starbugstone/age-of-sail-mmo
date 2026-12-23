import type { Vec2 } from '@aos/contracts';
import { roll } from '../settlement';
import { slab } from '../shoreArt';
import { timber } from '../townArchitecture';
import type { QuayStage } from '../quayLife';
import type { Stage } from './crisisRules';

/**
 * How a town in trouble looks from the sea and on foot (docs/town-crises.md#at-sea-and-ashore). It is
 * drawn into the batches every quay has, so a stage costs no draw call of its own. The outlines are
 * made to be told apart from a kilometre off: one tall mast with a yellow flag, a row of them under
 * columns of smoke, garlands across the front, or bare masts with dark cloth.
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
  function flag(at: Vec2, top: number, long: number, drop: number, color: number, k: number, cross = false) {
    cast.add(0, 'moored', [at.x, quay + top, at.z], r(k, 1), [berth.headingRad, 0.05, 0, 0], (f) => {
      const cloth = (tint: number, a: number, b: number, hi: number, lo: number, z: number) =>
        f.face(tint, [a, -lo, z], [b, -lo - 0.3, z + 0.5], [b, -hi - 0.3, z + 0.5], [a, -hi, z]);
      cloth(color, 0.2, long, 0, drop, 0);
      if (cross) for (const z of [-0.06, 0.06]) cloth(0x21130b, 0.2, long, drop * 0.4, drop * 0.6, z);
    });
  }
  /** Small pennants on a rope between two masts. */
  function garland(a: number, b: number, high: number, tints: readonly number[], lit: boolean) {
    const count = Math.round((b - a) / 1.9);
    for (let i = 1; i < count; i++) {
      const t = i / count,
        sag = 2.2 * sin(PI * t);
      const p = world(a + (b - a) * t - 0.6, front),
        q = world(a + (b - a) * t + 0.6, front),
        low = world(a + (b - a) * t, front);
      const y = quay + high - sag;
      m.face(tints[i % tints.length]!, [p.x, y, p.z], [q.x, y, q.z], [low.x, y - 2.1, low.z], [low.x, y - 2.1, low.z]);
      if (lit && i % 3 === 0) glows.add('lamp', [low.x, y - 0.2, low.z], 0.24, 0.95, r(i, 2));
    }
  }

  if (stage === 'warning') {
    const x = dry(-19) ? -19 : 19;
    flag(mast(x, front, 21, 0.5), 20.6, 9, 5.6, yellow, 0, true);
    return;
  }
  if (stage === 'peak') {
    const step = max(15, half / 5);
    for (let x = -half, k = 0; x <= half; x += step, k++) {
      if (!dry(x) || Math.abs(x) < 6) continue;
      flag(mast(x, front, 14.5), 14.2, 6.4, 4.4, yellow, k, true);
    }
    // Pitch and juniper burn against the bad air, a little behind the front so that the houses stand clear.
    const fires = [-0.82, -0.42, 0.36, 0.8].map((t) => t * min(half, 95));
    fires.forEach((x, k) => {
      if (!dry(x)) return;
      const q = world(x, 1.6);
      for (let i = 0; i < 3; i++) m.box(0x3a281b, q.x + 0.5 * (i - 1), quay + 0.4, q.z, 0.35, 0.9, 1.9 - 0.4 * i);
      glows.add('lamp', [q.x, quay + 1.2, q.z], 0.6, 1, r(k, 3));
      glows.add('pool', [q.x, quay + 0.12, q.z], 11, 0.7, r(k, 3));
      for (let i = 0; i < 9; i++) glows.add('smoke', [q.x, quay + 1.4, q.z], 11 + 3 * r(k, 4), 0.62, (i + r(k, 5)) / 9);
    });
    return;
  }
  if (stage === 'better') {
    const posts: number[] = [];
    for (let x = -min(half, 78); x <= min(half, 78); x += 19.5) if (dry(x)) posts.push(x);
    for (const x of posts) mast(x, front, 15);
    const tints = [s.palette.banner, 0xf4e7c4, yellow, 0x2f8a4c];
    for (let i = 1; i < posts.length; i++) garland(posts[i - 1]!, posts[i]!, 14.6, tints, true);
    return;
  }
  // Flags at half mast and long dark cloth. Nobody lights the lanterns of a feast here.
  const step = max(21, half / 3.5);
  for (let x = -half + 6, k = 0; x <= half; x += step, k++) {
    if (!dry(x) || Math.abs(x) < 6) continue;
    const at = mast(x, front, 14.5);
    flag(at, 8.4, 2.1, 6.4, mourning, k);
    if (k % 2) flag(at, 8.6, 4.4, 2.6, 0x8d8172, k + 20);
  }
}
