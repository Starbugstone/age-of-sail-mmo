import { describe, expect, it } from 'vitest';
import atlas from '@shared/data/world/mediterranean/atlas.json';
import { patrons } from '../atlas/calling/tales';
import { encounters } from '../atlas/story/storyData';
import type { Giver } from '../atlas/quest/questMark';
import { districtFor, districts } from './district';
import { giverDress, patronDress, storyDress } from './giverDress';
import { byUrgency, nearMeeting, placeMeetings } from './meetings';
import { berth, clearStreet, nearbyStop, validPortPosition } from './paths';
import { promenades } from './promenades';
import { Walk } from './walk';

const story = (id: string, mark: Giver['mark']): Giver => ({
  key: 'story:' + id,
  id,
  mark,
  from: 'story',
  who: id,
  title: id,
});
const work: Giver = {
  key: 'work:letters',
  from: 'work',
  mark: 'return',
  who: 'Commission agent',
  id: 'vidal',
  title: 'Letters',
};
const stories = [story('wreck-owner', 'return'), story('lamps-1', 'offer'), story('sealed-offer', 'offer')];

describe('people waiting on the quay', () => {
  it('keeps story order within a sign and puts all returns before new business', () => {
    expect(byUrgency(stories, work)).toEqual([stories[0], work, ...stories.slice(1)]);
    const board = { ...work, mark: 'offer' as const, id: 'board' };
    expect(byUrgency(stories, board)).toEqual([...stories, board]);
    expect(byUrgency(stories.slice(1), work)[0]).toBe(work);
  });

  it('has a costume for every quay story, including follow-ups at sea, and every patron', () => {
    const ids = encounters.filter((e) => e.at === 'quay').map((e) => e.id);
    expect(Object.keys(storyDress).sort()).toEqual(ids.sort());
    expect(Object.keys(patronDress).sort()).toEqual(patrons.map((p) => p.id).sort());
    expect(giverDress(story('glass-late', 'return')).height).toBeLessThan(0.9);
    expect(giverDress(story('widow-books', 'return')).skirt).toBeDefined();
    expect(giverDress(story('ransom-list', 'offer')).hat).toBe('bare');
  });

  it('fits four, with clear approaches from the gangway and clear doors, in every town', () => {
    const errors: string[] = [];
    for (const { id } of atlas.towns) {
      const plan = districtFor(id);
      const group = placeMeetings(plan, byUrgency(stories, work), []);
      if (group.length !== 4 || Math.abs(group[0]!.at.x) > 1.3) errors.push(id);
      for (const m of group) {
        for (const p of [m, m.at]) {
          if (!validPortPosition(p, plan) || nearbyStop(p, plan) || !clearStreet(berth, p, plan)) errors.push(id);
        }
        if (!clearStreet(m, m.at, plan) || nearMeeting(m, group) !== m || nearMeeting(m.at, group) !== m)
          errors.push(id);
      }
    }
    expect(errors).toEqual([]);
  });

  it('keeps passing townsfolk clear of the board and the people waiting beside it', () => {
    for (const id of Object.keys(districts.ports)) {
      const plan = districtFor(id);
      const group = placeMeetings(plan, byUrgency(stories, work), []);
      const obstacles = group.map(({ at }) => ({ ...at, r: 1 }));
      for (const [x, z, u, v] of promenades(plan))
        expect(clearStreet({ x, z }, { x: u, z: v }, { ...plan, obstacles }), id).toBe(true);
    }
  });

  it('keeps places when names arrive or another person leaves, and walks up facing the right one', () => {
    const plan = districtFor('gn-3164603');
    const before = placeMeetings(plan, byUrgency(stories, work), []);
    const next = placeMeetings(plan, byUrgency(stories.slice(1), { ...work, who: 'Vidal Montaner' }), before);
    expect(next.map((m) => m.at)).toEqual(before.slice(1).map((m) => m.at));
    expect(next[0]!.label).toBe('Vidal Montaner');
    const walk = new Walk(null, plan);
    for (const m of before) {
      walk.walkTo(m, m);
      expect(walk.step(5, 0)).toBe(m);
      expect(nearMeeting(walk.p, before)).toBe(m);
      expect(Math.sin(walk.heading)).toBeCloseTo(Math.sin(Math.atan2(m.at.x - m.x, m.at.z - m.z)));
      expect(walk.step(1, 0)).toBeUndefined();
    }
  });
});
