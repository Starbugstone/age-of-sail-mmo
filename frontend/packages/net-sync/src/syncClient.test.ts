import { describe, expect, it } from 'vitest';
import type { HelmOrder, MovementPlan, PlanWind, RosterEntry, TownOrder, VoyageReport } from './protocol';
import {
  MOVEMENT_PATHS,
  SyncClient,
  type SyncClientDeps,
  type SyncError,
  type SyncState,
  type TransportResponse,
  type VoyageSource,
} from './syncClient';
import { makeEntry, makePlan, T0 } from './testing';
import { DEFAULT_TUNING } from './tuning';

const { pollMs, hiddenPollMs, intentMinIntervalMs } = DEFAULT_TUNING;
const SCENE = 'sea:lab-region';
const HULL = 'lateen-coaster';
const JOIN_ID = 'tab-3f9c2a17-77e0';

/** Let every settled promise run its handlers. */
async function flush(): Promise<void> {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
}

interface Timer {
  id: number;
  atMs: number;
  fn: () => void;
}

/** Hand-driven local clock and timers. Nothing here reads real time. */
class FakeTimers {
  nowMs = 0;
  private nextId = 1;
  private timers: Timer[] = [];

  readonly now = (): number => this.nowMs;

  readonly setTimer = (fn: () => void, ms: number): unknown => {
    const id = this.nextId;
    this.nextId += 1;
    this.timers.push({ id, atMs: this.nowMs + ms, fn });
    return id;
  };

  readonly clearTimer = (handle: unknown): void => {
    this.timers = this.timers.filter((timer) => timer.id !== handle);
  };

  get pending(): number {
    return this.timers.length;
  }

  /** Delay of the earliest timer from now, or null with none set. */
  get nextDelayMs(): number | null {
    if (this.timers.length === 0) return null;
    return Math.min(...this.timers.map((timer) => timer.atMs)) - this.nowMs;
  }

  async advance(ms: number): Promise<void> {
    const target = this.nowMs + ms;
    for (;;) {
      const due = this.timers.filter((timer) => timer.atMs <= target).sort((a, b) => a.atMs - b.atMs || a.id - b.id)[0];
      if (due === undefined) break;
      this.timers = this.timers.filter((timer) => timer !== due);
      this.nowMs = Math.max(this.nowMs, due.atMs);
      due.fn();
      await flush();
    }
    this.nowMs = target;
    await flush();
  }
}

interface Call {
  kind: string;
  path: string;
  body: Record<string, unknown>;
  sentAtMs: number;
  settle: ((response: TransportResponse) => void) | null;
  fail: ((reason: Error) => void) | null;
}

/** Records every request and answers only when the test says so. */
class FakeTransport {
  readonly calls: Call[] = [];
  maxInFlight = 0;

  constructor(private readonly timers: FakeTimers) {}

  readonly post = (path: string, body: unknown): Promise<TransportResponse> => {
    return new Promise<TransportResponse>((resolve, reject) => {
      this.calls.push({
        kind: path.slice(path.lastIndexOf('/') + 1),
        path,
        body: structuredClone(body) as Record<string, unknown>,
        sentAtMs: this.timers.nowMs,
        settle: resolve,
        fail: reject,
      });
      this.maxInFlight = Math.max(this.maxInFlight, this.open.length);
    });
  };

  get open(): Call[] {
    return this.calls.filter((call) => call.settle !== null);
  }

  get last(): Call {
    const call = this.calls.at(-1);
    if (call === undefined) throw new Error('no request was made');
    return call;
  }

  get kinds(): string[] {
    return this.calls.map((call) => call.kind);
  }

  private take(): Call {
    const call = this.open[0];
    if (call === undefined) throw new Error('no request is in flight');
    return call;
  }

  async respond(status: number, body: unknown): Promise<void> {
    const call = this.take();
    const settle = call.settle;
    call.settle = null;
    call.fail = null;
    settle?.({ status, body });
    await flush();
  }

  async drop(): Promise<void> {
    const call = this.take();
    const fail = call.fail;
    call.settle = null;
    call.fail = null;
    fail?.(new Error('offline'));
    await flush();
  }
}

const apiError = (code: string): { error: { code: string; message: string } } => ({ error: { code, message: code } });

class Harness {
  readonly timers = new FakeTimers();
  readonly transport = new FakeTransport(this.timers);
  readonly client: SyncClient;
  readonly states: SyncState[] = [];
  readonly plans: MovementPlan[] = [];
  readonly rosters: { entries: RosterEntry[]; serverNow: number }[] = [];
  readonly winds: PlanWind[] = [];
  readonly errors: SyncError[] = [];
  readonly voyages: { voyage: VoyageReport | null; source: VoyageSource }[] = [];
  epoch = 0;
  rev = 0;
  commands = 0;
  town: TownOrder | undefined;
  speed = 5;
  look = false;
  crisis: string | undefined;

  constructor(joinId?: string) {
    const deps: SyncClientDeps = {
      transport: this.transport,
      now: this.timers.now,
      setTimer: this.timers.setTimer,
      clearTimer: this.timers.clearTimer,
      town: () => this.town,
      look: () => this.look,
      crisis: () => this.crisis,
    };
    const newCommandId = (): string => {
      this.commands += 1;
      return `command-${String(this.commands).padStart(10, '0')}`;
    };
    this.client = new SyncClient(deps, joinId === undefined ? { newCommandId } : { joinId, newCommandId });
    this.client.onVoyage((voyage, source) => this.voyages.push({ voyage, source }));
    this.client.onState((state) => this.states.push(state));
    this.client.onOwnPlan((plan) => this.plans.push(plan));
    this.client.onRoster((entries, serverNow) => this.rosters.push({ entries, serverNow }));
    this.client.onWind((wind) => this.winds.push(wind));
    this.client.onError((error) => this.errors.push(error));
  }

  /** Server time: the server clock runs T0 ahead of the local one. */
  get serverTimeMs(): number {
    return T0 + this.timers.nowMs;
  }

  plan(rev = this.rev, epoch = this.epoch): MovementPlan {
    return makePlan({ epoch, rev, t0: T0, start: { v: this.speed } });
  }

  /** The server answers a join it has already served: same epoch, current plan. */
  async replayJoin(voyage?: VoyageReport): Promise<void> {
    expect(this.transport.open[0]?.kind).toBe('join');
    const now = this.serverTimeMs;
    await this.transport.respond(200, {
      serverTimeMs: now,
      epoch: this.epoch,
      leaseUntilMs: now + 35000,
      nextPollMs: pollMs,
      plan: this.plan(),
      voyage,
    });
  }

  async answerJoin(nextPollMs = pollMs, voyage?: VoyageReport): Promise<void> {
    expect(this.transport.open[0]?.kind).toBe('join');
    this.epoch += 1;
    this.rev = 1;
    const now = this.serverTimeMs;
    await this.transport.respond(200, {
      serverTimeMs: now,
      epoch: this.epoch,
      leaseUntilMs: now + 35000,
      nextPollMs,
      plan: this.plan(),
      ...(voyage ? { voyage } : {}),
    });
  }

  async answerVoyage(voyage: VoyageReport): Promise<void> {
    expect(this.transport.open[0]?.kind).toBe('voyage');
    this.rev += 1;
    const now = this.serverTimeMs;
    await this.transport.respond(200, { serverTimeMs: now, leaseUntilMs: now + 35000, plan: this.plan(), voyage });
  }

  async answerSync(
    options: {
      nextPollMs?: number;
      roster?: RosterEntry[];
      rev?: number;
      windRev?: number;
      windKn?: number;
      cloud?: number;
      voyage?: VoyageReport;
    } = {},
  ) {
    expect(this.transport.open[0]?.kind).toBe('sync');
    const now = this.serverTimeMs;
    await this.transport.respond(200, {
      serverTimeMs: now,
      leaseUntilMs: now + 35000,
      nextPollMs: options.nextPollMs ?? pollMs,
      plan: this.plan(options.rev ?? this.rev),
      wind: {
        rev: options.windRev ?? 4471,
        fromDeg: 244,
        kn: options.windKn ?? 13,
        sea: 'breeze',
        ...(options.cloud === undefined ? {} : { source: 'met-norway', stale: false, cloud: options.cloud, rain: 0.2 }),
      },
      roster: options.roster ?? [],
      ...(options.voyage ? { voyage: options.voyage } : {}),
    });
  }

  async answerIntent(outcome: 'accepted' | 'stale' = 'accepted'): Promise<void> {
    expect(this.transport.open[0]?.kind).toBe('intent');
    if (outcome === 'accepted') this.rev += 1;
    const now = this.serverTimeMs;
    await this.transport.respond(200, { outcome, serverTimeMs: now, leaseUntilMs: now + 35000, plan: this.plan() });
  }

  async joined(nextPollMs = pollMs): Promise<void> {
    this.client.join(SCENE, HULL);
    await this.answerJoin(nextPollMs);
  }
}

async function answerHuntSync(h: Harness) {
  const plan = h.plan();
  await h.transport.respond(200, {
    serverTimeMs: h.serverTimeMs,
    leaseUntilMs: h.serverTimeMs + 35000,
    nextPollMs: 1000,
    plan,
    wind: plan.wind,
    roster: [],
    kraken: {
      pollMs: 1000,
      window: {
        name: 'Ionian Sea',
        x: 0,
        z: 0,
        startsMs: T0,
        endsMs: T0 + 3600000,
        radiusM: 720,
        maxParticipants: 4,
        rewardSilver: 120,
        rewardPerExtraSilver: 30,
      },
    },
  });
}

it('counts active Kraken polls from request start and reverts to the ordinary interval afterwards', async () => {
  const h = new Harness();
  await h.joined();
  await h.timers.advance(pollMs);
  expect(h.transport.open[0]?.kind).toBe('sync');
  await h.timers.advance(340);
  await answerHuntSync(h);
  expect(h.timers.nextDelayMs).toBe(660);
  await h.timers.advance(660);
  await h.timers.advance(1100);
  expect(h.transport.maxInFlight).toBe(1);
  await h.answerSync();
  expect(h.timers.nextDelayMs).toBe(pollMs);
});

