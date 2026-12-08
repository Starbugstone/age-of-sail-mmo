import type { DayPhase, SeaStateId, Season, WildlifeConditions } from '@aos/contracts';

export interface WildlifeWeather {
  readonly effectiveUtcSec: number;
  readonly seaState: SeaStateId;
  readonly visibilityM: number;
}
export type WildlifeCalendar = (utc: number) => { season: Season; dayPhase: DayPhase };
export const HISTORY_SECONDS = 7200;

export function dayPhaseAt(hour: number): DayPhase {
  const h = ((hour % 24) + 24) % 24;
  return h < 5 || h >= 20 ? 'night' : h < 7 ? 'dawn' : h < 18 ? 'day' : 'dusk';
}

/** Index of the last accepted snapshot effective at or before utc, or -1. */
export function weatherIndex(history: readonly WildlifeWeather[], utc: number): number {
  let lo = 0,
    hi = history.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (history[mid]!.effectiveUtcSec <= utc) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/** Used by the sync producer (lab controls stand in here). Keep the predecessor as well as all transitions. */
export function appendWeather(history: readonly WildlifeWeather[], record: WildlifeWeather): WildlifeWeather[] {
  const last = history.at(-1);
  if (
    !Number.isSafeInteger(record.effectiveUtcSec) ||
    !(record.visibilityM >= 0 && Number.isFinite(record.visibilityM)) ||
    (last && record.effectiveUtcSec < last.effectiveUtcSec)
  )
    throw new RangeError('Invalid wildlife weather activation');
  const first = Math.max(0, weatherIndex(history, record.effectiveUtcSec - HISTORY_SECONDS));
  const result = history.slice(first, last?.effectiveUtcSec === record.effectiveUtcSec ? -1 : undefined);
  result.push(record);
  return result;
}

export function conditionsAt(
  history: readonly WildlifeWeather[],
  calendar: WildlifeCalendar,
  utc: number,
): WildlifeConditions {
  const weather = history[weatherIndex(history, utc)];
  if (!weather) throw new RangeError('Missing wildlife weather history');
  return { seaState: weather.seaState, visibilityM: weather.visibilityM, ...calendar(utc) };
}
