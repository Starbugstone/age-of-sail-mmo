import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { angleDelta, hullSeparation, type ShipMotionState } from '@aos/contracts';
import { FIXED_STEP_SEC, HULLS, stepShip, VOYAGE_SCALE } from '@aos/sailing-model';
import shipping from '@shared/data/world/mediterranean/shipping.json';
import type { RemoteSample } from '../multiplayer/remoteFleet';
import { Coast, distance, ports } from './geography';
import { hailRange } from './factions';
import { MerchantPilots, alongside, fendOff, soloContact, spaceFleet } from './shipContacts';
import { nearbyContacts, soloTraffic, trafficSample } from './traffic';

const brig = HULLS['hero-merchant']!;
const open = { clearLeg: () => true };
const dt = FIXED_STEP_SEC;
const buf = gunzipSync(
  readFileSync(new URL('../../../../../shared/data/world/mediterranean/shore.bin', import.meta.url)),
);
const coast = new Coast(new Int32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4));
const own = (z = 0, speedMs = 0, headingRad = 0): ShipMotionState => ({
  pos: { x: 0, z },
  headingRad,
  speedMs,
  yawRateRadS: 0,
  grounded: false,
  sails: 'full',
  sailFill: 1,
});
const npc = (z: number, patch: Partial<RemoteSample> = {}): RemoteSample => ({
  x: 0,
  z,
  actorId: -1,
  name: 'West Petrel',
  kind: 'npc',
  hullId: brig.id,
  h: 0,
  v: 4.5,
  moving: true,
  away: false,
  opacity: 1,
  ...patch,
});
function penetration(ship: RemoteSample, owner: ShipMotionState) {
  return hullSeparation(
    { id: 'own', hull: brig, state: owner },
    { id: 'other', hull: HULLS[ship.hullId]!, state: { pos: ship, headingRad: ship.h } },
  ).penetration;
}
function hullGap(a: RemoteSample, b: RemoteSample) {
  const body = (s: RemoteSample) => ({
    id: String(s.actorId),
    hull: HULLS[s.hullId]!,
    state: { pos: s, headingRad: s.h },
  });
  return -hullSeparation(body(a), body(b)).penetration;
}

