import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FrameContext } from '@aos/contracts';
import {
  isDuel,
  isDuelReceipt,
  parseJoinResponse,
  parseSyncResponse,
  SyncClient,
  type Duel,
  type MovementPlan,
  type Volley,
} from '@aos/net-sync';
import { useDuel } from './useDuel';
import { lastImpact, resolvedShots, scoreboard, shotReport, sight } from './helm';
import { framing, type DuelStage } from './scene';
import { createBatteries } from './batteries';
import { createShot } from '../gunnery/broadside';

vi.mock(import('../gunnery/broadside'), () => ({ createShot: vi.fn<typeof createShot>() }));

const t = 1_800_000_000_000;
function plan(actorId: number, x: number, z = 0, h = 0): MovementPlan {
  return {
    v: 1,
    actorId,
    sceneId: 'sea:mediterranean',
    epoch: 3,
    rev: 1,
    t0: t,
    start: { x, z, h, v: 0 },
    legs: [],
    endMs: t,
    end: 'open',
    wind: { rev: 1, fromDeg: 310, kn: 11, sea: 'breeze' },
  };
}
const own = plan(29, 0);
const peer = plan(30, 78);
const duel: Duel = {
  id: 8,
  cursor: 9,
  revision: 1,
  phase: 'fighting',
  outgoing: true,
  opponentId: peer.actorId,
  opponentName: 'Lucia',
  opponentSails: 'furled',
  opponentRowing: false,
  invitedMs: t - 10000,
  expiresMs: t + 20000,
  startMs: t,
  endMs: t + 480000,
  resolvedMs: 0,
  result: '',
  hull: 100,
  opponentHull: 100,
  fired: 0,
  hits: 0,
  reserve: 0,
  pairs: 4,
  side: 'starboard',
  rangeM: 78,
  errorDeg: 0,
  bears: true,
  ready: 3,
  reloadMs: 0,
  canFire: true,
  maxRangeM: 550,
  volleys: [],
};
const round = { station: 1, dueMs: t + 680, x: 74, z: 0, damage: 4 };
const volley: Volley = {
  seq: 1,
  actorId: own.actorId,
  atMs: t,
  from: own.start,
  target: peer.start,
  side: 'starboard',
  rounds: [round, { ...round, station: 2, dueMs: t + 810, damage: 6 }, { ...round, station: 3, dueMs: t + 940 }],
};
const fired: Duel = {
  ...duel,
  cursor: 10,
  revision: 2,
  reserve: 7,
  pairs: 3,
  fired: 3,
  ready: 0,
  reloadMs: 22000,
  canFire: false,
  volleys: [volley],
};
const finished: Duel = { ...fired, cursor: 15, phase: 'finished', result: 'escaped', resolvedMs: t + 30000 };
const answer = { commandId: 'duel-123', serverTimeMs: t + 1, opened: 1, duel: fired };
function posted(options?: RequestInit) {
  if (typeof options?.body !== 'string') throw new Error('Expected a JSON duel order.');
  return JSON.parse(options.body) as { commandId: string; side?: string };
}
afterEach(() => vi.restoreAllMocks());

function batteries() {
  const sound = vi.fn<DuelStage['audio']['impact']>();
  const impact = vi.fn();
  const target = {};
  const opponent = {};
  const rig = createBatteries({
    ship: target,
    origin: { x: 0, z: 0 },
    peer: () => opponent,
    audio: { impact: sound },
    impact,
  } as unknown as DuelStage);
  const guns: ReturnType<typeof createShot>[] = [];
  vi.mocked(createShot).mockImplementation(() => {
    const gun = { setRound: vi.fn(), update: vi.fn(), dispose: vi.fn() };
    guns.push(gun);
    return gun;
  });
  const step = (ms: number, d: Duel) => rig.update({ timeSec: ms / 1000 } as FrameContext, d, t + ms, false, false);
  return { sound, impact, target, rig, step, guns };
}

