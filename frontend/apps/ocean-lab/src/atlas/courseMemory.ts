import type { Vec2 } from '@aos/contracts';
import { boundFor, remainingM } from './bound';
import { distance } from './geography';
import type { Reading } from './sailing';
import type { SoloStore } from './soloStore';

export interface LostCourse {
  name: string;
  stops: readonly Vec2[];
  untilMs: number;
}

type Course = Pick<LostCourse, 'name' | 'stops'>;

const key = 'maestrale.mediterranean.solo.course.v1';
const REMEMBER_MS = 45_000;
/** After a reload the captain first has to find their bearings. */
const REMEMBER_RELOAD_MS = 600_000;
/** A mark a few ship's lengths off is quicker to tap again than to recall. */
const WORTH_KEEPING_M = 1500;

/**
 * A touch of the helm or a stray tap on the water ends a voyage that took a chart to plot. Keep it
 * for a while, so one tap brings it back. A course that ended by itself, or was changed on the
 * chart, is not lost. With a solo `store` the course outlives the page too: a reload furls the sails
 * and drops the pilot, and the same button takes it up again.
 */
export class CourseMemory {
  lost: LostCourse | undefined;
  private last: Course | undefined;
  private saved: string | undefined;

  constructor(private readonly store?: SoloStore) {}

  observe(ship: Reading, onChart: boolean): void {
    this.recall(ship.utcMs);
    this.follow(ship, onChart);
    this.keep();
  }

  /** The course the page was left on, once. */
  private recall(utcMs: number): void {
    if (!this.store || this.saved !== undefined) return;
    this.saved = '';
    try {
      this.saved = this.store.getItem(key) ?? '';
      const course = JSON.parse(this.saved || 'null') as Course | null;
      if (course?.name && course.stops.length) this.lost = { ...course, untilMs: utcMs + REMEMBER_RELOAD_MS };
    } catch {
      /* Unreadable or blocked storage: she drifts as before. */
    }
  }

  private keep(): void {
    const { last, lost } = this;
    const course = last ?? (lost && { name: lost.name, stops: lost.stops });
    const text = course ? JSON.stringify(course) : '';
    if (!this.store || text === this.saved) return;
    this.saved = text;
    try {
      this.store.setItem(key, text);
    } catch {
      /* Private browsing. */
    }
  }

  private follow(ship: Reading, onChart: boolean): void {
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
