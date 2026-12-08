/**
 * The species the renderer can draw: geometry per level of detail, shader constants, impostor cells
 * and the priority used when a budget forces a choice. Ids match shared/data/wildlife/species.json.
 */
import type { WildlifeLodKind as AnimalKind } from '@aos/contracts';
import type { MotionClass, MotionParams } from './animation';
import { GULL, SHEARWATER, buildBird, type BirdSpec } from './birds';
import { DOLPHIN_FLUKE_Z, DOLPHIN_LENGTH_M, DOLPHIN_LODS, buildDolphin } from './dolphin';
import { GOAT_LENGTH_M, GOAT_LODS, GOAT_STANDS_M, buildGoat } from './goat';
import type { AtlasCell } from './impostors';
import type { ModelData } from './model';
import { HERON, HERON_STANDS_M, SHAG, SHAG_PERCH_FOLD, SHAG_PERCH_LIFT_M, SHAG_PERCH_RAD } from './shorebirds';
import {
  FIN_WHALE,
  SEAL,
  SEAL_LENGTH_M,
  SEAL_LIES_M,
  WHALE_BACK_M,
  WHALE_BLOWHOLE_Z,
  WHALE_FLUKE_Z,
  WHALE_LENGTH_M,
  buildSwimmer,
} from './swimmers';

/** A bird that perches upright on a rock with its wings held out. */
export interface Perch {
  /** The body's angle from level, radians. */
  readonly pitchRad: number;
  /** The origin's height above the rock. */
  readonly liftM: number;
  /** How far the wings are folded: the mix the model's perched neck was built from. */
  readonly fold: number;
}

/** An animal that stands, walks or lies on the ground. */
export interface Footing {
  /** The origin's height above the ground. */
  readonly liftM: number;
  /** Distance between the fore and the hind support, metres: the animal leans with the slope between them. */
  readonly spanM: number;
  /** Strides per second at a walk. */
  readonly strideHz: number;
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
}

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
    extra: Pick<SpeciesVisual, 'perch' | 'footing'> = {},
  ): SpeciesVisual => {
    const lods = [buildBird(spec, 0), buildBird(spec, 1)] as const;
    const cardSizeM = 2 * spec.stations[spec.stations.length - 1]!.x;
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
      ...extra,
    };
  };

  const swimmer = (
    id: string,
    lods: readonly [ModelData, ModelData],
    lengthM: number,
    params: MotionParams,
    cycleHz: number,
    sheen: number,
    extra: Pick<SpeciesVisual, 'splashes' | 'footing' | 'blow'>,
  ): SpeciesVisual => {
    const cardSizeM = lengthM + 0.2;
    const side = cell(lods[0], 'side', cardSizeM);
    return {
      id,
      kind: 'swimmer',
      motion: 'swimmer',
      priority: 0,
      lods,
      params,
      cycleHz,
      lengthM,
      cardSizeM,
      cell: side,
      restCell: side,
      sheen,
      ...extra,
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
      { shape: [DOLPHIN_LENGTH_M, 2.4, DOLPHIN_FLUKE_Z, 0], motion: [0.075, 0.5, 0.115, 0] },
      1.4,
      0.4,
      { splashes: true },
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
          // Between blows the back is half a metre under; at the top of a surfacing it stands 0.8 m out.
          cruiseM: WHALE_BACK_M + 0.4,
          riseM: 1.3,
          radiusM: 1.5,
          heightM: 6,
          aheadM: WHALE_BLOWHOLE_Z,
          rangeM: 3000,
        },
      },
    ),
    // The seal sweeps from side to side and lies with head and hind flippers raised.
    swimmer(
      'monk-seal',
      [buildSwimmer(SEAL, 0), buildSwimmer(SEAL, 1)],
      SEAL_LENGTH_M,
      { shape: [SEAL_LENGTH_M, 2.2, -1.0, 1], motion: [0.05, 0, 0.1, 0] },
      1.1,
      0.2,
      { splashes: false, footing: { liftM: SEAL_LIES_M, spanM: 1.3, strideHz: 0 } },
    ),
    // Gull: deep, loose beats with a flexing hand. Shearwater: shallow, stiff beats between glides.
    bird('yellow-legged-gull', GULL, 1, birdParams(GULL, 0.58, 0.42, 0.5, 0.1), 3.1),
    bird('scopolis-shearwater', SHEARWATER, 1, birdParams(SHEARWATER, 0.4, 0.12, 0.3, -0.04), 4.2),
    // Shag: quick, shallow beats low over the water; it floats with its back awash.
    bird('mediterranean-shag', SHAG, 1, birdParams(SHAG, 0.45, 0.15, 0.3, 0), 5, {
      perch: { pitchRad: SHAG_PERCH_RAD, liftM: SHAG_PERCH_LIFT_M, fold: SHAG_PERCH_FOLD },
    }),
    // Heron: slow, deep beats on arched wings.
    bird('grey-heron', HERON, 1, birdParams(HERON, 0.5, 0.3, 0.5, 0.12), 2.2, {
      footing: { liftM: HERON_STANDS_M, spanM: 0, strideHz: 0.7 },
    }),
    {
      id: 'goat',
      kind: 'bird',
      motion: 'walker',
      priority: 1,
      lods: goatLods,
      // Motion: how far the trunk rises in a stride and how far a grazing head works, metres.
      params: { shape: [0, 0, 0, 0], motion: [0.012, 0.02, 0, 0] },
      cycleHz: 1.5,
      lengthM: GOAT_LENGTH_M,
      cardSizeM: goatCard,
      cell: goatCell,
      restCell: goatCell,
      sheen: 0,
      splashes: false,
      footing: { liftM: GOAT_STANDS_M, spanM: 0.57, strideHz: 1.5 },
    },
  ];
  return { species, cells };
}
