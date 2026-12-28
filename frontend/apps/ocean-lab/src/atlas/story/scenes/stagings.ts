import type { Livery, RigName } from '@aos/ships';
import type { SailPlan } from '@aos/contracts';
import { corsair } from '../../livery';

/**
 * What lies on the water where a story waits (docs/quest-presence.md#at-sea). Data only: `props.ts` paints the
 * shapes and `storyScene.ts` floats them. Metres round the mark, `z` towards the ship that comes upon it, so
 * the best side is the one the captain sees first.
 */
export type Shape =
  | 'sandbar'
  | 'planks'
  | 'cask'
  | 'spar'
  | 'signed-cask'
  | 'buoy'
  | 'bronze'
  | 'skerry'
  | 'swimmer'
  | 'ambergris'
  | 'dead-fish'
  | 'new-island'
  | 'candles'
  | 'seaweed';
/** What a choice does to a part. Whatever is not named stays as it was. */
export type Exit = 'sink' | 'leave' | 'taken' | 'light';
interface Placed {
  readonly x: number;
  readonly z: number;
  /** Clockwise from the way the captain came. */
  readonly turn?: number;
  readonly after?: Readonly<Record<string, Exit>>;
  /** Shown only once one of these choices is made. */
  readonly since?: readonly string[];
}
export interface ShipPart extends Placed {
  readonly kind: 'ship';
  readonly hull: 'lateen-coaster' | 'three-mast-trader' | 'hero-merchant';
  readonly rig?: RigName;
  readonly livery?: Livery;
  readonly sails: SailPlan;
  readonly wear?: number;
  /** Hard aground: metres down, and radians of list and of bow up. She no longer lifts to the sea. */
  readonly aground?: { readonly downM: number; readonly list: number; readonly pitch: number };
  /** Passengers along her rails, besides the crew. */
  readonly crowd?: number;
}
export interface BoatPart extends Placed {
  readonly kind: 'boat';
  /** Who sits where, by figure and thwart; a child is drawn smaller. */
  readonly people: readonly {
    readonly figure: 0 | 1 | 2;
    readonly z: number;
    readonly x?: number;
    readonly child?: true;
    readonly standing?: true;
  }[];
  readonly mast: 'whole' | 'stump' | 'none';
  readonly lantern?: true;
}
export interface FloatPart extends Placed {
  readonly kind: 'float';
  readonly shape: Shape;
  /** Larger than life, for what a wave would hide. */
  readonly size?: number;
  readonly sinkM?: number;
  /** Stands on the bottom and lets the waves run past. */
  readonly fixed?: true;
}
export interface PlumePart extends Placed {
  readonly kind: 'plume';
  readonly y: number;
  readonly heightM: number;
  readonly widthM: number;
  /** 0 is white steam, 1 black ash. */
  readonly ash: number;
}
export type Part = ShipPart | BoatPart | FloatPart | PlumePart;
export interface Staging {
  readonly parts: readonly Part[];
  /** Height of the sign over the water. */
  readonly signM: number;
  /** Broken water round it: radius, strength, and how far beyond the mark. */
  readonly surf?: readonly [radiusM: number, strength: number, beyondM?: number];
}

const canvas: Livery = { sails: [0.86, 0.78, 0.64], folds: [0.62, 0.53, 0.4] };
const parley: Livery = {
  ...corsair,
  bareStaff: false,
  flag: {
    design: 'horizontal',
    colours: [
      [0.9, 0.9, 0.86],
      [0.9, 0.9, 0.86],
      [0.9, 0.9, 0.86],
    ],
  },
};

