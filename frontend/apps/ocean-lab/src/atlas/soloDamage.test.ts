import { effectScope, nextTick, shallowRef } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShipMotionState } from '@aos/contracts';
import type { KrakenBattle, KrakenReport, MovementPlan } from '@aos/net-sync';
import { FIXED_STEP_SEC } from '@aos/sailing-model';
import type { Town } from './chart';
import { nearestPort, ports } from './geography';
import { openWaters } from './kraken/schedule';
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
const wrong = [null, 0.5, -1, 1e9, 'x', {}, [], undefined];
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
function spoiled(whole: Node, within: string) {
  const damaged = [...places(whole)]
    .filter(([part]) => part === within)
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
      now: () => now,
      ship: () => ship,
      tick(place: Place, drawn = true) {
        now += FIXED_STEP_SEC * 1000;
        const b = battle();
        ship = sea.step(ship, { ...ship, ...(b && place(b)) });
        if (drawn) sea.frame(now, false);
      },
      fire() {
        const b = battle();
        if (!b?.canFire || !sea.fighting) return;
        sea.order({ commandId: 'a-command', epoch: 1, id: b.id, revision: b.revision, order: 'fire' }, now);
      },
      async board() {
        for (let i = 0; i < 20 && !sea.fighting; i++) {
          now += 1100;
          sea.frame(now, false);
          await new Promise((done) => setTimeout(done));
        }
      },
    };
  }
  const run = (v: ReturnType<typeof sail>, seconds: number, place: Place) => {
    for (let i = 0; i < seconds / FIXED_STEP_SEC; i++) {
      // A frame for every fourth step, as on a slow machine, to keep this test short. The captain orders by
      // what the last frame showed, so never between two of them.
      const drawn = i % 4 === 0;
      v.tick(place, drawn);
      if (drawn) v.fire();
    }
  };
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
  const moments: [string, Place, (v: ReturnType<typeof sail>) => boolean][] = [
    ['a broadside in the air', standOff, (v) => v.battle()!.fired > 3 && v.battle()!.hits === 3],
    ['his arm across her deck', inReach, (v) => v.battle()!.gripMs > 0],
  ];

  it.each(moments)('is repaired or refused, or goes on: %s', { timeout: 120_000 }, async (_, place, reached) => {
    const { v, store } = await hunted();
    for (let i = 0; i < 30 * 300 && !reached(v); i++) {
      v.tick(place);
      if (place === standOff) v.fire();
    }
    expect(reached(v)).toBe(true);
    v.sea.keep(v.now());
    const whole = JSON.parse(store.getItem(soloTradeKey)!) as Node;
    (whole.kraken as Node).rests = { 1: start - 1 };
    const sound = v.reports.at(-1)!;

    const wrongs: string[] = [];
    let taken = 0;
    for (const { what, text } of spoiled(whole, 'kraken')) {
      try {
        const damaged = memoryStore();
        damaged.setItem(soloTradeKey, text);
        const { store: mended } = mendSaves(damaged);
        const back = sail(mended, v.now(), v.ship().pos);
        await back.board();
        const same = readKraken(mended).hunt?.window.startsMs === first.startsMs && !back.said.length;
        if (same) taken++;
        // A hunt that was refused gives way to a new one, which needs no minute.
        run(back, same ? 60 : 3, place);
        const won = back.reports.find(({ report }) => report?.battle?.result === 'victory')?.report?.battle;
        if (readTrade(mended).purse !== 5000 && !(won && won.lastHitMs >= v.now()))
          wrongs.push(what + ': won without a hit');
        if (what === untouched) {
          const { fired, hull } = back.reports.flatMap(({ report }) => report?.battle ?? []).at(-1)!;
          const before = sound.report!.battle!;
          expect(place === standOff ? fired > before.fired : hull < before.hull, 'the minute goes on').toBe(true);
        }
        if (back.said.length > 1) wrongs.push(what + ': said ' + back.said.length + ' times that it cannot be read');
        for (const { report, plan } of back.reports) {
          const like = sound.report!;
          const bad =
            unsound(plan, sound.plan) ??
            (report && (unsound(report.window, like.window) ?? unsound(report.battle, like.battle)));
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
            ship,
            docked,
            busy: () => false,
            water: () => true,
            refetch: () => Promise.resolve(true),
            cargo: () => {},
            standing: () => {},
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
