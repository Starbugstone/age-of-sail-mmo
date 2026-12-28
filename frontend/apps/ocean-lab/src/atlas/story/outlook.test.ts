import { describe, expect, it } from 'vitest';
import {
  alike,
  brought,
  decided,
  deeds,
  follows,
  gift,
  lateness,
  outlook,
  promised,
  storyMoment,
  undecided,
} from './outlook';
import { coastSets, encounterById, encounters, storyRules } from './storyData';
import { coastSights, emptyStory, type Done, type StoryState } from './storyRules';
import { goodsById } from '../markets';
import { shortOf } from './words';

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 23, 9);
const sfax = 'gn-2467454';
const goodName = (id: string) => goodsById.get(id)!.name.toLowerCase();
const pick = (id: string, choice: string) => encounterById.get(id)!.choices.find((c) => c.id === choice)!;
const at = (more: Partial<StoryState>): StoryState => ({ ...emptyStory(), ...more });
const did = (id: string, choice: string, end = 0): Done => [id, choice, end, NOW, sfax];

describe('what a page says before a choice', () => {
  it('gives the price and the losses, and not what it brings', () => {
    expect(outlook(pick('fever-quay', 'land'), emptyStory())).toEqual({
      pays: ['40 grain'],
      risks: [],
      likes: 'It will please Merchants and annoy Pirates.',
      later: [],
      unsure: false,
      quietH: 0,
    });
    expect(outlook(pick('swimmer', 'hide'), emptyStory())).toMatchObject({
      pays: [],
      likes: 'It will please Pirates and annoy Merchants.',
    });
    expect(outlook(pick('wreck-owner', 'keep'), emptyStory()).pays).toEqual(['A cold greeting here (words only)']);
  });
  it('says that a result is uncertain, and what it takes when it goes badly', () => {
    const wreck = outlook(pick('wreck-shallows', 'salvage'), emptyStory());
    expect(wreck).toMatchObject({ pays: [], risks: [], unsure: true, quietH: 2 });
    const list = outlook(pick('house-again', 'false'), emptyStory());
    expect(list).toMatchObject({ pays: [], likes: 'It may please Pirates and annoy Merchants.', unsure: true });
    expect(outlook(pick('drifting-boat', 'aboard'), emptyStory()).unsure).toBe(false);
    // Two ways to tell the same end are no risk.
    expect(outlook(pick('chess-by-sea', 'play'), emptyStory()).unsure).toBe(true);
  });
  it('names the place, the distance, the time and the price of being late of a promise', () => {
    const { later } = outlook(pick('fever-flag', 'promise'), emptyStory(), [], { x: 0, z: 0 });
    expect(later).toHaveLength(1);
    expect(later[0]).toMatch(/^Bring 40 grain to Sfax\. Within 6 real days\. It is .+ from here\. If you are late, /);
    expect(outlook(pick('strange-net', 'buy'), emptyStory()).later).toEqual(['The story goes on in Naples.']);
  });
  it('counts the choices of the other captains towards the limit, before a choice and in the log', () => {
    const low = [[NOW - HOUR, -15]] as const;
    expect(outlook(pick('swimmer', 'hide'), emptyStory(), low).likes, 'it moves no farther').toBe('');
    const state = at({ done: [did('fever-quay', 'land')] });
    const others = [[NOW - HOUR, 14]] as const;
    expect(deeds(state, others)[0]!.came).toContain('Fleet standing +1, ');
    expect(deeds(state, [[NOW + HOUR, 14]])[0]!.came).toContain('Fleet standing +6, ');
    const same = [...others, [state.done[0]![3], -6]] as const;
    expect(deeds(state, same)[0]!.came, 'the same millisecond: fewer points first').toContain('Fleet standing +6, ');
    // What came on top of the limit is not kept for later.
    const above = [...others, [NOW - 1, 14]] as const;
    expect(outlook(pick('swimmer', 'hide'), emptyStory(), above).likes).toContain('Pirates');
  });
  it('hides no cost: every price, cold greeting, move of standing and deadline is said beforehand', () => {
    for (const e of encounters)
      for (const c of e.choices) {
        const { pays, risks, later, likes, unsure } = outlook(c, emptyStory());
        const all = [...pays, ...risks, ...later].join(' ');
        const where = e.id + ':' + c.id;
        if (c.pays?.silverMinor) expect(all, where).toContain(' silver');
        for (const good of Object.keys(c.pays?.goods ?? {})) expect(all, where).toContain(' ' + goodName(good));
        for (const end of c.ends) {
          if (end.regard?.tone === 'cold') expect(all, where).toContain('A cold greeting');
          // Either way: a fleet on the Pirates' side loses what the Merchants like.
          const moved = (end.standing ?? 0) + (c.pays?.standing ?? 0);
          if (moved) expect(likes, where).toMatch(moved > 0 ? /please Merchants/ : /please Pirates/);
          if (end.then?.missed) expect(all, where).toContain(lateness(end.then));
        }
        if (risks.length) expect(unsure, where).toBe(true);
        expect(all + likes, where).not.toMatch(/null|undefined|NaN|\+\d|[Ss]tanding [−\d]/);
      }
  });
  it('says when every choice comes to the same', () => {
    const page = (id: string) => encounterById.get(id)!.choices;
    expect(alike(page('tunny-island'), emptyStory())).toBe(true);
    expect(alike(page('fever-quay'), emptyStory())).toBe(false);
  });
  it('says exactly what is missing', () => {
    const give = pick('polite-corsair', 'give');
    expect(shortOf(give, { silverMinor: 0, hold: { 'olive-oil': 1 } })).toBe(
      'You are short of 2 olive oil and 2 wine.',
    );
    expect(shortOf(give, { silverMinor: 0, hold: { 'olive-oil': 3, wine: 2 } })).toBe('');
  });
});

