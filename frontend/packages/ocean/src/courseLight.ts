import { clamp, smooth, type Vec2 } from '@aos/contracts';

/**
 * The course laid on the sea: a thread of gilt light with chevrons, drawn by the water shader itself, so it
 * rides every wave, breaks up in the chop and passes behind a hull. The chevrons keep their place on the water.
 * They stand at whole multiples of a spacing counted back from the mark, and every second one fades as the
 * spacing doubles with the distance from the ship.
 */
export const courseLook = {
  /** Metres between chevrons close to the ship. */
  spacingM: 14,
  /** From here on the spacing doubles each time the distance does. */
  nearM: 80,
  /** Clear water in front of the bow, then the chevrons come up over the next metres. */
  startM: [20, 46],
  /** Half the width of a chevron: at the ship, for each metre away, and at most. */
  halfWidthM: [1.7, 0.017, 22],
  /** Radius of the ring on the water round the mark: close by, for each metre away, at least and at most. */
  ringM: [4.6, 0.0085, 5, 17],
  /** The chevrons end this many radii from the mark. */
  clearRings: 1.7,
  /** The light that runs along the course: metres between two pulses, and metres a second. */
  pulseM: 210,
  pulseMs: 62,
} as const;

function ringM(distanceM: number): number {
  const [close, perMetre, least, most] = courseLook.ringM;
  return clamp(close + perMetre * distanceM, least, most);
}

/** A whole number of pulses and of the widest chevron pairs, so a course cut by it looks the same. Good for a reach of 10 km. */
const CYCLE_M = 26_880;

/**
 * How much of a long course the shader can leave out. It measures from the mark in 32-bit numbers: over hundreds
 * of kilometres they are too coarse and the chevrons would shake. A mark well past the reach is not drawn anyway.
 */
export function courseSkipM(lengthM: number, reachM: number): number {
  return Math.max(0, Math.floor((lengthM - 1.5 * reachM) / CYCLE_M)) * CYCLE_M;
}

/** Every second chevron goes as its spacing doubles, over the middle of the way there. */
const thinning = (level: number): number => smooth((level - 0.3) / 0.45);

/** What the client asks the sea to show. Scene coordinates. */
export interface CourseLight {
  readonly from: Vec2;
  readonly mark: Vec2;
  /** How far from the ship the course is drawn. */
  readonly reachM: number;
  /** 0–1, to bring a course up and let it go. */
  readonly strength: number;
}

export interface CourseChevron extends Vec2 {
  readonly fromShipM: number;
  readonly halfWidthM: number;
  readonly strength: number;
}

/** The chevrons the shader draws, by the same rule, for tests and inspection. */
export function courseChevrons({ from, mark, reachM }: Pick<CourseLight, 'from' | 'mark' | 'reachM'>): CourseChevron[] {
  const { spacingM, nearM, startM, halfWidthM } = courseLook;
  const dx = mark.x - from.x,
    dz = mark.z - from.z;
  const length = Math.hypot(dx, dz);
  const clear = courseLook.clearRings * ringM(length);
  const chevrons: CourseChevron[] = [];
  const first = Math.max(1, Math.ceil((length - reachM) / spacingM)),
    last = Math.floor((length - startM[0]) / spacingM);
  for (let k = first; k <= last; k++) {
    const ahead = k * spacingM,
      away = length - ahead;
    if (ahead < clear) continue;
    const doubled = Math.max(0, Math.log2(away / nearM));
    const level = Math.floor(doubled);
    const cell = k / 2 ** level;
    if (!Number.isInteger(cell)) continue;
    const strength =
      (cell % 2 ? 1 - thinning(doubled - level) : 1) *
      smooth((away - startM[0]) / (startM[1] - startM[0])) *
      (1 - smooth((away / reachM - 0.72) / 0.28));
    if (strength <= 0.02) continue;
    chevrons.push({
      x: mark.x - (dx / length) * ahead,
      z: mark.z - (dz / length) * ahead,
      fromShipM: away,
      halfWidthM: Math.min(halfWidthM[2], halfWidthM[0] + halfWidthM[1] * away),
      strength,
    });
  }
  return chevrons;
}

const n = (value: number) => (Number.isInteger(value) ? value.toFixed(1) : String(value));