const east: HelmOrder = { headingDeg: 90, sails: 'full', rowing: false };
const south: HelmOrder = { headingDeg: 180, sails: 'reefed', rowing: false };
const west: HelmOrder = { headingDeg: 270, sails: 'furled', rowing: true };

it('keeps the helm responsive between delayed encounter polls', async () => {
  const h = new Harness();
  await h.joined();
  await h.timers.advance(pollMs + 1500);
  h.client.steer(west);
  await answerHuntSync(h);
  expect(h.transport.kinds).toEqual(['join', 'sync', 'intent']);
  await h.answerIntent();
  await h.timers.advance(intentMinIntervalMs);
  expect(h.transport.kinds).toEqual(['join', 'sync', 'intent', 'sync']);
  expect(h.transport.maxInFlight).toBe(1);
});

describe('SyncClient: join', () => {
  it('joins, goes live and hands over the plan and wind', async () => {
    const h = new Harness();
    expect(h.client.state).toBe('idle');
    h.client.join(SCENE, HULL);
    expect(h.client.state).toBe('joining');
    expect(h.transport.last.path).toBe(MOVEMENT_PATHS.join);
    expect(h.transport.last.path).toBe('/api/v1/movement/join');
    expect(h.transport.last.body).toEqual({ sceneId: SCENE, hullId: HULL });
    await h.answerJoin();
    expect(h.states).toEqual(['joining', 'live']);
    expect(h.client.epoch).toBe(1);
    expect(h.plans).toEqual([h.plan(1, 1)]);
    expect(h.client.ownPlan).toEqual(h.plan(1, 1));
    expect(h.winds.map((wind) => wind.rev)).toEqual([4471]);
    expect(h.client.leaseUntilMs).toBe(T0 + 35000);
  });

  it('stops when the scene or hull is unknown', async () => {
    const h = new Harness();
    h.client.join(SCENE, 'raft');
    await h.transport.respond(422, apiError('hull_unknown'));
    expect(h.client.state).toBe('stopped');
    expect(h.errors).toEqual([{ request: 'join', status: 422, code: 'hull_unknown', message: 'hull_unknown' }]);
    await h.timers.advance(120_000);
    expect(h.transport.calls).toHaveLength(1);
  });

  it('retries a failed join with backoff', async () => {
    const h = new Harness();
    h.client.join(SCENE, HULL);
    await h.transport.drop();
    expect(h.client.state).toBe('reconnecting');
    await h.timers.advance(pollMs - 1);
    expect(h.transport.calls).toHaveLength(1);
    await h.timers.advance(1);
    expect(h.transport.kinds).toEqual(['join', 'join']);
    await h.answerJoin();
    expect(h.client.state).toBe('live');
  });

  it('feeds the server clock from every answer', async () => {
    const h = new Harness();
    expect(h.client.clock.isSynced).toBe(false);
    h.client.join(SCENE, HULL);
    await h.timers.advance(80);
    await h.answerJoin();
    expect(h.client.clock.isSynced).toBe(true);
    // Sent at 0, answered at 80 with the server time of the answer: the estimate is 40 ms early.
    expect(h.client.clock.bestRttMs).toBe(80);
    expect(h.client.serverNow()).toBe(T0 + 80 + 40);

    // An instant sync answer is a better sample, and the clock slews onto it.
    await h.timers.advance(pollMs);
    await h.answerSync();
    expect(h.client.clock.bestRttMs).toBe(0);
    expect(h.client.clock.targetOffsetMs).toBe(T0);
    h.client.steer(east);
    await h.answerIntent();
    await h.timers.advance(2000);
    expect(h.client.serverNow()).toBe(h.serverTimeMs);
  });
});

describe('SyncClient: one request at a time', () => {
  it('never has two requests in flight', async () => {
    const h = new Harness();
    h.client.join(SCENE, HULL);
    h.client.steer(east);
    h.client.setHidden(true);
    h.client.setHidden(false);
    await h.timers.advance(20_000);
    expect(h.transport.kinds).toEqual(['join']);
    await h.answerJoin();
    // The order given while joining goes out first, before any poll.
    expect(h.transport.kinds).toEqual(['join', 'intent']);
    h.client.steer(south);
    await h.timers.advance(20_000);
    expect(h.transport.kinds).toEqual(['join', 'intent']);
    await h.answerIntent();
    // The poll fell due meanwhile, so it goes before the queued order.
    expect(h.transport.kinds).toEqual(['join', 'intent', 'sync']);
    await h.answerSync({ rev: 2 });
    expect(h.transport.kinds).toEqual(['join', 'intent', 'sync', 'intent']);
    await h.answerIntent();
    expect(h.transport.maxInFlight).toBe(1);
  });

  it('sends an overdue poll before a queued intent', async () => {
    const h = new Harness();
    await h.joined();
    await h.timers.advance(pollMs - 100);
    h.client.steer(east);
    h.client.steer(south);
    // The first intent is slow. When its answer comes, the poll and the second intent are both due.
    await h.timers.advance(intentMinIntervalMs + 100);
    expect(h.transport.kinds).toEqual(['join', 'intent']);
    await h.answerIntent();
    expect(h.transport.kinds).toEqual(['join', 'intent', 'sync']);
    await h.answerSync({ rev: 2 });
    expect(h.transport.kinds).toEqual(['join', 'intent', 'sync', 'intent']);
    expect(h.transport.last.body).toMatchObject({ seq: 2, ...south });
    expect(h.transport.maxInFlight).toBe(1);
  });

  it('keeps polling on a slow link while the helm never rests', async () => {
    const h = new Harness();
    await h.joined();
    // Every answer takes 500 ms, longer than the intent interval, and the heading keeps changing.
    for (let step = 0; step < 60; step += 1) {
      h.client.steer({ headingDeg: step, sails: 'full', rowing: false });
      await h.timers.advance(500);
      const kind = h.transport.open[0]?.kind;
      if (kind === 'intent') await h.answerIntent();
      else if (kind === 'sync') await h.answerSync();
    }
    const kinds = h.transport.kinds;
    const polls = kinds.filter((kind) => kind === 'sync').length;
    // 30 s at one poll per pollMs, each delayed by at most one intent round trip.
    expect(polls).toBeGreaterThanOrEqual(7);
    expect(kinds.filter((kind) => kind === 'intent').length).toBeGreaterThan(polls * 3);
    expect(h.transport.maxInFlight).toBe(1);
  });
});

describe('SyncClient: intents', () => {
  it('sends the epoch, a sequence number and the order', async () => {
    const h = new Harness();
    await h.joined();
    h.client.steer({ headingDeg: 450, sails: 'reefed', rowing: true });
    expect(h.transport.last.path).toBe('/api/v1/movement/intent');
    expect(h.transport.last.body).toEqual({ epoch: 1, seq: 1, headingDeg: 90, sails: 'reefed', rowing: true });
    await h.answerIntent();
    expect(h.plans.map((plan) => plan.rev)).toEqual([1, 2]);
  });

  it('changes and cancels a stop on the same heading even while hidden', async () => {
    const h = new Harness();
    await h.joined();
    h.client.setHidden(true);
    const stopAt = { x: 400, z: 50 };
    h.client.steer({ ...east, stopAt });
    stopAt.x = 800;
    expect(h.transport.last.body).toMatchObject({ seq: 1, stopAt: { x: 400, z: 50 } });
    await h.answerIntent();
    h.client.steer({ ...east, stopAt });
    await h.timers.advance(intentMinIntervalMs);
    expect(h.transport.last.body).toMatchObject({ seq: 2, stopAt });
    await h.answerIntent();
    h.client.steer(east);
    await h.timers.advance(intentMinIntervalMs);
    expect(h.transport.last.body).toEqual({ epoch: 1, seq: 3, ...east });
    expect(() => h.client.steer({ ...east, stopAt: { x: NaN, z: 0 } })).toThrow(RangeError);
  });

  it('coalesces orders: the latest wins, at least intentMinIntervalMs apart', async () => {
    const h = new Harness();
    await h.joined();
    h.client.steer(east);
    await h.timers.advance(50);
    await h.answerIntent();
    h.client.steer(south);
    await h.timers.advance(100);
    h.client.steer({ headingDeg: 200, sails: 'full', rowing: false });
    await h.timers.advance(100);
    h.client.steer(west);
    expect(h.transport.kinds).toEqual(['join', 'intent']);
    await h.timers.advance(intentMinIntervalMs - 250 - 1);
    expect(h.transport.kinds).toEqual(['join', 'intent']);
    await h.timers.advance(1);
    expect(h.transport.kinds).toEqual(['join', 'intent', 'intent']);
    const [first, second] = h.transport.calls.slice(1);
    expect(first?.body).toMatchObject({ seq: 1, ...east });
    expect(second?.body).toMatchObject({ seq: 2, ...west });
    expect((second?.sentAtMs ?? 0) - (first?.sentAtMs ?? 0)).toBe(intentMinIntervalMs);
  });

  it('does not resend an order equal to the last one', async () => {
    const h = new Harness();
    await h.joined();
    for (let frame = 0; frame < 120; frame += 1) {
      h.client.steer(east);
      await h.timers.advance(16);
      if (h.transport.open[0]?.kind === 'intent') await h.answerIntent();
    }
    expect(h.transport.kinds.filter((kind) => kind === 'intent')).toHaveLength(1);
  });

  it('rejects an order the server would refuse, and ignores orders when not joined', async () => {
    const h = new Harness();
    h.client.steer(east);
    expect(h.transport.calls).toHaveLength(0);
    await h.joined();
    expect(() => h.client.steer({ ...east, headingDeg: Number.NaN })).toThrow(RangeError);
    expect(h.transport.kinds).toEqual(['join']);
  });

  it('resends the same seq after a lost answer', async () => {
    const h = new Harness();
    await h.joined();
    h.client.steer(east);
    await h.transport.drop();
    expect(h.client.state).toBe('reconnecting');
    expect(h.errors.at(-1)).toMatchObject({ request: 'intent', status: 0, code: 'network' });
    await h.timers.advance(pollMs - 1);
    expect(h.transport.kinds).toEqual(['join', 'intent']);
    await h.timers.advance(1);
    // The poll fell due during the wait and goes first; the first copy of the intent did reach
    // the server, so the poll already carries the plan it stored.
    expect(h.transport.kinds).toEqual(['join', 'intent', 'sync']);
    h.rev += 1;
    await h.answerSync();
    expect(h.client.state).toBe('live');
    expect(h.transport.kinds).toEqual(['join', 'intent', 'sync', 'intent']);
    expect(h.transport.last.body).toEqual(h.transport.calls[1]?.body);
    expect(h.transport.last.body).toMatchObject({ seq: 1 });
    await h.answerIntent('stale');
    expect(h.plans.map((plan) => plan.rev)).toEqual([1, 2]);
    // The next order moves on to a new seq.
    await h.timers.advance(intentMinIntervalMs);
    h.client.steer(south);
    expect(h.transport.last.body).toMatchObject({ seq: 2, ...south });
  });

  it('sends a newer order with the next seq instead of retrying the lost one', async () => {
    const h = new Harness();
    await h.joined();
    h.client.steer(east);
    await h.transport.respond(503, null);
    h.client.steer(south);
    await h.timers.advance(pollMs);
    await h.answerSync();
    expect(h.transport.last.body).toMatchObject({ seq: 2, ...south });
    await h.answerIntent();
    await h.timers.advance(pollMs);
    expect(h.transport.kinds).toEqual(['join', 'intent', 'sync', 'intent', 'sync']);
  });

  it('starts the sequence again on each join', async () => {
    const h = new Harness();
    await h.joined();
    h.client.steer(east);
    await h.answerIntent();
    await h.timers.advance(intentMinIntervalMs);
    h.client.steer(south);
    await h.answerIntent();
    expect(h.transport.last.body).toMatchObject({ epoch: 1, seq: 2 });
    h.client.join(SCENE, HULL);
    await h.answerJoin();
    await h.timers.advance(intentMinIntervalMs);
    h.client.steer(south);
    expect(h.transport.last.body).toMatchObject({ epoch: 2, seq: 1, ...south });
  });

  it('catches up when the server counts further than it does', async () => {
    const h = new Harness();
    await h.joined();
    h.client.steer(east);
    const now = h.serverTimeMs;
    const stored = { ...h.plan(), intent: { seq: 6, headingDeg: 10, sails: 'full', rowing: false } };
    await h.transport.respond(200, { outcome: 'stale', serverTimeMs: now, leaseUntilMs: now + 35000, plan: stored });
    await h.timers.advance(intentMinIntervalMs);
    expect(h.transport.last.body).toMatchObject({ seq: 7, ...east });
  });

  it('drops an order the server refuses and carries on', async () => {
    const h = new Harness();
    await h.joined();
    h.client.steer(east);
    await h.transport.respond(422, apiError('validation_failed'));
    expect(h.client.state).toBe('live');
    expect(h.errors.at(-1)).toMatchObject({ request: 'intent', code: 'validation_failed' });
    await h.timers.advance(pollMs);
    expect(h.transport.kinds).toEqual(['join', 'intent', 'sync']);
  });
});

