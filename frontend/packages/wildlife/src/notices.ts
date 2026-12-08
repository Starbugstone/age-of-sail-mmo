import type { WildlifeTier } from '@aos/contracts';

/** One decision gates both a notable line and its corresponding sound. Local to one viewer. */
export function createWildlifeNotices() {
  let last = -Infinity,
    lastRare = -Infinity;
  const bySpecies = new Map<string, number>();
  return (speciesId: string, tier: WildlifeTier, utc: number): boolean => {
    if (
      tier === 'common' ||
      utc - last < 90 ||
      (tier === 'rare' ? utc - lastRare < 1200 : utc - (bySpecies.get(speciesId) ?? -Infinity) < 600)
    )
      return false;
    last = utc;
    bySpecies.set(speciesId, utc);
    if (tier === 'rare') lastRare = utc;
    return true;
  };
}
