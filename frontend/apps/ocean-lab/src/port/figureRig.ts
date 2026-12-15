import { Bone } from '@babylonjs/core/Bones/bone';
import { Skeleton } from '@babylonjs/core/Bones/skeleton';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { gait } from './gait';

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
  return { drop, y, z, pitch, thigh, knee, foot: pitch - thigh - knee, yaw };
}

export function figureRig(scene: Scene, build: number) {
  const skeleton = new Skeleton('Merchant', 'Merchant', scene);
  const hips = new Bone('Hips', skeleton);
  const bone = (name: string, parent: Bone, x: number, y: number, z = 0) =>
    new Bone(name, skeleton, parent, Matrix.Translation(x, y, z));
  const apron = bone('Apron', hips, 0, 0.935, 0.058);
  const spine = bone('Spine', hips, 0, 1.015);
  const chest = bone('Chest', spine, 0, 1.17 - 1.015);
  const head = bone('Head', chest, 0, chin + 0.03 - 1.17, forward - 0.02);
  const stance = 0.094 * build;
  const limbs = [-1, 1].map((s) => {
    const suffix = s < 0 ? ' L' : ' R';
    const shoulder = bone('Shoulder' + suffix, chest, s * 0.038 * build, 1.39 - 1.17);
    const arm = bone('Arm' + suffix, shoulder, s * 0.155 * build, 0);
    const elbow = bone('Elbow' + suffix, arm, s * 0.045 * build, -0.296);
    const wrist = bone('Wrist' + suffix, elbow, s * 0.002 * build, -0.252);
    const thigh = bone('Thigh' + suffix, hips, s * stance, ankleHeight + 2 * segment);
    const shin = bone('Shin' + suffix, thigh, 0, -segment);
    const foot = bone('Foot' + suffix, shin, 0, -segment);
    return { s, shoulder, arm, elbow, wrist, thigh, shin, foot };
  });

  const rotation = new Vector3();
  function rotate(bone: Bone, pitch: number, yaw = 0, roll = 0) {
    bone.setRotation(rotation.set(pitch, yaw, roll));
  }
  const sole = new Quaternion(),
    joint = new Quaternion();
  function walk(
    angle: number,
    strength: number,
    look: number,
    left: ReturnType<typeof legPose>,
    right: ReturnType<typeof legPose>,
  ) {
    const body = gait(angle / turn - 0.25, strength);
    const shift = look ? 0 : body.shift;
    rotate(spine, 0.014 + body.waistPitch, body.waistYaw + 0.08 * look, body.waistRoll);
    rotate(chest, body.pitch - body.waistPitch, body.yaw - body.waistYaw + 0.13 * look, body.roll - body.waistRoll);
    rotate(
      head,
      -0.011 - 0.82 * body.pitch + body.gazePitch,
      body.gazeYaw - body.yaw + 0.34 * look,
      body.gazeRoll - body.roll,
    );
    hips.setPosition(rotation.set(shift, -right.drop, 0));
    rotate(apron, 0.8 * Math.min(0, left.thigh, right.thigh));
    for (const { s, shoulder, arm, elbow, wrist, thigh, shin, foot } of limbs) {
      const pose = s < 0 ? left : right;
      if (shift) {
        // Incline the plane of the leg to support the moving waist, keeping the
        // original horizontal contact curve and the boot level across the paving.
        const bank = -Math.atan2(shift, pose.y);
        const planted = legPose(pose.z, 2 * segment - Math.hypot(shift, pose.y));
        Quaternion.RotationYawPitchRollToRef(0, 0, bank, sole);
        Quaternion.RotationYawPitchRollToRef(0, planted.thigh, 0, joint);
        sole.multiplyInPlace(joint);
        thigh.setRotationQuaternion(sole);
        rotate(shin, planted.knee);
        Quaternion.RotationYawPitchRollToRef(0, planted.knee, 0, joint);
        sole.multiplyInPlace(joint);
        Quaternion.RotationYawPitchRollToRef(0, pose.pitch, 0, joint);
        foot.setRotationQuaternion(sole.conjugateInPlace().multiplyInPlace(joint));
      } else {
        rotate(thigh, pose.thigh, pose.yaw);
        rotate(shin, pose.knee);
        // Level the sole before turning the toes (pitch then yaw in the foot's local axes).
        Quaternion.RotationYawPitchRollToRef(-pose.yaw, -pose.foot, 0, sole);
        foot.setRotationQuaternion(sole.conjugateInPlace());
      }
      const { swing, follow, lift, lead, bend } = body.arm(s);
      rotate(shoulder, 0, s * lead, lift);
      rotate(arm, 0.067 + swing, -s * (0.105 - 0.15 * swing), s * 0.056 - lift - 0.55 * body.roll);
      rotate(elbow, -0.33 - bend);
      rotate(wrist, 0.08 + follow, -s * (0.15 + 0.15 * swing), -s * 0.084);
    }
  }

  return {
    skeleton,
    hips,
    spine,
    chest,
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
      const turn = 0.28 * yaw + support * 0.09 * (1 - attention);
      const shift = Math.sin(time * 0.92) * (1 - 0.6 * attention);
      rotate(apron, -0.139);
      hips.setPosition(rotation.set(0, -0.014, 0));
      rotate(spine, 0.012 * breath + 0.033 * offer, 0.04 * look + 0.62 * turn, -support * 0.053 + 0.024 * shift);
      rotate(
        chest,
        -0.032 * breath - 0.014 * offer,
        0.051 * look + 0.38 * turn,
        support * (0.023 + 0.027 * offer) - 0.013 * shift,
      );
      rotate(head, pitch + 0.031 * breath + 0.055 * offer, 0.72 * yaw + 0.2 * look, 0.026 * look - 0.013 * shift);
      for (const { s, shoulder, arm, elbow, wrist, thigh, shin, foot } of limbs) {
        // Turn out the toes and let one hand settle further forward between gestures.
        const planted = s === support;
        const pose = legPose(planted ? -0.123 : 0.088, 0.014);
        rotate(thigh, pose.thigh, s * (planted ? 0.12 : 0.35));
        rotate(shin, pose.knee);
        rotate(foot, pose.foot);
        const lead = s === greeting;
        const lift = lead ? offer : 0;
        rotate(shoulder, 0, -s * 0.07 * lift, s * 0.03 * lift);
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