describe('SyncClient: polls', () => {
  it('returns a quiet visit to the ordinary pace for walking and for boarding during a poll', async () => {
    const h = new Harness();
    await h.joined(6000);
    h.town = { port: 'venice', path: [{ x: 1, z: 2 }], heading: 0, look: {} };
    await h.timers.advance(1000);
    h.client.stir();
    expect(h.timers.nextDelayMs).toBe(pollMs - 1000);
    await h.timers.advance(pollMs - 1000);
    expect(h.transport.last.body.town).toEqual(h.town);
    h.town = undefined;
    h.client.stir();
    await h.answerSync({ nextPollMs: 6000 });
    expect(h.timers.nextDelayMs).toBe(pollMs);
    await h.timers.advance(pollMs);
    expect(h.transport.kinds).toEqual(['join', 'sync', 'sync']);
    expect(h.transport.last.body).not.toHaveProperty('town');
    expect(h.transport.maxInFlight).toBe(1);
    await h.transport.drop();
    await h.timers.advance(pollMs);
    await h.answerSync({ nextPollMs: 6000 });
    expect(h.timers.nextDelayMs).toBe(6000);
  });

  it('polls at once for a walk that starts late in a quiet wait', async () => {
    const h = new Harness();
    await h.joined(6000);
    await h.timers.advance(pollMs + 500);
    h.client.stir();
    expect(h.transport.last.kind).toBe('sync');
  });

  it('never polls a town visit faster than the ordinary pace, however often it changes', async () => {
    const h = new Harness();
    await h.joined(6000);
    let polls = 0;
    for (let at = 0; at < 60_000; at += 500) {
      h.client.stir();
      if (h.transport.open.length > 0) {
        polls += 1;
        await h.answerSync({ nextPollMs: 6000 });
      }
      await h.timers.advance(500);
      if (h.transport.open.length > 0) {
        polls += 1;
        await h.answerSync({ nextPollMs: 6000 });
      }
    }
    expect(polls).toBeLessThanOrEqual(60_000 / pollMs);
  });

  it('keeps the ordinary pace for two polls after a lost answer', async () => {
    const h = new Harness();
    await h.joined(6000);
    h.client.stir(2);
    for (let i = 0; i < 2; i++) {
      expect(h.timers.nextDelayMs).toBe(pollMs);
      await h.timers.advance(pollMs);
      await h.answerSync({ nextPollMs: 6000 });
    }
    expect(h.timers.nextDelayMs).toBe(6000);
  });

  it('leaves the quiet pace when the ship casts off, not for each order under way', async () => {
    const h = new Harness();
    h.speed = 0;
    await h.joined(6000);
    h.client.steer({ headingDeg: 90, sails: 'full', rowing: false });
    expect(h.transport.last.kind).toBe('intent');
    h.speed = 4;
    await h.answerIntent();
    expect(h.timers.nextDelayMs).toBe(pollMs);
    await h.timers.advance(pollMs);
    await h.answerSync({ nextPollMs: 6000 });
    h.client.steer({ headingDeg: 180, sails: 'full', rowing: false });
    await h.answerIntent();
    expect(h.timers.nextDelayMs).toBe(6000);
  });

  it('asks for the server’s lookout only on the poll that wants it', async () => {
    const h = new Harness();
    await h.joined(2000);
    h.look = true;
    await h.timers.advance(2000);
    expect(h.transport.last.body).toEqual({ epoch: 1, have: '', look: true });
    h.look = false;
    await h.answerSync({ nextPollMs: 2000 });
    await h.timers.advance(2000);
    expect(h.transport.last.body).toEqual({ epoch: 1, have: '' });
  });

  it('says which state of the town crisis it holds only when it wants a newer one', async () => {
    const h = new Harness();
    await h.joined(2000);
    h.crisis = '';
    await h.timers.advance(2000);
    expect(h.transport.last.body).toEqual({ epoch: 1, have: '', crisis: '' });
    h.crisis = undefined;
    await h.answerSync({ nextPollMs: 2000 });
    await h.timers.advance(2000);
    expect(h.transport.last.body).toEqual({ epoch: 1, have: '' });
  });

  it('polls at the interval the server gives', async () => {
    const h = new Harness();
    await h.joined(2000);
    await h.timers.advance(1999);
    expect(h.transport.kinds).toEqual(['join']);
    await h.timers.advance(1);
    expect(h.transport.last.path).toBe('/api/v1/movement/sync');
    expect(h.transport.last.body).toEqual({ epoch: 1, have: '' });
    // The next poll is counted from the answer, with the interval that answer carries.
    await h.timers.advance(300);
    await h.answerSync({ nextPollMs: 5000 });
    await h.timers.advance(4999);
    expect(h.transport.kinds).toEqual(['join', 'sync']);
    await h.timers.advance(1);
    expect(h.transport.kinds).toEqual(['join', 'sync', 'sync']);
  });

  it('polls every hiddenPollMs while hidden and catches up when shown', async () => {
    const h = new Harness();
    await h.joined();
    h.client.setHidden(true);
    await h.timers.advance(hiddenPollMs - 1);
    expect(h.transport.kinds).toEqual(['join']);
    await h.timers.advance(1);
    expect(h.transport.kinds).toEqual(['join', 'sync']);
    await h.answerSync();
    await h.timers.advance(hiddenPollMs);
    expect(h.transport.kinds).toEqual(['join', 'sync', 'sync']);
    await h.answerSync();

    // Shown again 4 s after the last poll: one is overdue at the visible interval.
    await h.timers.advance(4000);
    expect(h.transport.kinds).toHaveLength(3);
    h.client.setHidden(false);
    expect(h.transport.kinds).toHaveLength(4);
    await h.answerSync();
    await h.timers.advance(pollMs);
    expect(h.transport.kinds).toHaveLength(5);
  });

  it('bounds a poll interval that would spin', async () => {
    const h = new Harness();
    await h.joined(1);
    await h.timers.advance(249);
    expect(h.transport.kinds).toEqual(['join']);
    await h.timers.advance(1);
    expect(h.transport.kinds).toEqual(['join', 'sync']);
  });

  it('hands over the roster with the server time, and wind only when it changes', async () => {
    const h = new Harness();
    await h.joined();
    await h.timers.advance(pollMs);
    const roster = [makeEntry(7), makeEntry(9)];
    await h.answerSync({ roster });
    expect(h.rosters).toEqual([{ entries: roster, serverNow: T0 + pollMs }]);
    expect(h.winds).toHaveLength(1);
    await h.timers.advance(pollMs);
    await h.answerSync({ windRev: 4472 });
    expect(h.rosters).toHaveLength(2);
    expect(h.winds.map((wind) => wind.rev)).toEqual([4471, 4472]);
    // The same plan again is not announced twice.
    expect(h.plans).toHaveLength(1);
  });

  it('delivers local variations within one forecast revision', async () => {
    const h = new Harness();
    await h.joined();
    await h.timers.advance(pollMs);
    await h.answerSync({ windKn: 12.4 });
    await h.timers.advance(pollMs);
    await h.answerSync({ windKn: 12.4 });
    expect(h.winds.map((w) => [w.rev, w.kn])).toEqual([
      [4471, 13],
      [4471, 12.4],
    ]);
  });

  it('delivers a change of the observed sky within one forecast revision', async () => {
    const h = new Harness();
    await h.joined();
    await h.timers.advance(pollMs);
    await h.answerSync({ cloud: 0.4 });
    await h.timers.advance(pollMs);
    await h.answerSync({ cloud: 0.4 });
    await h.timers.advance(pollMs);
    await h.answerSync({ cloud: 0.55 });
    expect(h.winds.map((w) => w.cloud)).toEqual([undefined, 0.4, 0.55]);
    expect(h.winds[2]?.rain).toBe(0.2);
  });

  it('drops an own plan that is older than the one it has', async () => {
    const h = new Harness();
    await h.joined();
    h.client.steer(east);
    await h.answerIntent();
    h.client.steer(south);
    await h.timers.advance(intentMinIntervalMs);
    await h.answerIntent();
    expect(h.plans.map((plan) => plan.rev)).toEqual([1, 2, 3]);
    // A sync answer built before those intents carries revision 1.
    await h.timers.advance(pollMs);
    await h.answerSync({ rev: 1 });
    expect(h.plans.map((plan) => plan.rev)).toEqual([1, 2, 3]);
    expect(h.client.ownPlan?.rev).toBe(3);
    await h.timers.advance(pollMs);
    await h.answerSync({ rev: 4 });
    expect(h.client.ownPlan?.rev).toBe(4);
  });
});

