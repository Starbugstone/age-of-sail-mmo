import type { Vec2 } from '@aos/contracts';
import { clamp01, smooth } from './coastalCover';

/** Tuning for the cover on steep coasts. The land shader reads these numbers
 * through `steepCoverGlsl` and the functions below repeat its arithmetic on
 * the CPU, so a test can bound what the shader paints. `up` is always the
 * shader's widened normal: 1 on a flat, 0.78 at 30°, 0.59 at 45°. */
export const steepCover = {
  /** Opposing skyline slopes between which a ravine starts and is fully sheltered. */
  fold: [0.05, 0.38],
  /** Mean skyline slope below which ground lies open to sun and wind. */
  open: [0.02, 0.13],
  /** Altitude over which the coastal plain gives way to bare spurs, in metres. */
  plain: [15, 70],
  /** Grass gained in a fold and lost on a spur, in units of the grass mask. */
  foldGrass: 0.42,
  spurGrass: 0.2,
  /** Rock tone: paler on a spur, darker and damper in a fold. */
  spurRock: 0.1,
  foldRock: 0.08,
  /** Scrub starts where ploughing ends and gives up on sheer rock. */
  maquisLean: [0.8, 0.95],
  maquisHold: [0.48, 0.66],
  maquisEdge: [0.08, 0.28],
  /** Single bushes break the edge of a thicket. Its core stays closed. */
  maquisBush: [0.3, 0.6],
  /** Below this the cliff projection carries the bushes, so they do not smear down a face. */
  maquisFace: [0.52, 0.74],
  /** Terraces: slope band, altitude band and riser height in metres. */
  terraceFlat: [0.955, 0.985],
  terraceSteep: [0.6, 0.72],
  terraceLow: [5, 16],
  terraceHigh: [150, 280],
  terracePlots: [0, 0.3],
  /** Ravines between the worked slopes stay wooded. */
  terraceFold: 0.7,
  rise: 4,
  /** Share of each step that shows its dry-stone wall. */
  wall: 0.3,
  /** Steps narrower than this many bands per pixel settle to their mean tone. */
  seen: [0.16, 0.42],
  /** Haze pooled in distant folds, so the open ridge in front reads against it. */
  pooled: 0.16,
  pooledRange: [1100, 5200],
  pooledFold: [0.07, 0.4],
} as const;

const c = steepCover;
const glsl = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));
const step = (edge: readonly [number, number], value: string) =>
  `smoothstep(${glsl(edge[0])},${glsl(edge[1])},${value})`;

/** The smaller skyline of each opposing pair, then the deeper axis: high
 * only where the ground rises on both sides. Order: east, west, north, south. */
export function shelter(east: number, west: number, north: number, south: number) {
  return Math.min(1, Math.max(Math.min(east, west), Math.min(north, south)));
}

/** Mean of the four skyline slopes: the land shader's sky shading term. */
export function enclosure(east: number, west: number, north: number, south: number) {
  return 0.25 * (Math.min(east, 1) + Math.min(west, 1) + Math.min(north, 1) + Math.min(south, 1));
}

export function lie(sheltered: number, enclosed: number, altitude: number) {
  const fold = smooth(c.fold[0], c.fold[1], sheltered);
  const spur = (1 - smooth(c.open[0], c.open[1], enclosed)) * (1 - fold) * smooth(c.plain[0], c.plain[1], altitude);
  return { fold, spur };
}

interface Thicket {
  /** Broad pigment noise around zero: where thickets gather. */
  thicket: number;
  /** Fine pigment noise around zero: one bush or the gap beside it. */
  bush: number;
  stand: number;
  fold: number;
  spur: number;
  /** North component of the normal: positive on a shaded face. */
  north: number;
  /** Woods and scrub of the region against the common share: below zero in dry country. */
  lush: number;
  up: number;
  terrace: number;
  /** 1 on loose stones and ledges, which never carry scrub. */
  talus: number;
  courtyard: number;
}

export function maquis(g: Thicket) {
  const ground = (1 - smooth(c.maquisLean[0], c.maquisLean[1], g.up)) * smooth(c.maquisHold[0], c.maquisHold[1], g.up);
  const density = g.thicket + 0.34 * g.stand + 0.34 * g.fold + 0.2 * g.north - 0.24 * g.spur + 0.5 * g.lush;
  return (
    smooth(c.maquisBush[0], c.maquisBush[1], smooth(c.maquisEdge[0], c.maquisEdge[1], density) + g.bush) *
    ground *
    (1 - 0.85 * g.terrace) *
    (1 - g.talus) *
    (1 - clamp01(g.courtyard))
  );
}

interface Bench {
  /** 1 at the quay or in hill country that is tilled everywhere, 0 where nobody works the land. */
  town: number;
  /** Broad chart wash, 0–1: which hillsides are still worked. */
  wash: number;
  up: number;
  altitude: number;
  fold: number;
  talus: number;
  courtyard: number;
}

export function terrace(g: Bench) {
  const bench =
    (1 - smooth(c.terraceFlat[0], c.terraceFlat[1], g.up)) * smooth(c.terraceSteep[0], c.terraceSteep[1], g.up);
  const plots = smooth(c.terracePlots[0], c.terracePlots[1], g.town * (0.55 + 1.6 * (g.wash - 0.5)));
  return (
    bench *
    plots *
    smooth(c.terraceLow[0], c.terraceLow[1], g.altitude) *
    (1 - smooth(c.terraceHigh[0], c.terraceHigh[1], g.altitude)) *
    (1 - c.terraceFold * g.fold) *
    (1 - clamp01(g.courtyard)) *
    (1 - g.talus)
  );
}

