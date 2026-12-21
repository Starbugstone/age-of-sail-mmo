import { afterEach, describe, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { CameraRig } from '../../cameraRig';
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
import { PatrolFleet } from './patrol';
import { nearbyContacts } from '../traffic';
import { lastImpact, resolvedShots, scoreboard, shotReport, sight } from './helm';
import { duelScene, framing, type DuelStage } from './scene';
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
  const ally = {};
  const rig = createBatteries({
    ship: target,
    origin: { x: 0, z: 0 },
    peer: (id: number) => (id === -2188 ? ally : opponent),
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
  return { sound, impact, target, opponent, ally, rig, step, guns };
}

describe('patrols on the shipping lanes', () => {
  const escort = {
    id: -2188,
    name: 'Salt Rose',
    sails: 'reefed',
    rowing: false,
    plan: plan(-2188, -150),
    hullId: 'lateen-coaster',
    gunPairs: 1,
  } as const;
  const pirate = plan(-2195, 150);
  const npc = {
    role: 'pirate',
    tactic: 'broadside',
    origin: { x: 0, z: 0 },
    leashM: 900,
    escapeRangeM: 1100,
    plan: pirate,
    hullId: 'three-mast-trader',
    gunPairs: 3,
    reloadMs: 0,
    warningMs: 3100,
    escort,
  } as const;
  const d: Duel = { ...duel, npc, opponentId: pirate.actorId, opponentName: 'Cursed Fang' };
  it('accepts a wounded start and a fatal hit, and still reads earlier temporary fights', () => {
    expect(isDuel(d)).toBe(true);
    const battle = { ...d, hull: 23, npc: { ...npc, startHull: 35 } };
    expect(isDuel(battle)).toBe(true);
    const fatal = {
      ...battle,
      hull: 0,
      volleys: [
        {
          ...fired.volleys[0]!,
          actorId: pirate.actorId,
          rounds: fired.volleys[0]!.rounds.map((r) => ({ ...r, damage: 15 })),
        },
      ],
    };
    expect(scoreboard(fatal, t + 1200, t + 1400, new Map()).own).toBe(35);
    expect(isDuel({ ...battle, phase: 'finished', result: 'defeat', hull: 0, resolvedMs: t + 30000 })).toBe(true);
    expect(isDuel({ ...battle, hull: 36 })).toBe(false);
    for (const startHull of [null, 34, 101, 41.5, '35']) {
      expect(isDuel({ ...battle, npc: { ...npc, startHull } })).toBe(false);
    }
  });
  it('distinguishes a withdrawal from a fatal hit at the same instant', () => {
    const victory: Duel = {
      ...d,
      phase: 'finished',
      npc: { ...npc, tactic: 'retreat' },
      result: 'victory',
      opponentHull: 30,
      endMs: volley.rounds[1]!.dueMs,
      resolvedMs: volley.rounds[1]!.dueMs,
      volleys: [volley],
    };
    // Both completing the withdrawal and crossing an escape limit end a
    // chase before the server resolves a simultaneous round.
    for (const endMs of [victory.resolvedMs, victory.resolvedMs + 1000]) {
      const { sound, step } = batteries();
      const retired = { ...victory, endMs };
      step(900, retired);
      expect(sound).not.toHaveBeenCalled();
      expect(resolvedShots([volley], lastImpact(retired))[0]?.rounds).toEqual([round]);
    }
    const sunk = { ...victory, endMs: victory.resolvedMs + 1000, opponentHull: 0 };
    const { sound, step } = batteries();
    step(900, sunk);
    expect(sound.mock.calls.map(([kind]) => kind)).toEqual(['hit']);
    expect(resolvedShots([volley], lastImpact(sunk))[0]?.rounds).toEqual(volley.rounds.slice(0, 2));
  });
  it.each([-1, 1])('holds the whole patrol in portrait after slow frames, orbit direction %i', (direction) => {
    const width = 390,
      height = 844;
    vi.stubGlobal('innerWidth', width);
    vi.stubGlobal('innerHeight', height);
    const engine = new NullEngine({
      renderWidth: width,
      renderHeight: height,
      textureSize: 512,
      deterministicLockstep: false,
      lockstepMaxSteps: 4,
    });
    const rig = new CameraRig(new Scene(engine), { addEventListener() {} } as unknown as HTMLCanvasElement);
    const { camera } = rig;
    const ship = { x: 0, z: 0 };
    const battle = duelScene({ origin: ship } as DuelStage, rig);
    try {
      rig.zoom = 0.19;
      rig.update(0, 0, 0, 0, 0);
      battle.report(d, t);
      let widest = 0;
      // The server carries a 26 m ship around us at 7 m/s. The renderer
      // delivers a frame every 1.5 s, with local simulation capped at 0.2 s.
      for (let i = 0; i <= 20; ++i) {
        const bearing = Math.PI / 2 + (direction * i * 1.5 * 7) / 164;
        const x = Math.sin(bearing),
          z = Math.cos(bearing);
        battle.frame(0.2, ship, 0, 0, { x: 164 * x, z: 164 * z }, t + 1500 * i);
        if (i < 10) continue;
        const m = camera.getViewMatrix(true).multiply(camera.getProjectionMatrix(true));
        for (const end of [-13, 13]) {
          const point = Vector3.TransformCoordinates(new Vector3(164 * x + end * z, 2, 164 * z - end * x), m);
          widest = Math.max(widest, Math.abs(point.x));
        }
      }
      expect(widest).toBeLessThan(0.95);
    } finally {
      battle.dispose();
      engine.dispose();
      vi.unstubAllGlobals();
    }
  });
  const cover = {
    ...volley,
    actorId: escort.id,
    from: escort.plan.start,
    target: pirate.start,
    rounds: [{ ...round, hitX: -2, hitZ: 4 }],
  };
  it('only accepts separate, correctly armed private ships on the same sea', () => {
    expect(isDuel({ ...d, volleys: [cover] })).toBe(true);
    expect(isDuel({ ...d, phase: 'invited' })).toBe(false);
    expect(isDuel({ ...d, npc: undefined })).toBe(false);
    expect(isDuel({ ...d, opponentId: 30 })).toBe(false);
    for (const bad of [
      { plan: { ...pirate, actorId: -9 } },
      { plan: { ...pirate, sceneId: 'elsewhere' } },
      { plan: { ...pirate, legs: [{}] } },
      { role: 'escort' },
      { gunPairs: 6 },
      { hullId: 'constructor' },
      { escapeRangeM: 0 },
      { warningMs: -2 },
      { escort: { ...escort, gunPairs: 2 } },
      { escort: { ...escort, id: pirate.actorId, plan: pirate } },
    ])
      expect(isDuel({ ...d, npc: { ...npc, ...bad } })).toBe(false);
    expect(isDuel({ ...d, volleys: [{ ...cover, actorId: -7 }] })).toBe(false);
    expect(isDuel({ ...duel, volleys: [cover] })).toBe(false);
  });
  it('uses the current ship lease for toll and threat receipts and ignores late replies', () => {
    const show = vi.fn();
    const game = useDuel(show);
    game.plan(own);
    const receipt = { duel: d, appliedAtMs: t };
    game.pursuit(own.epoch - 1, receipt);
    game.pursuit(own.epoch, { ...receipt, duel });
    expect(game.report.value).toBeUndefined();
    game.pursuit(own.epoch, receipt);
    expect(game.aim(t)).toMatchObject({
      canFire: true,
      range: 150,
      patrol: { aiming: true, heading: '270°', metres: 900 },
    });
    game.sync({ ...d, cursor: 10, phase: 'finished', result: 'escaped' }, t + 20, own);
    game.pursuit(own.epoch, receipt);
    expect(game.report.value?.result).toBe('escaped');
    expect(game.engaged.value).toBe(false);
  });
  it('guides an unarmed merchant out by either boundary and suppresses stale warnings', () => {
    const merchant = { ...d, maxRangeM: 0, ready: 0, canFire: false };
    const a = sight(merchant, plan(29, 0, 500), pirate, t + 1000, t);
    expect(a).toMatchObject({
      advice: 'No guns',
      canFire: false,
      patrol: { heading: '000°', metres: 400, tactic: 'Pirate turning to fire · 3 s' },
    });
    const b = sight(merchant, own, plan(-2195, -1050), t, t);
    expect(b.patrol).toMatchObject({ heading: '090°', metres: 50 });
    expect(sight(d, own, pirate, t + 4000, t).patrol).toMatchObject({ stale: true, aiming: false });
    expect(sight({ ...d, npc: { ...npc, tactic: 'retreat' } }, own, pirate, t, t).patrol?.aiming).toBe(false);
  });
  it('calls for oars on an escape course into the wind, including across north', () => {
    const astern = plan(-2195, 0, -160);
    const wind = { windFromRad: (355 * Math.PI) / 180, noGoHalfAngleRad: Math.PI / 5 };
    const unarmed = { ...d, maxRangeM: 0, ready: 0, canFire: false };
    const game = useDuel(() => {});
    game.sync({ ...unarmed, npc: { ...npc, plan: astern } }, t, own);
    expect(game.aim(t, wind)?.patrol).toMatchObject({ heading: '000°', metres: 900, oars: true });
    expect(game.aim(t, { ...wind, windFromRad: Math.PI / 2 })?.patrol).toMatchObject({
      heading: '000°',
      metres: 900,
      oars: false,
    });
    // At the outer edge, assess the radial course rather than the enemy bearing.
    const outward = sight(d, plan(29, 0, 500), pirate, t, t, wind);
    expect(outward.patrol).toMatchObject({ heading: '000°', metres: 400, oars: true });
  });
  it('distinguishes a loaded enemy still turning from one with guns bearing', () => {
    const ready = { ...d, npc: { ...npc, warningMs: 0 } };
    const chasing = plan(-2195, 150, 0, (3 * Math.PI) / 2);
    expect(sight(ready, own, chasing, t, t).patrol).toMatchObject({
      aiming: true,
      tactic: 'Pirate turning to fire',
    });
    expect(sight(ready, own, pirate, t, t).patrol?.tactic).toBe('Enemy guns trained');
  });
  it('replaces the scheduled hull, keeps an off-roster escort, then hands back without duplicates', () => {
    const ships = new PatrolFleet();
    ships.update(d, t);
    const active = ships.place([], t);
    const route = { ...active[0]!, x: 370, duel: undefined };
    expect(active.map((s) => s.actorId)).toEqual([pirate.actorId, escort.id]);
    expect(ships.place([route], t + 100)).toEqual(active);
    expect(route.x).toBe(370);
    ships.update({ ...d, phase: 'finished', result: 'escaped' }, t + 200);
    expect(ships.place([route], t + 1000)[0]).toMatchObject({ x: 150, opacity: 1 });
    expect(ships.place([route], t + 5700)[0]!.opacity).toBe(0);
    expect(ships.place([route], t + 9000)).toEqual([route]);
    expect(ships.wanted).toHaveLength(0);
  });
  it('retains the identity of a withdrawn escort for the log while releasing its berth', () => {
    const ships = new PatrolFleet();
    ships.update(d, t);
    const contacts = nearbyContacts(own.start, ships.place([], t), () => false);
    expect(sight(d, own, pirate, t, t).patrol?.escort).toEqual({ metres: 150, heading: '270°' });
    expect(contacts.find((c) => c.id === escort.id)).toMatchObject({ patrol: 'ally', passage: undefined });
    expect(contacts.find((c) => c.id === pirate.actorId)).toMatchObject({ patrol: 'pirate', passage: undefined });
    const withdrawn = { ...d, npc: { ...npc, escort: { ...escort, withdrawn: true } }, volleys: [cover] };
    expect(isDuel(withdrawn)).toBe(true);
    expect(sight(withdrawn, own, pirate, t, t).patrol?.escort).toBeUndefined();
    ships.update(withdrawn, t + 100);
    ships.update(withdrawn, t + 5000);
    expect(ships.place([], t + 8700).map((s) => s.actorId)).toEqual([pirate.actorId]);
    ships.update(withdrawn, t + 9000);
    expect(ships.wanted).toHaveLength(1);
    expect(scoreboard(withdrawn, t + 1000, t + 1000, new Map([[1, t + 1000]])).recent[0]?.label).toBe(
      'Escort hit · −4',
    );
  });
  it('opens the enemy warning before the first shot, even during the head start', () => {
    const count = { ...d, phase: 'countdown' as const, startMs: t + 15000, npc: { ...npc, warningMs: 15000 } };
    expect(sight(count, own, pirate, t, t).patrol).toMatchObject({
      aiming: false,
      tactic: 'Escort coming to your aid',
    });
    const lined = { ...count, npc: { ...npc, warningMs: 4300 } };
    expect(sight(lined, own, pirate, t + 11500, t + 10700)).toMatchObject({
      canFire: false,
      patrol: { aiming: true, tactic: 'Enemy guns trained · 4 s' },
    });
  });
  it('fires from the escort at the pirate without rolling the player or borrowing a player gun', () => {
    const { rig, step, opponent, ally, target, guns } = batteries();
    const incoming = { ...d, volleys: [cover] };
    step(0, incoming);
    expect(vi.mocked(createShot).mock.calls.at(-1)?.[1]).toBe(ally);
    expect(guns[0]!.setRound).toHaveBeenCalledWith(
      expect.objectContaining({ contact: { ship: opponent, x: -2, z: 4 } }),
    );
    step(850, incoming);
    expect(rig.roll(0.9)).toBe(0);
    const result = scoreboard({ ...incoming, opponentHull: 96 }, t + 1000, t + 1000, new Map([[1, t + 1000]]));
    expect(result).toMatchObject({ own: 100, other: 96, recent: [{ incoming: false, label: 'Escort hit · −4' }] });
    step(1000, { ...d, volleys: [{ ...volley, seq: 2, rounds: [{ ...round, dueMs: t + 1300 }] }] });
    expect(vi.mocked(createShot).mock.calls.at(-1)?.[1]).toBe(target);
    expect(guns).toHaveLength(2);
    rig.dispose();
  });
});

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
