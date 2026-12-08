import type { QualityPreset } from '@aos/contracts';

/** Successive circular rings share their entire edge. Close samples resolve the wind sea.
 * Radial spacing grows with distance, to a 24 km radius within the lab camera's far plane. */
export function buildGrid(quality: QualityPreset) {
  const spokes = { low: 80, medium: 128, high: 192 }[quality];
  const positions: number[] = [0, 0, 0],
    indices: number[] = [];
  let radius = 0,
    previous = 0;
  while (radius < 24000) {
    radius += Math.max(
      quality === 'high' ? 0.85 : quality === 'medium' ? 1.25 : 1.9,
      radius * ((Math.PI * 2) / spokes) * 0.92,
      Math.max(0, radius - 650) * 0.46,
    );
    // The full spectrum supports the hull. Outside its footprint, Y carries the ring spacing
    // for the vertex shader's wavelength filter (the actual surface elevation comes from waves).
    const spacing = Math.max((radius * Math.PI * 2) / spokes, Math.max(0, radius - 650) * 0.46);
    const filterSpacing = spacing * Math.min(1, Math.max(0, (radius - 24) / 24));
    const start = positions.length / 3;
    for (let j = 0; j < spokes; j++) {
      const angle = (Math.PI * 2 * j) / spokes,
        next = (j + 1) % spokes;
      positions.push(radius * Math.sin(angle), filterSpacing, radius * Math.cos(angle));
      if (previous === 0) indices.push(0, start + j, start + next);
      else indices.push(previous + j, start + j, start + next, previous + j, start + next, previous + next);
    }
    previous = start;
  }
  return { positions, indices };
}
