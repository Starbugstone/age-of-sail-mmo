import tracks from './stride.json';

type Channel = keyof typeof tracks.walk;

// Periodic Catmull–Rom keeps velocity continuous through each key and the loop seam.
function sample(keys: number[], cycle: number) {
  const x = (cycle - Math.floor(cycle)) * keys.length;
  const i = Math.floor(x);
  const t = x - i;
  const a = keys[(i + keys.length - 1) % keys.length]!,
    b = keys[i % keys.length]!,
    c = keys[(i + 1) % keys.length]!,
    d = keys[(i + 2) % keys.length]!;
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

/**
 * CMU 35_01 / 35_17, fitted by assets/blender/captain/measure.py. Positive X
 * is in mid-support at cycle zero. The tracks describe world orientations,
 * so subtract the parent's attitude once when posing each section of the back.
 */
export function gait(cycle: number, weight: number, run = 0) {
  const read = (key: Channel, walkScale = 1, runScale = 1, time = cycle) =>
    (weight / 1000) *
    ((run === 1 ? 0 : (1 - run) * walkScale * sample(tracks.walk[key], time)) +
      (run === 0 ? 0 : run * runScale * sample(tracks.run[key], time)));
  // The brig captain walks briskly in a long stiff coat. Open the recorded
  // counterturn through the ribs and carry the weight over the supporting boot.
  const shift = read('shift', 1.52, 0.65) + weight * run * 0.015 * Math.cos(2 * Math.PI * cycle);
  const rise = sample(tracks.walk.rise, cycle) / 1000;
  const runningRise = sample(tracks.run.rise, cycle + 0.062) / 1000;
  const lean = weight * (0.075 + 0.157 * run);
  const yaw = read('chestYaw', 3.08, 1.12);
  const roll = read('chestRoll', 1.38, 1.14) - 1.55 * shift;
  const pitch = lean + read('chestPitch', 1.16, 1.08);
  const recoil = read('chestPitch', 31, 21);
  const arm = (side: number) => {
    const time = cycle + (side < 0 ? 0.5 : 0);
    const swing = read('swing', 2.26, 1.66, time);
    // Let the shoulder slide around the ribs ahead of the elbow and hand.
    const lead = read('swing', 0.42, 0.21, time + 0.045);
    return {
      swing,
      lead,
      lift: 0.18 * lead + 0.38 * roll - side * (0.024 * recoil + 0.023 * swing),
      bend: read('elbow', 1.35, 1.16, time),
      follow: read('swing', 0.71, 0.36, time - 0.07),
    };
  };
  return {
    shift,
    rise,
    runningRise,
    pitch,
    yaw,
    roll,
    recoil,
    pelvisPitch: read('pelvisPitch', 0.8, 0.72),
    pelvisYaw: read('pelvisYaw', 1.75, 0.87),
    pelvisRoll: read('pelvisRoll', 0.78, 0.92),
    waistPitch: 0.65 * lean + read('waistPitch', 1.12, 0.95),
    waistYaw: read('waistYaw', 1.12, 0.57) + 0.24 * yaw,
    waistRoll: read('waistRoll', 1.35, 0.72) - 2.62 * shift,
    gazePitch: read('headPitch', 1.1, 0.7),
    gazeYaw: read('headYaw', 0.85, 0.27),
    gazeRoll: read('headRoll', 0.62, 1),
    arm,
  };
}
