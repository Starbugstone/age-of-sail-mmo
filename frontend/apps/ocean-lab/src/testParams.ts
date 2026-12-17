/**
 * URL parameters and validators for the lab's test/dev surface (docs/island-fixture.md and docs/client.md, "Verification").
 * Client-only: the lab has no backend, so nothing here is ever trusted by a server. The future
 * game app must not reuse these parameters as gameplay input.
 *
 * URL values are forgiving (an invalid value is ignored, an out-of-range value is clamped, both
 * with a warning). The `window.__aosLab.control` API is strict: it throws on bad input, so a
 * broken test fails loudly instead of silently testing something else.
 */
import { clamp, type QualityPreset, type SailPlan, type Season, type SeaStateId } from '@aos/contracts';
import { isRegionalDay, type RegionalDay } from '@aos/trade-lab';

export const QUALITY_PRESETS: readonly QualityPreset[] = ['low', 'medium', 'high'];
export const SEA_STATES: readonly SeaStateId[] = ['calm', 'breeze', 'rough', 'storm'];
export const SAIL_PLANS: readonly SailPlan[] = ['furled', 'reefed', 'full'];

/** Numeric bounds shared by URL parsing and the control API. */
export const LIMITS = {
  zoom: [0, 1],
  orbitDeg: [-180, 180],
  hour: [0, 24],
  windFromDeg: [0, 360],
  windKn: [0, 50],
  /** Observed cloud area fraction and precipitation (mm), as the server sends them. */
  cloud: [0, 1],
  rainMm: [0, 100],
  /** Coarse sanity bound; positions are also clamped to the loaded world's bounds. */
  coordM: [-100_000, 100_000],
  headingDeg: [0, 360],
  speedKn: [0, 20],
  load: [0, 1],
  timeSec: [0, 1_000_000],
  /** Longest single `step()`; longer runs are a loop of steps in the test. */
  stepSec: [0, 600],
  gustFactor: [0.85, 1.2],
  rudder: [-1, 1],
  frames: [1, 600],
  /** Units in one lab trade (MAX_TRADE_UNITS in @aos/trade-lab). */
  tradeUnits: [1, 10_000],
} as const satisfies Record<string, readonly [number, number]>;

export type LimitName = keyof typeof LIMITS;

export const GUST_MODES = ['cosmetic', 'gameplay'] as const;
export type GustMode = (typeof GUST_MODES)[number];

export interface LabStartParams {
  events?: 'fixture' | RegionalDay;
  fishing?: 'daily' | 'fixture';
  wildlife?: 'off' | 'on' | 'fixture';
  season?: Season;
  gusts?: GustMode;
  hull?: string;
  trafficLoad?: number;
  quality?: QualityPreset;
  zoom?: number;
  orbitDeg?: number;
  hour?: number;
  sea?: SeaStateId;
  windFromDeg?: number;
  windKn?: number;
  shipX?: number;
  shipZ?: number;
  headingDeg?: number;
  sails?: SailPlan;
  load?: number;
  reducedMotion?: boolean;
  timeSec?: number;
  paused?: boolean;
  chart?: boolean;
  diagnostics?: boolean;
  hud?: boolean;
}

export interface ParsedLabParams {
  readonly params: LabStartParams;
  readonly warnings: readonly string[];
}

type KeysOfType<T> = {
  [K in keyof LabStartParams]-?: NonNullable<LabStartParams[K]> extends T ? K : never;
}[keyof LabStartParams];

/** URL name → parsed field. Documented in .claude/skills/ocean-lab-verify/SKILL.md. */
const NUMERIC: ReadonlyArray<readonly [string, KeysOfType<number>, LimitName]> = [
  ['zoom', 'zoom', 'zoom'],
  ['orbit', 'orbitDeg', 'orbitDeg'],
  ['hour', 'hour', 'hour'],
  ['windFrom', 'windFromDeg', 'windFromDeg'],
  ['windKn', 'windKn', 'windKn'],
  ['x', 'shipX', 'coordM'],
  ['z', 'shipZ', 'coordM'],
  ['heading', 'headingDeg', 'headingDeg'],
  ['load', 'load', 'load'],
  ['trafficLoad', 'trafficLoad', 'load'],
  ['t', 'timeSec', 'timeSec'],
];
const BOOLEAN: ReadonlyArray<readonly [string, KeysOfType<boolean>]> = [
  ['reducedMotion', 'reducedMotion'],
  ['paused', 'paused'],
  ['chart', 'chart'],
  ['diag', 'diagnostics'],
  ['hud', 'hud'],
];
const KNOWN = new Set([
  'events',
  'fishing',
  'wildlife',
  // Read by wildlife.ts, not here: `off` keeps the procedural meshes.
  'wildlifeModels',
  // Read by multiplayer/flag.ts: `mp=1` joins the shared sea (docs/movement-sync.md).
  'mp',
  'season',
  'gusts',
  'hull',
  'quality',
  'sea',
  'sails',
  ...NUMERIC.map((n) => n[0]),
  ...BOOLEAN.map((b) => b[0]),
]);

