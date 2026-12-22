import type { SkipperLook } from '@aos/contracts';
import { draw } from './crewPoses';
import wardrobe from './wardrobe.json';

type Slot = (typeof wardrobe.slots)[number];

/** One man's build, clothes and dyes. */
export interface Outfit {
  readonly parts: readonly string[];
  /** Height against the modelled 1.72 m sailor. */
  readonly size: number;
  readonly girth: number;
  readonly belly: number;
  readonly weathered: boolean;
  readonly female: boolean;
  /** Woven stripes on the shirt, 0 to 1. */
  readonly stripes: number;
  /** sRGB dye of each palette slot. */
  readonly dyes: Partial<Record<Slot, string>>;
}

// Dyes a chandler of the period could sell: indigo, madder, weld, walnut, logwood and bare linen.
const LINEN = ['#efe5cb', '#e0d0a8', '#f3ecda', '#cfb98c', '#a9bfc9', '#dca26a'];
const SLOPS = ['#cdbb90', '#80603f', '#5a7488', '#4a4642', '#5b7ca0', '#a98a58', '#8b7d6b'];
const COATS = ['#355680', '#80573a', '#4f6a4c', '#8a4032', '#565c66'];
const VESTS = ['#bd8c40', '#a24632', '#77865f', '#557f9c', '#a3917a'];
const HATS = ['#c03f2c', '#3b5f86', '#c9883c', '#8f5f3c', '#5c7a5a'];
const FELTS = ['#2f2a28', '#4b3a2d', '#5b5348'];
const STRAWS = ['#c6a263', '#b08d54', '#d3b67c'];
const SCARVES = ['#c4432f', '#d99a3c', '#40688f', '#ebe0c6', '#678a5c'];
const SASHES = ['#b83c2b', '#d39a3e', '#426a92', '#5b7a52', '#93405a'];
const SKINS = ['#dda981', '#cb9468', '#b98058', '#a5704a', '#8a5a3b', '#6b4530'];
const HAIRS = ['#241b17', '#35261c', '#4d3524', '#6b452a', '#2b2523', '#7d5a3a'];

/** Pick for hand i so that neighbours in the watch never share the choice. */
function deal<T>(from: readonly T[], seed: number, channel: number, i: number): T {
  const start = Math.floor(draw(seed, channel) * from.length);
  // A step with no common factor visits every choice before repeating one.
  const step = from.length % 2 ? 2 : from.length > 4 ? 5 : 1;
  return from[(start + i * step) % from.length]!;
}

type Top = 'linen' | 'striped' | 'waistcoat' | 'jacket' | 'full sleeves' | 'striped waistcoat';
const TOPS: readonly Top[] = [
  'linen',
  'waistcoat',
  'striped',
  'jacket',
  'full sleeves',
  'striped waistcoat',
  'waistcoat',
];
const HEADGEAR = ['long cap', 'straw hat', 'kerchief', 'knit cap', 'round hat', 'bare', 'kerchief'] as const;
const LEGWEAR = ['barefoot', 'slops', 'shod', 'bare slops', 'shod slops'] as const;

