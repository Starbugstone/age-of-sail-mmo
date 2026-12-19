/**
 * The species the renderer can draw: geometry per level of detail, shader constants, impostor cells
 * and the priority used when a budget forces a choice. Ids match shared/data/wildlife/species.json.
 */
import type { WildlifeLodKind as AnimalKind } from '@aos/contracts';
import { ADULT_LENGTH_M } from '../pelagic';
import type { MotionClass, MotionParams } from './animation';
import type { AssetRules } from './asset';
import { GULL, SHEARWATER, buildBird, type BirdSpec } from './birds';
import { DOLPHIN_FLUKE_Z, DOLPHIN_LENGTH_M, DOLPHIN_LODS, buildDolphin } from './dolphin';
import { GOAT_HIP_Y, GOAT_LEG_M, GOAT_LENGTH_M, GOAT_LODS, GOAT_STANDS_M, GOAT_STRIDE_M, buildGoat } from './goat';
import type { AtlasCell } from './impostors';
import type { ModelData } from './model';
import { HERON, HERON_STANDS_M, HERON_STRIDE_M, SHAG } from './shorebirds';
import {
  BLUEFIN,
  BLUE_SHARK,
  SPERM_WHALE,
  FIN_WHALE,
  SEAL,
  SEAL_LENGTH_M,
  SEAL_LIES_M,
  TUNA_LENGTH_M,
  TUNA_TAIL_Z,
  WHALE_BACK_M,
  WHALE_BLOWHOLE_Z,
  WHALE_FLUKE_Z,
  WHALE_LENGTH_M,
  buildSwimmer,
} from './swimmers';

/** A bird that perches upright on a rock with its wings held out: the model's third pose. */
export interface Perch {
  /** The origin's height above the rock: the third pose's lowest point touches it. */
  readonly liftM: number;
  /** Atlas cell of the perched bird seen from in front. */
  readonly cell: number;
}

/** An animal that stands, walks or lies on the ground. */
export interface Footing {
  /** The origin's height above the ground. */
  readonly liftM: number;
  /** Distance between the fore and the hind support, metres: the slope is measured between them. */
  readonly spanM: number;
  /** How much of that slope the body takes (1 lies along it, 0.5 leans half as far), and the most it leans, radians. */
  readonly lean: number;
  readonly maxLeanRad: number;
  /** Legs make up the rest: each hoof is set on the ground under its own hip. */
  readonly legs: boolean;
  /** Strides per second at a walk. */
  readonly strideHz: number;
  /** The contact shadow under it: half its length and half its width, metres. */
  readonly shadowM: readonly [number, number];
}

/** A whale's surfacing: it rises, blows and rolls under again on the renderer's clock. */
export interface Blow {
  readonly periodSec: number;
  /** How long one surfacing lasts. */
  readonly surfaceSec: number;
  /** Between blows the origin runs this far below the depth motion gives; it rises by `riseM` to blow. */
  readonly cruiseM: number;
  readonly riseM: number;
  /** The spout's width and height, metres, and how far ahead of the origin it leaves the head. */
  readonly radiusM: number;
  readonly heightM: number;
  readonly aheadM: number;
  /** The sperm whale blows from high on the left of the forehead and dives flukes up. */
  readonly leftM?: number;
  readonly upM?: number;
  readonly flukeDive?: boolean;
  /** The spout is drawn out to this distance even when the whale itself is not. */
  readonly rangeM: number;
}

export interface SpeciesVisual {
  readonly id: string;
  /** Which of the budget's distance bands the animal uses. */
  readonly kind: AnimalKind;
  /** How the shader moves it. */
  readonly motion: Exclude<MotionClass, 'impostor'>;
  /** 0 is kept first when the animal cap bites: points of interest before ambient life. */
  readonly priority: number;
  /** Full and simplified meshes. */
  readonly lods: readonly [ModelData, ModelData];
  readonly params: MotionParams;
  /** Wing beats or tail strokes per second; tuning defaults from field descriptions, not measurements. */
  readonly cycleHz: number;
  /** Body length, metres. */
  readonly lengthM: number;
  /** Scale from the authored length to the nominal adult length, at every mesh level. */
  readonly adultScale?: number;
  /** Edge of the impostor card, metres. */
  readonly cardSizeM: number;
  /** Atlas cells: moving (top view for birds, side view for swimmers) and at rest. */
  readonly cell: number;
  readonly restCell: number;
  /** Wet skin shines; feathers do not. */
  readonly sheen: number;
  /** Leaps and rolls throw water, and a breath shows (dolphins). */
  readonly splashes: boolean;
  readonly perch?: Perch;
  readonly footing?: Footing;
  readonly blow?: Blow;
  /**
   * A fish of a feeding shoal (../boil.ts): it shows only as it breaks the surface, and its
   * splashes are placed from the break's own shape instead of a wave sample.
   */
  readonly breaks?: boolean;
  /** What a Blender-built file of this species must be (docs/wildlife.md §9.7). */
  readonly asset: AssetRules;
}

