import type { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { portrait } from '../portrait';
import { FigureMesh, type Binding } from './figureMesh';
import { chin, forward, type FigureRig } from './figureRig';
import type { MarketGood } from './district';
import type { Faith } from '../atlas/regions';

type Garb = 'coat' | 'waistcoat' | 'apron' | 'smith';
type Hat = 'straw' | 'felt' | 'cap' | 'kerchief' | 'bare' | 'turban' | 'fez' | 'veil';
export interface Dress {
  garb: Garb;
  hat: Hat;
  coat: string;
  sash: string;
  skin: string;
  hair: string;
  build: number;
  height: number;
  beard: boolean;
  variant: number;
  /** A gown, a robe or a pleated kilt over the breeches: its colour and how high the hem hangs. */
  skirt?: readonly [colour: string, hemM: number];
  /** What a porter carries on the head, or over one shoulder. */
  load?: 'basket' | 'jar' | 'sack';
}

// The four fixed traders in service order, then nine independent street outfits.
export const townsfolk: Dress[] = (
  [
    ['waistcoat', 'straw', '#9e412f', '#e1aa51', '#bf7c55', '#492624', 0.96, 0.97, false],
    ['coat', 'felt', '#285454', '#b85030', '#a86945', '#ad9982', 1.06, 1.04, true],
    ['apron', 'kerchief', '#75354c', '#ce8743', '#d18e69', '#683723', 0.94, 0.96, false],
    ['smith', 'bare', '#926039', '#305556', '#995736', '#402528', 1.13, 1.01, true],
    ['smith', 'cap', '#78503c', '#954330', '#b77650', '#49312a', 1.07, 1.02, true],
    ['coat', 'bare', '#375571', '#c79145', '#c08664', '#5d3d2c', 0.97, 1, false],
    ['waistcoat', 'kerchief', '#53694e', '#ac4935', '#915637', '#302423', 0.93, 0.98, true],
    ['waistcoat', 'straw', '#825735', '#3a5b66', '#c7875b', '#734734', 1.03, 1, false],
    ['apron', 'bare', '#35595c', '#9e453b', '#9c5e45', '#352221', 0.99, 0.96, false],
    ['coat', 'felt', '#6c3832', '#d8a35a', '#cb896b', '#c1ab96', 1.08, 1.02, true],
    ['waistcoat', 'cap', '#45586a', '#b85838', '#a06749', '#47302b', 1.1, 0.99, true],
    ['apron', 'kerchief', '#7a4937', '#506b70', '#c3815c', '#6c3823', 0.95, 0.95, false],
    ['coat', 'straw', '#596749', '#d49142', '#77442e', '#2f2220', 1, 1.05, false],
  ] as const
).map(([garb, hat, coat, sash, skin, hair, build, height, beard], variant) => ({
  garb,
  hat,
  coat,
  sash,
  skin,
  hair,
  build,
  height,
  beard,
  variant,
}));
Object.assign(townsfolk[2]!, { skirt: ['#5c2f40', 0.1] });
Object.assign(townsfolk[4]!, { load: 'sack' });
Object.assign(townsfolk[6]!, { load: 'basket' });
Object.assign(townsfolk[8]!, { hat: 'veil', skirt: ['#35595c', 0.09] });
Object.assign(townsfolk[11]!, { skirt: ['#7a4937', 0.12], load: 'jar' });

const leather = '#56352b',
  brass = '#e3b260',
  linen = '#f1dfbf',
  oak = '#392529';

export const stallholders = {
  glass: { ...townsfolk[2]!, hat: 'kerchief', coat: '#186670', sash: '#d8ab56', variant: 13 },
  wine: { ...townsfolk[1]!, hat: 'cap', coat: '#823244', sash: '#d7ac61', variant: 14 },
  salt: { ...townsfolk[0]!, hat: 'felt', coat: '#224764', sash: '#c54a34', variant: 15 },
  sugar: { ...townsfolk[5]!, hat: 'straw', coat: '#2c6579', sash: '#c66039', variant: 16 },
  leather: { ...townsfolk[3]!, beard: false, hat: 'kerchief', coat: '#754431', sash: '#378169', variant: 17 },
  cotton: { ...townsfolk[7]!, hat: 'kerchief', coat: '#418084', sash: '#eeca86', variant: 18 },
  'fresh-fish': { ...townsfolk[5]!, hat: 'straw', coat: '#315f55', sash: '#c55f29', variant: 19 },
  'salted-fish': { ...townsfolk[8]!, hat: 'cap', coat: '#38566d', sash: '#c58e45', variant: 20 },
  saffron: { ...townsfolk[1]!, hat: 'felt', coat: '#a44a28', sash: '#ffbc3d', variant: 21 },
  soap: { ...townsfolk[3]!, hat: 'bare', coat: '#384d7b', sash: '#b0b998', variant: 22 },
  'olive-oil': { ...townsfolk[4]!, beard: false, hat: 'kerchief', coat: '#536441', sash: '#c1ae61', variant: 23 },
  grain: { ...townsfolk[6]!, beard: false, hat: 'straw', coat: '#85552f', sash: '#d8b576', variant: 24 },
  timber: { ...townsfolk[8]!, hat: 'bare', coat: '#724232', sash: '#ae733f', variant: 25 },
  cork: { ...townsfolk[6]!, beard: false, hat: 'cap', coat: '#773b29', sash: '#dcab70', variant: 26 },
  coral: { ...townsfolk[1]!, beard: false, hat: 'kerchief', coat: '#973e30', sash: '#ff9168', variant: 27 },
  silk: { ...townsfolk[7]!, hat: 'felt', coat: '#386859', sash: '#d7be59', variant: 28 },
  dates: { ...townsfolk[5]!, hat: 'kerchief', coat: '#9a5237', sash: '#57a090', variant: 29 },
  figs: { ...townsfolk[0]!, hat: 'straw', coat: '#5d4b68', sash: '#ac8742', variant: 30 },
} satisfies Record<MarketGood, Dress>;
/** Whether a counter has a display of this good, and somebody dressed to sell it. */
export const displayed = (good?: string): good is MarketGood => !!good && good in stallholders;

type Fashion = Partial<Omit<Dress, 'garb' | 'height' | 'variant'>>;
/** The same people dressed for the eastern and southern shores, and for the Greek islands. */
const fashions: Partial<Record<Faith, readonly Fashion[]>> = {
  sunni: [
    { hat: 'turban', skirt: ['#e6d8b8', 0.12], sash: '#b0392f', beard: true },
    { hat: 'turban', skirt: ['#d9c79f', 0.1], coat: '#2d5d57' },
    { hat: 'veil', skirt: ['#75354c', 0.09], coat: '#75354c' },
    { hat: 'fez', sash: '#c8963c' },
    { hat: 'turban', load: 'sack', sash: '#3d6f7c' },
    { hat: 'turban', skirt: ['#f0e6cf', 0.12], coat: '#38557d', beard: true },
    { hat: 'fez', skirt: ['#53694e', 0.42], load: 'basket' },
    { hat: 'turban', skirt: ['#825735', 0.13], beard: true },
    { hat: 'veil', skirt: ['#e9dcc0', 0.09], coat: '#e9dcc0', sash: '#e9dcc0' },
    { hat: 'turban', skirt: ['#6c3832', 0.1], sash: '#e4c25d' },
    { hat: 'fez', skirt: ['#dccfae', 0.14] },
    { hat: 'veil', skirt: ['#2f6f7b', 0.1], coat: '#2f6f7b', load: 'jar' },
    { hat: 'turban', skirt: ['#c9a463', 0.12], coat: '#596749' },
  ],
  greek: [
    { hat: 'fez', skirt: ['#f3ecda', 0.5] },
    {},
    { hat: 'veil', skirt: ['#2c4a63', 0.1] },
    { hat: 'fez' },
    { hat: 'fez', load: 'sack' },
    { skirt: ['#f3ecda', 0.48], hat: 'fez' },
    { load: 'basket' },
    { hat: 'fez', skirt: ['#efe6d0', 0.52], coat: '#2f3f63' },
    { hat: 'veil', skirt: ['#3b3a4c', 0.09], coat: '#3b3a4c' },
    {},
    { hat: 'fez' },
    { hat: 'veil', skirt: ['#8a3b3b', 0.1], load: 'jar' },
    {},
  ],
};
const wardrobe = new Map<string, Dress>();

/** Who stands at counter or lane `index` of a town: dressed for its shore and, at the market
 * counter, for the good that the town sells. The same object every time, so its mesh is kept. */
export function dressOf(index: number, faith: Faith, good?: MarketGood): Dress {
  const plain = good ? stallholders[good] : townsfolk[index]!;
  const local = fashions[faith]?.[index];
  if (!local) return plain;
  const key = faith + plain.variant;
  let dress = wardrobe.get(key);
  if (!dress) wardrobe.set(key, (dress = { ...plain, ...local }));
  return dress;
}
const blend = (value: number) => Math.min(1, Math.max(0, value));
type Limb = FigureRig['limbs'][number];

function breeches(m: FigureMesh, dress: Dress, limb: Limb, hips: number) {
  const { s } = limb,
    { build, garb } = dress;
  const thigh = limb.thigh.getIndex(),
    shin = limb.shin.getIndex(),
    foot = limb.foot.getIndex();
  const x = s * 0.094 * build;
  const binding = (_x: number, y: number): Binding =>
    y > 0.85 ? [thigh, hips, blend((y - 0.85) / 0.155)] : [shin, thigh, blend((y - 0.446) / 0.128)];
  const calf = garb === 'coat' || garb === 'smith';
  const cloth = garb === 'coat' ? '#805337' : '#50403b';
  m.cut(
    cloth,
    binding,
    [
      [0.425, 0.062, 0.063, 0, x, 0.68],
      [0.455, 0.067, 0.067, 0, x, 1.05],
      [0.465, 0.064, 0.066, 0, x, 0.85],
      [0.486, 0.073, 0.075, 0.005, x],
      [0.523, 0.076, 0.077, 0.009, x, 1.05],
      [0.54, 0.069, 0.074, 0.01, x, 0.85],
      [0.559, 0.079, 0.084, 0.007, x],
      [0.603, 0.078, 0.082, 0.005, x],
      [0.728, 0.086, 0.092, 0.004, x],
      [0.812, 0.091, 0.096, 0, x * 0.955, 0.94],
      [0.892, 0.093, 0.101, -0.004, x * 0.91, 0.83],
      [0.984, 0.091, 0.105, 0, x * 0.88, 0.72],
    ],
    14,
    0.026,
  );
  m.cut(
    calf ? leather : '#dec9a8',
    shin,
    [
      [0.092, 0.045, 0.047, -0.004, x, 0.71],
      [0.16, 0.044, 0.047, -0.01, x],
      [0.19, 0.041, 0.044, -0.006, x],
      [0.233, 0.047, 0.052, -0.011, x * 1.036],
      [0.285, 0.061, 0.067, -0.018, x * 1.059],
      [0.334, 0.071, 0.077, -0.021, x * 1.071],
      [0.368, 0.068, 0.073, -0.016, x * 1.03],
      [0.405, 0.061, 0.065, -0.007, x],
      [0.46, 0.059, 0.06, 0, x, 0.62],
    ],
    12,
  );
  if (calf) {
    m.cut('#70432c', shin, [
      [0.374, 0.069, 0.074, -0.012, x, 0.62],
      [0.378, 0.075, 0.08, -0.012, x, 1.14],
      [0.434, 0.078, 0.08, 0, x],
      [0.443, 0.079, 0.081, 0, x, 1.13],
      [0.446, 0.062, 0.065, 0, x, 0.69],
    ]);
  } else {
    m.cut(cloth, shin, [
      [0.425, 0.064, 0.066, 0, x, 0.8],
      [0.432, 0.067, 0.068, 0, x, 1.14],
      [0.446, 0.068, 0.07, 0, x],
    ]);
    m.button(brass, shin, x + s * 0.061, 0.436, 0.022, 0.006, 0.008, 0.008);
  }
  // A layered sole, toe box, vamp and narrow throat.
  m.cut(
    oak,
    foot,
    [
      [0, 0.003, 0.006, 0.045, x, 0.7],
      [0, 0.055, 0.134, 0.05, x, 0.74],
      [0.009, 0.058, 0.137, 0.05, x],
      [0.021, 0.06, 0.139, 0.05, x, 1.21],
      [0.025, 0.057, 0.137, 0.05, x, 0.77],
    ],
    18,
  );
  m.cut(
    leather,
    foot,
    [
      [0.021, 0.056, 0.134, 0.051, x, 0.64],
      [0.037, 0.057, 0.134, 0.053, x],
      [0.057, 0.056, 0.128, 0.05, x, 1.12],
      [0.068, 0.053, 0.108, 0.034, x],
      [0.09, 0.049, 0.081, 0.013, x],
      [0.119, 0.048, 0.061, 0.002, x],
      [0.128, 0.05, 0.058, 0, x, 1.16],
      [0.13, 0.04, 0.05, 0, x, 0.73],
    ],
    18,
  );
  if (!calf) {
    m.button(oak, foot, x, 0.083, 0.111, 0.044, 0.009, 0.019);
    m.button(brass, foot, x, 0.091, 0.111, 0.021, 0.005, 0.012);
  }
}

function sleeve(m: FigureMesh, dress: Dress, limb: Limb, chest: number) {
  const { s } = limb,
    { garb, build, coat, skin, sash } = dress;
  const shoulder = limb.shoulder.getIndex(),
    arm = limb.arm.getIndex(),
    elbow = limb.elbow.getIndex(),
    hand = limb.wrist.getIndex();
  const rolled = garb === 'smith' || garb === 'apron';
  const fabric = garb === 'coat' ? coat : linen;
  const x = s * 0.238 * build;
  const joint = (px: number, y: number): Binding => {
    if (y < 1.3) return [elbow, arm, blend((y - 1.026) / 0.136)];
    const outside = Math.abs(px) / build;
    if (outside < 0.17) return [chest, shoulder, blend((outside - 0.108) / 0.062)];
    return [shoulder, arm, blend((1.436 - y) / 0.12) * blend((outside - 0.17) / 0.054)];
  };
  m.cut(
    fabric,
    joint,
    [
      [1.052, 0.055, 0.061, 0, x, 0.73],
      [1.08, 0.061, 0.069, -0.009, x],
      [1.105, 0.063, 0.071, -0.009, x, 0.97],
      [1.127, 0.059, 0.064, -0.003, x, 0.82],
      [1.146, 0.064, 0.064, 0, x],
      [1.219, 0.068, 0.073, 0.004, x * 0.98],
      [1.288, 0.069, 0.078, 0, x * 0.945, 0.93],
      [1.338, 0.068, 0.08, -0.002, x * 0.889, 0.94],
      [1.38, 0.069, 0.084, 0, x * 0.833],
      [1.416, 0.058, 0.073, 0.003, x * 0.776, 1.04],
      [1.437, 0.045, 0.05, 0.001, x * 0.713, 1.05],
      [1.449, 0.015, 0.022, 0, x * 0.608],
    ],
    14,
    garb === 'coat' ? 0.012 : 0.028,
  );
  m.cut(
    rolled ? skin : fabric,
    joint,
    [
      [0.838, 0.028, 0.034, 0, x, 0.97],
      [0.883, rolled ? 0.035 : 0.051, 0.049, 0, x],
      [0.925, rolled ? 0.04 : 0.058, rolled ? 0.048 : 0.06, 0.004, x],
      [0.995, rolled ? 0.05 : 0.067, rolled ? 0.055 : 0.067, 0.006, x],
      [1.036, 0.054, 0.06, 0.004, x, 0.9],
      [1.055, 0.054, 0.06, 0, x, 1.06],
      [1.09, 0.048, 0.05, 0, x, 0.77],
    ],
    14,
    rolled ? 0 : 0.026,
  );
  if (rolled) {
    m.cut(
      linen,
      joint,
      [
        [1.008, 0.053, 0.06, 0.005, x, 0.61],
        [1.017, 0.064, 0.074, 0.005, x],
        [1.03, 0.065, 0.075, 0, x, 1.08],
        [1.042, 0.061, 0.069, 0, x, 0.8],
        [1.058, 0.068, 0.075, 0, x],
        [1.076, 0.064, 0.07, -0.005, x, 0.84],
      ],
      14,
      0.034,
    );
  } else {
    m.cut(
      linen,
      elbow,
      [
        [0.823, 0.026, 0.034, 0, x, 0.77],
        [0.826, 0.043, 0.049, 0, x],
        [0.863, 0.046, 0.054, 0, x],
      ],
      14,
      0.02,
    );
    m.cut(garb === 'coat' ? coat : linen, elbow, [
      [0.846, 0.04, 0.045, 0, x, 0.72],
      [0.851, 0.052, 0.06, 0, x, 1.1],
      [0.911, 0.063, 0.069, 0, x],
      [0.919, 0.065, 0.07, 0, x, 1.1],
      [0.923, 0.053, 0.059, 0, x, 0.73],
    ]);
    if (garb === 'coat')
      m.cut(sash, elbow, [
        [0.899, 0.062, 0.069, 0, x],
        [0.907, 0.064, 0.071, 0, x],
      ]);
    m.button(brass, elbow, x + s * 0.048, 0.879, 0.032, 0.007, 0.008, 0.008);
  }

  // The thumb opposes the palm. Knuckles arc round the grip, the little finger curls furthest.
  const palm = s * 0.24 * build;
  m.cut(
    skin,
    hand,
    [
      [0.746, 0.014, 0.032, 0, palm, 0.81],
      [0.759, 0.021, 0.042, 0.001, palm],
      [0.792, 0.024, 0.044, 0, palm, 1.03],
      [0.82, 0.026, 0.037, 0, palm],
      [0.844, 0.029, 0.035, 0, palm, 0.98],
      [0.86, 0.028, 0.032, 0, palm, 0.94],
    ],
    12,
  );
  for (let f = 0; f < 4; f++) {
    const z = 0.031 - f * 0.0205,
      length = [0.073, 0.081, 0.076, 0.059][f]!;
    const bend = 0.018 + 0.005 * f;
    const r = f === 3 ? 0.0085 : 0.01;
    m.cut(
      skin,
      hand,
      [
        [0.753 - length, 0.0007, 0.0007, z + 0.008, palm - s * bend, 0.77],
        [0.759 - length, r * 0.85, r * 0.9, z + 0.007, palm - s * (bend - 0.003), 0.94],
        [0.773 - length, r, r, z + 0.005, palm - s * bend * 0.57],
        [0.758 - length * 0.39, r * 1.04, r, z + 0.002, palm - s * 0.004, 1.04],
        [0.758, 0.012, 0.011, z, palm],
        [0.772, 0.011, 0.01, z, palm, 0.94],
      ],
      7,
    );
  }
  m.cut(
    skin,
    hand,
    [
      [0.737, 0.0007, 0.0007, 0.045, palm - s * 0.038, 0.78],
      [0.746, 0.011, 0.012, 0.047, palm - s * 0.036],
      [0.765, 0.013, 0.014, 0.046, palm - s * 0.029],
      [0.789, 0.017, 0.016, 0.03, palm - s * 0.017],
      [0.808, 0.014, 0.015, 0.019, palm - s * 0.009],
    ],
    9,
  );
}

function garments(m: FigureMesh, dress: Dress, rig: FigureRig) {
  const { garb, build: b, coat, sash, skin } = dress;
  const long = garb === 'coat',
    apron = garb === 'apron' || garb === 'smith';
  const hips = rig.hips.getIndex(),
    spine = rig.spine.getIndex(),
    chest = rig.chest.getIndex(),
    head = rig.head.getIndex();
  const body = (x: number, y: number): Binding => {
    const side = rig.limbs[x < 0 ? 0 : 1]!;
    if (y < 0.928) return [hips, side.thigh.getIndex(), blend((0.928 - y) * 7.6) * blend(Math.abs(x) * 13)];
    if (y < 1.11) return [hips, spine, blend((y - 0.965) * 7)];
    if (y < 1.33) return [spine, chest, blend((y - 1.11) / 0.22)];
    return [chest, side.shoulder.getIndex(), blend((y - 1.33) / 0.095) * blend((Math.abs(x) / b - 0.07) / 0.105)];
  };
  // The shirt slopes from the nape into both sleeve heads.
  m.cut(
    linen,
    body,
    [
      [0.907, 0.146 * b, 0.105, 0, 0, 0.65],
      [1.046, 0.151 * b, 0.105],
      [1.168, 0.148 * b, 0.108],
      [1.261, 0.167 * b, 0.119],
      [1.331, 0.184 * b, 0.119, 0.001],
      [1.388, 0.176 * b, 0.101, -0.006],
      [1.42, 0.15 * b, 0.08, -0.006],
      [1.446, 0.108 * b, 0.067, -0.002],
      [1.474, 0.067, 0.058, 0],
    ],
    22,
    0.013,
  );
  m.cut(
    skin,
    (_x, y) => [chest, head, blend((y - 1.473) / 0.083)],
    [
      [1.44, 0.083, 0.073, 0.001, 0, 0.65],
      [1.488, 0.064, 0.061, 0.006, 0, 0.91],
      [1.527, 0.056, 0.055, 0.009, 0, 0.8],
      [1.583, 0.059, 0.061, 0.018, 0, 0.74],
    ],
    16,
  );

  // The open fronts and turned edges share a pattern. Each section gives the angle
  // cut away at centre front and the width of the turned-back facing in radians.
  type Pattern = [y: number, w: number, d: number, z: number, open: number, facing: number];
  const pattern: Pattern[] = [
    [0.892, 0.206, 0.151, -0.002, 0.24, 0.046],
    [0.905, 0.203, 0.15, -0.002, 0.2, 0.043],
    [0.969, 0.192, 0.141, -0.001, 0.062, 0.047],
    [1.034, 0.176, 0.129, 0, 0.04, 0.05],
    [1.119, 0.165, 0.124, 0.001, 0.04, 0.06],
    [1.163, 0.165, 0.123, 0, 0.048, 0.083],
    [1.223, 0.174, 0.129, 0.001, 0.087, 0.197],
    [1.304, 0.193, 0.139, 0.002, 0.147, 0.289],
    [1.36, 0.194, 0.135, -0.001, 0.217, 0.364],
    [1.381, 0.196, 0.131, -0.003, 0.25, 0.249],
    [1.394, 0.193, 0.129, -0.006, 0.275, 0.382],
    [1.426, 0.185, 0.113, -0.008, 0.342, 0.245],
    [1.448, 0.159, 0.098, -0.006, 0.456, 0.167],
    [1.472, 0.107, 0.085, 0, 0.538, 0.097],
    [1.486, 0.078, 0.073, 0.003, 0.55, 0.084],
  ];
  if (long)
    pattern.unshift(
      [0.652, 0.24, 0.179, -0.021, 1.16, 0.045],
      [0.665, 0.238, 0.177, -0.02, 1.13, 0.044],
      [0.811, 0.224, 0.172, -0.006, 0.625, 0.041],
    );
  const facing = long ? '#ae683e' : coat;
  const fabric = garb === 'smith' ? linen : coat;
  for (const s of [-1, 1]) {
    // Raised back seams follow the shoulder blades. The tradespeople wear
    // wider leather apron straps on the same pattern, tucked under the sash.
    const back = pattern.slice(-12, -1);
    m.surface(apron ? leather : fabric, body, back.length, 4, (r, u) => {
      const [y, w, d, z] = back[r]!;
      const edge = s * (u - 0.5);
      const a = Math.PI - (0.44 + 0.32 * blend((y - 1.22) / 0.24)) + edge * (apron ? 0.18 : 0.071);
      const relief = 0.008 - 0.015 * Math.abs(edge);
      const shade = Math.abs(edge) === 0.5 ? 0.53 : edge > 0 ? 1.17 : 0.83;
      return [s * (w * b + relief) * Math.sin(a), y, z + (d + relief) * Math.cos(a), shade];
    });
    // Line the exposed coat tails so the far half is visible from the side.
    for (const lining of long ? [false, true] : [false]) {
      m.surface(fabric, body, lining ? 6 : pattern.length, 17, (r, u) => {
        const [y, w, d, z, open, facingWidth] = pattern[r]!;
        const lapel = apron ? 0.064 : facingWidth;
        const reverse = lining ? s > 0 : s < 0;
        const column = Math.round(17 * (reverse ? 1 - u : u));
        const start = garb === 'smith' ? 0.01 : open + (long ? 0.13 : 0);
        const turn = start + lapel;
        const a = column <= 4 ? start + (lapel * column) / 4 : turn + ((Math.PI - turn) * (column - 4)) / 13;
        const fold = 0.009 * Math.sin(7 * a - y * 15) + 0.018 * Math.cos(9 * a + y * 4);
        const facingEdge = !apron && column < 5 && y > 1.121;
        const lift = garb !== 'smith' && column < 4 ? [0.005, 0.01, 0.011, 0.009][column]! : 0;
        let shade = 1 + 3.1 * fold;
        if (garb === 'smith') shade = 0.92 + 4 * fold;
        else if (column === 0) shade = 0.73;
        else if (column === 1) shade = 1.19;
        else if (column === 4) shade = 0.78;
        else if (r < 2) shade = r === 0 ? 0.68 : 1.1;
        return [
          s * w * b * Math.sin(a) * (1 + fold),
          y + fold * 0.077,
          z + d * Math.cos(a) * (1 + fold) + lift,
          lining ? 0.54 : shade,
          facingEdge ? facing : fabric,
        ];
      });
    }
  }
  if (garb === 'smith') {
    // The shipwright's leather bib hangs from narrow straps under the neckcloth.
    const bib = [
      [1.045, 0.154, 0.145, 0.83],
      [1.104, 0.137, 0.134, 0.96],
      [1.193, 0.116, 0.135, 1],
      [1.265, 0.096, 0.148, 1.04],
      [1.32, 0.089, 0.15, 1],
      [1.332, 0.089, 0.15, 0.68],
      [1.34, 0.09, 0.151, 1.2],
    ] as const;
    m.surface(leather, body, bib.length, 14, (r, u) => {
      const [y, w, z, value] = bib[r]!;
      const t = 2 * u - 1;
      return [
        b * w * t,
        y + 0.014 * t * t,
        z - 0.066 * ((w * t) / 0.16) ** 2,
        value + 0.036 * Math.sin(t * 13 + y * 7),
      ];
    });
    for (const s of [-1, 1]) {
      const x = s * b * 0.074;
      m.cut(
        leather,
        chest,
        [
          [1.326, 0.014, 0.006, 0.123, x],
          [1.365, 0.014, 0.006, 0.131, x],
          [1.417, 0.014, 0.007, 0.106, x],
          [1.467, 0.013, 0.008, 0.063, x * 0.82],
        ],
        8,
      );
      m.button(brass, chest, x, 1.332, 0.14, 0.006, 0.006, 0.006);
    }
  } else if (garb === 'apron') {
    // Crossed lacing over the linen front of the innkeeper's bodice.
    const loops = [
      [1.122, 0.017, 0.138],
      [1.161, 0.018, 0.137],
      [1.2, 0.021, 0.141],
      [1.239, 0.026, 0.148],
      [1.278, 0.035, 0.15],
    ] as const;
    loops.forEach(([y, x, z], i) => {
      for (const s of [-1, 1]) {
        m.button(brass, body(s * b * x, y), s * b * x, y, z, 0.005, 0.005, 0.004);
        if (!i) continue;
        const [py, px, pz] = loops[i - 1]!;
        m.cut(
          '#a87c44',
          body,
          [
            [py, 0.003, 0.003, pz, -s * b * px],
            [(py + y) / 2, 0.003, 0.003, (pz + z) / 2 + 0.004 + s * 0.002, (s * b * (x - px)) / 2],
            [y, 0.003, 0.003, z, s * b * x],
          ],
          6,
        );
      }
    });
  } else {
    for (const [y, z] of [
      [1.14, 0.129],
      [1.195, 0.132],
      [1.25, 0.139],
      [1.305, 0.146],
      [1.36, 0.139],
    ] as const) {
      const x = (0.017 + (y - 1.14) * 0.21 + (long ? 0.029 : 0)) * b;
      for (const s of [-1, 1]) m.button(brass, body(s * x, y), s * x, y, z, 0.009, 0.009, 0.007);
    }
  }

  // A wrapped neck stock, folded knot and tapering ends.
  const stock = long || garb === 'apron' ? linen : sash;
  m.cut(
    stock,
    chest,
    [
      [1.431, 0.085, 0.087, 0.017, 0, 0.78],
      [1.451, 0.102, 0.099, 0.013],
      [1.466, 0.096, 0.096, 0.01, 0, 0.83],
      [1.481, 0.091, 0.093, 0.009, 0, 1.09],
      [1.496, 0.078, 0.074, 0.01, 0, 0.87],
      [1.503, 0.058, 0.06, 0.008, 0, 0.73],
    ],
    20,
    0.022,
  );
  if (garb !== 'smith') {
    for (const s of [-1, 1]) {
      const end = s < 0 ? 1.316 : 1.352;
      m.cut(
        stock,
        chest,
        [
          [end, 0.004, 0.004, 0.16, s * 0.024, 0.77],
          [end + 0.018, 0.021, 0.009, 0.162, s * 0.022],
          [1.398, 0.018, 0.014, 0.152, s * 0.013, 1.08],
          [1.44, 0.012, 0.014, 0.124, s * 0.008, 0.8],
        ],
        9,
        0.038,
      );
    }
    m.button(stock, chest, 0, 1.445, 0.121, 0.032, 0.029, 0.026);
  }

  if (apron) {
    const cloth = garb === 'smith' ? leather : '#dfc69e';
    const skirt = rig.apron.getIndex();
    const hem = [
      [0.624, 0.225, 0.184, 0.68],
      [0.636, 0.224, 0.183, 1.06],
      [0.658, 0.222, 0.182, 0.96],
      [0.816, 0.212, 0.173, 1],
      [0.913, 0.207, 0.166, 1.03],
      [0.96, 0.195, 0.154, 0.97],
      [1.013, 0.169, 0.118, 0.73],
    ] as const;
    m.surface(
      cloth,
      (_x, y) => [hips, skirt, blend((0.97 - y) / 0.164)],
      hem.length,
      18,
      (r, u) => {
        const a = (u - 0.5) * 2.21;
        const [y, w, d, shade] = hem[r]!;
        const pleat = Math.sin(18 * a + 2 * y) * 0.005 + Math.cos(9 * a - 3 * y) * 0.004;
        return [
          b * w * Math.sin(a),
          y + (r > 4 ? 0 : 0.018) * a * a + pleat,
          (d + pleat) * Math.cos(a) + 0.015,
          shade + pleat * 12,
        ];
      },
    );
  }
  m.cut(
    sash,
    body,
    [
      [0.99, 0.2 * b, 0.17, 0, 0, 0.78],
      [1.011, 0.2 * b, 0.171],
      [1.046, 0.192 * b, 0.166, 0, 0, 1.04],
      [1.065, 0.188 * b, 0.163, 0, 0, 0.78],
      [1.079, 0.184 * b, 0.16, 0, 0, 1.12],
      [1.092, 0.174 * b, 0.134, 0, 0, 0.87],
    ],
    24,
    0.017,
  );
  m.cut(
    leather,
    body,
    [
      [0.995, 0.202 * b, 0.175, 0, 0, 0.73],
      [0.999, 0.205 * b, 0.177],
      [1.031, 0.201 * b, 0.175, 0, 0, 1.07],
      [1.036, 0.198 * b, 0.172, 0, 0, 0.74],
    ],
    24,
  );
  const buckle = body(0, 1.016);
  m.button(brass, buckle, 0, 1.016, 0.179, 0.037, 0.026, 0.008);
  m.button(leather, buckle, 0, 1.016, 0.184, 0.026, 0.016, 0.006);
  m.button(brass, buckle, 0.016, 1.016, 0.19, 0.018, 0.003, 0.003);
}

/** The front swings with the leading leg, as the apron does. The back hangs from the hips. */
function skirts(m: FigureMesh, { build: b, skirt }: Dress, rig: FigureRig) {
  if (!skirt) return;
  const [colour, hem] = skirt;
  const hips = rig.hips.getIndex(),
    front = rig.apron.getIndex();
  const wide = 0.17 + 0.075 * blend((1 - hem) / 0.9);
  const at = (t: number) => hem + (0.95 - hem) * t;
  m.cut(
    colour,
    (_x, y, z) => [hips, front, blend((0.97 - y) / 0.2) * blend(0.35 + z * 7)],
    [
      [hem, (wide - 0.015) * b, wide * 0.88, 0, 0, 0.6],
      [hem + 0.004, wide * b, wide * 0.94, 0, 0, 1.12],
      [hem + 0.03, wide * b, wide * 0.94, 0, 0, 0.9],
      [at(0.3), (wide - 0.012) * b, wide * 0.97],
      [at(0.62), (wide * 0.55 + 0.092) * b, wide * 0.55 + 0.095],
      [at(0.88), 0.186 * b, 0.165, 0, 0, 0.95],
      [1.02, 0.158 * b, 0.122, 0, 0, 0.75],
    ],
    26,
    hem > 0.3 ? 0.055 : 0.036,
  );
}

function burden(m: FigureMesh, { load, build }: Dress, head: number, chest: number) {
  const y = chin + 0.27;
  if (load === 'sack') {
    const x = 0.2 * build;
    m.cut(
      '#c9ad7d',
      chest,
      [
        [1.44, 0.03, 0.08, -0.05, x, 0.6],
        [1.47, 0.1, 0.24, -0.05, x, 0.8],
        [1.56, 0.12, 0.33, -0.05, x],
        [1.66, 0.105, 0.27, -0.05, x, 1.1],
        [1.71, 0.05, 0.15, -0.05, x, 1.12],
        [1.72, 0.001, 0.001, -0.05, x],
      ],
      14,
      0.03,
    );
  } else if (load === 'basket') {
    m.cut('#a9793f', head, [
      [y, 0.09, 0.09, forward, 0, 0.6],
      [y + 0.02, 0.17, 0.17, forward, 0, 0.85],
      [y + 0.12, 0.215, 0.215, forward],
      [y + 0.15, 0.225, 0.225, forward, 0, 1.2],
      [y + 0.15, 0.2, 0.2, forward, 0, 0.7],
      [y + 0.13, 0.001, 0.001, forward, 0, 0.6],
    ]);
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4,
        r = 0.055 * Math.sqrt(i);
      const fruit = ['#d8862c', '#b8402f', '#8fa046'][i % 3]!;
      m.button(fruit, head, r * Math.sin(a), y + 0.155, forward + r * Math.cos(a), 0.055, 0.05, 0.055);
    }
  } else if (load === 'jar')
    m.cut('#b8744a', head, [
      [y, 0.06, 0.06, forward, 0, 0.6],
      [y + 0.06, 0.12, 0.12, forward, 0, 0.9],
      [y + 0.16, 0.155, 0.155, forward],
      [y + 0.26, 0.1, 0.1, forward, 0, 1.08],
      [y + 0.31, 0.045, 0.045, forward, 0, 0.8],
      [y + 0.35, 0.066, 0.066, forward, 0, 1.15],
      [y + 0.34, 0.001, 0.001, forward, 0, 0.4],
    ]);
}

