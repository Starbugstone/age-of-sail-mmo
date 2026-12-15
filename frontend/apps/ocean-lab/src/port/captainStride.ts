import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { gait } from './gait';
import { walkSpeed, routeSpeed } from './walk';

// Metres between consecutive left/right footfalls. Walking and running
// share the support phase, but have different amounts of time in flight.
const walkStep = 0.74,
  runStep = 1.56;
const stopTime = 0.32;
const stepLength = (run: number) => walkStep + (runStep - walkStep) * run;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
function ease(x: number) {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
}

// Captain bind offsets in metres, including the slight bend at the knee.
const thigh = Math.hypot(0.415, 0.017);
const shin = Math.hypot(0.398, 0.017);
const thighRest = Math.atan2(0.017, 0.415);
const shinRest = Math.atan2(0.017, 0.398);

// Hermite interpolation with tangents in metres per cycle. The return is
// slower behind the body as the knee folds, then the heel comes through.
function arc(u: number, from: number, to: number, out = 0, into = 0) {
  return from + (to - from) * ease(u) + u * (1 - u) * ((1 - u) * out - u * into);
}

function floorHeight(pitch: number, toes: number) {
  const sin = Math.sin(pitch),
    cos = Math.cos(pitch);
  const heel = 0.094 * cos + Math.max(-0.08 * sin, 0.02 * sin);
  const ball = 0.091 * cos + 0.122 * sin;
  return Math.max(heel, ball + Math.max(0, 0.08 * Math.sin(pitch + toes) - 0.009));
}

// The ankle passes under the hip at t=0. Stay fixed to one paving stone until
// push-off, then return to the next with matching velocity at both contacts.
function path(t: number, running: boolean) {
  const ramp = (start: number, end: number) => ease((t - start) / (end - start));
  const release = running ? 0.122 : 0.275;
  const land = running ? 0.921 : 0.746;
  const flight = clamp((t - release) / (land - release));
  const push = running ? ramp(0.01, 0.259) : ramp(0.13, 0.4);
  const recover = running ? ramp(0.441, 0.755) : ramp(0.41, 0.657);
  const strike = running ? ramp(0.694, 0.824) : ramp(0.59, 0.72);
  const flat = ramp(land, running ? 1 : 0.881);
  const pitch = (running ? 1.22 : 0.83) * push * (1 - recover) - (running ? 0.118 : 0.213) * strike * (1 - flat);
  // Bend at the ball so the toe still supports the boot when the heel lifts.
  const toes = -Math.max(0, pitch) * (1 - ease(flight * 2.4));
  const sin = Math.sin(pitch),
    cos = Math.cos(pitch);
  const sole = floorHeight(pitch, toes);
  const pivot = pitch < 0 ? -0.08 : 0.122;
  const high = Math.sin(Math.PI * flight) ** 2;
  // Ease off and on to the contact surface, leaving the vertical path
  // independent of the changing boot angle through the middle of the swing.
  const transition = running ? (flight < 0.5 ? 0.089 : 0.154) : 0.25;
  const air = ease(Math.min(flight, 1 - flight) / transition);
  const raised = running ? 0.18 + 0.229 * high : 0.145 + 0.105 * high;
  const stride = 2 * (running ? runStep : walkStep);
  const back = running ? 0.306 : 0.32,
    front = running ? 0.808 : 0.691;
  const behind = running ? -0.575 : -0.438,
    ahead = running ? 0.354 : 0.394;
  let stroke;
  if (t <= release) stroke = -stride * t;
  else if (t < back)
    stroke = arc((t - release) / (back - release), -stride * release, behind, -stride * (back - release));
  else if (t < front) {
    const u = (t - back) / (front - back);
    stroke = arc(u, behind, ahead) - (running ? 0.135 : 0.085) * (4 * u * (1 - u)) ** 2;
  } else if (t < land)
    stroke = arc((t - front) / (land - front), ahead, stride * (1 - land), 0, -stride * (land - front));
  else stroke = stride * (1 - t);
  return {
    pitch,
    toes,
    y: sole + air * (raised - sole),
    z: stroke + 0.094 * sin + pivot * (1 - cos),
  };
}

function boot(t: number, run: number, weight: number, side: number) {
  if (weight === 1 && (run === 0 || run === 1)) return path(t, run === 1);
  // Blend positions, not contact times. Blending the durations themselves
  // makes the front boot outrun the leg halfway through a change of gait.
  const walk = path(t, false),
    sprint = path(t, true);
  const a = weight * (1 - run),
    b = weight * run;
  const pitch = a * walk.pitch + b * sprint.pitch,
    toes = a * walk.toes + b * sprint.toes;
  return {
    pitch,
    toes,
    y: Math.max(floorHeight(pitch, toes), 0.094 * (1 - weight) + a * walk.y + b * sprint.y),
    z: side * 0.047 * (1 - weight) + a * walk.z + b * sprint.z,
  };
}