/** Wall share of one pixel. `rung` counts steps up the slope and `width` is
 * its change across the pixel. Far away every step returns the mean, so the
 * hillside keeps its tone as the lines fade. */
export function terraceWall(rung: number, width: number) {
  const lip = rung - Math.floor(rung);
  const edge = Math.max(1e-4, width);
  const wall = smooth(0, edge, lip) * (1 - smooth(c.wall, c.wall + edge, lip));
  const seen = 1 - smooth(c.seen[0], c.seen[1], edge);
  return c.wall + (wall - c.wall) * seen;
}

/** How far a town's terraces climb from its quay, in metres. */
export const terraceReach = (rank: number) => 600 + 380 * (5 - rank);

/** The four towns whose worked land reaches furthest into this patch, as
 * columns of (east, north, 1/reach, 1) from the patch centre. Unused columns
 * stay zero and contribute nothing. */
export function terraceTowns(
  center: Vec2,
  towns: readonly { x: number; z: number; town: { rank: number } }[],
  range: number,
) {
  const near = towns
    .map((p) => ({ x: p.x - center.x, z: p.z - center.z, reach: terraceReach(p.town.rank) }))
    .filter((p) => Math.max(Math.abs(p.x), Math.abs(p.z)) < range + p.reach)
    .sort((a, b) => Math.hypot(a.x, a.z) - a.reach - (Math.hypot(b.x, b.z) - b.reach) || a.x - b.x || a.z - b.z);
  const columns = new Float32Array(16);
  for (const [i, p] of near.slice(0, 4).entries()) columns.set([p.x, p.z, 1 / p.reach, 1], 4 * i);
  return columns;
}

/** Proximity of the nearest worked town at a point of the patch. */
export function townReach(columns: Float32Array, x: number, z: number) {
  let town = 0;
  for (let i = 0; i < 16; i += 4)
    town = Math.max(town, columns[i + 3]! * (1 - Math.hypot(x - columns[i]!, z - columns[i + 1]!) * columns[i + 2]!));
  return town;
}

export const steepCoverGlsl = {
  /** Vertex: `ridge`, `local` and the `landTowns` columns to the last two terms of `ridgeLight`. */
  vertex: `
        ridgeLight.z=min(1.,max(min(ridge.x,ridge.y),min(ridge.z,ridge.w)));
        float town=0.;
        for(int i=0;i<4;i++){
          vec4 site=landTowns[i];
          town=max(town,site.w*(1.-distance(local,site.xy)*site.z));
        }
        ridgeLight.w=town;
  `,
  lie: `
        float fold=${step(c.fold, 'ridgeLight.z')};
        float spur=(1.-${step(c.open, 'ridgeLight.y')})*(1.-fold)*${step(c.plain, 'altitude')};
  `,
  terrace: `
        float bench=(1.-${step(c.terraceFlat, 'n.y')})*${step(c.terraceSteep, 'n.y')};
        float plots=${step(c.terracePlots, 'max(ridgeLight.w,landSage.a*smoothstep(-.2,.45,wash.b-.5+.3*stand))*(.55+1.6*(wash.g-.5))')};
        float terrace=bench*plots*${step(c.terraceLow, 'altitude')}*(1.-${step(c.terraceHigh, 'altitude')})*(1.-${glsl(c.terraceFold)}*fold)*(1.-courtyard)*(1.-talus)*(1.-.7*woods);
        // Hand-built steps differ in height and follow the ground loosely.
        float rung=altitude/${glsl(c.rise)}+2.3*wash.g+.5*mottle.g+.24*sin(.29*altitude+5.*wash.g);
        float pixel=max(.0001,(abs(right.y)+abs(down.y))/${glsl(c.rise)});
        float lip=fract(rung);
        float wall=smoothstep(0.,pixel,lip)*(1.-smoothstep(${glsl(c.wall)},${glsl(c.wall)}+pixel,lip));
        float seen=1.-${step(c.seen, 'pixel')};
        // Stretches of wall are overgrown or fallen.
        wall=mix(${glsl(c.wall)},wall,seen)*smoothstep(.42,.6,mottle.r);
  `,
  maquis: `
        float thicket=.8*(wash.g-.5)+.7*(mottle.g-.5);
        float mat=${step(c.maquisEdge, 'thicket+.34*stand+.34*fold+.2*n.z-.24*spur+.5*landWood.a')};
        float maquis=${step(c.maquisBush, 'mat+1.5*(stroke.g-.5)+.5*(fine-.5)')}
          *(1.-${step(c.maquisLean, 'n.y')})*${step(c.maquisHold, 'n.y')}*(1.-.85*terrace)*(1.-talus)*(1.-courtyard);
  `,
  /** Fragment, after the shared aerial veil. */
  haze: `
  #ifdef FOG
  color.rgb=mix(color.rgb,skylight,${glsl(c.pooled)}*${step(c.pooledRange, 'airDistance')}*${step(c.pooledFold, 'ridgeLight.y')});
  #endif
  `,
};
