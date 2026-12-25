import type { Vec2 } from '@aos/contracts';
import { boundFor, remainingM } from './bound';
import { picksAhead, sameStops } from './course';
import { distance } from './geography';
import type { Reading } from './sailing';
import type { SoloStore } from './soloStore';

export interface LostCourse {
  name: string;
  stops: readonly Vec2[];
  untilMs: number;
}

type Course = Pick<LostCourse, 'name' | 'stops'>;
/** `at`: where the ship was. The course belongs to that voyage alone. */
type SavedCourse = Course & { at: Vec2 };

const key = 'maestrale.mediterranean.solo.course.v1';
const REMEMBER_MS = 45_000;
/** After a reload the captain first has to find their bearings. */
const REMEMBER_RELOAD_MS = 600_000;
/** A mark a few ship's lengths off is quicker to tap again than to recall. */
const WORTH_KEEPING_M = 1500;
/** Her place is written again after this much way, and a course is hers within twice that. */
const PLACE_M = 250;

const text = (value: unknown): value is string => typeof value === 'string' && value !== '';
function point(value: unknown): Vec2 | undefined {
  const { x, z } = (value ?? {}) as Partial<Vec2>;
  return Number.isFinite(x) && Number.isFinite(z) ? { x: x!, z: z! } : undefined;
}
/** The save, when every field of it can be sailed by. */
function readCourse(saved: string): SavedCourse | undefined {
  const { name, stops, at } = (JSON.parse(saved || 'null') ?? {}) as Record<keyof SavedCourse, unknown>;
  const place = point(at);
  const marks = Array.isArray(stops) ? stops.map(point) : [];
  if (!text(name) || !place || !marks.length || !marks.every((p) => p !== undefined)) return undefined;
  return { name, stops: marks, at: place };
}

/** Another voyage begins: the course of the last one is not hers. */
export function forgetCourse(store: SoloStore) {
  try {
    store.setItem(key, '');
  } catch {
    /* Blocked storage holds no course. */
  }
}

/**
 * A touch of the helm or a stray tap on the water ends a voyage that took a chart to plot. Keep it
 * for a while, so one tap brings it back. A course that ended by itself, or was changed on the
 * chart, is not lost. With a solo `store` the course outlives the page too: a reload furls the sails
 * and drops the pilot, and the same button takes it up again.
 */
export class CourseMemory {
  lost: LostCourse | undefined;
  private last: Course | undefined;
  /** What the store holds, once it has been read. */
  private saved: SavedCourse | null | undefined;

  constructor(private readonly store?: SoloStore) {}

  observe(ship: Reading, onChart: boolean): void {
    this.recall(ship);
    this.follow(ship, onChart);
    this.keep(ship.pos);
  }

  /** She starts again at another port: neither this course nor a dropped one is hers. */
  forget(): void {
    this.last = this.lost = undefined;
    this.saved = null;
    if (this.store) forgetCourse(this.store);
  }

  /** The course the page was left on, once. */
  private recall({ pos, utcMs }: Reading): void {
    if (!this.store || this.saved !== undefined) return;
    this.saved = null;
    try {
      const course = readCourse(this.store.getItem(key) ?? '');
      if (!course || distance(course.at, pos) > 2 * PLACE_M) return forgetCourse(this.store);
      this.saved = course;
      this.lost = { name: course.name, stops: course.stops, untilMs: utcMs + REMEMBER_RELOAD_MS };
    } catch {
      /* Unreadable or blocked storage: she drifts as before. */
    }
  }

  /** The store still holds what this page wrote or read. */
  private holds(saved: SavedCourse): boolean {
    try {
      return this.store?.getItem(key) === JSON.stringify(saved);
    } catch {
      return false;
    }
  }

  /** Another tab of this voyage has set a course since. */
  private givesWay(saved: SavedCourse): boolean {
    try {
      const now = this.store?.getItem(key);
      return now !== JSON.stringify(saved) && (!!now || !this.last);
    } catch {
      return true;
    }
  }

  private keep(pos: Vec2): void {
    if (!this.store) return;
    const { saved } = this;
    const course = this.last ?? this.lost;
    if (!course) {
      if (saved && this.holds(saved)) forgetCourse(this.store);
      this.saved = null;
      return;
    }
    const { name, stops } = course;
    if (saved?.name === name && sameStops(saved.stops, stops) && distance(saved.at, pos) < PLACE_M) return;
    const at = { x: pos.x, z: pos.z };
    // The course here gives way to a newer one of another tab, unless it is new itself.
    const known = saved && (!this.last || distance(saved.stops.at(-1)!, stops.at(-1)!) <= 1);
    if (known && this.givesWay(saved)) {
      this.saved = { ...saved, at };
      return;
    }
    // A stop can carry more than its place, such as a fishing ground's name.
    this.saved = { name, stops: stops.map(({ x, z }) => ({ x, z })), at };
    try {
      this.store.setItem(key, JSON.stringify(this.saved));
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
    // A pick already passed must not send her back.
    const ahead = picksAhead(ship.picks?.length ? ship.picks : ship.legs, ship.legs);
    this.last = { name: boundFor(ship)?.name ?? 'open water', stops: ahead.length ? ahead : [end] };
  }
}