// Keep the support boot in place on key-up. The other foot takes a short
// closing step first. Restart from the current pose if another key arrives.
function footwork(side: number) {
  const rest = { pitch: 0, toes: 0, y: 0.094, z: side * 0.047 };
  let last = rest,
    from = rest,
    moving = false,
    elapsed = Infinity,
    support = false;
  return (dt: number, t: number, run: number, weight: number, active: boolean) => {
    if (active !== moving) {
      moving = active;
      from = last;
      elapsed = 0;
      support = t < 0.25 || t >= 0.75;
    }
    elapsed += dt;
    if (!moving && elapsed >= stopTime) return (last = rest);
    const goal = moving ? boot(t, run, weight, side) : rest;
    if (moving && (elapsed >= 0.13 || from === rest)) return (last = goal);
    // A boot still in the air can land directly under the body. A planted
    // boot waits until its partner has arrived before leaving the ground.
    const planted = from.y <= floorHeight(from.pitch, from.toes) + 0.002;
    const wait = support && planted && !moving ? 1 : 0;
    const step = clamp(moving ? elapsed / 0.13 : (2 * elapsed) / stopTime - wait);
    const amount = ease(step);
    const lift = Math.min(0.046, Math.abs(goal.z - from.z) * 0.24) * Math.sin(Math.PI * step) ** 2;
    const pitch = from.pitch + (goal.pitch - from.pitch) * amount;
    const toes = from.toes + (goal.toes - from.toes) * amount;
    last = {
      pitch,
      toes,
      y: Math.max(floorHeight(pitch, toes), from.y + (goal.y - from.y) * amount + lift),
      z: from.z + (goal.z - from.z) * amount,
    };
    return last;
  };
}

// A soft limit just inside full extension prevents the knee snapping straight
// as it takes the weight. Apply it to the whole body, never to the planted boot.
function limit(height: number, maximum: number) {
  const margin = 0.014;
  return Math.min(height, maximum) - Math.max(0, margin - Math.abs(height - maximum)) ** 2 / (4 * margin);
}

