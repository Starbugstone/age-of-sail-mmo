/**
 * The species the renderer can draw: geometry per level of detail, shader constants, impostor cells
 * and the priority used when a budget forces a choice. Ids match shared/data/wildlife/species.json.
 */
import type { MotionParams } from './animation';
import { BIRD_LODS, GULL, SHEARWATER, buildBird, type BirdSpec } from './birds';
import type { AnimalKind } from './budget';
import { DOLPHIN_FLUKE_Z, DOLPHIN_LENGTH_M, DOLPHIN_LODS, buildDolphin } from './dolphin';
import type { AtlasCell } from './impostors';
import type { ModelData } from './model';

export interface SpeciesVisual {
  readonly id: string;
  readonly kind: AnimalKind;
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
  /** A resting bird's origin sits this far above the water or rock it rests on. */
  readonly restLiftM: number;
  /** Wet skin shines; feathers do not. */
  readonly sheen: number;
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
    restLiftM: number,
    cycleHz: number,
  ): SpeciesVisual => {
    const lods = [buildBird(spec, BIRD_LODS[0]), buildBird(spec, BIRD_LODS[1])] as const;
    const cardSizeM = 2 * spec.stations[spec.stations.length - 1]!.x;
    return {
      id,
      kind: 'bird',
      priority,
      lods,
      params,
      cycleHz,
      lengthM: spec.sections[0]!.z - spec.sections[spec.sections.length - 1]!.z,
      cardSizeM,
      cell: cell(lods[0], 'top', cardSizeM),
      restCell: cell(lods[0], 'side-rest', cardSizeM),
      restLiftM,
      sheen: 0,
    };
  };

  const dolphinLods = [buildDolphin(DOLPHIN_LODS[0]), buildDolphin(DOLPHIN_LODS[1])] as const;
  const dolphinCard = DOLPHIN_LENGTH_M + 0.2;
  const dolphinCell = cell(dolphinLods[0], 'side', dolphinCard);
  const species: SpeciesVisual[] = [
    {
      id: 'bottlenose-dolphin',
      kind: 'swimmer',
      priority: 0,
      lods: dolphinLods,
      // Shape: length, wave number along the body, fluke hinge. Motion: stroke, fluke pitch, arch.
      params: { shape: [DOLPHIN_LENGTH_M, 2.4, DOLPHIN_FLUKE_Z, 0], motion: [0.075, 0.5, 0.115, 0] },
      cycleHz: 1.4,
      lengthM: DOLPHIN_LENGTH_M,
      cardSizeM: dolphinCard,
      cell: dolphinCell,
      restCell: dolphinCell,
      restLiftM: 0,
      sheen: 0.4,
    },
    // Gull: deep, loose beats with a flexing hand. Shearwater: shallow, stiff beats between glides.
    bird('yellow-legged-gull', GULL, 1, birdParams(GULL, 0.58, 0.42, 0.5, 0.1), 0.035, 3.1),
    bird('scopolis-shearwater', SHEARWATER, 1, birdParams(SHEARWATER, 0.4, 0.12, 0.3, -0.04), 0.03, 4.2),
  ];
  return { species, cells };
}
