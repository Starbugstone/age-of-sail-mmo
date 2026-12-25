import { ornaments } from '@shared/data/captain/stories/ornaments.json';
import { isGreatPort } from '../captainLog/logRules';
import { nearestPort } from '../geography';
import { pointsOfInterest } from '../pointsOfInterest';
import { regionOf } from '../regionalEvents';
import {
  arcs,
  coastSets,
  encounterById,
  encounters,
  finds,
  storyRules as rules,
  type Choice,
  type Encounter,
  type End,
  type Goods,
  type Regard,
} from './storyData';

/**
 * The stories' rules (docs/stories.md): what waits for a captain, what a choice does. Mirrors
 * backend/src/Story/StoryRules.php; both pin shared/data/captain/stories/parity.json. Pure: time,
 * place and the ship's own means come in as arguments.
 */
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export interface Offer {
  readonly id: string;
  readonly at: 'sea' | 'quay';
  readonly port: string;
  readonly x: number;
  readonly z: number;
  readonly until: number;
}
/** A promise or a next step: `port` null means any quay, and a `place` is met at sea. */
export interface Thread {
  readonly id: string;
  readonly port: string | null;
  readonly place: string | null;
  readonly from: number;
  readonly until: number | null;
  readonly missed: string | null;
}
/** Encounter, choice, index of its end, UTC ms and the nearest port. */
export type Done = readonly [string, string, number, number, string];
export interface StoryState {
  /** Offers made so far, so that each draws anew. */
  count: number;
  open: Offer | null;
  threads: readonly Thread[];
  done: readonly Done[];
  /** Named places and great ports the captain has stopped at, with the time. */
  finds: Readonly<Record<string, number>>;
  /** No new offer before these times. */
  seaAt: number;
  quayAt: number;
}
export const emptyStory = (): StoryState => ({
  count: 0,
  open: null,
  threads: [],
  done: [],
  finds: {},
  seaAt: 0,
  quayAt: 0,
});

/** Where the ship is. `docked` is the port she lies at; an outpost is not one. */
export interface Situation {
  readonly x: number;
  readonly z: number;
  readonly headingRad: number;
  readonly docked: string | null;
  readonly night: boolean;
  readonly now: number;
}
/** What the captain can lay out. */
export interface Means {
  readonly silverMinor: number;
  readonly hold: Goods;
  readonly officers: readonly string[];
}
export interface Outcome {
  readonly state: StoryState;
  readonly end: End;
  readonly silverMinor: number;
  readonly goods: Goods;
  readonly standing: number;
}
export class StoryRefusal extends Error {
  constructor(readonly code: 'story_gone' | 'story_needs' | 'story_short' | 'hold_full') {
    super(
      {
        story_gone: 'That moment has passed.',
        story_needs: 'Nobody aboard can do that.',
        story_short: 'You do not have what that takes.',
        hold_full: 'There is no room in the hold for what may come of that.',
      }[code],
    );
  }
}

/** FNV-1a over `seed:key`: one captain's fate for one question, however often it is asked. */
export function draw(seed: number, key: string) {
  let h = 0x811c9dc5;
  for (const c of seed + ':' + key) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0;
  // The low bits of a short key are poor, so fold the high ones in.
  return (h ^ (h >>> 15)) >>> 0;
}
const between = ([low, high]: readonly number[], roll: number) => low! + (roll % (high! - low! + 1));

const places = new Map(pointsOfInterest.map((p) => [p.id, p]));
export const met = (s: StoryState, id: string) => s.done.some((d) => d[0] === id);
const off = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

export function endOf([encounter, choice, end]: Done): { choice: Choice; end: End } | null {
  const chosen = encounterById.get(encounter)?.choices.find((c) => c.id === choice);
  return chosen?.ends[end] ? { choice: chosen, end: chosen.ends[end] } : null;
}
export function knows(s: StoryState) {
  return new Set(s.done.flatMap((d) => endOf(d)?.end.knows ?? []));
}
/** UTC ms and points of choices that weigh on the fleet's standing, oldest first. */
export type Moves = readonly (readonly [ms: number, points: number])[];
export const weight = (choice: Choice, end: End) => (choice.pays?.standing ?? 0) + (end.standing ?? 0);
export const standingAfter = (sum: number, points: number) =>
  Math.max(-rules.standingCap, Math.min(rules.standingCap, sum + points));
/**
 * The fleet's opinion moved by stories so far. Bounded, so that no number of tales buys trust: the choices of
 * all its captains, in the order they were made, share the one limit.
 */
