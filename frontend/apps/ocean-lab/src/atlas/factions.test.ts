import { expect, it, vi } from 'vitest';
import parity from '@shared/data/economy/standing-parity.json';
import { hails } from '@shared/data/world/mediterranean/merchants.json';
import { captainFetch, CAPTAIN_HEADER } from '../account/captainPin';
import { findTowns } from './directory';
import {
  admits,
  allegiance,
  hostile,
  standingStep,
  playerFaction,
  localStanding,
  neutral,
  paidRemaining,
  readSignalReply,
  signalOffers,
  soloSignal,
  waitSeconds,
  type SignalOrder,
} from './factions';
import { challengeTarget, guestMerchantNews, npcReply } from './encounters';
import { requestSignal } from './marketRequest';
import { landFish, quote, soloInventory, soloMarket, soloTradeKey } from './markets';
import { memoryStore } from './soloStore';
import { trafficSample, type Contact } from './traffic';

const now = Date.UTC(2026, 11, 13, 12);
const order: SignalOrder = {
  commandId: 'report-raider-001',
  targetId: -29335,
  action: 'report',
  epoch: 1,
  sequence: 0,
};
function contact(slot: number): Contact {
  const vessel = trafficSample({ route: 229, slot, startMs: 0 }, { x: 0, z: 0 }, now);
  return { ...vessel, kind: 'NPC', id: vessel.actorId, range: 1500, speed: 3, hailing: false };
}
const pirate = contact(22);

it('previews the same faction terms as the server, including the premium and standing limits', () => {
  expect(signalOffers({ ...neutral, reputation: 15 }, 'Pirates', now)).toMatchObject([
    { action: 'report', silverMinor: 300, change: 15 },
  ]);
  expect(signalOffers(neutral, 'Pirates', now)).toMatchObject([
    { action: 'report', silverMinor: 300, change: 15 },
    { action: 'inform', silverMinor: 150, change: -10 },
  ]);
  expect(signalOffers(neutral, 'Merchants', now)).toMatchObject([
    { action: 'warn', silverMinor: 150, change: 10 },
    { action: 'menace', silverMinor: 300, change: -15 },
  ]);
  expect(signalOffers({ ...neutral, reputation: 24 }, 'Merchants', now)[0]).toMatchObject({ silverMinor: 150 });
  expect(signalOffers({ ...neutral, reputation: 99 }, 'Merchants', now)[0]).toMatchObject({
    silverMinor: 500,
    change: 1,
  });
  expect(signalOffers({ ...neutral, reputation: -99 }, 'Pirates', now)[1]).toMatchObject({
    silverMinor: 500,
    change: -1,
  });
});

it('names the same fleet standing steps, signals and rivals as the server', () => {
  for (const { reputation, side, label, signals, rivals } of parity) {
    expect(playerFaction(reputation)).toBe(side);
    expect(standingStep(reputation)).toEqual({ side, label });
    expect(allegiance(reputation)).toBe(label);
    const offers = (['Merchants', 'Pirates'] as const).flatMap((crew) =>
      signalOffers({ ...neutral, reputation }, crew, now).map((offer) => offer.action),
    );
    expect(offers).toEqual(signals);
    expect((['Merchants', 'Pirates'] as const).filter((crew) => hostile(crew, playerFaction(reputation)))).toEqual(
      rivals,
    );
  }
});

it('never carries a fleet from one side straight into the other with one signal', () => {
  for (let reputation = -100; reputation <= 100; reputation++) {
    const before = playerFaction(reputation);
    for (const crew of ['Merchants', 'Pirates'] as const) {
      for (const offer of signalOffers({ ...neutral, reputation }, crew, now)) {
        expect([before, 'Neutral']).toContain(before === 'Neutral' ? 'Neutral' : playerFaction(offer.reputation));
      }
    }
  }
});

it('applies the same access rules to zones and cooperative signals on every side', () => {
  for (const score of [-100, -15, -14, 0, 14, 15, 100]) {
    const flag = playerFaction(score);
    expect(admits('open', flag)).toBe(true);
    expect(admits('piratesOnly', flag)).toBe(score <= -15);
    expect(admits('merchantsOnly', flag)).toBe(score >= 15);
    expect(admits('unknown', flag)).toBe(false);
  }
  const store = memoryStore();
  const trader = contact(20);
  const demand = { ...order, targetId: trader.id, action: 'menace' as const };
  soloSignal(store, demand, [trader], now);
  const warning = { ...demand, action: 'warn' as const, sequence: 1, commandId: 'refused-warning-01' };
  expect(() => soloSignal(store, warning, [trader], now + 180000)).toThrow('unavailable');
  expect(localStanding(store).reputation).toBe(-15);
});

