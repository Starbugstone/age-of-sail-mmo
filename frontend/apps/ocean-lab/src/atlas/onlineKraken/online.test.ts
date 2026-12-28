import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isKrakenReceipt,
  krakenReport,
  parseSyncResponse,
  type KrakenBattle,
  type KrakenReceipt,
  type KrakenReport,
  type MovementPlan,
} from '@aos/net-sync';
import { helmReading, outcome, strikeCall } from './helm';
import { huntPrize } from './huntPrize';
import { SharedStage } from './stage';
import { approachingHunt, heldMotion, sharedSea, type SharedSea } from './scene';
import { useKraken } from './useKraken';

const start = 1_800_000_000_000;
const ship = { pos: { x: 0, z: 0 }, headingRad: 0 };
const plan: MovementPlan = {
  v: 1,
  actorId: 7,
  sceneId: 'sea:mediterranean',
  epoch: 9,
  rev: 1,
  t0: start,
  start: { x: 0, z: 0, h: 0, v: 0 },
  legs: [],
  endMs: start,
  end: 'open',
  wind: { rev: 100, fromDeg: 60, kn: 8, sea: 'breeze' },
};
const area = {
  name: 'Ionian Sea',
  x: 0,
  z: 0,
  radiusM: 720,
  startsMs: start,
  endsMs: start + 3600000,
  maxParticipants: 4,
  rewardSilver: 120,
  rewardPerExtraSilver: 30,
};
const far = { ...area, name: 'Gulf of Lion', x: 900000 };
const pass: KrakenBattle['pass'] = {
  kind: 'grab',
  x: 42,
  z: 0,
  bearing: Math.PI / 2,
  targetX: 10.36,
  targetZ: -4.72,
  radiusM: 15,
  damage: 18,
  startsMs: start,
  warnMs: start + 8450,
  impactMs: start + 17450,
  exposedMs: start + 3650,
  diveMs: start + 23200,
  nextMs: start + 28000,
  pace: 1,
  furious: false,
  resolved: false,
  brokenMs: 0,
};
const battle: KrakenBattle = {
  id: start,
  cursor: 1,
  revision: 1,
  startMs: start,
  endMs: start + 720000,
  resolvedMs: 0,
  wave: 1,
  pass,
  strength: 182,
  lastHitMs: 0,
  ships: [{ actorId: 7, hull: 100, hits: 0, status: 'fighting' }],
  result: '',
  shareMinor: 0,
  status: 'fighting',
  hull: 100,
  kits: 3,
  braceUntilMs: 0,
  repairMs: 0,
  gripMs: 0,
  lastBlowMs: 0,
  lastLoss: 0,
  hits: 0,
  fired: 0,
  reserve: 0,
  pairs: 4,
  roundsPerPair: 10,
  protected: false,
  side: 'starboard',
  reloadMs: 0,
  ready: 3,
  canFire: true,
  canBrace: true,
  canRepair: false,
};
const report: KrakenReport = { window: area, battle, pollMs: 1000 };
const receipt: KrakenReceipt = {
  serverTimeMs: start + 10000,
  commandId: 'command',
  opened: 1,
  battle: { ...battle, revision: 2, cursor: 2, fired: 3, reserve: 7, pairs: 3, canFire: false },
  salvo: [
    { station: 1, damage: 4, dueMs: start + 10400 },
    { station: 2, damage: 6, dueMs: start + 10530 },
    { station: 3, damage: 4, dueMs: start + 10660 },
  ],
};

afterEach(() => vi.restoreAllMocks());