export function standingOf({ done }: Pick<StoryState, 'done'>, others: Moves = []) {
  const own = done.map((d) => {
    const told = endOf(d);
    return [d[3], told ? weight(told.choice, told.end) : 0] as const;
  });
  // Choices of one millisecond go by their points, as on the server.
  return [...own, ...others]
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .reduce((sum, [, points]) => standingAfter(sum, points), 0);
}

/** How a port greets the captain since the last thing that was seen there. */
export function regard(s: StoryState, port: string): Regard | null {
  for (let i = s.done.length - 1; i >= 0; i--) {
    const told = s.done[i]![4] === port ? endOf(s.done[i]!)?.end.regard : undefined;
    if (told) return told;
  }
  return null;
}

/** The named places and great ports of a coast. */
export const coastSights = (() => {
  const sights: Record<string, string[]> = Object.fromEntries(Object.keys(coastSets).map((id) => [id, []]));
  for (const id of Object.keys(finds)) {
    const place = places.get(id);
    sights[regionOf(place ? nearestPort(place.pos).town.id : id)!]!.push(id);
  }
  return sights;
})();
export function ornamentsOf(s: StoryState) {
  const owned = new Set(ornaments.filter((o) => 'free' in o && o.free).map((o) => o.id));
  for (const d of s.done) {
    const given = endOf(d)?.end.ornament;
    if (given) owned.add(given);
  }
  for (const [coast, sights] of Object.entries(coastSights))
    if (sights.every((id) => id in s.finds)) owned.add(coastSets[coast]!.ornament);
  return owned;
}

function eligible(e: Encounter, s: StoryState, at: Situation, port: string, away: number) {
  if (!e.pool || met(s, e.id) || e.at !== (at.docked ? 'quay' : 'sea')) return false;
  const { coasts, notPorts, offM, night } = e.when ?? {};
  return (
    (!coasts || coasts.includes(regionOf(port) ?? '')) &&
    !notPorts?.includes(port) &&
    (!offM || (away >= offM[0] && away <= offM[1])) &&
    (!night || at.night)
  );
}

const BEARINGS = [0, 0.4, -0.4, 0.9, -0.9, 1.5, -1.5];
/** Lets go of an offer that is over and, when it is time, draws the next one. `water` says a point is clear sea. */
export function offer(
  s: StoryState,
  seed: number,
  at: Situation,
  water: (x: number, z: number) => boolean,
): StoryState {
  const nearest = nearestPort(at);
  const port = at.docked ?? nearest.town.id;
  const away = off(at, nearest);
  const { open } = s;
  const stays =
    open &&
    at.now <= open.until &&
    (open.at === 'quay' ? !at.docked || at.docked === open.port : !at.docked && off(at, open) <= rules.sea.lostM);
  const next = stays ? s : open ? { ...s, open: null } : s;
  if (next.open?.at === (at.docked ? 'quay' : 'sea')) return next;
  const pace = at.docked ? rules.quay : rules.sea;
  if (at.now < (at.docked ? s.quayAt : s.seaAt) || (!at.docked && away < rules.sea.clearM)) return next;
  const pool = encounters.filter((e) => eligible(e, s, at, port, away));
  if (!pool.length) return next;
  const key = 'offer:' + s.count;
  let mark = { x: Math.round(at.x), z: Math.round(at.z) };
  if (!at.docked) {
    const ahead = between(rules.sea.aheadM, draw(seed, key + ':ahead'));
    const found = BEARINGS.map((turn) => ({
      x: Math.round(at.x + Math.sin(at.headingRad + turn) * ahead),
      z: Math.round(at.z + Math.cos(at.headingRad + turn) * ahead),
    })).find((p) => water(p.x, p.z));
    if (!found) return next;
    mark = found;
  }
  const gap = at.now + between(pace.gapMinutes, draw(seed, key + ':gap')) * MINUTE;
  return {
    ...next,
    count: s.count + 1,
    ...(at.docked ? { quayAt: gap } : { seaAt: gap }),
    open: {
      id: pool[draw(seed, key) % pool.length]!.id,
      at: at.docked ? 'quay' : 'sea',
      port,
      ...mark,
      until: at.now + pace.stayMinutes * MINUTE,
    },
  };
}

/** What a captain could open here and now: promises and next steps first, then an arc's first page, then the draw. */
export function waiting(s: StoryState, at: Situation): string[] {
  const here: string[] = [];
  for (const t of s.threads) {
    if (at.now < t.from) continue;
    if (t.until !== null && at.now > t.until) {
      if (at.docked && t.missed) here.push(t.missed);
    } else if (t.place) {
      if (!at.docked && off(at, places.get(t.place)!.pos) <= rules.placeM) here.push(t.id);
    } else if (at.docked && (t.port === null || t.port === at.docked)) here.push(t.id);
  }
  for (const arc of arcs) if (at.docked === arc.port && !met(s, arc.start)) here.push(arc.start);
  const { open } = s;
  if (open && at.now <= open.until)
    if (open.at === 'quay' ? at.docked === open.port : !at.docked && off(at, open) <= rules.sea.reachM)
      here.push(open.id);
  return here.filter((id) => !met(s, id));
}