export const stagings: Readonly<Record<string, Staging>> = {
  'drifting-boat': {
    signM: 7,
    parts: [
      {
        kind: 'boat',
        x: 0,
        z: 0,
        turn: 1.2,
        mast: 'stump',
        people: [
          { figure: 0, z: 0.85, x: -0.3 },
          { figure: 1, z: -1.23, x: 0.32 },
          { figure: 2, z: 0.1, standing: true },
          { figure: 1, z: 1.95 },
          { figure: 0, z: -2.1, x: -0.2 },
          { figure: 2, z: -0.45, x: 0.4, child: true },
        ],
        after: { aboard: 'taken', supply: 'leave' },
      },
      { kind: 'float', shape: 'spar', x: -6, z: -3, turn: 0.6, sinkM: 0.06 },
    ],
  },
  'wreck-shallows': {
    signM: 23,
    surf: [27, 0.75],
    parts: [
      { kind: 'float', shape: 'sandbar', x: 0, z: 0, turn: 1.25, fixed: true },
      {
        kind: 'ship',
        hull: 'three-mast-trader',
        x: 0,
        z: -3,
        turn: 1.15,
        sails: 'reefed',
        wear: 1,
        livery: { ...canvas, timber: [0.62, 0.56, 0.5], bareStaff: true },
        aground: { downM: 1.1, list: -0.4, pitch: 0.12 },
        after: { salvage: 'sink', carpenter: 'taken', pass: 'sink' },
      },
      { kind: 'float', shape: 'planks', x: 13, z: 12, turn: 0.4 },
      { kind: 'float', shape: 'cask', x: -9, z: 15, turn: 2, sinkM: 0.12 },
      { kind: 'float', shape: 'planks', x: -17, z: 7, turn: 2.2 },
      { kind: 'float', shape: 'cask', x: 19, z: 4, turn: 0.9, sinkM: 0.15 },
      { kind: 'float', shape: 'spar', x: 4, z: 18, turn: 1.9, sinkM: 0.08 },
      { kind: 'float', shape: 'buoy', x: 12, z: 22, since: ['buoy'], sinkM: 0.3 },
    ],
  },
  'strange-net': {
    signM: 14.5,
    parts: [
      {
        kind: 'ship',
        hull: 'lateen-coaster',
        rig: 'felucca',
        livery: canvas,
        x: 0,
        z: 0,
        turn: 1.45,
        sails: 'furled',
        after: { leave: 'leave' },
      },
      {
        kind: 'float',
        shape: 'bronze',
        x: 1,
        z: 6.2,
        turn: 0.2,
        after: { buy: 'taken', back: 'sink', leave: 'taken' },
      },
    ],
  },
  'dark-light': {
    signM: 9,
    surf: [11, 0.5],
    parts: [{ kind: 'float', shape: 'skerry', x: 0, z: 0, turn: 0.3, fixed: true }],
  },
  swimmer: {
    signM: 5.5,
    surf: [4.5, 0.55],
    parts: [
      {
        kind: 'float',
        shape: 'swimmer',
        size: 1.8,
        x: 0,
        z: 0,
        turn: 0.15,
        after: { hide: 'taken', plank: 'leave', point: 'taken' },
      },
      {
        kind: 'boat',
        x: -17,
        z: -44,
        turn: 0.5,
        mast: 'none',
        people: [
          { figure: 1, z: -1.23, x: -0.3 },
          { figure: 1, z: -0.28, x: 0.3 },
          { figure: 1, z: 0.85, x: -0.3 },
          { figure: 0, z: 2.0, standing: true },
        ],
        after: { hide: 'leave', point: 'leave' },
      },
    ],
  },
  'polite-corsair': {
    signM: 8.5,
    parts: [
      {
        kind: 'ship',
        hull: 'three-mast-trader',
        rig: 'xebec',
        livery: parley,
        x: -14,
        z: -34,
        turn: 1.35,
        sails: 'furled',
        wear: 0.4,
        after: { give: 'leave', surgeon: 'leave', decline: 'leave' },
      },
      {
        kind: 'boat',
        x: 3,
        z: 8,
        turn: 0.25,
        mast: 'none',
        people: [
          { figure: 2, z: 1.2, standing: true },
          { figure: 1, z: -1.23 },
        ],
        after: { give: 'taken', surgeon: 'taken', decline: 'taken' },
      },
    ],
  },
  pilgrims: {
    signM: 17,
    parts: [
      {
        kind: 'ship',
        hull: 'lateen-coaster',
        livery: {
          ...canvas,
          flag: {
            design: 'moons',
            colours: [
              [0.03, 0.12, 0.13],
              [0.8, 0.5, 0.1],
              [0.4, 0.04, 0.02],
            ],
          },
        },
        x: 0,
        z: 0,
        turn: 1.5,
        sails: 'reefed',
        crowd: 16,
        after: { escort: 'leave', stores: 'leave', joke: 'leave' },
      },
    ],
  },
  'sealed-cask': {
    signM: 5,
    parts: [
      {
        kind: 'float',
        shape: 'signed-cask',
        size: 1.5,
        x: 0,
        z: 0,
        sinkM: 0.55,
        after: { open: 'taken', aboard: 'taken' },
      },
      { kind: 'float', shape: 'seaweed', x: 1.6, z: -0.8 },
    ],
  },
  'grey-amber': {
    signM: 6,
    parts: [
      {
        kind: 'float',
        shape: 'ambergris',
        size: 1.5,
        x: 0,
        z: 0,
        sinkM: 0.1,
        after: { race: 'taken', share: 'taken', naturalist: 'taken', leave: 'taken' },
      },
      { kind: 'float', shape: 'seaweed', x: -2, z: 1.2 },
      {
        kind: 'boat',
        x: -5,
        z: -11,
        turn: 0.35,
        mast: 'none',
        people: [
          { figure: 0, z: -1.23 },
          { figure: 1, z: -0.28 },
          { figure: 2, z: 1.4, standing: true },
        ],
        after: { race: 'leave', share: 'leave', leave: 'leave' },
      },
    ],
  },
  'lamps-vigil': {
    signM: 9,
    parts: [
      {
        kind: 'boat',
        x: 0,
        z: -6,
        turn: 1.3,
        mast: 'whole',
        people: [
          { figure: 0, z: 0.85, x: -0.3 },
          { figure: 1, z: -1.23, x: 0.3 },
          { figure: 0, z: 1.95 },
          { figure: 1, z: 0.05, standing: true },
        ],
      },
      { kind: 'float', shape: 'candles', x: 0, z: 0, after: { answer: 'light', her: 'light' } },
    ],
  },
  'tunny-4': {
    signM: 15,
    surf: [24, 0.9],
    parts: [
      { kind: 'float', shape: 'dead-fish', x: 0, z: 14 },
      { kind: 'float', shape: 'dead-fish', x: -19, z: 3, turn: 2 },
      { kind: 'float', shape: 'dead-fish', x: 17, z: -4, turn: 4 },
      { kind: 'plume', x: 0, z: -4, y: 0, heightM: 60, widthM: 15, ash: 0.12 },
    ],
  },
  'tunny-island': {
    signM: 19,
    surf: [41, 0.6, 34],
    parts: [
      { kind: 'float', shape: 'new-island', x: 0, z: -34, fixed: true },
      { kind: 'plume', x: 0, z: -36, y: 10.5, heightM: 110, widthM: 13, ash: 0.72 },
      {
        kind: 'boat',
        x: -24,
        z: 12,
        turn: 2.1,
        mast: 'whole',
        people: [
          { figure: 2, z: 0.05, standing: true },
          { figure: 0, z: 0.95, x: -0.3 },
          { figure: 1, z: -1.23 },
          { figure: 0, z: 2 },
          { figure: 1, z: -2.1, x: -0.3 },
        ],
      },
      {
        kind: 'boat',
        x: 25,
        z: 10,
        turn: 4,
        mast: 'whole',
        people: [
          { figure: 1, z: 0.05, standing: true },
          { figure: 0, z: 0.95, x: 0.3 },
          { figure: 1, z: -1.23, x: -0.2 },
          { figure: 2, z: 2, standing: true },
          { figure: 0, z: -2.1, x: 0.3 },
        ],
      },
    ],
  },
  'paper-meeting': {
    signM: 22,
    parts: [
      {
        kind: 'ship',
        hull: 'lateen-coaster',
        rig: 'felucca',
        livery: { ...canvas, paint: [0.03, 0.2, 0.32] },
        x: -5.4,
        z: 0,
        turn: 0.1,
        sails: 'furled',
      },
      {
        kind: 'ship',
        hull: 'lateen-coaster',
        livery: { ...canvas, paint: [0.4, 0.06, 0.03], mark: { pattern: 'roundel', pigment: [0.5, 0.12, 0.05] } },
        x: 5.4,
        z: 1.5,
        turn: 0.02,
        sails: 'furled',
      },
    ],
  },
};