describe('deciding nothing', () => {
  it('says how long an offer stays and that it costs nothing', () => {
    const open = { id: 'swimmer', at: 'sea', port: sfax, x: 0, z: 0, until: NOW + 90 * 60_000 } as const;
    expect(undecided('swimmer', at({ open }), NOW)).toMatch(/^They stay here for 1 real hour.*costs you nothing\.$/);
    expect(undecided('lamps-1', emptyStory(), NOW)).toContain('5 parts');
  });
  it('still opens a timed promise when a repaired save no longer knows the choice behind it', () => {
    const missed = 'fever-late';
    const state = at({
      done: [['fever-flag', '', 0, NOW, sfax]],
      threads: [{ id: 'fever-quay', port: sfax, place: null, from: NOW, until: NOW + 30 * HOUR, missed }],
    });
    expect(undecided('fever-quay', state, NOW)).toMatch(/^They wait here for /);
  });
  it('says what a broken promise costs', () => {
    const then = pick('fever-flag', 'promise').ends[0]!.then!;
    expect(lateness(then)).toBe(
      'If you are late, somebody else feeds the town. It then costs you standing with the Merchants or 12 silver.',
    );
    const state = at({
      done: [did('fever-flag', 'promise')],
      threads: [{ id: 'fever-quay', port: sfax, place: null, from: NOW, until: NOW + 30 * HOUR, missed: 'fever-late' }],
    });
    expect(promised(state, 'fever-quay')).toBe(then);
    expect(undecided('fever-quay', state, NOW)).toContain(lateness(then));
    for (const e of encounters)
      for (const c of e.choices)
        for (const { then: next } of c.ends) if (next?.missed) expect(lateness(next)).not.toMatch(/-|NaN|undefined/);
  });
});

