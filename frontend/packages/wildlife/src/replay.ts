import type { Vec2, WildlifeReplaySync } from '@aos/contracts';
import type { WildlifeData } from './data';
import { wildlifeEvents } from './schedule';
import { HISTORY_SECONDS, type WildlifeCalendar } from './weather';

/** Decode once per accepted presence sync. The caller supplies its existing server clock estimate. */
export function prepareWildlifeReplay(sync: WildlifeReplaySync, serverUtcSec: number, loaded: readonly WildlifeData[]) {
  const { weather, revisions } = sync;
  if (
    !Number.isSafeInteger(Math.floor(serverUtcSec)) ||
    !weather.length ||
    weather.length > HISTORY_SECONDS + 1 ||
    weather[0]!.effectiveUtcSec > serverUtcSec - HISTORY_SECONDS ||
    weather.some(
      (w, i) =>
        !Number.isSafeInteger(w.effectiveUtcSec) ||
        w.effectiveUtcSec > serverUtcSec ||
        (i > 0 && w.effectiveUtcSec <= weather[i - 1]!.effectiveUtcSec) ||
        !['calm', 'breeze', 'rough', 'storm'].includes(w.seaState) ||
        !(w.visibilityM >= 0 && Number.isFinite(w.visibilityM)),
    )
  )
    throw new RangeError('Incomplete or invalid wildlife weather history');
  if (
    !revisions.length ||
    revisions.length > 2 ||
    revisions[0]!.activeFromUtcSec > serverUtcSec ||
    (revisions[1] &&
      (revisions[1].activeFromUtcSec <= serverUtcSec || revisions[0]!.revision === revisions[1].revision))
  )
    throw new RangeError('Invalid wildlife revision timeline');
  const prepared = revisions.map((r) => {
    const data = loaded.find((d) => d.region.regionId === sync.regionId && d.region.revision === r.revision);
    if (!data || !Number.isSafeInteger(r.activeFromUtcSec) || r.activeFromUtcSec % 1800 !== 0)
      throw new RangeError('Missing wildlife revision or invalid activation');
    return { ...data, activeFromUtcSec: r.activeFromUtcSec };
  });
  return (estimatedUtcSec: number, centre: Vec2, radiusM: number, calendar: WildlifeCalendar) => {
    const data = prepared[1] && estimatedUtcSec >= prepared[1].activeFromUtcSec ? prepared[1] : prepared[0]!;
    if (estimatedUtcSec < serverUtcSec) throw new RangeError('Wildlife observation predates sync');
    return wildlifeEvents(data, weather, calendar, estimatedUtcSec, centre, radiusM);
  };
}
