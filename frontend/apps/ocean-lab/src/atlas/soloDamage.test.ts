import { effectScope, nextTick, shallowRef } from 'vue';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShipMotionState } from '@aos/contracts';
import {
  isKrakenReceipt,
  krakenReport,
  type KrakenAction,
  type KrakenBattle,
  type KrakenReport,
  type MovementPlan,
} from '@aos/net-sync';
import { FIXED_STEP_SEC } from '@aos/sailing-model';
import type { Town } from './chart';
import { nextLeg, workTitle } from './calling/callingGuide';
import { legsOf, rates, workById, type Task } from './calling/callingRules';
import { bring } from './calling/callingTerms';
import { readSoloCalling } from './calling/soloCalling';
import { useCallings } from './calling/useCallings';
import { soloCallingKey } from './company/traits';
import { nearestPort, ports } from './geography';
import { openWaters } from './kraken/schedule';
import { foods } from './foodStores';
import { orderNow, posted, soloMarket, type Board, type Receipt } from './markets';
import { soloOutpost } from './outpostStores';
import { outpostLines, outposts } from './outposts';
import type { Reading } from './sailing';
import { soloKraken } from './soloKraken';
import { readKraken } from './soloKraken/save';
import { mendSaves } from './soloMend';
import { memoryStore, type SoloStore } from './soloStore';
import { readTrade, soloTradeKey } from './soloTrade';
import { deeds, undecided } from './story/outlook';
import { readSoloStory } from './story/soloStory';
import { encounterById } from './story/storyData';
import { emptyStory, type StoryState } from './story/storyRules';
import { inspectStory, soloStoryKey } from './story/storySave';
import { useStories } from './story/useStories';
import { whither } from './story/words';

/** One wrong value at one place of a save, for every place and value. Undefined is a part that is missing. */
const wrong = [null, 0, 0.5, 99.5, 100.25, -1, 1e12, 'x', {}, [], undefined];
type Node = Record<string, unknown>;
function* places(node: Node, path: readonly string[] = []): Generator<readonly string[]> {
  for (const [key, value] of Object.entries(node)) {
    const at = [...path, key];
    yield at;
    if (typeof value === 'object' && value) yield* places(value as Node, at);
  }
}
/** The sound save first: what it cannot do proves nothing about the damaged ones after it. */
const untouched = 'nothing';
function spoiled(whole: Node, ...within: string[]) {
  const damaged = [...places(whole)]
    .filter(([part]) => within.includes(part!))
    .flatMap((path) =>
      wrong.map((value) => {
        const save = structuredClone(whole);
        const parent = path.slice(0, -1).reduce((node, key) => node[key] as Node, save);
        parent[path.at(-1)!] = value;
        return { what: path.join('.') + ' = ' + (JSON.stringify(value) ?? 'missing'), text: JSON.stringify(save) };
      }),
    );
  return [{ what: untouched, text: JSON.stringify(whole) }, ...damaged];
}
/** The first place where a sound one has a number and this has none, or one that is not finite. */
function unsound(node: unknown, sound: unknown, path = ''): string | undefined {
  if (typeof sound === 'number') return Number.isFinite(node) ? undefined : path + ' is ' + String(node);
  if (typeof sound !== 'object' || !sound || typeof node !== 'object' || !node) return undefined;
  for (const [key, value] of Object.entries(sound)) {
    if (!(key in node) && Array.isArray(sound)) continue;
    const found = unsound((node as Node)[key], value, path + '.' + key);
    if (found) return found;
  }
  return undefined;
}