describe('what a page says after a choice', () => {
  it('bars the others once one is made, and leaves that one open for its answer', () => {
    const state = at({ done: [did('fever-quay', 'land')] });
    const label = pick('fever-quay', 'land').label;
    const said = (choice: string, now: StoryState, asked?: string) =>
      decided('fever-quay', pick('fever-quay', choice), now, asked);
    for (const [now, when] of [
      [state, 'known to be made'],
      [emptyStory(), 'answer and refresh both lost'],
    ] as const) {
      expect(said('surgeon', now, 'land'), when).toBe(`You already chose “${label}”.`);
      expect(said('land', now, 'land'), when).toBe('');
    }
    expect(said('land', state), 'made in another tab').toContain('You already chose this.');
    expect(said('surgeon', state, 'surgeon'), 'asked here, but another tab chose first').toContain(label);
    expect(said('surgeon', emptyStory())).toBe('');
  });
  it('lists each change and where to see it', () => {
    const land = pick('fever-quay', 'surgeon');
    const settled = { silverMinor: 0, standing: 8, goods: { grain: -40 } };
    const list = brought(settled, land, land.ends[0]!, sfax, 'pennant-saffron');
    expect(list.map((g) => [g.what, !!g.loss])).toEqual([
      ['−40 grain', true],
      ['The saffron of Sfax', false],
      ['Fleet standing +8, towards Merchants', false],
      ['Sfax greets you warmly', false],
    ]);
    for (const { where } of list) expect(where).not.toBe('');
    const pirates = brought({ ...settled, pirate: true }, land, land.ends[0]!, sfax);
    expect(
      pirates.find((g) => g.kind === 'standing'),
      'a fleet of the other side loses by it',
    ).toMatchObject({
      what: 'Fleet standing +8, towards Merchants',
      loss: true,
    });
  });
  it('names the ornament of a choice, also when the page knew the choice before its answer', () => {
    const made = at({ done: [did('buoy-pilot', 'lantern')] });
    expect(gift('buoy-pilot', emptyStory(), made)).toBe('lantern-green');
    expect(gift('buoy-pilot', made, made)).toBe('lantern-green');
    expect(gift('swimmer', made, made)).toBeUndefined();
    const [coast, sights] = Object.entries(coastSights)[0]!;
    const seen = at({ finds: Object.fromEntries(sights.map((sight) => [sight, NOW])) });
    expect(gift(sights[0]!, seen, seen), 'the last sight of a coast').toBe(coastSets[coast]!.ornament);
  });
  it('explains a standing that did not move, and is empty when nothing changed', () => {
    const land = pick('fever-quay', 'land');
    const list = brought(
      { silverMinor: 0, standing: 0, goods: { grain: -40 } },
      land,
      land.ends[0]!,
      sfax,
      'pennant-saffron',
    );
    expect(list[2]).toEqual({
      kind: 'standing',
      what: 'Fleet standing unchanged',
      where: `It stays between −100 and 100, and all stories together move it by ${storyRules.standingCap} at most.`,
    });
    const leave = pick('wreck-shallows', 'pass');
    expect(brought({ silverMinor: 0, standing: 0, goods: {} }, leave, leave.ends[0]!, sfax)).toEqual([]);
  });
  it('says what comes next: the next promise with its place, or that the story is over', () => {
    const promise = pick('fever-flag', 'promise').ends[0]!;
    const thread = { id: 'fever-quay', port: sfax, place: null, from: NOW, until: NOW + 30 * HOUR, missed: null };
    expect(follows('fever-flag', promise, at({ threads: [thread] }), NOW)).toMatch(/^Bring 40 grain to Sfax\. At Sfax/);
    expect(follows('swimmer', pick('swimmer', 'point').ends[0]!, emptyStory(), NOW)).toBe('This story is over.');
    expect(follows('lamps-court', pick('lamps-court', 'speak').ends[0]!, emptyStory(), NOW)).toContain('to its end');
  });
  it('tells the same as a slip, once for each settlement', () => {
    const told = { choice: 'land', end: 0, silverMinor: 0, standing: 6, goods: { grain: -40 } };
    const state = at({ done: [did('fever-quay', 'land')] });
    const moment = storyMoment('fever-quay', told, state, NOW)!;
    expect(moment.closed, 'not every choice is a mission accomplished').toBe('What came of your choice');
    expect(moment.reward!.key).toBe('story:fever-quay:' + NOW);
    expect(moment.reward!.gains.map((g) => g.kind)).toEqual(['goods', 'ornament', 'standing', 'regard']);
    const twice = at({ done: [did('fever-quay', 'land'), did('town-crisis', 'helped')] });
    const thanks = storyMoment('town-crisis', { ...told, choice: 'helped', standing: 0, goods: {} }, twice, NOW)!;
    expect(thanks.closed).toBeUndefined();
    expect(thanks.reward!.gains[0]!.where, 'the pennant was already aboard').toBe(
      'You already have The saffron of Sfax.',
    );
    expect(storyMoment('fever-quay', told, emptyStory(), NOW), 'not settled as far as this page knows').toBeUndefined();
  });
});
