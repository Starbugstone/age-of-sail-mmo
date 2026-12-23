import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';

/** Linear colour. */
export type Pigment = readonly [number, number, number];

export const SAIL_MARKS = { plain: 0, stripes: 1, band: 2, gores: 3, roundel: 4 } as const;
export const FLAGS = {
  house: 0,
  horizontal: 1,
  vertical: 2,
  cross: 3,
  saltire: 4,
  moons: 5,
  canton: 6,
  lozenge: 7,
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
vec3 markedSail(vec2 sheet) {
  float kind = sailMark.w, on;
  if (kind < 1.5) on = step(.5, fract(3. * sheet.x + .25));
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
  else { float d = abs(p.x) * .62 + abs(p.y); charge = step(d, .42); edge = step(d, .2); }
  return mix(mix(flagField.rgb, flagCharge, charge), flagEdge, clamp(edge, 0., 1.));
}
`;