describe('a saved hunt with one wrong value', () => {
  const start = Date.UTC(2026, 11, 23, 14, 5);
  const first = openWaters(start)[0]!;
  const guns = ['gun-4-1', 'gun-6-2', 'gun-4-3'];
  type Place = (b: KrakenBattle) => Partial<ShipMotionState>;
  /** Beam on and out of reach of every blow. */
  const standOff: Place = ({ pass: { x, z } }) => {
    const inward = Math.atan2(first.x - x, first.z - z);
    const pos = { x: x + 100 * Math.sin(inward), z: z + 100 * Math.cos(inward) };
    return { pos, headingRad: inward + Math.PI / 2 };
  };
  const inReach: Place = ({ pass }) => ({ pos: { x: pass.targetX, z: pass.targetZ } });

  function sail(store: SoloStore, now: number, pos: { x: number; z: number }) {
    // The clock of a solo voyage is Date.now(), which knows no halves.
    const clock = () => Math.round(now);
    let ship: ShipMotionState = {
      pos,
      headingRad: 0,
      speedMs: 0,
      yawRateRadS: 0,
      sails: 'furled',
      sailFill: 0,
      grounded: false,
    };
    const reports: { report: KrakenReport | undefined; plan: MovementPlan }[] = [];
    const said: string[] = [];
    const sea = soloKraken({
      store,
      refitted: () => {},
      motion: () => ship,
      report: (report, _, plan) => reports.push({ report, plan }),
      stage: () => {},
      cargo: () => {},
      place: () => {},
      say: (text) => said.push(text),
    });
    const battle = () => reports.at(-1)?.report?.battle;
    return {
      sea,
      reports,
      said,
      battle,
      now: clock,
      ship: () => ship,
      tick(place: Place, drawn = true) {
        now += FIXED_STEP_SEC * 1000;
        const b = battle();
        ship = sea.step(ship, { ...ship, ...(b && place(b)) });
        if (drawn) sea.frame(clock(), false);
      },
      order(action: KrakenAction) {
        const b = battle();
        if (!sea.fighting || !(action === 'fire' ? b?.canFire : b?.canRepair)) return;
        const order = { commandId: 'a-command', epoch: 1, id: b!.id, revision: b!.revision, order: action };
        if (!isKrakenReceipt(sea.order(order, clock()))) throw Error('the helm refuses the receipt of a paid order');
      },
      async board() {
        for (let i = 0; i < 20 && !sea.fighting; i++) {
          now += 1100;
          sea.frame(clock(), false);
          await new Promise((done) => setTimeout(done));
        }
      },
    };
  }
  const run = (v: ReturnType<typeof sail>, seconds: number, place: Place) => {
    for (let i = 0; i < seconds / FIXED_STEP_SEC; i++) {
      // A frame for every sixth step, as on a slow machine, to keep this test short. The captain orders by
      // what the last frame showed, so never between two of them.
      const drawn = i % 6 === 0;
      v.tick(place, drawn);
      if (drawn) v.order('fire');
    }
  };
  type Broadside = { _salvo: { damage: number }[]; landed: number };
  // The first load of the rules takes longer than the looks that wait for them.
  beforeAll(() => import('./soloKraken/hunt'));
  async function hunted() {
    const store = memoryStore();
    const shipyard = guns.map((item) => ({ item, commandId: 'fitted-before-' + item, port: 'venice', total: 1 }));
    const hold = { powder: 9, shot: 8 };
    store.setItem(soloTradeKey, JSON.stringify({ purse: 5000, hold, markets: {}, shipyard }));
    const v = sail(store, start, first);
    await v.board();
    expect(v.sea.fighting).toBe(true);
    return { v, store };
  }
  interface Moment {
    what: string;
    place: Place;
    /** How long the fight goes on after the save. */
    seconds: number;
    /** Before that moment the captain gives only this order, and only now. */
    order: KrakenAction;
    when?(b: KrakenBattle, now: number): boolean;
    reached(b: KrakenBattle, inTheAir: number): boolean;
    /** What the sound save comes to. */
    goesOn(last: KrakenBattle, before: KrakenBattle): boolean;
  }
  const moments: Moment[] = [
    {
      what: 'a broadside that just broke his grip',
      place: standOff,
      seconds: 40,
      order: 'fire',
      when: ({ pass }, now) => pass.kind === 'grab' && now >= pass.warnMs && now < pass.impactMs - 2000,
      reached: ({ pass }, inTheAir) => pass.brokenMs > 0 && inTheAir > 0,
      goesOn: (last, before) => last.fired > before.fired,
    },
    {
      what: 'his arm across her deck',
      place: inReach,
      seconds: 60,
      order: 'fire',
      when: () => false,
      reached: ({ gripMs }) => gripMs > 0,
      goesOn: (last, before) => last.hull < before.hull,
    },
    {
      what: 'a repair under way',
      place: (b) => (b.wave < 2 || b.hull < 100 ? standOff(b) : inReach(b)),
      seconds: 10,
      order: 'repair',
      reached: ({ repairMs }) => repairMs > 0,
      goesOn: (last, before) => last.hull > before.hull && last.kits === before.kits - 1,
    },
    {
      what: 'the winning broadside in the air',
      place: standOff,
      seconds: 5,
      order: 'fire',
      reached: ({ strength }, inTheAir) => inTheAir >= strength,
      goesOn: (last) => last.result === 'victory',
    },
  ];
  const prize = 12000;

  it.each(moments)(
    'is repaired or refused, or goes on: $what',
    { timeout: 120_000, tags: 'slow' },
    async ({ place, seconds, order, when, reached, goesOn }) => {
      const { v, store } = await hunted();
      const due = () => {
        const { _salvo: salvo, landed } = readKraken(store).hunt!.battle as unknown as Broadside;
        return reached(
          v.battle()!,
          salvo.slice(landed).reduce((sum, shot) => sum + shot.damage, 0),
        );
      };
      for (let i = 0; i < 30 * 700 && v.sea.fighting && !due(); i++) {
        v.tick(place);
        if (v.sea.fighting && (!when || when(v.battle()!, v.now()))) v.order(order);
      }
      expect(v.sea.fighting && due()).toBe(true);
      v.sea.keep(v.now());
      const whole = JSON.parse(store.getItem(soloTradeKey)!) as Node;
      (whole.kraken as Node).rests = { 1: start - 1 };
      const { battle } = readKraken(store).hunt!;
      expect(battle.previous).toBeDefined();
      if (seconds === 40) expect(battle.course).toHaveProperty('releasedAt');
      const sound = v.reports.at(-1)!;

      const wrongs: string[] = [];
      let taken = 0;
      const tried = new Set<string>();
      for (const { what, text } of spoiled(whole, 'kraken')) {
        try {
          const damaged = memoryStore();
          damaged.setItem(soloTradeKey, text);
          const { store: mended } = mendSaves(damaged);
          // Many repairs come to the same save, and it would only do the same again.
          const left = mended.getItem(soloTradeKey)!;
          if (tried.has(left)) continue;
          tried.add(left);
          const back = sail(mended, v.now(), v.ship().pos);
          await back.board();
          const same = readKraken(mended).hunt?.window.startsMs === first.startsMs && !back.said.length;
          if (same) taken++;
          // A hunt that was refused gives way to a new one, and shots in the air land within a second.
          run(back, !same ? 3 : what.includes('_salvo.') ? 5 : seconds, place);
          const won = back.reports.find(({ report }) => report?.battle?.result === 'victory')?.report?.battle;
          const earned = readTrade(mended).purse - 5000;
          if (earned !== (won && won.lastHitMs >= v.now() ? prize : 0)) wrongs.push(what + ': paid ' + earned);
          if (what === untouched) {
            const last = back.reports.flatMap(({ report }) => report?.battle ?? []).at(-1)!;
            expect(goesOn(last, sound.report!.battle!), 'the fight goes on').toBe(true);
          }
          if (back.said.length > 1) wrongs.push(what + ': said ' + back.said.length + ' times that it cannot be read');
          for (const { report, plan } of back.reports) {
            const promised = 100 * (report?.window.rewardSilver ?? prize / 100);
            const bad =
              report && !krakenReport(report)
                ? 'the helm refuses a report'
                : promised !== prize
                  ? 'the chart promises ' + promised
                  : unsound(plan, sound.plan);
            if (!bad) continue;
            wrongs.push(what + ': ' + bad);
            break;
          }
        } catch (e) {
          wrongs.push(what + ': ' + String(e));
        }
        if (what === untouched) expect({ wrongs, taken }).toEqual({ wrongs: [], taken: 1 });
      }
      expect(wrongs).toEqual([]);
      expect(taken, 'some values are only unusual').toBeGreaterThan(5);
    },
  );
});

