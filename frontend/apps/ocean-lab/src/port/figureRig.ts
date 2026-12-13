import { Bone } from '@babylonjs/core/Bones/bone';
import { Skeleton } from '@babylonjs/core/Bones/skeleton';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';

export const chin = 1.515,
  forward = 0.029;
const ankleHeight = 0.085,
  segment = 0.425;
export const stride = 1.12;
const turn = Math.PI * 2;
const idle = { attention: 0, yaw: 0, pitch: 0, offer: 0 };

function ease(t: number) {
  return t * t * (3 - 2 * t);
}

/** Foot coordinates relative to the moving hip. One half-cycle in stance, one in swing.
 * The return curve matches horizontal velocity as the sole leaves and meets the paving. */
function footfall(phase: number) {
  const swing = Math.max(0, 2 * phase - 1);
  const arc = Math.sin(Math.PI * swing) ** 2;
  const z = stride * (0.25 - phase + ease(swing));
  const drop = 0.062 - 0.052 * Math.sin(turn * phase) ** 2;
  return legPose(z, drop, 0.104 * arc, (0.46 - 0.65 * swing) * arc);
}

function legPose(z: number, drop: number, lift = 0, pitch = 0, yaw = 0) {
  const y = 2 * segment - drop - lift;
  const knee = 2 * Math.acos(Math.min(1, Math.hypot(y, z) / (2 * segment)));
  const thigh = -Math.atan2(z, y) - knee / 2;
  return { drop, thigh, knee, foot: pitch - thigh - knee, yaw };
}