export function captainStride(bones: Map<string, TransformNode>) {
  const hips = bones.get('Hips')!,
    spine = bones.get('Spine')!,
    chest = bones.get('Chest')!;
  const neck = bones.get('Neck')!,
    head = bones.get('Head')!;
  const ponytail = bones.get('Ponytail')!,
    bag = bones.get('Satchel')!;
  const joint = (name: string) => {
    const rotation = Quaternion.Identity();
    bones.get(name)!.rotationQuaternion = rotation;
    return rotation;
  };
  const limbs = ['L', 'R'].map((side, i) => ({
    sign: i ? 1 : -1,
    step: footwork(i ? 1 : -1),
    thigh: joint('Thigh' + side),
    shin: bones.get('Shin' + side)!,
    foot: joint('Foot' + side),
    toes: bones.get('Toes' + side)!,
    tail: bones.get('Tail' + side)!,
    shoulder: bones.get('Shoulder' + side)!,
    arm: bones.get('Arm' + side)!,
    elbow: bones.get('Elbow' + side)!,
    wrist: bones.get('Wrist' + side)!,
    fingers: bones.get('Fingers' + side)!,
  }));
  const pelvis = new Quaternion(),
    inverse = new Quaternion(),
    rotation = new Quaternion();
  const pitch = new Quaternion(),
    axis = new Vector3();
  let stopHeight = 0.91,
    stopping = stopTime;
  let cycle = 0.5,
    fade = 0,
    pace = 0,
    steering = 0;
  return (dt: number, speed: number, clock: number, reduced: boolean, turning: number) => {
    const moving = speed > 0.001;
    const run = clamp((speed - walkSpeed) / (routeSpeed - walkSpeed));
    fade = clamp(fade + dt * (moving ? 6.5 : -1 / stopTime));
    const weight = ease(fade),
      idle = 1 - weight;
    if (moving) {
      cycle = (cycle + (dt * speed) / (2 * stepLength(run))) % 1;
      pace += (run - pace) * (1 - Math.exp(-dt * 17));
    } else if (!fade) {
      cycle = 0.5;
      pace = 0;
    }
    steering += (-turning - steering) * (1 - Math.exp(-dt * 10));
    const body = gait(cycle, weight, pace);
    const breath = reduced ? 0 : Math.sin(clock * 2.2) * idle;
    const glance = reduced ? 0 : Math.sin(clock * 0.89) * idle;
    const turn = weight * steering;
    const support = weight * Math.cos(2 * Math.PI * cycle);
    const roll = body.roll - 0.09 * turn;
    const yaw = body.yaw + 0.08 * turn;

    hips.rotation.set(body.pelvisPitch, body.pelvisYaw + 0.045 * idle, body.pelvisRoll);
    Quaternion.FromEulerVectorToRef(hips.rotation, pelvis);
    pelvis.conjugateToRef(inverse);
    const walkingDrop = 0.048 - 0.026 * Math.cos(4 * Math.PI * cycle) - 0.55 * body.rise;
    const runningDrop = 0.058 - 0.8 * body.runningRise;
    let height = 0.91 - weight * (walkingDrop + (runningDrop - walkingDrop) * pace);
    // Stay on the support leg until the first closing step has landed.
    stopping = moving ? 0 : Math.min(stopTime, stopping + dt);
    if (!moving) height = stopHeight + (0.91 - stopHeight) * ease((2 * stopping) / stopTime - 1);
    const legs = limbs.map(({ sign, step }) => {
      const goal = step(dt, (cycle + (sign < 0 ? 0.5 : 0)) % 1, pace, weight, moving);
      axis.set(sign * 0.092, -0.003, 0).rotateByQuaternionToRef(pelvis, axis);
      const x = sign * 0.117 - axis.x - body.shift;
      const z = goal.z - axis.z;
      const ankle = goal.y - axis.y;
      // The thigh and calf flare by 15 and 10 mm respectively in the bind pose.
      const reach = Math.sqrt((thigh + shin - 0.004) ** 2 + 0.025 ** 2 - x * x - z * z);
      height = limit(height, ankle + reach);
      return { x, z, ankle, goal };
    });
    if (moving) stopHeight = height;
    hips.position.set(body.shift, height, 0);
    spine.rotation.set(
      body.waistPitch - hips.rotation.x + 0.007 * breath,
      body.waistYaw - hips.rotation.y - 0.012 * idle,
      body.waistRoll - hips.rotation.z - 0.025 * idle + 0.014 * glance,
    );
    chest.rotation.set(
      body.pitch - body.waistPitch - 0.022 * breath,
      yaw - body.waistYaw - 0.019 * idle + 0.025 * glance,
      roll - body.waistRoll + 0.011 * idle - 0.006 * breath,
    );
    // The collar leads the gaze around a corner. Split the counterturn across
    // neck and skull so the chin doesn't snap sideways with the jacket.
    const gaze = body.gazeYaw - yaw + 0.21 * turn;
    neck.rotation.set(-0.39 * body.pitch, 0.42 * gaze, -0.38 * roll);
    head.rotation.set(
      -0.49 * body.pitch + body.gazePitch + 0.014 * breath,
      0.58 * gaze + 0.031 * idle + 0.063 * glance,
      -0.62 * roll + body.gazeRoll + 0.009 * idle - 0.015 * glance,
    );
    ponytail.rotation.set(
      weight * (0.08 + 0.18 * pace) - 0.055 * body.recoil,
      0.38 * body.yaw,
      -1.02 * body.yaw + 0.083 * support + 0.047 * glance,
    );
    bag.rotation.set(weight * (0.045 + 0.07 * pace) - 0.038 * body.recoil, 0.15 * body.yaw, -1.7 * body.shift);
    for (const [i, limb] of limbs.entries()) {
      const { sign } = limb;
      const { x, z, ankle, goal } = legs[i]!;
      const down = height - ankle;
      const vertical = Math.sqrt(down * down + x * x - 0.025 ** 2);
      const bank = Math.atan2(x, down) - Math.atan2(sign * 0.025, vertical);
      const knee = Math.acos((vertical ** 2 + z ** 2 - thigh ** 2 - shin ** 2) / (2 * thigh * shin));
      const bend = Math.atan2(shin * Math.sin(knee), thigh + shin * Math.cos(knee));
      const lift = thighRest - Math.atan2(z, vertical) - bend;
      // Undo the parent's orientation, incline the leg into the support plane
      // and solve the knee there. The foot then undoes the bank to land flat.
      Quaternion.RotationYawPitchRollToRef(0, 0, bank, rotation);
      Quaternion.RotationYawPitchRollToRef(0, lift, 0, pitch);
      rotation.multiplyInPlace(pitch);
      inverse.multiplyToRef(rotation, limb.thigh);
      limb.shin.rotation.x = knee - thighRest - shinRest;
      Quaternion.RotationYawPitchRollToRef(0, limb.shin.rotation.x, 0, pitch);
      rotation.multiplyInPlace(pitch);
      Quaternion.RotationYawPitchRollToRef(0, goal.pitch, 0, pitch);
      rotation.conjugateInPlace().multiplyToRef(pitch, limb.foot);
      limb.toes.rotation.x = goal.toes;
      const arm = body.arm(sign);
      const power = weight * pace;
      limb.shoulder.rotation.set(0, sign * arm.lead, arm.lift);
      limb.arm.rotation.set(
        0.05 + arm.swing + 0.245 * power + sign * 0.06 * idle + 0.017 * breath,
        -sign * (0.093 + 0.16 * power - 0.16 * arm.swing),
        sign * (0.055 * weight + 0.026 * power + 0.032 * arm.swing) - 0.42 * roll - arm.lift,
      );
      limb.elbow.rotation.x = -0.12 - 0.12 * weight - 1.05 * power - 0.07 * sign * idle - arm.bend - 0.033 * breath;
      limb.wrist.rotation.set(0.048 + arm.follow, -sign * (0.11 + 0.17 * arm.swing), -sign * (0.052 + 0.094 * power));
      limb.fingers.rotation.z = -sign * (0.12 + 0.14 * arm.swing + 0.73 * power);
      limb.tail.rotation.set(
        Math.max(0, lift) * 0.94 + 0.055 * weight + 0.08 * power - 0.025 * body.recoil,
        -0.35 * body.yaw,
        sign * (0.023 + 0.027 * pace) * support ** 2,
      );
    }
  };
}