describe('the stocks of a voyage with one wrong value', () => {
  it('open every market, and take an order', { timeout: 120_000 }, () => {
    const now = Date.UTC(2026, 11, 23, 14, 5);
    const town = ports.find((p) => p.town.name === 'Venice')!.town;
    const post = outposts.find((o) => !o.closed)!;
    const store = memoryStore();
    const hold = Object.fromEntries([...Object.keys(outpostLines(post)), 'grain'].map((id) => [id, 4]));
    store.setItem(soloTradeKey, JSON.stringify({ purse: 1e6, hold, markets: {} }));
    const sell = (from: SoloStore, commodity: string, at = now) =>
      soloMarket(from, town, { commodity, side: 'sell', units: 1, epoch: 0, commandId: 'a', minTotal: 0 }, at);
    const provision = (from: SoloStore, at = now) => {
      const commodity = Object.keys(outpostLines(post))[0]!;
      return soloOutpost(from, post, { commodity, units: 1, minTotal: 0 }, at);
    };
    const { lines } = soloMarket(store, town, undefined, now);
    const good = Object.keys(lines!).find((id) => !foods.includes(id))!;
    const buy = { commodity: good, side: 'buy', units: 2, epoch: 0, commandId: 'a', maxTotal: 1e6 } as const;
    soloMarket(store, town, buy, now);
    sell(store, 'grain');
    provision(store);
    const whole = JSON.parse(store.getItem(soloTradeKey)!) as Node;
    const wrongs: string[] = [];
    for (const { what, text } of spoiled(whole, 'markets', 'outposts')) {
      try {
        const damaged = memoryStore();
        damaged.setItem(soloTradeKey, text);
        const { store: mended } = mendSaves(damaged);
        const later = now + 7_200_000;
        const board = soloMarket(mended, town, undefined, later);
        const quotes = Object.keys(board.lines!).map((id) => posted(board, id));
        const provisions = soloOutpost(mended, post, undefined, later);
        quotes.push(...Object.keys(provisions.lines!).map((id) => posted(provisions, id)));
        const natural = (n?: number) => Number.isSafeInteger(n) && n! >= 0;
        const bad = quotes.find((q) => !natural(q?.buy) || !natural(q?.sell));
        if (bad) wrongs.push(what + ': a price of ' + JSON.stringify(bad));
        // A store may now be full, which is a plain refusal.
        const offer = (on: Board, commodity: string) =>
          orderNow(on, { commodity, side: 'sell', units: 1, epoch: 0, commandId: 'a' })!.total;
        const sale = (on: Board, commodity: string, act: () => { receipt?: Receipt }) => {
          if (offer(on, commodity) === null) return;
          const paid = act().receipt?.total ?? NaN;
          // Nobody pays more than for the first unit in an empty store.
          const most = offer({ ...on, stock: { ...on.stock, [commodity]: 0 } }, commodity)!;
          if (!natural(paid) || paid > most) wrongs.push(what + ': paid ' + paid + ', and ' + most + ' is the most');
        };
        sale(board, good, () => sell(mended, good, later));
        sale(provisions, Object.keys(provisions.lines!)[0]!, () => provision(mended, later));
        const { markets, outposts: stores } = readTrade(mended);
        const kept = [board.stock, provisions.stock].flatMap((stock) => Object.values(stock));
        kept.push(...Object.values({ ...markets, ...stores }).map((row) => row.units));
        const short = kept.find((n) => !natural(n));
        if (short !== undefined) wrongs.push(what + ': a stock of ' + short);
      } catch (e) {
        wrongs.push(what + ': ' + String(e));
      }
      if (what === untouched) expect(wrongs).toEqual([]);
    }
    expect(wrongs).toEqual([]);
  });
});

