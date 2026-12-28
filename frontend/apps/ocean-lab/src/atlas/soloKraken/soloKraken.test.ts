import { beforeEach, describe, expect, it, vi } from 'vitest';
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
import rules from '@shared/data/pve/kraken-online.json';
import { readSoloLog } from '../captainLog/soloLog';
import { openWaters } from '../kraken/schedule';
import { soloTradeKey } from '../markets';
import { helmReading } from '../onlineKraken/helm';
import { huntPrize } from '../onlineKraken/huntPrize';
import { useKraken } from '../onlineKraken/useKraken';
import { mendSaves } from '../soloMend';
import { memoryStore, type SoloStore } from '../soloStore';
import { soloKraken } from './index';
import { readKraken } from './save';

const start = Date.UTC(2026, 11, 23, 14, 5);
const guns = ['gun-4-1', 'gun-6-2', 'gun-4-3'];
const [first, second] = openWaters(start) as [
  ReturnType<typeof openWaters>[number],
  ReturnType<typeof openWaters>[number],
];
type Save = { purse: number; hold: Record<string, number>; cost: { hold: Record<string, number | null> } };
const saved = (store: SoloStore) => JSON.parse(store.getItem(soloTradeKey)!) as Save;

function voyage(store: SoloStore, at: { x: number; z: number }, now = start) {
  /** `meanwhile` is another tab, right after this one has read the save. */
  const world = { now, ashore: false, meanwhile: undefined as (() => void) | undefined };
  let ship: ShipMotionState = {
    pos: at,
    headingRad: 0,
    speedMs: 0,
    yawRateRadS: 0,
    sails: 'furled',
    sailFill: 0,
    grounded: false,
  };
  const told: { report: KrakenReport | undefined; at: number; plan: MovementPlan }[] = [];
  const stage = vi.fn();
  const cargo = vi.fn();
  const say = vi.fn<(text: string) => void>();
  const refitted = vi.fn<(refits: readonly string[]) => void>();
  const sea = soloKraken({
    store,
    refitted,
    motion: () => {
      const { meanwhile } = world;
      world.meanwhile = undefined;
      meanwhile?.();
      return ship;
    },
    report: (report, at, plan) => told.push({ report, at, plan }),
    stage,
    cargo,
    place: vi.fn(),
    say,
  });
  const battle = () => told.at(-1)?.report?.battle;
  function tick(place?: (b: KrakenBattle | undefined) => Partial<ShipMotionState>) {
    world.now += FIXED_STEP_SEC * 1000;
    ship = sea.step(ship, { ...ship, ...place?.(battle()) });
    sea.frame(world.now, world.ashore);
  }
  let commands = 0;
  function order(action: KrakenAction, b = battle()!) {
    const command = { commandId: 'order-' + ++commands, epoch: 1, id: b.id, revision: b.revision, order: action };
    return sea.order(command, world.now);
  }
  function run(seconds: number, place?: Parameters<typeof tick>[0]) {
    for (let i = 0; i < Math.round(seconds / FIXED_STEP_SEC); i++) tick(place);
    return battle();
  }
  async function engage() {
    await vi.waitFor(() => {
      run(1.1);
      expect(sea.fighting).toBe(true);
    });
    run(0.1);
    return battle()!;
  }
  return { world, sea, told, stage, cargo, say, refitted, battle, tick, run, order, engage, ship: () => ship };
}
/** Beam on and out of reach of every blow, on the side of him that faces the middle of the ground. */
function standOff(b: KrakenBattle | undefined) {
  if (!b) return {};
  const { x, z } = b.pass;
  const inward = Math.atan2(first.x - x, first.z - z);
  const pos = { x: x + 100 * Math.sin(inward), z: z + 100 * Math.cos(inward) };
  return { pos, headingRad: inward + Math.PI / 2, speedMs: 0 };
}
const inReach = (b: KrakenBattle | undefined) => (b ? { pos: { x: b.pass.targetX, z: b.pass.targetZ } } : {});