function oneOf<T extends string>(allowed: readonly T[], value: string): T | undefined {
  return (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
}

export function parseLabParams(search: URLSearchParams): ParsedLabParams {
  const params: LabStartParams = {};
  const warnings: string[] = [];

  for (const key of search.keys()) {
    if (!KNOWN.has(key)) warnings.push(`unknown parameter "${key}" ignored`);
  }

  const enumParam = <T extends string>(name: string, allowed: readonly T[]): T | undefined => {
    const raw = search.get(name);
    if (raw === null) return undefined;
    const value = oneOf(allowed, raw);
    if (value === undefined) warnings.push(`${name}="${raw}" ignored: expected ${allowed.join('|')}`);
    return value;
  };
  const events = search.get('events');
  if (events === 'fixture') params.events = events;
  else if (events !== null) {
    const match = /^(\d{1,10})-(\d{1,10})$/.exec(events);
    const day = match && { utcDay: Number(match[1]), seed: Number(match[2]) };
    if (isRegionalDay(day)) params.events = day;
    else warnings.push('events ignored: expected fixture or utcDay-seed');
  }
  const fishing = enumParam('fishing', ['daily', 'fixture'] as const);
  if (fishing) params.fishing = fishing;
  const wildlife = enumParam('wildlife', ['off', 'on', 'fixture'] as const);
  if (wildlife) params.wildlife = wildlife;
  const season = enumParam('season', ['spring', 'summer', 'autumn', 'winter'] as const);
  if (season) params.season = season;
  const gusts = enumParam('gusts', GUST_MODES);
  if (gusts) params.gusts = gusts;
  const hull = enumParam('hull', ['hero-merchant', 'lateen-coaster', 'three-mast-trader']);
  if (hull) params.hull = hull;
  const quality = enumParam('quality', QUALITY_PRESETS);
  if (quality) params.quality = quality;
  const sea = enumParam('sea', SEA_STATES);
  if (sea) params.sea = sea;
  const sails = enumParam('sails', SAIL_PLANS);
  if (sails) params.sails = sails;

  for (const [name, key, limit] of NUMERIC) {
    const raw = search.get(name);
    if (raw === null) continue;
    const value = raw.trim() === '' ? Number.NaN : Number(raw);
    if (!Number.isFinite(value)) {
      warnings.push(`${name}="${raw}" ignored: not a finite number`);
      continue;
    }
    const [min, max] = LIMITS[limit];
    const bounded = clamp(value, min, max);
    if (bounded !== value) warnings.push(`${name}=${value} clamped to ${bounded} (range ${min}..${max})`);
    params[key] = bounded;
  }

  for (const [name, key] of BOOLEAN) {
    const raw = search.get(name);
    if (raw === null) continue;
    if (raw === '1' || raw === 'true' || raw === '') params[key] = true;
    else if (raw === '0' || raw === 'false') params[key] = false;
    else warnings.push(`${name}="${raw}" ignored: expected 1|0|true|false`);
  }

  return { params, warnings };
}

/* ------------------------------------------------------------- strict validators (control API) */

export function requireNumber(name: string, value: unknown, limit: LimitName): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a finite number, got ${String(value)}`);
  }
  const [min, max] = LIMITS[limit];
  if (value < min || value > max) throw new RangeError(`${name}=${value} is outside ${min}..${max}`);
  return value;
}

export function requireOneOf<T extends string>(name: string, value: unknown, allowed: readonly T[]): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new TypeError(`${name} must be one of ${allowed.join('|')}, got ${String(value)}`);
  }
  return value as T;
}

export function requireBoolean(name: string, value: unknown): boolean {
  if (typeof value !== 'boolean') throw new TypeError(`${name} must be a boolean, got ${String(value)}`);
  return value;
}

export function requireObject(name: string, value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError(`${name} must be an object`);
  }
  return value as Record<string, unknown>;
}

export const degToRad = (deg: number): number => (deg * Math.PI) / 180;
export const radToDeg = (rad: number): number => (rad * 180) / Math.PI;
