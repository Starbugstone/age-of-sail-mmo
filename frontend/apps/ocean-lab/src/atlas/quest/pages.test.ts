import { createSSRApp, h, ref, shallowRef, type Component } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { describe, expect, it } from 'vitest';
import sea from '@shared/data/captain/callings/seaways.json';
import hunt from '@shared/data/pve/kraken-online.json';
import atlas from '../WorldAtlas.vue?raw';
import CommissionsPage from '../calling/CommissionsPage.vue';
import { offersAt } from '../calling/boards';
import { workTitle } from '../calling/callingGuide';
import {
  emptyRecord,
  legsOf,
  noTask,
  payFor,
  portOf,
  start,
  works,
  type CallingRecord,
  type Offer,
  type Task,
} from '../calling/callingRules';
import { patronById } from '../calling/tales';
import QuestTracker from '../captainLog/QuestTracker.vue';
import CaptainLog from '../captainLog/CaptainLog.vue';
import { emptyLog, goals, record as write } from '../captainLog/logRules';
import { goalPursuit } from '../captainLog/pursuit';
import { emptyCompany } from '../company/companyRules';
import CrisisBoard from '../crisis/CrisisBoard.vue';
import CrisisCall from '../crisis/CrisisCall.vue';
import type { CrisisPage, Stage } from '../crisis/crisisRules';
import { towns } from '../directory';
import { reading } from '../readingFixture';
import StoryPages from '../story/StoryPages.vue';
import StoryScene from '../story/StoryScene.vue';
import { ornamentById } from '../story/dress';
import { brought, outlook } from '../story/outlook';
import { arcs, encounters, type Encounter } from '../story/storyData';
import { emptyStory, type StoryState } from '../story/storyRules';
import { huntStory, huntWords } from './reachWords';
import { reachName, reachShort } from './reach';

/**
 * Every page of every mission, read before it is done as the player reads it: no page may name, count or
 * hint at what it brings (docs/quest-presence.md#the-reward). Labels for a screen reader are read too.
 */
const noon = Date.parse('2026-12-28T12:00Z');
async function read(page: Component, props: Record<string, unknown>, slots = '') {
  const html = await renderToString(createSSRApp({ render: () => h(page, props) }));
  expect(html.length, 'an empty page proves nothing').toBeGreaterThan(200);
  const labels = [...html.matchAll(/(?:aria-label|title|alt)="([^"]*)"/g)].map((m) => m[1]!);
  return [html.replaceAll(/<(style|svg)[\s\S]*?<\/\1>/g, '').replaceAll(/<[^>]+>/g, ' '), ...labels, slots]
    .join(' ')
    .replaceAll('&#39;', '’')
    .replaceAll(/\s+/g, ' ');
}
/** Any gain in the words of the game. */
const gain =
  /\+ ?\d|\d[\d.,]* silver|\d+ (more )?(experience|renown)|% chance|it brings|becomes a friend|\d+% more (from|to you)|greets you warmly|warm greeting|\bearns? (a|the|you)\b|reward of/i;
const reaches = (text: string, short = false) =>
  Object.values(short ? reachShort : reachName).some((name) => text.includes(name));
/** What a page may count: the price of a choice. */
const without = (text: string, parts: readonly string[]) =>
  [...parts].sort((a, b) => b.length - a.length).reduce((left, part) => left.replaceAll(part, ' '), text);