describe('a saved story with one wrong value', () => {
  const noon = Date.UTC(2027, 5, 12, 12);
  const barcelona = ports.find((p) => p.town.name === 'Barcelona')!;
  const ship = shallowRef<Reading>();
  const docked = shallowRef<Town>();
  let stop = () => {};
  beforeEach(() => {
    // The stories load when the page is idle, and here it always is.
    vi.stubGlobal('window', Object.assign(new EventTarget(), { requestIdleCallback: (go: () => void) => go() }));
    ship.value = docked.value = undefined;
  });
  afterEach(() => {
    stop();
    vi.unstubAllGlobals();
  });
  const look = async (utcMs: number, pos = barcelona.town.approach) => {
    const more = { ready: true, phase: 'Daylight', headingRad: 0, speed: 0, range: 9000, epoch: 0, anchored: true };
    ship.value = { ...more, pos, utcMs, nearby: nearestPort(pos) } as Reading;
    await nextTick();
  };

  it('still shows the stories it knows', { timeout: 120_000 }, async () => {
    const quay = barcelona.town.id;
    const state: StoryState = {
      ...emptyStory(),
      count: 3,
      open: { id: 'drifting-boat', at: 'sea', port: quay, x: barcelona.x, z: barcelona.z, until: noon + 1e6 },
      threads: [
        { id: 'swimmer', port: null, place: null, from: noon - 9e6, until: noon - 1, missed: 'fever-quay' },
        { id: 'lamps-2', port: quay, place: null, from: noon - 9e6, until: noon + 9e6, missed: null },
      ],
      done: [['lamps-1', 'copy', 0, noon - 9e6, quay]],
      finds: { delos: noon - 9e6 },
      seaAt: noon - 1,
      quayAt: noon - 1,
    };
    const whole = { state: { seed: 5, state, dress: '1.1.1.0.1.1' } };
    const wrongs: string[] = [];
    for (const { what, text } of spoiled(whole, 'state')) {
      const scope = effectScope();
      stop = () => scope.stop();
      try {
        const damaged = memoryStore();
        damaged.setItem(soloStoryKey, JSON.stringify((JSON.parse(text) as { state?: unknown }).state ?? null));
        const { store } = mendSaves(damaged);
        ship.value = undefined;
        docked.value = barcelona.town;
        const book = scope.run(() =>
          useStories({
            online: false,
            store,
            captain: null,
            settings: memoryStore(),
            reading: () => undefined,
            tell: () => {},
            ship,
            docked,
            busy: () => false,
            water: () => true,
            refetch: () => Promise.resolve(true),
            cargo: () => {},
            standing: () => {},
            fleet: () => 0,
          }),
        )!;
        await look(noon);
        await vi.waitFor(() => expect(book.state.value).toBeDefined(), { interval: 1 });
        for (const [i, where] of [undefined, { x: barcelona.x + 300, z: barcelona.z }].entries()) {
          if (where) docked.value = undefined;
          await look(noon + 2000 * (i + 1), where);
          const { value: call } = book.call;
          if (!where && !(call?.kind === 'meet' && encounterById.has(call.id)))
            wrongs.push(what + ': hides every story');
          const now = readSoloStory(store).state;
          deeds(now);
          for (const thread of now.threads)
            if (/undefined|NaN/.test(whither(thread, noon) + undecided(thread.id, now, noon)))
              wrongs.push(what + ': has no words');
          const { lost } = inspectStory(store.getItem(soloStoryKey));
          if (lost.length) wrongs.push(what + ': is still damaged');
        }
      } catch (e) {
        wrongs.push(what + ': ' + String(e));
      }
      stop();
      if (what === untouched) expect(wrongs).toEqual([]);
    }
    expect(wrongs).toEqual([]);
  });
});