describe('SyncClient: failures', () => {
  it('keeps its lease through a 25 s outage with a visible tab', async () => {
    const h = new Harness();
    await h.joined();
    await h.timers.advance(pollMs);
    await h.answerSync();
    const leaseUntilMs = h.client.leaseUntilMs ?? Number.NaN;
    expect(leaseUntilMs).toBe(T0 + pollMs + 35000);
    await h.timers.advance(pollMs);
    const outageStartMs = h.timers.nowMs;
    const outageEndMs = outageStartMs + 25_000;
    // Every request sent during the outage is lost.
    for (;;) {
      const call = h.transport.open[0];
      if (call === undefined) {
        await h.timers.advance(h.timers.nextDelayMs ?? Number.NaN);
        continue;
      }
      if (call.sentAtMs >= outageEndMs) break;
      await h.transport.drop();
    }
    const sent = h.transport.calls.filter((call) => call.sentAtMs >= outageStartMs).map((call) => call.sentAtMs);
    // 3, 6 and 12 s waits, then one cut short to land 2 s before the lease ends, not 24 s later.
    expect(sent.map((at) => at - outageStartMs)).toEqual([
      0,
      3000,
      9000,
      21000,
      leaseUntilMs - T0 - 2000 - outageStartMs,
    ]);
    expect(T0 + h.transport.last.sentAtMs).toBeLessThan(leaseUntilMs);
    expect(h.transport.last.kind).toBe('sync');
    await h.answerSync();
    expect(h.client.state).toBe('live');
    expect(h.client.epoch).toBe(1);
    expect(h.transport.kinds.filter((kind) => kind === 'join')).toHaveLength(1);
  });

  it('retries soon, not at once, when a failure comes just before the lease ends', async () => {
    const h = new Harness();
    await h.joined();
    // Polls stop for 32.9 s (a sleeping tab); the lease from the join runs to 35 s.
    h.client.setHidden(true);
    h.client.setHidden(false);
    h.timers.nowMs = 32_900;
    h.client.setHidden(true);
    h.client.setHidden(false);
    expect(h.transport.last.kind).toBe('sync');
    await h.transport.drop();
    // 100 ms of margin are left: the wait is the 250 ms floor, not 100 ms and not 3 s.
    expect(h.timers.nextDelayMs).toBe(250);
    await h.timers.advance(250);
    await h.transport.drop();
    // Past the margin the lease no longer shortens the wait. The poll that was out when the tab
    // came back does not count as a failure.
    expect(h.timers.nextDelayMs).toBe(pollMs);
  });

  it('backs off pollMs·2^n up to 30 s, then recovers', async () => {
    const h = new Harness();
    await h.joined();
    await h.timers.advance(pollMs);
    const waits: number[] = [];
    const failures: (() => Promise<void>)[] = [
      () => h.transport.drop(),
      () => h.transport.respond(500, apiError('internal')),
      () => h.transport.respond(429, null),
      () => h.transport.respond(503, '<html>'),
      () => h.transport.drop(),
      () => h.transport.respond(200, { nonsense: true }),
    ];
    for (const failure of failures) {
      const sentAtMs = h.timers.nowMs;
      await failure();
      expect(h.client.state).toBe('reconnecting');
      expect(h.transport.open).toHaveLength(0);
      const wait = h.timers.nextDelayMs ?? Number.NaN;
      await h.timers.advance(wait - 1);
      expect(h.transport.open).toHaveLength(0);
      await h.timers.advance(1);
      expect(h.transport.open).toHaveLength(1);
      waits.push(h.timers.nowMs - sentAtMs);
    }
    // The lease from the join runs to 35 s. The fourth wait is cut to end 2 s before it; after
    // that the lease is gone and the ladder runs on to its cap.
    expect(waits).toEqual([3000, 6000, 12000, 9000, 30000, 30000]);
    expect(h.errors.map((error) => error.code)).toEqual([
      'network',
      'internal',
      'http_429',
      'http_503',
      'network',
      'protocol',
    ]);
    expect(h.transport.kinds.slice(1).every((kind) => kind === 'sync')).toBe(true);

    await h.answerSync();
    expect(h.client.state).toBe('live');
    expect(h.states).toEqual(['joining', 'live', 'reconnecting', 'live']);
    // Back to the normal cadence, and the next failure starts from the short wait again.
    await h.timers.advance(pollMs);
    await h.transport.drop();
    expect(h.timers.nextDelayMs).toBe(pollMs);
  });

  it('stops for good when another tab takes over', async () => {
    const h = new Harness();
    await h.joined();
    h.client.steer(east);
    await h.transport.respond(409, apiError('superseded'));
    expect(h.client.state).toBe('superseded');
    h.client.steer(south);
    h.client.setHidden(false);
    await h.timers.advance(600_000);
    expect(h.transport.kinds).toEqual(['join', 'intent']);
    expect(h.timers.pending).toBe(0);
    expect(h.errors.at(-1)).toMatchObject({ status: 409, code: 'superseded' });
  });

  it('stays silent when signed out, until the player signs in again', async () => {
    const h = new Harness();
    await h.joined();
    await h.timers.advance(pollMs);
    await h.transport.respond(401, apiError('unauthenticated'));
    expect(h.client.state).toBe('signed_out');
    h.client.steer(east);
    await h.timers.advance(600_000);
    expect(h.transport.kinds).toEqual(['join', 'sync']);
    expect(h.timers.pending).toBe(0);
  });

  describe('after signing in again', () => {
    /** Joined, with a poll that says the session has ended. */
    async function signedOut(h: Harness) {
      await h.timers.advance(pollMs);
      while (h.transport.last.kind !== 'sync') await h.timers.advance(pollMs);
      await h.transport.respond(401, apiError('unauthenticated'));
      expect(h.client.state).toBe('signed_out');
    }

    it('takes the ship back by naming the epoch it held, and gives the helm order again', async () => {
      const h = new Harness(JOIN_ID);
      await h.joined();
      h.client.steer(east);
      await h.answerIntent();
      await signedOut(h);
      await h.timers.advance(3_600_000);
      h.client.resume();
      expect(h.client.state).toBe('reconnecting');
      expect(h.transport.last).toMatchObject({
        kind: 'join',
        body: { sceneId: SCENE, joinId: JOIN_ID, resumeEpoch: 1 },
      });
      await h.answerJoin();
      expect(h.client.state).toBe('live');
      expect(h.client.epoch).toBe(2);
      await h.timers.advance(intentMinIntervalMs);
      expect(h.transport.last).toMatchObject({ kind: 'intent', body: { epoch: 2, seq: 1, headingDeg: 90 } });
    });

    it('gives the helm order that the ended session refused', async () => {
      const h = new Harness(JOIN_ID);
      await h.joined();
      h.client.steer(east);
      await h.transport.respond(401, apiError('unauthenticated'));
      expect(h.client.state).toBe('signed_out');
      h.client.resume();
      await h.answerJoin();
      await h.timers.advance(intentMinIntervalMs);
      expect(h.transport.last).toMatchObject({ kind: 'intent', body: { epoch: 2, headingDeg: 90 } });
    });

    const waits: [string, (h: Harness) => Promise<void>][] = [
      [
        'a sign-in',
        async (h) => {
          await h.transport.respond(401, apiError('unauthenticated'));
          await h.timers.advance(3_600_000);
          h.client.resume();
        },
      ],
      [
        // The page's own clock can stand still while the device sleeps.
        'a sign-in that seems to come within the lease',
        async (h) => {
          await h.transport.respond(401, apiError('unauthenticated'));
          h.client.resume();
        },
      ],
      [
        'an outage longer than the lease',
        async (h) => {
          await h.transport.drop();
          await h.timers.advance(pollMs);
          await h.transport.respond(409, apiError('lease_expired'));
          await h.timers.advance(pollMs);
        },
      ],
    ];

    it.each(waits)('leaves a course without an answer to the join after %s', async (_, wait) => {
      for (const report of [sailing({ currentIndex: 1, distanceSailedM: 640.5 }), undefined]) {
        const h = new Harness(JOIN_ID);
        await h.joined();
        h.client.setVoyage(route);
        await wait(h);
        expect(h.client.voyageActive, 'so the helm gives no order of its own').toBe(true);
        await h.answerJoin(pollMs, report);
        // The server sailed it and she has passed a stop, or it never arrived.
        expect(h.voyages.slice(1)).toEqual([{ voyage: report ?? null, source: 'join' }]);
        await h.timers.advance(pollMs);
        await h.answerSync({ voyage: report });
        await h.timers.advance(pollMs);
        expect(h.transport.kinds.filter((kind) => kind === 'voyage')).toHaveLength(1);
        expect(h.transport.kinds).not.toContain('intent');
      }
    });

    it('leaves a course that was never sent to the join too', async () => {
      for (const during of ['the poll', 'the join']) {
        const h = new Harness(JOIN_ID);
        await h.joined();
        h.client.setVoyage(route.slice(0, 1));
        await h.answerVoyage(sailing({ waypoints: route.slice(0, 1) }));
        await h.timers.advance(pollMs);
        expect(h.transport.last.kind).toBe('sync');
        if (during === 'the poll') h.client.setVoyage(route);
        await h.transport.respond(409, apiError('lease_expired'));
        await h.timers.advance(pollMs);
        if (during === 'the join') h.client.setVoyage(route);
        // She has passed the only stop of the course that the server knows.
        const arrived = sailing({ status: 'arrived', waypoints: route.slice(0, 1), currentIndex: 1 });
        await h.answerJoin(pollMs, arrived);
        expect(h.voyages.at(-1), during).toEqual({ voyage: arrived, source: 'join' });
        await h.timers.advance(pollMs);
        expect(h.transport.kinds.filter((kind) => kind === 'voyage')).toHaveLength(1);
      }
    });

    it('does not tell again of an arrival that is older than the course that waited', async () => {
      for (const rev of [1, 2]) {
        const h = new Harness(JOIN_ID);
        await h.joined();
        h.client.setVoyage(route);
        await h.answerVoyage(sailing({ status: 'arrived', currentIndex: 2 }));
        h.client.setVoyage(route.slice(0, 1));
        await waits[0]![1](h);
        const arrived = sailing({ status: 'arrived', currentIndex: rev === 1 ? 2 : 1, rev });
        await h.answerJoin(pollMs, arrived);
        // Another voyage has arrived in the second case: the server had taken the course.
        expect(h.voyages.at(-1)).toEqual({ voyage: rev === 1 ? null : arrived, source: 'join' });
      }
    });

    it.each(waits)('still stops her after %s, if she sails', async (_, wait) => {
      const h = new Harness(JOIN_ID);
      await h.joined();
      h.client.setVoyage(route);
      await h.answerVoyage(sailing());
      h.client.cancelVoyage();
      h.client.steer(east);
      const { body: first } = h.transport.last;
      await wait(h);
      const past = sailing({ currentIndex: 1, distanceSailedM: 9000 });
      await h.answerJoin(pollMs, past);
      expect(h.voyages.at(-1), 'tells which marks she has passed').toEqual({ voyage: past, source: 'join' });
      expect(h.client.voyageActive).toBe(false);
      expect(h.transport.last).toMatchObject({ kind: 'voyage', body: { epoch: 2, cancel: true } });
      expect(h.transport.last.body.commandId).not.toBe(first.commandId);
      await h.answerVoyage({ ...past, status: 'cancelled', waypoints: [] });
      await h.timers.advance(intentMinIntervalMs);
      expect(h.transport.last).toMatchObject({ kind: 'intent', body: { epoch: 2, headingDeg: 90 } });
    });

    it.each(['arrived', 'stopped'] as const)('tells that she %s before the pause reached her', async (status) => {
      const h = new Harness(JOIN_ID);
      await h.joined();
      h.client.setVoyage(route);
      await h.answerVoyage(sailing());
      // The helm pauses with a stop and furled sails.
      h.client.cancelVoyage();
      h.client.steer({ ...east, sails: 'furled' });
      await waits[0]![1](h);
      const ended = sailing({ status, currentIndex: status === 'arrived' ? 2 : 1 });
      await h.answerJoin(pollMs, ended);
      expect(h.voyages.at(-1)).toEqual({ voyage: ended, source: 'join' });
      await h.timers.advance(pollMs);
      expect(
        h.transport.kinds.filter((kind) => kind === 'voyage'),
        'needs no stop',
      ).toHaveLength(2);
    });

    it.each([
      ['sailing', 'cancelled'],
      ['arrived', 'cancelled'],
      ['sailing', 'arrived'],
      ['arrived', 'stopped'],
    ] as const)('tells that she is %s on a course given after one that %s', async (status, first) => {
      const h = new Harness(JOIN_ID);
      await h.joined();
      h.client.setVoyage(route);
      await h.answerVoyage(sailing({ status: first }));
      // The server takes the next course without the page hearing of it, and then the helm pauses.
      h.client.setVoyage(route);
      await h.transport.drop();
      h.client.cancelVoyage();
      h.client.steer({ ...east, sails: 'furled' });
      await h.timers.advance(pollMs);
      await h.transport.respond(409, apiError('lease_expired'));
      await h.timers.advance(pollMs);
      const now = sailing({ status, rev: 2, currentIndex: status === 'arrived' ? 2 : 1 });
      await h.answerJoin(pollMs, now);
      expect(h.voyages.at(-1)).toEqual({ voyage: now, source: 'join' });
    });

    it('tells of the arrival also under the same epoch, while the stop waits', async () => {
      const h = new Harness(JOIN_ID);
      await h.joined();
      h.client.setVoyage(route);
      await h.answerVoyage(sailing());
      h.client.cancelVoyage();
      await h.transport.respond(401, apiError('unauthenticated'));
      h.client.resume();
      const arrived = sailing({ status: 'arrived', currentIndex: 2 });
      await h.replayJoin(arrived);
      expect(h.voyages.at(-1)).toEqual({ voyage: arrived, source: 'join' });
    });

    it('keeps a stop that is given before the captain has signed in', async () => {
      const h = new Harness(JOIN_ID);
      await h.joined();
      h.client.setVoyage(route);
      await h.answerVoyage(sailing());
      await signedOut(h);
      h.client.cancelVoyage();
      expect(h.client.voyageActive).toBe(false);
      expect(h.transport.last.kind).toBe('sync');
      h.client.resume();
      await h.answerJoin(pollMs, sailing());
      expect(h.transport.last).toMatchObject({ kind: 'voyage', body: { epoch: 2, cancel: true } });
    });

    it('does not let a waiting helm order end the voyage that the server sailed', async () => {
      const h = new Harness(JOIN_ID);
      await h.joined();
      h.client.setVoyage(route);
      await h.answerVoyage(sailing());
      h.client.steer(east);
      await h.transport.respond(401, apiError('unauthenticated'));
      h.client.resume();
      await h.answerJoin(pollMs, sailing({ currentIndex: 1 }));
      expect(h.voyages.at(-1)).toEqual({ voyage: sailing({ currentIndex: 1 }), source: 'join' });
      await h.timers.advance(pollMs);
      expect(h.transport.kinds.filter((kind) => kind === 'intent')).toHaveLength(1);
    });

    it('sends the same command again while the epoch goes on', async () => {
      const h = new Harness(JOIN_ID);
      await h.joined();
      h.client.setVoyage(route);
      const { body } = h.transport.last;
      await h.transport.respond(401, apiError('unauthenticated'));
      h.client.resume();
      await h.replayJoin();
      expect(h.transport.last).toMatchObject({ kind: 'voyage', body });
    });

    it('leaves the ship to another tab that has the helm by now', async () => {
      const h = new Harness(JOIN_ID);
      await h.joined();
      await signedOut(h);
      h.client.resume();
      await h.transport.respond(409, apiError('superseded'));
      expect(h.client.state).toBe('superseded');
      h.client.resume();
      await h.timers.advance(600_000);
      expect(h.transport.kinds).toEqual(['join', 'sync', 'join']);
    });

    it('starts the voyage when the session ended before the first join', async () => {
      const h = new Harness(JOIN_ID);
      h.client.join(SCENE, HULL);
      await h.transport.respond(401, apiError('unauthenticated'));
      h.client.resume();
      expect(h.client.state).toBe('joining');
      expect(h.transport.last.body).not.toHaveProperty('resumeEpoch');
      await h.answerJoin();
      expect(h.client.state).toBe('live');
    });

    it('is not signed out again by a late 401 from before', async () => {
      const h = new Harness(JOIN_ID);
      await h.joined();
      await h.timers.advance(pollMs);
      h.client.resume();
      await h.transport.respond(401, apiError('unauthenticated'));
      expect(h.states).not.toContain('signed_out');
      await h.timers.advance(1000);
      expect(h.transport.last.kind).toBe('join');
      await h.answerJoin();
      expect(h.client.state).toBe('live');
      // A session that ends after that is a new one.
      await signedOut(h);
    });

    it.each(['stopped', 'idle'])('does nothing for a client that is %s', async (state) => {
      const h = new Harness(JOIN_ID);
      if (state === 'stopped') {
        await h.joined();
        void h.client.leave();
        await h.transport.respond(200, { serverTimeMs: T0 });
      }
      const sent = h.transport.calls.length;
      h.client.resume();
      await h.timers.advance(600_000);
      expect(h.client.state).toBe(state);
      expect(h.transport.calls).toHaveLength(sent);
    });
  });

  it.each(['guest_play_closed', 'guest_removed', 'guest_signed_in'])(
    'stops for good when a sync answers 403 %s',
    async (code) => {
      const h = new Harness();
      await h.joined();
      await h.timers.advance(pollMs);
      await h.transport.respond(403, apiError(code));
      expect(h.client.state).toBe('stopped');
      expect(h.errors.at(-1)).toMatchObject({ status: 403, code });
      h.client.steer(east);
      await h.timers.advance(600_000);
      expect(h.transport.kinds).toEqual(['join', 'sync']);
      expect(h.timers.pending).toBe(0);
    },
  );

  it('stops for good when an intent answers 403 guest_play_closed', async () => {
    const h = new Harness();
    await h.joined();
    h.client.steer(east);
    await h.transport.respond(403, apiError('guest_play_closed'));
    expect(h.client.state).toBe('stopped');
    await h.timers.advance(600_000);
    expect(h.transport.kinds).toEqual(['join', 'intent']);
  });

  it('can be started again by a new join', async () => {
    const h = new Harness();
    await h.joined();
    await h.timers.advance(pollMs);
    await h.transport.respond(409, apiError('superseded'));
    h.client.join(SCENE, HULL);
    await h.answerJoin();
    expect(h.client.state).toBe('live');
    expect(h.client.epoch).toBe(2);
  });

  it.each(['lease_expired', 'not_joined'])('joins again after %s, once the backoff has passed', async (code) => {
    const h = new Harness();
    await h.joined();
    h.client.steer(east);
    await h.answerIntent();
    await h.timers.advance(60_000 - h.timers.nowMs);
    // The tab slept through its lease. The overdue poll goes out at once.
    expect(h.transport.kinds).toEqual(['join', 'intent', 'sync']);
    await h.transport.respond(409, apiError(code));
    expect(h.client.state).toBe('reconnecting');
    expect(h.errors.at(-1)).toMatchObject({ request: 'sync', status: 409, code });
    // A join takes the ship from any other tab, so it is not sent on the spot.
    expect(h.transport.open).toHaveLength(0);
    await h.timers.advance(pollMs - 1);
    expect(h.transport.kinds).toEqual(['join', 'intent', 'sync']);
    await h.timers.advance(1);
    expect(h.transport.kinds).toEqual(['join', 'intent', 'sync', 'join']);
    expect(h.transport.last.body).toEqual({ sceneId: SCENE, hullId: HULL });
    await h.answerJoin();
    expect(h.client.state).toBe('live');
    expect(h.client.epoch).toBe(2);
    expect(h.plans.at(-1)).toMatchObject({ epoch: 2, rev: 1 });
    // The helm's last order is given again in the new epoch, from seq 1.
    expect(h.transport.last.kind).toBe('intent');
    expect(h.transport.last.body).toEqual({ epoch: 2, seq: 1, ...east });
    await h.answerIntent();
    await h.timers.advance(pollMs);
    expect(h.transport.last.body).toEqual({ epoch: 2, have: '' });
  });

  it('is live again within a second of coming back to a tab that slept through its lease', async () => {
    const h = new Harness('tab-identity');
    await h.joined();
    h.client.steer(east);
    await h.answerIntent();
    h.client.setHidden(true);
    // The network goes with the computer: every request in the next two minutes is lost.
    while (h.timers.nowMs < 120_000) {
      if (h.transport.open[0]) await h.transport.drop();
      await h.timers.advance(h.timers.nextDelayMs ?? Number.NaN);
    }
    if (h.transport.open[0]) await h.transport.drop();
    expect(h.timers.nextDelayMs).toBe(30_000);
    expect(h.client.state).toBe('reconnecting');

    const backAtMs = h.timers.nowMs;
    h.client.setHidden(false);
    expect(h.transport.open[0]?.kind).toBe('sync');
    await h.transport.respond(409, apiError('lease_expired'));
    await h.timers.advance(h.timers.nextDelayMs ?? Number.NaN);
    expect(h.transport.last.body).toMatchObject({ resumeEpoch: 1 });
    await h.answerJoin();
    expect(h.client.state).toBe('live');
    expect(h.timers.nowMs - backAtMs).toBeLessThan(1000);
    // She sails on under the order she had.
    expect(h.transport.last.body).toEqual({ epoch: 2, seq: 1, ...east });
  });

  it('offers the last helm order while the join that restores it is announced', async () => {
    const h = new Harness('tab-identity');
    await h.joined();
    h.client.steer(east);
    await h.answerIntent();
    const waiting: unknown[] = [];
    h.client.onOwnPlan((_plan, join) => join && waiting.push(h.client.waitingOrder));
    await h.timers.advance(60_000 - h.timers.nowMs);
    await h.transport.respond(409, apiError('lease_expired'));
    await h.timers.advance(h.timers.nextDelayMs ?? Number.NaN);
    await h.answerJoin();
    expect(waiting).toEqual([east]);
  });

  it('follows a request that dies on the old connection at once, then backs off as usual', async () => {
    const h = new Harness('tab-identity');
    await h.joined();
    await h.timers.advance(pollMs);
    expect(h.transport.open[0]?.kind).toBe('sync');
    h.client.wake();
    await h.transport.drop();
    expect(h.timers.nextDelayMs).toBe(250);
    await h.timers.advance(250);
    await h.transport.drop();
    expect(h.timers.nextDelayMs).toBe(pollMs);
  });

  it('does not wake a client another tab has replaced', async () => {
    const h = new Harness('tab-identity');
    await h.joined();
    await h.timers.advance(pollMs);
    await h.transport.respond(409, apiError('superseded'));
    h.client.wake();
    await h.timers.advance(600_000);
    expect(h.transport.kinds).toEqual(['join', 'sync']);
  });

  it('re-joins after an intent is refused for an expired lease, and keeps that order', async () => {
    const h = new Harness();
    await h.joined();
    h.client.steer(east);
    await h.transport.respond(409, apiError('lease_expired'));
    expect(h.transport.open).toHaveLength(0);
    await h.timers.advance(pollMs);
    expect(h.transport.last.kind).toBe('join');
    await h.answerJoin();
    expect(h.transport.last.body).toEqual({ epoch: 2, seq: 1, ...east });
  });

  it('waits longer for each join that fails, and never joins in a tight loop', async () => {
    const h = new Harness();
    await h.joined();
    await h.timers.advance(pollMs);
    await h.transport.respond(409, apiError('lease_expired'));
    await h.timers.advance(pollMs);
    expect(h.transport.kinds).toEqual(['join', 'sync', 'join']);
    await h.transport.respond(409, apiError('not_joined'));
    expect(h.transport.open).toHaveLength(0);
    expect(h.timers.nextDelayMs).toBe(pollMs * 2);
    await h.timers.advance(pollMs * 2);
    await h.transport.drop();
    expect(h.timers.nextDelayMs).toBe(pollMs * 4);
    await h.timers.advance(pollMs * 4);
    expect(h.transport.kinds).toEqual(['join', 'sync', 'join', 'join', 'join']);
    await h.answerJoin();
    expect(h.client.state).toBe('live');
    // Refused again straight after the re-join: still a wait before the next join.
    await h.timers.advance(pollMs);
    await h.transport.respond(409, apiError('lease_expired'));
    expect(h.transport.open).toHaveLength(0);
    expect(h.timers.nextDelayMs).toBe(pollMs);
    expect(h.transport.maxInFlight).toBe(1);
  });

  it('accepts the plan of a new join even when the epoch went down', async () => {
    const h = new Harness();
    await h.joined();
    h.client.steer(east);
    await h.answerIntent();
    h.client.join(SCENE, HULL);
    h.epoch = 0; // the server lost its row
    await h.answerJoin();
    expect(h.client.ownPlan).toMatchObject({ epoch: 1, rev: 1 });
  });
});