describe('the pages of a story', () => {
  const stories = (state: StoryState) => ({
    state: shallowRef(state),
    others: shallowRef([]),
    now: () => noon,
    unanswered: () => undefined,
  });
  const page = (e: Encounter, state = emptyStory()) =>
    read(StoryScene, { stories: stories(state), company: emptyCompany, kind: 'meet', id: e.id, at: { x: 0, z: 0 } });
  const costs = (e: Encounter) =>
    e.choices.flatMap((c) => {
      const { pays, risks, later } = outlook(c, emptyStory(), [], { x: 0, z: 0 });
      return [...pays, ...risks, ...later];
    });
  it('tell who asks, what happened and how far it reaches, and never what it brings', async () => {
    for (const e of encounters) {
      const text = await page(e);
      for (const words of [e.title, e.who, e.ask, e.matters]) expect(text, e.id).toContain(words);
      for (const words of e.text) expect(text, e.id).toContain(words);
      expect(reaches(text), e.id).toBe(true);
      const left = without(text, costs(e));
      expect(left, e.id).not.toMatch(gain);
      for (const c of e.choices)
        for (const { ornament } of c.ends)
          if (ornament && e.arc !== 'one-night-island')
            expect(left, e.id).not.toContain(ornamentById.get(ornament)!.title);
    }
  });
  it('would fail on each real gain, so an empty page is no proof', () => {
    for (const e of encounters)
      for (const c of e.choices)
        for (const end of c.ends) {
          const told = {
            silverMinor: end.gives?.silverMinor ?? 0,
            standing: Math.max(0, end.standing ?? 0),
            goods: end.gives?.goods ?? {},
          };
          for (const g of brought(told, c, end, 'gn-3128760'))
            if (!g.loss) expect(g.what, `${e.id}:${c.id}`).toMatch(gain);
        }
  });
  it('still say every cost, risk and deadline', async () => {
    for (const e of encounters) {
      const text = await page(e);
      for (const cost of costs(e)) expect(text, e.id).toContain(cost);
    }
  });
  it('tell a long tale from its beginning', async () => {
    for (const arc of arcs) {
      const parts = encounters.filter((e) => e.arc === arc.id);
      const first = parts.find((e) => e.id === arc.start)!;
      const done: StoryState['done'] = [[first.id, first.choices[0]!.id, 0, noon - 1, arc.port]];
      const text = await page(
        parts.find((e) => e.step === 2)!,
        { ...emptyStory(), done },
      );
      expect(text).toContain('The story so far');
      expect(text).toContain(first.choices[0]!.ends[0]!.brief);
    }
  });
  it('stand in the log with their reach and no gift', async () => {
    const threads = encounters
      .flatMap((e) => e.choices.flatMap((c) => c.ends.flatMap((end) => end.then ?? [])))
      .map((t) => ({ id: t.id, port: 'gn-3128760', place: null, from: 0, until: null, missed: null }));
    const text = await read(StoryPages, { state: { ...emptyStory(), threads }, others: [], ship: reading() });
    expect(reaches(text)).toBe(true);
    expect(text).not.toMatch(gain);
    // One island gave its name to a tale and to a sail.
    const tales = arcs.map((a) => a.title);
    for (const { title } of ornamentById.values()) if (!tales.includes(title)) expect(text).not.toContain(title);
  });
});

describe('the pages of a commission', () => {
  const rank = (id: string) => towns.find((t) => t.id === id)?.rank ?? 0;
  const papers = towns
    .filter((t) => t.rank <= 2)
    .flatMap((t) => Array.from({ length: 6 }, (_, d) => offersAt(sea, rank, null, t, noon + d * 86_400_000)).flat());
  const one = works.map((w) => papers.find((o) => o.work === w.id)!);
  async function page(offers: readonly Offer[], now: Task | null, at: string, record: CallingRecord = emptyRecord) {
    const port = towns.find((t) => t.id === at)!;
    const book = {
      ...{ record: shallowRef(record), task: shallowRef({ rev: 1, now }), stranger: shallowRef(null) },
      ...{ board: shallowRef({ port: at, offers }), loaded: ref(true), failure: ref(''), sending: ref(false) },
      ...{ tracked: shallowRef(now), look: () => Promise.resolve(true), title: ref(undefined) },
    };
    const ship = reading({ utcMs: noon });
    const text = await read(CommissionsPage, { callings: book, ship, port, solo: true, sharedGuest: false, kept: [] });
    // What the captain has become already stands below the missions.
    return text.split('What you have become')[0]!;
  }
  /** The pay of either end, however the captain and the patron stand. */
  const pays = (offer: Offer) =>
    ([0, 1] as const).flatMap((end) =>
      [-1, 0, 1].flatMap((regard) => {
        const { patron } = works.find((w) => w.id === offer.work)!;
        const silver = payFor(offer, end, { ...emptyRecord, regard: { [patron]: regard } }) / 100;
        return [String(silver), silver.toFixed(2)];
      }),
    );
  it('say on the board who asks, what happened, what is at stake and how far it reaches, and no pay', async () => {
    for (const offer of one) {
      const text = await page([offer], null, offer.home);
      for (const words of [workTitle(offer), 'What happened before', 'What is at stake']) expect(text).toContain(words);
      expect(reaches(text), offer.work).toBe(true);
      expect(text, offer.work).not.toMatch(gain);
      for (const pay of pays(offer)) expect(text, offer.work).not.toMatch(new RegExp(`\\b${pay}\\b(?! km| min| h)`));
    }
  });
  it('keep it hidden in hand, at the choice and on the last quay, and say what each end costs', async () => {
    for (const offer of one) {
      const task = start(noTask, offer).now!;
      const legs = legsOf(offer).length;
      for (const [more, at] of [
        [{}, offer.home],
        [{ leg: legs }, offer.there],
        [{ leg: legs, end: 0 }, portOf(offer, 0)],
        [{ leg: legs, end: 1 }, portOf(offer, 1)],
        [{ leg: legs, end: 1 }, offer.home],
      ] as const) {
        const port = towns.some((t) => t.id === at) ? at : offer.home;
        const text = await page([], { ...task, ...more }, port);
        expect(reaches(text), offer.work).toBe(true);
        expect(text, offer.work + JSON.stringify(more)).not.toMatch(gain);
        const { crosses } = works.find((w) => w.id === offer.work)!.ends[1]!;
        const uneven = payFor(offer, 0, emptyRecord) !== payFor(offer, 1, emptyRecord);
        if ('leg' in more && !('end' in more))
          expect(text.includes('Both ways pay, though not the same.'), offer.work).toBe(uneven);
        if (crosses && 'leg' in more && !('end' in more))
          expect(text, offer.work).toContain(patronById.get(crosses)!.name.replace(/ .*/, '') + ' is let down');
      }
    }
  });
});

