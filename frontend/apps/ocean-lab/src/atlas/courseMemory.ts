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

/** `orderedMs`: when the captain gave this order. The newest one counts. */
type Course = Pick<LostCourse, 'name' | 'stops'> & { orderedMs: number };
/** `at`: where the ship was. The course belongs to that voyage alone. `tab`: the page that sails it. */
type SavedCourse = Course & { at: Vec2; tab: string };

const key = 'maestrale.mediterranean.solo.course.v1';
const REMEMBER_MS = 45_000;
/** After a reload the captain first has to find their bearings. */
const REMEMBER_RELOAD_MS = 600_000;
/** A mark a few ship's lengths off is quicker to tap again than to recall. */
const WORTH_KEEPING_M = 1500;
/** Her place is written again after this much way, and a course is hers within twice that. */
const PLACE_M = 250;
/** A tab that was closed leaves its course behind until the next page is loaded. */
const MAX_TABS = 4;

const text = (value: unknown): value is string => typeof value === 'string' && value !== '';
function point(value: unknown): Vec2 | undefined {
  const { x, z } = (value ?? {}) as Partial<Vec2>;
  return Number.isFinite(x) && Number.isFinite(z) ? { x: x!, z: z! } : undefined;
}
/** A save, when every field of it can be sailed by. One from before the tabs were told apart is the oldest order. */
function readCourse(saved: unknown): SavedCourse[] {
  const { name, stops, at, tab, orderedMs } = (saved ?? {}) as Record<keyof SavedCourse, unknown>;
  const place = point(at);
  const marks = Array.isArray(stops) ? stops.map(point) : [];
  if (!text(name) || !place || !marks.length || !marks.every((p) => p !== undefined)) return [];
  return [
    {
      name,
      stops: marks,
      at: place,
      tab: text(tab) ? tab : '',
      orderedMs: Number.isFinite(orderedMs) ? (orderedMs as number) : 0,
    },
  ];
}
/** The course of each tab, the last one written at the end. */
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
    store.setItem(key, courses.length ? JSON.stringify(courses.slice(-MAX_TABS)) : '');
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
 * and drops the pilot, and the same button takes it up again. Each tab keeps its own course there, so
 * none can wipe or block that of another. A page that loads takes the newest order given for a ship
 * where it finds her.
 */
export class CourseMemory {
  lost: (LostCourse & Course) | undefined;
  private last: Course | undefined;
  /** The marks of the captain in the last reading. A new list is a new order, also for the same place. */
  private picks: Reading['picks'];
  private paused = false;
  /** What this page has in the store, once that has been read. */
  private saved: SavedCourse | null | undefined;
  private readonly tab = Math.random().toString(36).slice(2);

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

  /** The course the page was left on, once. A tab that still sails one of the others writes it again. */
  private recall({ pos, utcMs }: Reading): void {
    if (!this.store || this.saved !== undefined) return;
    this.saved = null;
    const [course] = readCourses(this.store)
      .filter(({ at }) => distance(at, pos) <= 2 * PLACE_M)
      .sort((a, b) => b.orderedMs - a.orderedMs);
    if (!course) return forgetCourse(this.store);
    this.saved = { ...course, tab: this.tab };
    writeCourses(this.store, [this.saved]);
    const { name, stops, orderedMs } = course;
    this.lost = { name, stops, orderedMs, untilMs: utcMs + REMEMBER_RELOAD_MS };
  }

  private keep(pos: Vec2): void {
    if (!this.store) return;
    const { saved } = this;
    const course = this.last ?? this.lost;
    if (!course && !saved) return;
    if (
      saved &&
      saved.orderedMs === course?.orderedMs &&
      saved.name === course.name &&
      sameStops(saved.stops, course.stops) &&
      distance(saved.at, pos) < PLACE_M
    )
      return;
    // A stop can carry more than its place, such as a fishing ground's name.
    this.saved = course
      ? {
          name: course.name,
          stops: course.stops.map(({ x, z }) => ({ x, z })),
          at: { x: pos.x, z: pos.z },
          tab: this.tab,
          orderedMs: course.orderedMs,
        }
      : null;
    const all = readCourses(this.store);
    const others = all.filter(({ tab }) => tab !== this.tab);
    // Taken out by a new start or by a page that loaded: only a course under way is written again.
    if (!this.last && others.length === all.length) return;
    writeCourses(this.store, this.saved ? [...others, this.saved] : others);
  }

  /** Later than every order in the store, whatever the clock says. */
  private orderNow(utcMs: number): number {
    const known = this.store ? readCourses(this.store).map(({ orderedMs }) => orderedMs + 1) : [];
    return Math.max(utcMs, ...known);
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