describe('visible and audible broadsides', () => {
  const incoming = { ...fired, opponentId: volley.actorId };
  const last = {
    ...incoming,
    phase: 'finished',
    result: 'defeat',
    resolvedMs: round.dueMs,
    volleys: [{ ...volley, rounds: [{ ...round, hitX: -3.7, hitZ: 1.6 }, ...volley.rounds.slice(1)] }],
  } satisfies Duel;

  it('shows only the decisive contact once if both the shot and defeat arrive together', () => {
    const { step, sound, impact, target, guns } = batteries();
    step(990, last);
    step(1150, last);
    expect(sound.mock.calls.map(([kind]) => kind)).toEqual(['hit']);
    expect(impact.mock.calls).toEqual([[last.id, volley.seq, round.dueMs]]);
    expect(guns).toHaveLength(1);
    const shot = guns[0]!;
    expect(shot.setRound).toHaveBeenCalledWith(
      expect.objectContaining({
        impactOnly: true,
        contact: { ship: target, x: -3.7, z: 1.6 },
      }),
    );
    const later = batteries();
    later.step(4100, last);
    expect(later.sound).not.toHaveBeenCalled();
  });

  it('silences in-flight splashes, hits and recoil on disengagement', () => {
    const { step, sound, impact, rig, guns } = batteries();
    step(10, incoming);
    const clear = { ...incoming, phase: 'finished', result: 'sheltered', resolvedMs: t + 300 } satisfies Duel;
    step(320, clear);
    step(820, clear);
    expect(sound.mock.calls.map(([kind]) => kind)).toEqual(['fire']);
    expect(impact).not.toHaveBeenCalled();
    expect(rig.roll(0.82)).toBe(0);
    for (const gun of guns) expect(gun.setRound).toHaveBeenLastCalledWith();
  });

  it('lets shelter, a lost lease or the deadline cancel even an exactly simultaneous hit', () => {
    for (const result of ['sheltered', 'disconnected', 'escaped', 'draw'] as const) {
      const d = { ...last, result, endMs: last.resolvedMs };
      const { step, sound } = batteries();
      step(990, d);
      expect(sound).not.toHaveBeenCalled();
      expect(resolvedShots(d.volleys, lastImpact(d))).toHaveLength(0);
    }
    expect(lastImpact({ ...last, result: 'draw' })).toBe(round.dueMs);
  });

  it('keeps the previous bank of smoke and reverses the roll for the opposite side', () => {
    const { step, rig, guns } = batteries();
    const starboard = { ...volley, rounds: [{ ...round, hitX: 3.7, hitZ: 1.6 }] };
    step(0, { ...incoming, volleys: [starboard] });
    const first = rig.roll(0.8);
    expect(first).not.toBe(0);
    const port: Volley = {
      ...volley,
      side: 'port',
      seq: 2,
      atMs: t + 1300,
      rounds: [{ ...round, dueMs: t + 1980, hitX: -3.7, hitZ: 2 }],
    };
    const remainingRoll = rig.roll(2.1);
    step(1300, { ...incoming, volleys: [starboard, port] });
    expect(guns).toHaveLength(2);
    // Both impulses contribute while the first roll is settling.
    expect(rig.roll(2.1) - remainingRoll).toBeCloseTo(-first, 5);
    rig.dispose();
    for (const gun of guns) expect(gun.dispose).toHaveBeenCalledOnce();
  });
});

