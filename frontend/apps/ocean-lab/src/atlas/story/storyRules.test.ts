import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ornaments, slots } from '@shared/data/captain/stories/ornaments.json';
import { baseMinor } from '@shared/data/economy/coastal-markets.json';
import { goods as catalogue } from '@shared/data/economy/goods.json';
import { towns } from '../directory';
import { ports } from '../geography';
import { goodsById } from '../markets';
import { pointsOfInterest } from '../pointsOfInterest';
import { regionOf } from '../regionalEvents';
import { portName } from '../captainLog/moments';
import { officerById } from '../company/companyRules';
import { isGreatPort } from '../captainLog/logRules';
import { arcs, coastSets, encounterById, encounters, finds, storyRules, type End, type Goods } from './storyData';
import {
  choose,
  coastSights,
  draw,
  emptyStory,
  endIndex,
  find,
  knows,
  offer,
  ornamentsOf,
  regard,
  standingOf,
  type StoryRefusal,
  waiting,
  type Means,
  type Situation,
  type StoryState,
} from './storyRules';

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 11, 23, 9);
const barcelona = 'gn-3128760';
const venice = 'gn-3164603';
const sfax = 'gn-2467454';
const everyOfficer = ['surgeon', 'supercargo', 'cartographer', 'naturalist', 'carpenter', 'smuggler'];
const rich: Means = {
  silverMinor: 1e6,
  hold: { grain: 99, timber: 99, wine: 99, 'olive-oil': 99, salt: 99, 'fresh-fish': 99 },
  officers: everyOfficer,
};
const poor: Means = { silverMinor: 0, hold: {}, officers: [] };
const water = () => true;
const portAt = (id: string) => ports.find((p) => p.town.id === id)!;
const quay = (id: string, now = T0): Situation => {
  const { x, z } = portAt(id);
  return { x, z, headingRad: 0, docked: id, night: false, now };
};
const sea = (id: string, off: number, now = T0, night = false): Situation => {
  const { x, z } = portAt(id);
  return { x: x + off, z, headingRad: 1, docked: null, night, now };
};
const refusal = (code: string) => expect.objectContaining({ code }) as StoryRefusal;

const allEnds = encounters.flatMap((e) => e.choices.flatMap((c) => c.ends.map((end) => ({ e, c, end }))));
const next = (end: End) => (end.then ? [end.then.id, ...(end.then.missed ? [end.then.missed] : [])] : []);

