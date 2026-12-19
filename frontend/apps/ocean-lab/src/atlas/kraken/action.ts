import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Skeleton } from '@babylonjs/core/Bones/skeleton';
import { clamp } from '@aos/contracts';
import type { Battle } from './battle';
import { IMPACT_SEC } from './choreography';

type Stage = ReturnType<Battle['staging']>;
function smooth(t: number) {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/** An unopposed grab holds the hook below the surface before pulling back.
 * The dive gathers its arms without faking a slap in front of the player. */
export function hasSlap(s: Stage | undefined) {
  return (
    !s || (s.kind !== 'dive' && (s.releasedAt ?? Infinity) >= IMPACT_SEC && (s.exitFrom ?? Infinity) >= IMPACT_SEC)
  );
}

const submerged = IMPACT_SEC + 0.25;
const letGo = 1.55;

/** Enter the hook at the original rate and come to rest below the surface. */
function hooked(t: number) {
  return submerged + 0.53 * (1 - Math.exp(-(t - submerged) / 0.53));
}

/** Keep spray and sound on the wrist clock. An actual catch lasts five
 * sailing seconds unless broken, regardless of the pace of this pass. */
export function wristTime(stage: Stage | undefined, t: number) {
  if (!stage || stage.kind !== 'grab' || !hasSlap(stage) || stage.exitFrom !== undefined || t <= submerged) return t;
  if (stage.holdUntil !== undefined) {
    const hook = hooked(t);
    return hook + (t - hook) * smooth((t - Math.max(submerged, stage.holdUntil)) / letGo);
  }
  if (t >= 23) return t;
  const slow = submerged + (t - submerged) * 0.21;
  const lift = IMPACT_SEC + 2.82;
  const held = slow + (t - slow) * smooth((t - lift) / (23 - lift));
  const release = stage.releasedAt === undefined ? 0 : smooth((t - stage.releasedAt) / 1.65);
  return held + (t - held) * release;
}

/** Use the authored joints, including the compound rotations that fold the
 * tentacles back. Blending local rotations preserves the length of every link. */
export function actionPlayer(skeleton: Skeleton, seek: (t: number) => void) {
  const pool = () =>
    skeleton.bones.map((b) => {
      const node = b.getTransformNode()!;
      return { node, pos: Vector3.Zero(), scale: Vector3.One(), q: Quaternion.Identity() };
    });
  const transition = pool(),
    finish = pool();
  const hunter = transition.filter(({ node }) => node.name.startsWith('Hunter.L.'));
  const shoulder = hunter.find(({ node }) => node.name === 'Hunter.L.00')!;
  const crown = transition.find(({ node }) => node.name === 'Crown')!.node;
  const direction = Quaternion.Identity();
  const inverse = Quaternion.Identity();
  // Guide the shoulder through its authored snatch. The two end poses alone
  // cross a half turn during the dive, flipping the shortest rotation.
  const guide = Quaternion.Identity(),
    arc = Quaternion.Identity(),
    first = Quaternion.Identity(),
    last = Quaternion.Identity();
  seek(19.1);
  const snatch = shoulder.node.rotationQuaternion!.clone();
  crown.rotationQuaternion!.multiplyToRef(snatch, guide);

  function sweep(from: Quaternion, via: Quaternion, to: Quaternion, t: number) {
    Quaternion.SlerpToRef(from, via, t, first);
    Quaternion.SlerpToRef(via, to, t, last);
    Quaternion.SlerpToRef(first, last, t, to);
  }

  // Keep the striking arm down while the body rolls and the other seven
  // arms keep swimming. Counter the crown's changing rotation at the root
  // of the arm. Only joint rotations change, never the length of a link.
  function grip(t: number, until: number) {
    seek(hooked(t));
    for (const { node, q } of hunter) q.copyFrom(node.rotationQuaternion!);
    crown.rotationQuaternion!.multiplyToRef(shoulder.q, direction);
    seek(t);
    crown.rotationQuaternion!.conjugateToRef(inverse);
    inverse.multiplyToRef(direction, shoulder.q);
    const recovery = smooth((t - until) / letGo);
    for (const { node, q } of hunter) {
      const current = node.rotationQuaternion!;
      if (node !== shoulder.node) {
        Quaternion.SlerpToRef(q, current, recovery, current);
        continue;
      }
      inverse.multiplyToRef(guide, arc);
      sweep(q, arc, current, recovery);
    }
  }
  function blend(buffer: typeof transition, to: number, amount: number, release = false) {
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
      if (release && node === shoulder.node) sweep(q, snatch, rotation, amount);
      else Quaternion.SlerpToRef(q, rotation, amount, rotation);
    }
  }
  function take(s: Stage, t: number) {
    if (s.holdUntil !== undefined && t > submerged) {
      const release = Math.max(submerged, s.holdUntil);
      if (t < release + letGo) return grip(t, release);
    }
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
    seek(wristTime(s, t));
  }
  return (s: Stage) => {
    if (s.exitFrom === undefined) take(s, s.second);
    else if (s.exitAge >= 1.55) seek(s.second);
    else {
      take({ ...s, exitFrom: undefined }, s.exitFrom);
      blend(finish, s.second, smooth(s.exitAge / 1.55), s.holdUntil !== undefined);
    }
  };
}
