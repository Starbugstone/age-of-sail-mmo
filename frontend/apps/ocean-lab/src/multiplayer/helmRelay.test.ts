import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SyncClient, type TransportResponse } from '@aos/net-sync';
import { helmRelay } from './helmRelay';
import type { HelmReading } from './intent';

const T0 = 1_800_000_000_000;
let epoch = 0;
let online = true;
let signedIn = true;
/** The voyage that the server sails. */
let voyage: object | undefined;
let leaseEnds = 0;
let sent: { epoch: number; rowing: boolean }[] = [];

const course = {
  status: 'sailing',
  rev: 1,
  currentIndex: 0,
  remainingSeconds: 180,
  progress: 0,
  distanceSailedM: 0,
};
const plan = () => ({
  v: 1,
  actorId: 7,
  sceneId: 'sea:mediterranean',
  epoch,
  rev: 1,
  t0: Date.now(),
  start: { x: 0, z: 0, h: 0, v: 0 },
  legs: [{ ms: 30_000, w: 0, vt: 0, tau: 4.4, s: 4.3 }],
  endMs: Date.now() + 30_000,
  end: 'open',
});
/** A server with one ship and a 50 s lease. */
async function post(path: string, body: unknown): Promise<TransportResponse> {
  if (!online) throw new Error('offline');
  const now = Date.now();
  const kind = path.slice(path.lastIndexOf('/') + 1);
  if (!signedIn) return { status: 401, body: { error: { code: 'unauthenticated', message: 'who?' } } };
  if (kind === 'join') epoch += 1;
  else if (now > leaseEnds) return { status: 409, body: { error: { code: 'lease_expired', message: 'expired' } } };
  leaseEnds = now + 50_000;
  const base = { serverTimeMs: now, leaseUntilMs: leaseEnds, nextPollMs: 3000, plan: plan() };
  if (kind === 'join') return { status: 200, body: { ...base, epoch, voyage } };
  if (kind === 'voyage') {
    voyage = { ...course, waypoints: (body as { waypoints: unknown }).waypoints };
    // Taken, but the answer is lost and the session ends.
    signedIn = false;
    throw new Error('offline');
  }
  if (kind === 'intent') {
    sent.push(body as { epoch: number; rowing: boolean });
    voyage = undefined;
    return { status: 200, body: { ...base, outcome: 'accepted' } };
  }
  return { status: 200, body: { ...base, voyage, roster: [], wind: { rev: 1, fromDeg: 244, kn: 13, sea: 'breeze' } } };
}

const rowing: HelmReading = { headingRad: 0, autopilotCourseRad: null, sails: 'furled', rowing: true, held: false };
let helm = rowing;
function sail() {
  const client = new SyncClient(
    {
      transport: { post },
      now: () => Date.now(),
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (h) => clearTimeout(h as number),
    },
    { joinId: 'tab-000000000001' },
  );
  const relay = helmRelay(client, { helm: () => helm });
  let last = 0;
  const waiting: (boolean | undefined)[] = [];
  client.onOwnPlan((next) => {
    if (next.epoch === last) return;
    last = next.epoch;
    waiting.push(client.waitingOrder?.rowing);
    relay.reset();
  });
  return { client, relay, waiting };
}

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  epoch = 0;
  online = signedIn = true;
  voyage = undefined;
  sent = [];
  helm = rowing;
});
afterEach(() => vi.useRealTimers());

it('keeps a stop ordered while reconnecting, through the end of the lease', async () => {
  const { client, relay, waiting } = sail();
  client.join('sea:mediterranean', 'lateen-coaster');
  await vi.advanceTimersByTimeAsync(100);
  relay.steer();
  await vi.advanceTimersByTimeAsync(1000);
  expect(sent.map((o) => o.rowing)).toEqual([true]);

  online = false;
  await vi.advanceTimersByTimeAsync(5000);
  expect(client.state).toBe('reconnecting');
  helm = { ...rowing, rowing: false };
  relay.steer();
  await vi.advanceTimersByTimeAsync(60_000);
  online = true;
  client.wake();
  await vi.advanceTimersByTimeAsync(5000);

  expect(client.state).toBe('live');
  // The rejoin tells the ship to keep the oars in, and the server hears it without another key.
  expect(waiting).toEqual([undefined, false]);
  expect(sent.at(-1)).toMatchObject({ epoch: 2, rowing: false });
});

it('gives no order of its own between a sign-in and the join, so a course that the server took sails on', async () => {
  const { client, relay } = sail();
  const reports: unknown[] = [];
  client.onVoyage((report) => reports.push(report));
  client.join('sea:mediterranean', 'lateen-coaster');
  await vi.advanceTimersByTimeAsync(100);
  relay.steer();
  await vi.advanceTimersByTimeAsync(1000);
  sent = [];
  client.setVoyage([{ x: 500, z: 0 }]);
  relay.reset();
  await vi.advanceTimersByTimeAsync(5000);
  expect(client.state).toBe('signed_out');
  await vi.advanceTimersByTimeAsync(3_600_000);
  signedIn = true;
  client.resume();
  // A frame is drawn before the join answers.
  expect(client.state).toBe('reconnecting');
  relay.steer();
  await vi.advanceTimersByTimeAsync(100);
  relay.steer();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(client.epoch).toBe(2);
  expect(sent).toEqual([]);
  expect(reports.at(-1)).toMatchObject({ status: 'sailing' });
  expect(client.voyageActive).toBe(true);
});

it('gives the same order again after a voyage, which had replaced it', () => {
  const steer = vi.fn();
  const client = { state: 'live' as const, epoch: 1, voyageActive: false, steer };
  const relay = helmRelay(client, { helm: () => rowing });
  relay.steer();
  relay.steer();
  expect(steer).toHaveBeenCalledTimes(1);
  client.voyageActive = true;
  relay.steer();
  client.voyageActive = false;
  relay.steer();
  expect(steer).toHaveBeenCalledTimes(2);
});

it('steers nothing before the first join, during a voyage or once another tab has the helm', () => {
  const steer = vi.fn();
  const at = (state: 'live' | 'reconnecting' | 'superseded', epochNow: number | null, voyageActive = false) =>
    helmRelay({ state, epoch: epochNow, voyageActive, steer }, { helm: () => rowing }).steer();
  at('reconnecting', null);
  at('superseded', 1);
  at('live', 1, true);
  at('reconnecting', 1, true);
  helmRelay(
    { state: 'live', epoch: 1, voyageActive: false, steer },
    { helm: () => rowing, holdingCourse: () => true },
  ).steer();
  expect(steer).not.toHaveBeenCalled();
  at('live', 1);
  at('reconnecting', 1);
  expect(steer).toHaveBeenCalledTimes(2);
});