describe('the stories as written', () => {
  it('have ids of their own, honest odds and words short enough for a phone', () => {
    expect(encounterById.size).toBe(encounters.length);
    expect(encounters.filter((e) => e.pool).length).toBeGreaterThanOrEqual(16);
    for (const e of encounters) {
      expect(e.id, e.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(e.id.length, e.id).toBeLessThanOrEqual(32);
      expect(e.title.length, e.id).toBeLessThanOrEqual(42);
      expect(e.text.join(' ').length, e.id).toBeLessThanOrEqual(620);
      expect(e.choices.filter((c) => !c.needs?.officer).length, e.id).toBeGreaterThanOrEqual(
        e.id === 'town-crisis' ? 1 : 2,
      );
      expect(e.choices.length, e.id).toBeLessThanOrEqual(4);
      expect(new Set(e.choices.map((c) => c.id)).size, e.id).toBe(e.choices.length);
      // Nobody is ever shut in with a page they cannot leave.
      expect(
        e.choices.some((c) => !c.needs && !c.pays?.silverMinor && !c.pays?.goods),
        e.id,
      ).toBe(true);
      for (const c of e.choices) {
        expect(
          c.ends.reduce((sum, end) => sum + (end.share ?? 100), 0),
          e.id + ':' + c.id,
        ).toBe(100);
        for (const end of c.ends) expect(end.text.length, e.id + c.id).toBeLessThanOrEqual(520);
      }
    }
  });

  it('say who asks for what in plain, short words', () => {
    const plain = (words: string, most: number, where: string) => {
      expect(words.length, where + ': ' + words).toBeLessThanOrEqual(most);
      for (const sentence of words.split(/(?<=[.?!:][”]?) /))
        expect(sentence.split(' ').length, where + ': ' + sentence).toBeLessThanOrEqual(19);
    };
    for (const e of encounters) {
      plain(e.title, 34, e.id);
      plain(e.who, 42, e.id);
      plain(e.ask, 120, e.id);
      plain(e.matters, 150, e.id);
      for (const c of e.choices) {
        plain(c.label, 44, e.id + ':' + c.id);
        plain(c.stake, 90, e.id + ':' + c.id);
        expect(!!c.needs?.knows, e.id + ':' + c.id).toBe(!!c.needs?.missing);
        for (const end of c.ends) {
          plain(end.brief, 150, e.id + ':' + c.id);
          if (end.regard) plain(end.regard.words, 90, e.id + ':' + c.id);
          if (end.then) plain(end.then.task, 64, e.id + ':' + c.id);
          expect(!!end.then?.late, e.id + ':' + c.id).toBe(!!end.then?.missed);
        }
      }
    }
  });

  it('name only ports, places, coasts, goods and ornaments that exist', () => {
    const places = new Set(pointsOfInterest.map((p) => p.id));
    const own = new Set(ornaments.map((o) => o.id));
    const goodsOf = (g?: Goods) => Object.entries(g ?? {});
    for (const { e, c, end } of allEnds) {
      for (const [id, units] of [...goodsOf(c.pays?.goods), ...goodsOf(end.gives?.goods)]) {
        expect(goodsById.has(id), id).toBe(true);
        expect(units).toBeGreaterThan(0);
      }
      if (end.ornament) expect(own, end.ornament).toContain(end.ornament);
      if (!end.then) continue;
      const { id, port, place, missed, withinD } = end.then;
      const following = encounterById.get(id)!;
      expect(following, id).toBeDefined();
      expect(following.at, id).toBe(place ? 'sea' : 'quay');
      if (place) expect(places, place).toContain(place);
      else expect(port === 'here' || port === 'any' || !!regionOf(port!), e.id).toBe(true);
      expect(!!missed, id).toBe(withinD !== undefined);
      if (missed) expect(encounterById.get(missed)?.at).toBe('quay');
      // An errand is never offered at the port it goes to.
      if (e.pool && e.at === 'quay' && regionOf(port ?? ''))
        expect(
          e.when?.notPorts?.includes(port!) || (e.when?.coasts && !e.when.coasts.includes(regionOf(port!)!)),
          e.id,
        ).toBe(true);
    }
    for (const e of encounters)
      for (const coast of e.when?.coasts ?? []) expect(Object.keys(coastSets)).toContain(coast);
    for (const o of ornaments) expect(slots.map((s) => s.id)).toContain(o.slot);
    for (const { id } of slots) {
      const codes = ornaments.filter((o) => o.slot === id).map((o) => o.code);
      expect(new Set(codes).size, id).toBe(codes.length);
    }
  });

  it('reach an end down every branch, and every arc its last scenes, with officers aboard or with none', () => {
    const followers = new Set(allEnds.flatMap(({ end }) => next(end)));
    for (const e of encounters)
      // A retired story is met only by those who began it. The town crisis writes its own page (crisis/crisisRules.ts).
      expect(
        [!!e.pool, !!e.retired, followers.has(e.id), arcs.some((a) => a.start === e.id), e.id === 'town-crisis'],
        e.id + ' can be reached',
      ).toContain(true);
    const walk = (id: string, path: readonly string[], alone = false): string[][] => {
      expect(path, id + ' comes round again').not.toContain(id);
      const here = [...path, id];
      const on = [
        ...new Set(
          encounterById.get(id)!.choices.flatMap((c) => (alone && c.needs?.officer ? [] : c.ends.flatMap(next))),
        ),
      ];
      return on.length ? on.flatMap((n) => walk(n, here, alone)) : [here];
    };
    for (const e of encounters.filter((x) => x.pool)) walk(e.id, []);
    for (const [arc, alone] of arcs.flatMap((a) => [[a, false] as const, [a, true] as const])) {
      const paths = walk(arc.start, [], alone);
      for (const path of paths) {
        expect(path).toHaveLength(arc.steps);
        path.forEach((id, i) => expect(encounterById.get(id)).toMatchObject({ arc: arc.id, step: i + 1 }));
      }
      const lasts = new Set(paths.map((p) => p.at(-1)!));
      expect([...lasts].sort()).toEqual(Object.keys(arc.endings).sort());
      expect(lasts.size).toBeGreaterThan(1);
      for (const last of lasts) expect(encounterById.get(last)!.end).toBe(true);
      expect(encounterById.get(arc.start)!.at).toBe('quay');
    }
  });

  it('ask only for what an earlier page can teach', () => {
    const taught = new Set(allEnds.flatMap(({ end }) => end.knows ?? []));
    for (const e of encounters) for (const c of e.choices) if (c.needs?.knows) expect(taught).toContain(c.needs.knows);
  });

  it('never pay more than the budget, whoever plays and however the draw falls', () => {
    const value = (g?: Goods) =>
      Object.entries(g ?? {}).reduce(
        (sum, [id, n]) =>
          sum + n * ((baseMinor as Record<string, number>)[id] ?? catalogue.find((c) => c.id === id)!.baseMinor),
        0,
      );
    const most = (id: string, worth: (end: End) => number): number =>
      Math.max(
        ...encounterById
          .get(id)!
          .choices.flatMap((c) =>
            c.ends.map((end) => worth(end) + Math.max(0, ...next(end).map((n) => most(n, worth)))),
          ),
      );
    const roots = [...encounters.filter((e) => e.pool).map((e) => e.id), ...arcs.map((a) => a.start)];
    const total = (worth: (end: End) => number) => roots.reduce((sum, id) => sum + most(id, worth), 0);
    // Gifts alone, before anything a choice costs.
    const silver = total((end) => end.gives?.silverMinor ?? 0);
    const cargo = total((end) => value(end.gives?.goods));
    expect({ silver, cargo }).toEqual({ silver: 14_700, cargo: 5_890 });
    expect(silver).toBeLessThanOrEqual(storyRules.budget.silverMinor);
    expect(cargo).toBeLessThanOrEqual(storyRules.budget.goodsMinor);
  });

  it('give every sight something, and every coast a set worth an ornament of its own', () => {
    const sights = [...pointsOfInterest.map((p) => p.id), ...towns.map((t) => t.id).filter(isGreatPort)];
    expect(Object.keys(finds).sort()).toEqual(sights.sort());
    expect(Object.values(coastSights).flat()).toHaveLength(sights.length);
    for (const [coast, ids] of Object.entries(coastSights)) expect(ids.length, coast).toBeGreaterThan(4);
    for (const f of Object.values(finds)) {
      expect(f.text.length).toBeLessThanOrEqual(260);
      if (f.arc) expect(arcs.map((a) => a.id)).toContain(f.arc);
      const officer = f.officer && officerById.get(f.officer)!;
      if (officer) {
        expect(f.text, officer.id).toContain(
          officer.name
            .split(' ')
            .slice(1, officer.id === 'chaplain' ? 2 : undefined)
            .join(' '),
        );
        expect(
          officer.taverns.some((id) => f.text.includes(portName(id)!)),
          officer.id,
        ).toBe(true);
      }
      expect(f.kind === 'clue').toBe(!!(f.arc || f.officer) && f.kind !== 'survey');
    }
    const won = [
      ...allEnds.flatMap(({ end }) => end.ornament ?? []),
      ...Object.values(coastSets).map((s) => s.ornament),
    ];
    for (const o of ornaments) expect(won.includes(o.id), o.id).toBe(!('free' in o));
  });
});

describe('offers', () => {
  it('fix the encounter when it is offered, whatever is reloaded or asked again', () => {
    const at = sea(venice, 30_000);
    const s = offer(emptyStory(), 77, at, water);
    expect(s.open).toMatchObject({ at: 'sea', until: T0 + storyRules.sea.stayMinutes * 60_000 });
    expect(offer(emptyStory(), 77, at, water)).toEqual(s);
    expect(offer(s, 77, { ...at, now: T0 + HOUR }, water)).toBe(s);
    const ahead = Math.hypot(s.open!.x - at.x, s.open!.z - at.z);
    expect(ahead).toBeGreaterThan(storyRules.sea.aheadM[0]! - 2);
    expect(ahead).toBeLessThan(storyRules.sea.aheadM[1]! + 2);
  });

  it('wait for sea room, for open water and for their time', () => {
    expect(offer(emptyStory(), 1, sea(venice, 800), water).open).toBeNull();
    expect(offer(emptyStory(), 1, sea(venice, 30_000), () => false).open).toBeNull();
    const s = offer(emptyStory(), 1, sea(venice, 30_000), water);
    const later = sea(venice, 60_000, T0 + 60_000);
    expect(offer(s, 1, later, water).open).toBeNull();
    expect(offer(s, 1, { ...later, now: s.seaAt }, water).open).not.toBeNull();
  });

  it('come only where and when they belong', () => {
    for (let seed = 1; seed < 400; seed++) {
      const day = offer(emptyStory(), seed, sea(venice, 9000), water).open!.id;
      expect(day).not.toBe('dark-light');
      expect(day).not.toBe('pilgrims');
      // Retired for the shared crisis.
      expect(offer(emptyStory(), seed, quay(venice), water).open!.id).not.toBe('fever-flag');
    }
    const seen = new Set(
      Array.from({ length: 400 }, (_, i) => offer(emptyStory(), i, sea(venice, 9000, T0, true), water).open!.id),
    );
    expect(seen).toContain('dark-light');
  });

  it('are opened only beside the mark, or on their own quay', () => {
    const at = sea(venice, 30_000);
    const s = offer(emptyStory(), 77, at, water);
    expect(waiting(s, at)).toEqual([]);
    const beside = { ...at, x: s.open!.x + 300, z: s.open!.z };
    expect(waiting(s, beside)).toEqual([s.open!.id]);
    expect(waiting(s, { ...beside, now: s.open!.until + 1 })).toEqual([]);
    const ashore = offer(emptyStory(), 5, quay(venice), water);
    expect(waiting(ashore, quay(venice))).toEqual([ashore.open!.id]);
    expect(waiting(ashore, quay(sfax))).toEqual([]);
    expect(offer(ashore, 5, quay(venice, T0 + HOUR), water)).toBe(ashore);
  });
});

const opened = (id: string, port: string): StoryState => ({
  ...emptyStory(),
  open: { id, at: encounterById.get(id)!.at, port, x: portAt(port).x, z: portAt(port).z, until: T0 + HOUR },
});

describe('a choice', () => {
  it('ends the same way however often it is asked, and only once', () => {
    const s = opened('swimmer', venice);
    const at = sea(venice, 0);
    const first = choose(s, 9, at, rich, 'swimmer', 'plank');
    expect(choose(s, 9, at, rich, 'swimmer', 'plank')).toEqual(first);
    expect(() => choose(first.state, 9, at, rich, 'swimmer', 'point')).toThrow(refusal('story_gone'));
    const ends = Array.from({ length: 2000 }, (_, seed) =>
      endIndex(seed, 'swimmer', encounterById.get('swimmer')!.choices[1]!),
    );
    expect(ends.filter((i) => i === 0).length / 2000).toBeCloseTo(0.55, 1);
  });

  it('asks for the officer, the silver and the cargo it names', () => {
    const at = sea(venice, 0);
    const s = opened('polite-corsair', venice);
    expect(() => choose(s, 1, at, poor, 'polite-corsair', 'surgeon')).toThrow(refusal('story_needs'));
    expect(() => choose(s, 1, at, poor, 'polite-corsair', 'give')).toThrow(refusal('story_short'));
    const given = choose(s, 1, at, rich, 'polite-corsair', 'give');
    expect(given).toMatchObject({ silverMinor: 0, goods: { 'olive-oil': -3, wine: -2 }, standing: -3 });
    const friday = given.state.threads[0]!;
    expect(friday).toMatchObject({ id: 'corsair-friday', port: null, until: null });
    expect(waiting(given.state, quay(sfax, friday.from - 1))).toEqual([]);
    expect(waiting(given.state, quay(sfax, friday.from))).toEqual(['corsair-friday']);
  });

  it('holds a captain to a promise, and tells of a broken one at the next quay', () => {
    const { state } = choose(opened('fever-flag', 'gn-2562305'), 3, quay('gn-2562305'), poor, 'fever-flag', 'promise');
    const [promise] = state.threads;
    expect(waiting(state, quay(sfax))).toEqual(['fever-quay']);
    const late = promise!.until! + 1;
    expect(waiting(state, quay(sfax, late))).toEqual(['fever-late']);
    expect(waiting(state, quay(venice, late))).toEqual(['fever-late']);
    const told = choose(state, 3, quay(venice, late), poor, 'fever-late', 'answer');
    expect(told.state.threads).toEqual([]);
    const kept = choose(state, 3, quay(sfax), rich, 'fever-quay', 'land').state;
    expect(regard(kept, sfax)?.tone).toBe('warm');
    expect(regard(kept, venice)).toBeNull();
    expect(ornamentsOf(kept)).toContain('pennant-saffron');
  });

  it('puts off the next offers by the hours it takes', () => {
    const { state } = choose(opened('pilgrims', sfax), 3, sea(sfax, 0), rich, 'pilgrims', 'escort');
    expect(state.seaAt).toBe(T0 + 4 * HOUR);
    expect(state.quayAt).toBe(T0 + 4 * HOUR);
  });

  it('moves the fleet by no more than the cap in a whole career', () => {
    const s: StoryState = {
      ...emptyStory(),
      done: allEnds
        .filter(({ end }) => (end.standing ?? 0) > 0)
        .map(({ e, c, end }) => [e.id, c.id, c.ends.indexOf(end), T0, venice]),
    };
    expect(standingOf(s)).toBe(storyRules.standingCap);
    expect(knows(s)).toContain('tunny-fed');
  });

  it('counts choices of one millisecond alike for every captain of the fleet', () => {
    const land = { done: [['fever-quay', 'land', 0, 3, venice] as const] };
    const list = { done: [['house-again', 'list', 0, 3, venice] as const] };
    expect(
      standingOf(land, [
        [1, 14],
        [3, -6],
      ]),
    ).toBe(14);
    expect(
      standingOf(list, [
        [1, 14],
        [3, 6],
      ]),
    ).toBe(14);
  });

  it('opens the court of Genoa only to a captain who carries the policy', () => {
    const page = (policy: boolean): StoryState => ({
      ...emptyStory(),
      done: [['lamps-3', policy ? 'pay' : 'memorise', 0, T0, 'gn-3176219']],
      threads: [{ id: 'lamps-4', port: 'gn-2562305', place: null, from: 0, until: null, missed: null }],
    });
    const at = quay('gn-2562305');
    expect(() => choose(page(false), 1, at, rich, 'lamps-4', 'court')).toThrow(refusal('story_needs'));
    expect(choose(page(true), 1, at, rich, 'lamps-4', 'court').state.threads[0]).toMatchObject({ id: 'lamps-court' });
  });
});

describe('finds', () => {
  it('are taken where the ship lies, once each, and complete a coast', () => {
    let s = emptyStory();
    for (const id of coastSights.barbary!) {
      const place = pointsOfInterest.find((p) => p.id === id);
      const at = place ? { ...sea(barcelona, 0), ...place.approach } : quay(id);
      expect(ornamentsOf(s)).not.toContain('emblem-anchor');
      expect(() => find(s, sea(venice, 90_000), id)).toThrow(refusal('story_gone'));
      s = find(s, at, id);
      expect(() => find(s, at, id)).toThrow(refusal('story_gone'));
    }
    expect(ornamentsOf(s)).toContain('emblem-anchor');
  });
});

describe('PHP parity', () => {
  // UPDATE_PARITY=1 npx vitest run storyRules rewrites the fixture that StoryParityTest.php reads.
  const file = resolve(import.meta.dirname, '../../../../../../shared/data/captain/stories/parity.json');
  const note =
    'Pinned by frontend/apps/ocean-lab/src/atlas/story/storyRules.test.ts and backend/tests/Unit/Story/StoryParityTest.php. Regenerate with UPDATE_PARITY=1 npx vitest run storyRules after an intended change of rules or stories.';
  const wet = (x: number, z: number) => Math.abs(x + z) % 3 !== 0;

  it('tells the same careers', () => {
    const careers = [1, 77, 20_261_223, 2_147_483_646].map((seed) => {
      let s = emptyStory();
      let now = T0;
      let turn = 0;
      const roll = (n: number) => draw(seed, 'career:' + turn++) % n;
      const steps: unknown[] = [];
      const step = (at: Situation) => {
        s = offer(s, seed, at, wet);
        const [encounter] = waiting(s, at);
        let choice: string | undefined;
        let told: unknown = null;
        if (encounter) {
          const open = encounterById.get(encounter)!.choices;
          choice = open[roll(open.length)]!.id;
          try {
            const { state, silverMinor, goods, standing } = choose(s, seed, at, rich, encounter, choice);
            s = state;
            told = { silverMinor, goods, standing };
          } catch (e) {
            told = (e as StoryRefusal).code;
          }
        }
        steps.push({
          at,
          encounter: encounter ?? null,
          choice: choice ?? null,
          told,
          open: s.open,
          threads: s.threads.map((t) => t.id),
        });
      };
      for (let i = 0; i < 45; i++) {
        now += (1 + roll(40)) * HOUR;
        const thread = s.threads[0];
        const place = pointsOfInterest.find((p) => p.id === thread?.place);
        const start = arcs[i % 3]!.port;
        const town = i % 5 === 0 ? start : (thread?.port ?? towns[roll(towns.length)]!.id);
        if (place) {
          step({ x: place.approach.x, z: place.approach.z, headingRad: 0, docked: null, night: false, now });
        } else if (i % 2) step(quay(town, now));
        else {
          const at = sea(town, 3000 + roll(40_000), now, roll(2) === 0);
          step(at);
          if (s.open?.at === 'sea') step({ ...at, x: s.open.x, z: s.open.z });
        }
      }
      return { seed, steps, state: s, standing: standingOf(s), ornaments: [...ornamentsOf(s)].sort() };
    });
    const sights = pointsOfInterest.map(({ id, approach }) => {
      const at = { x: approach.x, z: approach.z };
      const [coast] = Object.entries(coastSights).find(([, ids]) => ids.includes(id))!;
      return { id, coast, ...at };
    });
    const fixture = { note, means: rich, careers, sights };
    if (process.env.UPDATE_PARITY) writeFileSync(file, JSON.stringify(fixture) + '\n');
    expect(fixture).toEqual(JSON.parse(readFileSync(file, 'utf8')));
    const played = new Set(careers.flatMap((c) => c.steps.map((x) => (x as { encounter: string }).encounter)));
    expect(played.size).toBeGreaterThan(30);
  });
});