describe('shared Kraken reports', () => {
  it('keeps the movement plan when dropping an invalid event', () => {
    expect(krakenReport(report)).toMatchObject(report);
    const bad = { ...report, battle: { ...battle, pass: { ...pass, impactMs: pass.warnMs } } };
    const sync = parseSyncResponse({
      plan,
      serverTimeMs: start,
      leaseUntilMs: start + 35000,
      nextPollMs: 1000,
      wind: plan.wind,
      roster: [],
      kraken: bad,
    });
    expect(sync.plan.actorId).toBe(7);
    expect(sync.kraken).toBeUndefined();
    expect(krakenReport({ ...report, window: { ...area, maxParticipants: 13 } })).toBeUndefined();
    expect(krakenReport({ window: area, others: [far] })).toMatchObject({ window: area, others: [far] });
    expect(krakenReport({ window: area, others: [{ ...far, endsMs: 0 }] })).toBeUndefined();
    expect(krakenReport({ ...report, battle: { ...battle, id: start - 1 } })).toBeUndefined();
    expect(krakenReport({ ...report, battle: { ...battle, ships: Array(5).fill(battle.ships[0]) } })).toBeUndefined();
    expect(isKrakenReceipt(receipt)).toBe(true);
    expect(isKrakenReceipt({ ...receipt, salvo: [{ station: 6, damage: 4, dueMs: start }] })).toBe(false);
  });

  it('shows the warning at the committed time and asks for a brace only when it will cover impact', () => {
    const read = (t: number, b = battle) => helmReading(b, area, plan, start + t, start + t);
    expect(read(8449).urgent).toBe(false);
    expect(read(8450)).toMatchObject({ urgent: true, brace: false, heading: '000°', escape: '720 m on 000°' });
    expect(read(12450).brace).toBe(false);
    expect(read(12750).brace).toBe(false);
    expect(read(12751).status).toContain('Brace now');
    expect(read(17450)).toMatchObject({ status: 'Grab · Resolving impact', brace: false });
    expect(read(3649)).toMatchObject({ canFire: false, advice: 'Underwater' });
    expect(read(3650)).toMatchObject({ canFire: true, advice: 'Fire starboard' });
    expect(read(23100).canFire).toBe(false); // The last ball would land after the dive.
    expect(read(23200)).toMatchObject({ canFire: false, advice: 'Underwater' });
    expect(read(12500, { ...battle, braceUntilMs: pass.impactMs + 1 }).status).toContain('Braced');
    expect(read(12500, { ...battle, protected: true }).urgent).toBe(false);
    expect(read(12500, { ...battle, pass: { ...pass, brokenMs: start + 12000 } }).status).toBe('Grip broken');
    const won = { ...battle, result: 'victory', shareMinor: 3400 } as const;
    expect(huntPrize(won)!.reward).toMatchObject({ key: 'hunt:' + battle.id, gains: [{ what: '+34 silver' }] });
    expect(huntPrize({ ...won, status: 'sunk' })!.title).toContain('picked up the crew');
    for (const nothing of [battle, { ...won, shareMinor: 0 }, { ...won, status: 'withdrawn' } as const])
      expect(huntPrize(nothing)).toBeUndefined();
    expect(outcome({ ...won, shareMinor: 0 })).toContain('No share');
    expect(outcome({ ...battle, status: 'withdrawn' })).toContain('No share');
  });

  it('waits for the server result at the deadline without offering orders or showing zero seconds', () => {
    const read = (ms: number) => helmReading({ ...battle, endMs: start + 8000 }, area, plan, start + ms, start);
    expect(read(7999).status).toBe('Hunt ends in 1 s');
    for (const ms of [8000, 8500]) {
      expect(read(ms)).toMatchObject({
        status: 'Awaiting the result',
        advice: 'Cease fire',
        canFire: false,
        brace: false,
        remaining: 0,
        urgent: false,
      });
    }
  });

  it('keeps the chart warning in step with the helm and drops it on release', () => {
    expect(strikeCall(battle, pass.warnMs - 1)).toBe('');
    expect(strikeCall(battle, pass.warnMs)).toBe('Grab in 9 s');
    expect(strikeCall(battle, pass.impactMs - 1)).toBe('Grab in 1 s');
    expect(strikeCall(battle, pass.impactMs)).toBe('');
    expect(strikeCall({ ...battle, protected: true }, pass.warnMs)).toBe('');
    expect(strikeCall({ ...battle, pass: { ...pass, brokenMs: pass.warnMs } }, pass.warnMs)).toBe('');
    expect(strikeCall({ ...battle, status: 'withdrawn' }, pass.warnMs)).toBe('');
    expect(strikeCall({ ...battle, result: 'victory' }, pass.warnMs)).toBe('');
  });

  it('updates strike guidance on an accepted course and ignores late plans', () => {
    const k = useKraken(vi.fn());
    k.sync(report, pass.warnMs, plan);
    const guidance = () => helmReading(battle, area, k.trajectory.value!, pass.warnMs, pass.warnMs).status;
    expect(guidance()).toContain('Steer clear');
    const clear = { ...plan, rev: 2, start: { ...plan.start, z: 50 } };
    k.plan(clear);
    expect(guidance()).toContain('Clear on this course');
    expect(helmReading(battle, area, clear, pass.warnMs, pass.warnMs).canFire).toBe(false);
    k.sync(report, pass.warnMs + 500, plan);
    k.plan({ ...plan, epoch: 8, rev: 99 });
    expect(k.trajectory.value).toBe(clear);
    k.plan({ ...plan, epoch: 10 });
    expect(guidance()).toContain('Steer clear');
  });

  it('retains the withdrawal and restores the chart even when the next poll has no battle', () => {
    const k = useKraken(vi.fn());
    k.sync(report, start, plan);
    k.sync({ ...report, battle: { ...battle, status: 'withdrawn', cursor: 2 } }, start + 1000, plan);
    k.sync({ window: area, others: [far] }, start + 4000, plan);
    expect(k.report.value?.battle?.status).toBe('withdrawn');
    expect(k.show.value).toBe(true);
    k.dismiss();
    expect(k.show.value).toBe(false);
    expect(k.krakenWindows.value).toEqual([area, far]);
  });

  it('keeps a dismissed sinking eligible and shows its eventual result', () => {
    const k = useKraken(vi.fn());
    const sunk: KrakenBattle = { ...battle, status: 'sunk', hull: 0 };
    k.sync({ ...report, battle: sunk }, start + 1000, plan);
    k.dismiss();
    k.sync({ ...report, battle: sunk }, start + 4000, plan);
    expect(k.show.value).toBe(false);
    k.sync({ ...report, battle: { ...sunk, result: 'victory', shareMinor: 7500, cursor: 4 } }, start + 7000, plan);
    expect(k.show.value).toBe(true);
    expect(k.krakenWindows.value).toEqual([]);
  });

  it('reports a missed firing opportunity briefly without spending a round or replaying the shot', async () => {
    const launch = vi.fn();
    const k = useKraken(launch);
    k.sync(report, start + 9500, plan);
    const post = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        Response.json({ error: { code: 'order_unavailable', message: 'Order refused.' } }, { status: 409 }),
      );
    await k.order('fire');
    k.sync(report, start + 10500, plan);
    expect(k.failure.value).toBe('Guns held. No rounds spent.');
    k.sync(report, start + 13500, plan);
    expect(k.failure.value).toBe('');
    expect(launch).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledTimes(1);
    expect(k.battle.value).toBe(battle);
  });

  it('retries the same command after a lost reply and ignores a late poll', async () => {
    const launch = vi.fn();
    const k = useKraken(launch);
    k.sync(report, start + 9500, plan);
    const post = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementation(async (_, options) => {
        const command = JSON.parse(typeof options?.body === 'string' ? options.body : '') as { commandId: string };
        return Response.json({ ...receipt, commandId: command.commandId });
      });
    await k.order('fire');
    k.sync(report, start + 13500, plan);
    expect(k.failure.value).toContain('Retry');
    await k.order('fire');
    const sent = post.mock.calls.map(
      ([, init]) => JSON.parse(typeof init?.body === 'string' ? init.body : '') as Record<string, unknown>,
    );
    expect(sent[0]).toEqual(sent[1]);
    expect(sent[1]?.commandId).toBeTypeOf('string');
    expect(sent[1]).toEqual({ id: start, epoch: 9, revision: 1, order: 'fire', commandId: sent[0]?.commandId });
    expect(launch).toHaveBeenCalledTimes(1);
    k.sync(report, start + 9900, plan);
    expect(k.battle.value).toMatchObject({ fired: 3, pairs: 3, reserve: 7 });
    k.sync(report, start + 12000, { ...plan, epoch: 8 });
    expect(k.battle.value?.cursor).toBe(2);
  });
});

