import { describe, expect, it } from 'vitest';
import { ports } from '../geography';
import { onePerPort, portMarks } from '../quest/questPins';
import { stagings } from './scenes/stagings';
import { encounters } from './storyData';
import { emptyStory, type StoryState } from './storyRules';
import { alongside, offshore, promises, sceneAt, taleAt } from './tale';

const [venice, genoa] = ['Venice', 'Genoa'].map((name) => ports.find((p) => p.town.name === name)!.town.id);
const now = Date.UTC(2027, 5, 12, 12);
const here = { x: 0, z: 0 };
const deep = () => true;
const wreck = { id: 'wreck-shallows', at: 'sea', port: 'venice', x: 800, z: 0, until: now + 1000 } as const;
const with_ = (over: Partial<StoryState>): StoryState => ({ ...emptyStory(), ...over });
const thread = (id: string, where: { port?: string; place?: string }) => ({
  id,
  port: null,
  place: null,
  from: now - 1,
  until: now + 1000,
  missed: null,
  ...where,
});

describe('the scenes at sea', () => {
  it('show something for every story that is told on the water', () => {
    expect(Object.keys(stagings).sort()).toEqual(
      encounters
        .filter((e) => e.at === 'sea')
        .map((e) => e.id)
        .sort(),
    );
  });
  it('answer only to choices that the story offers', () => {
    for (const { id, choices } of encounters.filter((e) => e.at === 'sea'))
      for (const part of stagings[id]!.parts)
        for (const choice of [...Object.keys(part.after ?? {}), ...(part.since ?? [])])
          expect(
            choices.map((c) => c.id),
            id,
          ).toContain(choice);
  });
});

describe('what lies on the water', () => {
  it('is the wreck where it was sighted, under the sign of something new', () => {
    const tale = taleAt(undefined, with_({ open: wreck }), now, here, deep)!;
    expect(tale).toMatchObject({ id: 'wreck-shallows', at: { x: 800, z: 0 }, mark: 'offer' });
    // The same object while nothing changes, so that nothing is built again.
    expect(taleAt(tale, with_({ open: { ...wreck } }), now, here, deep)).toBe(tale);
    expect(taleAt(undefined, with_({ open: wreck }), wreck.until + 1, here, deep)).toBeUndefined();
  });
  it('is a promise off its place, under the sign of somebody who waits', () => {
    const state = with_({ threads: [thread('lamps-vigil', { place: 'planier' })] });
    const at = offshore('planier', deep)!;
    expect(taleAt(undefined, state, now, at, deep)).toMatchObject({ id: 'lamps-vigil', at, mark: 'return' });
    expect(taleAt(undefined, state, now, { x: at.x + 20_000, z: at.z }, deep)).toBeUndefined();
  });
  it('is whichever is nearest, so that a chance meeting never hides a promise she has come to keep', () => {
    const at = offshore('planier', deep)!;
    const vigil = thread('lamps-vigil', { place: 'planier' });
    const chance = { ...wreck, x: at.x + 908, z: at.z };
    const state = with_({ open: chance, threads: [vigil] });
    expect(taleAt(undefined, state, now, at, deep)?.id).toBe('lamps-vigil');
    const there = taleAt(undefined, state, now, { x: at.x + 860, z: at.z }, deep);
    expect(there?.id).toBe('wreck-shallows');
  });
  it('is the promise within hail, also when the ship was led to somebody a little farther off', () => {
    const at = offshore('planier', deep)!;
    const pos = { x: at.x + 190, z: at.z };
    const swimmer = { ...wreck, id: 'swimmer', x: pos.x + 220, z: at.z };
    const state = with_({ open: swimmer, threads: [thread('lamps-vigil', { place: 'planier' })] });
    const held = taleAt(undefined, state, now, { x: swimmer.x, z: at.z }, deep);
    expect(held?.id).toBe('swimmer');
    expect(taleAt(held, state, now, pos, deep)?.id).toBe('lamps-vigil');
    // Out of hail of both, the nearer one has to be clearly nearer.
    expect(taleAt(held, state, now, { x: at.x + 201, z: at.z }, deep)?.id).toBe('swimmer');
  });
  it('is reached from beside it, on the side she comes from', () => {
    expect(alongside({ at: { x: 800, z: 0 } }, here)).toEqual({ x: 705, z: 0 });
    expect(alongside({ at: { x: 50, z: 0 } }, here)).toBe(here);
  });
});

