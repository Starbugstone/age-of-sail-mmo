import type { Skeleton } from '@babylonjs/core/Bones/skeleton';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Stage } from './action';
import { letGoAt } from './reach';

export const WRIST = [21, 19, 17, 15, 13, 11, 9] as const;
export const WATER_HZ = 8;
const steps = 2.5 * WATER_HZ;
export const MAX_SHEDS = steps * WRIST.length;

/** Unlike the slap, the arm can come off the hull at any instant. Sample only
 * the actual recovery in the frame of the breach, up to 2.5 seconds. Work one
 * interval ahead for interpolated crossings, including after a seek. The
 * caller poses the live frame after these samples. */
export function createRecovery(skeleton: Skeleton, lair: TransformNode, act: (s: Stage) => void) {
  const chain = WRIST.map((i) =>
    skeleton.bones.find((b) => b.name === 'Hunter.L.' + i.toString().padStart(2, '0'))!.getTransformNode()!,
  );
  const inverse = Matrix.Identity();
  const current = chain.map(() => Vector3.Zero());
  const last = chain.map(() => Vector3.Zero());
  const crossings = chain.map(() => ({ x: 0, z: 0, dx: 0, dz: 0, time: Infinity, speed: 0 }));
  const wet = chain.map(() => false);
  const sites: number[] = [];
  const spans: number[] = [];
  const wake = { crossings, sites, spans, clock: 0, revision: 0 };
  let anchor: Stage['anchor'] | undefined,
    start = 0,
    exit: number | undefined,
    frame = 0;
  return (stage: Stage) => {
    const release = letGoAt(stage);
    if (release === undefined) return;
    // A win moves the body clock to the dive. Keep airborne water on the
    // uninterrupted clock of the arm that threw it.
    wake.clock = stage.exitFrom === undefined ? stage.second : stage.exitFrom + stage.exitAge;
    const age = wake.clock - release;
    if (age < 0 || age > 5.5) return;
    if (anchor !== stage.anchor || release !== start || exit !== stage.exitFrom) {
      anchor = stage.anchor;
      start = release;
      exit = stage.exitFrom;
      frame = 0;
      sites.length = spans.length = 0;
      // The arm was under the splash or the pull until now.
      wet.fill(true);
      for (const crossing of crossings) crossing.time = Infinity;
      wake.revision++;
    }
    const limit = Math.min(steps, Math.floor(age * WATER_HZ) + 1);
    if (frame > limit) return wake;
    lair.computeWorldMatrix(true).invertToRef(inverse);
    for (; frame <= limit; frame++) {
      const t = start + frame / WATER_HZ;
      const leaving = exit !== undefined && t >= exit ? exit : undefined;
      const exitAge = leaving === undefined ? 0 : t - leaving;
      act({
        ...stage,
        second: leaving === undefined ? t : stage.second - stage.exitAge + exitAge,
        exitFrom: leaving,
        exitAge,
        beaten: stage.beaten === undefined || leaving === undefined ? undefined : exitAge,
      });
      chain[0]!.computeWorldMatrix(true);
      for (let j = 0; j < chain.length; j++)
        Vector3.TransformCoordinatesToRef(chain[j]!.getAbsolutePosition(), inverse, current[j]!);
      for (let j = 0; j < chain.length; j++) {
        const p = current[j]!,
          a = last[j]!,
          crossing = crossings[j]!;
        if (p.y < 0) wet[j] = true;
        if (frame && wet[j] && p.y > 0) {
          const vx = (p.x - a.x) * WATER_HZ,
            vy = (p.y - a.y) * WATER_HZ,
            vz = (p.z - a.z) * WATER_HZ;
          if (a.y <= 0 && crossing.time === Infinity) {
            const u = -a.y / (p.y - a.y);
            crossing.time = t - (1 - u) / WATER_HZ;
            crossing.x = a.x + u * (p.x - a.x);
            crossing.z = a.z + u * (p.z - a.z);
            crossing.speed = vy;
            // Record the tangent now. A neighbouring joint might never
            // emerge or might clear the water several ticks later.
            const next = current[j + 1] ?? current[j - 1]!;
            crossing.dx = p.x - next.x;
            crossing.dz = p.z - next.z;
          }
          if (vy > -0.9 && p.y > 0.3 && t - crossing.time < 1.4) {
            const scale = Math.min(0.57, 5.3 / Math.max(0.01, Math.hypot(vx, vy, vz)));
            sites.push(p.x, p.y, p.z, t, vx * scale, vy * scale, vz * scale, 0.36 + j * 0.115);
            const next = current[j + 1] ?? p;
            for (let k = 0; k < 4; k++)
              spans.push(
                p.x + ((next.x - p.x) * k) / 3,
                p.y + ((next.y - p.y) * k) / 3,
                p.z + ((next.z - p.z) * k) / 3,
              );
          }
        }
        a.copyFrom(p);
      }
    }
    return wake;
  };
}

export type Recovery = ReturnType<ReturnType<typeof createRecovery>>;