it('denies trade advice in both directions, including direct requests and missing standing', () => {
  for (const ship of [pirate, contact(21)]) {
    const friend = ship.passage!.faction;
    const rival = friend === 'Merchants' ? 'Pirates' : 'Merchants';
    expect(guestMerchantNews(ship, friend)).toBe(friend === 'Merchants');
    expect(guestMerchantNews(ship, rival)).toBe(false);
    expect(guestMerchantNews(ship, undefined)).toBe(false);
    const trip = ship.passage!;
    expect(hails[trip.role as keyof typeof hails]).toContain(npcReply(ship, friend, false, true).slice(1, -1));
    expect(npcReply(ship, friend, true, true)).toContain(friend === 'Pirates' ? trip.home : trip.destination);
    expect(npcReply(ship, undefined, true, true)).toBe('');
    expect(npcReply({ ...ship, range: 1501 }, friend, true, true)).toBe('');
    const reply = npcReply(ship, rival, false, true);
    expect(npcReply(ship, rival, false, false)).not.toMatch(/silver|fire/);
    expect(reply).toMatch(friend === 'Pirates' ? /guild/ : /Thieves|[Pp]irate|Sheer off|black flag/);
    expect(reply).not.toContain(ship.passage!.destination);
    expect(npcReply(ship, rival, true, true)).toBe(reply);
  }
});

it('lets a neutral fleet hear merchants, while pirates turn it away in their own words', () => {
  const trader = contact(21);
  expect(guestMerchantNews(trader, 'Neutral')).toBe(true);
  expect(npcReply(trader, 'Neutral', true, true)).toBe(npcReply(trader, 'Merchants', true, true));
  for (const exposed of [true, false]) {
    const reply = npcReply(pirate, 'Neutral', true, exposed);
    expect(reply).toContain('stranger');
    expect(reply).not.toContain(pirate.passage!.home);
  }
});

it('a neutral captain can take a first solo step in either direction', () => {
  for (const [target, action, reputation] of [
    [pirate, 'inform', -10],
    [contact(20), 'warn', 10],
  ] as const) {
    const store = memoryStore();
    soloSignal(store, { ...order, targetId: target.id, action }, [target], now);
    expect(localStanding(store).reputation).toBe(reputation);
    expect(playerFaction(reputation)).toBe('Neutral');
  }
});

it('armed crews challenge the nearest rival, including the player, and leave allies alone', () => {
  const raider = { ...pirate, x: 0, z: 0, range: 400 };
  const escort = { ...contact(19), x: 500, z: 0, range: 900 };
  const trader = { ...contact(20), x: 200, z: 0 };
  expect(challengeTarget(raider, [escort], 'Merchants')).toBe('you');
  expect(challengeTarget(raider, [escort, trader], 'Merchants')).toBe(trader);
  expect(challengeTarget(raider, [escort], 'Neutral')).toBe('you');
  expect(challengeTarget({ ...escort, range: 400 }, [], 'Neutral')).toBeUndefined();
  expect(challengeTarget({ ...escort, range: 400 }, [], 'Pirates')).toBe('you');
  expect(challengeTarget(raider, [escort], 'Pirates')).toBe(escort);
  expect(challengeTarget(escort, [trader, raider], 'Merchants')).toBe(raider);
  expect(challengeTarget(escort, [trader], 'Pirates')).toBeUndefined();
  expect(challengeTarget(trader, [raider], 'Pirates')).toBeUndefined();
  expect(challengeTarget(raider, [{ ...trader, kind: 'Captain' }], 'Pirates')).toBeUndefined();
});

it('keeps silver, cargo and standing together in old and new saves and never pays a retry twice', ({
  onTestFinished,
}) => {
  // Merchant calls move solo stock with the clock (merchantSupply.ts): pin it and quote from the board.
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 15, 12) });
  onTestFinished(() => void vi.useRealTimers());
  const store = memoryStore();
  landFish(store, 2);
  expect(localStanding(store)).toEqual(neutral);
  const first = soloSignal(store, order, [pirate], now);
  expect(localStanding(store)).toMatchObject({ sequence: 1, reputation: 15, paid: 1 });
  expect(soloInventory(store)).toMatchObject({ purse: 30300, hold: { 'fresh-fish': 2 } });
  const venice = findTowns('Venice')[0]!;
  const board = soloMarket(store, venice);
  const cost = quote(board.lines!.grain!, board.stock.grain!, 'buy', 5)!;
  soloMarket(store, venice, { commodity: 'grain', units: 5, maxTotal: cost, commandId: 'solo', epoch: 0, side: 'buy' });
  expect(soloSignal(store, order, [], now + 240000)).toEqual(first);
  expect(localStanding(store)).toEqual(first.standing);
  expect(soloInventory(store)).toMatchObject({ purse: 30300 - cost, hold: { 'fresh-fish': 2, grain: 5 } });
  expect(() => soloSignal(store, { ...order, action: 'inform' }, [pirate], now)).toThrow('order number');
  expect(() => soloSignal(store, { ...order, commandId: 'second-report-002' }, [pirate], now + 240000)).toThrow(
    'standing changed',
  );
});

