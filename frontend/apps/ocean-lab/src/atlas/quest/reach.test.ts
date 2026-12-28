import { describe, expect, it } from 'vitest';
import { goals } from '@shared/data/captain/log.json';
import works from '@shared/data/captain/callings/works.json';
import { works as tales } from '@shared/data/captain/callings/tales.json';
import crises from '@shared/data/economy/crises.json';
import hunt from '@shared/data/pve/kraken-online.json';
import { encounters } from '../story/storyData';
import {
  farthest,
  reachName,
  reachOfCrisis,
  reachOfGoal,
  reachOfHunt,
  reachOfTask,
  reachShort,
  type Reach,
} from './reach';
import { eachWords, huntWords, reachOfStory, selfWords, storyCosts, storyEffects, townWords } from './reachWords';

/** docs/quest-presence.md#how-far-it-reaches. A mission without a level, or with one its effects do not support, fails here. */
const levels = Object.keys(reachName);
/** What an end of the JSON holds beside the choice itself. */
const unrated = (kinds: object, effects: readonly object[]) =>
  [...new Set(effects.flatMap((e) => Object.keys(e)))].filter((key) => !(key in kinds));
/** Words that say more than one captain is affected. */
const wide =
  /for (every|all) captains?|every captain (pays|gets|sees)|prices (rise|fall|go up|go down|change)|for everyone/i;

describe('how far a mission reaches', () => {
  it('is worked out from every effect that a story can have', () => {
    const ends = encounters.flatMap((e) => e.choices.flatMap((c) => c.ends));
    const costs = encounters.flatMap((e) => e.choices.flatMap((c) => (c.pays ? [c.pays] : [])));
    expect(unrated(storyEffects, ends), 'an effect that reachWords.ts does not rate').toEqual([]);
    expect(unrated(storyCosts, costs)).toEqual([]);
    for (const e of encounters) expect(levels, e.id).toContain(reachOfStory(e));
  });
  it('is worked out from every effect that a commission can have', () => {
    const rated = ['to', 'pay', 'calling', 'friend', 'crosses'];
    for (const w of works.works) {
      expect(
        w.ends.flatMap((e) => Object.keys(e)).filter((k) => !rated.includes(k)),
        w.id,
      ).toEqual([]);
      expect(reachOfTask({ work: w.id }), w.id).toBe('self');
    }
  });
  it('takes the farthest effect of any end', () => {
    const kinds: Record<string, Reach> = { silver: 'self', seats: 'crews', prices: 'town' };
    expect(farthest(kinds, [{ silver: 1 }])).toBe('self');
    expect(farthest(kinds, [{ silver: 1 }, { prices: 5, silver: 2 }])).toBe('town');
    expect(farthest(kinds, [{ seats: 8 }, { silver: 1 }])).toBe('crews');
  });
  it('is a town for a crisis, which moves its prices, and says so for the voyage it is', () => {
    for (const { id } of crises.kinds) expect(reachOfCrisis(id)).toBe('town');
    expect(reachOfCrisis('unknown')).toBe('self');
    expect(townWords('Toulon', false)).toContain('for every captain');
    expect(townWords('Toulon', true)).toContain('your solo world only');
  });
  it('is shared by the crews who meet the Kraken, and personal for a Kraken of one’s own', () => {
    expect(reachOfHunt(hunt, true)).toBe('crews');
    expect(reachOfHunt(hunt, false)).toBe('self');
    expect(huntWords('crews')).toContain(`Up to ${hunt.maxParticipants} crews`);
    expect(huntWords('crews')).toContain(`${hunt.restMs / 60_000} minutes after he is beaten, others may try`);
    expect(huntWords('crews'), 'he is not beaten for everybody').not.toMatch(/every captain|for all\b/i);
    expect(huntWords('self')).toContain('alone');
    for (const goal of goals) {
      const kraken = goal.measure === 'kraken';
      expect(reachOfGoal(goal as never, true), goal.id).toBe(kraken ? reachOfHunt(hunt, true) : 'self');
      expect(reachOfGoal(goal as never, false), goal.id).toBe('self');
    }
  });
  it('is said in words of its own at both lengths', () => {
    for (const names of [reachName, reachShort]) expect(new Set(Object.values(names)).size).toBe(levels.length);
    // The other captains of the same player share the fleet's standing.
    for (const words of [selfWords, eachWords]) expect(words).toMatch(/No town and no other player is affected/);
  });
  it('is never claimed wider by the words of a personal mission', () => {
    for (const e of encounters) {
      if (reachOfStory(e) !== 'self') continue;
      const words = [e.ask, e.matters, ...e.text, ...e.choices.flatMap((c) => [c.label, c.stake])];
      for (const text of words) expect(text, e.id).not.toMatch(wide);
    }
    for (const [id, t] of Object.entries(tales))
      for (const text of [t.ask, t.brief, t.before, t.matters, t.turn, ...t.ends.flatMap((e) => [e.stake, e.done])])
        expect(text, id).not.toMatch(wide);
  });
});