function millinery(m: FigureMesh, dress: Dress, head: number, chest: number) {
  const { hat, sash, coat } = dress;
  if (hat === 'bare') return;
  const y = chin,
    z = forward;
  if (hat === 'turban') {
    m.cut(
      '#f1e7d2',
      head,
      [
        [y + 0.132, 0.098, 0.122, z - 0.005, 0, 0.66],
        [y + 0.148, 0.124, 0.147, z - 0.005, 0, 0.95],
        [y + 0.185, 0.139, 0.162, z - 0.007],
        [y + 0.222, 0.13, 0.151, z - 0.01, 0, 1.06],
        [y + 0.244, 0.104, 0.122, z - 0.012, 0, 0.9],
        [y + 0.244, 0.078, 0.092, z - 0.012, 0, 0.66],
      ],
      24,
      0.034,
    );
    m.cut(sash, head, [
      [y + 0.232, 0.08, 0.094, z - 0.012, 0, 0.8],
      [y + 0.266, 0.066, 0.079, z - 0.012],
      [y + 0.286, 0.032, 0.039, z - 0.012, 0, 1.1],
      [y + 0.289, 0.001, 0.001, z - 0.012],
    ]);
    return;
  }
  if (hat === 'fez') {
    m.cut('#9f322b', head, [
      [y + 0.142, 0.097, 0.123, z - 0.005, 0, 0.7],
      [y + 0.152, 0.101, 0.126, z - 0.006, 0, 1.08],
      [y + 0.21, 0.092, 0.113, z - 0.01],
      [y + 0.28, 0.078, 0.094, z - 0.016, 0, 1.05],
      [y + 0.287, 0.07, 0.085, z - 0.016, 0, 1.15],
      [y + 0.287, 0.001, 0.001, z - 0.016],
    ]);
    m.cut(
      '#2b2a33',
      head,
      [
        [y + 0.15, 0.012, 0.014, z - 0.13, 0.05, 0.8],
        [y + 0.2, 0.008, 0.009, z - 0.127, 0.048],
        [y + 0.285, 0.005, 0.006, z - 0.09, 0.03],
      ],
      6,
    );
    return;
  }
  if (hat === 'veil') {
    // From the crown over the shoulders, open round the face.
    const folds = [
      [0.284, 0.004, 0.005, 0],
      [0.272, 0.062, 0.08, 0],
      [0.225, 0.108, 0.133, 0.1],
      [0.16, 0.12, 0.146, 0.52],
      [0.06, 0.114, 0.142, 0.78],
      [-0.03, 0.108, 0.128, 0.62],
      [-0.09, 0.128, 0.122, 0.16],
      [-0.16, 0.2, 0.142, 0.08],
      [-0.25, 0.225, 0.158, 0.1],
    ] as const;
    m.surface(
      coat,
      (_x, py) => [head, chest, blend((y + 0.02 - py) / 0.1)],
      folds.length,
      24,
      (r, u) => {
        const [lift, w, d, open] = folds[r]!;
        const a = open + u * (2 * Math.PI - 2 * open);
        const pleat = (r < 3 ? 0.004 : 0.018) * Math.sin(9 * a + 1.3 * r);
        const edge = r > 1 && (u === 0 || u === 1);
        return [
          w * (1 + pleat) * Math.sin(a),
          y + lift - 0.04 * blend(-lift * 5) * Math.abs(Math.cos(a)),
          z - 0.012 + d * (1 + pleat) * Math.cos(a),
          (edge ? 1.18 : 0.98) + 6 * pleat,
        ];
      },
    );
    return;
  }
  if (hat === 'cap' || hat === 'kerchief') {
    const cap = hat === 'cap';
    const cloth = cap ? sash : coat;
    m.cut(
      cloth,
      head,
      [
        [y + 0.142, 0.093, 0.122, z - 0.006, 0, 0.68],
        [y + 0.168, 0.103, 0.129, z - 0.007],
        [y + 0.185, 0.1, 0.122, z - 0.009, 0, 0.89],
        [y + 0.198, 0.107, 0.128, z - 0.012, 0.005],
        [y + 0.216, 0.108, 0.13, z - 0.016, 0.009],
        [y + 0.249, 0.09, 0.11, z - 0.027, 0.022, 1.05],
        [y + 0.267, 0.058, 0.068, z - 0.039, 0.032],
        [y + 0.274, 0.018, 0.021, z - 0.046, 0.036, 0.87],
        [y + 0.275, 0.001, 0.001, z - 0.046, 0.036],
      ],
      22,
      0.029,
    );
    m.cut(
      cap ? cloth : sash,
      head,
      [
        [y + 0.145, 0.096, 0.124, z - 0.005, 0, 0.69],
        [y + 0.152, 0.105, 0.133, z - 0.006, 0, 1.12],
        [y + 0.166, 0.106, 0.133, z - 0.006],
        [y + 0.174, 0.105, 0.134, z - 0.007, 0, 0.86],
        [y + 0.182, 0.109, 0.137, z - 0.01, 0, 1.08],
        [y + 0.19, 0.11, 0.138, z - 0.01, 0, 0.93],
        [y + 0.191, 0.094, 0.115, z - 0.009, 0, 0.71],
      ],
      22,
      0.012,
    );
    if (!cap) {
      m.button(sash, head, -0.04, y + 0.148, z - 0.127, 0.034, 0.027, 0.029);
      m.cut(
        sash,
        head,
        [
          [y - 0.054, 0.005, 0.006, z - 0.16, -0.092],
          [y - 0.032, 0.024, 0.01, z - 0.165, -0.077],
          [y + 0.079, 0.021, 0.015, z - 0.144, -0.061],
          [y + 0.146, 0.014, 0.017, z - 0.128, -0.04],
        ],
        10,
        0.054,
      );
    }
    return;
  }
  const felt = hat === 'felt';
  const cloth = felt ? '#3b3134' : '#d7a55c';
  // A continuous brim, from the underside up over the bound edge. Three pulled-up
  // sides on the felt hat leave one point over the nose and two over the shoulders.
  m.surface(
    cloth,
    head,
    7,
    36,
    (r, u) => {
      const a = 2 * Math.PI * u;
      const cocked = (1 - Math.cos(3 * a)) * 0.5;
      const curl = felt ? 0.102 * cocked : 0.015 * Math.cos(a * 2 + 0.7);
      const reach = felt ? 0.128 - 0.089 * cocked : 0.108 + 0.008 * Math.cos(a * 3);
      const t = [0, 0.58, 0.96, 1, 0.96, 0.58, 0][r]!;
      const lift = [-0.009, -0.008, -0.007, 0, 0.004, 0.004, 0.004][r]!;
      const h = y + 0.161 + lift + t * t * curl + 0.009 * t * Math.sin(a) - 0.009 * t * Math.cos(a);
      return [
        (0.095 + t * reach) * Math.sin(a),
        h,
        z + (0.122 + t * reach) * Math.cos(a),
        [0.64, 0.77, 0.84, 1.09, 1, 0.9, 0.72][r],
        r === 3 && felt ? brass : cloth,
      ];
    },
    true,
  );
  m.cut(
    cloth,
    head,
    [
      [y + 0.152, 0.105, 0.128, z, 0, 0.73],
      [y + 0.202, 0.104, 0.129, z],
      [y + 0.25, 0.098, 0.12, z - 0.004],
      [y + 0.271, 0.087, 0.109, z - 0.006, 0, 1.07],
      [y + 0.279, 0.062, 0.08, z - 0.003],
      [y + 0.27, 0.018, 0.024, z, 0, 0.83],
      [y + 0.27, 0.002, 0.003, z, 0, 0.83],
    ],
    24,
    0.009,
  );
  m.cut(
    felt ? leather : coat,
    head,
    [
      [y + 0.163, 0.107, 0.131, z, 0, 0.64],
      [y + 0.17, 0.108, 0.133, z],
      [y + 0.192, 0.107, 0.132, z, 0, 1.06],
      [y + 0.198, 0.106, 0.13, z, 0, 0.77],
    ],
    24,
  );
}

// The quays of one shore use the same thirteen outfits and joint order. Only packed
// bind-pose data survives a visit, never a scene, skeleton, or GPU resource.
const outfits = new WeakMap<Dress, VertexData>();

export function townsperson(dress: Dress, rig: FigureRig) {
  const cached = outfits.get(dress);
  if (cached) return cached;
  const mesh = new FigureMesh();
  for (const limb of rig.limbs) {
    breeches(mesh, dress, limb, rig.hips.getIndex());
    sleeve(mesh, dress, limb, rig.chest.getIndex());
  }
  garments(mesh, dress, rig);
  const head = rig.head.getIndex();
  skirts(mesh, dress, rig);
  millinery(mesh, dress, head, rig.chest.getIndex());
  burden(mesh, dress, head, rig.chest.getIndex());
  const { skin, hair, variant, beard, hat } = dress;
  const data = mesh.dress(portrait({ skin, hair, variant, beard, covered: hat !== 'bare' }), head, chin, forward);
  outfits.set(dress, data);
  return data;
}
