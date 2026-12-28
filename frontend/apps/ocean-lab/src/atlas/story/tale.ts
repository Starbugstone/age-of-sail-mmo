import type { Vec2 } from '@aos/contracts';
import { ports } from '../geography';
import type { QuestMark } from '../quest/questMark';
import type { QuestPin } from '../quest/questPins';
import { pointsOfInterest } from '../pointsOfInterest';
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

/** How much nearer another scene has to be before it takes the place of the one on the water. */
const NEARER = 0.8;

/**
 * The one open story to lead to from here: the nearest. At the same distance a promise goes before something new.
 * One within hail goes before the one she was led to, because its page can be opened now.
 */
export function taleAt(
  held: Tale | undefined,
  state: StoryState,
  now: number,
  pos: Vec2,
  water: Water,
): Tale | undefined {
  const tales: Tale[] = [];
  const tell = (id: string, title: string, at: Vec2, mark: QuestMark, reachM: number) => {
    if (off(at, pos) > reachM) return;
    tales.push(held?.id === id && off(held.at, at) < 1 ? held : { id, title, at, mark });
  };
  for (const { key, title, at, port } of promises(state, now, water))
    if (!port) tell(key, title, at, 'return', PLACE_M);
  const { open } = state;
  const drawn = open?.at === 'sea' && now <= open.until && encounterById.get(open.id);
  if (drawn) tell(open.id, drawn.title, { x: open.x, z: open.z }, 'offer', storyRules.sea.lostM);
  const away = (tale: Tale) => off(tale.at, pos) * (tale === held ? NEARER : 1);
  const hailed = tales.filter(({ at }) => off(at, pos) <= storyRules.sea.hailM);
  return (hailed.length ? hailed : tales).reduce<Tale | undefined>(
    (best, tale) => (best && away(best) <= away(tale) ? best : tale),
    undefined,
  );
}

/** No scene is built farther off than this, and one that stands is kept a little longer. */
const SCENE_M = 4000;
/** She has sunk long before this. A ship that sails off is some 600 m away by then, and goes with her scene. */
const END_MS = 180_000;

/**
 * The one scene to draw: the open story, or the one just decided. A wreck does not vanish when the page closes, so
 * she stays with her choice until the ship is away. When another story waits, she stays only for her end, and only
 * while the ship is nearer to her and not yet beside the other. The sign, the card and the charts always follow
 * the open story.
 */
export function sceneAt(
  last: Tale | undefined,
  tale: Tale | undefined,
  state: StoryState,
  now: number,
  pos: Vec2,
): Tale | undefined {
  const next = tale && off(tale.at, pos) <= SCENE_M * (tale === last ? 1.1 : 1) ? tale : undefined;
  const done = last && last.id !== tale?.id && state.done.find(([id]) => id === last.id);
  if (!done || off(last.at, pos) > LEFT_M) return next;
  const wait = next ? off(next.at, pos) : Infinity;
  if (wait <= storyRules.sea.hailM || (next && (now - done[3] > END_MS || wait < off(last.at, pos)))) return next;
  return last.choice ? last : { ...last, choice: done[1] };
}

/** Where to heave to: beside what waits there, on this side of it. */
export function alongside({ at }: Pick<Tale, 'at'>, pos: Vec2, roomM = 95): Vec2 {
  const away = off(at, pos);
  if (away <= roomM) return pos;
  return { x: at.x + ((pos.x - at.x) * roomM) / away, z: at.z + ((pos.z - at.z) * roomM) / away };
}