describe('SyncClient: join identity', () => {
  it('sends the same joinId on every join and no resumeEpoch on a join the player asked for', async () => {
    const h = new Harness(JOIN_ID);
    h.client.join(SCENE, HULL);
    expect(h.transport.last.body).toEqual({ sceneId: SCENE, hullId: HULL, joinId: JOIN_ID });
    await h.transport.drop();
    await h.timers.advance(pollMs);
    expect(h.transport.last.body).toEqual({ sceneId: SCENE, hullId: HULL, joinId: JOIN_ID });
    await h.answerJoin();
    h.client.join(SCENE, HULL);
    expect(h.transport.last.body).toEqual({ sceneId: SCENE, hullId: HULL, joinId: JOIN_ID });
  });

  it('rejects a joinId the server would refuse', () => {
    const timers = new FakeTimers();
    const deps: SyncClientDeps = {
      transport: new FakeTransport(timers),
      now: timers.now,
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    };
    for (const joinId of ['short', 'has space in it', 'x'.repeat(65), 'ünïcödé-ïd']) {
      expect(() => new SyncClient(deps, { joinId })).toThrow(RangeError);
    }
    expect(() => new SyncClient(deps, { joinId: 'x'.repeat(64) })).not.toThrow();
  });

  it('keeps the epoch and the intent sequence when the server replays the join', async () => {
    const h = new Harness(JOIN_ID);
    await h.joined();
    h.client.steer(east);
    await h.answerIntent();
    // The lease is still live when the tab re-joins, so the server replays epoch 1.
    await h.timers.advance(pollMs);
    await h.transport.respond(409, apiError('not_joined'));
    await h.timers.advance(pollMs);
    expect(h.transport.last.body).toEqual({ sceneId: SCENE, hullId: HULL, joinId: JOIN_ID, resumeEpoch: 1 });
    await h.replayJoin();
    expect(h.client.state).toBe('live');
    expect(h.client.epoch).toBe(1);
    expect(h.client.ownPlan).toMatchObject({ epoch: 1, rev: 2 });
    // The order is given again with the next seq of the same epoch, not from 1.
    expect(h.transport.last.body).toEqual({ epoch: 1, seq: 2, ...east });
  });

  it('keeps the sequence when the player joins again and the server replays', async () => {
    const h = new Harness(JOIN_ID);
    await h.joined();
    h.client.steer(east);
    await h.answerIntent();
    h.client.join(SCENE, HULL);
    await h.replayJoin();
    await h.timers.advance(intentMinIntervalMs);
    h.client.steer(south);
    expect(h.transport.last.body).toEqual({ epoch: 1, seq: 2, ...south });
  });

  it('resumes its epoch on an automatic re-join, on every retry of it', async () => {
    const h = new Harness(JOIN_ID);
    await h.joined();
    await h.timers.advance(pollMs);
    await h.transport.respond(409, apiError('lease_expired'));
    await h.timers.advance(pollMs);
    const resume = { sceneId: SCENE, hullId: HULL, joinId: JOIN_ID, resumeEpoch: 1 };
    expect(h.transport.last.body).toEqual(resume);
    await h.transport.drop();
    await h.timers.advance(pollMs * 2);
    expect(h.transport.last.body).toEqual(resume);
    // Same tab, expired lease: the server issues a new epoch.
    await h.answerJoin();
    expect(h.client.epoch).toBe(2);
    h.client.steer(east);
    expect(h.transport.last.body).toMatchObject({ epoch: 2, seq: 1 });
    // The next automatic re-join resumes the new epoch.
    await h.answerIntent();
    await h.timers.advance(pollMs);
    await h.transport.respond(409, apiError('lease_expired'));
    await h.timers.advance(pollMs);
    expect(h.transport.last.body).toEqual({ ...resume, resumeEpoch: 2 });
  });

  it('stops as superseded when its automatic re-join finds another tab in control', async () => {
    const h = new Harness(JOIN_ID);
    await h.joined();
    h.client.steer(east);
    await h.answerIntent();
    await h.timers.advance(pollMs);
    await h.transport.respond(409, apiError('lease_expired'));
    await h.timers.advance(pollMs);
    expect(h.transport.last.body).toMatchObject({ resumeEpoch: 1 });
    await h.transport.respond(409, apiError('superseded'));
    expect(h.client.state).toBe('superseded');
    expect(h.errors.at(-1)).toMatchObject({ request: 'join', status: 409, code: 'superseded' });
    await h.timers.advance(600_000);
    expect(h.transport.kinds).toEqual(['join', 'intent', 'sync', 'join']);
    expect(h.timers.pending).toBe(0);
  });

  it('takes over afresh when the player joins again after being superseded', async () => {
    const h = new Harness(JOIN_ID);
    await h.joined();
    await h.timers.advance(pollMs);
    await h.transport.respond(409, apiError('lease_expired'));
    await h.timers.advance(pollMs);
    await h.transport.respond(409, apiError('superseded'));
    // The player presses "take control here": a plain join, with nothing to resume.
    h.client.join(SCENE, HULL);
    expect(h.transport.last.body).toEqual({ sceneId: SCENE, hullId: HULL, joinId: JOIN_ID });
    h.epoch = 4; // the other tab had moved the epoch on
    await h.answerJoin();
    expect(h.client.state).toBe('live');
    expect(h.client.epoch).toBe(5);
    h.client.steer(east);
    expect(h.transport.last.body).toEqual({ epoch: 5, seq: 1, ...east });
  });

  it('resumes at once when the server replays an epoch whose lease has ended', async () => {
    const h = new Harness(JOIN_ID);
    h.epoch = 3;
    h.client.join(SCENE, HULL);
    const now = h.serverTimeMs;
    const dead = { serverTimeMs: now, epoch: 3, leaseUntilMs: now - 5000, nextPollMs: pollMs, plan: h.plan(4, 3) };
    await h.transport.respond(200, dead);
    // No plan is announced and no poll is awaited: the re-join goes out immediately.
    expect(h.plans).toHaveLength(0);
    expect(h.client.state).toBe('joining');
    expect(h.transport.kinds).toEqual(['join', 'join']);
    expect(h.transport.last.sentAtMs).toBe(0);
    expect(h.transport.last.body).toEqual({ sceneId: SCENE, hullId: HULL, joinId: JOIN_ID, resumeEpoch: 3 });
    await h.answerJoin();
    expect(h.client.state).toBe('live');
    expect(h.client.epoch).toBe(4);
    expect(h.plans).toHaveLength(1);
    h.client.steer(east);
    expect(h.transport.last.body).toEqual({ epoch: 4, seq: 1, ...east });
  });

  it('treats a lease that ends exactly now as ended, and waits if the resume gets a dead lease too', async () => {
    const h = new Harness(JOIN_ID);
    h.epoch = 3;
    h.client.join(SCENE, HULL);
    const dead = () => {
      const now = h.serverTimeMs;
      return { serverTimeMs: now, epoch: 3, leaseUntilMs: now, nextPollMs: pollMs, plan: h.plan(4, 3) };
    };
    await h.transport.respond(200, dead());
    expect(h.transport.kinds).toEqual(['join', 'join']);
    await h.transport.respond(200, dead());
    expect(h.client.state).toBe('reconnecting');
    expect(h.errors.at(-1)).toMatchObject({ request: 'join', code: 'lease_expired' });
    expect(h.transport.open).toHaveLength(0);
    expect(h.timers.nextDelayMs).toBe(pollMs);
    await h.timers.advance(pollMs);
    expect(h.transport.last.body).toMatchObject({ resumeEpoch: 3 });
  });

  it('waits before joining again on a dead lease when it has no joinId', async () => {
    const h = new Harness();
    h.client.join(SCENE, HULL);
    const now = h.serverTimeMs;
    await h.transport.respond(200, {
      serverTimeMs: now,
      epoch: 3,
      leaseUntilMs: now - 1,
      nextPollMs: pollMs,
      plan: h.plan(4, 3),
    });
    expect(h.transport.open).toHaveLength(0);
    expect(h.timers.nextDelayMs).toBe(pollMs);
  });

  it('sends neither field without a joinId', async () => {
    const h = new Harness();
    await h.joined();
    await h.timers.advance(pollMs);
    await h.transport.respond(409, apiError('lease_expired'));
    await h.timers.advance(pollMs);
    expect(h.transport.last.body).toEqual({ sceneId: SCENE, hullId: HULL });
  });
});

