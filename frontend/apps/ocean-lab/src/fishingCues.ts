/**
 * Honest fishing cues (docs/wildlife.md §8.2): a fishing-cue species (a tuna boil and the birds
 * working it) is drawn only at a fishing ground that lists it, and only while the same schedule
 * query the catch uses has the feeding bout there. The lab has no stock, so there is no abundance
 * band to gate on. Pure: the app passes it the scheduled events at 2 Hz.
 */
import { wildlifePosition, type Vec2, type WildlifeEvent } from '@aos/contracts';
import roster from '@shared/data/wildlife/species.json';

export interface CueGround {
  readonly id: string;
  readonly centre: Vec2;
  readonly radiusM: number;
  readonly cueSpeciesIds: readonly string[];
}

/** Species whose only reason to be seen is to say "fish here". */
export const FISHING_CUE_SPECIES: ReadonlySet<string> = new Set(
  roster.species.filter((s) => s.role === 'fishing-cue').map((s) => s.id),
);

const pos = { x: 0, z: 0, headingRad: 0 };

/** The ground whose circle holds `at` and which lists `speciesId` as a cue, if any. */
export function cueGroundAt(grounds: readonly CueGround[], speciesId: string, at: Vec2): CueGround | undefined {
  return grounds.find(
    (g) => g.cueSpeciesIds.includes(speciesId) && Math.hypot(at.x - g.centre.x, at.z - g.centre.z) <= g.radiusM,
  );
}

/**
 * `events` without the fishing cues that nobody can fish on. `bout(ground, speciesId)` is the
 * question the catch asks (the lab's `feedingBout` at the same time), so cue and catch agree.
 * Every other species passes through untouched.
 */
export function honestCues(
  events: readonly WildlifeEvent[],
  grounds: readonly CueGround[],
  utcSec: number,
  bout: (ground: CueGround, speciesId: string) => boolean,
  cueSpecies: ReadonlySet<string> = FISHING_CUE_SPECIES,
): readonly WildlifeEvent[] {
  if (!events.some((e) => cueSpecies.has(e.speciesId))) return events;
  return events.filter((event) => {
    if (!cueSpecies.has(event.speciesId)) return true;
    wildlifePosition(event, utcSec, pos);
    const ground = cueGroundAt(grounds, event.speciesId, pos);
    return ground !== undefined && bout(ground, event.speciesId);
  });
}