describe('Mediterranean hull contact', () => {
  it('checks a moving bow at the actual waterline and leaves room to turn and sail away', () => {
    let ship = own(0, 5);
    const moored = npc(70, { v: 0, moving: false });
    const cond = { hull: brig, loadFraction: 0, wind: { speedMs: 8, fromRad: Math.PI / 2 } };
    for (let tick = 0; tick < 160; tick++) {
      const next = stepShip(ship, { sails: 'full', rudder: 0 }, cond, dt);
      ship = soloContact(open, ship, next, brig, [moored]);
      expect(penetration(moored, ship)).toBeLessThanOrEqual(1e-6);
    }
    expect(ship.pos.z).toBeCloseTo(40, 0);
    expect(ship.speedMs).toBe(0);
    for (let tick = 0; tick < 900; tick++) {
      const turning = ship.headingRad < 2;
      const next = stepShip(
        ship,
        { sails: 'furled', rowing: !turning, rudder: turning ? 1 : 0 },
        { ...cond, backOars: turning && alongside(ship, [moored]) },
        dt,
      );
      ship = soloContact(open, ship, next, brig, [moored]);
    }
    expect(distance(ship.pos, moored)).toBeGreaterThan(45);
  });

  it('allows a close beam pass and existing overlap to clear without a shove', () => {
    const before = own(0, 4);
    const next = own(0.5, 4);
    expect(soloContact(open, before, next, brig, [npc(1, { x: 8.5 })])).toBe(next);
    expect(soloContact(open, before, next, brig, [npc(0)])).toBe(next);
    expect(soloContact(open, before, next, brig, [npc(-29)])).toBe(next);
    expect(soloContact(open, before, next, brig, [npc(30.2, { hullId: 'lateen-coaster' })])).toBe(next);
    expect(soloContact(open, before, next, brig, [npc(19.2, { h: Math.PI / 2 })]).speedMs).toBe(0);
  });

  it('scrubs speed on a glancing pass and keeps the remaining way along the hull', () => {
    const moored = npc(24, { x: 7.8, moving: false, v: 0 });
    const state = soloContact(open, own(0, 4), own(0.5, 4), brig, [moored]);
    expect(state.speedMs).toBeGreaterThan(2);
    expect(state.speedMs).toBeLessThan(4);
    expect(state.pos.z).toBeGreaterThan(0.4);
    expect(state.pos.x).toBeLessThan(0);
    expect(penetration(moored, state)).toBeLessThan(0);
  });

  it('catches simultaneous bow motion and cannot use it to shove a ship over the coast', () => {
    const before = own(0, 4);
    const next = own(0.5, 4);
    const arriving = npc(29.95, { h: Math.PI });
    for (const world of [open, { clearLeg: () => false }]) {
      const state = soloContact(world, before, next, brig, [arriving]);
      expect(state.speedMs).toBe(0);
      expect(state.pos.z).toBeGreaterThanOrEqual(0);
      expect(state.pos.z).toBeLessThan(0.01);
    }
    const anchored = { ...before, speedMs: 0, mooredAt: 'Venice' };
    expect(soloContact(open, anchored, anchored, brig, [arriving])).toBe(anchored);
  });

  it('separates a protected berth visually without changing a network sample or moving the owner', () => {
    const me = own();
    const shared = Object.freeze(npc(0, { actorId: 7, kind: 'captain', v: 0, moving: false }));
    const shown = fendOff(open, shared, me, brig);
    expect(penetration(shown, me)).toBeLessThan(0);
    expect(shared.x).toBe(0);
    expect(shared.z).toBe(0);
    expect(me.pos).toEqual({ x: 0, z: 0 });
    const blocked = fendOff({ clearLeg: () => false }, shared, me, brig);
    expect(blocked.x).toBe(0);
    expect(blocked.z).toBe(0);
    expect(blocked.opacity).toBeLessThan(1);
  });

  it('keeps an incoming protected ship on one side from bow to stern', () => {
    const me = own();
    let previous = npc(31);
    for (let z = 31; z > -31; z -= 0.15) {
      const shown = fendOff(open, npc(z, { h: Math.PI }), me, brig);
      expect(penetration(shown, me)).toBeLessThanOrEqual(1e-8);
      expect(shown.x).toBeGreaterThanOrEqual(0);
      expect(distance(previous, shown)).toBeLessThan(2);
      previous = shown;
    }
  });

  it('keeps a broadside crossing on one side without flipping the contact normal', () => {
    const me = own();
    let previous = npc(0, { x: -32 });
    for (let x = -32; x < 32; x += 0.1) {
      const lane = npc(0, { x, h: Math.PI / 2 });
      const shown = fendOff(open, lane, me, brig);
      expect(penetration(shown, me)).toBeLessThanOrEqual(1e-8);
      expect(shown.z).toBeLessThanOrEqual(0);
      expect(distance(previous, shown)).toBeLessThan(2);
      previous = shown;
    }
  });

  it('spaces four captains at a shared spawn without moving any of their plans', () => {
    const owner = { state: own(), hull: brig };
    const peers = [11, 12, 13, 14].map((actorId) =>
      Object.freeze(npc(0, { actorId, kind: 'captain', moving: false, v: 0 })),
    );
    const shown = spaceFleet(open, peers, { owner });
    expect(shown).toEqual(spaceFleet(open, [...peers].reverse(), { owner }).reverse());
    for (const [i, s] of shown.entries()) {
      expect(penetration(s, owner.state)).toBeLessThan(0);
      for (const other of shown.slice(0, i)) expect(penetration(s, { ...own(), pos: other })).toBeLessThan(0);
      expect(peers[i]!.x).toBe(0);
      expect(distance(peers[i]!, s)).toBeLessThan(31);
    }
  });

  it('keeps a new arrival visible when many away captains left at the same berth', () => {
    const owner = { state: own(), hull: brig };
    const moored = Array.from({ length: 24 }, (_, i) =>
      npc(0, { actorId: i + 1, kind: 'captain', moving: false, v: 0, away: true }),
    );
    const arrived = npc(0, { actorId: 99, kind: 'captain', moving: false, v: 0 });
    const underway = npc(160, { actorId: 100, kind: 'captain', away: true });
    const all = [...moored, arrived, underway];
    const drawn = spaceFleet(open, all, { owner });
    expect(drawn).toEqual(spaceFleet(open, [...all].reverse(), { owner }).reverse());
    expect(drawn.find((s) => s.actorId === arrived.actorId)?.opacity).toBe(1);
    expect(drawn.filter((s) => s.away && !s.moving && s.opacity > 0)).toHaveLength(1);
    expect(drawn.at(-1)).toEqual(underway);
    expect(all.every((s) => s.opacity === 1)).toBe(true);
    const list = nearbyContacts(
      owner.state.pos,
      [...all, npc(6001), npc(1, { opacity: 0.1 })],
      (id) => id === arrived.actorId,
    );
    expect(list).toHaveLength(all.length);
    expect(list[0]).toMatchObject({ id: 99, range: 0, hailing: true, away: false });
  });
});

