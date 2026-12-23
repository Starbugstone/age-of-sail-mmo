import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { Pigment, ShipDress } from '@aos/contracts';

export type { Pigment };

export const SAIL_MARKS = {
  plain: 0,
  stripes: 1,
  band: 2,
  gores: 3,
  roundel: 4,
  sun: 5,
  moon: 6,
  star: 7,
  hand: 8,
  bird: 9,
  eye: 10,
  anchor: 11,
  rose: 12,
  island: 13,
} as const;
export const FLAGS = {
  house: 0,
  horizontal: 1,
  vertical: 2,
  cross: 3,
  saltire: 4,
  moons: 5,
  canton: 6,
  lozenge: 7,
  roundel: 8,
} as const;

/** How one owner turns out a ship. Uniforms only: every ship keeps the same shaders and maps. */
export interface Livery {
  /** Paint of the sheer strake, instead of the house blue. */
  readonly paint?: Pigment;
  /** Multiplies the oak of sides and deck. */
  readonly timber?: Pigment;
  /** Multiplies the cloth: thin worn canvas, then deep folds. */
  readonly sails?: Pigment;
  readonly folds?: Pigment;
  readonly mark?: { readonly pattern: keyof typeof SAIL_MARKS; readonly pigment: Pigment };
  readonly flag?: { readonly design: keyof typeof FLAGS; readonly colours: readonly [Pigment, Pigment, Pigment] };
  /** The flag is struck: this ship flies colours of her own. */
  readonly bareStaff?: boolean;
}

/** A captain's choices over the livery the ship came with. */
export function dressed(own: Livery = {}, { paint, mark, flag }: ShipDress): Livery {
  const pattern = mark?.pattern as keyof typeof SAIL_MARKS;
  const design = flag?.design as keyof typeof FLAGS;
  return {
    ...own,
    ...(paint && { paint }),
    ...(mark && pattern in SAIL_MARKS && { mark: { ...mark, pattern } }),
    ...(flag && design in FLAGS && { flag: { ...flag, design } }),
  };
}

const white: Pigment = [1, 1, 1];

export const liveryUniforms = {
  ubo: [
    { name: 'hullPaint', size: 4, type: 'vec4' },
    { name: 'timberTone', size: 3, type: 'vec3' },
    { name: 'sailDye', size: 3, type: 'vec3' },
    { name: 'foldDye', size: 3, type: 'vec3' },
    { name: 'sailMark', size: 4, type: 'vec4' },
    { name: 'flagField', size: 4, type: 'vec4' },
    { name: 'flagCharge', size: 3, type: 'vec3' },
    { name: 'flagEdge', size: 3, type: 'vec3' },
  ],
  fragment:
    ' uniform vec4 hullPaint, sailMark, flagField; uniform vec3 timberTone, sailDye, foldDye, flagCharge, flagEdge;',
};

export function bindLivery(buffer: UniformBuffer, { paint, timber, sails, folds, mark, flag }: Livery) {
  buffer.updateFloat4('hullPaint', ...(paint ?? white), Number(!!paint));
  buffer.updateFloat3('timberTone', ...(timber ?? white));
  buffer.updateFloat3('sailDye', ...(sails ?? white));
  buffer.updateFloat3('foldDye', ...(folds ?? sails ?? white));
  buffer.updateFloat4('sailMark', ...(mark?.pigment ?? white), SAIL_MARKS[mark?.pattern ?? 'plain']);
  const [field, charge, edge] = flag?.colours ?? [white, white, white];
  buffer.updateFloat4('flagField', ...field, FLAGS[flag?.design ?? 'house']);
  buffer.updateFloat3('flagCharge', ...charge);
  buffer.updateFloat3('flagEdge', ...edge);
}