describe('private duel reports', () => {
  it.each([
    ['invited', true],
    ['countdown', false],
    ['fighting', false],
    ['finished', true],
  ] as const)('handles a reload while the last report is %s', async (phase, leave) => {
    // Exercise both settled and in-flight joins and polls. The unacknowledged
    // request can be the first report of acceptance or the end of the fight.
    for (const last of ['join', 'sync']) {
      for (const inFlight of [true, false]) {
        let now = 0;
        const wake = vi.fn<(fn: () => void, ms: number) => void>();
        const paths: string[] = [];
        const post = async (path: string) => {
          const kind = path.split('/').at(-1);
          paths.push(kind!);
          const latest = phase === 'finished' ? finished : { ...duel, phase };
          const previous = phase === 'finished' ? duel : { ...duel, phase: 'invited' };
          return {
            status: 200,
            body: {
              serverTimeMs: t + now,
              epoch: own.epoch,
              leaseUntilMs: t + now + 50000,
              nextPollMs: 1000,
              plan: own,
              wind: own.wind,
              roster: [],
              duel: kind === last ? latest : previous,
            },
          };
        };
        const client = new SyncClient({ transport: { post }, now: () => now, setTimer: wake, clearTimer: vi.fn() });
        client.join(own.sceneId, 'hero-merchant');
        if (last === 'sync') {
          await Promise.resolve();
          const [poll, ms] = wake.mock.calls[0]!;
          now += ms;
          poll();
        }
        if (!inFlight) await Promise.resolve();
        await client.leave();
        expect(client.state).toBe('stopped');
        expect(client.epoch).toBeNull();
        const expected = last === 'sync' ? ['join', 'sync'] : ['join'];
        expect(paths).toEqual(leave ? [...expected, 'leave'] : expected);
      }
    }
  });

  it('keeps bounded, well-formed rounds and ignores malformed optional reports without losing the helm', () => {
    expect(isDuelReceipt(answer)).toBe(true);
    for (const bad of [
      null,
      { ...duel, hull: 101 },
      { ...duel, phase: 'finished' },
      { ...duel, errorDeg: Infinity },
      { ...duel, opponentSails: 'unknown' },
      { ...duel, opponentRowing: 'no' },
      { ...duel, result: 'spoils' },
      { ...duel, ready: 5 },
      { ...duel, opponentName: 'a'.repeat(65) },
      { ...duel, volleys: Array(5).fill(volley) },
      ...[
        { ...volley, side: 'bow' },
        { ...volley, from: { ...own.start, h: NaN } },
        { ...volley, rounds: [] },
        ...[
          { ...round, station: 0 },
          { ...round, station: 5 },
          { ...round, damage: -1 },
          { ...round, dueMs: t - 1 },
          { ...round, x: null },
          { ...round, hitX: 4 },
          { ...round, hitX: 4, hitZ: NaN },
          { ...round, hitX: 4, hitZ: 1, damage: 0 },
        ].map((r) => ({ ...volley, rounds: [r] })),
      ].map((v) => ({ ...duel, volleys: [v] })),
    ]) {
      expect(isDuel(bad)).toBe(false);
      expect(isDuelReceipt({ ...answer, duel: bad })).toBe(false);
      const sync = parseSyncResponse({
        plan: own,
        wind: own.wind,
        serverTimeMs: t,
        leaseUntilMs: t + 35000,
        nextPollMs: 1000,
        roster: [],
        duel: bad,
      });
      expect(sync.duel).toBeUndefined();
      expect(sync.plan.actorId).toBe(own.actorId);
    }
  });

  it('steers each broadside, warns on a marginal shot and shows the outward course', () => {
    expect(sight(duel, own, peer, t, t)).toMatchObject({
      canFire: true,
      safeAim: true,
      escape: '270°',
      ammo: 40,
      advice: 'On target',
    });
    expect(sight({ ...duel, side: 'port' }, own, plan(30, -100), t, t)).toMatchObject({
      canFire: true,
      safeAim: true,
      escape: '090°',
    });
    const wide = sight({ ...duel, bears: false }, own, plan(30, 100, 26), t, t);
    expect(wide.advice).toBe('Port 15°');
    expect(wide).toMatchObject({ canFire: true, safeAim: false });
    expect(sight(duel, own, plan(30, 100, -45), t, t)).toMatchObject({ canFire: false, advice: 'Starboard 25°' });
    expect(sight(duel, own, plan(30, 560), t, t)).toMatchObject({ canFire: false, advice: 'Close to 550 m' });
    expect(sight(fired, own, peer, t + 1010, t)).toMatchObject({
      canFire: false,
      advice: 'Reloading · 21 s',
      ammo: 37,
    });
  });

  it('holds fire on missing, stale or mismatched plans and at either end of the fight', () => {
    for (const target of [undefined, plan(31, 78)]) expect(sight(duel, own, target, t, t).canFire).toBe(false);
    expect(sight(duel, own, peer, t + 3501, t).canFire).toBe(false);
    expect(sight({ ...duel, phase: 'countdown' }, own, peer, t, t).canFire).toBe(false);
    expect(sight(duel, own, peer, duel.endMs, duel.endMs).canFire).toBe(false);
    expect(sight({ ...duel, pairs: 0 }, own, peer, t, t).canFire).toBe(false);
  });

  it('distinguishes a launch, a miss and an impact from each helm', () => {
    expect(shotReport(volley, 30, t + 600)).toBe('Broadside away');
    expect(shotReport(volley, 29, t + 610)).toBe('Incoming fire');
    expect(shotReport(volley, 30, t + 930)).toBe('Hit · −10…');
    expect(shotReport(volley, 29, t + 900)).toBe('Hull hit · −10…');
    expect(shotReport(volley, 30, t + 940)).toBe('Hit · −14');
    expect(shotReport(volley, 29, t + 980)).toBe('Hull hit · −14');
    const miss = { ...volley, rounds: [{ ...round, damage: 0 }] };
    expect(shotReport(miss, 30, t + 1000)).toBe('Your shots missed');
    expect(shotReport(miss, 29, t + 1000)).toBe('Enemy missed');
  });

  it('releases late server damage and text together as the rendered balls arrive', () => {
    const report = { ...fired, opponentId: 29, hull: 86 };
    const arrivals = new Map<number, number>();
    const render = () => scoreboard(report, t + 1200, t + 1400, arrivals);
    expect(render()).toMatchObject({ own: 100, recent: [{ label: 'Incoming fire', landed: false }] });
    arrivals.set(1, t + 680);
    expect(render()).toMatchObject({ own: 96, recent: [{ label: 'Hull hit · −4…', landed: false }] });
    arrivals.set(1, t + 940);
    expect(render()).toMatchObject({ own: 86, recent: [{ label: 'Hull hit · −14', landed: true }] });
    const lost = scoreboard(report, t + 1200, t + 4000, new Map());
    expect(lost).toMatchObject({ own: 86, recent: [{ label: 'Hull hit · −14', landed: true }] });
  });

  it('announces visible contact and waits for each authoritative damage result', () => {
    const seen = new Map([[1, t + 940]]);
    expect(scoreboard(fired, t + 500, t + 1010, seen)).toMatchObject({
      other: 100,
      recent: [{ label: 'Impact…', landed: false }],
    });
    expect(scoreboard({ ...fired, opponentHull: 90 }, t + 920, t + 1100, seen)).toMatchObject({
      other: 90,
      recent: [{ label: 'Hit · −10…', landed: false }],
    });
    expect(scoreboard({ ...fired, opponentHull: 86 }, t + 1600, t + 1600, seen)).toMatchObject({
      other: 86,
      recent: [{ label: 'Hit · −14', landed: true }],
    });
  });

  it('logs a decisive first or second hit without counting any balls still in flight', () => {
    const late = { ...volley, seq: 2, rounds: [{ ...round, dueMs: t + 2000 }] };
    expect(resolvedShots([volley], t + 679)).toEqual([]);
    for (const [cutoff, damage] of [
      [680, 4],
      [810, 10],
      [940, 14],
    ] as const) {
      const log = resolvedShots([volley, late], t + cutoff);
      expect(log).toHaveLength(1);
      expect(shotReport(log[0]!, 30, t + cutoff)).toBe('Hit · −' + damage);
    }
    expect(volley.rounds).toHaveLength(3);
  });

  it('uses the moving bearing while keeping reloads specific to one side', () => {
    const stale = { ...duel, canFire: false, bears: false, errorDeg: 25 };
    expect(sight(stale, own, peer, t + 130, t)).toMatchObject({
      side: 'starboard',
      canFire: true,
      safeAim: true,
      advice: 'On target',
    });
    expect(sight(stale, own, plan(30, -78, 50), t + 130, t)).toMatchObject({
      side: 'port',
      canFire: false,
      loaded: 0,
      advice: 'Starboard 33°',
    });
  });

  it('keeps the log through a rejoin of the same fight and waits for a new live opponent plan', () => {
    const present = vi.fn();
    const game = useDuel(present);
    game.sync(fired, t, own, peer);
    const join = parseJoinResponse({
      epoch: 4,
      leaseUntilMs: t + 30000,
      nextPollMs: 1000,
      serverTimeMs: t + 1000,
      plan: { ...own, epoch: 4 },
      duel: { ...fired, cursor: 11, volleys: [] },
    });
    game.sync(join.duel, join.serverTimeMs, join.plan);
    expect(present).toHaveBeenCalledTimes(2);
    expect(game.engaged.value).toBe(true);
    expect(game.log.value).toEqual([volley]);
    expect(game.aim(t + 1000)?.advice).toBe('Checking position…');
  });

  it('orders receipts by shared cursor, keeps the newer course and logs a volley only once', () => {
    const game = useDuel(vi.fn());
    game.sync(duel, t, own, peer);
    game.sync(fired, t + 1, own, peer);
    game.sync(duel, t + 50, own, peer);
    expect(game.report.value).toBe(fired);
    game.sync({ ...fired, reloadMs: 21000 }, t + 1000, own, peer);
    game.sync({ ...fired, reloadMs: 21700 }, t + 300, own, peer);
    expect(game.report.value?.reloadMs).toBe(21000);
    expect(game.log.value).toEqual([volley]);
    game.sync(finished, t + 30000, own, peer);
    game.rate(volley.seq, true);
    game.rate(volley.seq, false);
    game.sync(undefined, t + 300000, own);
    expect(game.ratings.value.get(volley.seq)).toBe(false);
    expect(game.show.value).toBe(true);
    game.dismiss();
    expect(game.ratings.value.size).toBe(0);
    expect(game.show.value).toBe(false);
    game.sync({ ...duel, id: 9 }, t + 400000, own, peer);
    expect(game.show.value).toBe(true);
    expect(game.log.value).toEqual([]);
  });

  it('only a manual invitation sends a target and never auto-accepts an offer', async () => {
    const game = useDuel(vi.fn());
    const post = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    game.plan(own);
    await game.invite(30);
    const sent = posted(post.mock.calls[0]?.[1]);
    expect(sent.commandId).toBeTruthy();
    expect(sent).toEqual({ commandId: sent.commandId, epoch: 3, order: 'invite', targetId: 30 });
    game.sync({ ...duel, phase: 'invited', outgoing: false }, t, own, peer);
    await game.order('fire', t);
    await game.order('accept', duel.expiresMs);
    expect(post).toHaveBeenCalledTimes(1);
    expect(game.engaged.value).toBe(false);
  });

  it('replays a lost order without a second charge and refuses stale epochs', async () => {
    const game = useDuel(vi.fn());
    game.sync(duel, t, own, peer);
    const post = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementation(async (_, options) => {
        const cmd = posted(options);
        return Response.json({ ...answer, commandId: cmd.commandId });
      });
    await game.order('fire', t);
    expect(game.failure.value).toContain('Retry');
    await game.order('fire', t + 60);
    await game.order('fire', t + 80);
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[0]?.[1]?.body).toBe(post.mock.calls[1]?.[1]?.body);
    expect(game.report.value).toMatchObject({ fired: 3, pairs: 3, reserve: 7 });
    game.sync(duel, t + 100, { ...own, epoch: 2 }, peer);
    expect(game.report.value?.fired).toBe(3);
    game.plan({ ...own, epoch: 4 });
    expect(game.report.value).toBeUndefined();
    expect(game.log.value).toHaveLength(0);
  });

  it('starts a new order after turning to a different broadside with an unconfirmed fire', async () => {
    const game = useDuel(vi.fn());
    game.sync(duel, t, own, peer);
    const post = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    await game.order('fire', t);
    game.sync({ ...duel, side: 'port' }, t + 1300, own, { ...plan(30, -78), rev: 2 });
    expect(game.failure.value).toBe('');
    await game.order('fire', t + 1300);
    const orders = post.mock.calls.map(([, options]) => posted(options));
    expect(orders.map((order) => order.side)).toEqual(['starboard', 'port']);
    expect(orders[1]?.commandId).not.toBe(orders[0]?.commandId);
  });

  it('discards an old tab’s outstanding receipt after a new lease', async () => {
    const game = useDuel(vi.fn());
    game.sync(duel, t, own, peer);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_, options) => {
      const cmd = posted(options);
      game.plan({ ...own, epoch: 4 });
      return Response.json({ ...answer, commandId: cmd.commandId });
    });
    await game.order('fire', t);
    expect(game.pending.value).toBeUndefined();
    expect(game.report.value).toBeUndefined();
  });

  it('keeps chase zoom bounded and adapts to a portrait or a short screen', () => {
    const wide = framing(78, 1.6, 820),
      phone = framing(78, 390 / 844, 844);
    expect(phone.distance).toBeGreaterThan(wide.distance);
    expect(framing(78, 1.77, 320).distance).toBeGreaterThan(wide.distance);
    expect(framing(700, 1.6, 820).angle).toBeLessThan(wide.angle);
  });
});