it('gives a captain the title of a calling, and nobody a title that does not exist', () => {
  const titles = ['2.1', '9.9', undefined].map(
    (calling) => nearbyContacts({ x: 0, z: 0 }, [npc(10, { kind: 'captain', calling })], () => false)[0]!.title,
  );
  expect(titles).toEqual(['Scout', undefined, undefined]);
});

describe('merchant lookouts', () => {
  it.each([82689, 5735000 - 82689, 2880000, 5760000])(
    'rounds the Monaco bends and turns at the quay without snapping or cutting the fairway at %i ms',
    (event) => {
      const pilots = new MerchantPilots(coast);
      const plan = { route: 250, slot: 21, startMs: 30000 - event, sampleMs: 0, pace: 120 };
      let previous: RemoteSample | undefined;
      let largest = 0;
      for (let ms = 0; ms <= 30000; ms += 100) {
        const lane = trafficSample(plan, { x: 0, z: 0 }, ms);
        const [ship] = pilots.advance([lane], own(), brig, [], 0.1);
        expect(distance(ship!, lane)).toBe(0);
        if (previous) largest = Math.max(largest, Math.abs(angleDelta(previous.h, ship!.h)));
        if (!ms || ms === 30000) expect(Math.abs(angleDelta(ship!.h, lane.h))).toBeLessThan(0.001);
        previous = ship;
      }
      expect(largest).toBeLessThan(0.031);
    },
  );

  it('leaves room between all four equal-speed Monaco coasters as they clear the breakwater', () => {
    const pilots = new MerchantPilots(coast);
    const reverse = new MerchantPilots(coast);
    const me = { ...own(), pos: { x: -664335, z: 638428 } };
    const origin = { x: 0, z: 0 };
    const sampleMs = 1790950963000;
    // Keep the four replayed ships' relative positions and start them at the channel.
    const replay = [
      [21, 46440],
      [7, 49713],
      [14, 48077],
      [13, 43168],
    ] as const;
    let last: RemoteSample[] = [],
      closest = Infinity,
      biggestStep = 0;
    // At 120% pace the group reaches both bends in the first 45 seconds.
    for (let ms = 0; ms <= 45000; ms += 100) {
      const lanes = replay.map(([slot, elapsed]) =>
        trafficSample({ route: 250, slot, startMs: sampleMs - elapsed, sampleMs, pace: 120 }, origin, sampleMs + ms),
      );
      const ships = pilots.advance(lanes, me, brig, [], 0.1);
      expect(ships).toEqual(reverse.advance([...lanes].reverse(), me, brig, [], 0.1).reverse());
      for (const [i, ship] of ships.entries()) {
        expect(ship).toMatchObject({ actorId: lanes[i]!.actorId, passage: lanes[i]!.passage, opacity: 1 });
        expect(distance(ship, lanes[i]!)).toBeLessThan(35);
        expect(coast.clearLeg(lanes[i]!, ship, 30)).toBe(true);
        if (last[i]) biggestStep = Math.max(biggestStep, distance(last[i], ship));
        for (const other of ships.slice(0, i)) closest = Math.min(closest, hullGap(ship, other));
      }
      last = ships;
    }
    expect(closest).toBeGreaterThan(3);
    expect(biggestStep).toBeLessThan(1);
  });

  it.each(['lateen-coaster', 'hero-merchant'])('separates ten %s hulls even at identical positions', (hullId) => {
    const group = Array.from({ length: 10 }, (_, i) => npc(0, { actorId: -32001 - i, hullId }));
    const shown = new MerchantPilots(open).advance(group, own(-400), brig, [], dt);
    for (const [i, ship] of shown.entries()) {
      expect(ship.opacity).toBe(1);
      expect(distance(ship, group[i]!)).toBeLessThan(35);
      for (const other of shown.slice(0, i)) expect(hullGap(ship, other)).toBeGreaterThan(1);
    }
  });

  it('keeps a local pair in place when a distant group leaves the roster', () => {
    const pilots = new MerchantPilots(open);
    const local = [1, 2].map((id) => npc(0, { actorId: -id, moving: false, v: 0 }));
    const far = [3, 4, 5, 6].map((id) => npc(800, { actorId: -id, moving: false, v: 0 }));
    const before = pilots.advance([...local, ...far], own(-400), brig, [], dt);
    const after = pilots.advance(local, own(-400), brig, [], dt);
    for (const [i, ship] of after.entries()) expect(distance(before[i]!, ship)).toBeLessThan(0.1);
  });

  it('keeps each storm-held ship at its timed hail distance while its drawing makes room', () => {
    const pilots = new MerchantPilots(open);
    const me = own();
    const held = [21, 7, 14, 13].map((slot) =>
      Object.freeze(
        npc(0, {
          actorId: -32001 - slot,
          hullId: 'lateen-coaster',
          x: hailRange - 0.6,
          moving: false,
          v: 0,
        }),
      ),
    );
    const drawn = pilots.advance(held, me, brig, [], dt);
    expect(drawn.some((s) => distance(s, me.pos) > hailRange)).toBe(true);
    const calls = nearbyContacts(me.pos, held, () => false);
    expect(calls.map((c) => c.id)).toEqual([-32022, -32015, -32014, -32008]);
    for (const call of calls) expect(call.range).toBe(hailRange - 0.6);
  });

  it.each([2880000, 5760000])('holds the convoy apart through unloading and reversal at %i ms', (turn) => {
    const pilots = new MerchantPilots(coast);
    const me = { ...own(), pos: { x: -663849, z: 638330 } };
    const start = 1790951400000;
    let last: RemoteSample[] = [],
      jump = 0,
      closest = Infinity;
    for (let ms = 0; ms <= 65000; ms += 100) {
      const lanes = [21, 7, 14, 13].map((slot, i) =>
        trafficSample(
          { route: 250, slot, startMs: start - turn + 50000 + i * 4700, sampleMs: start, pace: 120 },
          { x: 0, z: 0 },
          start + ms,
        ),
      );
      const ships = pilots.advance(lanes, me, brig, [], 0.1);
      for (const [i, ship] of ships.entries()) {
        expect(ship.opacity).toBe(1);
        expect(coast.clearLeg(lanes[i]!, ship, 30)).toBe(true);
        if (last[i]) jump = Math.max(jump, distance(last[i], ship));
        for (const peer of ships.slice(0, i)) closest = Math.min(closest, hullGap(ship, peer));
      }
      last = ships;
    }
    expect(closest).toBeGreaterThan(1);
    expect(jump).toBeLessThan(1.5);
  });

  it('falls into single file when neither side has safe water', () => {
    const pilots = new MerchantPilots({ clearLeg: (_a, b) => Math.abs(b.x) < 2 });
    const group = [0, 8, 16, 24].map((z, i) => npc(z, { actorId: -10 - i, hullId: 'lateen-coaster' }));
    const ships = pilots.advance(group, own(-400), brig, [], dt);
    for (const [i, s] of ships.entries()) {
      expect(s.x).toBe(0);
      expect(s.opacity).toBe(1);
      expect(distance(s, group[i]!)).toBeLessThan(35);
      for (const b of ships.slice(0, i)) expect(hullGap(s, b)).toBeGreaterThan(2);
    }
  });

  it.each([0, 11])('passes a stationary brig %i m off course without moving it or crossing another hull', (x) => {
    const pilots = new MerchantPilots(open);
    const me = { ...own(0, 0, Math.PI / 2), pos: { x, z: 0 } };
    let last: RemoteSample[] = [],
      gap = Infinity,
      step = 0,
      offset = 0;
    for (let i = 0; i < 500; i++) {
      const lanes = [-12, -4, 4, 12].map((dz, j) =>
        npc(-110 + 0.45 * i + dz, { actorId: -32001 - j, hullId: 'lateen-coaster' }),
      );
      const ships = pilots.advance(lanes, me, brig, [], 0.1).map((s) => fendOff(open, s, me, brig));
      for (const [j, s] of ships.entries()) {
        gap = Math.min(gap, -penetration(s, me));
        if (last[j]) step = Math.max(step, distance(s, last[j]));
        offset = Math.max(offset, distance(s, lanes[j]!));
        for (const b of ships.slice(0, j)) gap = Math.min(gap, hullGap(s, b));
      }
      last = ships;
    }
    expect(gap).toBeGreaterThan(1);
    expect(step).toBeLessThan(1);
    expect(offset).toBeLessThan(35);
    expect(me.pos).toEqual({ x, z: 0 });
  });

  it.each([
    [0, 344, 10],
    [1e-6, 344, 10],
    [0.05, 344, 10],
    [0.1, 164, 10],
    [0.2, 164, 10],
    // At first sight the brig is already alongside, with a bank on the near side.
    [1, 74, 30],
    [0.6, 74, 144],
    // Sailing against the convoy, the brig can box a follower in behind the leader.
    [0.2, 254, 10],
    [0.6, 254, 30],
  ] as const)(
    'steers all four Monaco coasters clear of a brig at %s m/s heading %i° at %i Hz',
    (speed, heading, hz) => {
      const pilots = new MerchantPilots(coast);
      const brigCourse = own(0, speed, (heading * Math.PI) / 180);
      const plans = [
        [21, 14440, 118],
        [7, 17713, 120],
        [14, 16077, 119],
        [13, 11168, 117],
      ] as const;
      let last: RemoteSample[] = [],
        gap = Infinity,
        drift = 0,
        opacity = 1,
        step = 0;
      for (let ms = 7000; ms <= 46000; ms += 1000 / hz) {
        // All courses pass the same point as the coasters reach the breakwater.
        const travelled = ((ms - 27000) / 1000) * speed * VOYAGE_SCALE;
        const me = {
          ...brigCourse,
          pos: {
            x: -664219 + travelled * Math.sin(brigCourse.headingRad),
            z: 638474 + travelled * Math.cos(brigCourse.headingRad),
          },
        };
        const lanes = plans.map(([slot, elapsed, pace]) =>
          trafficSample({ route: 250, slot, startMs: -elapsed, sampleMs: 0, pace }, { x: 0, z: 0 }, ms),
        );
        const ships = pilots.advance(lanes, me, brig, [], 1 / hz).map((s) => fendOff(coast, s, me, brig));
        for (const [i, ship] of ships.entries()) {
          gap = Math.min(gap, -penetration(ship, me));
          drift = Math.max(drift, distance(ship, lanes[i]!));
          opacity = Math.min(opacity, ship.opacity);
          if (last[i]) step = Math.max(step, distance(last[i], ship));
          for (const other of ships.slice(0, i)) gap = Math.min(gap, hullGap(ship, other));
          expect(coast.clearLeg(lanes[i]!, ship, 30)).toBe(true);
        }
        last = ships;
      }
      expect(gap).toBeGreaterThan(1);
      expect(drift).toBeLessThan(34.001);
      expect(opacity).toBe(1);
      expect(step).toBeLessThan(15 / hz);
    },
  );

  it('gives way early to a stopped ship, keeps a safe side and rejoins the timed lane', () => {
    const pilots = new MerchantPilots(open);
    const me = own();
    let max = 0;
    for (let tick = 0; tick < 1200; tick++) {
      const lane = npc(-80 + 4.5 * dt * tick);
      const [ship] = pilots.advance([lane], me, brig, [], dt);
      expect(penetration(ship!, me)).toBeLessThan(0);
      expect(ship!.x).toBeGreaterThanOrEqual(0);
      expect(distance(ship!, lane)).toBeLessThan(35);
      max = Math.max(max, ship!.x);
      if (tick === 1199) expect(distance(ship!, lane)).toBeLessThan(0.1);
    }
    expect(max).toBeGreaterThan(10);
  });

  it('checks both sides against shore and sees a shared captain beyond the owner', () => {
    const water = { clearLeg: (_a: { x: number }, b: { x: number }) => b.x <= 0 };
    const pilots = new MerchantPilots(water);
    const remote = npc(0, { actorId: 27, kind: 'captain', v: 0, moving: false });
    for (let tick = 0; tick < 500; tick++) {
      const [ship] = pilots.advance([npc(-75 + 4.5 * dt * tick)], own(-500), brig, [remote], dt);
      expect(ship!.x).toBeLessThanOrEqual(0);
      expect(penetration(ship!, own())).toBeLessThan(0);
    }
  });

  it('avoids oncoming merchants consistently across roster order', () => {
    const left = new MerchantPilots(open);
    const right = new MerchantPilots(open);
    for (let tick = 0; tick <= 450; tick++) {
      const a = npc(-65 + 4.5 * dt * tick);
      const b = npc(-a.z, { h: Math.PI, actorId: -2 });
      const ships = left.advance([a, b], own(-500), brig, [], dt);
      expect(ships).toEqual(right.advance([b, a], own(-500), brig, [], dt).reverse());
      expect(penetration(ships[0]!, { ...own(), pos: ships[1]!, headingRad: ships[1]!.h })).toBeLessThan(0);
    }
  });

  it('slows in a narrow channel and never pushes the owner aside', () => {
    const water = { clearLeg: (_a: { x: number }, b: { x: number }) => Math.abs(b.x) < 2 };
    const pilots = new MerchantPilots(water);
    const me = own();
    let slowest = 4.5;
    for (let tick = 0; tick < 330; tick++) {
      const [ship] = pilots.advance([npc(-75 + 4.5 * dt * tick)], me, brig, [], dt);
      slowest = Math.min(slowest, ship!.v);
      expect(ship!.x).toBe(0);
      expect(penetration(ship!, me)).toBeLessThan(0);
    }
    expect(slowest).toBeLessThan(2);
    expect(me.pos).toEqual({ x: 0, z: 0 });
  });

  it('separates two ships dispatched into the same berth and drops a retired ship’s offset', () => {
    const pilots = new MerchantPilots(open);
    const a = npc(0, { moving: false, v: 0 });
    const b = npc(0, { moving: false, v: 0, actorId: -2 });
    const [one, two] = pilots.advance([a, b], own(-500), brig, [], dt);
    expect(penetration(one!, { ...own(), pos: two! })).toBeLessThan(0);
    const underway = npc(-50);
    expect(pilots.advance([underway], own(), brig, [], dt)[0]!.x).toBeGreaterThan(0);
    pilots.advance([], own(), brig, [], dt);
    expect(pilots.advance([underway], own(-500), brig, [], dt)).toEqual([underway]);
  });

  it('keeps a merchant arriving at the Sète spawn clear through unloading and departure', () => {
    const time = Date.parse('2026-06-15T10:00:50.243Z');
    const port = ports.find((p) => p.town.id === 'gn-2974733')!;
    const me = { ...own(0, 0, port.headingRad), pos: port.town.approach };
    const plan = soloTraffic(me.pos, time)[0]!;
    const sample = (ms: number) => trafficSample(plan, { x: 0, z: 0 }, time + ms);
    const raw = sample(0);
    expect(raw.actorId).toBe(-10017);
    expect(distance(raw, me.pos)).toBeCloseTo(11.37, 2);
    expect(penetration(raw, me)).toBeGreaterThan(0);
    const pilots = new MerchantPilots(coast);
    const [initial] = pilots.advance([raw], me, brig, [], dt);
    expect(distance(initial!, me.pos)).toBeGreaterThan(35);
    for (let tick = 0; tick < 126; tick++) {
      const [frozen] = pilots.advance([raw], me, brig, [], dt);
      expect(distance(frozen!, initial!)).toBeLessThan(0.01);
    }
    let previous = initial!,
      closest = Infinity,
      biggestStep = 0,
      nearestShore = Infinity;
    for (let ms = 100; ms <= 90000; ms += 100) {
      const [ship] = pilots.advance([sample(ms)], me, brig, [], 0.1);
      closest = Math.min(closest, -penetration(ship!, me));
      nearestShore = Math.min(nearestShore, -coast.signedDistance(ship!.x, ship!.z));
      biggestStep = Math.max(biggestStep, distance(previous, ship!));
      previous = ship!;
    }
    expect(closest).toBeGreaterThan(12);
    expect(nearestShore).toBeGreaterThan(30);
    expect(biggestStep).toBeLessThan(0.7);
    expect(distance(previous, sample(90000))).toBeLessThan(0.01);
  });

  it('holds short at a shared berth when both sides are blocked by land', () => {
    const water = { clearLeg: (_a: { x: number }, b: { x: number }) => Math.abs(b.x) < 2 };
    const pilots = new MerchantPilots(water);
    const merchant = { ...npc(0, { moving: false, v: 0 }), berth: { x: 0, z: 0 } };
    const [ship] = pilots.advance([merchant], own(), brig, [], dt);
    expect(ship!.x).toBe(0);
    expect(ship!.z).toBe(-34);
    expect(penetration(ship!, own())).toBeLessThan(0);
  });

  it.each(['Lampedusa', 'Monfalcone'])('uses the navigable channel at an occupied %s berth', (name) => {
    const route = shipping.routes.findIndex((r) => r.from === name);
    const { a, trip } = shipping.routes[route]!;
    const port = ports.find((p) => p.town.id === a)!;
    const me = { ...own(0, 0, port.headingRad), pos: port.town.approach };
    const plan = { route, slot: 0, startMs: 10000 };
    const pilots = new MerchantPilots(coast);
    let previous: RemoteSample | undefined,
      closest = Infinity,
      biggestStep = 0,
      nearestShore = Infinity;
    for (let ms = -27600; ms <= 24000; ms += 200) {
      const lane = trafficSample(plan, { x: 0, z: 0 }, plan.startMs + 2 * trip + ms);
      const [aim] = pilots.advance([lane], me, brig, [], 0.2);
      const ship = fendOff(coast, aim!, me, brig);
      closest = Math.min(closest, -penetration(ship, me));
      nearestShore = Math.min(nearestShore, -coast.signedDistance(ship.x, ship.z));
      if (previous) biggestStep = Math.max(biggestStep, distance(previous, ship));
      previous = ship;
    }
    expect(closest).toBeGreaterThan(6);
    expect(nearestShore).toBeGreaterThan(30);
    expect(biggestStep).toBeLessThan(1.6);
  });

  it('keeps the Venice to Campalto carrier in real navigable water on an occupied fairway', () => {
    const pilots = new MerchantPilots(coast);
    const route = shipping.routes.findIndex((lane) => lane.from === 'Venice' && lane.to === 'Campalto');
    const plan = { route, slot: 1, startMs: 10000 };
    const sample = (ms: number) => trafficSample(plan, { x: 0, z: 0 }, plan.startMs + ms);
    const crossing = sample(35000);
    const me = { ...own(), pos: crossing, headingRad: crossing.h };
    let max = 0,
      closest = -Infinity,
      nearestShore = -Infinity;
    for (let tick = 0; tick < 1800; tick++) {
      const lane = sample(tick * dt * 1000);
      const [ship] = pilots.advance([lane], me, brig, [], dt);
      closest = Math.max(closest, penetration(ship!, me));
      nearestShore = Math.max(nearestShore, coast.signedDistance(ship!.x, ship!.z));
      if (tick % 30 === 0) expect(ship!.passage).toEqual(lane.passage);
      max = Math.max(max, distance(ship!, lane));
    }
    expect(closest).toBeLessThan(0);
    expect(nearestShore).toBeLessThan(-30);
    expect(max).toBeGreaterThan(8);
  });
});
