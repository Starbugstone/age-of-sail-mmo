import type { Vec2 } from '@aos/contracts';
import { boundFor, remainingM } from './bound';
import { distance } from './geography';
import type { Reading } from './sailing';

export interface LostCourse {
  name: string;
  stops: readonly Vec2[];
  untilMs: number;
}

const REMEMBER_MS = 45_000;
/** A mark a few ship's lengths off is quicker to tap again than to recall. */
const WORTH_KEEPING_M = 1500;

/**
 * A touch of the helm or a stray tap on the water ends a voyage that took a chart to plot. Keep it
 * for a while, so one tap brings it back. A course that ended by itself, or was changed on the
 * chart, is not lost.
 */
export class CourseMemory {
  lost: LostCourse | undefined;
  private last: { name: string; stops: readonly Vec2[] } | undefined;

  observe(ship: Reading, onChart: boolean): void {
    const end = ship.legs.at(-1);
    const { last } = this;
    if (this.lost && (ship.utcMs > this.lost.untilMs || onChart)) this.lost = undefined;
    const replaced = last && (!end || distance(end, last.stops.at(-1)!) > 1);
    if (replaced) {
      this.last = undefined;
      const ended = /^(At destination|Course blocked)/.test(ship.message);
      if (!onChart && !ended && remainingM(ship.pos, last.stops) > WORTH_KEEPING_M)
        this.lost = { ...last, untilMs: ship.utcMs + REMEMBER_MS };
    }
    if (!end || ship.following !== null) return;
    if (this.lost && distance(end, this.lost.stops.at(-1)!) <= 1) this.lost = undefined;
    const stops = ship.picks?.length ? ship.picks : ship.legs;
    // The marks still ahead: a pick already passed must not send her back.
    const ahead = stops.filter((stop) => ship.legs.some((leg) => distance(leg, stop) < 1));
    this.last = { name: boundFor(ship)?.name ?? 'open water', stops: ahead.length ? ahead : [end] };
  }
}
