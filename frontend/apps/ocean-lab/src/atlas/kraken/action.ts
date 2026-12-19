import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Skeleton } from '@babylonjs/core/Bones/skeleton';
import { clamp } from '@aos/contracts';
import type { Battle } from './battle';
import { IMPACT_SEC } from './choreography';
import { gripTug } from './grip';

export type Stage = ReturnType<Battle['staging']>;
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

export function releaseTime(s: Stage) {
  return s.holdUntil === undefined ? undefined : Math.max(submerged, s.holdUntil);
}

// A shot can land just as the hook catches. Stay on the outside of the
// turn until the authored arm has cleared the face in the 20.2 s pose.
function recoveryDuration(release: number) {
  return Math.max(letGo, 20.2 - release);
}

/** Enter the hook at the original rate and come to rest below the surface. */
function hooked(t: number) {
  return submerged + 0.53 * (1 - Math.exp(-(t - submerged) / 0.53));
}

/** A missed grab slows the whole take. A real hold moves only the striking
 * arm, with its own clock for the water and sound. */
export function wristTime(stage: Stage | undefined, t: number) {
  if (
    !stage ||
    stage.kind !== 'grab' ||
    !hasSlap(stage) ||
    stage.exitFrom !== undefined ||
    stage.holdUntil !== undefined ||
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
 * tentacles back. Blending local rotations preserves the length of every link. */
export function actionPlayer(skeleton: Skeleton, seek: (t: number) => void) {
  const pool = () =>
    skeleton.bones.map((b) => {
      const node = b.getTransformNode()!;
      return { node, pos: Vector3.Zero(), scale: Vector3.One(), q: Quaternion.Identity() };
    });
  const transition = pool(),
    finish = pool();
  const hunter = transition
    .filter(({ node }) => node.name.startsWith('Hunter.L.'))
    .sort((a, b) => a.node.name.localeCompare(b.node.name));
  const shoulder = hunter[0]!;
  const crown = transition.find(({ node }) => node.name === 'Crown')!.node;
  const direction = Quaternion.Identity();
  const inverse = Quaternion.Identity();
  const turn = Quaternion.Identity();
  const swivel = Quaternion.Identity();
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

  // Sweep sideways before lifting the wrist. Otherwise the rising tip
  // passes directly across the eye from the helm on late releases.
  function drawBack(amount: number, strain: number) {
    const body = crown.rotationQuaternion!;
    const rotation = shoulder.node.rotationQuaternion!;
    Quaternion.RotationYawPitchRollToRef(0.24 * amount + 0.05 * strain, -0.35 * amount + 0.032 * strain, 0, turn);
    body.conjugateToRef(inverse);
    inverse.multiplyToRef(turn, swivel);
    swivel.multiplyInPlace(body);
    swivel.multiplyToRef(rotation, rotation);
  }

  // Counter the crown's rotation so the other seven arms keep swimming.
  // Only joint rotations change, never the length of a link.
  function grip(s: Stage, t: number, until: number) {
    seek(hooked(t));
    for (const { node, q } of hunter) q.copyFrom(node.rotationQuaternion!);
    crown.rotationQuaternion!.multiplyToRef(shoulder.q, direction);
    seek(t);
    crown.rotationQuaternion!.conjugateToRef(inverse);
    inverse.multiplyToRef(direction, shoulder.q);
    const progress = clamp((t - until) / recoveryDuration(until), 0, 1);
    const recovery = smooth(progress);
    const age = (Math.min(t, until) - (s.holdFrom ?? IMPACT_SEC)) / s.pace;
    const load = smooth((t - submerged) / 0.36) * (1 - recovery);
    for (let i = 0; i < hunter.length; i++) {
      const { node, q } = hunter[i]!;
      const current = node.rotationQuaternion!;
      if (node !== shoulder.node) {
        // The elbow recovers first. The fold reaches the hook a quarter
        // second later, with both ends settling back onto the same take.
        const u = i / (hunter.length - 1);
        const fold = progress - 0.6 * u * progress * (1 - progress);
        Quaternion.SlerpToRef(q, current, smooth(fold), current);
        // Counter the shoulder's twist at the elbow so the tug never
        // rolls the underside of the loaded arm up through the surface.
        const tug = gripTug(age - 0.55 * u);
        const twist = (tug - gripTug(age - 0.55 * u - 0.38)) * load;
        const phase = 2 * Math.PI * u;
        const bend = 0.031 * twist * Math.sin(phase);
        // The elbow bows between pulls. Follow the turn of the suckers
        // and reverse the bend before it reaches the submerged wrist.
        const bow = i <= 12 ? 0.088 * Math.cos(((i - 0.5) * Math.PI) / 6) * (1 - tug) * load : 0;
        const axis = Math.min(0.82, i * 0.2);
        Quaternion.RotationYawPitchRollToRef(
          0.048 * twist * Math.cos(phase),
          bend + bow * Math.cos(axis),
          -0.5 * bend - bow * Math.sin(axis),
          turn,
        );
        current.multiplyInPlace(turn);
        continue;
      }
      inverse.multiplyToRef(guide, arc);
      sweep(q, arc, current, recovery);
    }
    drawBack(4 * recovery * (1 - recovery), gripTug(age) * load);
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
    const release = releaseTime(s);
    if (release !== undefined && t > submerged && t < release + recoveryDuration(release)) return grip(s, t, release);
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
    else if (s.exitAge >= letGo) seek(s.second);
    else {
      take({ ...s, exitFrom: undefined }, s.exitFrom);
      const release = releaseTime(s);
      const amount = smooth(s.exitAge / letGo);
      const remaining = release === undefined ? 0 : 1 - smooth((s.exitFrom - release) / recoveryDuration(release));
      blend(finish, s.second, amount, remaining > 0);
      if (remaining > 0) drawBack(4 * amount * (1 - amount) * remaining, 0);
    }
  };
}
