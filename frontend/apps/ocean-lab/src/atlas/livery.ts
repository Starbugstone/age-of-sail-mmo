import type { Livery, Pigment, RigName } from '@aos/ships';
import shipping from '@shared/data/world/mediterranean/shipping.json';
import type { Style } from '../port/district';
import { fishingActorBase } from '../multiplayer/rosterView';
import { company, sailDye } from './fleet';
import { ports } from './geography';
import { regionalStyle } from './regions';

function pigment(hex: number): Pigment {
  const linear = (shift: number) => (((hex >> shift) & 255) / 255) ** 2.2;
  return [linear(16), linear(8), linear(0)];
}

type Mark = NonNullable<Livery['mark']>['pattern'];
interface Shore {
  /** Sheer strakes and flags seen in these harbours. */
  readonly paints: readonly number[];
  readonly flag: NonNullable<Livery['flag']>['design'];
  readonly flagColours: readonly [number, number, number];
  readonly marks: readonly Mark[];
  readonly markPaint: number;
  /** Share of the small and the large traders that carry lateen rigs, of ten. */
  readonly felucca: number;
  readonly xebec: number;
}

// Invented house colours in the pigments of each coast, not the flags of any state.
const adriatic: Shore = {
  paints: [0x8e2f22, 0x2c5a4c, 0xc08a35, 0x27465f],
  flag: 'lozenge',
  flagColours: [0x9c2a20, 0xe0ac45, 0x7a1d18],
  marks: ['roundel', 'gores', 'band', 'stripes'],
  markPaint: 0xb5492a,
  felucca: 1,
  xebec: 0,
};
const riviera: Shore = {
  paints: [0x2f6b52, 0xa83c2a, 0xd9c9a2, 0x355f8a],
  flag: 'cross',
  flagColours: [0xe9dfc8, 0xb03427, 0xb03427],
  marks: ['plain', 'plain', 'band'],
  markPaint: 0x9a5a34,
  felucca: 3,
  xebec: 3,
};
const iberia: Shore = {
  paints: [0xc9962f, 0x7f2520, 0x1f3f57, 0x3d5b38],
  flag: 'horizontal',
  flagColours: [0xd9a53a, 0x9f2c22, 0xd9a53a],
  marks: ['plain', 'stripes', 'plain'],
  markPaint: 0xb8622f,
  felucca: 4,
  xebec: 6,
};
const tyrrhenian: Shore = {
  paints: [0x3a7d8c, 0xb4552d, 0xd8cba8, 0x54603a],
  flag: 'vertical',
  flagColours: [0x2f5d86, 0xe8dcc0, 0xc8963c],
  marks: ['plain', 'gores', 'plain'],
  markPaint: 0xb06f38,
  felucca: 5,
  xebec: 2,
};
const aegean: Shore = {
  paints: [0x2f7fa6, 0xe4ded0, 0x9d3a2c, 0x1d3d55],
  flag: 'canton',
  flagColours: [0xe9e4d6, 0x2a6f9e, 0x1f4f78],
  marks: ['plain', 'band', 'plain'],
  markPaint: 0x5f8fa6,
  felucca: 5,
  xebec: 1,
};
const levant: Shore = {
  paints: [0x1f6e63, 0xa02f26, 0xcf9f43, 0x4a3a63],
  flag: 'moons',
  flagColours: [0x1c5a60, 0xe6b752, 0xa03325],
  marks: ['stripes', 'plain', 'gores'],
  markPaint: 0xa8472e,
  felucca: 8,
  xebec: 4,
};
const barbary: Shore = {
  paints: [0x2c7a55, 0xc7a14c, 0xa33a28, 0xe0d8c4],
  flag: 'moons',
  flagColours: [0x8c2a20, 0xe8c66a, 0x1f6b4c],
  marks: ['stripes', 'band', 'plain'],
  markPaint: 0x2f7363,
  felucca: 9,
  xebec: 8,
};
const shores: Record<Style, Shore> = {
  venetian: adriatic,
  dalmatian: { ...adriatic, flag: 'saltire', flagColours: [0x24506e, 0xe6d6ae, 0xa43a2a], markPaint: 0x9c6a2f },
  ligurian: riviera,
  provencal: { ...riviera, flag: 'vertical', flagColours: [0xe6dcc2, 0x2d5f8c, 0xcf9c3e] },
  catalan: { ...iberia, flag: 'canton', flagColours: [0xdca63c, 0xa82e23, 0x1f3f57] },
  andalusian: iberia,
  tyrrhenian,
  sicilian: { ...tyrrhenian, flag: 'saltire', flagColours: [0xd0a03c, 0x9e2f24, 0xe8dcc0] },
  maltese: { ...tyrrhenian, flag: 'cross', flagColours: [0x9f2620, 0xf0e8d6, 0xf0e8d6] },
  aegean,
  hellenic: { ...aegean, flag: 'horizontal', flagColours: [0x2a6f9e, 0xe9e4d6, 0x2a6f9e] },
  ottoman: levant,
  levantine: { ...levant, flag: 'lozenge', flagColours: [0xe6d3a0, 0x1f6e63, 0xa02f26] },
  maghrebi: barbary,
  tunisian: { ...barbary, flagColours: [0xe3d2a0, 0x9e2f24, 0x2c6a78] },
  egyptian: { ...barbary, flag: 'horizontal', flagColours: [0x1f6b4c, 0xe8d8a8, 0x20303a] },
};

