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

/** `orderedMs`: when the captain gave this order. No two orders share it, and the newest one counts. */
type Course = Pick<LostCourse, 'name' | 'stops'> & { orderedMs: number };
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
/** A tab that was closed leaves its order behind. It is swept out with a later write. */
const SWEEP_MS = 30 * 86_400_000;

const text = (value: unknown): value is string => typeof value === 'string' && value !== '';
function point(value: unknown): Vec2 | undefined {
  const { x, z } = (value ?? {}) as Partial<Vec2>;
  return Number.isFinite(x) && Number.isFinite(z) ? { x: x!, z: z! } : undefined;
}
/** A save, when every field of it can be sailed by. One without a time is from an older version. */
function readCourse(saved: unknown): SavedCourse[] {
  const { name, stops, at, orderedMs } = (saved ?? {}) as Record<keyof SavedCourse, unknown>;
  const place = point(at);
  const marks = Array.isArray(stops) ? stops.map(point) : [];
  if (!text(name) || !place || !marks.length || !marks.every((p) => p !== undefined)) return [];
  return [{ name, stops: marks, at: place, orderedMs: Number.isFinite(orderedMs) ? (orderedMs as number) : 0 }];
}
function readCourses(store: SoloStore): SavedCourse[] {
  try {
    const saved: unknown = JSON.parse(store.getItem(key) || 'null');
    return (Array.isArray(saved) ? saved : [saved]).flatMap(readCourse);
  } catch {
    /* Unreadable or blocked storage: she drifts as before. */
    return [];
  }
}
function writeCourses(store: SoloStore, courses: readonly SavedCourse[]) {
  try {
    store.setItem(key, courses.length ? JSON.stringify(courses) : '');
  } catch {
    /* Private browsing. */
  }
}

/** Another voyage begins: the course of the last one is not hers. */
export const forgetCourse = (store: SoloStore) => writeCourses(store, []);

/**
 * A touch of the helm or a stray tap on the water ends a voyage that took a chart to plot. Keep it
 * for a while, so one tap brings it back. A course that ended by itself, or was changed on the
 * chart, is not lost. With a solo `store` the course outlives the page too: a reload furls the sails
 * and drops the pilot, and the same button takes it up again.
 *
 * The store has one entry for each order, not for each tab. The page that sails an order writes its
 * entry, and takes it out once the order has ended, was given up or gave way to a new one. Plotting,
 * editing, resuming and taking up again are new orders. A page that loads only reads, and offers the
 * newest order given for a ship where it finds her.
 */
export class CourseMemory {
  lost: (LostCourse & Course) | undefined;
  private last: Course | undefined;
  /** The marks of the captain in the last reading. A new list is a new order, also for the same place. */
  private picks: Reading['picks'];
  private paused = false;
  /** The entry offered since the page was loaded. Another tab may still sail that order. */
  private read: SavedCourse | null | undefined;
  /** The orders this page had at the last reading, under way or on offer. */
  private held: number[] = [];

  constructor(private readonly store?: SoloStore) {}

  observe(ship: Reading, onChart: boolean): void {
    this.recall(ship);
    this.follow(ship, onChart);
    this.keep(ship);
  }

  /** She starts again at another port: neither this course nor a dropped one is hers. */
  forget(): void {
    this.last = this.lost = undefined;
    this.read = null;
    this.held = [];
    if (this.store) forgetCourse(this.store);
  }

  /** The course the page was left on, once. */
  private recall({ pos, utcMs }: Reading): void {
    if (!this.store || this.read !== undefined) return;
    const [course] = readCourses(this.store)
      .filter(({ at }) => distance(at, pos) <= 2 * PLACE_M)
      .sort((a, b) => b.orderedMs - a.orderedMs);
    this.read = course ?? null;
    if (!course) return;
    const { name, stops, orderedMs } = course;
    this.lost = { name, stops, orderedMs, untilMs: utcMs + REMEMBER_RELOAD_MS };
  }

  private keep({ pos, utcMs }: Reading): void {
    const { store, last, lost, read, held } = this;
    const mine = [last, lost].filter((course) => course !== undefined);
    if (!store || !(mine.length || held.length)) return;
    this.held = mine.map(({ orderedMs }) => orderedMs);
    const before = readCourses(store);
    const text = JSON.stringify(before);
    /** Only read here, and written by another tab since. */
    const elsewhere = (entry: SavedCourse) =>
      entry.orderedMs === read?.orderedMs && JSON.stringify(entry) !== JSON.stringify(read);
    const after = before.filter(
      (entry) => this.held.includes(entry.orderedMs) || !held.includes(entry.orderedMs) || elsewhere(entry),
    );
    for (const { name, stops, orderedMs } of mine) {
      if (orderedMs === read?.orderedMs) continue;
      const i = after.findIndex((entry) => entry.orderedMs === orderedMs);
      const entry = after[i];
      // A new start has taken it out: only a course under way is written again.
      if (!entry && orderedMs !== last?.orderedMs) continue;
      if (entry?.name === name && sameStops(entry.stops, stops) && distance(entry.at, pos) < PLACE_M) continue;
      // A stop can carry more than its place, such as a fishing ground's name.
      const places = stops.map(({ x, z }) => ({ x, z }));
      after.splice(entry ? i : after.length, 1, { name, stops: places, at: { x: pos.x, z: pos.z }, orderedMs });
    }
    if (JSON.stringify(after) === text) return;
    const old = utcMs - SWEEP_MS;
    writeCourses(
      store,
      after.filter(({ orderedMs }) => orderedMs > old || this.held.includes(orderedMs)),
    );
  }

  /** Later than every order in the store, whatever the clock says. */
  private orderNow(utcMs: number): number {
    const known = this.store ? readCourses(this.store) : [];
    return Math.max(utcMs, ...known.map(({ orderedMs }) => orderedMs + 1));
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
    const ordered = !this.last || ship.picks !== this.picks || (this.paused && !ship.paused);
    this.picks = ship.picks;
    this.paused = ship.paused;
    if (!end || ship.following !== null) return;
    if (this.lost && distance(end, this.lost.stops.at(-1)!) <= 1) this.lost = undefined;
    // A pick already passed must not send her back.
    const ahead = picksAhead(ship.picks?.length ? ship.picks : ship.legs, ship.legs);
    this.last = {
      name: boundFor(ship)?.name ?? 'open water',
      stops: ahead.length ? ahead : [end],
      orderedMs: ordered ? this.orderNow(ship.utcMs) : last!.orderedMs,
    };
  }
}
