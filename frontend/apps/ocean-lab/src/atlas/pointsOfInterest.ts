import type { Vec2 } from '@aos/contracts';
import data from '@shared/data/world/mediterranean/points-of-interest.json';
import type { Style } from '../port/district';

/**
 * Named places along the shore: old lights, sea forts, temples, monasteries, mills and works.
 * Real places at their real positions, moved to dry land where the game's coastline differs.
 * None can be entered and none collides. The inhabited ones buy provisions from a ship lying off
 * (outposts.ts); the rest are visual and informative only.
 */
export type PointOfInterestKind =
  'lighthouse' | 'watchtower' | 'fort' | 'temple' | 'ruin' | 'monastery' | 'windmill' | 'tonnara' | 'salt-pans';

export interface PointOfInterest {
  readonly id: string;
  readonly name: string;
  readonly kind: PointOfInterestKind;
  /** Chart metres. */
  readonly pos: Vec2;
  /** Water near it where a course can end, at least 300 m from any shore. */
  readonly approach: Vec2;
  /** One or two short factual sentences. */
  readonly blurb: string;
  /** How well the position and the drawn building match the real place. */
  readonly accuracy: string;
  readonly source: string;
  /** The real position, in degrees. */
  readonly lat: number;
  readonly lon: number;
  /** Which building of its kind is drawn. `landmark` is already drawn by its town. */
  readonly form?: string;
  /** Height of a tower or half-width of a fort in metres, or a count, by kind. */
  readonly size: number;
  readonly style: Style;
  readonly town?: string;
  /** Metres above the sea of a lamp that the town's landmark carries. */
  readonly lampM?: number;
}

export const pointsOfInterest = data.places as readonly PointOfInterest[];

/** Plain words for a list or a tooltip. */
export const pointOfInterestLabels: Readonly<Record<PointOfInterestKind, string>> = {
  lighthouse: 'Lighthouse',
  watchtower: 'Watchtower',
  fort: 'Fortress',
  temple: 'Temple ruins',
  ruin: 'Ancient ruins',
  monastery: 'Monastery',
  windmill: 'Windmills',
  tonnara: 'Tuna works',
  'salt-pans': 'Salt pans',
};

/** The named place standing exactly there, such as one the captain has pinned. */
export const pointOfInterestAt = (at: Vec2) => pointsOfInterestNear(at, 1)[0]?.place;

/** Named places within `range` metres of a point, nearest first. */
export function pointsOfInterestNear(at: Vec2, range: number) {
  return pointsOfInterest
    .map((place) => ({ place, range: Math.hypot(place.pos.x - at.x, place.pos.z - at.z) }))
    .filter((p) => p.range <= range)
    .sort((a, b) => a.range - b.range);
}