export const liveryGlsl = `
// Painted into the cloth: the weave and seams of the sheet stay on top.
float inside(float d) { float soft = max(.012, fwidth(d)); return 1. - smoothstep(-soft, soft, d); }
float stroke(vec2 p, vec2 a, vec2 b, float r) {
  vec2 along = b - a;
  return length(p - a - along * clamp(dot(p - a, along) / dot(along, along), 0., 1.)) - r;
}
// A captain's own device on each sail, one unit high from the middle, y up.
float emblem(float kind, vec2 p) {
  float r = length(p), a = atan(p.x, p.y);
  if (kind < 5.5) return max(inside(r - .46), inside(r - .58 - .42 * pow(.5 + .5 * cos(12. * a), 2.)) * step(.55, r));
  if (kind < 6.5) return inside(max(r - .92, .74 - length(p - vec2(.34, .12))));
  if (kind < 7.5) return inside(r - .24 - .76 * pow(abs(cos(4. * a)), 9.));
  if (kind < 8.5) {
    float d = max(abs(p.x) - .36, abs(p.y + .42) - .4);
    for (float i = -1.5; i < 2.; i++) d = min(d, stroke(p, vec2(.22 * i, -.1), vec2(.27 * i, .86 - .12 * abs(i)), .095));
    d = min(d, stroke(p, vec2(.3, -.5), vec2(.74, -.02), .1));
    return inside(max(d, .13 - length((p - vec2(0., -.36)) * vec2(.75, 1.2))));
  }
  if (kind < 9.5) {
    float wing = abs(p.y - .1 - .62 * sqrt(abs(p.x)) + .42 * p.x * p.x) - .2 * max(0., 1. - abs(p.x));
    vec2 q = p - vec2(0., -.05);
    float body = length(q * vec2(3.2, 1.25)) - .55;
    float tail = max(abs(abs(p.x) - .16 * (-.5 - p.y) * 2.) - .055, max(p.y + .5, -.98 - p.y));
    return inside(min(max(wing, abs(p.x) - 1.05), min(body * .5, tail)));
  }
  if (kind < 10.5) {
    float lids = max(length(p - vec2(0., -.62)) - 1.18, length(p - vec2(0., .62)) - 1.18);
    return max(inside(max(lids, .42 - r)), inside(r - .2));
  }
  if (kind < 11.5) {
    float d = min(stroke(p, vec2(0., .6), vec2(0., -.8), .085), stroke(p, vec2(-.36, .42), vec2(.36, .42), .075));
    d = min(d, abs(length(p - vec2(0., .76)) - .16) - .055);
    d = min(d, max(abs(length(p - vec2(0., -.16)) - .68) - .09, p.y + .3));
    vec2 q = vec2(abs(p.x), p.y);
    return inside(min(d, max(stroke(q, vec2(.66, -.34), vec2(.62, -.1), .13), -.42 - p.y)));
  }
  if (kind < 12.5) {
    float rays = min(r - .12 - .88 * pow(abs(cos(2. * a)), 7.), r - .1 - .52 * pow(abs(sin(2. * a)), 7.));
    return max(inside(rays), inside(abs(r - .7) - .035));
  }
  float side = abs(p.x + .04);
  float isle = max(p.y - .36 + 1.25 * pow(side, .72) + .05 * sin(17. * p.x), -.62 - p.y);
  float smoke = min(length(p - vec2(.02, .52)) - .12, min(length(p - vec2(.13, .7)) - .15, length(p - vec2(.0, .9)) - .12));
  float swell = max(abs(p.y + .76 + .035 * sin(14. * p.x)) - .04, abs(p.x) - .95);
  return inside(min(min(isle, smoke), swell));
}
vec3 markedSail(vec2 sheet) {
  float kind = sailMark.w, on;
  // The jibs, forward of the foremast, are cut too much on the cross to carry a device.
  if (kind > 4.5) on = emblem(kind, (sheet - vec2(.5, .47)) * vec2(3.8, -3.)) * step(vLoft.z, 8.);
  else if (kind < 1.5) on = step(.5, fract(3. * sheet.x + .25));
  else if (kind < 2.5) on = step(.36, sheet.y) - step(.6, sheet.y);
  else if (kind < 3.5) on = step(abs(sheet.x - .5) * 1.5 + .12, sheet.y);
  else on = 1. - smoothstep(.2, .215, length((sheet - vec2(.5, .47)) * vec2(1.25, 1.)));
  return mix(vec3(1.), sailMark.rgb, .88 * on);
}

// x runs from the hoist to the fly, y down from the head.
vec3 flagDesign(vec2 at) {
  vec2 p = (at - .5) * vec2(1.7, 1.);
  float kind = flagField.w, charge = 0., edge = 0.;
  if (kind < 1.5) { charge = step(.333, at.y); edge = step(.667, at.y); }
  else if (kind < 2.5) { charge = step(.333, at.x); edge = step(.667, at.x); }
  else if (kind < 3.5) { float d = min(abs(p.x + .22), abs(p.y)); charge = step(d, .13); edge = step(d, .07); }
  else if (kind < 4.5) { float d = abs(abs(p.x) * .6 - abs(p.y)); charge = step(d, .1); edge = step(d, .045); }
  else if (kind < 5.5) {
    // Three new moons, points up, between two bands.
    vec2 q = vec2(fract(at.x * 3.) - .5, at.y - .5) * vec2(.57, 1.);
    charge = step(length(q), .2) * step(.165, length(q - vec2(0., -.08)));
    edge = step(.84, at.y) + step(at.y, .16);
  }
  else if (kind < 6.5) { charge = step(.5, fract(at.y * 3.5)); edge = step(at.x, .42) * step(at.y, .57); }
  else if (kind < 7.5) { float d = abs(p.x) * .62 + abs(p.y); charge = step(d, .42); edge = step(d, .2); }
  else charge = step(length(p), .27);
  return mix(mix(flagField.rgb, flagCharge, charge), flagEdge, clamp(edge, 0., 1.));
}
`;