const receipts = (items: readonly string[]) =>
  items.map((item) => ({ item, commandId: 'fitted-before-' + item, port: 'venice', total: 1 }));
/** What the yard writes for these guns, from any tab. */
function fit(store: SoloStore, items: readonly string[]) {
  store.setItem(soloTradeKey, JSON.stringify({ ...saved(store), shipyard: receipts(items) }));
}
function laden(fitted = guns): SoloStore {
  const store = memoryStore();
  store.setItem(
    soloTradeKey,
    JSON.stringify({
      purse: 5000,
      hold: { powder: 9, shot: 8, wine: 3 },
      markets: {},
      cost: { hold: { powder: 900, shot: 400, wine: 60 }, entrepot: {} },
      shipyard: receipts(fitted),
    }),
  );
  return store;
}
function win(v: ReturnType<typeof voyage>) {
  for (let i = 0; i < 30 * 700 && v.battle()?.status === 'fighting' && !v.battle()?.result; i++) {
    v.tick(standOff);
    if (v.battle()?.canFire) v.order('fire');
  }
  return v.battle()!;
}

let store: SoloStore;
beforeEach(() => {
  store = laden();
});

describe('the Kraken of a solo voyage', () => {
  it('marks both on the chart, the nearest first, and says so once', () => {
    const v = voyage(store, { x: second.x + 9000, z: second.z });
    v.run(5);
    expect(v.told).toHaveLength(1);
    const { report } = v.told[0]!;
    expect(krakenReport(report)).toMatchObject({ window: { name: second.name }, others: [{ name: first.name }] });
    expect(v.sea.fighting).toBe(false);
    v.world.now = second.endsMs;
    v.run(1.1);
    expect(v.told).toHaveLength(2);
  });

  it('starts the hunt inside the ring only, and reports it as the server does', async () => {
    const v = voyage(store, { x: first.x + 730, z: first.z });
    v.run(1.1);
    await import('./hunt');
    v.run(3);
    expect(v.sea.fighting).toBe(false);
    v.world.ashore = true;
    v.run(2, () => ({ pos: { x: first.x + 700, z: first.z } }));
    expect(v.sea.fighting).toBe(false);
    v.world.ashore = false;
    const b = await v.engage();
    const { report, plan, at } = v.told.at(-1)!;
    expect(krakenReport(report)).toEqual({ ...report, others: undefined, waiting: undefined });
    expect(b).toMatchObject({ id: first.startsMs, status: 'fighting', hull: 100, kits: 3, strength: 182, pairs: 8 });
    expect(Math.hypot(b.pass.x - first.x, b.pass.z - first.z)).toBeLessThan(708);
    expect(helmReading(b, report!.window, plan, at, at)).toMatchObject({
      ammo: 80,
      left: 100,
      advice: /Turn|Underwater/,
    });
  });

  it('opens one keg and one crate for ten rounds, in the same write as the shot', async () => {
    const v = voyage(store, first);
    await v.engage();
    while (!v.battle()?.canFire) v.tick(standOff);
    v.cargo.mockClear();
    const write = vi.spyOn(store, 'setItem');
    const receipt = v.order('fire');
    expect(isKrakenReceipt(receipt)).toBe(true);
    expect(receipt).toMatchObject({ opened: 1, battle: { fired: 3, reserve: 7, pairs: 7, canFire: false } });
    expect(receipt.salvo.map((s) => s.damage)).toEqual([4, 6, 4]);
    expect(write).toHaveBeenCalledTimes(1);
    expect(v.cargo).toHaveBeenCalledTimes(1);
    expect(saved(store)).toMatchObject({
      purse: 5000,
      hold: { powder: 8, shot: 7, wine: 3 },
      cost: { hold: { powder: 800, shot: 350, wine: 60 } },
    });
    expect(() => v.order('fire', { ...v.battle()!, revision: 1 })).toThrow('moved on');
    v.run(3, standOff);
    expect(v.battle()).toMatchObject({ hits: 3, strength: 168 });
    v.run(20, standOff);
    while (!v.battle()?.canFire) v.tick(standOff);
    expect(v.order('fire')).toMatchObject({ opened: 0 });
    expect(saved(store).hold).toEqual({ powder: 8, shot: 7, wine: 3 });
  });

  it('fires nothing when the shot cannot be saved', async () => {
    const v = voyage(store, first);
    await v.engage();
    while (!v.battle()?.canFire) v.tick(standOff);
    const before = saved(store);
    const full = vi.spyOn(store, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    expect(() => v.order('fire')).toThrow('Full');
    full.mockRestore();
    expect(saved(store)).toEqual(before);
    v.run(0.3, standOff);
    expect(v.battle()).toMatchObject({ fired: 0, reserve: 0, pairs: 8, canFire: true });
    expect(v.order('fire').battle).toMatchObject({ fired: 3, reserve: 7, pairs: 7 });
  });

  it('pays a win once, writes it in the log, rests, and rises again', async () => {
    const v = voyage(store, first);
    await v.engage();
    const b = win(v);
    expect(b).toMatchObject({ result: 'victory', status: 'fighting', shareMinor: 12000, strength: 0 });
    expect(huntPrize(b)!.reward!.gains).toMatchObject([{ kind: 'silver', what: '+120 silver' }]);
    expect(saved(store).purse).toBe(17000);
    expect(readSoloLog(store).counters).toMatchObject({ kraken: 1 });
    expect(readKraken(store).hunt).toBeUndefined();
    v.run(3);
    expect(v.told.at(-1)?.report?.window.name).toBe(second.name);

    const again = voyage(store, first, v.world.now);
    again.run(5);
    expect(again.sea.fighting).toBe(false);
    expect(saved(store).purse).toBe(17000);
    again.world.now += rules.restMs;
    const next = await again.engage();
    expect(next).toMatchObject({ hull: 100, strength: 182 });
    // A new id, so the helm that was dismissed after the last hunt opens again.
    expect(next.id).toBeGreaterThan(b.id);
    expect(next.id).toBe(again.told.at(-1)?.report?.window.startsMs);
  });

  it('holds the prize back until it is saved', async () => {
    const v = voyage(store, first);
    await v.engage();
    const write = store.setItem;
    let full = false;
    store.setItem = (key, value) => {
      if (full && !value.includes('"hunt"')) throw new DOMException('Full', 'QuotaExceededError');
      write(key, value);
    };
    full = true;
    for (let i = 0; i < 30 * 700 && v.sea.fighting; i++) {
      v.tick(standOff);
      if (v.battle()?.canFire && v.sea.fighting) v.order('fire');
    }
    v.run(3);
    expect(v.battle()?.result).toBe('');
    expect(saved(store).purse).toBe(5000);
    full = false;
    v.tick();
    v.run(1.1);
    expect(saved(store).purse).toBe(17000);
    expect(v.told.some(({ report }) => report?.battle?.result === 'victory')).toBe(true);
  });

  it('takes up the same fight after a reload: no fresh hull, no lost cargo, no second prize', async () => {
    const v = voyage(store, first);
    await v.engage();
    while (!v.battle()?.canFire) v.tick(standOff);
    v.order('fire');
    v.run(14, inReach);
    const hurt = v.battle()!;
    expect(hurt).toMatchObject({ hull: 75, strength: 168, reserve: 7, pairs: 7, lastLoss: 25 });
    expect(hurt.lastBlowMs).toBe(hurt.pass.impactMs);
    const closed = JSON.stringify(saved(store));

    const back = voyage(store, v.ship().pos, v.world.now + 60000);
    const b = await back.engage();
    expect(b).toMatchObject({ id: hurt.id, hull: 75, kits: 3, strength: 168, fired: 3, reserve: 7, pairs: 7 });
    expect(b.wave).toBe(hurt.wave);
    expect(saved(store).hold).toEqual((JSON.parse(closed) as Save).hold);
    // The clock stood still while the game was closed.
    expect(b.endMs - hurt.endMs).toBeGreaterThan(55000);
    // Dismiss the page again on the winning shot: only the first settles.
    win(back);
    expect(saved(store).purse).toBe(17000);
  });

  it('is fought in one tab: the last to take it up', async () => {
    const one = voyage(store, first);
    await one.engage();
    const two = voyage(store, first, one.world.now);
    await two.engage();
    while (!one.battle()?.canFire) one.tick(standOff);
    expect(() => one.order('fire')).toThrow('over');
    one.run(30, standOff);
    expect(one.sea.fighting, 'and it does not take it back').toBe(false);
    expect(one.battle()).toBeUndefined();
    win(two);
    expect(saved(store).purse).toBe(17000);
    one.run(3);
    expect(one.sea.fighting).toBe(false);
    expect(saved(store).purse).toBe(17000);
  });

  it('shows no defeat in a tab that has lost the hunt just before the blow that would sink her', async () => {
    const one = voyage(store, first);
    await one.engage();
    const doomed = ({ hull, pass }: KrakenBattle) =>
      !pass.resolved && hull <= pass.damage && one.world.now > pass.impactMs - 1500;
    while (!doomed(one.battle()!)) one.tick(inReach);
    const { hull } = one.battle()!;
    expect(hull).toBeGreaterThan(0);
    const two = voyage(store, one.ship().pos, one.world.now);
    await two.engage();
    // Nothing was saved since the warning, so the first tab learns of it with the blow.
    while (one.sea.fighting) one.tick(inReach);
    one.run(3, inReach);
    expect(one.told.every(({ report }) => !report?.battle?.result && report?.battle?.status !== 'sunk')).toBe(true);
    expect(one.stage.mock.calls.every(([report]) => !(report as KrakenReport | undefined)?.battle?.result)).toBe(true);
    expect(one.say).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Another tab has taken over'));
    expect(two.battle()).toMatchObject({ hull, status: 'fighting' });
  });

  /** One tab fights, a second takes the hunt over, and the first has noticed. */
  async function handedOver() {
    const one = voyage(store, first);
    await one.engage();
    const two = voyage(store, first, one.world.now);
    await two.engage();
    one.run(30, standOff);
    expect(one.sea.fighting).toBe(false);
    return { one, two };
  }
  it.each([
    [
      'sails out of the ring and in again',
      (v: ReturnType<typeof voyage>) => {
        v.run(1.1, () => ({ pos: { x: first.x + 800, z: first.z } }));
        v.run(1.1, () => ({ pos: { x: first.x, z: first.z } }));
      },
    ],
    [
      'comes back to the tab',
      (v: ReturnType<typeof voyage>) => {
        v.sea.shown(v.world.now);
        v.run(1.1);
      },
    ],
  ])('goes on in the first tab once the captain %s', async (_, act) => {
    const { one, two } = await handedOver();
    while (!two.battle()?.canFire) two.tick(standOff);
    two.order('fire');
    act(one);
    expect(one.sea.fighting).toBe(true);
    one.run(0.1);
    expect(one.battle(), 'as the other tab left it').toMatchObject({ fired: 3, reserve: 7, pairs: 7 });
    two.run(30, standOff);
    expect(two.sea.fighting).toBe(false);
    expect(two.say).toHaveBeenCalledOnce();
    win(one);
    expect(saved(store).purse).toBe(17000);
    expect(one.say).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Another tab has taken over'));
  });

  it('comes back at once in a tab that was hidden while another took over', async () => {
    const one = voyage(store, first);
    await one.engage();
    const two = voyage(store, first, one.world.now);
    await two.engage();
    one.sea.shown(one.world.now);
    one.run(1.1);
    one.run(30, standOff);
    expect(one.sea.fighting).toBe(true);
    expect(one.say).not.toHaveBeenCalled();
  });

  it('is not ended by a page that opens where another tab sailed away', async () => {
    const { two } = await handedOver();
    const before = JSON.stringify(readKraken(store).hunt);
    const far = voyage(store, { x: first.x + 3000, z: first.z }, two.world.now);
    // Its first looks fetch the rules, and a later one would take the hunt up.
    for (let i = 0; i < 5; i++) {
      far.run(1.1);
      await new Promise((done) => setTimeout(done));
    }
    expect(far.sea.fighting).toBe(false);
    expect(JSON.stringify(readKraken(store).hunt)).toBe(before);
    win(two);
    expect(saved(store).purse).toBe(17000);
  });

  it('says that a hunt left in the save cannot be read, and lets another begin', async () => {
    const v = voyage(store, first);
    await v.engage();
    const save = JSON.parse(store.getItem(soloTradeKey)!) as { kraken: { hunt: { battle: Record<string, unknown> } } };
    save.kraken.hunt.battle.course = {};
    store.setItem(soloTradeKey, JSON.stringify(save));
    const back = voyage(store, first, v.world.now);
    expect(await back.engage()).toMatchObject({ hull: 100, strength: 182 });
    expect(back.say).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('could not be read'));
  });

  it('clears an unreadable hunt also when the tab that had it cannot be read', async () => {
    const v = voyage(store, first);
    await v.engage();
    const save = JSON.parse(store.getItem(soloTradeKey)!) as { kraken: { hunt: { battle: object } } };
    Object.assign(save.kraken.hunt, { helm: {} });
    Object.assign(save.kraken.hunt.battle, { course: {} });
    store.setItem(soloTradeKey, JSON.stringify(save));
    const back = voyage(mendSaves(store).store, first, v.world.now);
    await import('./hunt');
    for (let i = 0; i < 10; i++) {
      back.run(1.1);
      await new Promise((done) => setTimeout(done));
    }
    expect(back.sea.fighting).toBe(true);
    expect(back.say.mock.calls.length).toBeLessThan(2);
  });

  /** A hunt in its second pass, saved with a broadside in the air. */
  async function salvo() {
    const v = voyage(store, first);
    await v.engage();
    while (v.battle()!.wave < 2 || !v.battle()?.canFire) v.tick(standOff);
    v.order('fire');
    return v;
  }
  it('takes up a saved fight only when every number in it can be read', async () => {
    const v = await salvo();
    const { SoloHunt } = await import('./hunt');
    const taken = (change?: (battle: Record<string, unknown>) => void) => {
      const saved = structuredClone(readKraken(store).hunt!);
      change?.(saved.battle);
      return SoloHunt.resume(store, saved, guns, v.ship(), v.world.now);
    };
    expect(taken()).toBeDefined();
    const missed: string[] = [];
    const visit = (node: object, path: string[]) => {
      for (const [key, value] of Object.entries(node) as [string, unknown][]) {
        const at = [...path, key];
        if (typeof value === 'object' && value) visit(value, at);
        if (typeof value !== 'number') continue;
        for (const bad of [null, 'x']) {
          // Both are written as null until the first hit and the first blow.
          if (bad === null && ['lastHit', 'lastBlow'].includes(key)) continue;
          const change = (battle: Record<string, unknown>) => {
            const parent = path.reduce((o, k) => o[k] as Record<string, unknown>, battle);
            parent[key] = bad;
          };
          if (taken(change)) missed.push(at.join('.') + ' = ' + bad);
        }
      }
    };
    visit(readKraken(store).hunt!.battle, []);
    expect(missed).toEqual([]);
  });

  it.each(['x', null])('pays nothing for a saved shot whose damage is %s', async (damage) => {
    const v = await salvo();
    const save = JSON.parse(store.getItem(soloTradeKey)!) as { kraken: { hunt: { battle: { _salvo: object[] } } } };
    Object.assign(save.kraken.hunt.battle._salvo[1]!, { damage });
    store.setItem(soloTradeKey, JSON.stringify(save));
    const back = voyage(store, v.ship().pos, v.world.now);
    await back.engage();
    back.run(10, standOff);
    expect(saved(store).purse).toBe(5000);
    expect(back.battle()).toMatchObject({ strength: 182, result: '' });
  });

  it('loads a pair of guns that was fitted since the hunt was saved', async () => {
    store = laden(guns.slice(0, 1));
    const v = voyage(store, first);
    await v.engage();
    fit(store, guns);
    const back = voyage(store, v.ship().pos, v.world.now);
    await back.engage();
    while (!back.battle()?.canFire) back.tick(standOff);
    expect(back.order('fire').salvo).toHaveLength(3);
  });

  it('knows the guns that another tab fitted, and leaves them unloaded once they have fired', async () => {
    store = laden(guns.slice(0, 1));
    const one = voyage(store, first);
    await one.engage();
    fit(store, guns);
    const two = voyage(store, one.ship().pos, one.world.now);
    await two.engage();
    while (!two.battle()?.canFire) two.tick(standOff);
    expect(two.order('fire').salvo).toHaveLength(3);
    // Back and forth between the tabs, faster than a gun is loaded.
    for (const tab of [one, two]) {
      tab.world.now = two.world.now;
      tab.sea.shown(tab.world.now);
      tab.run(1.1);
      expect(tab.sea.fighting).toBe(true);
    }
    const { port, starboard } = readKraken(store).hunt!.battle.guns.reload;
    expect([port, starboard].map((side) => side.filter((until) => until > 0).length).sort()).toEqual([0, 3]);
    expect(one.refitted).toHaveBeenLastCalledWith(guns);
    expect(one.cargo.mock.invocationCallOrder.at(-1), 'and then their weight').toBeGreaterThan(
      one.refitted.mock.invocationCallOrder.at(-1)!,
    );
  });

  it('fights with the guns aboard, whatever the saved fight says of them', async () => {
    const v = voyage(store, first);
    await v.engage();
    const save = JSON.parse(store.getItem(soloTradeKey)!) as { kraken: { hunt: { battle: { guns: object } } } };
    Object.assign(save.kraken.hunt.battle.guns, { fitted: [] });
    store.setItem(soloTradeKey, JSON.stringify(save));
    const back = voyage(store, v.ship().pos, v.world.now);
    await back.engage();
    back.run(0.3, standOff);
    expect(back.battle()).toMatchObject({ id: first.startsMs, ready: 3 });
  });

  it('does not bring back a hunt that another tab was paid for in the same moment', async () => {
    const other = voyage(store, { x: first.x + 1500, z: first.z });
    // Close enough to fetch the rules.
    for (let i = 0; i < 5; i++) {
      other.run(1.1);
      await new Promise((done) => setTimeout(done));
    }
    const v = voyage(store, first);
    await v.engage();
    other.world.now = v.world.now;
    other.world.meanwhile = () => void win(v);
    other.run(1.1, () => ({ pos: { x: first.x, z: first.z } }));
    expect(other.world.meanwhile, 'the other tab won in between').toBeUndefined();
    expect(saved(store).purse).toBe(17000);
    expect(readKraken(store).hunt).toBeUndefined();
    expect(other.sea.fighting).toBe(false);
  });

  it('may be taken back until the window ends, though none begins in the last 20 seconds', async () => {
    const one = voyage(store, first, first.endsMs - 60_000);
    await one.engage();
    const two = voyage(store, first, one.world.now);
    await two.engage();
    one.run(30, standOff);
    expect(one.sea.fighting).toBe(false);
    one.world.now = first.endsMs - 10_000;
    one.sea.shown(one.world.now);
    one.run(1.1, standOff);
    expect(one.sea.fighting).toBe(true);

    store = laden();
    const late = voyage(store, first, first.endsMs - 15_000);
    for (let i = 0; i < 5; i++) {
      late.run(1.1);
      await new Promise((done) => setTimeout(done));
    }
    expect(late.sea.fighting).toBe(false);
  });

  it('pays a prize that waited for room, also after the clock was set back', async () => {
    const v = voyage(store, first);
    await v.engage();
    const write = store.setItem;
    store.setItem = (key, value) => {
      if (!value.includes('"hunt"')) throw new DOMException('Full', 'QuotaExceededError');
      write(key, value);
    };
    for (let i = 0; i < 30 * 700 && v.sea.fighting; i++) {
      v.tick(standOff);
      if (v.battle()?.canFire && v.sea.fighting) v.order('fire');
    }
    expect(saved(store).purse).toBe(5000);
    store.setItem = write;
    v.world.now -= 600_000;
    v.run(1.1);
    expect(saved(store).purse).toBe(17000);
  });

  it('fires one salvo, not two, when two tabs resume the same moment', async () => {
    const v = voyage(store, first);
    await v.engage();
    while (!v.battle()?.canFire) v.tick(standOff);
    const tabs = [voyage(store, v.ship().pos, v.world.now), voyage(store, v.ship().pos, v.world.now)];
    for (const tab of tabs) await tab.engage();
    for (const tab of tabs) while (!tab.battle()?.canFire) tab.tick(standOff);
    const fired = tabs.filter((tab) => {
      try {
        return !!tab.order('fire');
      } catch {
        return false;
      }
    });
    expect(fired).toHaveLength(1);
    expect(saved(store).hold).toEqual({ powder: 8, shot: 7, wine: 3 });
    for (const tab of tabs) tab.run(4, standOff);
    expect(readKraken(store).hunt?.battle).toMatchObject({ guns: { fired: 3, hits: 3 } });
  });

  it('does not begin again in a tab that slept through the hunt and its prize', async () => {
    const idle = voyage(store, { x: first.x + 5000, z: first.z });
    idle.run(3);
    const v = voyage(store, first);
    await v.engage();
    win(v);
    expect(saved(store).purse).toBe(17000);
    idle.world.now = v.world.now;
    // The first look fetches the rules, and a later one would begin.
    for (let i = 0; i < 5; i++) {
      idle.run(1.1, () => ({ pos: { x: first.x, z: first.z } }));
      await new Promise((done) => setTimeout(done));
    }
    expect(idle.sea.fighting).toBe(false);
    expect(saved(store).purse).toBe(17000);
  });

  it('clears the helm of a tab that slept until the hunt was over and no Kraken was up', async () => {
    store.setItem(soloTradeKey, JSON.stringify({ ...saved(store), kraken: { rests: { 1: second.endsMs } } }));
    const one = voyage(store, first);
    await one.engage();
    const two = voyage(store, first, one.world.now);
    await two.engage();
    win(two);
    expect(saved(store).purse).toBe(17000);
    one.world.now = two.world.now;
    one.sea.shown(one.world.now);
    one.run(1.1);
    expect(one.sea.fighting).toBe(false);
    expect(one.told.at(-1)!.report).toBeUndefined();
  });

  it('goes on in a second tab that sails into it, with the hull and the powder as they stand', async () => {
    const other = voyage(store, { x: first.x + 5000, z: first.z });
    other.run(3);
    const v = voyage(store, first);
    await v.engage();
    while (!v.battle()?.canFire) v.tick(standOff);
    v.order('fire');
    v.run(14, inReach);
    other.world.now = v.world.now;
    other.tick(() => ({ pos: v.ship().pos }));
    expect(await other.engage()).toMatchObject({ id: v.battle()!.id, hull: 75, fired: 3, reserve: 7, pairs: 7 });
  });

  it('writes the prize and the deed together', async () => {
    const v = voyage(store, first);
    await v.engage();
    const write = store.setItem;
    let full = true;
    store.setItem = (key, value) => {
      if (full && key !== soloTradeKey) throw new DOMException('Full', 'QuotaExceededError');
      write(key, value);
    };
    for (let i = 0; i < 30 * 700 && v.sea.fighting; i++) {
      v.tick(standOff);
      if (v.battle()?.canFire && v.sea.fighting) v.order('fire');
    }
    v.run(3);
    expect([saved(store).purse, readSoloLog(store).counters.kraken]).toEqual([5000, undefined]);
    full = false;
    v.run(1.1);
    expect([saved(store).purse, readSoloLog(store).counters.kraken]).toEqual([17000, 1]);
  });

  it('leaves a sunk captain everything but the prize', async () => {
    const v = voyage(store, first);
    await v.engage();
    const before = saved(store);
    for (let i = 0; i < 30 * 700 && v.battle()?.status === 'fighting'; i++) v.tick(inReach);
    expect(v.battle()).toMatchObject({ status: 'sunk', result: 'defeat', hull: 0, shareMinor: 0 });
    expect(saved(store)).toMatchObject({ purse: before.purse, hold: before.hold });
    expect(v.sea.fighting).toBe(false);
    v.tick(() => ({ speedMs: 4 }));
    expect(v.ship().speedMs).toBe(4);
    expect(readKraken(store).hunt).toBeUndefined();
  });

  it('ends at the ring without a prize, and at the time limit', async () => {
    const v = voyage(store, first);
    await v.engage();
    v.tick(() => ({ pos: { x: first.x + 721, z: first.z } }));
    expect(v.battle()).toMatchObject({ status: 'withdrawn', result: '', shareMinor: 0 });
    expect(saved(store).purse).toBe(5000);
    v.world.now += rules.restMs;
    const slow = voyage(laden(), first);
    await slow.engage();
    slow.run(rules.maxFightMs / 1000, standOff);
    expect(slow.battle()).toMatchObject({ result: 'expired', shareMinor: 0 });
  });

  it('forgets a hunt he left, or one it cannot read, and lets the captain sail on', () => {
    const save = JSON.parse(store.getItem(soloTradeKey)!) as Record<string, unknown>;
    const window = { ...first, startsMs: first.startsMs };
    const hunt = { kraken: 0, window, limitSec: 720, reserve: 0, battle: { guns: {} } };
    store.setItem(soloTradeKey, JSON.stringify({ ...save, kraken: { hunt } }));
    const v = voyage(store, { x: 0, z: 0 }, first.endsMs + 1);
    v.run(3);
    expect(readKraken(store).hunt).toBeUndefined();
    expect(v.told.at(-1)?.report?.others).toHaveLength(1);
    expect(saved(store).purse).toBe(5000);
  });

  it('answers the helm without a server', async () => {
    const v = voyage(store, first);
    const fetched = vi.spyOn(globalThis, 'fetch');
    const shot = vi.fn();
    const helm = useKraken(shot, (order) => v.sea.order(order, v.world.now));
    const follow = () => {
      const { report, at, plan } = v.told.at(-1)!;
      helm.sync(report, at, plan);
    };
    await v.engage();
    while (!v.battle()?.canFire) v.tick(standOff);
    follow();
    await helm.order('repair');
    expect(helm.failure.value).toBe('Repairs held. No kit spent.');
    await helm.order('fire');
    expect(helm.failure.value).toBe('');
    expect(shot).toHaveBeenCalledOnce();
    expect(helm.battle.value).toMatchObject({ fired: 3, reserve: 7 });
    v.run(0.5, standOff);
    follow();
    expect(helm.battle.value?.cursor).toBe(v.battle()!.cursor);
    expect(fetched).not.toHaveBeenCalled();
  });

  it('has guns to bring: an unarmed brig is told so', async () => {
    const v = voyage(laden([]), first);
    const b = await v.engage();
    expect(b).toMatchObject({ ready: 0, reloadMs: -1, canFire: false });
  });
});