/** Clothe hand i of a watch. The same ship always musters the same men. */
export function castHand(seed: number, i: number): Outfit {
  const own = seed + 0.173 * (i + 1);
  const top = deal(TOPS, seed, 1, i),
    hat = deal(HEADGEAR, seed, 2, i),
    legs = deal(LEGWEAR, seed, 3, i);
  const old = draw(own, 4) > 0.76,
    young = !old && draw(own, 5) > 0.72;
  const stout = draw(own, 6);
  const parts = ['head', 'neck', 'hands'];
  const queue = !old && draw(own, 7) > 0.6 && hat !== 'long cap';
  // Cropped hair has no crown of its own: it is only ever worn under a cap.
  parts.push(
    hat === 'bare' && draw(own, 23) > 0.5
      ? 'bobbed'
      : queue || hat === 'round hat' || hat === 'bare'
        ? 'combed'
        : 'cropped',
  );
  if (queue) parts.push('queue');
  if (hat !== 'bare') parts.push(hat);
  if (!young && draw(own, 8) > (old ? 0.25 : 0.52)) parts.push('beard');
  if (top === 'jacket') parts.push('shirt front', 'jacket');
  else {
    parts.push('shirt', ...(top === 'full sleeves' ? ['long sleeves'] : ['rolled sleeves', 'forearms']));
    if (top.endsWith('waistcoat')) parts.push('waistcoat');
    else if (draw(own, 9) > 0.45) parts.push('neckerchief');
  }
  if (legs === 'barefoot') parts.push('breeches', 'calves', 'bare feet');
  else if (legs === 'shod') parts.push('breeches', 'stockings', 'shoes');
  else parts.push('trousers', legs === 'bare slops' ? 'bare feet' : 'shoes');
  // Jackets and waistcoats hang closed over the waist.
  if (top !== 'jacket' && !top.endsWith('waistcoat')) parts.push(draw(own, 10) > 0.6 ? 'belt' : 'sash');
  const shirt = deal(LINEN, seed, 11, i);
  return {
    parts,
    size: 0.955 + 0.095 * draw(own, 12) - (young ? 0.03 : 0),
    girth: 0.9 + 0.24 * stout,
    belly: stout > 0.7 ? 0.035 + 0.05 * (stout - 0.7) : old ? 0.018 : 0,
    weathered: old,
    female: false,
    stripes: top.startsWith('striped') ? 1 : 0,
    dyes: {
      skin: deal(SKINS, seed, 13, i),
      hair: old ? (draw(own, 14) > 0.5 ? '#9b948a' : '#6f675f') : deal(HAIRS, seed, 15, i),
      shirt,
      striped: shirt,
      legs: deal(SLOPS, seed, 16, i),
      coat: deal(COATS, seed, 17, i),
      vest: deal(VESTS, seed, 18, i),
      hat: deal(hat === 'round hat' ? FELTS : hat === 'straw hat' ? STRAWS : HATS, seed, 19, i),
      scarf: deal(SCARVES, seed, 20, i),
      sash: deal(SASHES, seed, 21, i),
      shoes: draw(own, 22) > 0.5 ? '#3a2c25' : '#54402f',
    },
  };
}

/** The captain before anyone has visited the tailor. */
const HOUSE_LOOK: SkipperLook = {
  coat: '#23425b',
  sash: '#a5402f',
  skin: '#bf805a',
  hair: '#4e3c30',
  hat: true,
  beard: true,
  queue: true,
  female: false,
};

export function dressCaptain(look: SkipperLook = HOUSE_LOOK): Outfit {
  const parts = ['head', 'neck', 'hands', look.female ? 'bobbed' : 'combed'];
  if (look.hat) parts.push('cocked hat');
  if (look.beard) parts.push('beard');
  if (look.queue) parts.push('queue');
  parts.push("captain's coat", "captain's linen", "captain's sash", 'breeches', 'boots');
  return {
    parts,
    size: look.female ? 0.985 : 1.025,
    girth: 1,
    belly: 0,
    weathered: false,
    female: look.female,
    stripes: 0,
    dyes: {
      skin: look.skin,
      hair: look.hair,
      coat: look.coat,
      sash: look.sash,
      vest: '#b59a6a',
      shirt: '#e6dfcd',
      striped: '#e6dfcd',
      legs: '#b7a98d',
      hat: '#2c2a2e',
      scarf: look.sash,
      shoes: '#33261f',
    },
  };
}

/** The wheel or tiller stands on the deck whether or not the captain does. */
export function helmGear(tiller: boolean): Outfit {
  return {
    parts: tiller ? ['tiller', 'tiller post'] : ['wheel', 'wheel post'],
    size: 1,
    girth: 1,
    belly: 0,
    weathered: false,
    female: false,
    stripes: 0,
    dyes: {},
  };
}

/** What a hand may need to hold is sewn in from the start and drawn at no size until then. */
export const TOOLS = {
  rail: ['coil', 'mallet', 'iron', 'cutlass'],
  lookout: ['glass', 'cutlass'],
  other: ['cutlass'],
} as const;

export function linear(hex: string): [number, number, number] {
  const channel = (at: number) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return [channel(1), channel(3), channel(5)];
}

export const SLOTS: readonly Slot[] = wardrobe.slots;

/** Multipliers that take the undyed atlas to each of a man's colours, with the stripes in the fourth. */
export function writeDyes(out: Float32Array, offset: number, who: Outfit) {
  SLOTS.forEach((slot, i) => {
    const hex = who.dyes[slot];
    const dye = hex ? linear(hex) : ([wardrobe.white, wardrobe.white, wardrobe.white] as const);
    for (let k = 0; k < 3; k++) out[offset + 4 * i + k] = dye[k]! / wardrobe.white;
    out[offset + 4 * i + 3] = slot === 'striped' ? who.stripes : 0;
  });
}
