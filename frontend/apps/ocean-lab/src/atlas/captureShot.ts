import { knotsToMs, type SailPlan, type SeaStateId, type Vec2 } from '@aos/contracts';

/**
 * A fixed framing of the solo Mediterranean game for before/after review captures
 * (docs/client.md#visual-review). Read from the URL on a dev server only:
 *
 *   ?shot=1&pos=x,z&heading=deg&utc=ISO&t=sec&paused=1&zoom=&orbit=&sea=&windFrom=&windKn=&speedKn=&sails=&hud=0&dress=&mark=x,z
 *
 * It mirrors the island fixture's test parameters. It only changes what this page draws: the ship
 * starts where the shot says on a private clock, with a page-only save. It never runs on the
 * shared sea and is compiled out of production builds.
 */
export interface CaptureShot {
  readonly pos: Vec2;
  readonly headingRad: number;
  /** UTC shown at simulation time `timeSec`. The clock then follows simulation time. */
  readonly utcMs: number;
  /** Simulation clock at the start: wave phase and sail cloth read it. */
  readonly timeSec: number;
  /** Hold the simulation between `capture.step()` calls. */
  readonly paused: boolean;
  /** 0 close chase … 1 far tactical; null keeps the game's own start. */
  readonly zoom: number | null;
  readonly orbitRad: number | null;
  readonly sea: SeaStateId | null;
  readonly windFromRad: number | null;
  readonly windSpeedMs: number | null;
  readonly speedMs: number;
  readonly sails: SailPlan;
  readonly hud: boolean;
  /** What she wears (docs/stories.md#on-the-ship). */
  readonly dress?: string;
  /** A course to this point, set as the shot opens. */
  readonly mark: Vec2 | null;
}

const SEAS: readonly SeaStateId[] = ['calm', 'breeze', 'rough', 'storm'];
const SAILS: readonly SailPlan[] = ['furled', 'reefed', 'full'];
/** One day: enough for any wave phase, and still exact in the water shader's clock. */
const MAX_TIME_SEC = 86_400;
const degToRad = (deg: number) => (deg * Math.PI) / 180;

function toSearch(search: string | URLSearchParams) {
  return typeof search === 'string' ? new URLSearchParams(search) : search;
}

/**
 * True when this page was asked for a capture shot and may take one: `shot=1`, solo, no `mp`.
 * Call sites add `import.meta.env.DEV &&` themselves so the bundler drops the hook from builds.
 */
export function wantsCaptureShot(search: string | URLSearchParams, online: boolean): boolean {
  const params = toSearch(search);
  return import.meta.env.DEV && !online && !params.has('mp') && params.get('shot') === '1';
}

/**
 * The shot the URL asks for, or null when the page is not a capture (production build, shared
 * sea, no `shot=1`). A capture with a missing or invalid value throws: a shot that silently fell
 * back to another framing would be compared as if it were the one asked for.
 */
export function captureShot(search: string | URLSearchParams, online: boolean): CaptureShot | null {
  const params = toSearch(search);
  if (!wantsCaptureShot(params, online)) return null;
  const problems: string[] = [];
  const number = (name: string, min: number, max: number): number | null => {
    const raw = params.get(name);
    if (raw === null || raw === '') return null;
    const value = Number(raw);
    if (!Number.isFinite(value) || value < min || value > max) {
      problems.push(`${name}=${raw} (expected ${min} to ${max})`);
      return null;
    }
    return value;
  };
  const choice = <T extends string>(name: string, allowed: readonly T[]): T | null => {
    const raw = params.get(name);
    if (raw === null || raw === '') return null;
    if ((allowed as readonly string[]).includes(raw)) return raw as T;
    problems.push(`${name}=${raw} (expected ${allowed.join(', ')})`);
    return null;
  };
  const flag = (name: string, fallback: boolean): boolean => {
    const raw = params.get(name);
    if (raw === null) return fallback;
    if (raw === '' || raw === '1' || raw === 'true') return true;
    if (raw === '0' || raw === 'false') return false;
    problems.push(`${name}=${raw} (expected 1 or 0)`);
    return fallback;
  };

  const place = (name: string): Vec2 | null => {
    const [x, z, ...rest] = (params.get(name) ?? '').split(',').map((part) => (part.trim() ? Number(part) : NaN));
    if (Number.isFinite(x) && Number.isFinite(z) && rest.length === 0) return { x: x!, z: z! };
    problems.push(`${name}=${params.get(name) ?? ''} (expected x,z in metres)`);
    return null;
  };

  const pos = place('pos');
  const mark = params.has('mark') ? place('mark') : null;
  if (!params.has('heading')) problems.push('heading is required');
  const headingDeg = number('heading', 0, 360) ?? 0;
  const utcRaw = params.get('utc') ?? '';
  // A full UTC instant only: a date without a zone would follow the machine's time zone.
  const utcMs = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z$/.test(utcRaw) ? Date.parse(utcRaw) : NaN;
  if (!Number.isFinite(utcMs)) problems.push(`utc=${utcRaw} (expected an ISO instant such as 2026-06-21T14:00:00Z)`);
  const timeSec = number('t', 0, MAX_TIME_SEC) ?? 100;
  const zoom = number('zoom', 0, 1);
  const orbitDeg = number('orbit', -180, 180);
  const windFromDeg = number('windFrom', 0, 360);
  const windKn = number('windKn', 0, 50);
  const speedKn = number('speedKn', 0, 20) ?? 0;
  const sea = choice('sea', SEAS);
  const sails = choice('sails', SAILS) ?? 'furled';
  const paused = flag('paused', true);
  const hud = flag('hud', true);
  const dress = params.get('dress') ?? '';
  if (dress && !/^\d{1,3}(\.\d{1,3}){5}$/.test(dress)) problems.push(`dress=${dress} (expected six codes)`);
  if (problems.length) throw new RangeError(`Capture shot refused: ${problems.join('; ')}`);
  return {
    pos: pos!,
    headingRad: degToRad(headingDeg),
    utcMs,
    timeSec,
    paused,
    zoom,
    orbitRad: orbitDeg === null ? null : degToRad(orbitDeg),
    sea,
    windFromRad: windFromDeg === null ? null : degToRad(windFromDeg),
    windSpeedMs: windKn === null ? null : knotsToMs(windKn),
    speedMs: knotsToMs(speedKn),
    sails,
    hud,
    dress,
    mark,
  };
}