describe('saved callings with one wrong value', () => {
  const noon = Date.UTC(2027, 5, 12, 12);
  const [venice, chioggia] = ['Venice', 'Chioggia'].map((name) => ports.find((p) => p.town.name === name)!.town);
  const record = {
    rev: 3,
    xp: { trader: 24, explorer: 2 },
    traits: ['tight-stowage', 'fair-measure', 'far-sight'],
    regard: { kostas: 1 },
    taken: { 'an-older-paper': noon + 9e6 },
  };
  const paper: Omit<Task, 'work' | 'leg' | 'end' | 'good'> = {
    key: 'a-paper',
    span: 'hop',
    ...{ home: venice!.id, there: chioggia!.id, near: chioggia!.id },
    ...{ km: 20, nearKm: 30, until: noon + 9e6, count: 0, crews: [-7] },
  };
  const home = (work: string) => workById.get(work)!.ends.findIndex((e) => e.to === 'home') as 0 | 1;
  const papers: Task[] = [
    { ...paper, work: 'rope-samples', good: null, leg: 0, end: null },
    { ...paper, work: 'rope-samples', good: null, leg: 1, end: home('rope-samples') },
    { ...paper, work: 'first-cargo', good: 'grain', leg: 0, end: null },
  ];
  beforeEach(() => vi.stubGlobal('window', new EventTarget()));
  afterEach(() => vi.unstubAllGlobals());

  it.each(papers)('cost only what was damaged: $work after $leg legs', async (now) => {
    expect(now.leg).toBeLessThanOrEqual(legsOf(now).length);
    const sound = { record, task: { rev: 5, now }, business: chioggia!.id };
    const wrongs: string[] = [];
    for (const { what, text } of spoiled({ sound }, 'sound')) {
      const scope = effectScope();
      try {
        const damaged = memoryStore();
        damaged.setItem(soloTradeKey, JSON.stringify({ purse: 5000, hold: { wine: 3 }, markets: {} }));
        damaged.setItem(soloCallingKey, JSON.stringify((JSON.parse(text) as { sound?: unknown }).sound ?? null));
        const { store, told } = mendSaves(damaged);
        if (mendSaves(store).told) wrongs.push(what + ': is still damaged');
        const left = readSoloCalling(store);
        const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
        if (what.startsWith('sound.task.') && !(same(left.record, record) && left.business === sound.business))
          wrongs.push(what + ': costs more than the paper');
        if (/^sound\.(record|business)/.test(what) && !same(left.task, sound.task))
          wrongs.push(what + ': costs the paper');
        if (what.startsWith('sound.task.now.') && !left.task.now && !told.includes(': the commission in hand.'))
          wrongs.push(what + ': says ' + told);

        // The cargo needs a good to sell and a second port. The samples need neither.
        const lacks = now.good && /\.(near|good) = null$/.test(what);
        if (lacks && left.task.now) wrongs.push(what + ': keeps a paper that its work cannot use');

        const ship = { pos: venice!.approach, utcMs: noon, nearby: nearestPort(venice!.approach) } as Reading;
        const page = scope.run(() =>
          useCallings({
            online: false,
            live: shallowRef(false),
            captain: null,
            ...{ store, settings: store, tell: () => undefined, firstWork: () => 0 },
            ...{ ship: shallowRef(ship), docked: shallowRef(venice) },
          }),
        )!;
        const hand = page.task.value.now;
        const words: unknown[] = [page.quay.value, page.note.value, page.title.value, page.wanted()];
        if (hand) words.push(workTitle(hand), bring(hand), nextLeg(hand, ship));
        if (/undefined|NaN/.test(JSON.stringify(words))) wrongs.push(what + ': has no words');

        const finish = { action: 'finish', offer: now.key, end: home(now.work) } as const;
        const paid = await page.order(finish);
        const earned = readTrade(store).purse - 5000;
        if (paid ? earned <= 0 || earned > rates.capMinor || earned % 1 : earned)
          wrongs.push(what + ': paid ' + earned);
        if (paid && now.end === null) wrongs.push(what + ': pays for work that was not done');
        if ((await page.order(finish)) || readTrade(store).purse !== 5000 + earned) wrongs.push(what + ': pays twice');
        if (what === untouched) expect(paid).toBe(now.end !== null);
      } catch (e) {
        wrongs.push(what + ': ' + String(e));
      }
      scope.stop();
      if (what === untouched) expect(wrongs).toEqual([]);
    }
    expect(wrongs).toEqual([]);
  });
});
