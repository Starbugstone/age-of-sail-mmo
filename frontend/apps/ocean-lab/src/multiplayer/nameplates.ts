/**
 * Nameplates over other players' ships (docs/movement-sync.md#nameplates): which ships get a
 * label this frame, at what opacity and with what text. Pure data and rules; remoteFleet.ts
 * projects the ships and draws the result. MMO-style: screen-space at a constant pixel size,
 * live ships before ships whose captains are away, nearest first, capped, and decluttered so a
 * label placed earlier always wins an overlap.
 */
import type { ActorKind } from '@aos/net-sync';
import { captainLabel } from './rosterView';

/** The local "Names over ships" preference. */
export const NAMEPLATE_FILTERS = ['all', 'captains', 'off'] as const;
export type NameplateFilter = (typeof NAMEPLATE_FILTERS)[number];

export const NAMEPLATE_FILTER_LABELS: Readonly<Record<NameplateFilter, string>> = {
  all: 'All',
  captains: 'Captains only',
  off: 'Off',
};

/** The tag text drawn beside a guest's label. Text, so the tag never depends on colour alone. */
export const GUEST_TAG = 'GUEST';
/** Shown after the name while a disconnected captain's ship keeps sailing (offline voyages). */
export const AWAY_MARK = 'away';

export interface NameplateRules {
  /** Full opacity up to this range, metres. */
  readonly fadeStartM: number;
  /** Gone from this range on, metres. Must not exceed the range ships are drawn at. */
  readonly fadeEndM: number;
  /** Most labels drawn at once. */
  readonly maxLabels: number;
  /** Extra space kept clear around each label when decluttering, pixels. */
  readonly marginPx: number;
}

/** Tuning defaults, not measured values. The fade ends at the existing 3 km label range. */
export const DEFAULT_NAMEPLATE_RULES: NameplateRules = {
  fadeStartM: 2000,
  fadeEndM: 3000,
  maxLabels: 12,
  marginPx: 2,
};

/** One remote ship as the renderer sees it this frame. */
export interface NameplateCandidate {
  readonly actorId: number;
  readonly kind: ActorKind | 'npc';
  readonly name: string;
  /** Horizontal distance from the camera focus (the own ship), metres. */
  readonly rangeM: number;
  /**
   * Where the label's anchor (bottom centre, above the masthead) lands in CSS pixels, or null
   * when it is behind the camera or outside the viewport.
   */
  readonly screen: { readonly x: number; readonly y: number } | null;
  /** The label's drawn size in CSS pixels (measured by the renderer). */
  readonly widthPx: number;
  readonly heightPx: number;
  /** 1 while listed, falling to 0 as the ship leaves the roster or fades in. */
  readonly shipOpacity: number;
  /** False while the ship's model is not drawn (loading, or beyond the drawing range). */
  readonly shipVisible: boolean;
  /** The captain is offline (offline voyages): the label yields to every live ship's. */
  readonly away?: boolean;
}

export interface Nameplate {
  readonly actorId: number;
  readonly text: string;
  readonly guest: boolean;
  readonly x: number;
  readonly y: number;
  readonly opacity: number;
}

/** The label text: the captain's name, or the guest's label. The guest tag is drawn separately. */
export function nameplateText(name: string): string {
  return captainLabel(name);
}

/** What a screen reader and the test hook read: the tag is part of the meaning. */
export function nameplateSpoken(kind: ActorKind | 'npc', name: string, away = false): string {
  const text = kind === 'guest' ? `${nameplateText(name)} (guest)` : nameplateText(name);
  return away ? `${text} (${AWAY_MARK})` : text;
}

/**
 * Opacity from range alone: 1 up to fadeStartM, falling linearly to 0 at fadeEndM. Under
 * reduced motion there is no gradual fade (a label would visibly dim as ships move): it is
 * fully shown up to the middle of the fade band and hidden beyond.
 */
export function rangeOpacity(rangeM: number, rules: NameplateRules, reducedMotion: boolean): number {
  if (!Number.isFinite(rangeM) || rangeM < 0) return 0;
  if (reducedMotion) return rangeM < (rules.fadeStartM + rules.fadeEndM) / 2 ? 1 : 0;
  if (rangeM <= rules.fadeStartM) return 1;
  if (rangeM >= rules.fadeEndM) return 0;
  return (rules.fadeEndM - rangeM) / (rules.fadeEndM - rules.fadeStartM);
}