/** Triangle caps for the close, full and simplified levels of a file, and each species' atlas rectangle. */
const BIRD_CAPS = [1500, 300, 100] as const;
const NO_LIFT = { base: 0, rest: 0, perch: 0 };

function birdParams(spec: BirdSpec, beat: number, hand: number, lag: number, trim: number): MotionParams {
  const shoulder = spec.stations[0]!,
    wrist = spec.stations[spec.wrist]!;
  return { shape: [shoulder.x, shoulder.y, wrist.x, wrist.y], motion: [beat, hand, lag, trim] };
}

export interface Catalogue {
  readonly species: readonly SpeciesVisual[];
  readonly cells: readonly AtlasCell[];
}

/** Builds every model once. Pure: no Babylon, so tests can count triangles and check shapes. */
export function buildCatalogue(): Catalogue {
  const cells: AtlasCell[] = [];
  const cell = (model: ModelData, view: AtlasCell['view'], sizeM: number): number =>
    cells.push({ model, view, sizeM }) - 1;

  const bird = (
    id: string,
    spec: BirdSpec,
    priority: number,
    params: MotionParams,
    cycleHz: number,
    file: Pick<AssetRules, 'lengthM' | 'spanM' | 'boundM' | 'atlas'> & { triangles?: AssetRules['triangles'] },
    footing?: Footing,
    strideM = 0,
  ): SpeciesVisual => {
    const lods = [buildBird(spec, 0), buildBird(spec, 1)] as const;
    const cardSizeM = 2 * spec.stations[spec.stations.length - 1]!.x;
    let perch: Perch | undefined;
    if (spec.perch) {
      let lowest = 0;
      for (let i = 1; i < lods[0].perch.length; i += 3) lowest = Math.min(lowest, lods[0].perch[i]!);
      perch = { liftM: -lowest, cell: cell(lods[0], 'front-perch', cardSizeM) };
    }
    return {
      id,
      kind: 'bird',
      motion: 'bird',
      priority,
      lods,
      params,
      cycleHz,
      lengthM: spec.sections[0]!.z - spec.sections[spec.sections.length - 1]!.z,
      cardSizeM,
      cell: cell(lods[0], 'top', cardSizeM),
      restCell: cell(lods[0], 'side-rest', cardSizeM),
      sheen: 0,
      splashes: false,
      perch,
      footing,
      asset: {
        id,
        motion: 'bird',
        poses: perch ? ['rest', 'perch'] : ['rest'],
        triangles: BIRD_CAPS,
        ...file,
        lift: { base: 0, rest: footing?.liftM ?? 0, perch: perch?.liftM ?? 0 },
        // A floating bird's waterline is at the origin; only a standing or a perched pose touches ground.
        grounded: [...(footing ? (['rest'] as const) : []), ...(perch ? (['perch'] as const) : [])],
        strideM,
        joints: ['shoulder', 'wrist'],
      },
    };
  };

  const swimmer = (
    id: string,
    lods: readonly [ModelData, ModelData],
    lengthM: number,
    params: MotionParams,
    cycleHz: number,
    sheen: number,
    extra: Pick<SpeciesVisual, 'splashes' | 'footing' | 'blow' | 'breaks'>,
    file: Pick<AssetRules, 'boundM' | 'atlas' | 'triangles'>,
  ): SpeciesVisual => {
    const cardSizeM = lengthM + 0.2;
    const side = cell(lods[0], 'side', cardSizeM);
    // An animal that hauls out has a second pose, and a card of it.
    const rest = extra.footing ? cell(lods[0], 'side-rest', cardSizeM) : side;
    return {
      id,
      kind: 'swimmer',
      motion: 'swimmer',
      priority: 0,
      lods,
      params,
      cycleHz,
      lengthM,
      adultScale: (ADULT_LENGTH_M[id] ?? lengthM) / lengthM,
      cardSizeM,
      cell: side,
      restCell: rest,
      sheen,
      ...extra,
      asset: {
        id,
        motion: 'swimmer',
        poses: extra.footing ? ['rest'] : [],
        lengthM,
        spanM: 0,
        ...file,
        lift: { ...NO_LIFT, rest: extra.footing?.liftM ?? 0 },
        grounded: extra.footing ? ['rest'] : [],
        strideM: 0,
        joints: extra.blow ? ['fluke', 'blowhole'] : ['fluke'],
      },
    };
  };

  const goatLods = [buildGoat(GOAT_LODS[0]), buildGoat(GOAT_LODS[1])] as const;
  // A goat's card is square on its origin, so it reaches as far up as the hooves reach down.
  const goatCard = 2 * GOAT_STANDS_M + 0.14;
  const goatCell = cell(goatLods[0], 'side', goatCard);
  const species: SpeciesVisual[] = [
    // Shape: length, wave number along the body, fluke hinge, 1 for a side-to-side stroke.
    // Motion: stroke, fluke pitch, arch.
    swimmer(
      'bottlenose-dolphin',
      [buildDolphin(DOLPHIN_LODS[0]), buildDolphin(DOLPHIN_LODS[1])],
      DOLPHIN_LENGTH_M,
      { shape: [DOLPHIN_LENGTH_M, 2.4, DOLPHIN_FLUKE_Z, 0], motion: [0.075, 0.5, 0.115, 0], shallows: true },
      1.4,
      0.4,
      { splashes: true },
      { boundM: 1.25, atlas: [0, 160, 384, 192], triangles: [3000, 800, 270] },
    ),
    // A slow, shallow beat. The arch is the roll of the back as the whale goes under again.
    swimmer(
      'fin-whale',
      [buildSwimmer(FIN_WHALE, 0), buildSwimmer(FIN_WHALE, 1)],
      WHALE_LENGTH_M,
      { shape: [WHALE_LENGTH_M, 1.6, WHALE_FLUKE_Z, 0], motion: [0.012, 0.3, 0.035, 0] },
      0.25,
      0.4,
      {
        splashes: false,
        blow: {
          periodSec: 20,
          surfaceSec: 7,
          cruiseM: WHALE_BACK_M + 0.4,
          riseM: 1.62,
          radiusM: 1.5,
          heightM: 6,
          aheadM: WHALE_BLOWHOLE_Z,
          upM: 0.85,
          rangeM: 3000,
        },
      },
      { boundM: 10.5, atlas: [0, 0, 1024, 160], triangles: [8000, 2500, 830] },
    ),
    // The seal sweeps from side to side. Hauled out it lies along the rock, whatever its slope.
    swimmer(
      'monk-seal',
      [buildSwimmer(SEAL, 0), buildSwimmer(SEAL, 1)],
      SEAL_LENGTH_M,
      { shape: [SEAL_LENGTH_M, 2.2, -1.0, 1], motion: [0.05, 0, 0.1, 0] },
      1.1,
      0.12,
      {
        splashes: false,
        footing: {
          liftM: SEAL_LIES_M,
          spanM: 1.3,
          lean: 1,
          maxLeanRad: 0.6,
          legs: false,
          strideHz: 0,
          shadowM: [1.25, 0.42],
        },
      },
      { boundM: 1.35, atlas: [384, 160, 384, 192], triangles: [3000, 800, 270] },
    ),
    // The tuna is stiff: only the tail stock and the tail sweep, fast, from side to side.
    swimmer(
      'bluefin-tuna',
      [buildSwimmer(BLUEFIN, 0), buildSwimmer(BLUEFIN, 1)],
      TUNA_LENGTH_M,
      { shape: [TUNA_LENGTH_M, 2.6, TUNA_TAIL_Z, 1], motion: [0.07, 0, 0.05, 0] },
      3.5,
      0.5,
      { splashes: true, breaks: true },
      { boundM: 1.15, atlas: [0, 544, 384, 192], triangles: [3000, 800, 270] },
    ),
    // Gull: deep, loose beats with a flexing hand. Shearwater: shallow, stiff beats between glides.
    bird('yellow-legged-gull', GULL, 1, birdParams(GULL, 0.58, 0.42, 0.5, 0.1), 3.1, {
      lengthM: 0.58,
      spanM: 1.4,
      boundM: 0.8,
      atlas: [0, 352, 256, 192],
    }),
    bird('scopolis-shearwater', SHEARWATER, 1, birdParams(SHEARWATER, 0.4, 0.12, 0.3, -0.04), 4.2, {
      lengthM: 0.5,
      spanM: 1.18,
      boundM: 0.7,
      atlas: [256, 352, 256, 192],
    }),
    // Shag: quick, shallow beats low over the water; it floats with its back awash.
    bird('mediterranean-shag', SHAG, 1, birdParams(SHAG, 0.45, 0.15, 0.3, 0), 5, {
      lengthM: 0.72,
      spanM: 1,
      boundM: 0.65,
      atlas: [512, 352, 256, 192],
    }),
    // Heron: slow, deep beats on arched wings. It stands level on its long legs.
    bird(
      'grey-heron',
      HERON,
      1,
      birdParams(HERON, 0.5, 0.3, 0.5, 0.12),
      2.2,
      { lengthM: 0, spanM: 1.85, boundM: 1.05, atlas: [768, 352, 256, 192], triangles: [2000, 300, 100] },
      {
        liftM: HERON_STANDS_M,
        spanM: 0,
        lean: 0,
        maxLeanRad: 0,
        legs: false,
        strideHz: 0.7,
        shadowM: [0.2, 0.13],
      },
      HERON_STRIDE_M,
    ),
    {
      id: 'goat',
      kind: 'land',
      motion: 'walker',
      priority: 1,
      lods: goatLods,
      // Shape: stride, leg length and the hips' height, for the legs. Motion: how far the trunk
      // rises in a stride and how far a grazing head works, metres.
      params: { shape: [GOAT_STRIDE_M, GOAT_LEG_M, GOAT_HIP_Y, 0], motion: [0.012, 0.02, 0, 0] },
      cycleHz: 1.5,
      lengthM: GOAT_LENGTH_M,
      cardSizeM: goatCard,
      cell: goatCell,
      restCell: goatCell,
      sheen: 0,
      splashes: false,
      // A goat keeps its back nearer level than the hill: half the slope and no more than 0.25 rad.
      footing: {
        liftM: GOAT_STANDS_M,
        spanM: 0.57,
        lean: 0.5,
        maxLeanRad: 0.25,
        legs: true,
        strideHz: 1.5,
        shadowM: [0.52, 0.24],
      },
      asset: {
        id: 'goat',
        motion: 'walker',
        poses: ['rest'],
        lengthM: GOAT_LENGTH_M,
        spanM: 0,
        boundM: 1.3,
        triangles: [3000, 600, 200],
        atlas: [768, 160, 256, 192],
        // The file stands on the ground; the renderer holds the goat by the middle of its body.
        lift: { base: GOAT_STANDS_M, rest: GOAT_STANDS_M, perch: 0 },
        grounded: ['base', 'rest'],
        strideM: GOAT_STRIDE_M,
        joints: ['hip.fl', 'hip.fr', 'hip.hl', 'hip.hr'],
      },
    },
    swimmer(
      'striped-dolphin',
      [buildDolphin(DOLPHIN_LODS[0], true), buildDolphin(DOLPHIN_LODS[1], true)],
      DOLPHIN_LENGTH_M,
      { shape: [DOLPHIN_LENGTH_M, 2.4, DOLPHIN_FLUKE_Z, 0], motion: [0.075, 0.5, 0.115, 0], shallows: true },
      1.4,
      0.4,
      { splashes: true },
      { boundM: 1.25, atlas: [384, 544, 320, 192], triangles: [3000, 800, 270] },
    ),
    swimmer(
      'blue-shark',
      [buildSwimmer(BLUE_SHARK, 0), buildSwimmer(BLUE_SHARK, 1)],
      3,
      { shape: [3, 2.8, -0.94, 1], motion: [0.1, 0, 0, 0], shallows: true },
      0.85,
      0.43,
      { splashes: true },
      { boundM: 1.7, atlas: [704, 544, 320, 192], triangles: [3000, 800, 270] },
    ),
    swimmer(
      'sperm-whale',
      [buildSwimmer(SPERM_WHALE, 0), buildSwimmer(SPERM_WHALE, 1)],
      15.1,
      { shape: [15.1, 1.6, WHALE_FLUKE_Z * 0.75, 0], motion: [0.012, 0.3, 0.035, 0] },
      0.22,
      0.35,
      {
        splashes: false,
        blow: {
          periodSec: 23,
          surfaceSec: 10,
          cruiseM: 1.8,
          riseM: 1.77,
          radiusM: 1.3,
          heightM: 4,
          aheadM: 6.9,
          rangeM: 2500,
          leftM: 0.36,
          upM: 1.31,
          flukeDive: true,
        },
      },
      { boundM: 8.6, atlas: [0, 736, 1024, 288], triangles: [8000, 2500, 830] },
    ),
  ];
  return { species, cells };
}