describe('shared Kraken staging', () => {
  it.each([0, 7])('pins the hull and clears inertia on a grip from %s m/s', (speedMs) => {
    const moving = { ...ship, speedMs, yawRateRadS: 0.4, sailFill: 1, grounded: false, sails: 'full' as const };
    expect(heldMotion(plan, moving)).toBeUndefined();
    const gripped: MovementPlan = { ...plan, end: 'grip', start: { x: 4, z: 9, h: 2, v: 0 } };
    expect(heldMotion(gripped, moving)).toMatchObject({
      pos: { x: 4, z: 9 },
      headingRad: 2,
      speedMs: 0,
      yawRateRadS: 0,
    });
  });
  it.each([
    { remains: true, lost: false },
    { remains: false, lost: false },
    { remains: true, lost: true },
    { remains: false, lost: true },
  ])('finishes the exit (window remains $remains, withdrawal lost $lost)', async ({ remains, lost }) => {
    const stage = new SharedStage(battle, start, ship);
    const dispose = vi.fn();
    const setSurge = vi.fn();
    const primeKraken = vi.fn();
    const view = { setQuality: vi.fn() };
    const engage = vi.fn(async () => ({ stage, dispose, view, kraken: view }));
    vi.doMock('./view', () => ({ prepareSea: async () => ({ dispose, engage }) }));
    try {
      const sea = sharedSea({
        audio: { primeKraken },
        motion: () => ship,
        ocean: { setSurge },
        quality: vi.fn(),
      } as unknown as SharedSea);
      sea.sync(report, start + 1);
      await vi.waitFor(() => expect(sea.current?.stage).toBe(stage));
      const exit = start + 8000;
      const next = remains ? { window: area } : undefined;
      sea.sync(lost ? next : { ...report, battle: { ...battle, status: 'withdrawn', cursor: 2 } }, exit);
      sea.sync(next, exit + 3000);
      sea.advance(exit + 7999);
      expect(sea.current?.stage.outcome).toBe('escaped');
      expect(dispose).not.toHaveBeenCalled();
      sea.advance(exit + 8000);
      expect(sea.current).toBeUndefined();
      sea.sync({ window: area }, exit + 9000);
      sea.dispose();
      expect(dispose).toHaveBeenCalledOnce();
      expect(engage).toHaveBeenCalledOnce();
      expect(primeKraken).toHaveBeenCalledOnce();
      expect(setSurge.mock.calls).toEqual([[true], [false]]);
    } finally {
      vi.doUnmock('./view');
    }
  });
  it('prefetches once and frees a late download if the captain leaves before it is ready', async () => {
    let finish!: () => void;
    const dispose = vi.fn();
    const engage = vi.fn();
    const primeKraken = vi.fn();
    const setSurge = vi.fn();
    const preload = vi.fn(() =>
      new Promise<void>((ready) => {
        finish = ready;
      }).then(() => ({ dispose, engage })),
    );
    vi.doMock('./view', () => ({ prepareSea: preload }));
    try {
      const sea = sharedSea({
        audio: { primeKraken },
        motion: () => ship,
        ocean: { setSurge },
      } as unknown as SharedSea);
      sea.sync({ window: far, others: [area] }, start);
      expect(primeKraken).not.toHaveBeenCalled();
      sea.sync({ window: area, others: [far] }, start);
      sea.sync(report, start + 1);
      await vi.waitFor(() => expect(preload).toHaveBeenCalledOnce());
      sea.dispose();
      finish();
      await vi.waitFor(() => expect(dispose).toHaveBeenCalledOnce());
      expect(primeKraken).toHaveBeenCalledOnce();
      expect(engage).not.toHaveBeenCalled();
      expect(setSurge.mock.calls).toEqual([[true], [false]]);
      expect(sea.current).toBeUndefined();
    } finally {
      vi.doUnmock('./view');
    }
  });
  it('clears the shots and the warning mark when the model cannot be opened', async () => {
    const container = { dispose: vi.fn() };
    const view = { dispose: vi.fn() };
    vi.resetModules();
    vi.doMock('@babylonjs/core/Loading/sceneLoader', () => ({ LoadAssetContainerAsync: async () => container }));
    vi.doMock('../kraken', () => ({ createKraken: async () => Promise.reject(new Error('Cannot open')) }));
    vi.doMock('../kraken/fight', () => ({ createFightView: () => view }));
    try {
      const { prepareSea } = await import('./view');
      const ready = await prepareSea({ assetBaseUrl: '', motion: () => ship, ocean: {}, quality: vi.fn() } as never);
      await expect(ready.engage(battle, start)).rejects.toThrow('Cannot open');
      expect(view.dispose).toHaveBeenCalledOnce();
      expect(container.dispose).toHaveBeenCalledOnce();
    } finally {
      for (const path of ['@babylonjs/core/Loading/sceneLoader', '../kraken', '../kraken/fight']) vi.doUnmock(path);
      vi.resetModules();
    }
  });
  it('does not fetch assets before the approach or after a win', () => {
    expect(approachingHunt(report, start, ship.pos, false)).toBe(true);
    expect(approachingHunt(report, area.endsMs, ship.pos, false)).toBe(false);
    expect(approachingHunt(report, start, { x: 1600, z: 0 }, false)).toBe(false);
    expect(approachingHunt(report, start, { x: 1600, z: 0 }, true)).toBe(true);
    expect(approachingHunt({ ...report, battle: { ...battle, result: 'victory' } }, start + 5000, ship.pos, true)).toBe(
      false,
    );
  });
  it('joins a hold mid-pass, releases it on the next break and stages the dive', () => {
    const grabbed: KrakenBattle = {
      ...battle,
      lastBlowMs: pass.impactMs,
      gripMs: pass.impactMs + 5000,
      hull: 82,
      cursor: 2,
    };
    const view = new SharedStage(grabbed, pass.impactMs + 1500, ship);
    expect(view.lastBlow).toBe(17.45);
    expect(new SharedStage({ ...grabbed, lastBlowMs: 0 }, pass.impactMs + 1500, ship).hold).toBeUndefined();
    expect(view.staging()).toMatchObject({ second: 18.95, holdFrom: 17.45, holdUntil: 22.45 });
    expect(view.wear).toBeCloseTo(0.18);
    view.sync({ ...grabbed, cursor: 3, gripMs: 0, pass: { ...pass, brokenMs: start + 19000 } }, start + 19100, ship);
    expect(view.staging()).toMatchObject({ holdUntil: 19, releasedAt: 19 });
    view.sync({ ...grabbed, cursor: 4, result: 'victory', resolvedMs: start + 19900 }, start + 21000, ship);
    expect(view.staging().exitFrom).toBe(19.9);
    expect(view.staging().second).toBeCloseTo(21.92);
  });
  it('closes the hook on time and then takes the word of the server', () => {
    const caught = () => {
      const view = new SharedStage(battle, pass.impactMs - 1000, ship);
      for (let ms = -900; ms <= 300; ms += 100) view.advance(pass.impactMs + ms);
      return view;
    };
    const view = caught();
    expect(view.staging()).toMatchObject({ holdFrom: 17.45, holdUntil: 22.45 });
    // The hull is the server's to change.
    expect(view.wear).toBe(0);
    const told = { ...battle, cursor: 2, revision: 2, pass: { ...pass, resolved: true } };
    view.sync(
      { ...told, hull: 82, lastBlowMs: pass.impactMs, gripMs: pass.impactMs + 4000 },
      pass.impactMs + 900,
      ship,
    );
    expect(view.staging()).toMatchObject({ holdFrom: 17.45, holdUntil: 21.45 });
    expect(view.wear).toBeCloseTo(0.18);
    const spared = caught();
    spared.sync(told, pass.impactMs + 900, ship);
    expect(spared.hold).toBeUndefined();
    expect(spared.lastBlow).toBe(-Infinity);
  });
  it('uses the server round arrival and discards stale smoke on reconnect', () => {
    const view = new SharedStage(battle, start + 10100, ship);
    view.leave(start + 10200);
    view.sync(battle, start + 10300, ship);
    expect(view.outcome).toBeUndefined();
    expect(view.fire({ ...receipt, battle: { ...battle, wave: 2 } }, ship)).toBe(false);
    expect(view.fire(receipt, ship)).toBe(true);
    expect(view.salvo[2]).toMatchObject({ arrives: 10.66, station: 3, side: 'starboard', damage: 4 });
    view.advance(start + 15000);
    expect(view.fire(receipt, ship)).toBe(false);
  });
});