/** Whether the captain can take a choice at all, before what it costs. */
export function allowed(choice: Choice, s: StoryState, officers: readonly string[]) {
  const { officer, knows: known } = choice.needs ?? {};
  return (!officer || officers.includes(officer)) && (!known || knows(s).has(known));
}
export const affordable = ({ pays }: Choice, means: Pick<Means, 'silverMinor' | 'hold'>) =>
  means.silverMinor >= (pays?.silverMinor ?? 0) &&
  Object.entries(pays?.goods ?? {}).every(([id, units]) => (means.hold[id] ?? 0) >= units);
/** Hold needed at most, in units by good, whatever the end: asked before the draw, so that a full hold tells nothing. */
export function mostGoods(choice: Choice): Goods {
  const most: Record<string, number> = {};
  for (const end of choice.ends)
    for (const [id, units] of Object.entries(end.gives?.goods ?? {})) most[id] = Math.max(most[id] ?? 0, units);
  return most;
}

export function endIndex(seed: number, encounter: string, choice: Choice) {
  let roll = draw(seed, encounter + ':' + choice.id) % 100;
  return Math.max(
    0,
    choice.ends.findIndex((end) => (roll -= end.share ?? 100) < 0),
  );
}

export function choose(
  s: StoryState,
  seed: number,
  at: Situation,
  means: Means,
  encounter: string,
  choiceId: string,
): Outcome {
  const choice = encounterById.get(encounter)?.choices.find((c) => c.id === choiceId);
  if (!choice || !waiting(s, at).includes(encounter)) throw new StoryRefusal('story_gone');
  if (!allowed(choice, s, means.officers)) throw new StoryRefusal('story_needs');
  if (!affordable(choice, means)) throw new StoryRefusal('story_short');
  const index = endIndex(seed, encounter, choice);
  const end = choice.ends[index]!;
  const port = at.docked ?? (s.open?.id === encounter ? s.open.port : nearestPort(at).town.id);
  const goods: Record<string, number> = {};
  for (const [id, units] of Object.entries(choice.pays?.goods ?? {})) goods[id] = -units;
  for (const [id, units] of Object.entries(end.gives?.goods ?? {})) goods[id] = (goods[id] ?? 0) + units;
  const hours = (choice.pays?.hours ?? 0) * HOUR;
  const threads = s.threads.filter((t) => t.id !== encounter && t.missed !== encounter);
  if (end.then) {
    const { id, port: where, place = null, afterH = 0, withinD, missed = null } = end.then;
    threads.push({
      id,
      port: place || where === 'any' ? null : where === 'here' ? port : where!,
      place,
      from: at.now + afterH * HOUR,
      until: withinD === undefined ? null : at.now + withinD * DAY,
      missed,
    });
  }
  const state: StoryState = {
    ...s,
    open: s.open?.id === encounter ? null : s.open,
    threads,
    done: [...s.done, [encounter, choiceId, index, at.now, port]],
    seaAt: hours ? Math.max(s.seaAt, at.now) + hours : s.seaAt,
    quayAt: hours ? Math.max(s.quayAt, at.now) + hours : s.quayAt,
  };
  return {
    state,
    end,
    silverMinor: (end.gives?.silverMinor ?? 0) - (choice.pays?.silverMinor ?? 0),
    goods,
    standing: standingOf(state) - standingOf(s),
  };
}

/** The sight a stopped ship has to herself here and has not looked at yet. A great port is seen from its quay. */
export function sightHere(s: StoryState, at: Situation): string | null {
  if (at.docked && isGreatPort(at.docked) && !(at.docked in s.finds)) return at.docked;
  let best: string | null = null;
  let nearest: number = rules.findM;
  for (const { id, pos, approach } of pointsOfInterest) {
    if (id in s.finds) continue;
    const away = Math.min(off(at, pos), off(at, approach));
    if (away <= nearest) [best, nearest] = [id, away];
  }
  return best;
}
export function find(s: StoryState, at: Situation, id: string): StoryState {
  if (sightHere(s, at) !== id) throw new StoryRefusal('story_gone');
  return { ...s, finds: { ...s.finds, [id]: at.now } };
}
