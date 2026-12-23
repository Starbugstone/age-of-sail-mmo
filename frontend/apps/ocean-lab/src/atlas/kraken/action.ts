import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Skeleton } from '@babylonjs/core/Bones/skeleton';
import { smooth } from '@aos/contracts';
import type { Battle } from './battle';
import { IMPACT_SEC } from './choreography';
import { hushed } from './poise';

export type Stage = ReturnType<Battle['staging']>;
/** An unopposed grab holds the hook over the rail before pulling back.
 * The dive gathers its arms without faking a slap in front of the player. */
export function hasSlap(s: Stage | undefined) {
  return (
    !s || (s.kind !== 'dive' && (s.releasedAt ?? Infinity) >= IMPACT_SEC && (s.exitFrom ?? Infinity) >= IMPACT_SEC)
  );
}

const submerged = IMPACT_SEC + 0.25;
const letGo = 1.55;

/** A missed grab slows the whole take. On a hit the arm stays at the hull while
 * the rest of the body plays on. */
export function wristTime(stage: Stage | undefined, t: number) {
  if (
    !stage ||
    stage.kind !== 'grab' ||
    !hasSlap(stage) ||
    stage.exitFrom !== undefined ||
    stage.holdUntil !== undefined ||
    stage.aim.struck ||
    t <= submerged ||
    t >= 23
  )
    return t;
  const slow = submerged + (t - submerged) * 0.21;
  const lift = IMPACT_SEC + 2.82;
  const held = slow + (t - slow) * smooth((t - lift) / (23 - lift));
  const release = stage.releasedAt === undefined ? 0 : smooth((t - stage.releasedAt) / 1.65);
  return held + (t - held) * release;
}

/** Use the authored joints, including the compound rotations that fold the
 * tentacles back. Blending local rotations preserves the length of every link.
 * The striking arm is led to the ship in reach.ts. */
export function actionPlayer(skeleton: Skeleton, seek: (t: number) => void) {
  const pool = () =>
    skeleton.bones.map((b) => {
      const node = b.getTransformNode()!;
      return { node, pos: Vector3.Zero(), scale: Vector3.One(), q: Quaternion.Identity() };
    });
  const transition = pool(),
    finish = pool();
  function blend(buffer: typeof transition, to: number, amount: number) {
    if (amount <= 0) return;
    if (amount >= 1) return seek(to);
    for (const { node, pos, scale, q } of buffer) {
      pos.copyFrom(node.position);
      scale.copyFrom(node.scaling);
      if (node.rotationQuaternion) q.copyFrom(node.rotationQuaternion);
    }
    seek(to);
    for (const { node, pos, scale, q } of buffer) {
      Vector3.LerpToRef(pos, node.position, amount, node.position);
      Vector3.LerpToRef(scale, node.scaling, amount, node.scaling);
      const rotation = node.rotationQuaternion;
      if (!rotation) continue;
      Quaternion.SlerpToRef(q, rotation, amount, rotation);
    }
  }
  function take(s: Stage, t: number) {
    if (s.kind === 'dive' && t > 10 && t < 21.5) {
      const a = 10 + (t - 10) * 0.47;
      const b = 21.5 - (21.5 - t) * 0.36;
      seek(a);
      blend(transition, b, smooth((t - 15) / 6.5));
      return;
    }
    const interrupted = s.releasedAt;
    if (s.kind === 'grab' && interrupted !== undefined && interrupted < IMPACT_SEC) {
      // The wrist never reached the ship. Rejoin the authored dive directly,
      // without falling back into the held pose at the end of the recoil.
      if (t <= interrupted || t >= 21.5) return seek(t);
      const b = 19.5 + (2 * (t - interrupted)) / (21.5 - interrupted);
      seek(interrupted);
      blend(transition, b, smooth((t - interrupted) / 1.9));
      return;
    }
    seek(hushed(s, wristTime(s, t)));
  }
  return (s: Stage) => {
    if (s.exitFrom === undefined) take(s, s.second);
    else if (s.exitAge >= letGo) seek(s.second);
    else {
      take({ ...s, exitFrom: undefined }, s.exitFrom);
      blend(finish, s.second, smooth(s.exitAge / letGo));
    }
  };
}