describe('SyncClient: leave', () => {
  it('tells the server and stops', async () => {
    const h = new Harness();
    await h.joined();
    let settled = false;
    const left = h.client.leave().then(() => {
      settled = true;
    });
    expect(h.client.state).toBe('stopped');
    expect(h.transport.last.path).toBe('/api/v1/movement/leave');
    expect(h.transport.last.body).toEqual({ epoch: 1 });
    await flush();
    expect(settled).toBe(false);
    await h.transport.respond(200, { serverTimeMs: h.serverTimeMs });
    await left;
    expect(settled).toBe(true);
    await h.timers.advance(600_000);
    expect(h.transport.kinds).toEqual(['join', 'leave']);
    expect(h.timers.pending).toBe(0);
    expect(h.client.epoch).toBeNull();
  });

  it('waits for the request in flight and ignores its answer', async () => {
    const h = new Harness();
    await h.joined();
    await h.timers.advance(pollMs);
    const left = h.client.leave();
    expect(h.transport.kinds).toEqual(['join', 'sync']);
    await h.answerSync({ roster: [makeEntry(7)], rev: 9 });
    expect(h.rosters).toHaveLength(0);
    expect(h.plans).toHaveLength(1);
    expect(h.transport.kinds).toEqual(['join', 'sync', 'leave']);
    await h.transport.drop();
    await left;
    expect(h.client.state).toBe('stopped');
    expect(h.transport.maxInFlight).toBe(1);
  });

  it('leaves the epoch of a join that was still in flight', async () => {
    const h = new Harness();
    h.client.join(SCENE, HULL);
    const left = h.client.leave();
    await h.answerJoin();
    expect(h.plans).toHaveLength(0);
    expect(h.transport.last.body).toEqual({ epoch: 1 });
    await h.transport.respond(200, { serverTimeMs: h.serverTimeMs });
    await left;
    expect(h.states).toEqual(['joining', 'stopped']);
  });

  it('settles at once when there is nothing to leave', async () => {
    const h = new Harness();
    await h.client.leave();
    expect(h.client.state).toBe('stopped');
    expect(h.transport.calls).toHaveLength(0);
  });
});