it('rounds a guest clock to whole milliseconds so standing can be reopened in the same page', () => {
  const store = memoryStore();
  soloSignal(store, order, [pirate], now + 0.875);
  expect(localStanding(store)).toMatchObject({ appliedAtMs: now, reputation: 15 });
});

it('rejects players, missing or distant targets, forged flags and wrong-faction orders without a write', () => {
  const store = memoryStore();
  for (const bad of [
    { kind: 'Captain' as const },
    { kind: 'Guest' as const },
    { id: 42 },
    { range: 1500.1 },
    { range: NaN },
    { passage: contact(21).passage },
  ]) {
    const target = { ...pirate, ...bad };
    expect(() => soloSignal(store, { ...order, targetId: target.id }, [target], now)).toThrow();
  }
  expect(() => soloSignal(store, order, [], now)).toThrow();
  expect(() => soloSignal(store, order, [pirate], NaN)).toThrow();
  expect(() => soloSignal(store, { ...order, commandId: 'invalid' }, [pirate], now)).toThrow();
  expect(() => soloSignal(store, { ...order, action: 'menace' }, [pirate], now)).toThrow();
  expect(store.getItem(soloTradeKey)).toBeNull();
});

it('limits alternate ships, caps payments per UTC day and preserves the six most recent exchanges', () => {
  const store = memoryStore();
  const sail = (sequence: number, slot: number, ms: number) => {
    const target = contact(slot);
    return soloSignal(
      store,
      { ...order, commandId: 'voyage-report-00' + sequence, sequence, targetId: target.id },
      [target],
      ms,
    );
  };
  const first = sail(0, 22, now);
  expect(waitSeconds(first.standing, pirate.id, now)).toBe(180);
  expect(() => sail(1, 18, now + 29999)).toThrow('flag');
  expect(() => sail(1, 22, now + 179999)).toThrow('flag');
  for (let i = 1; i < 6; i++) sail(i, 22 - i * 4, now + i * 30000);
  expect(paidRemaining(localStanding(store), now + 180000)).toBe(0);
  const capped = sail(6, 22, now + 180000);
  expect(capped.receipt).toMatchObject({ silverMinor: 0, change: 10, reputation: 100 });
  expect(capped.standing.recent).toHaveLength(6);
  expect(() => sail(7, 18, now + 210000)).toThrow('unavailable');
  const tomorrow = Date.UTC(2026, 11, 14);
  expect(paidRemaining(capped.standing, tomorrow)).toBe(6);
  expect(sail(7, 18, tomorrow).receipt).toMatchObject({ silverMinor: 300, change: 0 });
  expect(soloInventory(store).purse).toBe(32100);
});

it('pins reads and writes to the selected captain and requires a matching receipt', async () => {
  const result = soloSignal(memoryStore(), order, [pirate], now);
  const inner = vi.fn<typeof fetch>(async () => Response.json(result));
  vi.stubGlobal('fetch', captainFetch(inner, 12, 'https://maestrale.test'));
  try {
    expect(readSignalReply(await requestSignal()).standing).toEqual(result.standing);
    expect(readSignalReply(await requestSignal(order), order)).toEqual(result);
    for (const [url, options] of inner.mock.calls) {
      expect(url).toBe('/api/v1/movement/factions');
      expect(new Headers(options?.headers).get(CAPTAIN_HEADER)).toBe('12');
    }
    expect(inner.mock.calls[0]?.[1]?.method).toBe('GET');
    expect(inner.mock.calls[1]?.[1]).toMatchObject({ method: 'POST', body: JSON.stringify(order) });
  } finally {
    vi.unstubAllGlobals();
  }
  for (const bad of [
    { targetId: 1 },
    { action: 'warn' },
    { sequence: 2 },
    { silverMinor: 0.5 },
    { commandId: 'someone-else' },
  ]) {
    expect(() => readSignalReply({ ...result, receipt: { ...result.receipt, ...bad } }, order)).toThrow();
  }
  expect(() => readSignalReply({ standing: { ...neutral, paid: 7 } })).toThrow();
});