/** `courseShape`: length, reach, strength (0 skips it all) and the pulse, in turns. `courseLine`: the mark, and the way to it. */
export const courseGLSL = `
uniform vec4 courseLine,courseShape;
vec3 courseLight(vec3 color,vec2 p,vec2 dx,vec2 dy,float grain,float lift){
  vec2 toMark=courseLine.xy-p,way=courseLine.zw;
  float ahead=dot(toMark,way),side=abs(dot(toMark,vec2(way.y,-way.x)));
  float ring=clamp(${n(courseLook.ringM[0])}+${n(courseLook.ringM[1])}*courseShape.x,${n(courseLook.ringM[2])},${n(courseLook.ringM[3])});
  if(side>max(30.,2.*ring+6.)||ahead<-2.*ring||ahead>courseShape.x) return color;
  // What one pixel covers along and across the course: edges are never finer than that.
  float along=abs(dot(dx,way))+abs(dot(dy,way)),wide=abs(dot(dx,vec2(way.y,-way.x)))+abs(dot(dy,vec2(way.y,-way.x)));
  float away=max(1.,courseShape.x-ahead);
  float show=smoothstep(${n(courseLook.startM[0])},${n(courseLook.startM[1])},away)*(1.-smoothstep(.72*courseShape.y,courseShape.y,away));
  float outside=smoothstep(${n(courseLook.clearRings - 0.45)}*ring,${n(courseLook.clearRings)}*ring,ahead);
  float worn=(grain-.5);
  // The chevrons.
  float level=floor(max(0.,log2(away/${n(courseLook.nearM)})));
  float spacing=${n(courseLook.spacingM)}*exp2(level);
  float cell=max(1.,floor(ahead/spacing+.5)),centre=cell*spacing,from=max(1.,courseShape.x-centre);
  float halfWidth=min(${n(courseLook.halfWidthM[2])},${n(courseLook.halfWidthM[0])}+${n(courseLook.halfWidthM[1])}*from);
  float odd=abs(cell-2.*floor(.5*cell+.25));
  float keep=1.-min(odd,1.)*smoothstep(.3,.75,log2(from/${n(courseLook.nearM)})-level);
  float across=side/halfWidth;
  // Swept arms, thick at the point and drawn out to nothing at the tips.
  float back=centre-ahead+halfWidth*(1.55*across-.75)+.30*halfWidth*worn;
  float body=halfWidth*(.86-.62*across);
  float soft=max(.10*halfWidth,along+1.55*wide);
  float chevron=clamp((back+body)/soft+.5,0.,1.)*clamp(.5-back/soft,0.,1.);
  chevron*=min(1.,1.6*body/soft)*(1.-smoothstep(.86,1.04,across+.20*worn))*keep;
  float beat=.5+.5*cos(6.2831853*(centre/${n(courseLook.pulseM)}+courseShape.w));
  beat*=beat*beat;
  // Between them only sparks: the course as the sun would glitter along it.
  float thread=.9+.0052*away;
  float sparks=exp(-side*side/(thread*thread))*smoothstep(.50,.74,grain)*min(1.,1.4*thread/max(.01,wide));
  float amount=show*outside*max(chevron*(.80+.20*beat),.50*sparks);
  float core=chevron*(.35+.65*beat);
  // Two rings spread from the mark.
  float range=length(toMark);
  vec2 outward=toMark/max(.01,range);
  float thin=max(.09*ring,abs(dot(dx,outward))+abs(dot(dy,outward)));
  float wave=range+.16*ring*worn;
  vec2 off=(wave-ring*vec2(1.,1.52))/thin;
  off=exp(-off*off);
  float rings=off.x+.45*off.y;
  rings*=min(1.,.09*ring/thin+.35)*(.62+.76*grain)*(1.-smoothstep(.88*courseShape.y,courseShape.y,courseShape.x));
  amount=clamp(max(amount,.85*rings)*courseShape.z,0.,1.);
  core=max(core,.45*rings);
  // Gold leaf by day, lamplight by night. The faces of the chop turn it to and from the light.
  vec3 gilt=mix(vec3(.80,.40,.10),vec3(1.,.72,.27),day),bright=mix(vec3(1.,.66,.26),vec3(1.,.93,.66),day);
  vec3 leaf=mix(gilt,bright,clamp(core*(.55+.9*grain),0.,1.))*(.74+.42*lift);
  // A shade of the water under the leaf keeps it readable on foam and in the path of the sun.
  color*=1.-amount*(.26+.24*day);
  return mix(color,leaf,amount*(.88+.06*day));
}`;
