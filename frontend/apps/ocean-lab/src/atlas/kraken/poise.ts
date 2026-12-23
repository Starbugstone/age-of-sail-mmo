import type { Skeleton } from '@babylonjs/core/Bones/skeleton';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { smooth } from '@aos/contracts';
import type { Stage } from './action';

/** Seconds before the great body answers a shot. */
const DELAY = 0.11;

/** One round's shove, from the moment it lands. */
export function jolt(age: number) {
  const t = age - DELAY;
  return t <= 0 || t >= 1.9 ? 0 : Math.sin(t * 4.5) * (1 - t / 1.9) ** 2;
}

/** The lids snap shut on the first round and open once the last has passed. */
export function flinch(sinceFirst: number, sinceLast: number) {
  if (sinceFirst < 0 || sinceLast > 1) return 0;
  return smooth(sinceFirst / 0.1) * (1 - smooth((sinceLast - 0.42) / 0.45));
}

/** How far a beaten creature has rolled over, 0 to 1. */
export function topple(s: Stage) {
  if (s.beaten === undefined) return 0;
  return smooth((s.beaten - 0.42) / 1.5);
}
/** Then the sea closes over it, in metres. */
export function founder(s: Stage) {
  return s.beaten === undefined ? 0 : 5 * smooth((s.beaten - 1.7) / 2.4);
}
/** The mantle meets the sea this long after the winning round. */
export const TOPPLE_SEC = 1.5;

/** Before a blow the whole animal goes quiet: the swimming stops, the head
 * holds its line on the ship and every arm draws in together. */
export function hush(t: number) {
  return smooth((t - 10.5) / 1) * (1 - smooth((t - 12.9) / 1.3));
}
/** The take almost stands still through the hush, then makes up the time. */
export function hushed(s: Stage, t: number) {
  if (s.kind === 'dive') return t;
  return t - 1.25 * smooth((t - 10.4) / 1.9) * (1 - smooth((t - 12.3) / 2.6));
}

/** Small corrections over the authored take, all a function of the stage. */
export function createPoise(skeleton: Skeleton, seek: (t: number) => void) {
  const node = (name: string) => skeleton.bones.find((b) => b.name === name)!.getTransformNode()!;
  const arms = ['Palp', 'Hunter', 'Guard', 'Crest'].flatMap((name) =>
    ['L', 'R'].map((side) => skeleton.bones.filter((b) => b.name.startsWith(name + '.' + side + '.')).length),
  );
  const joints = ['Palp', 'Hunter', 'Guard', 'Crest'].flatMap((name, pair) =>
    ['L', 'R'].flatMap((side, k) => {
      const count = arms[2 * pair + k]!;
      return Array.from({ length: count }, (_, i) => ({
        node: node(name + '.' + side + '.' + String(i).padStart(2, '0')),
        // The curl gathers towards the tip.
        share: smooth((i / count - 0.34) / 0.4) * (9 / count),
        late: 0.05 * (2 * pair + k),
      })).filter((j) => j.share > 0);
    }),
  );
  const lids = ['Eye', 'Upper', 'Lower'].flatMap((name) => ['L', 'R'].map((side) => node(name + '.' + side)));
  // Fully shut against the spray of the authored slap.
  seek(17.58);
  const shut = lids.map((l) => l.position.clone());
  const bend = new Quaternion();
  return (s: Stage) => {
    const beaten = s.beaten ?? -1;
    const quiet = s.exitFrom === undefined ? hush(s.second) : hush(s.exitFrom) * (1 - smooth(s.exitAge / 0.6));
    for (const { node, share, late } of joints) {
      const pain = smooth((beaten - DELAY - late) / 0.55) * (1 - smooth((beaten - 2.6 - late) / 1.6));
      const angle = -(0.17 * quiet + 0.25 * pain) * share;
      if (angle > -1e-4) continue;
      Quaternion.RotationAxisToRef(Vector3.RightReadOnly, angle, bend);
      node.rotationQuaternion!.multiplyInPlace(bend);
    }
    const closed = Math.max(s.flinch, 0.86 * smooth((beaten - 0.5) / 0.9));
    if (closed > 0)
      for (let i = 0; i < lids.length; i++) {
        const p = lids[i]!.position;
        Vector3.LerpToRef(p, shut[i]!, closed, p);
      }
  };
}