describe('SyncClient: listeners', () => {
  it('stops calling a listener that unsubscribed', async () => {
    const h = new Harness();
    const seen: SyncState[] = [];
    const off = h.client.onState((state) => seen.push(state));
    h.client.join(SCENE, HULL);
    off();
    await h.answerJoin();
    expect(seen).toEqual(['joining']);
  });
});

const route = [
  { x: 1200, z: -300 },
  { x: 2400, z: -300 },
];

function sailing(overrides: Partial<VoyageReport> = {}): VoyageReport {
  return {
    status: 'sailing',
    rev: 1,
    waypoints: route,
    currentIndex: 0,
    remainingSeconds: 180,
    progress: 0,
    distanceSailedM: 0,
    ...overrides,
  };
}

describe('SyncClient: voyages', () => {
  it('repeats a partial join without granting control or sending orders until caught up', async () => {
    const h = new Harness('voyage-tab-1234');
    h.client.join(SCENE, HULL);
    const first = h.transport.last.body;
    for (let batch = 0; batch < 3; batch++) {
      await h.transport.respond(202, { catchingUp: true });
      expect(h.client.state).toBe('catching_up');
      expect(h.client.epoch).toBeNull();
      expect(h.plans).toHaveLength(0);
      expect(h.voyages).toHaveLength(0);
      await h.timers.advance(999);
      expect(h.transport.open).toHaveLength(0);
      await h.timers.advance(1);
      expect(h.transport.last.body).toEqual(first);
    }
    await h.answerJoin(pollMs, sailing());
    expect(h.client.state).toBe('live');
    expect(h.client.voyageActive).toBe(true);
    expect(h.errors).toEqual([]);
  });

  it('stops catch-up requests when the tab leaves', async () => {
    const h = new Harness('voyage-tab-1234');
    h.client.join(SCENE, HULL);
    await h.transport.respond(202, { catchingUp: true });
    await h.client.leave();
    await h.timers.advance(30000);
    expect(h.transport.kinds).toEqual(['join']);
  });

  it('sends the route with the epoch and a command id, and drops helm orders still waiting', async () => {
    const h = new Harness();
    await h.joined();
    h.client.steer(east);
    await h.answerIntent();
    h.client.steer(south);
    h.client.setVoyage(route, 'reefed');
    await h.timers.advance(intentMinIntervalMs);
    expect(h.transport.last.path).toBe(MOVEMENT_PATHS.voyage);
    expect(h.transport.last.body).toEqual({
      epoch: 1,
      commandId: 'command-0000000001',
      waypoints: route,
      sails: 'reefed',
    });
    expect(h.client.voyageActive).toBe(true);
    await h.answerVoyage(sailing());
    expect(h.voyages).toEqual([
      { voyage: null, source: 'join' },
      { voyage: sailing(), source: 'command' },
    ]);
    expect(h.client.ownPlan?.rev).toBe(3);
    expect(h.client.voyageActive).toBe(true);
    await h.timers.advance(pollMs * 3);
    expect(h.transport.kinds.filter((kind) => kind === 'intent')).toHaveLength(1);
  });

  it('confirms only the latest course when an edit overlaps a refusal', async () => {
    const h = new Harness();
    await h.joined();
    h.client.setVoyage(route.slice(0, 1));
    h.client.setVoyage(route);
    await h.transport.respond(422, apiError('route_blocked'));
    expect(h.errors).toEqual([]);
    expect(h.voyages).toEqual([{ voyage: null, source: 'join' }]);
    expect(h.transport.last.body.waypoints).toEqual(route);
    await h.answerVoyage(sailing());
    expect(h.voyages.at(-1)).toEqual({ voyage: sailing(), source: 'command' });
  });

  it('retries a lost voyage command with the same id', async () => {
    const h = new Harness();
    await h.joined();
    h.client.setVoyage(route);
    await h.transport.drop();
    expect(h.client.state).toBe('reconnecting');
    await h.timers.advance(pollMs);
    // The overdue poll goes first, as for intents; then the same command again.
    await h.answerSync();
    expect(h.transport.last.kind).toBe('voyage');
    expect(h.transport.last.body.commandId).toBe('command-0000000001');
    await h.answerVoyage(sailing());
    expect(h.client.state).toBe('live');
  });

  it('drops a refused route and reports the blocked leg, without retrying', async () => {
    const h = new Harness();
    await h.joined();
    h.client.setVoyage(route);
    await h.transport.respond(422, { error: { code: 'route_blocked', message: 'Land ahead', leg: 1 } });
    expect(h.errors).toEqual([
      { request: 'voyage', status: 422, code: 'route_blocked', message: 'Land ahead', leg: 1 },
    ]);
    expect(h.client.voyageActive).toBe(false);
    expect(h.client.state).toBe('live');
    await h.timers.advance(pollMs);
    expect(h.transport.kinds).toEqual(['join', 'voyage', 'sync']);
  });

  it('drops a command the server refuses as a conflicting retry', async () => {
    const h = new Harness();
    await h.joined();
    h.client.setVoyage(route);
    await h.transport.respond(409, apiError('idempotency_conflict'));
    expect(h.errors.at(-1)?.code).toBe('idempotency_conflict');
    await h.timers.advance(pollMs);
    expect(h.transport.kinds).toEqual(['join', 'voyage', 'sync']);
  });

  it('re-joins on an expired lease without sending the route or an old helm order again', async () => {
    const h = new Harness();
    await h.joined();
    h.client.steer(east);
    await h.answerIntent();
    h.client.setVoyage(route);
    await h.timers.advance(intentMinIntervalMs);
    expect(h.transport.last.kind).toBe('voyage');
    await h.transport.respond(409, apiError('lease_expired'));
    await h.timers.advance(pollMs);
    expect(h.transport.last.kind).toBe('join');
    await h.answerJoin();
    expect(h.voyages.at(-1)).toEqual({ voyage: null, source: 'join' });
    expect(h.client.voyageActive).toBe(false);
    await h.timers.advance(pollMs);
    expect(h.transport.kinds).toEqual(['join', 'intent', 'voyage', 'join', 'sync']);
  });

  it('does not restore the helm order on a re-join while a voyage sails', async () => {
    const h = new Harness();
    await h.joined();
    h.client.steer(east);
    await h.answerIntent();
    h.client.setVoyage(route);
    await h.timers.advance(intentMinIntervalMs);
    await h.answerVoyage(sailing());
    await h.timers.advance(pollMs);
    await h.transport.respond(409, apiError('lease_expired'));
    await h.timers.advance(pollMs);
    await h.answerJoin(pollMs, sailing({ currentIndex: 1, distanceSailedM: 640.5 }));
    await h.timers.advance(intentMinIntervalMs);
    expect(h.transport.kinds.slice(-2)).toEqual(['sync', 'join']);
    expect(h.voyages.at(-1)).toEqual({ voyage: sailing({ currentIndex: 1, distanceSailedM: 640.5 }), source: 'join' });
  });

  it('reports the voyage of a join, and of a sync only when it changed', async () => {
    const h = new Harness();
    h.client.join(SCENE, HULL);
    await h.answerJoin(pollMs, sailing({ distanceSailedM: 1234.5, progress: 0.5, remainingSeconds: 90 }));
    expect(h.voyages).toEqual([
      { voyage: sailing({ distanceSailedM: 1234.5, progress: 0.5, remainingSeconds: 90 }), source: 'join' },
    ]);
    await h.timers.advance(pollMs);
    await h.answerSync({ voyage: sailing({ distanceSailedM: 1234.5, progress: 0.5, remainingSeconds: 90 }) });
    expect(h.voyages).toHaveLength(1);
    await h.timers.advance(pollMs);
    const arrived = sailing({
      status: 'arrived',
      currentIndex: 2,
      remainingSeconds: 0,
      progress: 1,
      arrivedAtMs: T0 + 6000,
    });
    await h.answerSync({ voyage: arrived });
    expect(h.voyages.at(-1)).toEqual({ voyage: arrived, source: 'sync' });
    expect(h.client.voyageActive).toBe(false);
    await h.timers.advance(pollMs);
    await h.answerSync();
    expect(h.voyages.at(-1)).toEqual({ voyage: null, source: 'sync' });
  });

  it('cancels the voyage', async () => {
    const h = new Harness();
    await h.joined();
    h.client.setVoyage(route);
    await h.answerVoyage(sailing());
    h.client.cancelVoyage();
    expect(h.client.voyageActive).toBe(false);
    expect(h.transport.last.body).toEqual({ epoch: 1, commandId: 'command-0000000002', cancel: true });
    await h.answerVoyage({ ...sailing(), status: 'cancelled', waypoints: [], remainingSeconds: null });
    expect(h.client.voyage?.status).toBe('cancelled');
    await h.timers.advance(pollMs);
    await h.answerSync();
    expect(h.client.voyage?.status).toBe('cancelled');
  });

  it('lets a helm order given before the route was sent win', async () => {
    const h = new Harness();
    await h.joined();
    h.client.steer(east);
    h.client.setVoyage(route);
    expect(h.transport.last.kind).toBe('intent');
    h.client.steer(south);
    await h.answerIntent();
    await h.timers.advance(intentMinIntervalMs);
    expect(h.transport.kinds).toEqual(['join', 'intent', 'intent']);
    expect(h.client.voyageActive).toBe(false);
  });

  it('does not send a lost helm order again after the route that replaced it', async () => {
    for (const lose of ['no answer', 'stale', 'lease'] as const) {
      const h = new Harness();
      await h.joined();
      h.client.steer(west);
      h.client.setVoyage(route);
      expect(h.transport.last.kind).toBe('intent');
      if (lose === 'no answer') await h.transport.drop();
      else if (lose === 'lease') await h.transport.respond(409, apiError('lease_expired'));
      else {
        const plan = { ...h.plan(), intent: { seq: 9, headingDeg: 0, sails: 'full', rowing: false } };
        const now = h.serverTimeMs;
        await h.transport.respond(200, { outcome: 'stale', serverTimeMs: now, leaseUntilMs: now + 35000, plan });
      }
      await h.timers.advance(pollMs);
      if (lose === 'lease') await h.answerJoin();
      if (h.transport.open[0]?.kind === 'sync') await h.answerSync();
      // Under a new lease the route itself is left to the join.
      if (lose !== 'lease') await h.answerVoyage(sailing());
      await h.timers.advance(pollMs);
      await h.answerSync({ voyage: sailing() });
      await h.timers.advance(pollMs);
      expect(
        h.transport.kinds.filter((kind) => kind === 'intent'),
        lose,
      ).toHaveLength(1);
      expect(h.client.voyageActive, lose).toBe(true);
      expect(h.transport.kinds.includes('voyage'), lose).toBe(lose !== 'lease');
    }
  });

  it('keeps a helm order given after a voyage stopped, whatever the server still reports', async () => {
    const stopped = sailing({ status: 'stopped', remainingSeconds: null });
    const h = new Harness('voyage-tab-1234');
    h.client.join(SCENE, HULL);
    await h.answerJoin(pollMs, stopped);
    h.client.steer(west);
    await h.transport.drop();
    await h.timers.advance(pollMs);
    // The overdue poll goes first and still knows the old voyage, now with an arrival.
    await h.answerSync({ voyage: sailing({ status: 'arrived' }) });
    expect(h.voyages).toEqual([{ voyage: stopped, source: 'join' }]);
    await h.transport.respond(409, apiError('lease_expired'));
    await h.timers.advance(pollMs);
    await h.answerJoin(pollMs, stopped);
    expect(h.voyages.at(-1)).toEqual({ voyage: null, source: 'join' });
    await h.timers.advance(intentMinIntervalMs);
    expect(h.transport.last).toMatchObject({ kind: 'intent', body: { epoch: 2, rowing: true, sails: 'furled' } });
  });

  it('rejects a route the server would refuse on its shape, and ignores routes when not joined', () => {
    const h = new Harness();
    expect(() => h.client.setVoyage([])).toThrow(RangeError);
    expect(() =>
      h.client.setVoyage(Array.from({ length: DEFAULT_TUNING.voyageMaxWaypoints + 1 }, () => route[0]!)),
    ).toThrow(RangeError);
    expect(() => h.client.setVoyage([{ x: Number.NaN, z: 0 }])).toThrow(RangeError);
    h.client.setVoyage(route);
    expect(h.transport.calls).toHaveLength(0);
  });
});