export function passesFilter(kind: ActorKind | 'npc', filter: NameplateFilter): boolean {
  return filter === 'all' || (filter === 'captains' && kind === 'captain');
}

interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** The label's box: anchored at its bottom centre. */
function boxOf(c: NameplateCandidate, x: number, marginPx: number): Box {
  const { y } = c.screen!;
  return {
    left: x - c.widthPx / 2 - marginPx,
    right: x + c.widthPx / 2 + marginPx,
    top: y - c.heightPx - marginPx,
    bottom: y + marginPx,
  };
}

const overlaps = (a: Box, b: Box): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * The labels to draw this frame. Ships filtered out by the preference, not drawn, off screen,
 * fully faded or past the fade range get none. The rest go live ships first, then away ones
 * (a ship left at a busy quay never hides a player who is there), each nearest first (actor id
 * breaks ties, so the choice is stable); a label overlapping an earlier one is dropped, and at most
 * `maxLabels` are kept. The own ship never has a label: pass its actor id as `selfActorId`.
 */
export function layoutNameplates(
  candidates: readonly NameplateCandidate[],
  filter: NameplateFilter,
  options: {
    readonly rules?: NameplateRules;
    readonly reducedMotion?: boolean;
    readonly selfActorId?: number | null;
    readonly viewportWidth?: number;
    /** Keep masthead labels out of the compass and combat warning strip. */
    readonly reservedTopPx?: number;
  } = {},
): Nameplate[] {
  const rules = options.rules ?? DEFAULT_NAMEPLATE_RULES;
  if (filter === 'off' || rules.maxLabels <= 0) return [];
  const eligible = candidates
    .filter(
      (c) =>
        c.actorId !== options.selfActorId &&
        passesFilter(c.kind, filter) &&
        c.shipVisible &&
        c.shipOpacity > 0 &&
        c.screen !== null &&
        rangeOpacity(c.rangeM, rules, options.reducedMotion ?? false) > 0,
    )
    .sort((a, b) => Number(a.away ?? false) - Number(b.away ?? false) || a.rangeM - b.rangeM || a.actorId - b.actorId);
  const placed: Box[] = [];
  const out: Nameplate[] = [];
  for (const c of eligible) {
    if (out.length >= rules.maxLabels) break;
    // Keep the full label on narrow screens. Resolve collisions at the
    // resulting position so two names never pile up at the same edge.
    const pad = c.widthPx / 2 + 4;
    let x = c.screen!.x;
    if (options.viewportWidth !== undefined) {
      if (options.viewportWidth < 2 * pad) continue;
      x = Math.max(pad, Math.min(options.viewportWidth - pad, x));
    }
    const box = boxOf(c, x, rules.marginPx);
    if (box.top < (options.reservedTopPx ?? 0)) continue;
    if (placed.some((p) => overlaps(p, box))) continue;
    placed.push(box);
    const opacity = rangeOpacity(c.rangeM, rules, options.reducedMotion ?? false) * Math.min(1, c.shipOpacity);
    out.push({
      actorId: c.actorId,
      text: nameplateText(c.name),
      guest: c.kind === 'guest',
      x,
      y: c.screen!.y,
      opacity,
    });
  }
  return out;
}

/** Reads the stored preference; anything unknown (or no storage) is the default, All. */
export function parseNameplateFilter(value: string | null | undefined): NameplateFilter {
  return NAMEPLATE_FILTERS.find((f) => f === value) ?? 'all';
}

export const NAMEPLATE_STORAGE_KEY = 'aos.nameplates';

/** The preference from browser storage, which may be missing or throw (private windows). */
export function loadNameplateFilter(storage: Pick<Storage, 'getItem'> | null): NameplateFilter {
  try {
    return parseNameplateFilter(storage?.getItem(NAMEPLATE_STORAGE_KEY));
  } catch {
    return 'all';
  }
}

export function saveNameplateFilter(storage: Pick<Storage, 'setItem'> | null, filter: NameplateFilter): void {
  try {
    storage?.setItem(NAMEPLATE_STORAGE_KEY, filter);
  } catch {
    /* A display preference: losing it only resets to All. */
  }
}
