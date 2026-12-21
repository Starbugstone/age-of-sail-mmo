import type { ShipVisualSpec } from '@aos/contracts';
import brig from './specs/hero-merchant.json';
import rules from '@shared/data/ships/repairs.json';

// Damage control is a visual watch. The yard alone can restore settled points.
export const badlyDamaged = 1 - rules.batteredHull / rules.maxHull;
export const scarred = 1 - rules.scarredHull / rules.maxHull;

/** Another captain can see the general state of the ship from its silhouette. */
export function visibleWear(wear?: 'scarred' | 'battered') {
  if (wear === 'battered') return 1 - (rules.batteredHull + rules.rescueHull) / (2 * rules.maxHull);
  if (wear === 'scarred') return 1 - (rules.scarredHull + rules.batteredHull) / (2 * rules.maxHull);
  return 0;
}

export function smokeStrength(damage: number, prior: number, hidden: boolean) {
  if (hidden) return 0;
  const embers = prior >= badlyDamaged ? 0.22 + 1.2 * (prior - badlyDamaged) : 0;
  return damage > prior ? Math.max(embers, damage - 0.5) : embers;
}

// build.py scales the same loft on three independent axes. The stern lights share a mounting height.
export function loftScale(spec: ShipVisualSpec) {
  return {
    x: brig.beamM / spec.beamM,
    y: brig.anchors.lanternPort.y / spec.anchors.lanternPort!.y,
    z: brig.lengthM / spec.lengthM,
  };
}

export const hullDamage = `
varying vec3 vLoft;

float timberScar(vec3 delta, float wear, float onset) {
  float growth = smoothstep(onset, onset + .36, wear);
  return length(delta) + 2.4 * (1. - growth) - .55 * wear;
}

vec3 batteredTimber(vec3 paint, float wear) {
  vec3 p = vLoft;
  float side = sign(p.x);
  p.x = abs(p.x);
  // Progress from the quarters along the waterline, then through the upper works.
  vec3 flank = vec3(p.x, p.y, p.z + side * .76);
  float d = timberScar((flank - vec3(3.76, 2.63, -7.9)) * vec3(1., 1.24, .69), wear + .21, 0.);
  d = min(d, timberScar((flank - vec3(3.15, 2.12, 8.6)) * vec3(1., 1.55, .81), wear, .09));
  d = min(d, timberScar((flank - vec3(3.94, 1.21, -.86)) * vec3(1., 1.72, .6), wear, .25));
  d = min(d, timberScar((p - vec3(2.4, 3.32, 4.9)) * vec3(1.34, 1., .64), wear, .39));
  d = min(d, timberScar((p - vec3(1.62, 4.25, -9.7)) * vec3(1.3, 1., .72), wear, .28));
  vec3 stern = vec3(vLoft.xy, p.z + 14.);
  d = min(d, timberScar((stern - vec3(-1.06, 2.32, .21)) * vec3(.87, 1.4, .78), wear + .16, 0.));
  d = min(d, timberScar((stern - vec3(2.18, 4.64, -.93)) * vec3(1.1, 1.6, 1.), wear, .37));

  // Cut daylight through the raised rails only. Keep the unmodelled hull interior in shadow.
  float rail = timberScar((flank - vec3(3.56, 4.73, -10.2)) * vec3(1.42, 1.45, .73), wear, .18);
  rail = min(rail, timberScar((flank - vec3(2.05, 4.07, 12.35)) * vec3(1.7, 1.6, .82), wear, .49));
  d = min(d, rail);
  float across = p.z < -13. ? p.x : p.z;
  float grain = p.y * 3.7 - across * across * .023;
  float shear = sin(grain * 2.1 + across * 4.4);
  float plank = fract(52.982 * fract(floor(grain) * .06711 + floor(across * .67) * .00584));
  float chip = .13 * sin(grain * 6. + across + shear) + .06 * sin(grain * 17. - across * 2.7);
  chip += .12 * shear + .09 * sin(across * 11. + grain * 2.);
  float split = chip + .42 * (plank - .5);
  if (rail + .55 * split < .25) discard;
  float edge = d + split;
  float soot = 1. - smoothstep(.5, 2.05, d + split * .58);
  float raw = 1. - smoothstep(.015, .24, abs(edge - .59));
  float cavity = 1. - smoothstep(.24, .54, edge);
  vec3 timber = mix(paint * (1. - .92 * soot), vec3(.5, .235, .082) * (.19 + .52 * plank + .16 * shear), raw);
  return mix(timber, vec3(.006, .003, .002) + paint * (.13 * plank), cavity);
}
`;
