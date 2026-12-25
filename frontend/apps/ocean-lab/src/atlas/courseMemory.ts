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
 * editing, resuming and taking up again are new orders. A dropped course has its entry only while no
 * other is under way. A page that loads only reads, and offers the newest order given for a ship where
 * it finds her, for as long as that entry stands.
 */
export class CourseMemory {
  lost: (LostCourse & Course) | undefined;
  private last: Course | undefined;
  /** The marks of the captain in the last reading. A new list is a new order, also for the same place. */
  private picks: Reading['picks'];
  private paused = false;
  /** The entry offered since the page was loaded, until this page takes it out. Another tab may still sail that order. */
  private read: SavedCourse | null | undefined;
  /** The orders this page had in the store at the last reading. */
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
    const { store, last, held, read } = this;
    if (!store || !(last || this.lost || held.length)) return;
    const before = readCourses(store);
    if (read && this.lost?.orderedMs === read.orderedMs) {
      // Another tab may have passed a mark since, or have no more use for it.
      const entry = before.find(({ orderedMs }) => orderedMs === read.orderedMs);
      this.lost = entry && { ...this.lost, name: entry.name, stops: entry.stops };
    }
    const mine = last ?? this.lost;
    this.held = mine ? [mine.orderedMs] : [];
    /** Only read here, and written by another tab since. */
    const elsewhere = (entry: SavedCourse) =>
      entry.orderedMs === read?.orderedMs && JSON.stringify(entry) !== JSON.stringify(read);
    const after = before.filter(
      (entry) => entry.orderedMs === mine?.orderedMs || !held.includes(entry.orderedMs) || elsewhere(entry),
    );
    if (last && !after.some(({ orderedMs }) => orderedMs === read?.orderedMs)) this.read = null;
    const i = after.findIndex(({ orderedMs }) => orderedMs === mine?.orderedMs);
    const entry = after[i];
    // Not one that was only read, nor a dropped one that a new start has taken out.
    if (mine && mine.orderedMs !== this.read?.orderedMs && (entry || last || !held.includes(mine.orderedMs))) {
      const { name, stops, orderedMs } = mine;
      // A stop can carry more than its place, such as a fishing ground's name.
      const places = stops.map(({ x, z }) => ({ x, z }));
      if (entry?.name !== name || !sameStops(entry.stops, stops) || distance(entry.at, pos) >= PLACE_M)
        after.splice(entry ? i : after.length, 1, { name, stops: places, at: { x: pos.x, z: pos.z }, orderedMs });
    }
    if (JSON.stringify(after) === JSON.stringify(before)) return;
    const old = utcMs - SWEEP_MS;
    writeCourses(
      store,
      after.filter(({ orderedMs }) => orderedMs > old || orderedMs === mine?.orderedMs),
    );
  }

  /** Later than every order in the store and the one read from it, whatever the clock says. */
  private orderNow(utcMs: number): number {
    const known = this.store ? readCourses(this.store) : [];
    if (this.read) known.push(this.read);
    return Math.max(utcMs, ...known.map(({ orderedMs }) => orderedMs + 1));
  }

  private follow(ship: Reading, onChart: boolean): void {
    const end = ship.legs.at(-1);
    const { last } = this;
    if (this.lost && (ship.utcMs > this.lost.untilMs || onChart)) this.lost = undefined;
    // Marks added behind its end, as a resume does one by one, leave a course as it was.
    const replaced = last && !ship.legs.some((leg) => distance(leg, last.stops.at(-1)!) <= 1);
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
    let taken: number | undefined;
    if (this.lost && distance(end, this.lost.stops.at(-1)!) <= 1) {
      taken = this.lost.orderedMs;
      this.lost = undefined;
    }
    // A pick already passed must not send her back.
    const ahead = picksAhead(ship.picks?.length ? ship.picks : ship.legs, ship.legs);
    this.last = {
      name: boundFor(ship)?.name ?? 'open water',
      stops: ahead.length ? ahead : [end],
      orderedMs: ordered ? this.orderNow(ship.utcMs) : last!.orderedMs,
    };
    if (taken === undefined) return;
    // The new order stands in place of the one taken up, whoever wrote that.
    this.held.push(taken);
    if (this.read?.orderedMs === taken) this.read = null;
  }
}