describe('the pages of a crisis', () => {
  const crisis = (stage: Stage, yours: number): CrisisPage => ({
    ...{ v: 'x', id: 1, kind: 'fever', port: 'gn-2972328', stage, untilMs: noon + 9e6 },
    ...{ goal: 180, got: 72, fleets: 3, yours },
  });
  it('say what happened and whose prices move, and name no thanks before they are earned', async () => {
    for (const stage of ['warning', 'peak'] as const)
      for (const yours of [0, 4, 12])
        for (const solo of [true, false]) {
          const at = { page: crisis(stage, yours), town: 'Toulon', solo, nowMs: noon, pennant: false };
          const text = await read(CrisisBoard, at);
          expect(text).toContain(reachName.town);
          expect(text).toContain(solo ? 'in your solo world only' : 'for every captain');
          expect(text).toContain('The council flew the yellow flag');
          for (const words of [text, await read(CrisisCall, at)]) expect(words).not.toMatch(/pennant|saffron|reward/i);
          // What the market pays is trade.
          expect(text).toContain('25% more');
        }
  });
});

describe('the pages of the Kraken', () => {
  it('name no prize on the chart', () => {
    expect(atlas).toContain('huntWords');
    expect(atlas).not.toMatch(/reward(Silver|PerExtra)/);
    for (const text of [huntStory, huntWords('sea'), huntWords('self')])
      expect(text).not.toMatch(new RegExp(`${hunt.rewardSilver}|${hunt.rewardPerExtraSilver}|silver|prize`));
  });
});

describe('the goals of the log', () => {
  const log = emptyLog();
  const book = (page: string, goal?: unknown) => ({
    ...{ log, ship: reading({ utcMs: noon }), goal, online: true, loaded: true, sharedGuest: false, kept: [], page },
    stories: { state: shallowRef(undefined), others: shallowRef([]) },
    wardroom: { company: shallowRef(emptyCompany), loaded: ref(true), failure: ref(''), sending: ref(false) },
    callings: { tracked: shallowRef(null), note: ref('') },
  });
  it('show how far they reach and no renown before they are reached', async () => {
    for (const goal of goals) {
      const text = await read(CaptainLog, book('Goals', goal));
      const [, list] = text.split('These goals are your own.');
      expect(list, goal.id).toContain(goal.title);
      expect(reaches(list!, true), goal.id).toBe(true);
      expect(list, goal.id).not.toMatch(/\d+ renown/);
    }
  });
  it('show what a reached one brought', async () => {
    write(log, { type: 'sail' }, noon, null);
    const goal = goals.find((g) => g.id === 'first-sail')!;
    expect(await read(CaptainLog, book('Goals', goal))).toContain(`+${goal.renown} renown`);
  });
  it('stand on the tracker with their reach', async () => {
    for (const goal of goals)
      for (const compact of [true, false]) {
        const pursuit = goalPursuit(goal, emptyLog(), true);
        const text = await read(QuestTracker, { pursuit, ship: reading(), compact });
        expect(reaches(text), goal.id).toBe(true);
        expect(text, goal.id).not.toMatch(/\d+ renown/);
      }
  });
});