export function figureRig(scene: Scene, build: number) {
  const skeleton = new Skeleton('Merchant', 'Merchant', scene);
  const hips = new Bone('Hips', skeleton);
  const bone = (name: string, parent: Bone, x: number, y: number, z = 0) =>
    new Bone(name, skeleton, parent, Matrix.Translation(x, y, z));
  const apron = bone('Apron', hips, 0, 0.935, 0.058);
  const spine = bone('Spine', hips, 0, 1.015);
  const head = bone('Head', spine, 0, chin + 0.03 - 1.015, forward - 0.02);
  const stance = 0.094 * build;
  const limbs = [-1, 1].map((s) => {
    const suffix = s < 0 ? ' L' : ' R';
    const arm = bone('Arm' + suffix, spine, s * 0.193 * build, 0.375);
    const elbow = bone('Elbow' + suffix, arm, s * 0.045 * build, -0.296);
    const wrist = bone('Wrist' + suffix, elbow, s * 0.002 * build, -0.252);
    const thigh = bone('Thigh' + suffix, hips, s * stance, ankleHeight + 2 * segment);
    const shin = bone('Shin' + suffix, thigh, 0, -segment);
    const foot = bone('Foot' + suffix, shin, 0, -segment);
    return { s, arm, elbow, wrist, thigh, shin, foot };
  });

  const rotation = new Vector3();
  function rotate(bone: Bone, pitch: number, yaw = 0, roll = 0) {
    bone.setRotation(rotation.set(pitch, yaw, roll));
  }
  const sole = new Quaternion();
  function walk(
    angle: number,
    strength: number,
    look: number,
    left: ReturnType<typeof legPose>,
    right: ReturnType<typeof legPose>,
  ) {
    const twist = strength * Math.cos(angle - 0.25);
    const sway = strength * Math.sin(angle);
    rotate(spine, 0.055, -0.09 * twist + 0.14 * look, -0.026 * sway);
    rotate(head, -0.04 + 0.016 * strength * Math.sin(2 * angle), 0.07 * twist + 0.25 * look, 0.018 * sway);
    hips.setPosition(rotation.set(0, -right.drop, 0));
    rotate(apron, 0.8 * Math.min(0, left.thigh, right.thigh));
    for (const { s, arm, elbow, wrist, thigh, shin, foot } of limbs) {
      const pose = s < 0 ? left : right;
      rotate(thigh, pose.thigh, pose.yaw);
      rotate(shin, pose.knee);
      if (pose.yaw) {
        // Level the sole before turning the toes (pitch then yaw in the foot's local axes).
        Quaternion.RotationYawPitchRollToRef(-pose.yaw, -pose.foot, 0, sole);
        foot.setRotationQuaternion(sole.conjugateInPlace());
      } else rotate(foot, pose.foot);
      rotate(arm, 0.067 + s * 0.295 * twist, -s * 0.105, s * 0.035);
      rotate(elbow, -0.33 + 0.093 * s * twist);
      rotate(wrist, 0.08, -s * 0.15, -s * 0.084);
    }
  }

  return {
    skeleton,
    hips,
    spine,
    head,
    limbs,
    apron,
    stroll(distance: number) {
      const cycle = distance / stride;
      walk(cycle * turn, 1, 0, footfall((cycle + 0.5) % 1), footfall(cycle % 1));
    },
    // Play the short step away from rest forwards to leave or mirrored in time to arrive.
    // The hip travels a quarter stride, the free foot twice that, the support foot stays put.
    shortStep(t: number, leaving: boolean) {
      const reach = (stride / 4) * t * t;
      const weight = ease(t);
      const arc = Math.sin(Math.PI * t) ** 2;
      const drop = 0.022 + 0.04 * weight - 0.012 * arc;
      const sign = leaving ? 1 : -1;
      const support = legPose(-sign * reach, drop);
      const free = legPose(sign * ((stride / 2) * weight - reach), drop, 0.07 * arc);
      walk(sign * (t - 1) * Math.PI, weight, 0, leaving ? support : free, leaving ? free : support);
      return reach;
    },
    pivot(t: number) {
      const yaw = Math.PI * ease(t);
      // Two quarter turns, stepping out with the right foot then bringing the left alongside.
      const step = t * 4;
      const arc = Math.sin(Math.PI * step) ** 2;
      const footAt = (s: number, offset: number) => {
        const phase = Math.max(0, Math.min(1, (step % 2) - offset));
        const heading = (Math.floor(step / 2) + ease(phase)) * (Math.PI / 2);
        // The chord from hip to ankle bisects their headings. Split the yaw equally
        // at thigh and ankle to hold both heel and toe fixed throughout support.
        const half = (heading - yaw) / 2;
        const lift = phase > 0 && phase < 1 ? 0.056 * arc : 0;
        return legPose(-2 * s * stance * Math.sin(half), 0.022 - 0.008 * arc, lift, 0, half);
      };
      walk(step * Math.PI, 0.18 * Math.sin(Math.PI * t), Math.sin(Math.PI * t), footAt(-1, 1), footAt(1, 0));
      return yaw;
    },
    stand(time: number, greeting = 0, { attention, yaw, pitch, offer } = idle) {
      const breath = Math.sin(time * 1.72);
      const look = Math.sin(time * 0.69) * (1 - 0.92 * attention);
      const support = greeting || 1;
      // The shoulders follow part of the glance. Keep a little movement while listening.
      const chest = 0.22 * yaw + support * 0.09 * (1 - attention);
      rotate(apron, -0.139);
      hips.setPosition(rotation.set(0, -0.014, 0));
      rotate(spine, 0.01 * breath, 0.07 * look + chest, -0.018 * breath - support * 0.045);
      rotate(head, pitch + 0.032 * breath + 0.055 * offer, 0.78 * yaw + 0.22 * look, 0.026 * look);
      for (const { s, arm, elbow, wrist, thigh, shin, foot } of limbs) {
        // Turn out the toes and let one hand settle further forward between gestures.
        const planted = s === support;
        const pose = legPose(planted ? -0.123 : 0.088, 0.014);
        rotate(thigh, pose.thigh, s * (planted ? 0.12 : 0.35));
        rotate(shin, pose.knee);
        rotate(foot, pose.foot);
        const lead = s === greeting;
        const lift = lead ? offer : 0;
        rotate(
          arm,
          (lead ? 0.04 : 0.15) + 0.028 * breath - 0.33 * lift,
          -s * (0.21 + 0.23 * lift),
          s * ((lead ? 0.081 : 0.04) + 0.136 * lift),
        );
        rotate(elbow, -(lead ? 0.54 : 0.31) - 0.055 * breath - 0.95 * lift);
        rotate(wrist, 0.08 - 0.13 * lift, s * (-0.21 + 1.48 * lift), -s * 0.085);
      }
    },
  };
}

export type FigureRig = ReturnType<typeof figureRig>;
