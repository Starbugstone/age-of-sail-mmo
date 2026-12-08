/**
 * Writes one instance matrix (Babylon row-major, 16 floats at `k`) from a pose. Heading is clockwise
 * from north, pitch head-up and roll right-side-down: the ships' convention (`poseToTransform` in
 * @aos/ships), so an animal and a hull given the same angles point the same way.
 */
export function writePoseMatrix(
  m: Float32Array,
  k: number,
  x: number,
  y: number,
  z: number,
  heading: number,
  pitch: number,
  roll: number,
  scale: number,
): void {
  const ch = Math.cos(heading),
    sh = Math.sin(heading),
    cp = Math.cos(pitch),
    sp = Math.sin(pitch),
    cr = Math.cos(roll),
    sr = Math.sin(roll);
  m[k] = scale * (cr * ch + sr * sp * sh);
  m[k + 1] = scale * (-sr * cp);
  m[k + 2] = scale * (-cr * sh + sr * sp * ch);
  m[k + 3] = 0;
  m[k + 4] = scale * (sr * ch - cr * sp * sh);
  m[k + 5] = scale * (cr * cp);
  m[k + 6] = scale * (-sr * sh - cr * sp * ch);
  m[k + 7] = 0;
  m[k + 8] = scale * (cp * sh);
  m[k + 9] = scale * sp;
  m[k + 10] = scale * (cp * ch);
  m[k + 11] = 0;
  m[k + 12] = x;
  m[k + 13] = y;
  m[k + 14] = z;
  m[k + 15] = 1;
}
