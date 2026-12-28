import type { Vec2 } from '@aos/contracts';
import { ports } from '../geography';
import type { QuestMark } from '../quest/questMark';
import type { QuestPin } from '../quest/questPins';
import { pointsOfInterest } from '../pointsOfInterest';
import type { Encounter } from './storyData';
import { encounterById, storyRules } from './storyData';
import type { StoryState } from './storyRules';

/** What a story has put on the water: where, under which sign, and what the captain chose there. */
export interface Tale {
  readonly id: string;
  readonly at: Vec2;
  readonly title: string;
  readonly mark: QuestMark;
  readonly choice?: string;
}
/** Something to see stays until the ship has left it this far behind. */
const LEFT_M = 1800;
/** A place is marked from here on, long before its story can open. */
const PLACE_M = 9000;
type Water = (x: number, z: number, roomM: number) => boolean;
const off = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z);

const places = new Map(pointsOfInterest.map((p) => [p.id, p]));
const spots = new Map<string, Vec2>();
/** Off a named place, in open water beyond the spot where a ship anchors for it. */
export function offshore(id: string, water: Water): Vec2 | undefined {
  const known = spots.get(id);
  if (known) return known;
  const place = places.get(id);
  if (!place) return;
  const { pos, approach } = place;
  const out = Math.atan2(approach.x - pos.x, approach.z - pos.z);
  for (const turn of [0, 0.5, -0.5, 1, -1, 1.6, -1.6])
    for (const far of [190, 130]) {
      const at = { x: approach.x + Math.sin(out + turn) * far, z: approach.z + Math.cos(out + turn) * far };
      if (!water(at.x, at.z, 70) || off(at, pos) > storyRules.placeM - 200) continue;
      spots.set(id, at);
      return at;
    }
  return approach;
}

const quays = new Map(ports.map(({ town, x, z }) => [town.id, { x, z }]));
/** Where somebody waits now for what this captain began: a quay, or the water off a named place. */
export const promises = (state: StoryState, now: number, water: Water): readonly QuestPin[] =>
  state.threads.flatMap(({ id, port, place, from, until }) => {
    const page = now >= from && (until === null || now <= until) && encounterById.get(id);
    const at = port ? quays.get(port) : place ? offshore(place, water) : undefined;
    return page && at ? [{ key: id, mark: 'return', title: page.title, at, ...(port && { port }) }] : [];
  });

/**
 * The one story to see from here. The one just decided stays on the water with its choice, until the ship is away
 * or another begins: a wreck does not vanish when the page closes.
 */
export function taleAt(
  held: Tale | undefined,
  state: StoryState,
  now: number,
  pos: Vec2,
  water: Water,
): Tale | undefined {
  const tell = ({ id, title }: Encounter, at: Vec2, mark: QuestMark): Tale =>
    held?.id === id && !held.choice && off(held.at, at) < 1 ? held : { id, title, at, mark };
  const { open } = state;
  const drawn = open?.at === 'sea' && now <= open.until && off(open, pos) <= storyRules.sea.lostM;
  const offered = drawn && encounterById.get(open.id);
  if (offered) return tell(offered, { x: open.x, z: open.z }, 'offer');
  const kept = promises(state, now, water).find(({ port, at }) => !port && off(at, pos) <= PLACE_M);
  if (kept) return tell(encounterById.get(kept.key)!, kept.at, 'return');
  if (!held || off(held.at, pos) > LEFT_M) return;
  if (held.choice) return held;
  const choice = state.done.find(([id]) => id === held.id)?.[1];
  return choice ? { ...held, choice } : undefined;
}

/** Where to heave to: beside what waits there, on this side of it. */
export function alongside({ at }: Pick<Tale, 'at'>, pos: Vec2, roomM = 95): Vec2 {
  const away = off(at, pos);
  if (away <= roomM) return pos;
  return { x: at.x + ((pos.x - at.x) * roomM) / away, z: at.z + ((pos.z - at.z) * roomM) / away };
}
