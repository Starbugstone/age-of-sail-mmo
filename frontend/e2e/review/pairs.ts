// What a capture records beside its PNG, and the rule that decides whether two captures may be
// shown as BEFORE and AFTER of the same view. Plain data and pure functions.
import type { Preset, Shot } from './shots';

/**
 * Bumped when the runner changes what a capture means (how it settles, what it steps), so a
 * capture from an older runner is rendered again rather than reused.
 */
export const HARNESS = 1;

/** Cost counters of the captured frame. They may differ between BEFORE and AFTER: the report shows them. */
export interface Counters {
  readonly drawCalls?: number;
  readonly activeMeshes?: number;
  readonly activeIndices?: number;
  readonly meshes?: number;
  readonly materials?: number;
  readonly textures?: number;
  readonly geometries?: number;
}

export interface Capture {
  readonly harness: number;
  readonly id: string;
  readonly preset: Preset;
  readonly label: string;
  /** Short SHA the page was served from, with `-dirty` for uncommitted work. */
  readonly commit: string;
  /** The shot as shots.json had it when this was rendered. */
  readonly definition: Shot;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly url: string;
  /** Where the page says the ship, clock, weather and camera were. Must match across a pair. */
  readonly framing: unknown;
  readonly counters: Counters;
  readonly renderer: string;
  readonly capturedAtUtc: string;
  /** Wall time of this render. Never performance evidence: software WebGL on a shared machine. */
  readonly seconds: {
    readonly load: number;
    readonly settle: number;
    readonly screenshot: number;
    readonly total: number;
  };
}

/** Written in place of a capture when the checkout cannot render the shot. */
export interface Skipped {
  readonly harness: number;
  readonly id: string;
  readonly preset: Preset;
  readonly label: string;
  readonly commit: string;
  readonly skipped: 'no-capture-hook';
  readonly reason: string;
}

export type Sidecar = Capture | Skipped;
export const isSkipped = (sidecar: Sidecar): sidecar is Skipped => 'skipped' in sidecar;

/** Two readings of one quantity: equal to a micro-unit, or to 12 digits for large values such as UTC milliseconds. */
export function closeEnough(a: number, b: number): boolean {
  return Math.abs(a - b) <= Math.max(1e-6, 1e-12 * Math.max(Math.abs(a), Math.abs(b)));
}

/** Paths at which two JSON values differ. Numbers within `closeEnough` are equal when `tolerant`. */
export function differences(a: unknown, b: unknown, tolerant: boolean, path = ''): string[] {
  if (typeof a === 'number' && typeof b === 'number')
    return a === b || (tolerant && closeEnough(a, b)) ? [] : [`${path || 'value'}: ${a} → ${b}`];
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object')
    return a === b ? [] : [`${path || 'value'}: ${JSON.stringify(a)} → ${JSON.stringify(b)}`];
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].sort().flatMap((key) => {
    const next = path ? `${path}.${key}` : key;
    const left = (a as Record<string, unknown>)[key];
    const right = (b as Record<string, unknown>)[key];
    if (left === undefined || right === undefined)
      return left === right
        ? []
        : [`${next}: ${left === undefined ? 'missing' : 'present'} → ${right === undefined ? 'missing' : 'present'}`];
    return differences(left, right, tolerant, next);
  });
}

/**
 * Why two captures must not be paired, as sentences; empty when they show the same view.
 * The definition and preset must be identical. The framing the pages read back must agree to a
 * small float tolerance: the same shot on two commits can still put the ship or camera elsewhere,
 * and then the pixels compare two different views.
 */
export function refusal(before: Capture, after: Capture): string[] {
  const reasons: string[] = [];
  if (before.id !== after.id || before.preset !== after.preset)
    reasons.push(`not the same shot: ${before.id}/${before.preset} against ${after.id}/${after.preset}`);
  if (before.harness !== after.harness)
    reasons.push(`rendered by different runners: ${before.harness} against ${after.harness}`);
  const viewport = differences(before.viewport, after.viewport, false, 'viewport');
  const definition = differences(before.definition, after.definition, false, 'definition');
  const framing = differences(before.framing, after.framing, true, 'framing');
  if (viewport.length) reasons.push(...viewport);
  if (definition.length) reasons.push(`the shot definition differs (${definition.join('; ')})`);
  if (framing.length) reasons.push(`the page read back a different framing (${framing.join('; ')})`);
  return reasons;
}

/** True when an existing sidecar already is the capture a run would make (so it can be reused). */
export function sameRequest(
  existing: Sidecar,
  shot: Shot,
  preset: Preset,
  commit: string,
  viewport: Capture['viewport'],
) {
  if (
    existing.harness !== HARNESS ||
    existing.commit !== commit ||
    existing.preset !== preset ||
    existing.id !== shot.id
  )
    return false;
  if (commit.endsWith('-dirty')) return false; // Uncommitted work has no identity to match.
  if (isSkipped(existing)) return true;
  return (
    !differences(existing.definition, shot, false).length && !differences(existing.viewport, viewport, false).length
  );
}
