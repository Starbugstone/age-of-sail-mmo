import { describe, expect, it } from 'vitest';
import { changes, decided, deeds, gift, lateness, outlook, promised, undecided } from './outlook';
import { coastSets, encounterById, encounters, storyRules } from './storyData';
import { coastSights, emptyStory, type Done, type StoryState } from './storyRules';
import { shortOf } from './words';

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 23, 9);
const sfax = 'gn-2467454';
const pick = (id: string, choice: string) => encounterById.get(id)!.choices.find((c) => c.id === choice)!;
const at = (more: Partial<StoryState>): StoryState => ({ ...emptyStory(), ...more });
const did = (id: string, choice: string, end = 0): Done => [id, choice, end, NOW, sfax];

describe('what a page says before a choice', () => {
  it('gives the price, the gains and the way of the standing', () => {
    expect(outlook(pick('fever-quay', 'land'), emptyStory())).toEqual({
      pays: ['40 grain'],
      gets: [
        'For your ship: The saffron of Sfax',
        'Fleet standing +6, towards Merchants',
        'A warm greeting here (words only)',
      ],
      next: [],
      falls: [],
      quietH: 0,
    });
    expect(outlook(pick('swimmer', 'hide'), emptyStory()).gets).toEqual(['Fleet standing −4, towards Pirates']);
  });
  it('keeps together what comes together, with its odds', () => {
    const { gets, next, falls, quietH } = outlook(pick('wreck-shallows', 'salvage'), emptyStory());
    expect([gets, next]).toEqual([[], []]);
    expect(falls).toEqual([
      {
        chance: 65,
        gets: ['+4 timber'],
        next: ['A man is asking about timber from a wreck. Here, after 24 real hours.'],
      },
      { chance: 35, gets: [], next: [] },
    ]);
    expect(quietH).toBe(2);
    const sure = outlook(pick('drifting-boat', 'aboard'), emptyStory());
    expect(sure.next).toHaveLength(1);
    expect(sure.falls.every((f) => !f.next.length)).toBe(true);
  });
  it('names the place and the time a promise allows', () => {
    const { next } = outlook(pick('fever-flag', 'promise'), emptyStory());
    expect(next).toEqual(['Bring 40 grain to Sfax. Within 6 real days.']);
    expect(outlook(pick('strange-net', 'buy'), emptyStory()).next[0]).toContain('At Naples');
  });
  it('promises no standing beyond what stories may still move', () => {
    const full = at({
      done: [did('lamps-court', 'silent'), did('fever-quay', 'surgeon')],
    });
    expect(outlook(pick('fever-quay', 'land'), full).gets).not.toContain('Fleet standing +6, towards Merchants');
  });
  it('counts the choices of the other captains towards the same limit, before a choice and in the log', () => {
    const state = at({ done: [did('fever-quay', 'land')] });
    const others = [[NOW - HOUR, 14]] as const;
    expect(outlook(pick('fever-quay', 'land'), emptyStory(), others).gets).toContain(
      'Fleet standing +1, towards Merchants',
    );
    expect(deeds(state, others)[0]!.came).toContain('Fleet standing +1, ');
    expect(deeds(state, [[NOW + HOUR, 14]])[0]!.came).toContain('Fleet standing +6, ');
    const same = [...others, [state.done[0]![3], -6]] as const;
    expect(deeds(state, same)[0]!.came, 'the same millisecond: fewer points first').toContain('Fleet standing +6, ');
    // What came on top of the limit is not kept for later.
    const above = [...others, [NOW - 1, 14]] as const;
    expect(outlook(pick('swimmer', 'hide'), emptyStory(), above).gets).toEqual(['Fleet standing −4, towards Pirates']);
  });
  it('hides nothing: every end that does something shows it beforehand', () => {
    for (const e of encounters)
      for (const c of e.choices) {
        const { falls, ...sure } = outlook(c, emptyStory());
        const all = [sure, ...falls];
        const gets = all.flatMap((o) => o.gets);
        const next = all.flatMap((o) => o.next);
        if (falls.length)
          expect(
            falls.reduce((sum, f) => sum + f.chance, 0),
            e.id + ':' + c.id,
          ).toBe(100);
        const does = c.ends.some((x) => x.gives || x.ornament || x.regard || x.standing);
        if (does) expect(gets.length, e.id + ':' + c.id).toBeGreaterThan(0);
        expect(next.length > 0, e.id + ':' + c.id).toBe(c.ends.some((x) => x.then));
        for (const text of [...gets, ...next]) expect(text, e.id).not.toMatch(/null|undefined|NaN/);
      }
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
      'If you are late, somebody else feeds the town. It then costs you 3 fleet standing or 12 silver.',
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
    const list = changes({ silverMinor: 0, standing: 8, goods: { grain: -40 } }, land, land.ends[0]!, sfax);
    expect(list.map((c) => c.what)).toEqual([
      '−40 grain',
      'Fleet standing +8, towards Merchants',
      'Sfax greets you warmly',
      'No other story for 6 real hours',
    ]);
    for (const { where } of list) expect(where).not.toBe('');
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
    const list = changes({ silverMinor: 0, standing: 0, goods: { grain: -40 } }, land, land.ends[0]!, sfax);
    expect(list[1]).toEqual({
      what: 'Fleet standing unchanged',
      where: `It stays between −100 and 100, and all stories together move it by ${storyRules.standingCap} at most.`,
    });
    const leave = pick('wreck-shallows', 'pass');
    expect(changes({ silverMinor: 0, standing: 0, goods: {} }, leave, leave.ends[0]!, sfax)).toEqual([]);
  });
});
