import { clamp } from '@aos/contracts';
import look from '@shared/data/ocean/cloud-shadow.json';
import sky from '@shared/data/ocean/sky.json';

const K = sky.deck.curve;
const PERIOD = sky.deck.tilePeriod;
const { deckHeightM } = sky.drift;

interface Point {
  x: number;
  z: number;
}

function ramp(from: number, to: number, x: number): number {
  const t = clamp((x - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Height of the curved deck, in deck heights, over a point p deck heights away (deckRay().y in sky.ts). */
export function deckLift(p: Point): number {
  const lift = 1 - K * (p.x * p.x + p.z * p.z);
  return Math.max(0, (2 * lift) / (1 + Math.sqrt(Math.max(0, 1 + 4 * K * lift))));
}

/**
 * How far toward the sun a cloud stands from its shadow, per deck height it stands above the
 * shaded ground. A low sun would throw the shadow many deck heights away: the reach is capped,
 * and cloudShadowStrength() has faded the shadows out by then.
 */
export function shadowReach(sun: { x: number; y: number; z: number }): Point {
  const y = Math.max(sun.y, 1e-4);
  const x = sun.x / y,
    z = sun.z / y;
  const scale = Math.min(1, look.sun.maxReach / Math.max(1e-6, Math.hypot(x, z)));
  return { x: x * scale, z: z * scale };
}

/**
 * The deck point whose cloud shades a place `ground` deck heights east and north of the ship and
 * `height` deck heights above the sea. The deck is the one the dome draws (cloudDrift.ts), seen from
 * the ship: a cloud at deck point p hangs deckLift(p) high and its shadow falls down-sun of it. One
 * step from the flat deck is enough because the deck curves slowly.
 */
export function shadowDeckPoint(ground: Point, height: number, reach: Point): Point {
  const flat = Math.max(0, 1 - height);
  const up = deckLift({ x: ground.x + reach.x * flat, z: ground.z + reach.z * flat });
  const fall = Math.max(0, up - height);
  return { x: ground.x + reach.x * fall, z: ground.z + reach.z * fall };
}

/**
 * Where deck point p lies on the shadow tile (art/bake_cloud_shadow.py): the deck laid out flat,
 * east to the right and north up, one tile period across with the atlas zenith in the middle.
 * The texture repeats, as the deck does, so the coordinates are not wrapped here.
 */
export function shadowTileUV(p: Point): { u: number; v: number } {
  return { u: p.x / PERIOD + 0.5, v: p.z / PERIOD + 0.5 };
}

/**
 * Strength of the cloud shadows, from zero to one. They need a sun high enough to throw them and a
 * sky open enough for sunlight to reach the sea between the clouds: zero at night, at a low sun
 * and under the closed deck of a storm.
 */
export function cloudShadowStrength(day: number, overcast: number, sunY: number): number {
  const { sun, overcast: closed } = look;
  return clamp(day, 0, 1) * ramp(sun.fadeFromY, sun.fadeToY, sunY) * (1 - ramp(closed.from, closed.to, overcast));
}

/**
 * Cloud densities on the shadow tile at which shade begins and is complete. They follow the two densities
 * between which the dome draws a cloud's edge (skyColor() in sky.ts), so more cover shades more sea.
 */
export function cloudShadowEdge(cover: number, overcast: number): { from: number; to: number } {
  const contrast = 0.13 * (1 - overcast);
  const from = 0.46 - cover * 0.55 + contrast + look.edge.from;
  const to = 1.12 - cover * 0.31 - contrast + look.edge.to;
  return { from, to: Math.max(to, from + 0.05) };
}

/**
 * Share of the shade kept `distance` deck heights from the ship. The ship is not shaded yet, so the
 * water round it stays in the sun with it and the shadows begin a few hundred metres off. Far out
 * the deck curves down to its horizon and the repeat of the tile would show, so they fade out
 * again before then.
 */
export function shadowRange(distance: number): number {
  const { clearFromDeck, clearToDeck, fadeFromDeck, fadeToDeck } = look.range;
  return ramp(clearFromDeck, clearToDeck, distance) * (1 - ramp(fadeFromDeck, fadeToDeck, distance));
}

/** Shade of a deck density between the two edges, as the shaders' smoothstep. */
export function cloudShade(density: number, edge: { from: number; to: number }): number {
  return ramp(edge.from, edge.to, density);
}

/**
 * What a material needs each frame to shade a surface by the clouds. The sea writes it once a
 * frame; the land reads the same values, so one cloud shades the water and the hill behind it.
 */
export class CloudShadows {
  /** (reach east, reach north, strength, 1 / deck height in metres) for the cloudShadow uniform. */
  readonly params = { x: 0, y: 0, z: 0, w: 1 / deckHeightM };
  /** Densities where shade begins and is complete (cloudEdge uniform). */
  readonly edge = { x: 0, y: 1 };
  /** World position the deck is seen from: the ship, so the shadows hold still when the camera orbits. */
  readonly anchor = { x: 0, y: 0 };

  update(
    anchorX: number,
    anchorZ: number,
    sun: { x: number; y: number; z: number },
    day: number,
    overcast: number,
    cover: number,
  ): void {
    this.anchor.x = anchorX;
    this.anchor.y = anchorZ;
    this.params.z = cloudShadowStrength(day, overcast, sun.y);
    if (this.params.z <= 0) return;
    const reach = shadowReach(sun);
    this.params.x = reach.x;
    this.params.y = reach.z;
    const edge = cloudShadowEdge(cover, overcast);
    this.edge.x = edge.from;
    this.edge.y = edge.to;
  }
}

const glsl = (value: number) => (Number.isInteger(value) ? value.toFixed(1) : String(value));
const vec3 = (rgb: readonly number[]) => `vec3(${rgb.map(glsl).join(',')})`;

/** Light a full cloud shadow removes from each part of the water and the land, as GLSL literals. */
export const cloudShadowLook = {
  seaDirect: glsl(look.sea.direct),
  seaBody: vec3(look.sea.body),
  seaSky: glsl(look.sea.sky),
  seaFoam: glsl(look.sea.foam),
  landGround: vec3(look.land.ground),
  landFoliage: glsl(look.land.foliage),
};

/**
 * The shadow lookup for any shader. Bind MarineOptics.cloudShadowMap to cloudShadowMap.
 * cloudShade() returns the shade (zero to the strength in shadow.z) at a point `fromAnchor` metres
 * east and north of the ship and `height` metres above the sea, faded out with distance from the
 * ship (shadowRange()). `shift` is either of the dome's two views of the drift (cloudShift.xy or
 * .zw): they differ by whole tiles, which the repeating texture reads alike, so the shadows drift
 * with the clouds that throw them and need one lookup even while the dome cross-fades its views.
 */
export const cloudShadowGLSL = `
uniform sampler2D cloudShadowMap;
const float shadowDeckCurve=${glsl(K)};
float shadowDeckLift(vec2 p){
  float lift=1.-shadowDeckCurve*dot(p,p);
  return max(0.,2.*lift/(1.+sqrt(max(0.,1.+4.*shadowDeckCurve*lift))));
}
vec2 shadowDeckPoint(vec2 ground,float height,vec2 reach){
  float up=shadowDeckLift(ground+reach*max(0.,1.-height));
  return ground+reach*max(0.,up-height);
}
float cloudShade(vec2 fromAnchor,float height,vec4 shadow,vec2 edge,vec2 shift){
  vec2 ground=fromAnchor*shadow.w;
  float span=length(ground);
  float kept=smoothstep(${glsl(look.range.clearFromDeck)},${glsl(look.range.clearToDeck)},span)
            *(1.-smoothstep(${glsl(look.range.fadeFromDeck)},${glsl(look.range.fadeToDeck)},span));
  if(kept<=0.) return 0.;
  vec2 deck=shadowDeckPoint(ground,height*shadow.w,shadow.xy);
  float density=textureLod(cloudShadowMap,(deck-shift)/${glsl(PERIOD)}+.5,0.).r;
  return shadow.z*kept*smoothstep(edge.x,edge.y,density);
}`;