describe('the scene that is drawn', () => {
  const tale = taleAt(undefined, with_({ open: wreck }), now, here, deep)!;
  const salvaged = ['wreck-shallows', 'salvage', 0, now, 'venice'] as const;
  const done = with_({ done: [salvaged] });
  const stripped = { ...tale, choice: 'salvage' };
  const beside = { x: 705, z: 0 };

  it('is the open story, once the ship is near enough to see it', () => {
    const { open } = with_({ open: wreck });
    expect(sceneAt(undefined, tale, with_({ open }), now, here)).toBe(tale);
    expect(sceneAt(undefined, tale, with_({ open }), now, { x: 5000, z: 0 })).toBeUndefined();
    // It does not come and go with a ship that lies on the edge.
    expect(sceneAt(tale, tale, with_({ open }), now, { x: 5000, z: 0 })).toBe(tale);
  });
  it('stays with its choice until the ship has left it behind', () => {
    const after = sceneAt(tale, undefined, done, now, beside);
    expect(after).toEqual(stripped);
    expect(sceneAt(after, undefined, done, now + 1e6, beside)).toBe(after);
    expect(sceneAt(after, undefined, done, now, { x: -1500, z: 0 })).toBeUndefined();
    // Lost or expired without a choice: it is gone.
    expect(sceneAt(tale, undefined, with_({}), now, beside)).toBeUndefined();
  });
  it('never keeps the next story off the water', () => {
    const at = (x: number, z = 0) => {
      const state = with_({ open: { ...wreck, id: 'drifting-boat', x, z }, done: [salvaged] });
      // The sign, the card and the charts lead there at once.
      const next = taleAt(stripped, state, now, beside, deep)!;
      expect(next).toMatchObject({ id: 'drifting-boat' });
      expect(next.choice).toBeUndefined();
      return (pos = beside, later = 0) => sceneAt(stripped, next, state, now + later, pos)?.id;
    };
    // Hove to beside the wreck, she sees her go down before the next one is drawn.
    const ahead = at(1555);
    expect(ahead()).toBe('wreck-shallows');
    expect(ahead(beside, 200_000)).toBe('drifting-boat');
    expect(ahead({ x: 1250, z: 0 })).toBe('drifting-boat');
    // On the same spot there is nothing to wait for.
    expect(at(800)()).toBe('drifting-boat');
  });
});

describe('the marks on the charts', () => {
  it('name the towns and places where a promise is ripe', () => {
    const quayStory = encounters.find((e) => e.at === 'quay')!.id;
    const state = with_({
      threads: [
        thread(quayStory, { port: venice }),
        thread('lamps-vigil', { place: 'planier' }),
        { ...thread(quayStory, { port: genoa }), from: now + 1 },
        { ...thread(quayStory, { port: genoa }), until: now - 1 },
        thread('from-another-release', { port: genoa }),
      ],
    });
    const pins = promises(state, now, deep);
    expect(pins.map((p) => [p.key, p.mark, p.port])).toEqual([
      [quayStory, 'return', venice],
      ['lamps-vigil', 'return', undefined],
    ]);
    expect([...portMarks([{ ...pins[0]!, mark: 'offer' }, ...pins])]).toEqual([[venice, 'return']]);
  });
  it('stand once over each town, with everybody who waits there in its words', () => {
    const pin = (key: string, mark: 'offer' | 'return', port?: string) =>
      ({ key, mark, title: key, at: here, port }) as const;
    expect(onePerPort([pin('a', 'offer', venice), pin('b', 'return', venice), pin('c', 'return')])).toMatchObject([
      { key: 'a', mark: 'return', title: 'a · b', port: venice },
      { key: 'c', title: 'c' },
    ]);
  });
});