const homes = new Map(ports.map(({ town }) => [town.id, regionalStyle(town)]));
const pick = <T>(from: readonly T[], roll: number) => from[roll % from.length]!;
const oak: readonly Pigment[] = [
  [1, 1, 1],
  [0.62, 0.55, 0.5],
  [1.16, 1.02, 0.8],
  [0.8, 0.68, 0.6],
];

export interface Turnout {
  readonly rig?: RigName | undefined;
  readonly livery: Livery;
}

/** Tarred oak, soot-dark canvas and a lateen rig: a corsair reads as one before her flag does. */
export const corsair: Livery = {
  paint: pigment(0x5a1512),
  timber: [0.4, 0.34, 0.32],
  sails: pigment(0x6d2a22),
  folds: pigment(0x2b1a1a),
  mark: { pattern: 'gores', pigment: [0.34, 0.3, 0.3] },
  bareStaff: true,
};

/** How a trader, fishing boat or corsair is turned out: from her home shore, her service and her own number. */
export function turnout(actorId: number, hullId: string): Turnout {
  const id = -actorId;
  const fishing = id >= fishingActorBase;
  const { faction, dye } = company(id, fishing ? false : undefined);
  const lateen = hullId === 'lateen-coaster' ? 'felucca' : hullId === 'three-mast-trader' ? 'xebec' : undefined;
  if (faction === 'Pirates') return { rig: lateen, livery: corsair };

  const port = fishing ? ports[id - fishingActorBase]!.town.id : shipping.routes[Math.floor((id - 1) / 128)]?.a;
  const shore = shores[homes.get(port ?? '') ?? 'tyrrhenian'];
  const roll = (Math.imul(id, 0x9e3779b1) >>> 8) & 0xffff;
  // Half the pigment has washed out into the flax.
  const canvas = sailDye(id, dye).map((tone) => 0.45 + 0.55 * tone) as unknown as Pigment;
  return {
    rig: lateen && roll % 10 < shore[lateen] ? lateen : undefined,
    livery: {
      paint: pigment(pick(shore.paints, roll >> 4)),
      timber: pick(oak, roll >> 7),
      sails: canvas,
      folds: [canvas[0] * 0.8, canvas[1] * 0.74, canvas[2] * 0.68],
      mark: { pattern: pick(shore.marks, roll >> 9), pigment: pigment(shore.markPaint) },
      flag: {
        design: shore.flag,
        colours: [pigment(shore.flagColours[0]), pigment(shore.flagColours[1]), pigment(shore.flagColours[2])],
      },
    },
  };
}
