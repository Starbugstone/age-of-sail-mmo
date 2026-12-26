import { arrivalTimes, type Passage } from './arrival';
import type { Town } from './chart';

/** "16 min", "1½ h", "4½ h", "2 d": how long a crossing takes, as coarse as the forecast it rests on. */
export function roughly(seconds: number): string {
  if (!Number.isFinite(seconds)) return '';
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  if (minutes < 60) return minutes + ' min';
  const halves = Math.round(minutes / 30);
  if (halves < 48) return Math.floor(halves / 2) + (halves % 2 ? '½' : '') + ' h';
  return Math.round(minutes / 1440) + ' d';
}

/**
 * How long the ship would sail from this quay straight to another, in the wind she has now. A
 * forecast to choose a cargo by: the chart times the real course once it is plotted.
 */
export function crossing(ship: Passage, from: Town, to: Town): string {
  return roughly(arrivalTimes({ ...ship, pos: from.approach, speed: 0 }, [to.approach])[0]!);
}
